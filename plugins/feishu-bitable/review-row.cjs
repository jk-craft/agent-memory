'use strict'

const { digest } = require('../../scripts/storage.cjs')

const FIXED = ['proposalId', 'memoryId', 'baseRevision', 'proposalDigest', '候选事实', '证据']

/** 提案与表格共用同一组只读列；隔离项只保留列摘要，不输出列值。 */
function fixedFields({ proposalId, memoryId, baseRevision, proposalDigest, entry }) {
  const sources = (entry.sources ?? []).map(s => [s.type, s.ref, s.supports].filter(Boolean).join(' '))
  return { proposalId, memoryId, baseRevision, proposalDigest,
    候选事实: `条件：${entry.condition}\n结论：${entry.finding}\n例外：${entry.exception}`,
    证据: [entry.evidence, ...sources].join('\n') }
}
function fixedDigest(row) {
  return digest(JSON.stringify(FIXED.map(key => row[key])))
}
module.exports = { FIXED, fixedFields, fixedDigest }
