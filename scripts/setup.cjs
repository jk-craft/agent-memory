'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const childProcess = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { DAY_MS, NAME, SHA, Invalid, check, clock, digest, folder, read, save } = require('./storage.cjs')
const { isFsRoot, withWriteLockSync } = require('./fs-safe.cjs')

const { validateFeishu } = require('./notify.cjs')
const { validateConnectors } = require('../plugins/index.cjs')
const { DEFAULT_MODEL, getModelPreset, vectorBytesFor } = require('./models.cjs')
const CONFIG_FIELDS = ['agentId', 'workDir', 'scope', 'projects', 'mode', 'modelName', 'modelVersion', 'modelSha256', 'feishu', 'connectors']
const MAX_CONFIG = 16 * 1024
const CONFIG_MODE = 0o600
const INSTALL_TIMEOUT = 180000
const PACKAGE = path.resolve(__dirname, '..')
const HYBRID_MANIFEST = path.join(PACKAGE, 'scripts', 'hybrid', 'manifest.json')
const HYBRID_LOCK = path.join(PACKAGE, 'scripts', 'hybrid', 'lock.json')
const LOCK = read(HYBRID_LOCK)
const RUNTIME = `node-${process.platform}-${process.arch}-${digest(LOCK).slice(0, 12)}`

function resolveAgentId() {
  for (const key of ['AGENT_MEMORY_AGENT_ID', 'AGENT_CONFIG_ID', 'agent_config_id']) {
    if (process.env[key] !== undefined) return process.env[key]
  }
  return 'default'
}
function resolveWorkDir() {
  for (const key of ['AGENT_MEMORY_WORK_DIR', 'CLAUDE_PROJECT_DIR', 'CLAUDE_WORK_DIR', 'CODEX_WORK_DIR']) {
    if (process.env[key] !== undefined) return process.env[key]
  }
  try { return fs.realpathSync(process.cwd()) }
  catch { return process.cwd() }
}
function instance() {
  const agentId = resolveAgentId()
  check(typeof agentId === 'string' && NAME.test(agentId), 'Agent 身份无效，请检查 AGENT_MEMORY_AGENT_ID')
  const workDir = resolveWorkDir()
  check(path.isAbsolute(workDir) && !isFsRoot(workDir) && fs.realpathSync(workDir) === workDir, '工作根无效')
  return { agentId, workDir }
}
function validateConfig(config) {
  check(Object.keys(config).every(key => CONFIG_FIELDS.includes(key)), '存在不支持的配置字段')
  const scope = process.env.AGENT_MEMORY_SCOPE
  check(!scope || config.scope === scope, '环境与配置不符')
  if (config.mode === 'lexical') {
    const empty = value => value === undefined || value === ''
    check(empty(config.modelName) && empty(config.modelVersion) && empty(config.modelSha256), '全文检索无需模型配置')
  }
  if (config.mode === 'hybrid') {
    check(typeof config.modelVersion === 'string' && typeof config.modelSha256 === 'string', '模型配置无效')
    if (config.modelName !== undefined && config.modelName !== '') {
      check(typeof config.modelName === 'string' && Boolean(getModelPreset(config.modelName)), '不支持的模型预设')
    }
  }
  if (config.feishu !== null && config.feishu !== undefined) validateFeishu(config.feishu)
  if (config.connectors !== null && config.connectors !== undefined) validateConnectors(config.connectors)
}
// 未注入环境时只允许唯一匹配，不猜测默认环境或在指定环境失败时回退。
function configuration() {
  return loadConfig().config
}
class NotInitialized extends Invalid {
  constructor() { super('当前实例未找到配置，请由负责人核对环境与初始化状态') }
}
function loadConfig() {
  const { agentId, workDir } = instance()
  const base = path.join(workDir, '.agent-memory')
  const baseStat = fs.lstatSync(base, { throwIfNoEntry: false })
  if (!baseStat) throw new NotInitialized()
  check(baseStat.isDirectory(), '记忆目录无效')
  let scope = process.env.AGENT_MEMORY_SCOPE
  if (!scope) {
    const matches = fs.readdirSync(base, { withFileTypes: true }).filter(entry => {
      if (!entry.isDirectory() || !NAME.test(entry.name)) return false
      return fs.lstatSync(path.join(base, entry.name, agentId), { throwIfNoEntry: false })
    })
    if (!matches.length) throw new NotInitialized()
    check(matches.length === 1, '多个环境，请明确 AGENT_MEMORY_SCOPE')
    scope = matches[0].name
  }
  check(NAME.test(scope), '环境无效')
  const file = path.join(base, scope, agentId, 'config.json')
  if (!fs.lstatSync(file, { throwIfNoEntry: false })) throw new NotInitialized()
  check(fs.realpathSync(file) === file, '配置路径异常')
  const original = read(file, MAX_CONFIG)
  const config = JSON.parse(original)
  check(config.agentId === agentId && config.workDir === workDir && config.scope === scope, '配置与当前实例不符')
  validateConfig(config)
  return { file, original, config }
}
function serialize(config) {
  const body = JSON.stringify(config, null, 2) + '\n'
  check(Buffer.byteLength(body) <= MAX_CONFIG, '配置过长')
  return body
}
/** 仅允许单写者调整检索和飞书；用原始字节备份，不改实例、项目、快照或索引。 */
function configure(patch) {
  check(patch && typeof patch === 'object' && !Array.isArray(patch), '请输入配置对象')
  const fields = Object.keys(patch)
  const editable = ['mode', 'modelName', 'modelVersion', 'modelSha256', 'feishu', 'connectors']
  check(fields.length && fields.every(key => editable.includes(key)), '仅可调整检索模式、模型、飞书或可选插件配置')
  const { file } = loadConfig()
  return withWriteLockSync(path.join(path.dirname(file), 'state'), () => {
    const { original, config } = loadConfig()
    const next = { ...config, ...patch }
    if (patch.mode === 'lexical') {
      check(!Object.hasOwn(patch, 'modelName') && !Object.hasOwn(patch, 'modelVersion') && !Object.hasOwn(patch, 'modelSha256'), '切回全文时请省略模型字段')
      delete next.modelName
      delete next.modelVersion
      delete next.modelSha256
    }
    validateConfig(next)
    context(next)
    const body = serialize(next)
    if (require('node:util').isDeepStrictEqual(config, next)) return { status: 'unchanged' }
    const backup = 'config.' + randomUUID() + '.bak'
    fs.writeFileSync(path.join(path.dirname(file), backup), original, { flag: 'wx', mode: CONFIG_MODE, flush: true })
    check(read(file, MAX_CONFIG).equals(original), '配置已变化，停止更新')
    save(file, body, CONFIG_MODE)
    return { status: 'configured', backup }
  })
}
/** 供本地人工控制台显式管理共享项目白名单（与 CLI configure 隔离，保留原样备份与写锁）。 */
function updateProjects(projects) {
  check(Array.isArray(projects) && projects.length > 0, '共享项目清单至少保留一个项目')
  const cleaned = [...new Set(projects.map(p => {
    check(typeof p === 'string' && NAME.test(p.trim()), '项目名须为合法英文标识（最多 64 位）')
    return p.trim()
  }))]
  const { file } = loadConfig()
  return withWriteLockSync(path.join(path.dirname(file), 'state'), () => {
    const { original, config } = loadConfig()
    const next = { ...config, projects: cleaned }
    validateConfig(next)
    context(next)
    const body = serialize(next)
    if (require('node:util').isDeepStrictEqual(config, next)) return { status: 'unchanged', projects: cleaned }
    const backup = 'config.' + randomUUID() + '.bak'
    fs.writeFileSync(path.join(path.dirname(file), backup), original, { flag: 'wx', mode: CONFIG_MODE, flush: true })
    check(read(file, MAX_CONFIG).equals(original), '配置已变化，停止更新')
    save(file, body, CONFIG_MODE)
    return { status: 'updated', projects: cleaned, backup }
  })
}
/** 仅在负责人确认后初始化。工作根与 Agent 身份不接受输入覆盖。 */
function initialize(input) {
  const { agentId, workDir } = instance()
  check(!Object.hasOwn(input, 'agentId') && !Object.hasOwn(input, 'workDir'), 'Agent 身份与工作根由运行环境提供')
  const config = { ...input, agentId, workDir }
  validateConfig(config)
  const ctx = context(config)
  const body = serialize(config)
  const file = path.join(ctx.root, 'config.json')
  check(!fs.lstatSync(file, { throwIfNoEntry: false }), '配置已存在，不会覆盖')
  const result = setup(ctx)
  fs.writeFileSync(file, body, { flag: 'wx', mode: CONFIG_MODE, flush: true })
  return result
}
function context(config, now = Date.now()) {
  const { scope, agentId, projects, workDir, mode } = config
  check(typeof scope === 'string' && NAME.test(scope) && typeof agentId === 'string' && NAME.test(agentId), '环境或 Agent 无效')
  check(Array.isArray(projects) && projects.length && projects.every(p => typeof p === 'string' && NAME.test(p)), '未配置共享项目')
  check(['lexical', 'hybrid'].includes(mode), '须明确选择检索模式')
  check(path.isAbsolute(workDir) && !isFsRoot(workDir) && fs.realpathSync(workDir) === workDir, '工作根无效')
  const preset = getModelPreset(config.modelName || DEFAULT_MODEL)
  check(Boolean(preset), '不支持的模型预设')
  const root = path.join(workDir, '.agent-memory', scope, agentId)
  const runtimeDir = path.join(root, 'runtime', RUNTIME)
  const modelDir = path.join(root, 'runtime', 'models', preset.name)
  const isWin = process.platform === 'win32'
  const tmpRoot = isWin ? fs.realpathSync(os.tmpdir()) : '/tmp'
  const userTag = isWin
    ? (process.env.USERNAME || os.userInfo().username || 'user').replace(/[^a-zA-Z0-9._-]/g, '_')
    : String(process.getuid())
  const indexDir = path.join(tmpRoot, `agent-memory-${userTag}`, scope, agentId, digest(root).slice(0, 16))
  if (mode === 'hybrid') check(NAME.test(config.modelVersion || '') && SHA.test(config.modelSha256 || ''), '模型版本或摘要未固定')
  const versionKey = preset.name === DEFAULT_MODEL
    ? `${config.modelVersion}:${config.modelSha256}:${RUNTIME}`
    : `${preset.name}:${config.modelVersion}:${config.modelSha256}:${RUNTIME}`
  return { ...config, root, runtimeDir, modelDir, modelPreset: preset, vectorBytes: vectorBytesFor(preset.name),
    indexDir, modelVersion: versionKey,
    now, today: clock.format(now), yesterday: clock.format(now - DAY_MS), stateDir: path.join(root, 'state', 'notify') }
}
// 工作根允许写入；路径检查只用于隔离数据，不表示当前会话有审核权限。
function checkWorkspace(ctx) {
  for (const dir of [ctx.root, 'candidates', 'pending', 'snapshots', 'reports', 'state', 'runtime']) {
    const target = path.resolve(ctx.root, dir)
    check(fs.realpathSync(target) === target && fs.lstatSync(target).isDirectory(), '尚未初始化或记忆目录异常')
  }
}
function verifyWeights(ctx) {
  const model = path.join(ctx.modelDir, 'onnx', 'model_quantized.onnx')
  check(fs.realpathSync(model) === model && digest(read(model)) === ctx.modelSha256, '量化模型校验失败')
}
function verifyLock(runtimeDir) {
  check(fs.realpathSync(runtimeDir) === runtimeDir, '运行目录不可信')
  check(read(path.join(runtimeDir, 'package-lock.json')).equals(LOCK), '运行依赖版本不匹配')
}
function verifyModel(ctx) {
  verifyLock(ctx.runtimeDir)
  verifyWeights(ctx)
}
function verifyDependencies(runtimeDir) {
  verifyLock(runtimeDir)
  for (const [name, version] of Object.entries(JSON.parse(LOCK).packages[''].dependencies)) {
    const file = path.join(runtimeDir, 'node_modules', name, 'package.json')
    check(fs.realpathSync(file) === file, '依赖路径异常')
    const pkg = JSON.parse(read(file))
    check(pkg.name === name && pkg.version === version, '依赖版本不匹配')
  }
}
// 仅允许已审核的 npm 官方包，不继承用户 registry、代理或飞书凭据。
function installDependencies(staging, online) {
  const { packages } = JSON.parse(LOCK)
  for (const [name, pkg] of Object.entries(packages)) {
    if (!name) continue
    check(pkg.resolved?.startsWith('https://registry.npmjs.org/') && pkg.integrity?.startsWith('sha512-'), '依赖来源或完整性信息无效')
  }
  const bin = path.dirname(process.execPath)
  const isWin = process.platform === 'win32'
  const npmCli = isWin && fs.existsSync(path.join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js'))
    ? path.join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js')
    : path.join(bin, 'npm')
  const emptyRc = path.join(staging, 'empty.npmrc')
  const args = [npmCli, 'ci', '--ignore-scripts', '--no-audit', '--no-fund', '--include=optional',
    '--registry=https://registry.npmjs.org/',
    `--userconfig=${isWin ? emptyRc : '/dev/null'}`,
    '--globalconfig=' + emptyRc]
  if (!online) args.push('--offline')
  const env = isWin
    ? {
        PATH: `${bin};${process.env.SystemRoot || 'C:\\Windows'}\\System32`,
        HOME: process.env.USERPROFILE || os.homedir(),
        USERPROFILE: process.env.USERPROFILE || os.homedir(),
        SystemRoot: process.env.SystemRoot || 'C:\\Windows',
        APPDATA: process.env.APPDATA || '',
        LOCALAPPDATA: process.env.LOCALAPPDATA || '',
        ONNXRUNTIME_NODE_INSTALL: 'skip',
      }
    : { PATH: bin + ':/usr/bin:/bin', HOME: process.env.HOME, ONNXRUNTIME_NODE_INSTALL: 'skip' }
  childProcess.execFileSync(process.execPath, args, {
    cwd: staging, timeout: INSTALL_TIMEOUT, stdio: 'ignore', env,
  })
  verifyDependencies(staging)
}
/** 安装需要独立授权，离线缺包不重试联网。 */
function setup(ctx, install) {
  check([undefined, '--install-offline', '--install-online'].includes(install), '不支持的 setup 参数')
  if (install) check(ctx.mode === 'hybrid' && !fs.existsSync(ctx.runtimeDir), '仅允许初始化新的混合检索依赖版本')
  const base = path.join(ctx.workDir, '.agent-memory')
  fs.mkdirSync(base, { recursive: true, mode: 0o750 })
  check(fs.lstatSync(base).isDirectory(), '工作目录异常')
  const root = folder(base, ctx.scope, ctx.agentId)
  for (const dir of ['candidates', 'pending', 'snapshots', 'reports', 'state', 'runtime']) folder(root, dir)
  fs.chmodSync(root, 0o700)
  for (const dir of ['candidates', 'pending', 'reports', 'state']) fs.chmodSync(path.join(root, dir), 0o700)
  folder(root, 'state', 'notify')
  folder(root, 'runtime', 'models', (ctx.modelPreset?.name) || DEFAULT_MODEL)
  if (!install) return { status: 'initialized', runtime: RUNTIME, installed: false }
  const staging = fs.mkdtempSync(path.join(root, 'runtime', 'install-'))
  try {
    save(path.join(staging, 'package.json'), read(HYBRID_MANIFEST))
    save(path.join(staging, 'package-lock.json'), read(HYBRID_LOCK))
    installDependencies(staging, install === '--install-online')
    fs.chmodSync(staging, 0o750)
    fs.renameSync(staging, ctx.runtimeDir)
    return { status: 'installed', runtime: RUNTIME, modelInstalled: false }
  } finally { fs.rmSync(staging, { recursive: true, force: true }) }
}
module.exports = { NotInitialized, initialize, configure, updateProjects, configuration, context, checkWorkspace, verifyModel, setup,
  instance, resolveAgentId, resolveWorkDir, verifyWeights, verifyDependencies, RUNTIME }
