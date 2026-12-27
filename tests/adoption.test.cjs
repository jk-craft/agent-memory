'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execute } = require('../scripts/memory.cjs')
const { publish, snapshot, identity, Invalid } = require('../scripts/storage.cjs')
const { context } = require('../scripts/setup.cjs')
const { batchId, judgement } = require('../scripts/adoption.cjs')

const direct = { verdict: 'direct', reason: 'answers', field: 'exception' }
const lead = { verdict: 'lead', reason: 'context', field: 'finding' }
const discard = { verdict: 'discard', reason: 'attribute', field: 'condition' }
const project = 'demo'
const query = '全局限流'

const SAMPLES = [
  {
    project,
    topic: 'cache-metrics-isolation',
    kind: 'rule',
    condition: '测试环境统计缓存命中率时',
    finding: '三类指标的 Redis 计数按环境隔离。',
    exception: '不涵盖网关全局限流。',
    evidence: 'example/MetricsRedisService.java:209',
    aliases: ['MetricsRedisService', '指标计数隔离'],
  },
  {
    project,
    topic: 'global-limiter-shared-design',
    kind: 'decision',
    condition: '判断全局限流跨环境共享的设计意图时',
    finding: '网关全局限流刻意跨环境共享，并非遗漏环境隔离。',
    exception: '当前实际影响需另行核实，不能从设计意图推断。',
    evidence: 'example/GlobalRateLimiter.java:12',
    aliases: ['GlobalRateLimiter', '全局限流'],
    sources: [{ type: 'owner', supports: 'intent' }],
  },
]

async function fixture(t) {
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adoption-test-')))
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }))
  const ctx = { ...context({ workDir, projects: [project, 'other'], agentId: '1', scope: 'test', mode: 'lexical' }),
    indexDir: path.join(workDir, 'index') }
  await execute(ctx, ['setup'])
  const entries = SAMPLES.map(item => ({ ...item, memoryId: identity(item), revision: 1, expiresOn: '2099-01-01', withdrawn: false }))
  for (const e of entries) await publish(ctx, snapshot(ctx), e)
  const decisions = entries.map(({ memoryId, revision }, i) => ({ memoryId, revision, ...(i ? lead : direct) }))
  const batch = batchId(snapshot(ctx).version, project, query, entries)
  const run = (input, overrides = {}) => execute({ ...ctx, ...overrides }, ['assess', project, query], () => input)
  return { ctx, entries, decisions, batch, run }
}

test('真实 recall → assess：核原文，不读模型、不写状态或向量，无检索词不发批次', async t => {
  const { ctx, run } = await fixture(t)
  const before = snapshot(ctx)
  const { batch, entries } = await execute(ctx, ['recall', project, query])
  assert.ok(entries.length)
  assert.match(batch, /^[a-f0-9]{64}$/)
  assert.equal((await execute(ctx, ['recall', project])).batch, undefined)
  const decisions = entries.map(({ memoryId, revision }) => ({ memoryId, revision, ...direct }))
  const { results } = await run({ batch, decisions }, { mode: 'hybrid' })
  assert.deepEqual(results.map(r => r.quote), entries.map(e => e.exception))
  assert.deepEqual(results.map(r => r.evidence), entries.map(e => e.evidence))
  assert.deepEqual(snapshot(ctx), before)
  assert.equal(judgement(entries[0], discard).quote, entries[0].condition)
})

test('拒绝重复、丢项、换序、换查询、跨项目、过期、伪造引文和自由文本，不回显输入', async t => {
  const { ctx, run, decisions, batch } = await fixture(t)
  const [a, b] = decisions
  const invalid = error => error instanceof Invalid && !error.message.includes('private')
  for (const list of [[], [a], [a, a], [b, a], [a, b, a, b, a, b]]) {
    await assert.rejects(run({ batch, decisions: list }), invalid)
  }
  for (const change of [{ revision: 2 }, { memoryId: 'other/name' }, { verdict: 'accept' }, { reason: 'attribute' },
    { quote: 'private' }, { verdict: 'constructor' }, { field: 'evidence' }, { reason: 'private' }]) {
    await assert.rejects(run({ batch, decisions: [{ ...a, ...change }, b] }), invalid)
  }
  const input = { batch, decisions }
  await assert.rejects(run({ ...input, query: 'private' }), invalid)
  await assert.rejects(run(input, { today: '2099-01-01' }), invalid)
  for (const args of [[project, '不同'], [project], ['other', query], ['private', query], [project, 'token=private']]) {
    await assert.rejects(execute(ctx, ['assess', ...args], () => input), invalid)
  }
})

test('快照变化或撤回后拒绝旧批次', async t => {
  const { ctx, entries, run, decisions, batch } = await fixture(t)
  await publish(ctx, snapshot(ctx), { ...entries[0], topic: 'extra', memoryId: project + '/extra' })
  await assert.rejects(run({ batch, decisions }), /批次/)
  await publish(ctx, snapshot(ctx), { ...entries[0], withdrawn: true, revision: 2 })
  await assert.rejects(run({ batch, decisions }), /失效/)
})
