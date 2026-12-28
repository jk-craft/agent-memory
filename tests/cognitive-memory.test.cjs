'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const v4 = require('../scripts/v4/index.cjs')
const { initialize, configuration, context } = require('../scripts/setup.cjs')
const { callTool } = require('../scripts/mcp.cjs')
const { runPromptHook } = require('../scripts/hook.cjs')
const { createServer: createUiServer } = require('../scripts/ui.cjs')
const {
  consolidateCognitiveMemory,
  runCognitiveRecall,
} = require('../scripts/v4-bridge.cjs')

function makeTempDir(t, prefix) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 80 }))
  return dir
}

function withWorkspaceEnv(t, workDir, scope = 'cogtest') {
  const saved = {
    AGENT_MEMORY_AGENT_ID: process.env.AGENT_MEMORY_AGENT_ID,
    AGENT_MEMORY_WORK_DIR: process.env.AGENT_MEMORY_WORK_DIR,
    AGENT_MEMORY_SCOPE: process.env.AGENT_MEMORY_SCOPE,
  }
  process.env.AGENT_MEMORY_AGENT_ID = 'cog-agent'
  process.env.AGENT_MEMORY_WORK_DIR = workDir
  process.env.AGENT_MEMORY_SCOPE = scope
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })
}

test('Tier 1 + Tier 2 + Tier 3: Core Blocks 自编辑与安全预算、Episodic 艾宾浩斯遗忘强化、Semantic 双时间线自动覆写', async t => {
  const dir = makeTempDir(t, 'am-cog-unit-')
  const engine = new v4.SqliteMemoryEngine(path.join(dir, 'v4-engine.sqlite'))
  t.after(() => engine.close())

  // Tier 1: Core Working Memory Blocks
  const defaults = engine.ensureDefaultCoreBlocks('2026-01-01T00:00:00Z')
  assert.equal(defaults.length, 4)

  const b1 = engine.updateCoreBlock({
    blockKey: 'user_preferences',
    operation: 'replace',
    content: 'Prefer strict TypeScript, concise diffs, zero external runtime deps.',
    updatedBy: 'agent',
  })
  assert.equal(b1.version, 2)

  const b2 = engine.updateCoreBlock({
    blockKey: 'user_preferences',
    operation: 'append',
    content: 'Always verify with real tests before finishing.',
    updatedBy: 'agent',
  })
  assert.equal(b2.version, 3)
  assert.match(b2.content, /Always verify/)
  assert.equal(engine.getCoreBlockHistory('user_preferences').length, 2)

  // Secret guard & char budget enforcement
  assert.throws(() => engine.updateCoreBlock({
    blockKey: 'user_preferences',
    operation: 'append',
    content: 'api_key=sk-secret-value-1234567890',
  }), /secret/i)
  assert.throws(() => engine.updateCoreBlock({
    blockKey: 'user_preferences',
    operation: 'replace',
    content: 'x'.repeat(250),
    charLimit: 200,
  }), /budget/i)

  // Tier 2: Episodic Memory + Ebbinghaus Decay & Spaced-Repetition Reinforcement
  const oldEp = engine.logEpisode({
    project: 'core',
    goal: 'Old transient DNS blip investigation',
    resolution: 'Restarted local resolver',
    outcome: 'workaround',
    importance: 0.4,
    createdAt: '2026-01-01T00:00:00Z',
  })
  const hotEp = engine.logEpisode({
    project: 'core',
    goal: 'Fix Netty epoll connection leak in PaymentClient',
    attempts: ['Increased pool max connections', 'Upgraded Netty native transport'],
    failures: ['Increasing pool size only delayed OOM by 10 minutes'],
    resolution: 'Always release ByteBuf in finally block inside PaymentClient.send',
    files: ['src/PaymentClient.java:18'],
    symbols: ['PaymentClient.send'],
    outcome: 'solved',
    importance: 0.85,
    createdAt: '2026-06-01T00:00:00Z',
  })
  // Verify decay over 60 days vs fresh episode
  const listInJune = engine.listEpisodes({ project: 'core', nowIso: '2026-06-02T00:00:00Z' })
  const oldView = listInJune.find(e => e.episodeId === oldEp.episodeId)
  const hotView = listInJune.find(e => e.episodeId === hotEp.episodeId)
  assert.ok(oldView.activation < 0.05)
  assert.ok(hotView.activation > 0.75)

  // Spaced-repetition reinforcement on search
  const epSearch = engine.searchEpisodes('Netty ByteBuf PaymentClient', {
    project: 'core',
    reinforce: true,
    nowIso: '2026-06-03T00:00:00Z',
  })
  assert.equal(epSearch.length, 1)
  assert.equal(epSearch[0].episode.recallCount, 1)
  assert.ok(epSearch[0].episode.stabilityDays > 20)

  // Tier 3: Bi-Temporal Semantic Fact Triples with automatic contradiction supersession
  const r1 = engine.assertTriple({
    project: 'core',
    subject: 'payment-service',
    predicate: 'uses_cache',
    object: 'Redis',
    validFrom: '2026-02-01T00:00:00Z',
  }, '2026-02-01T00:00:00Z')
  assert.equal(r1.action, 'inserted')

  const r2 = engine.assertTriple({
    project: 'core',
    subject: 'payment-service',
    predicate: 'uses_cache',
    object: 'Valkey',
    validFrom: '2026-06-01T00:00:00Z',
  }, '2026-06-01T00:00:00Z')
  assert.equal(r2.action, 'superseded')
  assert.equal(r2.supersededTriples.length, 1)
  assert.equal(r2.supersededTriples[0].object, 'Redis')

  // Time-travel on semantic triples: March -> Redis; July -> Valkey
  const marchFacts = engine.listTriples({ project: 'core', asOf: '2026-03-15T00:00:00Z' })
  assert.equal(marchFacts.length, 1)
  assert.equal(marchFacts[0].object, 'Redis')
  const activeFacts = engine.listTriples({ project: 'core', includeSuperseded: false })
  assert.equal(activeFacts.length, 1)
  assert.equal(activeFacts[0].object, 'Valkey')

  // Sleep Consolidation: decays oldEp, keeps hotEp
  const sleepReport = await v4.runCognitiveConsolidation(engine, {
    project: 'core',
    nowIso: '2026-06-05T00:00:00Z',
    decayThreshold: 0.22,
  })
  assert.equal(sleepReport.decayedCount, 1)
  assert.ok(sleepReport.archivedEpisodeIds.includes(oldEp.episodeId))
})

test('Lexer 状态机 AST 精确跳过字符串/注释中的假大括号，且支持 Tree-sitter 适配器插拔', t => {
  const dir = makeTempDir(t, 'am-lexer-ast-')
  const file = path.join(dir, 'JsonHelper.ts')
  fs.writeFileSync(file, [
    'export class JsonHelper {',
    '  public formatTemplate() {',
    '    const fakeClose = "} } } not end of method";',
    '    // } comment brace should be ignored too',
    '    /* } block comment brace */',
    '    return `prefix } ${fakeClose}`;',
    '  }',
    '  public secondMethod() { return 42; }',
    '}',
  ].join('\n'))

  const anchor = v4.extractSymbolAnchor(dir, 'JsonHelper.ts:6')
  assert.ok(anchor)
  assert.equal(anchor.symbolPath, 'JsonHelper.formatTemplate')
  assert.equal(anchor.startLine, 2)
  assert.equal(anchor.endLine, 7)

  // Verify pluggable Tree-sitter adapter hook
  assert.equal(v4.getActiveParserMode(), 'lexer-state-machine')
  v4.registerTreeSitterAdapter({
    name: 'mock-wasm',
    parseSymbols() {
      return [{
        name: 'customNode',
        kind: 'function',
        symbolPath: 'MockTS.customNode',
        startLine: 1,
        endLine: 9,
        signature: 'mock',
        contentHash: 'deadbeef00001111',
      }]
    },
  })
  t.after(() => v4.clearTreeSitterAdapter())
  assert.equal(v4.getActiveParserMode(), 'tree-sitter:mock-wasm')
  const adapted = v4.extractSymbolAnchor(dir, 'JsonHelper.ts:6')
  assert.equal(adapted.symbolPath, 'MockTS.customNode')
})

test('四层认知全链路：MCP 认知工具 + 情景自动晋升为程序规则 + Hook 热注入 + Web 工作台认知 API', async t => {
  const workDir = makeTempDir(t, 'am-cog-e2e-')
  withWorkspaceEnv(t, workDir)

  const srcDir = path.join(workDir, 'src')
  fs.mkdirSync(srcDir, { recursive: true })
  fs.writeFileSync(path.join(srcDir, 'WorkerPool.java'), [
    'public class WorkerPool {',
    '  public void submit() {',
    '    // ABORT policy protects web worker threads',
    '    rejectWith("ABORT");',
    '  }',
    '}',
  ].join('\n'))

  initialize({ scope: 'cogtest', projects: ['core'], mode: 'lexical', feishu: null })
  const ctx = context(configuration())

  // 1. MCP self-editing Core Working Memory
  const coreUpd = await callTool('memory_core_update', {
    blockKey: 'user_preferences',
    operation: 'replace',
    content: 'Prefer zero runtime deps and strict TypeScript tests.',
  })
  assert.equal(coreUpd.blockKey, 'user_preferences')
  const coreRead = await callTool('memory_core_read', { blockKey: 'user_preferences', includeHistory: true })
  assert.equal(coreRead.block.version, 2)
  assert.equal(coreRead.history.length, 1)

  // 2. Log 2 recurring Episodic experiences on the same file/symbol -> auto-extracts triple + qualifies for Promotion!
  await callTool('memory_episode_log', {
    project: 'core',
    goal: 'Debug web worker saturation under burst traffic',
    failures: ['Tried CALLER_RUNS which stalled HTTP acceptor threads'],
    resolution: 'WorkerPool uses ABORT policy for online web threads',
    files: ['src/WorkerPool.java:4'],
    symbols: ['WorkerPool'],
    outcome: 'solved',
  })
  await callTool('memory_episode_log', {
    project: 'core',
    goal: 'Second incident: web worker saturation in WorkerPool',
    failures: ['CALLER_RUNS blocked request loop again'],
    resolution: 'Keep WorkerPool on ABORT policy and shed load cleanly',
    files: ['src/WorkerPool.java:4'],
    symbols: ['WorkerPool'],
    outcome: 'solved',
  })

  // 3. Assert Semantic Fact via MCP & supersede it
  await callTool('memory_fact_assert', { project: 'core', subject: 'cache-layer', predicate: 'uses', object: 'Redis' })
  const sup = await callTool('memory_fact_assert', { project: 'core', subject: 'cache-layer', predicate: 'uses', object: 'Valkey' })
  assert.equal(sup.action, 'superseded')

  // 4. Cognitive Sleep Consolidation with `stagePromotions: true` promotes recurring Episode -> Procedural Pending Proposal!
  const cons = await consolidateCognitiveMemory(ctx, { project: 'core', stagePromotions: true })
  assert.ok(cons.promotionCandidates.length >= 1)
  assert.ok(cons.stagedPromotions.length >= 1)

  // 5. Unified 4-Tier Cognitive Recall returns all 4 layers
  const bundle = await runCognitiveRecall(ctx, { query: 'WorkerPool ABORT Valkey', project: 'core' })
  assert.ok(bundle.coreBlocks.length >= 1)
  assert.ok(bundle.episodes.length >= 1)
  assert.ok(bundle.semanticTriples.length >= 1)

  // 6. UserPromptSubmit Hook hot-injects Core Working Memory + Semantic Facts + Past Episode Warnings!
  const hookOut = await runPromptHook({
    rawInput: JSON.stringify({ prompt: 'WorkerPool saturation and cache-layer Valkey config' }),
    format: 'claude',
  })
  assert.ok(hookOut)
  const hookJson = JSON.parse(hookOut)
  const injected = hookJson.hookSpecificOutput.additionalContext
  assert.match(injected, /core working memory/i)
  assert.match(injected, /user_preferences/)
  assert.match(injected, /Valkey/)
  assert.match(injected, /past episodes/i)

  // 7. Web Workbench Cognitive APIs
  const uiSrv = await createUiServer({ port: 0 })
  t.after(() => uiSrv.close())
  const cogOv = await fetch(`${uiSrv.url}/api/cognitive/overview`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': uiSrv.csrfToken },
    body: JSON.stringify({}),
  })
  assert.equal(cogOv.status, 200)
  const cogJson = await cogOv.json()
  assert.equal(cogJson.coreBlocks.length, 4)
  assert.ok(cogJson.episodes.length >= 2)
  assert.ok(cogJson.triples.length >= 2)
})
