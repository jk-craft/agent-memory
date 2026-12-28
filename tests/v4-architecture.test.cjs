'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const v4 = require('../scripts/v4/index.cjs')
const { isSupportedVersion } = require('../scripts/node24.cjs')
const { initialize, configuration, context } = require('../scripts/setup.cjs')
const { execute } = require('../scripts/memory.cjs')
const { exportMemories } = require('../scripts/git-sync.cjs')
const { startHttpServer, callTool } = require('../scripts/mcp.cjs')
const { createServer: createUiServer } = require('../scripts/ui.cjs')
const {
  runAstDrift,
  reanchorMemory,
  renewMemory,
  queryGraph,
  captureWithTieredAutonomy,
} = require('../scripts/v4-bridge.cjs')

function makeTempDir(t, prefix) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 80 }))
  return dir
}

function withWorkspaceEnv(t, workDir, scope = 'v4test') {
  const saved = {
    AGENT_MEMORY_AGENT_ID: process.env.AGENT_MEMORY_AGENT_ID,
    AGENT_MEMORY_WORK_DIR: process.env.AGENT_MEMORY_WORK_DIR,
    AGENT_MEMORY_SCOPE: process.env.AGENT_MEMORY_SCOPE,
  }
  process.env.AGENT_MEMORY_AGENT_ID = 'v4-agent'
  process.env.AGENT_MEMORY_WORK_DIR = workDir
  process.env.AGENT_MEMORY_SCOPE = scope
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })
}

test('M1: 多版本 Node 运行时探测支持 22.13+ / 24 / 25+ 且拒绝旧版本', () => {
  assert.equal(v4.isSupportedNodeVersion('22.13.0'), true)
  assert.equal(v4.isSupportedNodeVersion('22.18.1'), true)
  assert.equal(v4.isSupportedNodeVersion('24.0.0'), true)
  assert.equal(v4.isSupportedNodeVersion('25.2.0'), true)
  assert.equal(v4.isSupportedNodeVersion('26.0.0'), true)
  assert.equal(v4.isSupportedNodeVersion('22.12.9'), false)
  assert.equal(v4.isSupportedNodeVersion('20.18.0'), false)
  assert.equal(isSupportedVersion('v22.13.0'), true)
  assert.equal(isSupportedVersion('v25.1.0'), true)
  assert.equal(isSupportedVersion('v20.11.0'), false)

  const info = v4.probeRuntime()
  assert.equal(info.supported, true)
  assert.equal(info.sqliteAvailable, true)
  assert.ok(info.sqliteVersion)
})

test('M2: SQLite WAL 统一引擎支持双时间线时间旅行、递归 CTE 知识图谱与内置 Float32 向量检索', t => {
  const dir = makeTempDir(t, 'am-v4-sqlite-')
  const engine = new v4.SqliteMemoryEngine(path.join(dir, 'v4-engine.sqlite'))
  t.after(() => engine.close())

  // Insert rev 1 at T1
  engine.upsertRevision({
    memoryId: 'core/api-rate-limit',
    project: 'core',
    topic: 'api-rate-limit',
    kind: 'rule',
    revision: 1,
    condition: 'Calling hot query endpoints per tenant',
    finding: 'Default limit is 10 req/s returning RATE_TOO_FAST',
    exception: 'Allowlisted tenants may burst higher',
    evidence: 'src/ApiRateLimiter.java:10',
    aliases: ['RATE_TOO_FAST'],
    expiresOn: '2028-12-31',
    validFrom: '2026-01-01T00:00:00Z',
    recordedAt: '2026-01-01T00:00:00Z',
  }, '2026-01-01T00:00:00Z')

  // Supersede with rev 2 at T2
  engine.upsertRevision({
    memoryId: 'core/api-rate-limit',
    project: 'core',
    topic: 'api-rate-limit',
    kind: 'rule',
    revision: 2,
    condition: 'Calling hot query endpoints per tenant',
    finding: 'Default limit raised to 20 req/s returning RATE_TOO_FAST',
    exception: 'Allowlisted tenants may burst higher',
    evidence: 'src/ApiRateLimiter.java:30',
    aliases: ['RATE_TOO_FAST'],
    expiresOn: '2028-12-31',
    validFrom: '2026-06-01T00:00:00Z',
    recordedAt: '2026-06-01T00:00:00Z',
  }, '2026-06-01T00:00:00Z')

  // Insert second memory anchored in the same file to test Graph 2-hop CTE traversal
  engine.upsertRevision({
    memoryId: 'core/rate-burst-bucket',
    project: 'core',
    topic: 'rate-burst-bucket',
    kind: 'diagnostic',
    revision: 1,
    condition: 'Investigating sudden HTTP 429 spikes',
    finding: 'Token bucket refills every 100ms inside ApiRateLimiter',
    exception: 'Healthcheck endpoints bypass the limiter',
    evidence: 'src/ApiRateLimiter.java:55',
    aliases: ['HTTP-429'],
    expiresOn: '2028-12-31',
    validFrom: '2026-06-01T00:00:00Z',
    recordedAt: '2026-06-01T00:00:00Z',
  }, '2026-06-01T00:00:00Z')

  const stats = engine.stats()
  assert.equal(stats.journalMode, 'wal')
  assert.equal(stats.revisions, 3)
  assert.equal(stats.activeMemories, 2)
  assert.ok(stats.graphNodes >= 4)
  assert.ok(stats.graphEdges >= 4)

  // Bi-temporal time-travel: March 2026 sees rev 1 (10 req/s); July 2026 sees rev 2 (20 req/s)
  const march = engine.getActiveAsOf('2026-03-15T00:00:00Z', 'core')
  assert.equal(march.length, 1)
  assert.equal(march[0].revision, 1)
  assert.match(march[0].finding, /10 req\/s/)

  const july = engine.getActiveAsOf('2026-07-01T00:00:00Z', 'core')
  assert.equal(july.length, 2)
  assert.equal(july.find(r => r.memoryId === 'core/api-rate-limit').revision, 2)

  // Timeline shows supersededBy link
  const timeline = engine.getTimeline('core/api-rate-limit')
  assert.equal(timeline.length, 2)
  assert.equal(timeline[0].supersededBy, 2)
  assert.equal(timeline[0].validTo, '2026-06-01T00:00:00Z')

  // Knowledge Graph recursive CTE discovers shared-file sibling memory
  const hood = engine.getNeighborhood('core/api-rate-limit', 2)
  assert.ok(hood.relatedMemoryIds.includes('core/rate-burst-bucket'))

  // Embedded Float32 vector BLOB cosine search (0 C++ addons)
  engine.upsertVector('core/api-rate-limit', 2, 'test-vec', new Float32Array([1, 0, 0]))
  engine.upsertVector('core/rate-burst-bucket', 1, 'test-vec', new Float32Array([0, 1, 0]))
  const vecHits = engine.searchVectors(new Float32Array([0.95, 0.05, 0]), { model: 'test-vec', today: '2026-08-01' })
  assert.equal(vecHits.length, 1)
  assert.equal(vecHits[0].revision.memoryId, 'core/api-rate-limit')
  assert.ok(vecHits[0].similarity > 0.99)
})

test('M3: AST 符号锚定（忽略注释格式化、识别移位与语义修改、追踪 git mv 重命名）与三段式混合检索', async t => {
  const dir = makeTempDir(t, 'am-v4-ast-')
  const srcDir = path.join(dir, 'src')
  fs.mkdirSync(srcDir, { recursive: true })

  // Create Java + TS + Python files
  const javaFile = path.join(srcDir, 'WorkerPool.java')
  fs.writeFileSync(javaFile, [
    'package com.example;',
    'public class WorkerPool {',
    '  public void submitOnlineTask(Runnable task) {',
    '    // Must reject with ABORT policy',
    '    executeWithPolicy(task, "ABORT");',
    '  }',
    '}',
  ].join('\n'))

  const anchor1 = v4.extractSymbolAnchor(dir, 'src/WorkerPool.java:5')
  assert.ok(anchor1)
  assert.equal(anchor1.symbolPath, 'WorkerPool.submitOnlineTask')
  assert.equal(anchor1.symbolKind, 'method')

  // Adding comments + blank lines inside the method does NOT change normalized structural hash
  fs.writeFileSync(javaFile, [
    'package com.example;',
    'public class WorkerPool {',
    '  public void submitOnlineTask(Runnable task) {',
    '    /* New explanatory comment */',
    '    // Another comment',
    '    executeWithPolicy(task, "ABORT");',
    '  }',
    '}',
  ].join('\n'))
  const rec = {
    memoryId: 'core/worker-abort',
    project: 'core',
    topic: 'worker-abort',
    kind: 'rule',
    revision: 1,
    condition: 'Online tasks',
    finding: 'Use ABORT policy',
    exception: 'Batch jobs may use CALLER_RUNS',
    evidence: 'src/WorkerPool.java:5',
    expiresOn: '2028-12-31',
    symbolAnchor: anchor1,
  }
  const exactRes = v4.checkAstDriftForRecord(rec, dir, { today: '2026-08-01' })
  assert.equal(exactRes.status, 'verified')
  assert.equal(exactRes.confidence, 'ast-exact')

  // Moving the method 25 lines down with identical body -> `shifted` with exact suggestedEvidence
  const padding = Array.from({ length: 25 }, (_, i) => `  // padding ${i + 1}`)
  fs.writeFileSync(javaFile, [
    'package com.example;',
    'public class WorkerPool {',
    ...padding,
    '  public void submitOnlineTask(Runnable task) {',
    '    executeWithPolicy(task, "ABORT");',
    '  }',
    '}',
  ].join('\n'))
  const shiftedRes = v4.checkAstDriftForRecord(rec, dir, { today: '2026-08-01' })
  assert.equal(shiftedRes.status, 'shifted')
  assert.equal(shiftedRes.confidence, 'ast-shifted')
  assert.equal(shiftedRes.suggestedEvidence, 'src/WorkerPool.java:28')

  // Changing implementation inside the method -> `symbol_modified`
  fs.writeFileSync(javaFile, [
    'package com.example;',
    'public class WorkerPool {',
    ...padding,
    '  public void submitOnlineTask(Runnable task) {',
    '    executeWithPolicy(task, "CALLER_RUNS");',
    '  }',
    '}',
  ].join('\n'))
  const modRes = v4.checkAstDriftForRecord(rec, dir, { today: '2026-08-01' })
  assert.equal(modRes.status, 'symbol_modified')

  // Git rename tracking (`git mv`) -> `renamed`
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' })
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' })
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir, stdio: 'ignore' })
  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' })
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'ignore' })
  execFileSync('git', ['mv', 'src/WorkerPool.java', 'src/OnlineWorkerPool.java'], { cwd: dir, stdio: 'ignore' })
  const renamedRes = v4.checkAstDriftForRecord(rec, dir, { today: '2026-08-01' })
  assert.equal(renamedRes.status, 'renamed')
  assert.equal(renamedRes.renamedTo, 'src/OnlineWorkerPool.java')

  // Three-Stage Hybrid Retrieval (Code-Aware CamelCase/snake_case tokenizer + Custom Vector + Graph Expansion + Rerank)
  const engine = new v4.SqliteMemoryEngine(':memory:')
  t.after(() => engine.close())
  engine.upsertRevision({
    memoryId: 'core/rate-limit',
    project: 'core',
    topic: 'rate-limit',
    kind: 'rule',
    revision: 1,
    condition: 'Querying ApiRateLimiter on hot endpoints',
    finding: 'Return HTTP 429 RATE_TOO_FAST above 20 req/s',
    exception: 'Health endpoints exempted',
    evidence: 'src/ApiRateLimiter.java:10',
    aliases: ['ApiRateLimiter', 'RATE_TOO_FAST'],
    expiresOn: '2028-12-31',
  })
  engine.upsertRevision({
    memoryId: 'core/retry-backoff',
    project: 'core',
    topic: 'retry-backoff',
    kind: 'procedure',
    revision: 1,
    condition: 'Handling upstream 429 from ApiRateLimiter',
    finding: 'Retry GET with gateway.retry.max=2 and 200ms backoff',
    exception: 'Never retry POST writes',
    evidence: 'src/ApiRateLimiter.java:42',
    aliases: ['gateway.retry.max'],
    expiresOn: '2028-12-31',
  })

  // Searching natural English "rate limiter" matches `ApiRateLimiter` via code-aware tokenizer + pulls graph sibling!
  let rerankCalled = false
  const res = await v4.hybridRecall(engine, 'rate limiter', {
    project: 'core',
    today: '2026-08-01',
    embeddingProvider: {
      name: 'mock-embed',
      async embed(texts) {
        return texts.map(tx => tx.toLowerCase().includes('rate') ? new Float32Array([1, 0]) : new Float32Array([0, 1]))
      },
    },
    async rerank(_q, hits) {
      rerankCalled = true
      return hits
    },
  })
  assert.equal(res.status, 'HIT')
  assert.equal(res.mode, 'fts+vector+graph')
  assert.equal(rerankCalled, true)
  assert.equal(res.hits[0].memory.memoryId, 'core/rate-limit')
  assert.ok(res.hits.some(h => h.memory.memoryId === 'core/retry-backoff' && h.channels.includes('graph')))
})

test('M3 + M4: 分级自治治理、一键回锚/续期、MCP Streamable HTTP、PR 漂移门禁与 Web 批量接口全链路', async t => {
  const workDir = makeTempDir(t, 'am-v4-e2e-')
  withWorkspaceEnv(t, workDir)

  const srcDir = path.join(workDir, 'src')
  fs.mkdirSync(srcDir, { recursive: true })
  fs.writeFileSync(path.join(srcDir, 'CacheService.ts'), [
    'export class CacheService {',
    '  public static readonly LEASE_MS = 30000;',
    '  public readHotConfig() { return CacheService.LEASE_MS; }',
    '}',
  ].join('\n'))

  initialize({ scope: 'v4test', projects: ['core', 'billing'], mode: 'lexical', feishu: null })
  const ctx = context(configuration())

  // 1. Tiered Autonomy: Tier-1 `diagnostic` with verified anchor & zero conflict -> auto-published!
  const tier1 = await captureWithTieredAutonomy(ctx, {
    project: 'core',
    topic: 'cache-lease-diag',
    kind: 'diagnostic',
    condition: 'Inspecting CacheService hot reads',
    finding: 'Default LEASE_MS is 30000ms on readHotConfig',
    exception: 'Cold boot skips cache',
    evidence: 'src/CacheService.ts:2',
    aliases: ['LEASE_MS'],
  })
  assert.equal(tier1.status, 'auto-published')
  assert.equal(tier1.trustLevel, 'auto-verified')

  // 2. Tiered Autonomy: Contradicting `rule` or updating same memory -> routed to Human Review!
  const tier2 = await captureWithTieredAutonomy(ctx, {
    project: 'core',
    topic: 'cache-lease-rule',
    kind: 'rule',
    condition: 'Configuring CacheService lease',
    finding: 'Never allow LEASE_MS to exceed 60000ms',
    exception: 'None',
    evidence: 'src/CacheService.ts:2',
  })
  assert.equal(tier2.status, 'pending-human-review')

  // 3. Shift CacheService.ts down 20 lines -> AST drift detects shift -> 1-click reanchorMemory fixes it!
  const shiftedLines = [
    ...Array.from({ length: 20 }, (_, i) => `// header ${i + 1}`),
    'export class CacheService {',
    '  public static readonly LEASE_MS = 30000;',
    '  public readHotConfig() { return CacheService.LEASE_MS; }',
    '}',
  ]
  fs.writeFileSync(path.join(srcDir, 'CacheService.ts'), shiftedLines.join('\n'))

  const driftBefore = runAstDrift(ctx, { project: 'core' })
  assert.equal(driftBefore.ok, true)
  assert.equal(driftBefore.summary.shifted, 1)
  const driftedItem = driftBefore.items.find(i => i.memoryId === 'core/cache-lease-diag')
  assert.ok(['src/CacheService.ts:22', 'src/CacheService.ts:23'].includes(driftedItem.suggestedEvidence))

  // Export before fix and test M4 GitHub Actions PR Drift Guard!
  exportMemories(ctx, { outDir: '.agent-memory-shared' })
  const prReport = v4.runPrDriftGuard({
    repoRoot: workDir,
    sharedDir: '.agent-memory-shared',
    changedFiles: ['src/CacheService.ts'],
    failOnAffectedDrift: true,
  })
  assert.equal(prReport.passed, false)
  assert.equal(prReport.driftedAffected, 1)
  assert.match(prReport.markdown, /agent-memory-pr-drift-guard/)
  assert.match(prReport.markdown, /src\/CacheService\.ts:(?:22|23)/)

  // 1-click Re-anchor + 1-click Renew!
  const reanchored = await reanchorMemory(ctx, {
    memoryId: 'core/cache-lease-diag',
    suggestedEvidence: driftedItem.suggestedEvidence,
    autoApprove: true,
  })
  assert.equal(reanchored.status, 'reanchored')
  assert.equal(reanchored.evidence, driftedItem.suggestedEvidence)

  const renewed = await renewMemory(ctx, { memoryId: 'core/cache-lease-diag', days: 180 })
  assert.equal(renewed.status, 'renewed')

  // 4. Cross-project MCP recall (`project: "all"`) & `memory_graph` tool
  const crossRecall = await callTool('memory_recall', { project: 'all', query: 'LEASE_MS' })
  assert.equal(crossRecall.status, 'HIT')
  assert.equal(crossRecall.entries[0].memoryId, 'core/cache-lease-diag')

  const graphView = queryGraph(ctx, { memoryId: 'core/cache-lease-diag' })
  assert.equal(graphView.mode, 'neighborhood')
  assert.equal(graphView.telemetry.journalMode, 'wal')

  // 5. M4 MCP Streamable HTTP Transport (2025-06-18): Auth + Origin + Session + SSE
  const httpMcp = await startHttpServer({ port: 0, bearerToken: 'secret-test-token' })
  t.after(() => httpMcp.close())

  const healthRes = await fetch(`${httpMcp.url}/health`)
  assert.equal(healthRes.status, 200)
  const healthJson = await healthRes.json()
  assert.equal(healthJson.transport, 'streamable-http')

  // Reject missing Bearer token (401)
  const unauth = await fetch(httpMcp.mcpUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  })
  assert.equal(unauth.status, 401)

  // Reject untrusted Origin (403 anti-DNS-rebinding)
  const badOrigin = await fetch(httpMcp.mcpUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer secret-test-token', origin: 'https://evil.example' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  })
  assert.equal(badOrigin.status, 403)

  // Initialize session & receive Mcp-Session-Id
  const initRes = await fetch(httpMcp.mcpUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer secret-test-token' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }),
  })
  assert.equal(initRes.status, 200)
  const sessionId = initRes.headers.get('mcp-session-id')
  assert.ok(sessionId && sessionId.length === 32)
  const initBody = await initRes.json()
  assert.equal(initBody.result.protocolVersion, '2025-06-18')

  // Call tools/list in SSE response mode
  const sseRes = await fetch(httpMcp.mcpUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      authorization: 'Bearer secret-test-token',
      'mcp-session-id': sessionId,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
  })
  assert.equal(sseRes.status, 200)
  assert.match(sseRes.headers.get('content-type'), /text\/event-stream/)
  const sseText = await sseRes.text()
  assert.match(sseText, /memory_graph/)
  assert.match(sseText, /memory_reanchor/)

  // Delete session cleanly
  const delRes = await fetch(httpMcp.mcpUrl, {
    method: 'DELETE',
    headers: { authorization: 'Bearer secret-test-token', 'mcp-session-id': sessionId },
  })
  assert.equal(delRes.status, 200)

  // 6. Web Workbench v4 endpoints: POST /api/graph & POST /api/review/batch
  const uiSrv = await createUiServer({ port: 0 })
  t.after(() => uiSrv.close())

  const uiGraph = await fetch(`${uiSrv.url}/api/graph`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': uiSrv.csrfToken },
    body: JSON.stringify({}),
  })
  assert.equal(uiGraph.status, 200)
  const uiGraphJson = await uiGraph.json()
  assert.equal(uiGraphJson.telemetry.journalMode, 'wal')
  assert.ok(uiGraphJson.activeCount >= 1)

  const ov = await (await fetch(`${uiSrv.url}/api/overview`)).json()
  const openProp = ov.proposals.find(p => p.memoryId === 'core/cache-lease-rule' && p.status === 'pending')
  assert.ok(openProp)
  const batchRes = await fetch(`${uiSrv.url}/api/review/batch`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': uiSrv.csrfToken },
    body: JSON.stringify({
      items: [{
        proposalId: openProp.proposalId,
        proposalDigest: openProp.proposalDigest,
        memoryId: openProp.memoryId,
        baseRevision: openProp.baseRevision,
        decision: 'accept',
        verifiedEvidence: openProp.entry.evidence,
        expiresOn: '2028-12-31',
      }],
    }),
  })
  assert.equal(batchRes.status, 200)
  const batchJson = await batchRes.json()
  assert.equal(batchJson.count, 1)
})
