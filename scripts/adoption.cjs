'use strict'

const { check, digest } = require('./storage.cjs')
const REASONS = { direct: ['answers'], lead: ['context'], discard: ['object', 'attribute', 'excluded'] }
const FIELDS = ['condition', 'finding', 'exception']

// 摘要仅防止混用不同检索批次，不是授权凭据，也不替代 Agent 的语义判断。
function batchId(version, project, query, entries, usageId) {
  const parts = [version, project, query, entries.map(e => [e.memoryId, e.revision])]
  if (usageId !== undefined) parts.push(usageId)
  return digest(JSON.stringify(parts))
}
function exactKeys(value, keys) {
  return value && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k))
}
/** 将 Agent 选定的字段还原为完整原文；不接受自行改写的引文或额外文本。 */
function judgement(entry, choice) {
  check(exactKeys(choice, ['verdict', 'reason', 'field']), '采信判断字段不匹配')
  const { verdict, reason, field } = choice
  check(typeof verdict === 'string' && Object.hasOwn(REASONS, verdict) && REASONS[verdict].includes(reason), '采信判断或原因无效')
  check(FIELDS.includes(field) && typeof entry[field] === 'string' && entry[field].trim(), '采信原文字段无效')
  return { memoryId: entry.memoryId, revision: entry.revision, verdict, reason, field, quote: entry[field], evidence: entry.evidence }
}
/** 限本次检索按原顺序逐条核对，无需再次加载向量模型。 */
function assess({ entries, version, project, query, limit }, input) {
  const fields = ['batch', 'decisions']
  if (typeof input?.usageId === 'string') fields.push('usageId')
  check(exactKeys(input, fields) && Array.isArray(input.decisions), '须提交批次与逐条判断')
  const { batch, decisions, usageId } = input
  check(query && decisions.length && decisions.length <= limit, '须对带查询的非空结果逐条判断')
  const available = new Map(entries.filter(e => e.project === project).map(e => [e.memoryId, e]))
  const seen = new Set()
  const results = decisions.map(item => {
    check(exactKeys(item, ['memoryId', 'revision', 'verdict', 'reason', 'field']), '采信条目字段不匹配')
    const { memoryId, revision, ...choice } = item
    const entry = available.get(memoryId)
    check(entry && entry.revision === revision && !seen.has(memoryId), '记录重复、失效或版本已变化')
    seen.add(memoryId)
    return judgement(entry, choice)
  })
  check(batch === batchId(version, project, query, results, usageId), '批次变化或判断不完整，请重新检索')
  return { results }
}
module.exports = { batchId, judgement, assess }
