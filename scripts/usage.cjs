'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { MAX_INPUT, NAME, check, digest, folder, read, validDate } = require('./storage.cjs')
const { summarize } = require('./usage-stats.cjs')

const ID = /^[0-9]{4}-[0-9]{2}-[0-9]{2}_[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const INVALID = '使用事件异常或缺失，请核对本轮检索与反馈'
const VERDICTS = ['direct', 'lead', 'discard']
const MAX_ITEMS = 5
const keys = (value, names) => value && Object.keys(value).length === names.length && names.every(k => Object.hasOwn(value, k))
const ref = ({ memoryId, revision }) => ({ memoryId, revision })
const same = (a, b) => a.memoryId === b.memoryId && a.revision === b.revision

function origin(ctx, id) {
  check(typeof id === 'string' && ID.test(id), INVALID)
  const day = id.slice(0, 10)
  check(validDate(day) && day <= ctx.today, INVALID)
  return day
}
function directory(ctx, part) {
  const parent = path.join(ctx.root, 'state', 'usage')
  const dir = path.join(parent, part)
  for (const p of [parent, dir]) {
    const stat = fs.lstatSync(p, { throwIfNoEntry: false })
    if (!stat) return null
    check(stat.isDirectory(), INVALID)
  }
  return dir
}
function usageDays(ctx) {
  try {
    const dir = directory(ctx, '.')
    return dir ? fs.readdirSync(dir).filter(validDate) : []
  } catch {
    // 使用目录异常由本期 usageReport 标明；不能阻止候选补扫。
    return []
  }
}
// 同一调用同一阶段只发布一次。先写完临时文件再以硬链接排他发布，避免 NFS 并发追加或覆盖。
function append(ctx, part, name, data) {
  const dir = folder(ctx.root, 'state', 'usage', part)
  const file = path.join(dir, name)
  const temp = path.join(dir, randomUUID() + '.tmp')
  const body = JSON.stringify({ data, checksum: checksum(ctx, name, data) })
  try {
    fs.writeFileSync(temp, body, { flag: 'wx', mode: 0o600, flush: true })
    try { fs.linkSync(temp, file) }
    catch (error) {
      if (error.code !== 'EEXIST') throw error
      check(read(file, MAX_INPUT).toString() === body, '使用反馈与已有记录冲突，拒绝覆盖')
      return 'duplicate'
    }
    return 'recorded'
  } finally { fs.rmSync(temp, { force: true }) }
}
function checksum(ctx, name, data) {
  return digest(JSON.stringify([ctx.scope, ctx.agentId, name, data]))
}
function load(ctx, dir, name) {
  check(dir, INVALID)
  const { data, checksum: actual } = JSON.parse(read(path.join(dir, name), MAX_INPUT))
  check(actual === checksum(ctx, name, data), INVALID)
  return data
}
/** 每次显式登记的真实检索独立计数，即使查询相同。只保留顺序和版本，不保存查询或批次摘要。 */
function track(ctx, project, entries) {
  const id = ctx.today + '_' + randomUUID()
  append(ctx, ctx.today, id + '.recall.json', { project, items: entries.map(ref) })
  return id
}
function validSelection(indices, verdicts) {
  return Array.isArray(indices) && new Set(indices).size === indices.length &&
    indices.every(i => Number.isInteger(i) && verdicts[i] === 'direct')
}
function batch(ctx, id, project) {
  const dir = directory(ctx, origin(ctx, id))
  const { project: owner, items } = load(ctx, dir, id + '.recall.json')
  check(typeof owner === 'string' && NAME.test(owner) && (!project || owner === project), INVALID)
  check(Array.isArray(items) && items.length <= MAX_ITEMS, INVALID)
  for (const item of items) {
    check(keys(item, ['memoryId', 'revision']) && Number.isSafeInteger(item.revision) && item.revision > 0, INVALID)
    check(typeof item.memoryId === 'string' && item.memoryId.startsWith(owner + '/') && NAME.test(item.memoryId.slice(owner.length + 1)), INVALID)
  }
  const optional = suffix => {
    const name = id + suffix
    return fs.lstatSync(path.join(dir, name), { throwIfNoEntry: false }) ? load(ctx, dir, name) : null
  }
  const verdicts = optional('.assess.json')
  const adopted = optional('.adopted.json')
  if (verdicts !== null) {
    check(Array.isArray(verdicts) && verdicts.length > 0 && verdicts.length === items.length, INVALID)
    check(verdicts.every(v => VERDICTS.includes(v)), INVALID)
  }
  if (adopted !== null) check(verdicts && validSelection(adopted, verdicts), INVALID)
  return { project: owner, items, verdicts, adopted }
}
function recordAssessment(ctx, { usageId, project, results }) {
  const { items } = batch(ctx, usageId, project)
  check(items.length === results.length && items.every((entry, i) => same(entry, results[i])), INVALID)
  return append(ctx, origin(ctx, usageId), usageId + '.assess.json', results.map(r => r.verdict))
}
/** 核证后登记采用集合。纠偏只关联当时采用的版本，不能因后来修订或撤回而归给新版。 */
function feedback(ctx, { project, input, active }) {
  const correction = keys(input, ['usageId', 'corrected'])
  check(correction || keys(input, ['usageId', 'adopted']), INVALID)
  const { usageId: id } = input
  const { items, verdicts, adopted } = batch(ctx, id, project)
  const locate = value => {
    check(keys(value, ['memoryId', 'revision']), INVALID)
    const i = items.findIndex(item => same(item, value))
    check(i >= 0, INVALID)
    return i
  }
  if (correction) {
    const index = locate(input.corrected)
    check(adopted?.includes(index), '只能纠偏本轮已登记采用的记忆版本')
    const name = id + '.' + index + '.json'
    // 首次纠偏日期固定；按发生日链接，重试能补齐两步之间中断的日期索引。
    const receipts = folder(ctx.root, 'state', 'usage', 'corrections')
    const receipt = path.join(receipts, name)
    if (!fs.lstatSync(receipt, { throwIfNoEntry: false })) append(ctx, 'corrections', name, ctx.today)
    const day = load(ctx, receipts, name)
    check(validDate(day) && origin(ctx, id) <= day && day <= ctx.today, INVALID)
    const dir = folder(ctx.root, 'state', 'usage', day)
    try { fs.linkSync(receipt, path.join(dir, name)) }
    catch (error) {
      if (error.code !== 'EEXIST') throw error
      check(load(ctx, dir, name) === day, INVALID)
      return { status: 'duplicate' }
    }
    return { status: 'recorded' }
  }
  check(verdicts && Array.isArray(input.adopted), INVALID)
  const indices = input.adopted.map(locate).sort((a, b) => a - b)
  check(validSelection(indices, verdicts), '只允许登记本批直接支持的条目，不得重复')
  if (adopted === null) check(indices.every(i => active.some(entry => same(entry, items[i]))), '采用的记忆版本已失效')
  return { status: append(ctx, origin(ctx, id), id + '.adopted.json', indices) }
}

// 按检索日统计判断与采用，按反馈发生日统计纠偏。纠偏是稀疏事件，跨日重试也只计一次。
function events(ctx, day) {
  const batches = []
  const corrections = []
  const dir = directory(ctx, day)
  const files = dir ? fs.readdirSync(dir) : []
  const names = new Set(files)
  for (const name of files) {
    if (name.endsWith('.tmp')) continue
    const [id, phase, extension, ...extra] = name.split('.')
    check(extension === 'json' && !extra.length, INVALID)
    if (/^[0-9]$/.test(phase)) {
      check(origin(ctx, id) <= day && load(ctx, dir, name) === day, INVALID)
      const record = batch(ctx, id)
      const index = Number(phase)
      check(record.adopted?.includes(index), INVALID)
      if (ctx.projects.includes(record.project)) corrections.push(record.items[index])
      continue
    }
    check(origin(ctx, id) === day, INVALID)
    check(['recall', 'assess', 'adopted'].includes(phase) && names.has(id + '.recall.json'), INVALID)
    if (phase !== 'recall') continue
    const record = batch(ctx, id)
    if (ctx.projects.includes(record.project)) batches.push(record)
  }
  return { batches, corrections }
}
// 两种入口只读同一批事件；即时检查额外区分未判断与未登记，不改日报结构。
function aggregate(ctx, day, includeGaps) {
  try {
    const collectedAt = new Date(ctx.now).toISOString()
    const { batches, corrections } = events(ctx, day)
    const report = { status: 'ok', collectedAt, ...summarize(batches, corrections) }
    if (includeGaps) {
      report.unassessedBatches = batches.filter(b => b.items.length && b.verdicts === null).length
      report.unreportedBatches = batches.filter(b => b.verdicts !== null && b.adopted === null).length
    }
    return report
  } catch {
    return { status: 'unavailable' }
  }
}
/** 统计损坏不影响原有提案、审核和通知流程；不可用不能冒充零。 */
function usageReport(ctx, day) {
  return aggregate(ctx, day, false)
}
/** 仅供已授权维护流程只读检查，不扫描会话、补登记或生成日报。 */
function stats(ctx, day = ctx.today) {
  check(validDate(day) && day <= ctx.today, 'stats 只接受北京时间今天或过去的日期 YYYY-MM-DD')
  return { day, ...aggregate(ctx, day, true) }
}
module.exports = { MAX_ITEMS, track, recordAssessment, feedback, usageDays, usageReport, stats }
