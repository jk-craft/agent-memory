'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { initialize, configuration, context } = require('../scripts/setup.cjs')
const { execute } = require('../scripts/memory.cjs')
const { checkDrift, parseEvidenceRef, extractAnchorSymbols } = require('../scripts/drift.cjs')
const { handleMessage } = require('../scripts/mcp.cjs')
const { createServer } = require('../scripts/ui.cjs')

const CLI_ENTRY = path.resolve(__dirname, '../scripts/cli.cjs')

function withWorkspace(t, projects = ['demo']) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-memory-drift-')))
  const saved = {
    AGENT_MEMORY_AGENT_ID: process.env.AGENT_MEMORY_AGENT_ID,
    AGENT_MEMORY_WORK_DIR: process.env.AGENT_MEMORY_WORK_DIR,
    AGENT_MEMORY_SCOPE: process.env.AGENT_MEMORY_SCOPE,
  }
  process.env.AGENT_MEMORY_AGENT_ID = 'drift-tester'
  process.env.AGENT_MEMORY_WORK_DIR = dir
  process.env.AGENT_MEMORY_SCOPE = 'local'
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    fs.rmSync(dir, { recursive: true, force: true })
  })
  initialize({ scope: 'local', projects, mode: 'lexical', feishu: null })
  return { dir, ctx: context(configuration()) }
}

async function publishMemory(ctx, entry, expiresOn = '2099-12-31') {
  await execute(ctx, ['capture'], () => entry)
  await execute(ctx, ['dream', '--include-today'])
  const proposals = await execute(ctx, ['pending'])
  const prop = proposals.find(p => p.memoryId === `${entry.project}/${entry.topic}` && p.status === 'pending')
  assert.ok(prop, `proposal should exist for ${entry.topic}`)
  await execute(ctx, ['review'], () => ({
    proposalId: prop.proposalId,
    proposalDigest: prop.proposalDigest,
    memoryId: prop.memoryId,
    baseRevision: prop.baseRevision,
    decision: 'accept',
    verifiedEvidence: entry.evidence,
    ...(entry.sources ? { verifiedSources: entry.sources } : {}),
    expiresOn,
  }))
}

test('parseEvidenceRef 与 extractAnchorSymbols 正确解析引用与代码符号并拒绝路径逃逸', () => {
  assert.deepEqual(parseEvidenceRef('src/WorkerPool.java:68'), { filePath: 'src/WorkerPool.java', line: 68 })
  assert.equal(parseEvidenceRef('../secret.txt:1'), null)
  assert.equal(parseEvidenceRef('/etc/passwd:1'), null)
  assert.equal(parseEvidenceRef('src/WorkerPool.java:0'), null)

  const symbols = extractAnchorSymbols({
    topic: 'worker-abort-policy',
    aliases: ['ABORT', 'CALLER_RUNS'],
    condition: '使用 WorkerPool 提交 HTTP 任务时',
    finding: '默认采用 ABORT 拒绝策略而非 CALLER_RUNS',
    exception: '离线任务可显式指定 CALLER_RUNS',
  })
  assert.ok(symbols.includes('WorkerPool'))
  assert.ok(symbols.includes('ABORT'))
  assert.ok(symbols.includes('CALLER_RUNS'))
  assert.ok(!symbols.includes('HTTP'))
})

test('Evidence Drift Detection 精准识别 verified / shifted / out_of_range / missing / 附加来源漂移 / 临期与多仓库子目录', async t => {
  const { dir, ctx } = withWorkspace(t, ['demo', 'backend'])

  // 1. Verified file at exact line with matching symbols
  const srcDir = path.join(dir, 'src')
  fs.mkdirSync(srcDir, { recursive: true })
  fs.writeFileSync(path.join(srcDir, 'WorkerPool.java'), [
    'public class WorkerPool {',
    '  // line 2',
    '  public static final String POLICY = "ABORT";',
    '  public void submit() {}',
    '}',
  ].join('\n'))

  // 2. Shifted file: memory cites line 3, but RATE_TOO_FAST moved down to line 30
  const shiftedLines = Array.from({ length: 35 }, (_, i) =>
    i + 1 === 30 ? '  public static final String ERR = "RATE_TOO_FAST";' : `  // padding line ${i + 1}`
  )
  fs.writeFileSync(path.join(srcDir, 'ApiRateLimiter.java'), shiftedLines.join('\n'))

  // 3. Out-of-range file: memory cites line 50, file only has 6 lines (symbol at line 4)
  fs.writeFileSync(path.join(srcDir, 'CacheService.java'), [
    'class CacheService {',
    '  void readOnly() {',
    '    // version check',
    '    cacheGuard.verify();',
    '  }',
    '}',
  ].join('\n'))

  // 4. Multi-repo workspace subdirectory (workDir/backend/src/GatewayClient.java)
  const backendSrc = path.join(dir, 'backend', 'src')
  fs.mkdirSync(backendSrc, { recursive: true })
  fs.writeFileSync(path.join(backendSrc, 'GatewayClient.java'), [
    'class GatewayClient {',
    '  int retryMax = 2; // gateway.retry.max 200ms',
    '}',
  ].join('\n'))

  // 5. Decision with valid primary evidence but missing secondary doc source
  fs.writeFileSync(path.join(srcDir, 'Router.java'), 'class Router {\n  void route() {}\n}\n')

  await publishMemory(ctx, {
    project: 'demo',
    topic: 'worker-abort',
    kind: 'rule',
    condition: '在线线程向 WorkerPool 提交任务时',
    finding: '默认采用 ABORT 拒绝策略',
    exception: '离线任务可改用其他策略',
    evidence: 'src/WorkerPool.java:3',
    aliases: ['ABORT'],
  })
  await publishMemory(ctx, {
    project: 'demo',
    topic: 'api-rate-limit',
    kind: 'rule',
    condition: '调用热点查询接口时',
    finding: '超限返回错误码 RATE_TOO_FAST',
    exception: '白名单租户除外',
    evidence: 'src/ApiRateLimiter.java:3',
    aliases: ['RATE_TOO_FAST'],
  })
  await publishMemory(ctx, {
    project: 'demo',
    topic: 'cache-lease',
    kind: 'rule',
    condition: '读取热点配置走只读缓存时',
    finding: '只读路径通过 cacheGuard 校验版本',
    exception: '正式写入时刷新',
    evidence: 'src/CacheService.java:50',
    aliases: ['cacheGuard'],
  })
  await publishMemory(ctx, {
    project: 'demo',
    topic: 'deleted-module',
    kind: 'rule',
    condition: '调用旧版导出模块时',
    finding: '同步返回结果',
    exception: '无',
    evidence: 'src/RemovedExporter.java:10',
    aliases: ['RemovedExporter'],
  })
  await publishMemory(ctx, {
    project: 'demo',
    topic: 'router-decision',
    kind: 'decision',
    condition: '新增路由策略时',
    finding: '保持单一入口路由',
    exception: '灰度期间允许双写',
    evidence: 'src/Router.java:2',
    sources: [{ type: 'document', ref: 'docs/MISSING_ADR.md:12', supports: 'intent' }],
  })

  // Soon-expiring memory in `backend` project (5 days from ctx.today)
  const soonDate = new Date(Date.parse(`${ctx.today}T00:00:00Z`) + 5 * 86400000).toISOString().slice(0, 10)
  await publishMemory(ctx, {
    project: 'backend',
    topic: 'gateway-retry',
    kind: 'rule',
    condition: '调用外部网关发生 502 时',
    finding: '遵循 gateway.retry.max 最多重试 2 次',
    exception: '写接口禁止重试',
    evidence: 'src/GatewayClient.java:2',
    aliases: ['gateway.retry.max'],
  }, soonDate)

  const report = checkDrift(ctx)
  assert.equal(report.ok, false)
  assert.equal(report.total, 6)
  assert.equal(report.summary.verified, 2) // worker-abort + backend/gateway-retry
  assert.equal(report.summary.shifted, 2) // api-rate-limit + router-decision (missing secondary source)
  assert.equal(report.summary.outOfRange, 1) // cache-lease
  assert.equal(report.summary.missing, 1) // deleted-module
  assert.equal(report.summary.driftedTotal, 4)
  assert.equal(report.summary.expiringSoon, 1) // backend/gateway-retry

  const byId = Object.fromEntries(report.items.map(i => [i.memoryId, i]))
  assert.equal(byId['demo/worker-abort'].status, 'verified')
  assert.equal(byId['demo/worker-abort'].confidence, 'symbol-matched')

  assert.equal(byId['demo/api-rate-limit'].status, 'shifted')
  assert.equal(byId['demo/api-rate-limit'].suggestedLine, 30)
  assert.equal(byId['demo/api-rate-limit'].lineDelta, 27)

  assert.equal(byId['demo/cache-lease'].status, 'out_of_range')
  assert.equal(byId['demo/cache-lease'].totalLines, 6)
  assert.equal(byId['demo/cache-lease'].suggestedLine, 4)

  assert.equal(byId['demo/deleted-module'].status, 'missing')

  assert.equal(byId['demo/router-decision'].status, 'shifted')
  assert.equal(byId['demo/router-decision'].sourceChecks[0].status, 'missing')

  assert.equal(byId['backend/gateway-retry'].status, 'verified')
  assert.equal(byId['backend/gateway-retry'].expiringSoon, true)
  assert.equal(byId['backend/gateway-retry'].daysUntilExpiry, 5)

  // Verify project filter works and returns ok: true when all filtered items are verified
  const backendOnly = checkDrift(ctx, { project: 'backend' })
  assert.equal(backendOnly.ok, true)
  assert.equal(backendOnly.total, 1)
})

test('CLI drift、MCP memory_drift 与 Web UI POST /api/drift 端到端贯通', async t => {
  const { dir, ctx } = withWorkspace(t, ['demo'])
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'src', 'Service.java'), 'class Service {\n  void runCache() {}\n}\n')

  await publishMemory(ctx, {
    project: 'demo',
    topic: 'service-cache',
    kind: 'rule',
    condition: '调用 runCache 时',
    finding: '先查本地缓存',
    exception: '无',
    evidence: 'src/Service.java:2',
    aliases: ['runCache'],
  })

  // 1. CLI drift
  const cliRes = spawnSync(process.execPath, [CLI_ENTRY, 'drift', '--project', 'demo'], {
    cwd: dir,
    env: { ...process.env, AGENT_MEMORY_WORK_DIR: dir, AGENT_MEMORY_AGENT_ID: 'drift-tester', AGENT_MEMORY_SCOPE: 'local' },
    encoding: 'utf8',
  })
  assert.equal(cliRes.status, 0, cliRes.stderr)
  const cliJson = JSON.parse(cliRes.stdout)
  assert.equal(cliJson.ok, true)
  assert.equal(cliJson.summary.verified, 1)

  // 2. MCP memory_drift
  const mcpRes = await handleMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'memory_drift', arguments: { project: 'demo' } },
  })
  assert.equal(mcpRes.result.isError, false)
  const mcpJson = JSON.parse(mcpRes.result.content[0].text)
  assert.equal(mcpJson.ok, true)
  assert.equal(mcpJson.items[0].memoryId, 'demo/service-cache')

  // 3. Web UI /api/overview + POST /api/drift
  const srv = await createServer({ port: 0 })
  t.after(() => srv.close())

  const ovRes = await fetch(`${srv.url}/api/overview`)
  assert.equal(ovRes.status, 200)
  const ovJson = await ovRes.json()
  assert.equal(ovJson.drift.ok, true)
  assert.equal(ovJson.drift.summary.verified, 1)

  const driftRes = await fetch(`${srv.url}/api/drift`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': srv.csrfToken },
    body: JSON.stringify({ project: 'demo' }),
  })
  assert.equal(driftRes.status, 200)
  const driftJson = await driftRes.json()
  assert.equal(driftJson.ok, true)
  assert.equal(driftJson.summary.verified, 1)
})
