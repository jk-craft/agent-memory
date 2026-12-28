#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
// 非登录任务可能默认使用旧版 Node。加载 SQLite 和新版正则之前切换，原样传递 stdin 和退出码。
if (require.main === module && !require('./node24.cjs').isSupportedNode()) {
  require('./node24.cjs').restart()
}
const { MAX_INPUT, Invalid, check, queryText, capture, snapshot } = require('./storage.cjs')
const { NotInitialized, initialize, configure, configuration, context, checkWorkspace, verifyModel, setup } = require('./setup.cjs')
const { dream, review, list } = require('./review.cjs')
const { recall, reindex } = require('./retrieval.cjs')
const { assess, batchId } = require('./adoption.cjs')
const { sync, send } = require('./delivery.cjs')
const { listPlugins } = require('../plugins/index.cjs')
const { MAX_ITEMS: LIMIT, track, recordAssessment, feedback, stats } = require('./usage.cjs')
const MAX_DECISION = MAX_INPUT * 2
const ACTIONS = { setup: 1, capture: 1, 'sync-review': 1, recall: 3, stats: 1, assess: 2, feedback: 1, daily: 1, dream: 1, pending: 0, review: 0, reindex: 0, notify: 2, plugins: 0 }

class ProjectNotShared extends Invalid {}

function stdin() {
  const data = Buffer.alloc(MAX_DECISION + 1)
  let offset = 0
  while (offset < data.length) {
    const size = fs.readSync(0, data, offset, data.length - offset)
    if (!size) break
    offset += size
  }
  check(offset <= MAX_DECISION, '输入过长')
  try { return JSON.parse(data.toString('utf8', 0, offset)) }
  catch { throw new Invalid('输入须为合法 JSON') }
}
/** 命令由已授权流程调用。实例配置限定数据范围，CLI 不鉴别会话来源。 */
async function execute(ctx, [action, ...args], input = stdin) {
  check(Object.hasOwn(ACTIONS, action) && args.length <= ACTIONS[action], '未知命令或参数过多')
  if (action === 'setup') {
    return setup(ctx, args[0])
  }
  checkWorkspace(ctx)
  if (action === 'stats') return stats(ctx, args[0])
  if (action === 'capture') return capture(ctx, input(), args[0])
  if (action === 'sync-review') return sync(ctx, args[0])
  if (['daily', 'dream'].includes(action)) return dream(ctx, ...args)
  if (action === 'pending') return list(ctx, snapshot(ctx))
  if (action === 'plugins') return { plugins: listPlugins(ctx) }
  if (action === 'notify') return send(ctx, input(), args)
  if (action === 'review') {
    const decision = input()
    if (ctx.mode === 'hybrid' && decision.decision === 'accept') verifyModel(ctx)
    return review(ctx, decision)
  }
  const [project, query, flag] = args
  // 共享清单只限定实例范围。拒绝越界请求时不加载正式快照、模型或索引。
  if (action !== 'reindex') {
    check(project, '请指定允许共享的项目')
    if (!ctx.projects.includes(project)) throw new ProjectNotShared('项目不在共享清单，未检索记忆')
  }
  const { records, vectors, version } = snapshot(ctx)
  const entries = records.filter(r => !r.withdrawn && r.expiresOn > ctx.today && ctx.projects.includes(r.project))
  const options = { ...ctx, vectors, limit: LIMIT }
  if (action === 'reindex') {
    if (ctx.mode === 'hybrid') verifyModel(ctx)
    return reindex(entries, options)
  }
  if (action === 'feedback') return feedback(ctx, { project, input: input(), active: entries })
  check(query !== '--track' && (flag === undefined || flag === '--track'), '仅带检索词的 recall 支持末尾 --track')
  const keyword = query === undefined ? '' : queryText(query)
  if (action === 'assess') {
    const data = input()
    const result = assess({ entries, version, project, query: keyword, limit: LIMIT }, data)
    if (data.usageId !== undefined) {
      result.usageStatus = recordAssessment(ctx, { project, usageId: data.usageId, results: result.results })
    }
    return result
  }
  // 空检索计入使用统计，但没有可排序对象时仍不加载模型、不建索引。
  let result = { total: 0, entries: [], mode: ctx.mode }
  if (entries.some(r => r.project === project)) {
    if (ctx.mode === 'hybrid') verifyModel(ctx)
    result = await recall(entries, project, keyword, options)
  }
  if (flag === '--track') {
    try { result.usageId = track(ctx, project, result.entries) }
    catch { result.usageStatus = 'unavailable' }
  }
  if (keyword && result.entries.length) result.batch = batchId(version, project, keyword, result.entries, result.usageId)
  return result
}
async function main(args) {
  if (args[0] === 'doctor') {
    check(args.length === 1 || (args.length === 2 && args[1] === '--full'), 'doctor 仅支持 --full')
    const result = await require('./doctor.cjs').doctor(args[1] === '--full')
    if (result.ok === false) process.exitCode = 1
    return result
  }
  if (args[0] === 'plugins') {
    check(args.length === 1, 'plugins 不接受额外参数')
    let cfg = null
    try { cfg = configuration() } catch {}
    return { plugins: listPlugins(cfg) }
  }
  if (args.length === 2 && args[0] === 'setup') {
    if (args[1] === '--init') return initialize(stdin())
    if (args[1] === '--configure') return configure(stdin())
  }
  const result = await execute(context(configuration()), args)
  if (args[0] === 'recall') {
    // 只扩展 CLI 回执，保留内部检索结果、批次摘要和旧调用方式。
    result.status = args.length === 2 ? 'SAMPLE' : result.entries.length ? 'HIT' : 'MISS'
    if (result.usageId) result.usageStatus = 'recorded'
  }
  if (args[0] === 'stats' && result.status !== 'ok') process.exitCode = 1
  if (args[0] === 'notify' && result.status === 'unknown') process.exitCode = 1
  return result
}
if (require.main === module) {
  main(process.argv.slice(2)).then(result => console.log(JSON.stringify(result))).catch(error => {
    // 解析、系统调用与第三方异常可能夹带原始输入、凭据或本机路径。
    const message = error instanceof Invalid ? error.message : '记忆操作失败：请检查输入、目录权限、完整性与运行依赖'
    if (process.argv[2] === 'recall') {
      let status = 'RUNTIME_ERROR'
      if (error instanceof NotInitialized) status = 'NOT_INITIALIZED'
      if (error instanceof ProjectNotShared) status = 'PROJECT_NOT_SHARED'
      console.error(JSON.stringify({ status, message }))
    } else console.error(message)
    process.exitCode = 1
  })
}
module.exports = { execute, main, ProjectNotShared }
