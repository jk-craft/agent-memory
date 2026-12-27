'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')

const initial = { scope: 'sandbox', projects: ['example'], mode: 'lexical', feishu: null }
const init = ['setup', '--init']
function fixture(t) {
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-setup-')))
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }))
  const env = { AGENT_CONFIG_ID: '123', CLAUDE_WORK_DIR: workDir }
  const file = path.join(workDir, '.agent-memory', initial.scope, env.AGENT_CONFIG_ID, 'config.json')
  function run(args, input) {
    return spawnSync(process.execPath, [path.resolve(__dirname, '../scripts/memory.cjs'), ...args], {
      env, input: JSON.stringify(input), encoding: 'utf8', timeout: 10000,
    })
  }
  return { env, file, run }
}

test('首次初始化绑定运行实例，后续进程自动定位且重复初始化不覆盖', t => {
  const { env, file, run } = fixture(t)
  assert.equal(run(['doctor']).status, 0)
  assert.equal(run(['pending']).status, 1)
  assert.equal(fs.existsSync(file), false)
  const result = run(init, initial)
  assert.equal(result.status, 0, result.stderr)
  const content = fs.readFileSync(file, 'utf8')
  assert.deepEqual(JSON.parse(content), { ...initial, agentId: env.AGENT_CONFIG_ID, workDir: env.CLAUDE_WORK_DIR })
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  assert.equal(run(['pending']).status, 0)
  assert.equal(run(['setup']).status, 0)
  assert.equal(run(init, { ...initial, projects: ['other'] }).status, 1)
  assert.equal(fs.readFileSync(file, 'utf8'), content)
  env.AGENT_CONFIG_ID = '321'
  assert.equal(run(['pending']).status, 1)
})

test('recall 区分未配置、越界、异常、空结果和抽样，失败不回显输入或登记', t => {
  const { env, file, run } = fixture(t)
  const query = ['recall', 'example', 'cache']
  function failed(args, status) {
    const result = run(args)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    const error = JSON.parse(result.stderr.split('\n').find(line => line.startsWith('{')))
    assert.equal(error.status, status)
    assert.ok(error.message)
    assert.ok(!result.stderr.includes(env.CLAUDE_WORK_DIR))
    assert.doesNotMatch(result.stderr, /private-value/)
  }
  failed(query, 'NOT_INITIALIZED')
  assert.equal(fs.existsSync(file), false)
  assert.equal(run(init, initial).status, 0)
  failed(['recall', 'private-value', 'cache', '--track'], 'PROJECT_NOT_SHARED')
  failed(['recall', 'example', 'token=private-value', '--track'], 'RUNTIME_ERROR')
  assert.equal(JSON.parse(run(['recall', 'example']).stdout).status, 'SAMPLE')
  assert.deepEqual(JSON.parse(run(query).stdout), { status: 'MISS', total: 0, entries: [], mode: 'lexical' })
  assert.equal(JSON.parse(run(['stats']).stdout).searches, 0)
  const miss = JSON.parse(run([...query, '--track']).stdout)
  assert.equal(miss.status, 'MISS')
  assert.equal(miss.usageStatus, 'recorded')
  assert.ok(miss.usageId)
  const day = miss.usageId.slice(0, 10)
  const report = JSON.parse(run(['stats', day]).stdout)
  assert.equal(report.day, day)
  assert.equal(report.searches, 1)
  assert.equal(report.unassessedBatches, 0)
  fs.writeFileSync(path.join(path.dirname(file), 'state', 'usage', day, miss.usageId + '.recall.json'), 'private-value')
  const broken = run(['stats', day])
  assert.equal(broken.status, 1)
  assert.deepEqual(JSON.parse(broken.stdout), { day, status: 'unavailable' })
  assert.equal(run(init, { ...initial, scope: 'other' }).status, 0)
  failed(query, 'RUNTIME_ERROR')
})

test('多环境必须明确指定，指定错误不回退，路径与配置必须一致', t => {
  const { env, file, run } = fixture(t)
  assert.equal(run(init, initial).status, 0)
  assert.equal(run(init, { ...initial, scope: 'other' }).status, 0)
  assert.match(run(['pending']).stderr, /多个环境/)
  env.AGENT_MEMORY_SCOPE = 'missing'
  assert.equal(run(['pending']).status, 1)
  env.AGENT_MEMORY_SCOPE = initial.scope
  assert.equal(run(['pending']).status, 0)
  const config = JSON.parse(fs.readFileSync(file))
  fs.writeFileSync(file, JSON.stringify({ ...config, scope: 'other' }))
  assert.match(run(['pending']).stderr, /配置与当前实例不符/)
  if (process.platform !== 'win32') {
    fs.renameSync(file, file + '.bak')
    fs.symlinkSync(file + '.bak', file)
    assert.equal(run(['pending']).status, 1)
  }
})

test('初始化拒绝跨环境、覆盖身份、未知字段、无效飞书配置和未确认的检索模式', t => {
  const { env, file, run } = fixture(t)
  env.AGENT_MEMORY_SCOPE = initial.scope
  for (const patch of [{ scope: 'other' }, { workDir: '/' }, { agentId: '321' }, { projects: [] },
    { mode: undefined }, { mode: 'hybrid' }, { extra: 'never-print-this' }, { feishu: { appSecret: 'never-print-this' } }]) {
    const result = run(init, { ...initial, ...patch })
    assert.equal(result.status, 1)
    assert.doesNotMatch(result.stderr + result.stdout, /never-print-this/)
  }
  assert.equal(fs.existsSync(file), false)
})

const configure = ['setup', '--configure']
const full = ['doctor', '--full']
const hybrid = { mode: 'hybrid', modelVersion: 'q8', modelSha256: 'a'.repeat(64) }

test('configure 仅更新模型或完整的飞书对象，原样备份、不触碰业务数据且不回显收件人', t => {
  const { file, run } = fixture(t)
  assert.equal(run(init, initial).status, 0)
  const root = path.dirname(file)
  const pending = path.join(root, 'pending', 'sample.json')
  fs.writeFileSync(pending, 'untouched')
  const old = fs.readFileSync(file)
  const feishu = { appId: 'cli_demo', appName: '助手', recipientOpenId: 'ou_person', recipientChatId: 'oc_chat',
    domain: 'example.org', reportFolderToken: 'folder', reviewBaseToken: 'base', reviewTableId: 'tblTest' }
  const first = run(configure, { feishu })
  assert.equal(first.status, 0, first.stderr)
  assert.doesNotMatch(first.stdout, /ou_person/)
  const backup = path.join(root, JSON.parse(first.stdout).backup)
  if (process.platform !== 'win32') {
    for (const target of [backup, file]) assert.equal(fs.statSync(target).mode & 0o777, 0o600)
  }
  assert.deepEqual(fs.readFileSync(backup), old)
  assert.equal(JSON.parse(run(configure, { feishu }).stdout).status, 'unchanged')
  assert.equal(run(configure, hybrid).status, 0)
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { ...JSON.parse(old), feishu, ...hybrid })
  assert.equal(run(configure, { mode: 'lexical', feishu: null }).status, 0)
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), JSON.parse(old))
  assert.equal(fs.readFileSync(pending, 'utf8'), 'untouched')
  assert.equal(fs.readdirSync(root).filter(name => name.endsWith('.bak')).length, 3)
})

test('configure 无效输入或身份、范围变更一律拒绝，不创建备份或初始化目录', t => {
  const { file, run } = fixture(t)
  assert.equal(run(configure, hybrid).status, 1)
  assert.equal(fs.existsSync(file), false)
  assert.equal(run(init, initial).status, 0)
  const old = fs.readFileSync(file)
  for (const input of [{}, [], null, { projects: ['other'] }, { agentId: '123' }, { scope: 'new' }, { workDir: '/' },
    { mode: 'hybrid' }, { modelSha256: false }, { ...hybrid, modelSha256: 'bad' }, { feishu: { appId: 'cli_demo' } }]) {
    assert.equal(run(configure, input).status, 1)
  }
  assert.deepEqual(fs.readFileSync(file), old)
  assert.ok(!fs.readdirSync(path.dirname(file)).some(name => name.endsWith('.bak')))
})

test('完整自检不创建配置、索引和运行文件；未启用功能与失败分别报告', t => {
  const { file, run } = fixture(t)
  const missing = run(full)
  assert.equal(missing.status, 1)
  assert.equal(JSON.parse(missing.stdout).config, false)
  assert.equal(JSON.parse(missing.stdout).workDirAccessible, true)
  assert.equal(fs.existsSync(file), false)
  assert.equal(run(init, initial).status, 0)
  const ctx = require('../scripts/setup.cjs').context(JSON.parse(fs.readFileSync(file)))
  const before = fs.readdirSync(ctx.root, { recursive: true })
  const good = run(full)
  const result = JSON.parse(good.stdout)
  assert.equal(good.status, 0, good.stdout)
  assert.equal(result.nodePath, process.execPath)
  assert.equal(result.agentId, '123')
  assert.equal(result.ok, true)
  assert.equal(result.fts5, true)
  assert.equal(result.localIndex, true)
  assert.equal(result.hybrid, null)
  assert.equal(result.feishu, null)
  assert.equal(result.writeTested, false)
  assert.equal(fs.existsSync(ctx.indexDir), false)
  assert.deepEqual(fs.readdirSync(ctx.root, { recursive: true }), before)
  assert.equal(run(configure, hybrid).status, 0)
  const failed = run(full)
  assert.equal(failed.status, 1)
  assert.deepEqual(JSON.parse(failed.stdout).hybrid, { dependencies: false, vector: null, weights: false, metadata: false, inference: null })
  assert.equal(fs.existsSync(ctx.runtimeDir), false)
  fs.writeFileSync(path.join(ctx.root, 'CURRENT'), 'invalid')
  assert.equal(JSON.parse(run(full).stdout).snapshot, false)
  assert.equal(run(['doctor', '--install-online']).status, 1)
})

test('通用 Agent 适配：零环境变量默认使用 cwd + default，支持 Claude Code / Codex 及显式覆盖', t => {
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-universal-')))
  const customDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-custom-')))
  t.after(() => {
    fs.rmSync(workDir, { recursive: true, force: true })
    fs.rmSync(customDir, { recursive: true, force: true })
  })
  const entry = path.resolve(__dirname, '../scripts/memory.cjs')
  function runWith(args, { env = {}, cwd = workDir, input } = {}) {
    return spawnSync(process.execPath, [entry, ...args], {
      env, cwd, input: input === undefined ? undefined : JSON.stringify(input), encoding: 'utf8', timeout: 10000,
    })
  }
  // 1. 零环境变量开箱即用：默认 agentId='default'，workDir=cwd
  assert.equal(runWith(init, { input: initial }).status, 0)
  const defaultFile = path.join(workDir, '.agent-memory', initial.scope, 'default', 'config.json')
  assert.deepEqual(JSON.parse(fs.readFileSync(defaultFile, 'utf8')), { ...initial, agentId: 'default', workDir })
  assert.equal(JSON.parse(runWith(full).stdout).ok, true)

  // 2. Claude Code（CLAUDE_PROJECT_DIR + AGENT_MEMORY_AGENT_ID=claude-code）
  const claudeEnv = { AGENT_MEMORY_AGENT_ID: 'claude-code', CLAUDE_PROJECT_DIR: customDir }
  assert.equal(runWith(init, { env: claudeEnv, input: initial }).status, 0)
  assert.equal(JSON.parse(runWith(full, { env: claudeEnv }).stdout).agentId, 'claude-code')

  // 3. Codex（CODEX_WORK_DIR + AGENT_MEMORY_AGENT_ID=codex）
  const codexEnv = { AGENT_MEMORY_AGENT_ID: 'codex', CODEX_WORK_DIR: customDir }
  assert.equal(runWith(init, { env: codexEnv, input: initial }).status, 0)
  assert.equal(JSON.parse(runWith(full, { env: codexEnv }).stdout).agentId, 'codex')

  // 4. AGENT_MEMORY_WORK_DIR 优先级高于 CLAUDE_PROJECT_DIR / CODEX_WORK_DIR
  const overrideEnv = { AGENT_MEMORY_AGENT_ID: 'claude-code', AGENT_MEMORY_WORK_DIR: workDir, CLAUDE_PROJECT_DIR: customDir }
  assert.equal(runWith(['pending'], { env: overrideEnv }).status, 1) // workDir 下尚未为 claude-code 初始化

  // 5. 显式传入非法 AGENT_MEMORY_AGENT_ID 必须拒绝，不静默回退到 default
  for (const badId of ['', '../evil', 'bad/id', 'has space']) {
    assert.equal(runWith(['pending'], { env: { AGENT_MEMORY_AGENT_ID: badId } }).status, 1)
  }
})
