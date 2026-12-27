'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const CLI_ENTRY = path.resolve(__dirname, '../scripts/cli.cjs')
const { clock, Invalid, digest } = require('../scripts/storage.cjs')
const { context, setup } = require('../scripts/setup.cjs')
const { MODEL_PRESETS, getModelPreset, vectorBytesFor } = require('../scripts/models.cjs')
const { sanitizePrompt, runPromptHook, formatHookConfig } = require('../scripts/hook.cjs')
const { exportMemories, importMemories } = require('../scripts/git-sync.cjs')
const { createServer } = require('../scripts/ui.cjs')

test('时区可配置：AGENT_MEMORY_TIMEZONE 影响日期计算，非法时区拒绝', t => {
  const prev = process.env.AGENT_MEMORY_TIMEZONE
  t.after(() => {
    if (prev === undefined) delete process.env.AGENT_MEMORY_TIMEZONE
    else process.env.AGENT_MEMORY_TIMEZONE = prev
  })
  const ts = Date.parse('2026-06-15T18:30:00Z')
  delete process.env.AGENT_MEMORY_TIMEZONE
  assert.equal(clock.timeZone(), 'Asia/Shanghai')
  assert.equal(clock.format(ts), '2026-06-16')

  process.env.AGENT_MEMORY_TIMEZONE = 'UTC'
  assert.equal(clock.format(ts), '2026-06-15')

  process.env.AGENT_MEMORY_TIMEZONE = 'America/Los_Angeles'
  assert.equal(clock.format(ts), '2026-06-15')

  process.env.AGENT_MEMORY_TIMEZONE = 'Invalid/Timezone'
  assert.throws(() => clock.format(ts), Invalid)
})

test('多语言向量模型预设：中文 512 维、英文 384 维、多语言 E5 384 维与 doctor --full 验证', t => {
  assert.equal(Object.keys(MODEL_PRESETS).length, 3)
  assert.equal(vectorBytesFor('bge-small-zh-v1.5'), 512 * 4)
  assert.equal(vectorBytesFor('bge-small-en-v1.5'), 384 * 4)
  assert.equal(vectorBytesFor('multilingual-e5-small'), 384 * 4)
  assert.equal(getModelPreset('unknown-model'), null)

  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-multilang-')))
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }))
  const sha = digest('weights-en')
  const config = {
    workDir, agentId: 'codex', scope: 'global', projects: ['demo'],
    mode: 'hybrid', modelName: 'bge-small-en-v1.5', modelVersion: 'en-q8', modelSha256: sha,
  }
  const ctx = context(config)
  assert.equal(ctx.vectorBytes, 384 * 4)
  assert.ok(ctx.modelDir.endsWith(path.join('models', 'bge-small-en-v1.5')))
  setup(ctx)
  fs.writeFileSync(path.join(ctx.root, 'config.json'), JSON.stringify(config), { mode: 0o600 })

  // Mock runtime dependencies + 384-dim offline model
  fs.mkdirSync(path.join(ctx.runtimeDir, 'node_modules', 'sqlite-vec'), { recursive: true })
  fs.mkdirSync(path.join(ctx.runtimeDir, 'node_modules', '@huggingface', 'transformers'), { recursive: true })
  fs.mkdirSync(path.join(ctx.runtimeDir, 'node_modules', 'onnxruntime-node'), { recursive: true })
  fs.copyFileSync(path.resolve(__dirname, '../scripts/hybrid/manifest.json'), path.join(ctx.runtimeDir, 'package.json'))
  fs.copyFileSync(path.resolve(__dirname, '../scripts/hybrid/lock.json'), path.join(ctx.runtimeDir, 'package-lock.json'))
  for (const [name, version] of Object.entries(require('../scripts/hybrid/manifest.json').dependencies)) {
    fs.writeFileSync(path.join(ctx.runtimeDir, 'node_modules', name, 'package.json'), JSON.stringify({ name, version }))
  }
  fs.writeFileSync(path.join(ctx.runtimeDir, 'node_modules/sqlite-vec/index.js'), "exports.load = db => db.function('vec_distance_cosine', (a, b) => 0)")
  fs.writeFileSync(path.join(ctx.runtimeDir, 'node_modules/@huggingface/transformers/index.js'),
    'exports.env = {}; exports.pipeline = async () => Object.assign(async () => ({data: Array(384).fill(1)}), {dispose() {}})')
  for (const name of ['config.json', 'tokenizer.json', 'tokenizer_config.json']) fs.writeFileSync(path.join(ctx.modelDir, name), '{}')
  fs.mkdirSync(path.join(ctx.modelDir, 'onnx'), { recursive: true })
  fs.writeFileSync(path.join(ctx.modelDir, 'onnx', 'model_quantized.onnx'), 'weights-en')

  const doc = spawnSync(process.execPath, [CLI_ENTRY, 'doctor', '--full'], {
    env: { AGENT_MEMORY_WORK_DIR: workDir, AGENT_MEMORY_AGENT_ID: 'codex' }, encoding: 'utf8', timeout: 10000,
  })
  assert.equal(doc.status, 0, doc.stdout + doc.stderr)
  assert.equal(JSON.parse(doc.stdout).hybrid.inference, true)
})

test('Hook 自动召回：脱敏清洗、未初始化静默跳过、命中输出 Claude UserPromptSubmit JSON', async t => {
  const cleaned = sanitizePrompt('请帮我查缓存刷新策略 https://evil.test/x secret=sk-1234567890abcdef a@b.com 13800138000 ```code```')
  assert.match(cleaned, /缓存刷新策略/)
  assert.doesNotMatch(cleaned, /evil\.test|sk-123|a@b\.com|13800138000/)

  const hookCfg = JSON.parse(formatHookConfig({ client: 'claude', npxSpec: 'github:demo/agent-memory' }))
  assert.match(hookCfg.hooks.UserPromptSubmit[0].hooks[0].command, /npx -y github:demo\/agent-memory hook prompt/)

  // Uninitialized directory returns null silently
  const emptyDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-hook-empty-')))
  t.after(() => fs.rmSync(emptyDir, { recursive: true, force: true }))
  const emptyRes = spawnSync(process.execPath, [CLI_ENTRY, 'hook', 'prompt'], {
    cwd: emptyDir, env: {}, input: JSON.stringify({ prompt: '缓存读取会刷新租约吗', cwd: emptyDir }), encoding: 'utf8',
  })
  assert.equal(emptyRes.status, 0)
  assert.equal(emptyRes.stdout.trim(), '')

  // Initialized directory with approved memory injects hookSpecificOutput.additionalContext
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-hook-hit-')))
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }))
  const run = (args, input) => spawnSync(process.execPath, [CLI_ENTRY, ...args], {
    cwd: workDir, env: {}, input: input === undefined ? undefined : (typeof input === 'string' ? input : JSON.stringify(input)), encoding: 'utf8',
  })
  assert.equal(run(['init', '--scope', 'local', '--project', 'demo']).status, 0)
  const cand = {
    project: 'demo', topic: 'cache-lease', kind: 'rule',
    condition: '读取热点配置走只读缓存时', finding: '读路径只校验缓存版本，不主动刷新租约',
    exception: '写入更新时另行刷新缓存', evidence: 'src/CacheService.java:42', aliases: ['缓存刷新策略'],
  }
  assert.equal(run(['capture'], cand).status, 0)
  assert.equal(run(['dream', '--include-today']).status, 0)
  const p = JSON.parse(run(['pending']).stdout)[0]
  assert.equal(run(['review'], {
    proposalId: p.proposalId, proposalDigest: p.proposalDigest, memoryId: p.memoryId,
    baseRevision: p.baseRevision, decision: 'accept', verifiedEvidence: cand.evidence, expiresOn: '2027-12-31',
  }).status, 0)

  const hookOut = run(['hook', 'prompt'], { prompt: '只读缓存会不会主动刷新租约？ token=SECRET999', cwd: workDir })
  assert.equal(hookOut.status, 0, hookOut.stderr)
  const parsed = JSON.parse(hookOut.stdout)
  assert.equal(parsed.hookSpecificOutput.hookEventName, 'UserPromptSubmit')
  assert.match(parsed.hookSpecificOutput.additionalContext, /demo\/cache-lease/)
  assert.doesNotMatch(hookOut.stdout, /SECRET999/)

  const textOut = run(['hook', 'prompt', '--format', 'text'], '缓存 刷新租约')
  assert.equal(textOut.status, 0)
  assert.match(textOut.stdout, /src\/CacheService\.java:42/)
})

test('Git PR 共享记忆：export 生成可读 JSON + INDEX.md，import 支持待审导入与 --approve 团队快同步', async t => {
  const repoA = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-git-a-')))
  const repoB = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-git-b-')))
  const sharedDir = path.join(repoA, '.agent-memory-shared')
  t.after(() => {
    fs.rmSync(repoA, { recursive: true, force: true })
    fs.rmSync(repoB, { recursive: true, force: true })
  })

  const runIn = (cwd, args, input) => spawnSync(process.execPath, [CLI_ENTRY, ...args], {
    cwd, env: {}, input: input === undefined ? undefined : JSON.stringify(input), encoding: 'utf8',
  })

  // Developer A approves a memory and exports for Git PR
  assert.equal(runIn(repoA, ['init', '--scope', 'team', '--project', 'demo']).status, 0)
  const cand = {
    project: 'demo', topic: 'retry-policy', kind: 'rule',
    condition: '调用下游超时时', finding: '仅对幂等读接口最多重试两次',
    exception: '写接口禁止自动重试', evidence: 'src/Client.java:88',
  }
  assert.equal(runIn(repoA, ['capture'], cand).status, 0)
  assert.equal(runIn(repoA, ['dream', '--include-today']).status, 0)
  const p = JSON.parse(runIn(repoA, ['pending']).stdout)[0]
  assert.equal(runIn(repoA, ['review'], {
    proposalId: p.proposalId, proposalDigest: p.proposalDigest, memoryId: p.memoryId,
    baseRevision: p.baseRevision, decision: 'accept', verifiedEvidence: cand.evidence, expiresOn: '2027-12-31',
  }).status, 0)

  const exp = JSON.parse(runIn(repoA, ['export']).stdout)
  assert.equal(exp.count, 1)
  assert.ok(fs.existsSync(path.join(sharedDir, 'memories', 'demo', 'retry-policy.json')))
  assert.ok(fs.existsSync(path.join(sharedDir, 'manifest.json')))
  assert.ok(fs.existsSync(path.join(sharedDir, 'INDEX.md')))
  const exportedJson = fs.readFileSync(path.join(sharedDir, 'memories', 'demo', 'retry-policy.json'), 'utf8')
  assert.doesNotMatch(exportedJson, /workDir|agentId|proposalId/)

  // Developer B imports safely to pending first
  assert.equal(runIn(repoB, ['init', '--scope', 'team', '--project', 'demo']).status, 0)
  const impPending = JSON.parse(runIn(repoB, ['import', '--from', sharedDir]).stdout)
  assert.equal(impPending.mode, 'pending')
  assert.equal(impPending.imported, 1)
  assert.equal(JSON.parse(runIn(repoB, ['pending']).stdout).length, 1)

  // Developer B imports with --approve (PR merged) -> immediately recallable & idempotent
  const impApproved = JSON.parse(runIn(repoB, ['import', '--from', sharedDir, '--approve']).stdout)
  assert.equal(impApproved.mode, 'approved')
  assert.equal(impApproved.imported, 1)
  const hit = JSON.parse(runIn(repoB, ['recall', 'demo', '超时 重试']).stdout)
  assert.equal(hit.status, 'HIT')
  assert.equal(hit.entries[0].memoryId, 'demo/retry-policy')

  const impRepeat = JSON.parse(runIn(repoB, ['import', '--from', sharedDir, '--approve']).stdout)
  assert.equal(impRepeat.imported, 0)
  assert.equal(impRepeat.skipped, 1)
})

test('升级版 Web 工作台新接口：configure 插件、notify dry-run、export/import 与 overview 向导', async t => {
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-ui-adv-')))
  const prevWork = process.env.AGENT_MEMORY_WORK_DIR
  const prevAgent = process.env.AGENT_MEMORY_AGENT_ID
  const prevHook = process.env.UI_TEST_SLACK_HOOK
  process.env.AGENT_MEMORY_WORK_DIR = workDir
  process.env.AGENT_MEMORY_AGENT_ID = 'workbench'
  process.env.UI_TEST_SLACK_HOOK = 'https://hooks.slack.com/services/T1111/B2222/XXXXXXXXXX'

  const app = await createServer({ port: 0 })
  t.after(async () => {
    await app.close()
    if (prevWork === undefined) delete process.env.AGENT_MEMORY_WORK_DIR; else process.env.AGENT_MEMORY_WORK_DIR = prevWork
    if (prevAgent === undefined) delete process.env.AGENT_MEMORY_AGENT_ID; else process.env.AGENT_MEMORY_AGENT_ID = prevAgent
    if (prevHook === undefined) delete process.env.UI_TEST_SLACK_HOOK; else process.env.UI_TEST_SLACK_HOOK = prevHook
    fs.rmSync(workDir, { recursive: true, force: true })
  })

  const post = async (route, body) => {
    const res = await fetch(app.url + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': app.csrfToken },
      body: JSON.stringify(body),
    })
    return { status: res.status, data: await res.json() }
  }

  assert.equal((await post('/api/init', { scope: 'local', projects: ['demo'], mode: 'lexical', feishu: null })).status, 200)
  assert.equal((await post('/api/configure', {
    connectors: [{ type: 'slack', name: 'team-slack', webhookEnv: 'UI_TEST_SLACK_HOOK', enabled: true }],
  })).status, 200)

  const overview = await (await fetch(app.url + '/api/overview')).json()
  assert.equal(overview.connectors.length, 1)
  assert.equal(overview.modelPresets.length, 3)
  assert.ok(overview.snippets.claudeHook.includes('UserPromptSubmit'))

  const dry = await post('/api/notify/dry-run', { day: overview.instance.today, summary: 'Dry run summary.' })
  assert.equal(dry.status, 200)
  assert.equal(dry.data.results[0].status, 'dry_run')

  const exp = await post('/api/export', { outDir: '.agent-memory-shared' })
  assert.equal(exp.status, 200)
  assert.equal(exp.data.status, 'exported')

  const imp = await post('/api/import', { fromDir: '.agent-memory-shared', approve: false })
  assert.equal(imp.status, 200)
  assert.equal(imp.data.status, 'imported')
})
