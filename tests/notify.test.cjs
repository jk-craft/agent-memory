'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const childProcess = require('node:child_process')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { PassThrough } = require('node:stream')
const { baseList, botArgs, inspectFeishu, lark, notify, reviewFields } = require('../scripts/notify.cjs')

const input = { day: '2026-02-28', summary: '候选 3 条，待复核 2 条。', reportUrl: 'https://example.feishu.cn/docx/demoDoc' }
const bot = { appId: 'cli_demo', identity: 'bot', available: true, profile: 'test-profile' }
const receipt = { ok: true, identity: 'bot', data: { chat_id: 'oc_demo', message_id: 'om_demo' } }

const messages = '/open-apis/im/v1/messages'
const expectedText = `【示例助手】${input.day}｜Agent 每日记忆进化报告\n${input.summary}\n日报：${input.reportUrl}\n审核：https://example.feishu.cn/base/baseDemo?table=tblDemo`
const injected = { ...bot, profile: '', tokenStatus: 'ready' }
function response(data) { return { ok: true, identity: 'bot', data } }
function preview({ args, body }) {
  const api = [{ method: args[1], url: args[2], params: JSON.parse(args[args.indexOf('--params') + 1]), body: JSON.parse(body) }]
  return { ...response({ api, context: { app_id: bot.appId } }), dry_run: true }
}
function readback(content) {
  return response({ items: [{ ...receipt.data, msg_type: 'text', deleted: false, body: { content } }] })
}
function isSend({ args }) { return args[1] === 'POST' && !args.includes('--dry-run') }
function inspectionReplies() {
  const fields = ['proposalId', 'memoryId', 'proposalDigest', '候选事实', '证据', '我的补充', '生效状态']
    .map(name => ({ name, type: 'text' }))
  fields.push({ name: 'baseRevision', type: 'number' }, { name: '我的决策', type: 'select', multiple: false,
    options: ['修改', '拒绝', '暂缓', '采纳'].map(name => ({ name })) })
  return {
    drive: response({ files: [{ token: 'docPrivate', owner_id: 'ou_private' }], has_more: true }),
    '+table-list': response({ tables: [{ id: 'tblOther' }, { id: 'tblDemo' }] }),
    '+field-list': response({ fields }),
    '+record-list': response({ fields: ['proposalId'], field_id_list: ['fldDemo'], field_type_list: ['text'],
      record_id_list: ['recPrivate'], data: [['private proposal']], has_more: true }),
  }
}

function setup(t) {
  const appId = process.env.LARKSUITE_CLI_APP_ID
  delete process.env.LARKSUITE_CLI_APP_ID
  t.after(() => {
    if (appId === undefined) delete process.env.LARKSUITE_CLI_APP_ID
    else process.env.LARKSUITE_CLI_APP_ID = appId
  })
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notify-test-'))
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }))
  const options = {
    stateDir, agentId: '123', feishu: {
      appId: bot.appId, appName: '示例助手', recipientOpenId: 'ou_demo', recipientChatId: 'oc_demo',
      domain: 'example.feishu.cn', reportFolderToken: 'folderDemo', reviewBaseToken: 'baseDemo', reviewTableId: 'tblDemo',
    },
  }
  const calls = []
  const replies = { whoami: bot, preview, POST: receipt, GET: () => readback(JSON.parse(calls.at(-2).body).content) }
  t.mock.method(childProcess, 'spawn', (cmd, args, opts) => {
    const child = new EventEmitter()
    child.stdin = new PassThrough()
    child.stdout = new PassThrough()
    const call = { cmd, args, opts, body: '', files: fs.readdirSync(stateDir) }
    calls.push(call)
    child.stdin.on('data', chunk => { call.body += chunk })
    const key = args.includes('--dry-run') ? 'preview' : ['base', 'api'].includes(args[0]) ? args[1] : args[0]
    child.kill = () => child.emit('close', null)
    queueMicrotask(() => {
      const reply = typeof replies[key] === 'function' ? replies[key](call) : replies[key]
      if (reply instanceof Error) return child.emit('error', reply)
      child.stdout.end(typeof reply === 'string' ? reply : JSON.stringify(reply))
      child.emit('close', reply?.exitCode ?? 0)
    })
    return child
  })
  return { options, calls, replies }
}

test('内置日报标点只处理正文，保留链接、定位、版本号和代码块', () => {
  const { normalizeReport } = require('../scripts/normalize-report.cjs')
  const data = '<a href="https://example.test/a?x=1&amp;y=2">审核表</a> 1.0.93 src/Q.java:42 <code>中文:test!</code>'
  const xml = normalizeReport('<p>建议:先核对,再处理(待审).请看"证据"!</p>' + data)
  assert.equal(xml, '<p>建议：先核对，再处理（待审）。请看“证据”！</p>' + data)
  assert.equal(normalizeReport(xml), xml)
})

test('模拟定时任务：昨日零条、今日三条，同步回读后私聊；重跑不重复，状态变化或回读失败拦截发送', async t => {
  const { options, calls, replies } = setup(t)
  const { execute } = require('../scripts/memory.cjs')
  const { context } = require('../scripts/setup.cjs')
  const ctx = context({ workDir: fs.realpathSync(options.stateDir), agentId: options.agentId, scope: 'test',
    projects: ['demo'], mode: 'lexical', feishu: options.feishu }, Date.parse('2026-03-01T01:30:00Z'))
  const run = (args, value) => execute(ctx, args, () => value)
  await run(['setup'])
  const rows = []
  Object.assign(replies, inspectionReplies())
  const fields = replies['+field-list'].data.fields.map(f => f.name)
  const records = () => rows.map((_, i) => 'rec' + i)
  replies['+record-list'] = () => response({ fields, data: rows.map(row => fields.map(k => row[k] ?? null)),
    record_id_list: records(), has_more: false })
  const batch = call => JSON.parse(fs.readFileSync(path.join(call.opts.cwd, 'batch.json')))
  replies.preview = call => call.args[0] === 'api' ? preview(call) : { dry_run: true,
    ...response({ api: [{ method: 'POST', url: '/open-apis/base/v3/bases/baseDemo/tables/tblDemo/records/batch_create',
      body: batch(call) }] }) }
  replies['+record-batch-create'] = call => {
    rows.push(...batch(call).create_records)
    return response({ record_id_list: records() })
  }
  for (const topic of ['cache', 'retry', 'design']) {
    await run(['capture'], { topic, project: 'demo', kind: 'rule', condition: '调用时', finding: '内部候选内容',
      exception: '例外', evidence: 'Cache.java:9' })
  }
  const prior = { ...ctx, today: ctx.yesterday, yesterday: '2026-02-27' }
  await execute(prior, ['recall', 'demo', 'internalquery', '--track'])
  const { day, unresolved } = await run(['dream'])
  const payload = { day, reportUrl: input.reportUrl }
  const send = () => run(['notify'], payload)
  await assert.rejects(send(), /先同步/)
  const result = await run(['sync-review', day])
  assert.equal(result.verified, 3)
  assert.equal(rows.length, 3)
  assert.ok(rows.every(row => row.生效状态 === 'pending'))
  assert.match(result.summary, /报告日候选 0.*今日.*候选 3.*新增 3.*未结 3.*有效记忆 0/)
  await assert.rejects(run(['notify'], { ...payload, summary: '错误摘要' }), /不一致/)
  await assert.rejects(execute({ ...ctx, feishu: { ...ctx.feishu, recipientOpenId: 'ou_other' } }, ['notify'], () => payload), /先同步/)
  assert.equal((await send()).status, 'sent')
  const text = JSON.parse(JSON.parse(calls.find(isSend).body).content).text
  assert.ok(text.includes(result.summary) && text.includes(input.reportUrl) && text.includes('/base/baseDemo?table=tblDemo'))
  assert.ok(!text.includes('内部候选内容') && !text.includes('internalquery'))
  assert.match(text, /报告日记录检索 1 次，命中 0 次；登记采用 0 条，纠偏 0 条/)
  await run(['dream'])
  await assert.rejects(send(), /先同步/)
  const again = await run(['sync-review', day])
  assert.equal(again.unchanged, 3)
  assert.equal((await send()).status, 'already_sent')
  const { proposalId, memoryId, baseRevision, proposalDigest } = unresolved[0]
  await run(['review'], { proposalId, memoryId, baseRevision, proposalDigest, decision: 'defer' })
  await assert.rejects(send(), /重新整理/)
  await run(['dream'])
  rows.find(row => row.proposalId === proposalId).生效状态 = 'deferred'
  await run(['sync-review', day])
  rows[0].证据 = 'Other.java:8'
  await assert.rejects(run(['sync-review', day]))
  await assert.rejects(send(), /先同步/)
  assert.equal(calls.filter(isSend).length, 1)
})

test('核对应用后只向固定 openId 私聊，正文走 stdin，按日保存脱敏回执', async t => {
  const { options, calls } = setup(t)
  assert.deepEqual(await notify(input, options), { day: input.day, status: 'sent' })
  assert.equal(calls.length, 4)
  const [check, dry, send, get] = calls
  for (const call of calls) {
    assert.equal(call.cmd, 'lark-cli')
    assert.equal(call.opts.shell, false)
    assert.equal(call.opts.stdio[2], 'ignore')
    assert.ok(call.opts.timeout > 0)
  }
  assert.deepEqual(check.args, ['whoami', '--as', 'bot'])
  const suffix = ['--as', 'bot', '--profile', bot.profile, '--format', 'json']
  assert.deepEqual(send.args, ['api', 'POST', messages, '--params', '{"receive_id_type":"open_id"}', '--data', '-', ...suffix])
  assert.deepEqual(dry.args, [...send.args, '--dry-run'])
  assert.deepEqual(get.args, ['api', 'GET', `${messages}/om_demo`, ...suffix])
  assert.equal(get.body, '')
  assert.equal(dry.body, send.body)
  assert.deepEqual(JSON.parse(send.body), { receive_id: 'ou_demo', msg_type: 'text', content: JSON.stringify({ text: expectedText }),
    uuid: '20be6a3a4ef6d3fbc20cf9053cd8db6811bd2f01' })
  assert.deepEqual(dry.files, [`${input.day}.status`])
  assert.deepEqual(send.files, [`${input.day}.status`])
  const file = path.join(options.stateDir, send.files[0])
  assert.equal(fs.readFileSync(file, 'utf8'), 'sent\n')
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0)
  assert.deepEqual(await notify({ ...input, summary: '修订版' }, options), { day: input.day, status: 'already_sent' })
  assert.equal(calls.length, 4)
  assert.equal((await notify({ ...input, day: '2026-03-01' }, options)).status, 'sent')
  assert.notEqual(JSON.parse(calls[6].body).uuid, JSON.parse(send.body).uuid)
})

test('拒绝覆盖目标、异常日期、非规范日报链接和不安全摘要', async t => {
  const { options, calls } = setup(t)
  const invalid = [null, { ...input, recipientOpenId: 'ou_other' }, { ...input, chatId: 'oc_other' },
    { ...input, day: '2026-02-29' }, { ...input, day: '../2026-02-28' },
    ...['', '  ', '换\n行', '<at user_id="all">', 'https://example.org', '私密令牌 token', 'x'.repeat(500)]
      .map(summary => ({ ...input, summary })),
    ...['http://example.feishu.cn/docx/D', 'https://example.feishu.cn.evil.test/docx/D',
      'https://example.feishu.cn@other.test/docx/D', 'https://example.feishu.cn/wiki/D',
      `${input.reportUrl}?next=evil`, `${input.reportUrl}#x`, `${input.reportUrl}/../D`, `${input.reportUrl}%0a`]
      .map(reportUrl => ({ ...input, reportUrl }))]
  for (const value of invalid) await assert.rejects(notify(value, options), /^Error: 通知参数、配置或状态目录无效$/)
  for (const override of [{ domain: 'https://example.feishu.cn' }, { recipientOpenId: 'oc_other' },
    { recipientChatId: '' }, { reviewBaseToken: 'bad/path' }, { reviewTableId: 'tblDemo&other' }]) {
    await assert.rejects(notify(input, { ...options, feishu: { ...options.feishu, ...override } }))
  }
  assert.equal(calls.length, 0)
  assert.deepEqual(fs.readdirSync(options.stateDir), [])
})

test('身份不明、应用不符或 CLI 异常不占发送名额，不暴露输入', async t => {
  const { options, replies, calls } = setup(t)
  for (const reply of [{ ...bot, identity: 'user' }, { ...bot, available: false }, { ...bot, appId: 'cli_other' },
    { ...bot, ok: false }, { ...bot, profile: '' }, { ...bot, exitCode: 1 }, 'raw private output', new Error('raw private error')]) {
    replies.whoami = reply
    await assert.rejects(notify(input, options), /^Error: 飞书机器人身份核验失败，未发送$/)
  }
  assert.ok(calls.every(call => call.args[0] === 'whoami'))
  assert.deepEqual(fs.readdirSync(options.stateDir), [])
  replies.whoami = bot
  assert.equal((await notify(input, options)).status, 'sent')
})

test('宿主环境仅在注入应用匹配且 ready 时省略 profile，仍以 bot 私聊', async t => {
  const { options, calls, replies } = setup(t)
  process.env.LARKSUITE_CLI_APP_ID = bot.appId
  for (const bad of [{ ...injected, tokenStatus: 'expired' }, { ...bot, profile: '' }, { ...injected, profile: ' ' },
    { ...injected, appId: 'cli_other' }, { ...injected, profile: null }, { ...injected, identity: 'user' }]) {
    replies.whoami = bad
    await assert.rejects(notify(input, options), /身份核验失败/)
  }
  assert.deepEqual(fs.readdirSync(options.stateDir), [])
  replies.whoami = injected
  assert.equal((await notify(input, options)).status, 'sent')
  assert.ok(calls.slice(0, -3).every(call => call.args.join(' ') === 'whoami --as bot'))
  for (const { args } of calls.slice(-3)) {
    assert.equal(args[0], 'api')
    assert.equal(args[args.indexOf('--as') + 1], 'bot')
    assert.ok(!args.includes('--profile'))
  }
})

test('未注入应用不能用空 profile；命名 profile 也不得覆盖不匹配的环境', async t => {
  const { options, calls, replies } = setup(t)
  replies.whoami = injected
  assert.equal((await inspectFeishu(options.feishu)).bot, false)
  await assert.rejects(notify(input, options), /身份核验失败/)
  replies.whoami = bot
  process.env.LARKSUITE_CLI_APP_ID = 'cli_other'
  assert.equal((await inspectFeishu(options.feishu)).bot, false)
  await assert.rejects(notify(input, options), /身份核验失败/)
  assert.equal(calls.length, 2)
  assert.deepEqual(fs.readdirSync(options.stateDir), [])
})

const inspected = { ok: true, config: true, bot: true, folder: true, table: true, fields: true, records: true }

test('只读检查显式绑定 bot、profile、专用目录与审核表，最小投影且不返回原始数据', async t => {
  const { options, calls, replies } = setup(t)
  process.env.LARKSUITE_CLI_APP_ID = bot.appId
  Object.assign(replies, inspectionReplies())
  assert.deepEqual(await inspectFeishu(options.feishu), inspected)
  const suffix = ['--as', 'bot', '--profile', bot.profile, '--format', 'json']
  const table = ['--base-token', 'baseDemo', '--table-id', 'tblDemo']
  assert.deepEqual(calls.map(call => call.args), [
    ['whoami', '--as', 'bot'],
    ['drive', 'files', 'list', '--folder-token', 'folderDemo', '--page-size', '1', ...suffix],
    ['base', '+table-list', '--base-token', 'baseDemo', ...suffix],
    ['base', '+field-list', ...table, ...suffix],
    ['base', '+record-list', ...table, '--field-id', 'proposalId', '--limit', '1', ...suffix],
  ])
  assert.ok(calls.every(call => call.cmd === 'lark-cli' && !call.body && call.opts.stdio[2] === 'ignore'))
  assert.deepEqual(fs.readdirSync(options.stateDir), [])
})

test('注入身份检查所有命令均省略 profile，空文件夹和空记录矩阵也能通过', async t => {
  const { options, calls, replies } = setup(t)
  process.env.LARKSUITE_CLI_APP_ID = bot.appId
  const fields = inspectionReplies()['+field-list'].data.fields
  delete fields.at(-1).multiple
  replies.whoami = injected
  replies.drive = response({ files: [] })
  replies['+table-list'] = response({ items: [{ table_id: 'tblDemo' }] })
  replies['+field-list'] = response({ items: fields })
  replies['+record-list'] = response({ fields: ['proposalId'], record_id_list: [], data: [] })
  assert.deepEqual(await inspectFeishu(options.feishu), inspected)
  for (const { args } of calls) {
    assert.equal(args.filter(arg => arg === '--as').length, 1)
    assert.equal(args[args.indexOf('--as') + 1], 'bot')
    assert.ok(!args.includes('--profile'))
  }
})

test('检查遇到配置、身份、权限、回包或矩阵异常即停止，只返回布尔阶段', async t => {
  const { options, calls, replies } = setup(t)
  for (const value of [null, { ...options.feishu, reportFolderToken: '' }, { ...options.feishu, secret: 'private' }]) {
    assert.equal((await inspectFeishu(value)).config, false)
  }
  assert.equal(calls.length, 0)
  const steps = ['whoami', 'drive', '+table-list', '+field-list', '+record-list']
  const failures = [
    ['whoami', new Error('/private/path')], ['whoami', { ...bot, available: 'true' }],
    ['drive', { ...response({ files: [] }), identity: 'user' }], ['drive', response({ files: [null] })],
    ['drive', response({ files: [{ token: 'docPrivate', parent_token: 'folderOther' }] })],
    ['drive', { ...response({ files: [] }), ok: false }], ['drive', 'private error'],
    ['+table-list', response({ tables: [{ id: 'tblOther', name: 'tblDemo' }] })],
    ['+table-list', response({ tables: [{ id: 'tblDemo', table_id: 'tblOther' }] })],
    ['+field-list', { ...inspectionReplies()['+field-list'], exitCode: 1 }],
    ['+record-list', response({})], ['+record-list', response({ data: [], fields: ['proposalId'], record_id_list: ['rec'] })],
    ['+record-list', response({ data: ['private'], fields: ['proposalId'], record_id_list: ['rec'] })],
    ['+record-list', response({ ...inspectionReplies()['+record-list'].data, ignored_fields: ['proposalId'] })],
    ['+record-list', { ...inspectionReplies()['+record-list'], identity: 'user' }],
  ]
  for (const [step, failure] of failures) {
    calls.length = 0
    Object.assign(replies, inspectionReplies(), { whoami: bot, [step]: failure })
    const result = await inspectFeishu(options.feishu)
    const passed = steps.indexOf(step)
    assert.equal(calls.length, passed + 1)
    assert.deepEqual(result, { ok: false, config: true, bot: passed > 0, folder: passed > 1,
      table: passed > 2, fields: passed > 3, records: false })
  }
})

test('拒绝缺列、错型、重名、多选、动态选项以及不完整或重复的审核选项', async t => {
  const { options, calls, replies } = setup(t)
  const { fields } = inspectionReplies()['+field-list'].data
  const select = fields.at(-1)
  const invalid = [fields.slice(1), [...fields, fields[0]],
    ...fields.map(field => fields.map(item => item === field ? { ...item, type: 'formula' } : item)),
    ...[{ multiple: true }, { multiple: 'false' }, { dynamic_options_source: {} }, { options: [] },
      { options: [...select.options.slice(1), select.options[1]] }, { options: [{ name: '未知' }, ...select.options] }]
      .map(change => [...fields.slice(0, -1), { ...select, ...change }])]
  Object.assign(replies, inspectionReplies())
  for (const value of invalid) {
    replies['+field-list'] = response({ fields: value })
    assert.equal((await inspectFeishu(options.feishu)).fields, false)
    assert.equal(calls.at(-1).args[1], '+field-list')
  }
})

test('短横线回归：预览正文为短横线不提交，回读只有短横线不报已发、不补发', async t => {
  const { options, replies, calls } = setup(t)
  const dash = JSON.stringify({ text: '-' })
  replies.preview = call => {
    const result = preview(call)
    result.data.api[0].body.content = dash
    return result
  }
  assert.equal((await notify(input, options)).status, 'unknown')
  assert.equal(calls.filter(isSend).length, 0)
  replies.preview = preview
  replies.GET = readback(dash)
  const next = { ...input, day: '2026-03-01' }
  assert.equal((await notify(next, options)).status, 'unknown')
  assert.equal((await notify(next, options)).status, 'unknown')
  assert.equal(calls.filter(isSend).length, 1)
  assert.equal(fs.readFileSync(path.join(options.stateDir, next.day + '.status'), 'utf8'), '')
})

test('调用发送后任何不确定结果均保留占位，重跑不再调用 CLI', async t => {
  const { options, replies, calls } = setup(t)
  const failures = [new Error('raw private error'), 'raw private output', 'x'.repeat(70000),
    { ...receipt, exitCode: 1 }, { ...receipt, ok: false }, { ...receipt, identity: 'user' },
    { ...receipt, dry_run: true }, { ...receipt, error: { message: 'private' } },
    { ...receipt, data: { message_id: 'om_bad/other', chat_id: 'oc_demo' } },
    { ...receipt, data: { chat_id: 'oc_demo' } }, { ...receipt, data: { ...receipt.data, chat_id: 'oc_other' } }]
  for (const [i, failure] of failures.entries()) {
    const day = `2026-01-${String(i + 1).padStart(2, '0')}`
    replies.POST = failure
    const request = { ...input, day }
    assert.deepEqual(await notify(request, options), { day, status: 'unknown' })
    replies.POST = receipt
    assert.deepEqual(await notify(request, options), { day, status: 'unknown' })
    assert.equal(fs.readFileSync(path.join(options.stateDir, `${day}.status`), 'utf8'), '')
  }
  assert.equal(calls.length, failures.length * 3)
  assert.equal(calls.filter(isSend).length, failures.length)
  assert.ok(!calls.some(call => call.args[1] === 'GET'))
})

test('同一日并发只尝试一次发送，预先存在的损坏状态不重发', async t => {
  const { options, calls } = setup(t)
  const results = await Promise.all([notify(input, options), notify(input, options)])
  assert.equal(results.filter(result => result.status === 'sent').length, 1)
  assert.equal(calls.filter(isSend).length, 1)
  fs.writeFileSync(path.join(options.stateDir, `${input.day}.status`), 'broken')
  assert.equal((await notify(input, options)).status, 'unknown')
  assert.equal(calls.filter(isSend).length, 1)
})

test('占位必须先落盘，发送后回写失败也不能重发', async t => {
  const { options, calls } = setup(t)
  if (process.platform !== 'win32') {
    const sync = t.mock.method(fs, 'fsyncSync', () => { throw new Error('private path') })
    await assert.rejects(notify(input, options), /^Error: 通知状态无法持久化，未发送$/)
    sync.mock.restore()
    assert.equal(calls.filter(call => call.args[0] === 'api').length, 0)
  }

  const write = fs.writeFileSync
  t.mock.method(fs, 'writeFileSync', (file, data, opts) => {
    if (data === 'sent\n') throw new Error('private path')
    return write(file, data, opts)
  })
  const next = { ...input, day: '2026-03-01' }
  assert.equal((await notify(next, options)).status, 'unknown')
  assert.equal((await notify(next, options)).status, 'unknown')
  assert.equal(calls.filter(isSend).length, 1)
})

test('目录缺失或为软链接时不创建、不发送，不跟随状态文件链接', async t => {
  const { options, calls } = setup(t)
  const dir = path.join(options.stateDir, 'missing')
  await assert.rejects(notify(input, { ...options, stateDir: dir }), /状态目录无效/)
  assert.equal(fs.existsSync(dir), false)
  fs.symlinkSync(options.stateDir, dir, process.platform === 'win32' ? 'junction' : undefined)
  await assert.rejects(notify(input, { ...options, stateDir: dir }), /状态目录无效/)
  if (process.platform !== 'win32') {
    fs.symlinkSync(dir, path.join(options.stateDir, `${input.day}.status`))
    assert.equal((await notify(input, options)).status, 'unknown')
  }
  assert.equal(calls.length, 0)
})
