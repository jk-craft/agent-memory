'use strict'

const { DatabaseSync } = require('node:sqlite')

function rate(count, total) {
  return total === 0 ? null : count / total
}

/** 按记忆版本汇总已校验的检索批次和纠偏事件，不依赖当天是否检索过被纠偏的版本。 */
function summarize(batches, corrections) {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE events (
      memoryId TEXT, revision INTEGER, verdict TEXT, adopted INTEGER, correction INTEGER
    )`)
    const insert = db.prepare('INSERT INTO events VALUES (?, ?, ?, ?, ?)')
    const searches = batches.length
    let hits = 0
    for (const { items, verdicts, adopted } of batches) {
      if (items.length) hits++
      // NULL 表示未登记；空数组则为整批每一项登记 0，均计入采用率分母。
      const selected = adopted === null ? null : new Set(adopted)
      items.forEach(({ memoryId, revision }, index) => {
        insert.run(memoryId, revision, verdicts?.[index] ?? null, selected === null ? null : Number(selected.has(index)), 0)
      })
    }
    for (const { memoryId, revision } of corrections) insert.run(memoryId, revision, null, null, 1)

    const rows = db.prepare(`
      SELECT memoryId, revision, count(*) FILTER (WHERE correction = 0) AS returned,
             count(verdict) AS assessed,
             count(*) FILTER (WHERE verdict = 'direct') AS direct,
             count(*) FILTER (WHERE verdict = 'lead') AS lead,
             count(*) FILTER (WHERE verdict = 'discard') AS discard,
             count(adopted) AS reported, count(*) FILTER (WHERE adopted = 1) AS adopted,
             sum(correction) AS corrections
      FROM events GROUP BY memoryId, revision
      ORDER BY corrections DESC, returned DESC, memoryId, revision
    `).all()
    const totals = { returned: 0, assessed: 0, direct: 0, lead: 0, discard: 0, reported: 0, adopted: 0 }
    const fields = Object.keys(totals)
    const memories = rows.map(row => {
      for (const field of fields) totals[field] += row[field]
      return { ...row, adoptionRate: rate(row.adopted, row.reported) }
    })
    return { searches, hits, hitRate: rate(hits, searches), ...totals,
      adoptionRate: rate(totals.adopted, totals.reported), corrections: corrections.length, memories }
  } finally { db.close() }
}

module.exports = { summarize }
