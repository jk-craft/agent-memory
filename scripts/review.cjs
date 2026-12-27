'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { fixedFields, fixedDigest } = require('./review-row.cjs')
const { MAX_INPUT, SHA, UnsafeContent, check, validDate, digest, candidate, identity, folder, read, save, snapshot, publish } = require('./storage.cjs')
const { withWriteLock, withWriteLockSync } = require('./fs-safe.cjs')

const { usageDays, usageReport } = require('./usage.cjs')

const PROPOSAL_FILE = /^[a-f0-9]{64}\.json$/
const FINAL = new Set(['accepted', 'rejected', 'revised', 'withdrawn'])
const common = ['proposalId', 'proposalDigest', 'memoryId', 'baseRevision', 'decision']
function hash(value) { return digest(JSON.stringify(value)) }
function proposal(ctx, entry, day, baseRevision, origin = 'capture') {
  const memoryId = identity(entry)
  const payload = { agentId: ctx.agentId, scope: ctx.scope, day, memoryId, origin, baseRevision, entry }
  const proposalDigest = hash(payload)
  return { ...payload, proposalDigest, proposalId: hash(['proposal', proposalDigest]) }
}
function currentRecord(active, id) {
  return active.records.find(r => r.memoryId === id)
}
function revision(active, id) { return currentRecord(active, id)?.revision ?? 0 }
function store(ctx, item) {
  const file = path.join(ctx.root, 'pending', `${item.proposalId}.json`)
  if (!fs.existsSync(file)) save(file, JSON.stringify(item))
}
function state(ctx, item, active) {
  const file = path.join(ctx.root, 'state', `${item.proposalId}.json`)
  const old = currentRecord(active, item.memoryId)
  // CURRENT 已切换而回执未落盘时，重跑不得再批准一次。
  if (old?.proposalId === item.proposalId) return old.withdrawn ? 'withdrawn' : 'accepted'
  const status = fs.existsSync(file) ? JSON.parse(read(file)).status : 'pending'
  if (FINAL.has(status)) return status
  check(status === 'pending' || status === 'deferred', '提案状态异常')
  return (old?.revision ?? 0) === item.baseRevision ? status : 'stale'
}
function load(ctx, id, isolate = false) {
  check(typeof id === 'string' && SHA.test(id), '提案编号无效')
  const raw = JSON.parse(read(path.join(ctx.root, 'pending', `${id}.json`)))
  // 先验证原始摘要和作用域；内容不安全不能成为绕过完整性校验的理由。
  const item = proposal(ctx, raw.entry, raw.day, raw.baseRevision, raw.origin)
  check(raw.agentId === ctx.agentId && raw.scope === ctx.scope && raw.memoryId === item.memoryId, '提案内容或作用域已变化')
  check(item.proposalId === id && raw.proposalId === id && item.proposalDigest === raw.proposalDigest, '提案内容或作用域已变化')
  check(validDate(item.day) && Number.isSafeInteger(item.baseRevision) && item.baseRevision >= 0, '提案日期或基线无效')
  try {
    const entry = candidate(item.entry, [item.entry.project])
    check(hash(entry) === hash(item.entry), '提案内容已变化')
    return item
  } catch (error) {
    if (!isolate || !(error instanceof UnsafeContent)) throw error
    if (!ctx.projects.includes(item.entry.project)) return null
    return { proposalId: id, status: 'isolated', fixedDigest: fixedDigest(fixedFields(item)) }
  }
}
function list(ctx, active) {
  return fs.readdirSync(path.join(ctx.root, 'pending')).filter(f => PROPOSAL_FILE.test(f)).sort()
    .map(f => load(ctx, f.slice(0, -5), true))
    .filter(item => item && (item.status === 'isolated' || ctx.projects.includes(item.entry.project)))
    .map(item => item.status === 'isolated' ? item : { ...item, status: state(ctx, item, active) })
}
function factKey(entry) {
  const normalize = str => str.normalize('NFKC').trim().replace(/[。.!！]+$/u, '')
  return hash([identity(entry), entry.kind, ...[entry.condition, entry.finding, entry.exception].map(normalize), entry.evidence, entry.aliases, entry.sources])
}
function ended(ctx, day) {
  check(validDate(day) && day < ctx.today, '只能处理已结束的北京时间自然日')
}
// 今日只做增量提案，不创建当日日报标记；跨日后仍要重新扫描当天余下的文件。
function collect(ctx, parent, day, active, history) {
  const seen = new Set(history.filter(p => p.day === day || ['pending', 'deferred'].includes(p.status))
    .map(p => factKey(p.entry)))
  for (const entry of active.records) {
    if (!entry.withdrawn && entry.expiresOn > ctx.today) seen.add(factKey(entry))
  }
  const dir = path.join(parent, day)
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false })
  check(!stat || stat.isDirectory(), '拒绝候选目录链接')
  let count = 0
  let invalid = 0
  const processed = new Set(history.map(p => p.origin))
  const files = stat ? fs.readdirSync(dir) : []
  for (const name of files.filter(n => PROPOSAL_FILE.test(n)).sort()) {
    let entry
    try {
      const body = read(path.join(dir, name), MAX_INPUT)
      check(`${digest(body)}.json` === name, '候选内容已变化')
      entry = candidate(JSON.parse(body), ctx.projects)
    } catch (error) {
      if (error.code) throw error
      invalid++
      continue
    }
    count++
    const origin = `${day}/${name}`
    const key = factKey(entry)
    if (processed.has(origin) || seen.has(key)) continue
    const item = proposal(ctx, entry, day, revision(active, identity(entry)), origin)
    store(ctx, item)
    history.push({ ...item, status: 'pending' })
    seen.add(key)
  }
  return { day, count, invalid, proposals: history.filter(p => p.day === day) }
}

/** Light 只合并确定性重复；按项目提供跨主题复核范围，不自动推断冲突。 */
function dream(ctx, target) {
  return withWriteLockSync(path.join(ctx.root, 'state'), () => {
    const immediate = target === '--include-today'
    const day = immediate ? ctx.today : target ?? ctx.yesterday
    if (!immediate) ended(ctx, day)
    const parent = folder(ctx.root, 'candidates')
    const active = snapshot(ctx)
    const history = list(ctx, active).filter(p => p.status !== 'isolated')
    const backfilled = []
    if (target === undefined || immediate) {
      const days = new Set([...fs.readdirSync(parent), ...usageDays(ctx)])
      for (const date of [...days].sort()) {
        if (!validDate(date) || date >= day) continue
        if (fs.existsSync(path.join(ctx.root, 'reports', date + '.json'))) continue
        const previous = collect(ctx, parent, date, active, history)
        if (!immediate) save(path.join(ctx.root, 'reports', date + '.json'), JSON.stringify({ ...previous, usage: usageReport(ctx, date), version: active.version }))
        backfilled.push(date)
      }
    }
    const batch = collect(ctx, parent, day, active, history)
    const today = target === undefined ? collect(ctx, parent, ctx.today, active, history) : null
    const todayBatch = today && (today.count || today.invalid || today.proposals.length) ? today : null
    // 以落盘后的稳定顺序输出，同日重跑不受本轮新建顺序影响。
    const all = list(ctx, active)
    batch.proposals = all.filter(p => p.day === day)
    if (todayBatch) todayBatch.proposals = all.filter(p => p.day === ctx.today)
    const isolated = all.filter(p => p.status === 'isolated').length
    const unresolved = all.filter(p => p.status !== 'isolated' && !FINAL.has(p.status))
    const groups = Array.from(Map.groupBy(unresolved, p => p.memoryId), ([memoryId, items]) => ({
      memoryId, status: items.length > 1 ? 'compare' : items[0].status, ids: items.map(p => p.proposalId),
      previous: currentRecord(active, memoryId) ?? null,
    }))
    const crossTopics = []
    for (const [project, items] of Map.groupBy(unresolved, p => p.entry.project)) {
      const topics = [...new Set(items.map(p => p.entry.topic))]
      if (topics.length > 1) crossTopics.push({ project, topics })
    }
    const activeCount = active.records.filter(r => !r.withdrawn && r.expiresOn > ctx.today && ctx.projects.includes(r.project)).length
    const report = { ...batch, todayBatch, unresolved, groups, crossTopics, backfilled, activeCount, isolated, version: active.version,
      usage: usageReport(ctx, day), reviewDigest: hash(all) }
    if (!immediate) save(path.join(ctx.root, 'reports', day + '.json'), JSON.stringify(report))
    return report
  })
}
/** 仅供已核验负责人决定的流程调用。修改只生成新提案；采纳/撤回由维护人独立复核证据后逐条提交。 */
async function review(ctx, input) {
  return withWriteLock(path.join(ctx.root, 'state'), async () => {
    const item = load(ctx, input.proposalId)
    check(ctx.projects.includes(item.entry.project), '项目已移出共享清单')
    const { decision } = input
    for (const key of common.slice(0, -1)) check(item[key] === input[key], '审核摘要、主题或版本不符')
    const evidenceKeys = item.entry.sources ? ['verifiedEvidence', 'verifiedSources'] : ['verifiedEvidence']
    const extra = { accept: ['expiresOn', ...evidenceKeys], revise: ['entry'], reject: [], defer: [], withdraw: evidenceKeys }
    check(Object.hasOwn(extra, decision), '未知审核决定')
    check(Object.keys(input).every(k => common.includes(k) || extra[decision].includes(k)), '审核包含额外字段')
    const active = snapshot(ctx)
    const status = state(ctx, item, active)
    const old = currentRecord(active, item.memoryId)
    const receipt = path.join(ctx.root, 'state', `${item.proposalId}.json`)
    function finish(status, info = {}) {
      const result = { proposalId: item.proposalId, status, ...info }
      save(receipt, JSON.stringify(result))
      return result
    }
    if (item.entry.sources && ['accept', 'withdraw'].includes(decision)) {
      const checked = candidate({ ...item.entry, sources: input.verifiedSources }, ctx.projects)
      check(checked.sources && hash(checked.sources) === hash(item.entry.sources), '须复核全部附加来源')
    }
    if (decision === 'withdraw') {
      check(old?.proposalId === item.proposalId && !old.withdrawn, '只能撤回当前生效版本')
      check(input.verifiedEvidence === item.entry.evidence, '撤回前须复核证据')
      const version = await publish(ctx, active, { ...old, revision: old.revision + 1, withdrawn: true })
      return finish('withdrawn', { version })
    }
    check(!FINAL.has(status), '提案已处理，请勿重复提交')
    if (decision === 'reject') return finish('rejected')
    if (decision === 'defer') return finish('deferred')
    if (decision === 'revise') {
      const entry = candidate(input.entry, ctx.projects)
      check(identity(entry) === item.memoryId, '修改不能替换提案主题')
      const replacement = proposal(ctx, entry, item.day, revision(active, item.memoryId), item.proposalId)
      store(ctx, replacement)
      return finish('revised', { replacement: replacement.proposalId })
    }
    check(status !== 'stale', '主题基线已变化，请重新提案')
    check(validDate(input.expiresOn) && input.expiresOn > ctx.today, '须指定未来失效日')
    check(input.verifiedEvidence === item.entry.evidence, '采纳前须复核证据')
    const next = { ...item.entry, memoryId: item.memoryId, proposalId: item.proposalId, revision: item.baseRevision + 1,
      expiresOn: input.expiresOn, withdrawn: false }
    const version = await publish(ctx, active, next)
    return finish('accepted', { version })
  })
}
module.exports = { dream, review, list, ended }
