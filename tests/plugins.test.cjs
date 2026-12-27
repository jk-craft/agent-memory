'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { createHmac } = require('node:crypto')
const { listPlugins, validateConnectors, inspectConnectors, notifyConnectors } = require('../plugins/index.cjs')
const feishu = require('../plugins/feishu.cjs')
const wecom = require('../plugins/wecom.cjs')
const dingtalk = require('../plugins/dingtalk.cjs')
const slack = require('../plugins/slack.cjs')
const teams = require('../plugins/teams.cjs')
const discord = require('../plugins/discord.cjs')
const webhook = require('../plugins/webhook.cjs')
const { context, setup } = require('../scripts/setup.cjs')

test('插件清单覆盖飞书、企业微信、钉钉、Slack、Teams、Discord 与通用 Webhook', () => {
  const types = listPlugins().map(p => p.type)
  for (const expected of ['feishu', 'wecom', 'dingtalk', 'slack', 'teams', 'discord', 'webhook']) {
    assert.ok(types.includes(expected), `missing plugin: ${expected}`)
  }
  assert.equal(listPlugins().every(p => p.enabled === false), true)
  const enabled = listPlugins({
    feishu: null,
    connectors: [{ type: 'slack', name: 'eng', webhookEnv: 'SLACK_HOOK' }],
  })
  assert.equal(enabled.find(p => p.type === 'slack').enabled, true)
  assert.equal(enabled.find(p => p.type === 'feishu').enabled, false)
})

test('插件配置校验拒绝直接写 URL/密钥、重复名、未知类型和额外字段', () => {
  validateConnectors([
    { type: 'feishu', name: 'team-feishu', webhookEnv: 'AGENT_MEMORY_FEISHU_WEBHOOK', secretEnv: 'AGENT_MEMORY_FEISHU_SECRET' },
    { type: 'slack', name: 'eng-slack', webhookEnv: 'AGENT_MEMORY_SLACK_WEBHOOK' },
    { type: 'dingtalk', name: 'cn-ding', webhookEnv: 'AGENT_MEMORY_DING_WEBHOOK', secretEnv: 'AGENT_MEMORY_DING_SECRET', enabled: true },
  ])
  const feishuEnabled = listPlugins({
    feishu: null,
    connectors: [{ type: 'feishu', name: 'team-feishu', webhookEnv: 'FEISHU_HOOK' }],
  })
  assert.equal(feishuEnabled.find(p => p.type === 'feishu').enabled, true)
  for (const bad of [
    'not-array',
    [{ type: 'unknown', name: 'a', webhookEnv: 'HOOK_A' }],
    [{ type: 'slack', name: 'a', webhookEnv: 'https://hooks.slack.com/services/T/B/X' }],
    [{ type: 'slack', name: '../bad', webhookEnv: 'HOOK_A' }],
    [{ type: 'slack', name: 'dup', webhookEnv: 'HOOK_A' }, { type: 'wecom', name: 'dup', webhookEnv: 'HOOK_B' }],
    [{ type: 'slack', name: 'a', webhookEnv: 'HOOK_A', extra: 'nope' }],
    [{ type: 'slack', name: 'a', webhookEnv: 'HOOK_A', secretEnv: 'SECRET_A' }], // slack does not accept secretEnv
  ]) {
    assert.throws(() => validateConnectors(bad))
  }
})

test('各办公软件 Webhook 域名白名单与防 SSRF 校验', () => {
  assert.equal(feishu.validateUrl('https://open.feishu.cn/open-apis/bot/v2/hook/abc12345-6789'), true)
  assert.equal(feishu.validateUrl('https://open.larksuite.com/open-apis/bot/v2/hook/abc12345-6789'), true)
  assert.equal(feishu.validateUrl('https://evil.feishu.cn/open-apis/bot/v2/hook/abc12345'), false)
  assert.equal(feishu.validateUrl('https://open.feishu.cn/open-apis/other/hook/abc12345'), false)

  assert.equal(wecom.validateUrl('https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc123'), true)
  assert.equal(wecom.validateUrl('https://evil.example.com/cgi-bin/webhook/send?key=abc'), false)

  assert.equal(dingtalk.validateUrl('https://oapi.dingtalk.com/robot/send?access_token=abc123'), true)
  assert.equal(dingtalk.validateUrl('http://oapi.dingtalk.com/robot/send?access_token=abc123'), false)

  assert.equal(slack.validateUrl('https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXX'), true)
  assert.equal(slack.validateUrl('https://hooks.gov.slack.com/services/T00000000/B00000000/XXXXXXXXXX'), true)
  assert.equal(slack.validateUrl('https://hooks.slack.com/evil'), false)

  assert.equal(teams.validateUrl('https://default123.ab.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/abc'), true)
  assert.equal(teams.validateUrl('https://contoso.webhook.office.com/webhookb2/abc/IncomingWebhook/123/456'), true)
  assert.equal(teams.validateUrl('https://prod-01.westus.logic.azure.com/workflows/abc'), true)
  assert.equal(teams.validateUrl('https://evil.example.com/webhook'), false)

  assert.equal(discord.validateUrl('https://discord.com/api/webhooks/123456789/abcdefghijklm'), true)
  assert.equal(discord.validateUrl('https://canary.discord.com/api/webhooks/123456789/abcdefghijklm?thread_id=999'), true)
  assert.equal(discord.validateUrl('https://evil.discord.com/api/webhooks/123/abcdefghijklm'), false)

  assert.equal(webhook.validateUrl('https://hooks.example.com/agent-memory'), true)
  for (const ssrf of [
    'http://hooks.example.com/hook',
    'https://localhost/hook',
    'https://127.0.0.1/hook',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.1/hook',
    'https://192.168.1.10/hook',
    'https://user:pass@hooks.example.com/hook',
  ]) {
    assert.equal(webhook.validateUrl(ssrf), false, `should reject SSRF/insecure url: ${ssrf}`)
  }
})

test('七种 Webhook 插件构造格式、飞书/钉钉/通用 Webhook HMAC 签名与字节限制正确', () => {
  const msg = {
    day: '2026-12-26',
    scope: 'team',
    agentId: 'claude-code',
    title: 'Daily Memory Report',
    summary: 'Daily candidates 2, proposals 1.',
    reportUrl: 'https://docs.example.com/reports/2026-12-26',
    reviewUrl: 'https://docs.example.com/review',
  }

  // Feishu / Lark official signature: HMAC-SHA256 with key = `${tsSec}\n${secret}` on empty string
  const fsReq = feishu.buildRequest('https://open.feishu.cn/open-apis/bot/v2/hook/demo-token-123', msg, { secret: 'fs_secret', timestamp: 1700000000 })
  assert.equal(fsReq.body.msg_type, 'interactive')
  assert.equal(fsReq.body.timestamp, '1700000000')
  assert.equal(fsReq.body.sign, createHmac('sha256', '1700000000\nfs_secret').update('').digest('base64'))
  assert.equal(fsReq.body.card.header.title.content, 'Daily Memory Report')
  assert.equal(feishu.checkResponse({ ok: true, status: 200, text: '{"code":0,"msg":"success","data":{}}' }), true)
  assert.equal(feishu.checkResponse({ ok: true, status: 200, text: '{"StatusCode":0,"StatusMessage":"success"}' }), true)
  assert.equal(feishu.checkResponse({ ok: true, status: 200, text: '{"code":19001,"msg":"param invalid"}' }), false)

  // WeCom UTF-8 4096-byte safety truncation
  const wcReq = wecom.buildRequest('https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=k1', msg)
  assert.equal(wcReq.body.msgtype, 'markdown')
  assert.match(wcReq.body.markdown.content, /Daily candidates 2/)
  const wcLong = wecom.buildRequest('https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=k1', { ...msg, summary: '中'.repeat(2000) })
  assert.ok(Buffer.byteLength(wcLong.body.markdown.content, 'utf8') <= 4096)
  assert.equal(wecom.checkResponse({ ok: true, text: '{"errcode":0,"errmsg":"ok"}' }), true)
  assert.equal(wecom.checkResponse({ ok: true, text: '{"errcode":93000}' }), false)

  const dtReq = dingtalk.buildRequest('https://oapi.dingtalk.com/robot/send?access_token=t1', msg, { secret: 'SECdemo', timestamp: 1700000000000 })
  const dtUrl = new URL(dtReq.url)
  assert.equal(dtUrl.searchParams.get('timestamp'), '1700000000000')
  assert.ok(dtUrl.searchParams.get('sign').length > 20)
  assert.equal(dtReq.body.msgtype, 'markdown')
  assert.equal(dingtalk.checkResponse({ ok: true, text: '{"errcode":0}' }), true)

  const slReq = slack.buildRequest('https://hooks.slack.com/services/T0000/B0000/XXXXXXXXXX', msg)
  assert.equal(slReq.body.blocks[0].type, 'header')
  assert.equal(slReq.body.blocks[2].type, 'actions')
  assert.equal(slack.checkResponse({ ok: true, status: 200, text: 'ok' }), true)
  assert.equal(slack.checkResponse({ ok: true, status: 200, text: 'invalid_payload' }), false)

  const tmReq = teams.buildRequest('https://default123.ab.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/abc', msg)
  assert.equal(tmReq.body.attachments[0].contentUrl, null)
  assert.equal(tmReq.body.attachments[0].content.type, 'AdaptiveCard')
  assert.equal(tmReq.body.attachments[0].content.msteams.width, 'Full')
  assert.equal(tmReq.body.attachments[0].content.actions.length, 2)
  assert.equal(teams.checkResponse({ ok: true, status: 202, text: '' }), true)

  const dcReq = discord.buildRequest('https://discord.com/api/webhooks/123456/abcdefghijk', msg)
  assert.equal(dcReq.body.embeds[0].title, 'Daily Memory Report')
  assert.equal(dcReq.body.embeds[0].fields.length, 2)
  assert.equal(discord.checkResponse({ ok: true, status: 204, text: '' }), true)

  const whReq = webhook.buildRequest('https://hooks.example.com/memory', msg, { secret: 'whsec_demo', timestamp: 1700000000000 })
  assert.match(whReq.headers['x-agent-memory-signature-256'], /^sha256=[a-f0-9]{64}$/)
  assert.equal(JSON.parse(whReq.body).event, 'agent_memory.daily_report')
})

test('notifyConnectors 支持 dry-run、按日幂等防重发、失败占位及多渠道分发', async t => {
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-plugins-')))
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }))
  const connectors = [
    { type: 'feishu', name: 'cn-feishu', webhookEnv: 'HOOK_FEISHU', secretEnv: 'SECRET_FEISHU' },
    { type: 'slack', name: 'eng-slack', webhookEnv: 'HOOK_SLACK' },
    { type: 'wecom', name: 'cn-wecom', webhookEnv: 'HOOK_WECOM' },
    { type: 'discord', name: 'disabled-dc', webhookEnv: 'HOOK_DC', enabled: false },
  ]
  const ctx = context({ workDir, agentId: 'codex', scope: 'team', projects: ['demo'], mode: 'lexical', feishu: null, connectors })
  setup(ctx)
  const env = {
    HOOK_FEISHU: 'https://open.feishu.cn/open-apis/bot/v2/hook/demo-token-xyz',
    SECRET_FEISHU: 'super-feishu-sign-secret',
    HOOK_SLACK: 'https://hooks.slack.com/services/T1111/B2222/XXXXXXXXXX',
    HOOK_WECOM: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=demo123',
  }
  assert.equal(inspectConnectors(connectors, env).ok, true)
  assert.equal(inspectConnectors(connectors, {}).ok, false)

  const sent = []
  const transport = async (url, init) => {
    sent.push({ url, init })
    if (url.includes('open.feishu.cn')) return { ok: true, status: 200, text: '{"code":0,"msg":"success","data":{}}' }
    if (url.includes('weixin.qq.com')) return { ok: true, status: 200, text: '{"errcode":0}' }
    return { ok: true, status: 200, text: 'ok' }
  }
  const input = { day: '2026-12-26', summary: 'Daily candidates 2, proposals 1.' }

  // dry-run does not send or create lock files, and redacts signature
  const preview = await notifyConnectors(input, ctx, { transport, env, dryRun: true })
  assert.equal(preview.status, 'ok')
  assert.deepEqual(preview.results.map(r => r.status), ['dry_run', 'dry_run', 'dry_run'])
  assert.equal(preview.results[0].host, 'open.feishu.cn')
  assert.equal(preview.results[0].signed, true)
  assert.equal(preview.results[0].payload.sign, '<redacted>')
  assert.doesNotMatch(JSON.stringify(preview), /super-feishu-sign-secret|demo-token-xyz/)
  assert.equal(sent.length, 0)

  // first real send succeeds for all three active connectors
  const first = await notifyConnectors(input, ctx, { transport, env })
  assert.equal(first.status, 'ok')
  assert.deepEqual(first.results.map(r => [r.name, r.status]), [['cn-feishu', 'sent'], ['eng-slack', 'sent'], ['cn-wecom', 'sent']])
  assert.equal(sent.length, 3)

  // second send on same day is idempotent (already_sent)
  const second = await notifyConnectors(input, ctx, { transport, env })
  assert.equal(second.status, 'ok')
  assert.deepEqual(second.results.map(r => r.status), ['already_sent', 'already_sent', 'already_sent'])
  assert.equal(sent.length, 3)

  // failed send on a new day leaves unknown lock so retries do not duplicate
  const failTransport = async () => ({ ok: false, status: 500, text: 'err' })
  const failed = await notifyConnectors({ day: '2026-12-27', summary: 'Daily candidates 1.', connectors: ['eng-slack'] }, ctx, { transport: failTransport, env })
  assert.equal(failed.status, 'unknown')
  assert.equal(failed.results[0].status, 'unknown')
  const retry = await notifyConnectors({ day: '2026-12-27', summary: 'Daily candidates 1.', connectors: ['eng-slack'] }, ctx, { transport, env })
  assert.equal(retry.status, 'unknown')
  assert.equal(sent.length, 3)
})

test('CLI plugins / configure connectors / doctor --full / notify --connectors --dry-run 端到端', t => {
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-cli-plugins-')))
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }))
  const entry = path.resolve(__dirname, '../scripts/memory.cjs')
  const secretUrl = 'https://hooks.slack.com/services/T9999/B8888/SECRETVALUE99'
  const env = { AGENT_MEMORY_WORK_DIR: workDir, AGENT_MEMORY_AGENT_ID: 'claude-code' }
  const run = (args, { input, extraEnv = {} } = {}) => spawnSync(process.execPath, [entry, ...args], {
    env: { ...env, ...extraEnv }, input: input === undefined ? undefined : JSON.stringify(input), encoding: 'utf8', timeout: 10000,
  })

  // `plugins` works even before initialization
  const before = run(['plugins'])
  assert.equal(before.status, 0, before.stderr)
  assert.equal(JSON.parse(before.stdout).plugins.length, 7)

  assert.equal(run(['setup', '--init'], { input: { scope: 'team', projects: ['demo'], mode: 'lexical', feishu: null } }).status, 0)
  const cfg = run(['setup', '--configure'], {
    input: { connectors: [{ type: 'slack', name: 'eng-slack', webhookEnv: 'AGENT_MEMORY_SLACK_WEBHOOK' }] },
  })
  assert.equal(cfg.status, 0, cfg.stderr)

  // doctor --full fails cleanly without webhook env var, passes with valid env var, never leaks URL
  const miss = run(['doctor', '--full'])
  assert.equal(miss.status, 1)
  assert.equal(JSON.parse(miss.stdout).connectors.ok, false)

  const ok = run(['doctor', '--full'], { extraEnv: { AGENT_MEMORY_SLACK_WEBHOOK: secretUrl } })
  assert.equal(ok.status, 0, ok.stdout)
  assert.equal(JSON.parse(ok.stdout).connectors.ok, true)
  assert.doesNotMatch(ok.stdout + ok.stderr, /SECRETVALUE99/)

  // dry-run notify via connectors
  const dry = run(['notify', '--connectors', '--dry-run'], {
    input: { day: '2026-12-26', summary: 'Daily candidates 2, proposals 1.' },
    extraEnv: { AGENT_MEMORY_SLACK_WEBHOOK: secretUrl },
  })
  assert.equal(dry.status, 0, dry.stderr)
  assert.equal(JSON.parse(dry.stdout).results[0].status, 'dry_run')
  assert.doesNotMatch(dry.stdout + dry.stderr, /SECRETVALUE99/)
})
