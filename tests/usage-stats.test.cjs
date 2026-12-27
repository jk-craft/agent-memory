'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { summarize } = require('../scripts/usage-stats.cjs')

const a = { memoryId: 'a', revision: 1 }
const b = { memoryId: 'b', revision: 1 }
const empty = { items: [], verdicts: null, adopted: null }

test('无检索时两率为空；空检索计入次数但不命中', () => {
  assert.deepEqual(summarize([], []), {
    searches: 0, hits: 0, hitRate: null, returned: 0, assessed: 0, direct: 0, lead: 0, discard: 0,
    reported: 0, adopted: 0, adoptionRate: null, corrections: 0, memories: []
  })
  assert.equal(summarize([empty], []).hitRate, 0)
})

test('判断与采用分别统计，空反馈计入整批分母，未登记不计入', () => {
  const batches = [
    empty,
    { items: [a, b], verdicts: ['discard', 'direct'], adopted: [1] },
    { items: [b], verdicts: ['lead'], adopted: [] },
    { items: [a], verdicts: null, adopted: null }
  ]
  assert.deepEqual(summarize(batches, [b]), {
    searches: 4, hits: 3, hitRate: 3 / 4, returned: 4, assessed: 3, direct: 1, lead: 1, discard: 1,
    reported: 3, adopted: 1, adoptionRate: 1 / 3, corrections: 1, memories: [
      { ...b, returned: 2, assessed: 2, direct: 1, lead: 1, discard: 0, reported: 2, adopted: 1, adoptionRate: 0.5, corrections: 1 },
      { ...a, returned: 2, assessed: 1, direct: 0, lead: 0, discard: 1, reported: 1, adopted: 0, adoptionRate: 0, corrections: 0 }
    ]
  })
})

test('历史版本仅有纠偏也保留，每次事件独立计数', () => {
  const result = summarize([], [a, a])
  assert.equal(result.corrections, 2)
  assert.equal(result.adoptionRate, null)
  assert.deepEqual(result.memories, [
    { ...a, returned: 0, assessed: 0, direct: 0, lead: 0, discard: 0, reported: 0, adopted: 0, adoptionRate: null, corrections: 2 }
  ])
})

test('按纠偏、返回次数降序，再按标识和数字版本升序', () => {
  const a2 = { ...a, revision: 2 }
  const a10 = { ...a, revision: 10 }
  const c = { memoryId: 'c', revision: 1 }
  const result = summarize([c, b, a10, a2, c].map(item => ({ ...empty, items: [item] })), [a, a])
  assert.deepEqual(result.memories.map(({ memoryId, revision }) => ({ memoryId, revision })), [a, c, a2, a10, b])
})
