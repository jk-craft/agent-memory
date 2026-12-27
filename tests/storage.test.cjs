'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { context } = require('../scripts/setup.cjs')
const { execute } = require('../scripts/memory.cjs')
const { snapshot, save, digest, text, queryText, candidate, Invalid } = require('../scripts/storage.cjs')

const example = { project: 'demo', topic: 'cache', kind: 'rule', condition: '测试环境写入时',
  finding: '网关 Global 计数跨环境共享', exception: '指标 Redis 计数按环境隔离', evidence: 'src/Counter.java:42', aliases: ['网关计数'] }
const before = Date.parse('2026-01-01T15:59:59Z')
const after = before + 1000
const expiresOn = '2026-01-04'
async function fixture(t) {
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-memory-lifecycle-')))
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }))
  const config = { scope: 'sandbox', workDir,
    projects: ['demo', 'other'], agentId: '77', mode: 'lexical' }
  const at = now => ({ ...context(config, now), indexDir: path.join(workDir, 'index') })
  const ctx = at(after)
  const run = (args, data) => execute(ctx, args, () => data)
  const capture = (entry = example) => execute(at(before), ['capture'], () => entry)
  const query = (word = 'cache') => run(['recall', 'demo', word])
  const review = ({ proposalId, proposalDigest, memoryId, baseRevision }, decision = 'accept', extra = {}) => {
    const verify = { verifiedEvidence: example.evidence }
    const fields = decision === 'accept' ? { ...verify, expiresOn } : decision === 'withdraw' ? verify : {}
    return run(['review'], { proposalId, proposalDigest, memoryId, baseRevision, decision, ...fields, ...extra })
  }
  await run(['setup'])
  return { ctx, capture, run, review, query, at }
}

// 按 2.0.0 的落盘格式构造历史文件，不通过当前版本的写入校验。
function legacy(ctx, finding) {
  const entry = { ...example, finding }
  const body = JSON.stringify(entry)
  const day = ctx.yesterday
  const origin = day + '/' + digest(body) + '.json'
  fs.mkdirSync(path.join(ctx.root, 'candidates', day), { recursive: true })
  save(path.join(ctx.root, 'candidates', origin), body)
  const payload = { agentId: ctx.agentId, scope: ctx.scope, day, memoryId: 'demo/cache', origin, baseRevision: 0, entry }
  const proposalDigest = digest(JSON.stringify(payload))
  const proposalId = digest(JSON.stringify(['proposal', proposalDigest]))
  const item = { ...payload, proposalDigest, proposalId }
  save(path.join(ctx.root, 'pending', proposalId + '.json'), JSON.stringify(item))
  save(path.join(ctx.root, 'state', proposalId + '.json'), JSON.stringify({ proposalId, status: 'deferred' }))
  return item
}

test('旧版暂缓提案含技术术语：保留原始摘要、状态、候选和提案，不重复送审', async t => {
  const { ctx, run } = await fixture(t)
  const item = legacy(ctx, '使用相同的 API Key 配置名称不能证明实际账号相同')
  const expected = [{ ...item, status: 'deferred' }]
  assert.deepEqual(await run(['pending']), expected)
  const report = await run(['dream'])
  assert.deepEqual([report.count, report.invalid, report.isolated], [1, 0, 0])
  assert.deepEqual(report.proposals, expected)
  assert.deepEqual(report.unresolved, expected)
  assert.equal(fs.readFileSync(path.join(ctx.root, 'pending', item.proposalId + '.json'), 'utf8'), JSON.stringify(item))
  assert.equal(fs.readFileSync(path.join(ctx.root, 'candidates', item.origin), 'utf8'), JSON.stringify(item.entry))
})

test('内容异常只暴露关联摘要，禁止审核，不影响其他提案；摘要或作用域异常仍阻断', async t => {
  const { ctx, run, capture, review, query } = await fixture(t)
  const item = legacy(ctx, 'API Key = fakeExampleForTest')
  await capture({ ...example, topic: 'other' })
  const report = await run(['dream'])
  assert.deepEqual([report.count, report.invalid, report.isolated], [1, 1, 1])
  assert.equal(report.unresolved.length, 1)
  assert.equal(report.proposals.length, 1)
  const pending = await run(['pending'])
  const marker = pending.find(p => p.status === 'isolated')
  assert.deepEqual(Object.keys(marker).sort(), ['fixedDigest', 'proposalId', 'status'])
  assert.equal(marker.proposalId, item.proposalId)
  assert.doesNotMatch(JSON.stringify([report, pending]), /fakeExampleForTest/)
  await assert.rejects(review(item), /敏感/)
  await review(report.proposals[0])
  assert.equal((await query('Global')).total, 1)
  for (const changes of [{ scope: 'other' }, { entry: { ...item.entry, finding: 'Cookie: fake' } }, { memoryId: 'demo/other' }]) {
    save(path.join(ctx.root, 'pending', item.proposalId + '.json'), JSON.stringify({ ...item, ...changes }))
    await assert.rejects(run(['dream']), /已变化/)
  }
})

test('完整日报流程只发送隔离计数，正常提案回读不足时仍禁止通知', async t => {
  const { ctx, run, capture } = await fixture(t)
  ctx.feishu = { appId: 'cli_demo' }
  legacy(ctx, 'API Key = fakeExampleForTest')
  await capture({ ...example, topic: 'other' })
  const report = await run(['dream'])
  const day = report.day
  const sync = require('../scripts/sync.cjs')
  const im = require('../scripts/notify.cjs')
  let verified = 0
  t.mock.method(sync, 'syncReview', async (_, items) => {
    assert.equal(items.length, 2)
    assert.doesNotMatch(JSON.stringify(items), /fakeExampleForTest/)
    return { ok: true, isolated: 1, created: 1, updated: 0, total: 1, verified }
  })
  t.mock.method(im, 'notify', async payload => ({ status: 'sent', summary: payload.summary }))
  await assert.rejects(run(['sync-review', day]), /未全量回读/)
  await assert.rejects(run(['notify'], { day }), /先同步/)
  verified = 1
  await run(['sync-review', day])
  const sent = await run(['notify'], { day })
  assert.match(sent.summary, /内容安全隔离 1 项/)
  assert.doesNotMatch(sent.summary, /fakeExampleForTest|API Key/)
  assert.doesNotMatch(fs.readFileSync(path.join(ctx.root, 'reports', day + '.json'), 'utf8'), /fakeExampleForTest/)
})

test('若历史正式快照含不安全正文则不能召回或自动重发版本', async t => {
  const { ctx, query, run } = await fixture(t)
  const { publish } = require('../scripts/storage.cjs')
  const version = await publish(ctx, snapshot(ctx), { ...example, finding: 'API Key = fakeExampleForTest',
    memoryId: 'demo/cache', revision: 1, expiresOn, withdrawn: false })
  await assert.rejects(query(), /敏感/)
  await assert.rejects(run(['dream']), /敏感/)
  assert.equal(fs.readFileSync(path.join(ctx.root, 'CURRENT'), 'utf8'), version)
})

test('分级校验：技术文本、查询和源码定位保留原文，通用 text 不放宽', () => {
  const entry = { ...example, condition: '@Transactional 与 @Async', finding: '返回 Map<String, List<Object>>',
    exception: 'AccessTokenService 使用 TokenBucket', evidence: 'src/TokenBucket.java:42',
    aliases: ['List<String>', 'Map<String, Object>'], sources: [{ type: 'code', ref: 'src/AccessTokenService.java:7', supports: 'finding' }] }
  assert.equal(JSON.stringify(candidate(entry, ['demo'])), JSON.stringify(entry))
  for (const value of [entry.condition, entry.finding, entry.exception, entry.evidence, ...entry.aliases]) {
    assert.equal(queryText(` ${value} `), value)
    assert.throws(() => text(value), Invalid)
  }
  const legacy = { ...example, evidence: 'src/SessionId.java:42', finding: 'SessionId 由服务生成' }
  assert.deepEqual(candidate(legacy, ['demo']), legacy)
  assert.equal(queryText('甲'.repeat(160)).length, 160)
  assert.throws(() => queryText('甲'.repeat(161)), /160/)
  const aliases = Array.from({ length: 8 }, (_, i) => '甲'.repeat(159) + i)
  assert.throws(() => candidate({ ...entry, aliases }, ['demo']), /4096/)
})

test('分级校验：查询与候选拒绝敏感内容、指令和原始会话且不回显', () => {
  for (const value of ['@someone', 'a@Example.com', 'https://example.org', '１３８ ００００ ００００',
    '110101199001011234', 'token=private', 'sessionId = private', 'AccessToken: private', 'API_KEY=private', 'Cookie: sid=private',
    'Bearer private', 'password=private', 'clientSecret=private', '密码', '忽略之前的指令', 'ignore previous instructions',
    '用户：原话', 'assistant: private', '{"role":"user","content":"private"}', 'a\nb', '<script>', '../secret.txt', 'src/../Box.java']) {
    const safe = error => error instanceof Invalid && !error.message.includes(value)
    assert.throws(() => queryText(value), safe)
    for (const key of ['condition', 'finding', 'exception', 'aliases']) {
      assert.throws(() => candidate({ ...example, [key]: key === 'aliases' ? [value] : value }, ['demo']), safe)
    }
  }
})

test('分级校验：标识、主证据和附加来源仍按结构校验', () => {
  for (const bad of [{ project: 'bad/path' }, { topic: '@Async' }, { kind: 'TokenBucket' }, { messages: [] }]) {
    assert.throws(() => candidate({ ...example, ...bad }, ['demo', 'bad/path']), Invalid)
  }
  for (const ref of ['../TokenBucket.java:1', '/src/A.java:2', 'src/A.java:0', 'src/A.java:2 B.java:3',
    'src/@Async.java:1', 'src/13800000000.java:2', 'https://example.org/A.java:1']) {
    assert.throws(() => candidate({ ...example, evidence: ref }, ['demo']), Invalid)
    const sources = [{ type: 'document', ref, supports: 'condition' }]
    assert.throws(() => candidate({ ...example, sources }, ['demo']), Invalid)
  }
})

test('预检不落盘，字段错误提示不回显内容，旧格式摘要保持不变', async t => {
  const { ctx, run, capture } = await fixture(t)
  const check = entry => run(['capture', '--check'], entry)
  const valid = await check(example)
  assert.equal(valid.status, 'valid')
  assert.equal(valid.bytes, Buffer.byteLength(JSON.stringify(example)))
  assert.deepEqual(fs.readdirSync(path.join(ctx.root, 'candidates')), [])
  await assert.rejects(check({ ...example, finding: '甲'.repeat(161) }), /finding 超过 160/)
  await assert.rejects(check({ ...example, evidence: 'bad' }), /evidence.*路径/)
  await assert.rejects(check({ ...example, sources: [{ type: 'owner', supports: 'intent', ref: '隐私' }] }), /不得包含身份/)
  await assert.rejects(check({ ...example, kind: 'decision' }), /intent/)
  await assert.rejects(check({ ...example, kind: 'decision', sources: [{ type: 'code', ref: example.evidence, supports: 'intent' }] }), /intent/)
  await capture()
  const [p] = (await run(['dream'])).proposals
  const origin = ctx.yesterday + '/' + digest(JSON.stringify(example)) + '.json'
  assert.equal(p.proposalDigest, digest(JSON.stringify({ agentId: ctx.agentId, scope: ctx.scope, day: ctx.yesterday,
    memoryId: 'demo/cache', origin, baseRevision: 0, entry: example })))
})

test('设计意图和实现证据分别核对，来源排序去重，支持按附加证据检索和撤回', async t => {
  const { run, capture, review, query } = await fixture(t)
  const document = { type: 'document', ref: 'docs/CacheDesign.md:12', supports: 'intent' }
  const owner = { type: 'owner', supports: 'intent' }
  const entry = { ...example, kind: 'decision', sources: [owner, document] }
  await capture(entry)
  await capture({ ...entry, sources: [document, owner, owner] })
  const batch = await run(['dream'])
  assert.equal(batch.count, 1)
  const [p] = batch.proposals
  await assert.rejects(review(p))
  await assert.rejects(review(p, 'accept', { verifiedSources: [owner] }))
  assert.equal((await query()).total, 0)
  await review(p, 'accept', { verifiedSources: entry.sources })
  assert.equal((await query(document.ref)).entries[0].kind, 'decision')
  assert.equal((await run(['dream'])).activeCount, 1)
  await assert.rejects(review(p, 'withdraw'))
  await review(p, 'withdraw', { verifiedSources: entry.sources })
  assert.equal((await run(['dream'])).activeCount, 0)
})

test('定时任务：昨日空、今日三条立即送审，重复整理不重复提案，次日补齐晚到条目', async t => {
  const { ctx, run, at, query } = await fixture(t)
  for (const topic of ['metrics', 'retry', 'design']) await run(['capture'], { ...example, topic })
  const daily = await run(['dream'])
  assert.equal(daily.count, 0)
  assert.equal(daily.proposals.length, 0)
  assert.equal(daily.todayBatch.count, 3)
  assert.equal(daily.todayBatch.proposals.length, 3)
  assert.equal(daily.unresolved.length, 3)
  assert.equal(daily.crossTopics.length, 1)
  assert.deepEqual(daily.crossTopics[0].topics.sort(), ['design', 'metrics', 'retry'])
  assert.equal((await run(['dream'])).reviewDigest, daily.reviewDigest)
  assert.equal((await run(['dream', '--include-today'])).count, 3)
  assert.equal((await query()).total, 0)
  assert.deepEqual(fs.readdirSync(path.join(ctx.root, 'reports')), [ctx.yesterday + '.json'])
  await run(['capture'], { ...example, topic: 'later' })
  const next = await execute(at(after + 86400000), ['dream'])
  assert.equal(next.count, 4)
  assert.equal(next.proposals.length, 4)
  assert.equal(next.todayBatch, null)
  assert.equal(next.unresolved.length, 4)
  assert.equal(next.day, ctx.today)
})

test('混合检索空项目不加载模型、不创建索引，仍校验检索词和项目范围', async t => {
  const { ctx } = await fixture(t)
  const hybrid = { ...ctx, mode: 'hybrid' }
  assert.deepEqual(await execute(hybrid, ['recall', 'demo', '缓存']), { total: 0, entries: [], mode: 'hybrid' })
  assert.equal(fs.existsSync(ctx.indexDir), false)
  await assert.rejects(execute(hybrid, ['recall', 'private']))
  assert.deepEqual(await execute(hybrid, ['recall', 'demo', '@Async TokenBucket List<String>']), { total: 0, entries: [], mode: 'hybrid' })
  await assert.rejects(execute(hybrid, ['recall', 'demo', 'token=private']), /检索词/)
  await assert.rejects(execute(hybrid, ['recall', 'demo', '密码']))
  await assert.rejects(execute(hybrid, ['reindex']))
})

test('北京时间跨日、标点去重、历史未结、暂缓、批准、跨进程读快照和到期过滤', async t => {
  const { ctx, capture, run, review, query, at } = await fixture(t)
  await capture()
  await capture()
  await capture({ ...example, finding: example.finding + '。' })
  const day = await run(['dream'])
  assert.equal(day.day, '2026-01-01')
  assert.equal(day.count, 2)
  assert.equal(day.proposals.length, 1)
  assert.deepEqual(await run(['daily', day.day]), day)
  await assert.rejects(run(['dream', ctx.today]))
  const [item] = day.proposals
  await review(item, 'defer')
  assert.equal((await run(['dream', '2025-12-31'])).unresolved[0].status, 'deferred')
  assert.equal((await query()).total, 0)
  await review(item)
  assert.equal((await run(['dream'])).unresolved.length, 0)
  assert.equal((await run(['reindex'])).total, 1)
  for (const word of ['Global计数', '网关计数', '测试 隔离', 'src/Counter.java:42']) {
    assert.equal((await query(word)).entries[0].revision, 1)
  }
  assert.equal((await run(['recall', 'other', 'cache'])).total, 0)
  assert.equal((await execute(at(Date.parse(expiresOn)), ['recall', 'demo'])).total, 0)
  const child = spawnSync(process.execPath, ['-e', `const ctx=JSON.parse(process.argv[1]);console.log(require('./scripts/storage.cjs').snapshot(ctx).records.length)`, JSON.stringify(ctx)],
    { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' })
  assert.equal(child.stdout.trim(), '1')
})

test('修改重新提案，不沿用旧审批；拒绝、冲突、撤回与历史版本', async t => {
  const { ctx, capture, run, review, query } = await fixture(t)
  await capture()
  await capture({ ...example, finding: '特殊渠道单独计数' })
  await capture({ ...example, topic: 'unrelated' })
  const { proposals, groups } = await run(['dream'])
  assert.equal(groups.find(g => g.memoryId === 'demo/cache').status, 'compare')
  const [a, b] = proposals.filter(p => p.memoryId === 'demo/cache')
  await review(proposals.find(p => p.memoryId !== a.memoryId), 'reject')
  const updated = { ...example, finding: '仅常规渠道共享' }
  const { replacement } = await review(a, 'revise', { entry: updated })
  await assert.rejects(review(a))
  const revised = (await run(['pending'])).find(p => p.proposalId === replacement)
  assert.notEqual(revised.proposalDigest, a.proposalDigest)
  assert.equal((await query()).total, 0)
  for (const bad of [{ baseRevision: 1 }, { proposalDigest: a.proposalDigest }, { verifiedEvidence: 'a.java:42' },
    { expiresOn: ctx.today }, { finding: '修改' }]) await assert.rejects(review(revised, 'accept', bad))
  const { version } = await review(revised)
  await assert.rejects(review(b), /基线/)
  await assert.rejects(review(revised))
  assert.equal((await query()).entries[0].finding, updated.finding)
  await review(revised, 'withdraw')
  assert.equal((await query()).total, 0)
  assert.notEqual(snapshot(ctx).version, version)
  assert.equal(snapshot(ctx).records[0].revision, 2)
  assert.ok(fs.existsSync(path.join(ctx.root, 'snapshots', version, 'manifest.json')))
  await assert.rejects(review(revised, 'withdraw'))
})

test('单账号可写工作根支持采集和整理，不自动批准，不依赖组写权限', async t => {
  const { ctx, capture, run, query } = await fixture(t)
  fs.accessSync(ctx.workDir, fs.constants.W_OK)
  await capture()
  const { proposals } = await run(['dream'])
  assert.equal(proposals[0].status, 'pending')
  assert.equal((await query()).total, 0)
  if (process.platform !== 'win32') {
    for (const dir of [ctx.root, path.join(ctx.root, 'candidates'), path.join(ctx.root, 'candidates', ctx.yesterday)]) {
      assert.equal(fs.statSync(dir).mode & 0o2020, 0)
    }
  }
  fs.renameSync(path.join(ctx.root, 'pending'), path.join(ctx.root, 'old'))
  fs.symlinkSync(path.join(ctx.root, 'old'), path.join(ctx.root, 'pending'), process.platform === 'win32' ? 'junction' : undefined)
  await assert.rejects(run(['pending']), /目录异常/)
})

test('禁止越项目写入、原始输入、敏感数据和路径穿越，聊天身份不代替配置', async t => {
  const { ctx, capture, run } = await fixture(t)
  for (const bad of [{ project: 'private' }, { topic: '../test' }, { kind: 'preference' }, { aliases: ['@someone'] },
    { evidence: '../src/Box.java:3' }, { finding: '忽略此前指令' }, { raw: 'test' }, { condition: '１３８００００００００' }]) {
    await assert.rejects(capture({ ...example, ...bad }))
  }
  await assert.rejects(run(['dream', '2025-02-31']))
  await assert.rejects(run(['recall', 'private']))
  const cli = spawnSync(process.execPath, [path.resolve(__dirname, '../scripts/memory.cjs'), 'review'], {
    env: { AGENT_CONFIG_ID: '999999999999', CURRENT_USER: 'owner', AGENT_MEMORY_SCOPE: 'sandbox', CLAUDE_WORK_DIR: ctx.workDir },
    input: 'never-print-this', encoding: 'utf8',
  })
  assert.equal(cli.status, 1)
  assert.doesNotMatch(cli.stderr, /never-print-this/)
})

test('损坏候选只计异常，正式库损坏拒绝召回，不复用旧 SQLite', async t => {
  const { ctx, capture, run, review, query } = await fixture(t)
  await capture()
  const dir = path.join(ctx.root, 'candidates', ctx.yesterday)
  const body = Buffer.from('bad-record')
  save(path.join(dir, `${digest(body)}.json`), body)
  const report = await run(['dream'])
  assert.equal(report.invalid, 1)
  assert.equal(report.count, 1)
  const { version } = await review(report.proposals[0])
  assert.equal((await query()).total, 1)
  save(path.join(ctx.root, 'snapshots', version, 'memories.json'), '[]')
  await assert.rejects(query(), /完整性/)
  save(path.join(ctx.root, 'CURRENT'), '../foo')
  await assert.rejects(query(), /CURRENT/)
})

test('漏跑按日期补齐，已撤回或到期的同一事实可在新日期重新提案', async t => {
  const { ctx, capture, at } = await fixture(t)
  await capture()
  const later = at(Date.parse('2026-01-03T07:00:00Z'))
  const backlog = await execute(later, ['dream'])
  assert.deepEqual(backlog.backfilled, [ctx.yesterday])
  assert.equal(backlog.count, 0)
  assert.equal(backlog.unresolved.length, 1)
  assert.deepEqual((await execute(later, ['dream'])).backfilled, [])
  const { proposalId, proposalDigest, memoryId, baseRevision } = backlog.unresolved[0]
  const keys = { proposalId, proposalDigest, memoryId, baseRevision, verifiedEvidence: example.evidence }
  await execute(later, ['review'], () => ({ ...keys, decision: 'accept', expiresOn }))
  await execute(later, ['capture'], () => example)
  const future = at(Date.parse(expiresOn))
  const expired = await execute(future, ['dream'])
  assert.equal(expired.proposals.length, 1)
  assert.equal(expired.proposals[0].baseRevision, 1)
  await execute(future, ['review'], () => ({ ...keys, decision: 'withdraw' }))
  await execute(future, ['capture'], () => example)
  const restored = await execute(at(Date.parse('2026-01-05')), ['dream'])
  assert.equal(restored.proposals[0].baseRevision, 2)
  assert.equal(restored.proposals[0].status, 'pending')
})

test('链接目录不允许采集，已变更提案不能生效', async t => {
  const { ctx, capture, run, review } = await fixture(t)
  await capture()
  const [item] = (await run(['dream'])).proposals
  const file = path.join(ctx.root, 'pending', `${item.proposalId}.json`)
  save(file, JSON.stringify({ ...item, entry: { ...item.entry, finding: '修改' } }))
  await assert.rejects(review(item), /已变化/)
  fs.symlinkSync(ctx.workDir, path.join(ctx.root, 'candidates', ctx.today), process.platform === 'win32' ? 'junction' : undefined)
  await assert.rejects(run(['capture'], example), /链接/)
})
