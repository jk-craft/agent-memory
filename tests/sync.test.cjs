'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const timers = require('node:timers/promises')
const cli = require('../scripts/notify.cjs')
const { digest, Invalid } = require('../scripts/storage.cjs')
const { syncReview } = require('../scripts/sync.cjs')

const ctx = { projects: ['demo'], feishu: { appId: 'cli_demo', appName: '示例助手', recipientOpenId: 'ou_demo',
  recipientChatId: 'oc_demo', domain: 'example.feishu.cn', reportFolderToken: 'folderDemo',
  reviewBaseToken: 'baseDemo', reviewTableId: 'tblDemo' } }
const columns = ['生效状态', '我的补充', 'proposalDigest', '候选事实', 'proposalId', '证据', '我的决策', 'memoryId', 'baseRevision']
const schema = columns.map(name => ({ name, type: 'text' }))
schema.at(-1).type = 'number'
Object.assign(schema.find(f => f.name === '我的决策'), { type: 'select', options: ['修改', '采纳', '拒绝', '暂缓'].map(name => ({ name })) })

function proposal(n, status = 'pending') {
  return { proposalId: digest(`p${n}`), proposalDigest: digest(`d${n}`), memoryId: 'demo/cache', baseRevision: n,
    status, origin: 'private', entry: { project: 'demo', topic: 'cache', kind: 'rule', aliases: ['private'],
      condition: '超时', finding: '降级', exception: '豁免', evidence: 'src/Cache.java:12' } }
}
function row(p) {
  return { proposalId: p.proposalId, memoryId: p.memoryId, baseRevision: p.baseRevision, proposalDigest: p.proposalDigest,
    候选事实: '条件：超时\n结论：降级\n例外：豁免', 证据: p.entry.evidence, 生效状态: p.status }
}

function mockBase(t, initial = [], pageSize = 200) {
  const rows = new Map(initial.map((r, i) => [`rec${i}`, r]))
  const mock = { rows, offsets: [], writes: [], previews: [], dirs: [], delays: [], reads: 0 }
  t.mock.method(timers, 'setTimeout', async ms => { mock.delays.push(ms) })
  const bot = ['--as', 'bot', '--profile', 'test']
  t.mock.method(cli, 'botArgs', async appId => {
    assert.equal(appId, ctx.feishu.appId)
    return bot
  })
  t.mock.method(cli, 'lark', async (args, input, { cwd, maxOutput }) => {
    const cmd = args[1]
    const arg = key => args[args.indexOf(key) + 1]
    assert.equal(args[0], 'base')
    assert.equal(arg('--format'), 'json')
    assert.equal(arg('--base-token'), 'baseDemo')
    if (cmd !== '+table-list') assert.equal(arg('--table-id'), 'tblDemo')
    assert.deepEqual(args.slice(args.indexOf('--as'), args.indexOf('--as') + bot.length), bot)
    assert.ok(maxOutput > 65536)
    assert.equal(input, undefined)
    const reply = { ok: true, identity: 'bot' }
    if (cmd === '+table-list') reply.data = { items: [{ table_id: 'tblDemo' }] }
    else if (cmd === '+field-list') reply.data = { fields: structuredClone(schema) }
    else if (cmd === '+record-list') {
      const offset = Number(arg('--offset'))
      if (!offset) mock.reads++
      mock.offsets.push(offset)
      const fields = args.flatMap((a, i) => a === '--field-id' ? [args[i + 1]] : [])
      assert.deepEqual(fields.sort(), [...columns].sort())
      const page = [...rows].slice(offset, offset + Math.min(pageSize, Number(arg('--limit'))))
      reply.data = { fields: [...columns], field_type_list: schema.map(f => f.type), record_id_list: page.map(([id]) => id),
        data: page.map(([, r]) => columns.map(k => r[k] ?? null)), has_more: offset + page.length < rows.size, rev: rows.size }
    } else {
      const file = path.join(cwd, arg('--json').slice(1))
      mock.dirs.push(cwd)
      assert.equal(arg('--json'), '@./batch.json')
      if (process.platform !== 'win32') {
        assert.equal(fs.statSync(cwd).mode & 0o777, 0o700)
        assert.equal(fs.statSync(file).mode & 0o777, 0o600)
      }
      assert.ok(!args.join(' ').includes('超时'))
      const body = JSON.parse(fs.readFileSync(file, 'utf8'))
      const action = cmd === '+record-batch-create' ? 'create' : 'update'
      assert.equal(cmd, `+record-batch-${action}`)
      if (args.includes('--dry-run')) {
        mock.previews.push(body)
        const url = `/open-apis/base/v3/bases/baseDemo/tables/tblDemo/records/batch_${action}`
        reply.dry_run = true
        reply.data = { api: [{ method: 'POST', url, body }], context: { app_id: 'cli_demo' } }
      } else {
        assert.deepEqual(body, mock.previews[mock.writes.length])
        mock.writes.push(body)
        if (action === 'create') {
          const ids = body.create_records.map(record => {
            const id = `rec${rows.size}`
            rows.set(id, record)
            return id
          })
          reply.data = { record_id_list: ids, ignored_fields: [] }
        } else {
          for (const [id, delta] of Object.entries(body.update_records)) Object.assign(rows.get(id), delta)
          reply.data = {}
        }
      }
    }
    mock.change?.(cmd, reply)
    return reply
  })
  t.after(() => assert.ok(mock.dirs.every(dir => !fs.existsSync(dir))))
  return mock
}

function fails(items, expected = {}) {
  return assert.rejects(syncReview(ctx, items), error => {
    assert.ok(error instanceof Invalid)
    assert.doesNotMatch(error.message, /private|超时|baseDemo/)
    assert.partialDeepStrictEqual(JSON.parse(error.message), { ok: false, ...expected })
    return true
  })
}

test('隔离旧行只核对固定列摘要，不补建不更新，不计入可同步条目；错配依旧阻断', async t => {
  const { fixedDigest } = require('../scripts/review-row.cjs')
  const existing = { ...row(proposal(1, 'deferred')), 候选事实: '不应外发的模拟内容' }
  const missing = row(proposal(2))
  const mock = mockBase(t, [existing])
  const markers = [existing, missing].map(r => ({ proposalId: r.proposalId, status: 'isolated', fixedDigest: fixedDigest(r) }))
  const next = proposal(3)
  assert.deepEqual(await syncReview(ctx, [...markers, next]),
    { ok: true, total: 1, verified: 1, created: 1, updated: 0, unchanged: 0, isolated: 2 })
  assert.deepEqual(mock.writes, [{ create_records: [row(next)] }])
  assert.doesNotMatch(JSON.stringify(mock.previews), /不应外发/)
  mock.rows.get('rec0').证据 = 'Other.java:42'
  await fails([...markers, next], { stage: 'READ_BEFORE', reason: 'FIXED_FIELD_MISMATCH' })
  assert.equal(mock.writes.length, 1)
})

test('同步历史、仅更新状态、保留人工列；分页全量回读后重复执行不写', async t => {
  const past = proposal(0, 'withdrawn')
  const existing = proposal(1, 'deferred')
  const next = proposal(2)
  next.entry.sources = [{ type: 'owner', supports: 'intent' }, { type: 'document', ref: 'docs/Cache.md:3', supports: 'finding' }]
  const human = { 我的决策: ['采纳'], 我的补充: 'private' }
  const mock = mockBase(t, [{ ...row(past), ...human, 生效状态: 'accepted' }, row(existing)], 1)
  const items = [past, existing, next]
  assert.deepEqual(await syncReview(ctx, items), { ok: true, total: 3, created: 1, updated: 1, unchanged: 1, verified: 3 })
  assert.deepEqual(mock.offsets, [0, 1, 0, 1, 2])
  assert.deepEqual(mock.writes, [{ create_records: [{ ...row(next), 证据: 'src/Cache.java:12\ndocument docs/Cache.md:3 finding\nowner intent' }] },
    { update_records: { rec0: { 生效状态: 'withdrawn' } } }])
  assert.deepEqual(mock.rows.get('rec0'), { ...row(past), ...human })
  assert.deepEqual(await syncReview(ctx, items), { ok: true, total: 3, created: 0, updated: 0, unchanged: 3, verified: 3 })
  assert.equal(mock.previews.length, 2)
})

test('空矩阵与空提案，串行按 200 拆分创建和状态更新', async t => {
  const mock = mockBase(t)
  assert.deepEqual(await syncReview(ctx, []), { ok: true, total: 0, created: 0, updated: 0, unchanged: 0, verified: 0 })
  const items = Array.from({ length: 201 }, (_, i) => proposal(i))
  assert.equal((await syncReview(ctx, items)).created, 201)
  assert.equal((await syncReview(ctx, items.map(p => ({ ...p, status: 'stale' })))).updated, 201)
  assert.deepEqual(mock.writes.map(b => Object.keys(b.create_records ?? b.update_records).length), [200, 1, 200, 1])
  assert.deepEqual(mock.rows.get('rec0'), { ...row(items[0]), 生效状态: 'stale' })
})

test('重复、未知或冲突的行均在写前停止', async t => {
  const p = proposal(0)
  const mock = mockBase(t, [row(p)], 1)
  await fails([p, p])
  for (const key of ['proposalId', 'memoryId', 'baseRevision', 'proposalDigest', '候选事实', '证据', '生效状态']) {
    mock.rows.set('rec0', { ...row(p), [key]: 'private' })
    await fails([p, proposal(1)])
  }
  mock.rows.set('rec0', row(p))
  mock.rows.set('rec1', row(p))
  await fails([p, proposal(1)])
  assert.deepEqual(mock.previews, [])
})

test('拒绝错误身份、表、字段、残缺和无进展的分页', async t => {
  const mock = mockBase(t)
  for (const [command, mutate] of [
    ['+table-list', r => { r.identity = 'user' }], ['+table-list', r => { r.data.items = [] }],
    ['+field-list', r => { r.data.fields.pop() }], ['+record-list', r => { delete r.data.has_more }],
    ['+record-list', r => { r.data.has_more = true }], ['+record-list', r => { r.data.record_id_list.push('rec1') }],
    ['+record-list', r => { r.data.fields[0] = '证据' }], ['+record-list', r => { r.data.ignored_fields = ['private'] }],
  ]) {
    mock.change = (cmd, reply) => { if (cmd === command) mutate(reply) }
    await fails([proposal(1)])
  }
  assert.deepEqual(mock.previews, [])
})

for (const [reason, corrupt] of [
  ['预览不符', r => { if (r.dry_run) r.data.api[0].body = {} }],
  ['回执缺 ID', r => { if (!r.dry_run) r.data.record_id_list = [] }],
  ['回执含忽略列', r => { if (!r.dry_run) r.data.ignored_fields.push('private') }],
  ['回执错误 ID', r => { if (!r.dry_run) r.data.record_id_list = ['recOther'] }],
  ['写超时', r => { if (!r.dry_run) throw new Error('private') }],
]) {
  test(`${reason}：失败脱敏、清理文件、不重放`, async t => {
    const mock = mockBase(t)
    mock.change = (cmd, reply) => { if (cmd === '+record-batch-create') corrupt(reply) }
    await fails([proposal(0)])
    assert.equal(mock.previews.length, 1)
    assert.equal(mock.writes.length, reason === '预览不符' ? 0 : 1)
    assert.equal(mock.reads, reason === '预览不符' ? 1 : 2)
  })
}

test('跨页记录 ID 重复、版本变化或下一偏移错误，不能据此补建', async t => {
  const items = [proposal(0), proposal(1), proposal(2)]
  const mock = mockBase(t, items.slice(0, 2).map(row), 1)
  const wrongOffset = r => { r.next_offset = 0 }
  for (const mutate of [r => { r.record_id_list[0] = 'rec0' }, r => { r.rev++ }, wrongOffset]) {
    mock.change = (cmd, reply) => {
      if (cmd !== '+record-list') return
      if (!reply.data.has_more || mutate === wrongOffset) mutate(reply.data)
    }
    await fails(items)
  }
  assert.deepEqual(mock.previews, [])
})

test('拒绝重复创建 ID 和不匹配的更新回执，即使最终表内容正确', async t => {
  const items = [proposal(0), proposal(1)]
  const mock = mockBase(t)
  mock.change = (cmd, reply) => {
    if (reply.dry_run) return
    if (cmd === '+record-batch-create') reply.data.record_id_list = ['rec0', 'rec0']
    if (cmd === '+record-batch-update') reply.data.record_id_list = ['rec0', 'recOther']
  }
  await fails(items)
  await fails(items.map(p => ({ ...p, status: 'rejected' })))
  assert.equal(mock.writes.length, 2)
  assert.equal(mock.reads, 4)
})

test('更新回执带明确失败信号时仍然失败，不能因回读一致而放行', async t => {
  const mock = mockBase(t)
  for (const failure of [{ failed_count: 1 }, { partial: true }, { code: 123 }, { ignored_fields: ['private'] }]) {
    mock.rows.set('rec0', row(proposal(0)))
    mock.change = (cmd, reply) => {
      if (cmd === '+record-batch-update' && !reply.dry_run) reply.data = failure
    }
    await fails([proposal(0, 'deferred')], { stage: 'UPDATE_RECEIPT', updateAttempted: true, readbackMatched: 1 })
  }
  assert.deepEqual(mock.delays, [])
})

test('创建回执带扩展字段，新增和更新暂未可见时只复读，不重写', async t => {
  const items = [proposal(0, 'revised'), proposal(1), proposal(2), proposal(3)]
  const mock = mockBase(t, [{ ...row(items[0]), 生效状态: 'pending' }])
  mock.change = (cmd, reply) => {
    if (cmd === '+record-batch-create' && !reply.dry_run) reply.data.rev = 9
    if (cmd !== '+record-list' || mock.reads === 1) return
    if (mock.reads === 2) {
      reply.data.data.pop()
      reply.data.record_id_list.pop()
    }
    if (mock.reads <= 3) reply.data.data[0][0] = 'pending'
  }
  assert.deepEqual(await syncReview(ctx, items), { ok: true, total: 4, created: 3, updated: 1, unchanged: 0, verified: 4 })
  assert.deepEqual(mock.delays, [1000, 2000])
  assert.equal(mock.writes.length, 2)
})

test('两条新提案落表后回执异常：终止更新，下次只修复三条旧状态并保留人工列', async t => {
  const items = ['deferred', 'revised', 'revised', 'pending', 'pending'].map((status, i) => proposal(i, status))
  const human = ['暂缓', '采纳', '修改']
  const mock = mockBase(t, human.map((decision, i) => ({ ...row(items[i]), 生效状态: 'pending', 我的决策: [decision], 我的补充: 'private' })))
  mock.change = (cmd, reply) => {
    if (cmd === '+record-batch-create' && !reply.dry_run) reply.data = { record_id_list: [], rev: 9, private: 'private' }
  }
  await fails(items, { stage: 'CREATE_RECEIPT', reason: 'RECORD_ID_COUNT_MISMATCH', createAttempted: true,
    updateAttempted: false, expectedCount: 2, actualCount: 0, readbackMatched: 2,
    receiptFields: ['record_id_list', 'rev'], otherFieldCount: 1 })
  assert.equal(mock.writes.length, 1)
  assert.equal(mock.rows.size, 5)
  assert.deepEqual(await syncReview(ctx, items), { ok: true, total: 5, created: 0, updated: 3, unchanged: 2, verified: 5 })
  assert.deepEqual(mock.writes[1], { update_records: {
    rec0: { 生效状态: 'deferred' }, rec1: { 生效状态: 'revised' }, rec2: { 生效状态: 'revised' },
  } })
  assert.equal((await syncReview(ctx, items)).unchanged, 5)
  assert.equal(mock.writes.length, 2)
  assert.deepEqual([...mock.rows.values()].slice(0, 3).map(r => r.我的决策[0]), human)
})

test('创建成功后更新请求失败，诊断回读也失败时保留原始失败阶段', async t => {
  const mock = mockBase(t, [row(proposal(0))])
  mock.change = (cmd, reply) => {
    if (cmd === '+record-batch-update' && !reply.dry_run) throw new Error('private')
    if (cmd === '+record-list' && mock.reads > 1) throw new Error('private')
  }
  await fails([proposal(0, 'deferred'), proposal(1)], { stage: 'UPDATE_REQUEST', createAttempted: true,
    updateAttempted: true, readbackMatched: null })
  assert.equal(mock.writes.length, 2)
  assert.deepEqual(mock.delays, [])
})

test('新行一直不可见、更新一直为旧值时最多回读四次，不重复提交', async t => {
  const mock = mockBase(t, [row(proposal(0))])
  mock.change = (cmd, reply) => {
    if (cmd !== '+record-list' || mock.reads === 1) return
    reply.data.data.pop()
    reply.data.record_id_list.pop()
    reply.data.data[0][0] = 'pending'
  }
  await fails([proposal(0, 'revised'), proposal(1)], { stage: 'VERIFY', reason: 'READBACK_TIMEOUT', missingCreates: 1, staleUpdates: 1 })
  assert.deepEqual(mock.delays, [1000, 2000, 4000])
  assert.equal(mock.reads, 5)
  assert.equal(mock.writes.length, 2)
})

test('旧行丢失、ID 被替换、意外状态或证据冲突立即停止，不视为延迟', async t => {
  const p = proposal(0, 'accepted')
  const mock = mockBase(t)
  for (const [reason, mutate] of [
    ['EXISTING_ROW_MISSING', r => { r.data = []; r.record_id_list = [] }],
    ['RECORD_ID_MISMATCH', r => { r.record_id_list[0] = 'recOther' }],
    ['UNEXPECTED_STATUS', r => { r.data[0][0] = 'rejected' }],
    ['FIXED_FIELD_MISMATCH', r => { r.data[0][columns.indexOf('证据')] = 'private' }],
  ]) {
    mock.rows.set('rec0', { ...row(p), 生效状态: 'pending' })
    mock.change = (cmd, reply) => { if (cmd === '+record-list' && mock.reads % 2 === 0) mutate(reply.data) }
    await fails([p], { reason })
  }
  assert.deepEqual(mock.delays, [])
  assert.equal(mock.writes.length, 4)
})
