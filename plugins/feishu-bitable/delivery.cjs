'use strict'

const path = require('node:path')
const { check, read, save, digest, snapshot } = require('../../scripts/storage.cjs')
const { ended, list } = require('../../scripts/review.cjs')
const im = require('../../scripts/notify.cjs')
const { notifyConnectors } = require('../index.cjs')

// 回读只证明本轮同步，不代替负责人审批。提案、状态、配置变化后旧回执失效。
function reportContext(ctx, day) {
  ended(ctx, day)
  const file = path.join(ctx.root, 'reports', day + '.json')
  const report = JSON.parse(read(file))
  const active = snapshot(ctx)
  const proposals = list(ctx, active)
  check(report.day === day && report.version === active.version, '日报不存在或已过时')
  check(report.reviewDigest === digest(JSON.stringify(proposals)), '提案或状态已变化，请重新整理')
  return { report, file, proposals, target: digest(JSON.stringify(ctx.feishu)) }
}

function summary(report, result) {
  const { count, invalid, proposals, todayBatch, unresolved, activeCount } = report
  const parts = [`报告日候选 ${count} 条，提案 ${proposals.length} 项。`]
  if (invalid) parts.push(`报告日异常 ${invalid} 条。`)
  if (report.isolated) parts.push(`历史提案内容安全隔离 ${report.isolated} 项，请单独核查。`)
  if (todayBatch) {
    parts.push(`今日截至整理时另有候选 ${todayBatch.count} 条，提案 ${todayBatch.proposals.length} 项，异常 ${todayBatch.invalid} 条。`)
  }
  parts.push(`审核表新增 ${result.created} 条，更新 ${result.updated} 条。未结 ${unresolved.length} 项，有效记忆 ${activeCount} 条。`)
  const usage = report.usage
  if (usage?.status === 'ok') {
    parts.push(`报告日记录检索 ${usage.searches} 次，命中 ${usage.hits} 次；登记采用 ${usage.adopted} 条，纠偏 ${usage.corrections} 条。`)
  } else {
    parts.push('报告日使用统计不可用。')
  }
  return parts.join('')
}

/** 无日期为即时同步；日报必须指定已结束的报告日，完整回读后才允许发送。 */
async function sync(ctx, day) {
  check(ctx.feishu, '飞书尚未启用')
  const { syncReview } = require('./sync.cjs')
  if (day === undefined) return syncReview(ctx, list(ctx, snapshot(ctx)))
  const { report, file, proposals, target } = reportContext(ctx, day)
  delete report.sync
  save(file, JSON.stringify(report))
  const result = await syncReview(ctx, proposals)
  check((result.isolated ?? 0) === (report.isolated ?? 0), '隔离统计已变化，请重新整理')
  check(result.ok && result.verified + (result.isolated ?? 0) === proposals.length, '审核表未全量回读，禁止发送')
  const message = summary(report, result)
  save(file, JSON.stringify({ ...report, sync: { target, summary: message } }))
  return { ...result, day, summary: message }
}

function localSummary(report) {
  const { count, invalid, proposals, todayBatch, unresolved, activeCount } = report
  const parts = [`Daily candidates: ${count}, proposals: ${proposals.length}.`]
  if (invalid) parts.push(`Invalid: ${invalid}.`)
  if (report.isolated) parts.push(`Isolated: ${report.isolated}.`)
  if (todayBatch) parts.push(`Today so far: ${todayBatch.count} candidates, ${todayBatch.proposals.length} proposals.`)
  parts.push(`Open: ${unresolved.length}, active memories: ${activeCount}.`)
  const usage = report.usage
  if (usage?.status === 'ok') {
    parts.push(`Searches: ${usage.searches}, hits: ${usage.hits}, adopted: ${usage.adopted}, corrections: ${usage.corrections}.`)
  }
  return parts.join(' ')
}

/** 用本轮统计生成摘要；支持飞书（需同步回读）或通用可选通知插件（WeCom/DingTalk/Slack/Teams/Discord/Webhook）。 */
async function send(ctx, payload, flags = []) {
  const allowedFlags = new Set(['--connectors', '--dry-run'])
  check(flags.every(flag => allowedFlags.has(flag)), '不支持的 notify 参数')
  const dryRun = flags.includes('--dry-run')
  const useConnectors = flags.includes('--connectors') || Object.hasOwn(payload || {}, 'connectors') || (!ctx.feishu && Array.isArray(ctx.connectors) && ctx.connectors.length > 0)
  if (useConnectors) {
    check(Array.isArray(ctx.connectors) && ctx.connectors.length > 0, '尚未启用可选通知插件（connectors）')
    check(payload && typeof payload === 'object' && !Array.isArray(payload), '通知输入须为对象')
    let summaryText = payload.summary
    if (summaryText === undefined) {
      const { report } = reportContext(ctx, payload.day)
      summaryText = localSummary(report)
    }
    return notifyConnectors({ ...payload, summary: summaryText }, ctx, { dryRun })
  }
  check(!dryRun, '飞书通知由内部预览控制，不支持 --dry-run 参数')
  check(ctx.feishu, '尚未启用任何通知插件（feishu 或 connectors）')
  const { report, target } = reportContext(ctx, payload.day)
  check(report.sync?.target === target, '请先同步并回读本轮审核表')
  check(!Object.hasOwn(payload, 'summary') || payload.summary === report.sync.summary, '摘要与同步统计不一致')
  return im.notify({ ...payload, summary: report.sync.summary }, ctx)
}
module.exports = { sync, send }
