'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { initialize, configuration, context } = require('../scripts/setup.cjs')
const { execute } = require('../scripts/memory.cjs')
const { snapshot } = require('../scripts/storage.cjs')
const { runStopHook, detectCaptureSignals, formatHookConfig } = require('../scripts/hook.cjs')
const { buildScheduleSpec, scheduleStatus, installSchedule, uninstallSchedule, runScheduledReflection } = require('../scripts/schedule.cjs')
const { bootstrapFromDocs } = require('../scripts/bootstrap.cjs')
const { handleMessage } = require('../scripts/mcp.cjs')
const { createServer } = require('../scripts/ui.cjs')

const CLI_ENTRY = path.resolve(__dirname, '../scripts/cli.cjs')

function withWorkspace(t, projects = ['demo'], extra = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-memory-auto-')))
  const saved = {
    AGENT_MEMORY_AGENT_ID: process.env.AGENT_MEMORY_AGENT_ID,
    AGENT_MEMORY_WORK_DIR: process.env.AGENT_MEMORY_WORK_DIR,
    AGENT_MEMORY_SCOPE: process.env.AGENT_MEMORY_SCOPE,
  }
  process.env.AGENT_MEMORY_AGENT_ID = 'auto-tester'
  process.env.AGENT_MEMORY_WORK_DIR = dir
  process.env.AGENT_MEMORY_SCOPE = 'local'
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  initialize({ scope: 'local', projects, mode: 'lexical', feishu: null, ...extra })
  return { dir, ctx: context(configuration()) }
}

test('双向 Hook（hook stop）防死循环、防刷屏、支持 nudge 轻推与本地 Ollama extract 脱敏沉淀', async t => {
  const { dir, ctx } = withWorkspace(t, ['demo'])

  // 1. Two-way hook config includes both UserPromptSubmit and Stop
  const cfg = JSON.parse(formatHookConfig({ client: 'claude', withStop: true, stopMode: 'nudge', npxSpec: 'github:jk-craft/agent-memory' }))
  assert.ok(Array.isArray(cfg.hooks.UserPromptSubmit))
  assert.ok(Array.isArray(cfg.hooks.Stop))
  assert.match(cfg.hooks.Stop[0].hooks[0].command, /hook stop --mode nudge/)

  // 2. stop_hook_active=true immediately exits (never loops)
  const loopGuard = await runStopHook({
    rawInput: JSON.stringify({
      stop_hook_active: true,
      cwd: dir,
      prompt: '不对，在线线程池绝对不能用 CALLER_RUNS，必须用 ABORT，见 src/WorkerPool.java:68',
    }),
  })
  assert.equal(loopGuard, null)

  // 3. Casual low-signal turns never trigger
  const casual = await runStopHook({
    rawInput: JSON.stringify({ cwd: dir, prompt: '谢谢，挺好的', last_assistant_message: '不客气！' }),
  })
  assert.equal(casual, null)

  // 4. High-signal correction triggers nudge once, strips secrets, and cooldown prevents duplicate nudging
  const turnInput = JSON.stringify({
    cwd: dir,
    session_id: 'sess-1',
    prompt: '不对，WorkerPool 在线线程绝对不能用 CALLER_RUNS，必须用 ABORT，见 src/WorkerPool.java:68，token=sk-secret999999',
    last_assistant_message: '好的，已修复为 ABORT 拒绝策略。',
  })
  const firstNudge = await runStopHook({ rawInput: turnInput, mode: 'nudge', format: 'claude' })
  assert.ok(firstNudge)
  const parsedNudge = JSON.parse(firstNudge)
  assert.equal(parsedNudge.decision, 'block')
  assert.match(parsedNudge.reason, /memory_capture/)
  assert.match(parsedNudge.reason, /src\/WorkerPool\.java:68/)
  assert.doesNotMatch(parsedNudge.reason, /sk-secret999999/)

  const duplicateNudge = await runStopHook({ rawInput: turnInput, mode: 'nudge', format: 'claude' })
  assert.equal(duplicateNudge, null)

  // 5. Transcript JSONL reading + extract mode with mocked local Ollama stages valid candidate into pending (never auto-published) and drops unsafe one
  const transcriptPath = path.join(dir, 'transcript.jsonl')
  fs.writeFileSync(transcriptPath, [
    JSON.stringify({ role: 'user', content: '踩坑记录：网关重试绝对不要对 POST 写接口开启自动重试，见 src/GatewayHttpClient.java:153' }),
    JSON.stringify({ role: 'assistant', content: '根因在于非幂等写请求重试会导致重复写入，已限制仅 GET 自动重试 2 次。' }),
  ].join('\n'))

  const mockTransport = async () => ({
    ok: true,
    json: async () => ({
      choices: [{
        message: {
          content: JSON.stringify({
            candidates: [
              {
                topic: 'gateway-retry-get-only',
                kind: 'rule',
                condition: '外部网关 HttpClient 调用发生超时或 502 时',
                finding: '仅对幂等 GET 请求自动重试最多 2 次，禁止对 POST 写接口自动重试',
                exception: '业务方可通过显式幂等键手动补偿',
                evidence: 'src/GatewayHttpClient.java:153',
                aliases: ['gateway.retry.max', '网关重试'],
              },
              {
                topic: 'bad-secret-leak',
                kind: 'rule',
                condition: '登录时',
                finding: '使用硬编码密钥 password=supersecret123456',
                exception: '无',
                evidence: 'src/Auth.java:10',
              },
            ],
          }),
        },
      }],
    }),
  })

  const extOut = await runStopHook({
    rawInput: JSON.stringify({ cwd: dir, session_id: 'sess-2', transcript_path: transcriptPath }),
    mode: 'extract',
    format: 'json',
    env: { AGENT_MEMORY_EXTRACT_MODEL: 'qwen2.5:7b', AGENT_MEMORY_EXTRACT_URL: 'http://127.0.0.1:11434/v1/chat/completions' },
    transport: mockTransport,
  })
  const extJson = JSON.parse(extOut)
  assert.equal(extJson.status, 'extracted')
  assert.equal(extJson.captured, 1)
  assert.equal(extJson.rejected, 1)

  // Verify landed in pending queue and NOT auto-published to active snapshot
  assert.equal(snapshot(ctx).records.length, 0)
  const pending = await execute(ctx, ['pending'])
  assert.equal(pending.length, 1)
  assert.equal(pending[0].memoryId, 'demo/gateway-retry-get-only')
  assert.equal(pending[0].status, 'pending')
})

test('定时反思调度器（schedule）支持 macOS/Linux/Windows 配置生成、安装卸载与每日反思执行', async t => {
  const { dir, ctx } = withWorkspace(t, ['demo'], {
    connectors: [{ type: 'slack', name: 'eng-slack', webhookEnv: 'HOOK_SLACK', enabled: true }],
  })
  const fakeHome = path.join(dir, 'fake-home')
  fs.mkdirSync(fakeHome, { recursive: true })

  // 1. Platform spec generation
  const macSpec = buildScheduleSpec(ctx, { time: '21:30', notify: true, platform: 'darwin', homeDir: fakeHome })
  assert.equal(macSpec.scheduler, 'launchd')
  assert.match(macSpec.content, /<integer>21<\/integer>/)
  assert.match(macSpec.content, /<integer>30<\/integer>/)
  assert.match(macSpec.content, /--notify/)

  const linuxSpec = buildScheduleSpec(ctx, { time: '22:15', notify: false, platform: 'linux', homeDir: fakeHome })
  assert.equal(linuxSpec.scheduler, 'cron')
  assert.match(linuxSpec.content, /^15 22 \* \* \*/)

  const winSpec = buildScheduleSpec(ctx, { time: '20:00', notify: true, platform: 'win32', homeDir: fakeHome })
  assert.equal(winSpec.scheduler, 'schtasks')
  assert.ok(winSpec.schtasksArgs.includes('20:00'))

  // 2. Dry-run does not touch disk
  const dry = installSchedule(ctx, { time: '21:00', dryRun: true, platform: 'darwin', homeDir: fakeHome })
  assert.equal(dry.status, 'dry_run')
  assert.equal(fs.existsSync(dry.definitionPath), false)

  // 3. Install / status / uninstall with mocked launchctl
  const calls = []
  const mockRunner = (cmd, args) => { calls.push([cmd, args]); return { status: 0, stdout: '' } }
  const inst = installSchedule(ctx, { time: '21:00', notify: true, platform: 'darwin', homeDir: fakeHome, runner: mockRunner })
  assert.equal(inst.status, 'installed')
  assert.equal(fs.existsSync(inst.definitionPath), true)
  assert.equal(scheduleStatus(ctx, { platform: 'darwin', homeDir: fakeHome, runner: mockRunner }).installed, true)

  const uninst = uninstallSchedule(ctx, { platform: 'darwin', homeDir: fakeHome, runner: mockRunner })
  assert.equal(uninst.status, 'uninstalled')
  assert.equal(fs.existsSync(inst.definitionPath), false)

  // 4. Scheduled reflection run consolidates today's candidate + dispatches dry-run IM digest
  await execute(ctx, ['capture'], () => ({
    project: 'demo',
    topic: 'cache-ttl',
    kind: 'rule',
    condition: '配置热点缓存 TTL 时',
    finding: '默认 TTL 为 300 秒',
    exception: '白名单键可单独延长',
    evidence: 'src/Cache.java:18',
  }))
  const runRes = await runScheduledReflection(ctx, {
    notify: true,
    dryRun: true,
    env: { HOOK_SLACK: 'https://hooks.slack.com/services/T1111/B2222/XXXXXXXXXX' },
  })
  assert.equal(runRes.status, 'completed')
  assert.equal(runRes.candidates, 1)
  assert.equal(runRes.unresolved, 1)
  assert.equal(runRes.notification.status, 'ok')
  assert.equal(runRes.notification.results[0].status, 'dry_run')
})

test('现有文档冷启动导入器（bootstrap）自动识别 ADR/Runbook/安全过滤，并打通 CLI、MCP 与 Web UI', async t => {
  const { dir, ctx } = withWorkspace(t, ['demo'])

  fs.mkdirSync(path.join(dir, 'docs', 'adr'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'docs', 'adr', '0001-cursor-pagination.md'), [
    '# ADR-0001 Cursor Pagination',
    '',
    '## Deep Pagination Policy',
    'Exporting over 100k ledger rows must never use LIMIT OFFSET; always use primary-key cursor pagination via ReportExportMapper.',
    'Exception: admin dashboards under 50 pages may keep traditional page-number queries.',
    '',
    '## Secret Leak Section',
    'Never commit api_key=sk-live-1234567890abcdef into config files.',
  ].join('\n'))

  fs.writeFileSync(path.join(dir, 'RUNBOOK.md'), [
    '# Service Runbook',
    '',
    '## Rollback Procedure',
    'When canary error rate exceeds 1 percent, must trigger instant rollback within 2 minutes before draining traffic.',
  ].join('\n'))

  // 1. Dry-run preview extracts valid decision + procedure and filters secret section without writing
  const preview = bootstrapFromDocs(ctx, { project: 'demo', apply: false })
  assert.equal(preview.status, 'preview')
  assert.equal(preview.filesScanned.length, 2)
  assert.equal(preview.extracted, 2)
  assert.equal(preview.skippedUnsafe, 1)
  assert.equal(preview.staged, 0)
  const decisionItem = preview.candidates.find(c => c.kind === 'decision')
  const procItem = preview.candidates.find(c => c.kind === 'procedure')
  assert.ok(decisionItem)
  assert.equal(decisionItem.sources[0].type, 'document')
  assert.equal(decisionItem.sources[0].supports, 'intent')
  assert.ok(procItem)
  assert.equal((await execute(ctx, ['pending'])).length, 0)

  // 2. CLI bootstrap --apply stages into pending queue (never auto-published)
  const cliRes = spawnSync(process.execPath, [CLI_ENTRY, 'bootstrap', '--project', 'demo', '--apply'], {
    cwd: dir,
    env: { ...process.env, AGENT_MEMORY_WORK_DIR: dir, AGENT_MEMORY_AGENT_ID: 'auto-tester', AGENT_MEMORY_SCOPE: 'local' },
    encoding: 'utf8',
  })
  assert.equal(cliRes.status, 0, cliRes.stderr)
  const cliJson = JSON.parse(cliRes.stdout)
  assert.equal(cliJson.status, 'staged')
  assert.equal(cliJson.staged, 2)
  assert.equal(snapshot(ctx).records.length, 0)
  assert.equal((await execute(ctx, ['pending'])).length, 2)

  // 3. Re-running MCP memory_bootstrap skips already-staged duplicates cleanly
  const mcpRes = await handleMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'memory_bootstrap', arguments: { project: 'demo', apply: false } },
  })
  assert.equal(mcpRes.result.isError, false)
  const mcpJson = JSON.parse(mcpRes.result.content[0].text)
  assert.equal(mcpJson.extracted, 0)
  assert.equal(mcpJson.skippedDuplicate, 2)

  // 4. Web UI POST /api/bootstrap & POST /api/schedule/run work end-to-end
  const srv = await createServer({ port: 0 })
  t.after(() => srv.close())
  const post = (pathname, body) => fetch(`${srv.url}${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': srv.csrfToken },
    body: JSON.stringify(body),
  })

  const uiBoot = await post('/api/bootstrap', { project: 'demo', paths: 'RUNBOOK.md', apply: false })
  assert.equal(uiBoot.status, 200)
  const uiBootJson = await uiBoot.json()
  assert.equal(uiBootJson.skippedDuplicate, 1)

  const uiSched = await post('/api/schedule/run', { notify: false })
  assert.equal(uiSched.status, 200)
  const uiSchedJson = await uiSched.json()
  assert.equal(uiSchedJson.status, 'completed')
  assert.equal(uiSchedJson.unresolved, 2)
})
