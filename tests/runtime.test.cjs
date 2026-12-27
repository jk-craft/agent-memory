'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const childProcess = require('node:child_process')
const { context, setup } = require('../scripts/setup.cjs')
const { digest } = require('../scripts/storage.cjs')

function fixture(t) {
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-runtime-')))
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }))
  const config = { workDir, agentId: '123', scope: 'test', projects: ['demo'], mode: 'hybrid',
    modelVersion: 'q8', modelSha256: digest('weights') }
  return { ctx: context(config), config }
}

// 模拟 npm 的安装产物；没有网络请求、模型下载或真实包安装。
function packages(dir) {
  for (const [name, version] of Object.entries(require('../scripts/hybrid/manifest.json').dependencies)) {
    const root = path.join(dir, 'node_modules', name)
    fs.mkdirSync(root, { recursive: true })
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name, version }))
  }
}

test('联网安装仅限显式授权，离线失败不回退，不完整产物不发布，不覆盖现有版本', t => {
  const { ctx } = fixture(t)
  const calls = []
  t.mock.method(childProcess, 'execFileSync', (node, args, options) => {
    calls.push({ node, args, options })
    if (args.includes('--offline')) throw new Error('cache miss')
    if (calls.length === 3) packages(options.cwd)
  })
  assert.throws(() => setup(ctx, '--install'))
  assert.throws(() => setup({ ...ctx, mode: 'lexical' }, '--install-online'))
  assert.equal(setup(ctx).installed, false)
  assert.equal(calls.length, 0)
  assert.throws(() => setup(ctx, '--install-offline'), /cache miss/)
  assert.equal(calls.length, 1)
  assert.throws(() => setup(ctx, '--install-online'))
  assert.deepEqual(fs.readdirSync(path.join(ctx.root, 'runtime')), ['models'])
  assert.equal(setup(ctx, '--install-online').status, 'installed')
  assert.throws(() => setup(ctx, '--install-online'))
  assert.equal(calls.length, 3)
  for (const [i, { node, args, options }] of calls.entries()) {
    assert.equal(node, process.execPath)
    assert.ok(args[0] === path.join(path.dirname(node), 'npm') || args[0].endsWith('npm-cli.js'))
    assert.equal(args[1], 'ci')
    assert.equal(args.includes('--offline'), i === 0)
    assert.ok(args.includes('--ignore-scripts'))
    assert.ok(args.includes('--registry=https://registry.npmjs.org/'))
    if (process.platform === 'win32') {
      assert.deepEqual(Object.keys(options.env).sort(), ['APPDATA', 'HOME', 'LOCALAPPDATA', 'ONNXRUNTIME_NODE_INSTALL', 'PATH', 'SystemRoot', 'USERPROFILE'])
    } else {
      assert.deepEqual(Object.keys(options.env).sort(), ['HOME', 'ONNXRUNTIME_NODE_INSTALL', 'PATH'])
    }
  }
})

test('完整自检独立验证扩展、锁文件、模型摘要和实际推理维度，不写索引', t => {
  const { ctx, config } = fixture(t)
  t.mock.method(childProcess, 'execFileSync', (node, args, { cwd }) => packages(cwd))
  setup(ctx, '--install-offline')
  fs.writeFileSync(path.join(ctx.root, 'config.json'), JSON.stringify(config), { mode: 0o600 })
  const vector = path.join(ctx.runtimeDir, 'node_modules/sqlite-vec/index.js')
  const model = path.join(ctx.runtimeDir, 'node_modules/@huggingface/transformers/index.js')
  fs.writeFileSync(vector, "exports.load = db => db.function('vec_distance_cosine', (a, b) => 0)")
  fs.writeFileSync(model,
    'exports.env = {}; exports.pipeline = async () => Object.assign(async () => ({data: Array(512).fill(1)}), {dispose() {}})')
  for (const name of ['config.json', 'tokenizer.json', 'tokenizer_config.json']) fs.writeFileSync(path.join(ctx.modelDir, name), '{}')
  fs.mkdirSync(path.join(ctx.modelDir, 'onnx'))
  const weights = path.join(ctx.modelDir, 'onnx/model_quantized.onnx')
  fs.writeFileSync(weights, 'weights')
  function inspect() {
    const run = childProcess.spawnSync(process.execPath, [path.resolve(__dirname, '../scripts/memory.cjs'), 'doctor', '--full'], {
      env: { CLAUDE_WORK_DIR: config.workDir, AGENT_CONFIG_ID: config.agentId }, encoding: 'utf8', timeout: 10000,
    })
    return JSON.parse(run.stdout)
  }
  assert.deepEqual(inspect().hybrid, { dependencies: true, vector: true, weights: true, metadata: true, inference: true })
  assert.equal(fs.existsSync(ctx.indexDir), false)
  fs.writeFileSync(model, fs.readFileSync(model, 'utf8').replace('512', '128'))
  assert.equal(inspect().hybrid.inference, false)
  fs.writeFileSync(weights, 'wrong')
  assert.deepEqual(inspect().hybrid, { dependencies: true, vector: true, weights: false, metadata: true, inference: null })
  fs.writeFileSync(path.join(ctx.runtimeDir, 'package-lock.json'), '{}')
  assert.equal(inspect().hybrid.dependencies, false)
})
