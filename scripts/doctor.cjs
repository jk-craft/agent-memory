'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { RUNTIME, instance, resolveAgentId, resolveWorkDir, configuration, context, checkWorkspace, verifyWeights, verifyDependencies } = require('./setup.cjs')
const { Invalid, snapshot, read, check, VECTOR_BYTES } = require('./storage.cjs')
const { checkExtension, indexDirectory } = require('./retrieval.cjs')
const { openVector, openEmbedding } = require('./embedding.cjs')
const { inspectFeishu } = require('./notify.cjs')
const { inspectConnectors } = require('../plugins/index.cjs')
const { checkDrift } = require('./drift.cjs')

function basic() {
  const db = new DatabaseSync(':memory:')
  try {
    const sqlite = db.prepare('SELECT sqlite_version() AS version').get().version
    let fts5 = true
    try {
      db.exec('CREATE VIRTUAL TABLE probe USING fts5(body)')
    } catch {
      fts5 = false
    }
    const workDir = resolveWorkDir()
    return { node: process.versions.node, nodePath: process.execPath, sqlite, fts5,
      agentPresent: Boolean(process.env.AGENT_MEMORY_AGENT_ID || process.env.AGENT_CONFIG_ID || process.env.agent_config_id),
      agentId: resolveAgentId(),
      scopePresent: Boolean(process.env.AGENT_MEMORY_SCOPE),
      configDirectory: fs.existsSync(path.join(workDir, '.agent-memory')),
      runtime: RUNTIME, hybridTested: false, persistenceTested: false }
  } finally { db.close() }
}

function probe(issues, message, action) {
  try {
    action()
    return true
  } catch {
    issues.push(message)
    return false
  }
}

async function hybrid(ctx, issues) {
  const dependencies = probe(issues, '核对依赖锁和直接依赖版本，缺失时另行授权安装', () => verifyDependencies(ctx.runtimeDir))
  const vector = dependencies ? probe(issues, 'sqlite-vec 加载或距离运算失败', () => {
    checkExtension(openVector(ctx.runtimeDir))
  }) : null
  const weights = probe(issues, '量化模型缺失或摘要不匹配', () => verifyWeights(ctx))
  const metadata = probe(issues, '模型配置或分词器文件缺失、路径异常或格式错误', () => {
    for (const name of ['config.json', 'tokenizer.json', 'tokenizer_config.json']) {
      const file = path.join(ctx.modelDir, name)
      check(fs.realpathSync(file) === file, '模型文件路径异常')
      const data = JSON.parse(read(file))
      check(data && typeof data === 'object' && !Array.isArray(data), '无效的模型文件')
    }
  })
  let inference = null
  if (dependencies && weights && metadata) {
    try {
      const engine = await openEmbedding(ctx)
      try {
        const result = await engine.embed('维度检查')
        check(result.length === (ctx.vectorBytes || VECTOR_BYTES), '向量维度异常')
      } finally { await engine.dispose() }
      inference = true
    } catch {
      inference = false
      issues.push('本地离线推理、向量维度或模型释放检查失败')
    }
  }
  return { dependencies, vector, weights, metadata, inference }
}

/** 只在内存中探测 SQLite 和离线推理，不创建目录、构建索引或通过写入验证权限。 */
async function doctor(full) {
  const result = basic()
  if (!full) {
    check(result.fts5, 'SQLite 缺少 FTS5')
    return result
  }
  const issues = []
  Object.assign(result, { ok: false, issues, config: false, workspace: null, snapshot: null, localIndex: null,
    hybrid: null, feishu: null, connectors: null, writeTested: false, deliveryTested: false })
  if (!result.fts5) issues.push('SQLite 缺少 FTS5')
  let ctx
  try {
    Object.assign(result, instance())
    result.workDirAccessible = probe(issues, '工作根无法访问，请核对挂载及权限', () => {
      check(fs.statSync(result.workDir).isDirectory(), '工作根不是目录')
      fs.accessSync(result.workDir, fs.constants.R_OK | fs.constants.X_OK)
    })
    ctx = context(configuration())
    Object.assign(result, { config: true, scope: ctx.scope, mode: ctx.mode })
  } catch (error) {
    issues.push(error instanceof Invalid ? error.message : '检查工作根、配置文件和飞书字段格式')
    return result
  }
  result.workspace = probe(issues, '记忆目录缺失或权限异常，请核对 setup', () => {
    checkWorkspace(ctx)
    for (const dir of [ctx.root, ctx.stateDir, 'candidates', 'pending', 'snapshots', 'reports', 'runtime']) {
      const target = path.resolve(ctx.root, dir)
      check(fs.realpathSync(target) === target && fs.statSync(target).isDirectory(), '目录异常')
      fs.accessSync(target, fs.constants.R_OK | fs.constants.X_OK)
    }
  })
  if (result.workspace) {
    result.snapshot = probe(issues, '请核查 CURRENT 和快照完整性', () => snapshot(ctx))
    if (result.snapshot) {
      try {
        const d = checkDrift(ctx)
        result.drift = { total: d.total, ...d.summary }
      } catch {
        result.drift = null
      }
    }
  }
  result.localIndex = probe(issues, '本地索引目录异常或位于 NFS', () => {
    const parent = indexDirectory(ctx.indexDir, true)
    fs.accessSync(parent, fs.constants.W_OK | fs.constants.X_OK)
  })
  if (ctx.mode === 'hybrid' && result.workspace) {
    result.hybrid = await hybrid(ctx, issues)
    result.hybridTested = result.hybrid.vector !== null && result.hybrid.inference !== null
  }
  if (ctx.feishu) {
    result.feishu = await inspectFeishu(ctx.feishu)
    if (!result.feishu.ok) {
      const step = ['config', 'bot', 'folder', 'table', 'fields', 'records'].find(key => !result.feishu[key])
      issues.push('飞书只读检查未通过：' + step + '，后续飞书步骤未执行')
    }
  }
  if (Array.isArray(ctx.connectors) && ctx.connectors.length) {
    result.connectors = inspectConnectors(ctx.connectors)
    if (!result.connectors.ok) {
      const bad = result.connectors.items.filter(item => !item.ok).map(item => `${item.name}(${item.type})`).join(', ')
      issues.push('可选通知插件检查未通过：' + bad)
    }
  }
  result.ok = issues.length === 0
  return result
}

module.exports = { doctor }
