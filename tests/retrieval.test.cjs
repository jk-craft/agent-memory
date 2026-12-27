'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { recall, reindex, explainMatch } = require('../scripts/retrieval.cjs')

function isolated(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-memory-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return { indexDir: path.join(dir, 'index'), mode: 'lexical' }
}

function originals(result) {
  return result.entries.map(({ match, ...record }) => {
    assert.ok(match.sources.length > 0 && Number.isFinite(match.rrfScore))
    return record
  })
}

function record(topic, extra = {}) {
  return {
    memoryId: topic, revision: 1, project: 'demo', topic, kind: 'rule',
    condition: '读取配置时', finding: '只读路径只校验缓存', exception: '写入另查刷新逻辑',
    evidence: 'src/main/CacheService.java:42', aliases: [], expiresOn: '2099-01-01', ...extra,
  }
}

test('FTS5：中文子串、中英混排、多词跨字段、证据路径与别名', async t => {
  const options = isolated(t)
  const entry = record('cache-scope', { aliases: ['版本检查', 'cacheGuard'], detail: { extra: true } })
  const entries = [entry, record('other', { finding: '直接回源', evidence: 'src/Save.java:23' })]
  for (const query of ['校验缓存', '缓', 'Cache缓存', '刷新 只读', 'src/main/CacheService.java:42',
    'Service.java', 'cacheservice', '版本检查', 'CACHEGUARD', 'cache-scope']) {
    const result = await recall(entries, 'demo', query, options)
    assert.deepEqual({ ...result, entries: originals(result) }, { total: 1, entries: [entry], mode: 'lexical' }, query)
    assert.equal(result.entries[0].match.lexicalRank, 1)
    assert.equal(Object.hasOwn(entry, 'match'), false)
  }
  for (const query of ['读取 未命中', '"*():', '" OR 1=1 --']) {
    assert.equal((await recall(entries, 'demo', query, options)).total, 0)
  }
})

test('先过滤项目，精确主题优先于别名与正文，total 不受 limit 截断', async t => {
  const options = isolated(t)
  const exact = record('cacheGuard')
  const alias = record('alias', { aliases: ['cacheGuard'] })
  const entries = [record('others', { project: 'other', aliases: ['cacheGuard'] }),
    record('body', { finding: 'cacheGuard cacheGuard' }), alias, exact]
  const result = await recall(entries, 'demo', 'CACHEGUARD', { ...options, limit: 2 })
  assert.deepEqual({ ...result, entries: originals(result) }, { total: 3, entries: [exact, alias], mode: 'lexical' })
  assert.deepEqual(result.entries.map(e => e.match.sources), [['topic', 'lexical'], ['alias', 'lexical']])
  assert.equal(fs.readdirSync(options.indexDir).length, 1)
  assert.deepEqual(await recall(entries, 'absent', '', options), { total: 0, entries: [], mode: 'lexical' })
  const more = Array.from({ length: 7 }, (_, i) => record(`item-${i}`))
  assert.deepEqual(await recall(more, 'demo', '  ', options), { total: 7, entries: more.slice(0, 5), mode: 'lexical' })
})

test('按项目重建；内容、顺序、修订和撤回变化不复用过期行号', async t => {
  const options = isolated(t)
  const a = record('one', { finding: '旧规则' })
  const b = record('two', { finding: '独立' })
  const c = record('one', { project: 'other' })
  assert.deepEqual(await reindex([a, b, c], options), { status: 'indexed', total: 3, projects: 2, mode: 'lexical' })
  assert.equal(fs.readdirSync(options.indexDir).length, 2)
  const changed = { ...a, finding: '新规则' }
  assert.equal((await recall([changed, b], 'demo', '旧规则', options)).total, 0)
  assert.deepEqual(originals(await recall([b, changed], 'demo', '新规则', options)), [changed])
  assert.equal((await recall([b], 'demo', '新规则', options)).total, 0)
  const revised = { ...changed, revision: 2 }
  assert.deepEqual(originals(await recall([revised, b], 'demo', '新规则', options)), [revised])
  assert.equal(fs.readdirSync(options.indexDir).length, 6)
})

test('校验库内指纹，元数据损坏或文件缺失时可重建', async t => {
  const options = isolated(t)
  const entries = [record('one')]
  await reindex(entries, options)
  const file = path.join(options.indexDir, fs.readdirSync(options.indexDir)[0])
  const db = new DatabaseSync(file)
  try {
    db.exec("UPDATE metadata SET fingerprint = 'wrong'; DELETE FROM docs; INSERT INTO docs(topic) VALUES ('wrong')")
  } finally {
    db.close()
  }
  const check = async () => assert.deepEqual(originals(await recall(entries, 'demo', '缓存', options)), entries)
  await check()
  fs.writeFileSync(file, 'not sqlite')
  await check()
  fs.unlinkSync(file)
  await check()
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600)
})

test('拒绝非临时路径、目录链接、错误模式或条数；错误不回显输入', async t => {
  const options = isolated(t)
  fs.symlinkSync(path.dirname(options.indexDir), options.indexDir, process.platform === 'win32' ? 'junction' : undefined)
  const entries = [record('private-value')]
  for (const override of [{}, { indexDir: process.platform === 'win32' ? os.tmpdir() : '/tmp' }, { indexDir: '.' }, { indexDir: '/private-value' },
    { mode: 'private-value' }, { limit: 0 }, { limit: 1.5 }, { mode: 'hybrid', runtimeDir: '/private-value' }]) {
    await assert.rejects(recall(entries, 'demo', 'private-value', { ...options, ...override }), error => {
      assert.doesNotMatch(error.message, /private-value|agent-memory-test-/)
      return true
    })
  }
})

test('拒绝 NFS 挂载，未创建索引目录', async t => {
  if (process.platform === 'win32') return
  const options = isolated(t)
  t.mock.method(fs, 'statfsSync', () => ({ type: 0x6969 }))
  await assert.rejects(reindex([record('one')], options), /词法检索失败/)
  assert.equal(fs.existsSync(options.indexDir), false)
})

// 临时运行目录模拟两个 npm 包：SQLite 仍使用真实 FTS5，只用合成单位向量代替原生扩展和模型。
function synthetic(t) {
  const options = isolated(t)
  const runtimeDir = path.dirname(options.indexDir)
  const modelDir = path.join(runtimeDir, 'bge')
  fs.mkdirSync(modelDir)
  function stub(name, source) {
    const dir = path.join(runtimeDir, 'node_modules', name)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'index.js'), source)
    return require(dir)
  }
  const vec = stub('sqlite-vec', `
    exports.load = db => db.function('vec_distance_cosine', (a, b) => {
      const x = new Float32Array(a.buffer, a.byteOffset, a.byteLength / 4)
      const y = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4)
      return 1 - x.reduce((sum, n, i) => sum + n * y[i], 0)
    })`)
  const model = stub('@huggingface/transformers', `
    exports.env = {}
    exports.inputs = []
    exports.disposals = 0
    exports.pipeline = async (...args) => {
      exports.args = args
      const extract = async (text, options) => {
        exports.inputs.push(text)
        exports.pooling = options
        if (text.includes('private-value')) throw new Error(text)
        const data = new Float32Array(512)
        data[text.startsWith('different') ? 1 : 0] = 1
        return { data }
      }
      extract.dispose = async () => exports.disposals++
      return extract
    }`)
  return { options: { ...options, mode: 'hybrid', modelVersion: 'v1', runtimeDir, modelDir }, vec, model }
}

test('混合：纯语义召回、RRF 双路加分、MMR 去冗余、精确优先及离线配置', async t => {
  const { options, model } = synthetic(t)
  const a = record('same-a')
  const b = record('same-b')
  const c = record('different', { aliases: ['专项'] })
  const entries = [record('private-value', { project: 'other' }), a, b, c]
  const search = query => recall(entries, 'demo', query, { ...options, limit: 2 })
  const hits = await search('近义检索')
  assert.deepEqual({ ...hits, entries: originals(hits) }, { total: 2, entries: [a, b], mode: 'hybrid' })
  assert.deepEqual(hits.entries[0].match, { sources: ['semantic'], similarity: 1, bodySimilarity: 1, semanticRank: 1, rrfScore: 1 / 61,
    weightedCoverage: 0, relativeCoverage: 0, fieldScore: 0, rerankScore: 0.8 + 0.03 / 2 })
  assert.deepEqual(model.env, { allowRemoteModels: false, allowLocalModels: true, useFSCache: false })
  assert.deepEqual(model.args, ['feature-extraction', fs.realpathSync(options.modelDir),
    { local_files_only: true, dtype: 'q8', device: 'cpu' }])
  assert.deepEqual(model.pooling, { pooling: 'cls', normalize: true })
  assert.equal(model.inputs.length, 7)
  assert.equal(model.inputs[1], [a.condition, a.finding, a.exception].join(' '))
  assert.match(model.inputs[6], /^为这个句子生成表示以用于检索相关文章：近义检索$/)
  assert.deepEqual(originals(await search('专项 读取')), [c, a])
  const both = await search('缓存')
  assert.deepEqual(originals(both), [a, b])
  assert.deepEqual(both.entries[0].match.sources, ['lexical', 'semantic'])
  assert.equal(both.total, 3)
  assert.equal(both.entries[0].match.rrfScore, 2 / 61)
  assert.deepEqual(originals(await search('different'))[0], c)
  assert.equal(model.inputs.length, 10)
  assert.equal(model.disposals, 4)
  await recall(entries, 'demo', '缓存', { ...options, modelVersion: 'v2' })
  assert.equal(model.inputs.length, 17)
  assert.equal(fs.readdirSync(options.indexDir).length, 2)
})

test('BGE 形状的模拟向量快照：仅增量推理，丢失索引后直接恢复，损坏拒读', async t => {
  const { options, model } = synthetic(t)
  const { snapshot, publish } = require('../scripts/storage.cjs')
  const ctx = { ...options, root: fs.realpathSync(options.runtimeDir), scope: 'sandbox', agentId: '77' }
  const first = record('one')
  const next = record('different')
  await publish(ctx, snapshot(ctx), first)
  await publish(ctx, snapshot(ctx), next)
  const { version, records, vectors } = snapshot(ctx)
  assert.equal(model.inputs.length, 2)
  assert.equal(vectors.get('one').byteLength, 512 * 4)
  await reindex(records, { ...ctx, vectors })
  fs.rmSync(ctx.indexDir, { recursive: true })
  const result = await recall(records, 'demo', '近义检索', { ...ctx, vectors })
  assert.equal(result.entries[0].memoryId, 'one')
  // 两次建库各补两条正文向量，仅一次查询；正式向量不能重算或覆盖。
  assert.deepEqual(model.inputs.slice(2, 6), [first, next, first, next].map(r => [r.condition, r.finding, r.exception].join(' ')))
  assert.equal(model.inputs.length, 7)
  const file = path.join(ctx.root, 'snapshots', version, 'embeddings.bin')
  assert.deepEqual(fs.readFileSync(file), Buffer.concat([...vectors.values()]))
  fs.writeFileSync(file, 'broken')
  assert.throws(() => snapshot(ctx), /向量快照异常/)
})

test('混合精确主题即使在向量候选窗口之外仍排首位', async t => {
  const { options } = synthetic(t)
  const near = Array.from({ length: 55 }, (_, i) => record(`same-${i}`, { finding: 'different' }))
  const exact = record('different')
  const result = await recall([...near, exact], 'demo', 'different', { ...options, limit: 1 })
  assert.equal(result.total, near.length + 1)
  assert.deepEqual(originals(result), [exact])
})

test('FTS5 仅在交集为空时放宽，中文片段、多词覆盖和技术标识不依靠单个泛词', async t => {
  const options = isolated(t)
  const records = [record('counter', { finding: '测试环境 Redis 指标计数按集群隔离', aliases: ['MetricsRedisService'] }),
    record('other', { finding: 'Redis 连接数配置' })]
  const search = query => recall(records, 'demo', query, options)
  for (const query of ['测试环境 Redis 指标计数 压测', '指标计数是否隔离', 'MetricsRedisServ']) {
    const result = await search(query)
    assert.deepEqual(originals(result), [records[0]])
    assert.deepEqual(result.entries[0].match.sources, ['partial'])
  }
  assert.equal((await search('Redis 无关')).total, 0)
  assert.equal((await search('查 MetricsRedisServiceV2')).total, 0)
  const unrelated = record('order', { finding: 'OrderController 调用 PaymentService' })
  assert.equal((await recall([unrelated], 'demo', 'OrderService 如何重试', options)).total, 0)
  assert.deepEqual((await search('测试环境 Redis')).entries[0].match.sources, ['lexical'])
})

test('按项目计算 IDF，未命中片段保留在分母，稀有词优于常用词', async t => {
  const options = isolated(t)
  const rows = [record('a', { finding: '分区 规则' }), record('b', { finding: '写入 规则' }),
    record('c', { finding: '写入 操作' }), record('d', { project: 'other', finding: '分区 操作' })]
  const result = await recall(rows, 'demo', '写入 分区 规则 未知', options)
  const rare = 1 + Math.log(4 / 2), common = 1 + Math.log(4 / 3)
  const match = result.entries[0].match
  assert.equal(result.entries[0].topic, 'a')
  assert.ok(Math.abs(match.weightedCoverage - (rare + common) / (rare + 2 * common + 0.75)) < 1e-10)
  assert.equal(match.relativeCoverage, 1)
  assert.equal(match.fieldScore, 1)
  assert.equal((await recall(rows, 'demo', '分区 规则 甲乙丙丁戊己庚辛壬癸', options)).total, 0)
})

test('同一对象不同问题：没有次数或预警依据时，混合检索即使向量接近也返回空', async t => {
  const { options } = synthetic(t)
  const a = record('one', { aliases: ['CacheService'], finding: '热点指标按环境隔离' })
  const search = query => recall([a], 'demo', query, options)
  for (const query of ['热点指标预警触发次数', 'CacheService 每秒上限是多少', '本地缓存保留多少天']) {
    assert.equal((await search(query)).total, 0)
  }
  const b = record('two', { finding: '指标预警每小时最多两次' })
  assert.deepEqual(originals(await recall([a, b], 'demo', '指标预警最多几次', options)), [b])
})

test('定位符限制对象但不能代替正文回答属性，精确名称仍可单独检索', async t => {
  const { options } = synthetic(t)
  const row = record('rate-window', { aliases: ['rate.check.window', '次数上限'], finding: '按调用方划分窗口' })
  const search = query => recall([row], 'demo', query, options)
  assert.deepEqual(originals(await search('rate.check.window')), [row])
  assert.deepEqual(originals(await search('次数上限')), [row])
  for (const query of ['rate.check.window 最多几次', 'CacheService.java:42 错误码是什么', '调用方窗口的过期时间']) {
    assert.equal((await search(query)).total, 0, query)
  }
  const known = { ...row, finding: '每个调用方的窗口最多三次' }
  assert.deepEqual(originals(await recall([known], 'demo', 'rate.check.window 最多几次', options)), [known])
})

test('强候选缺少所问属性时，不让低相关的同单位结果递补', async t => {
  const { options } = synthetic(t)
  const target = record('same', { finding: '异步任务入队按请求编号去重' })
  const other = record('different', { finding: '定时健康检查最多三次' })
  const vector = similarity => {
    const data = new Float32Array(512)
    data.set([similarity, Math.sqrt(1 - similarity ** 2)])
    return Buffer.from(data.buffer)
  }
  const vectors = new Map([['same', vector(1)], ['different', vector(0.66)]])
  const search = rows => recall(rows, 'demo', '异步任务入队最多几次', { ...options, vectors })
  assert.equal((await search([other])).total, 1)
  assert.equal((await search([target, other])).total, 0)
})

test('字段不同影响重排，证据位置不等于结论；原记录不写入临时分数', async t => {
  const a = record('a', { evidence: 'CacheKey.java:42' })
  const b = record('b', { finding: 'CacheKey' })
  const result = await recall([a, b], 'demo', 'CacheKey', isolated(t))
  assert.deepEqual(originals(result), [b, a])
  const [first, second] = result.entries.map(x => x.match)
  assert.equal(first.fieldScore, 1)
  assert.equal(second.fieldScore, 0.6)
  assert.ok(first.rerankScore > second.rerankScore)
  assert.equal(Object.hasOwn(a, 'match'), false)
})

test('带行号的文件、完整配置名不能被其他行号或相似语义替代', async t => {
  const { options } = synthetic(t)
  const a = record('first', { aliases: ['rate.window.max'] })
  const b = record('next', { evidence: 'src/main/CacheService.java:43' })
  const search = query => recall([a, b], 'demo', query, options)
  assert.deepEqual(originals(await search('只查 CacheService.java:42')), [a])
  assert.deepEqual(originals(await search('查 rate.window.max')), [a])
  assert.equal((await search('CacheService.java:44')).total, 0)
  assert.equal((await search('查 rate.window.max.ms')).total, 0)
})

test('MMR 在入围的相近向量中优先选择不同线索，非有限距离不参与融合', async t => {
  const { options, vec } = synthetic(t)
  const entries = ['one', 'two', 'three'].map(name => record(name))
  const vector = (...coords) => {
    const data = new Float32Array(512)
    data.set(coords)
    return Buffer.from(data.buffer)
  }
  const other = Math.sqrt(1 - 0.8 ** 2)
  const vectors = new Map([['one', vector(0.8, other)], ['two', vector(0.8, other)], ['three', vector(0.8, -other)]])
  const result = await recall(entries, 'demo', '近义检索', { ...options, vectors, limit: 2 })
  assert.deepEqual(originals(result), [entries[0], entries[2]])
  vec.load = db => db.function('vec_distance_cosine', (_a, _b) => null)
  assert.equal((await recall(entries, 'demo', '近义检索', options)).total, 0)
  assert.deepEqual(originals(await recall(entries, 'demo', '缓存', options)), entries)
})

test('向量无关可空，词法与精确命中独立保留，纯精确零分并列稳定', async t => {
  const { options } = synthetic(t)
  const a = record('different-a', { aliases: ['★'] })
  const b = record('different-b', { aliases: ['★'] })
  const search = query => recall([a, b], 'demo', query, options)
  assert.deepEqual(await search('无关词'), { total: 0, entries: [], mode: 'hybrid' })
  const result = await search('★')
  assert.deepEqual(originals(result), [a, b])
  assert.deepEqual(result.entries[0].match, { sources: ['alias'], rrfScore: 0,
    weightedCoverage: 0, relativeCoverage: 0, fieldScore: 0, rerankScore: 0 })
  assert.deepEqual((await search('different-b')).entries[0].match.sources, ['topic', 'lexical'])
})

test('并发索引快照隔离，失败不发布半成品，不静默回退', async t => {
  const { options, model, vec } = synthetic(t)
  const original = record('same')
  const updated = { ...original, revision: 2, finding: '变更' }
  await Promise.all([[original], [updated], [original]].map(entries => reindex(entries, options)))
  assert.equal(fs.readdirSync(options.indexDir).length, 2)
  await assert.rejects(reindex([original, record('private-value')], options), /^Error: 混合检索失败/)
  assert.equal(fs.readdirSync(options.indexDir).length, 2)
  await assert.rejects(recall([original], 'demo', 'private-value', options), /^Error: 混合检索失败/)
  assert.equal(model.disposals, 5)
  vec.load = () => { throw new Error('private-value') }
  await assert.rejects(recall([original], 'demo', '缓存', options), /混合检索失败/)
  await assert.rejects(recall([], 'demo', '', options), /混合检索失败/)
  await assert.rejects(reindex([original], options), /混合检索失败/)
  await assert.rejects(recall([original], 'demo', '缓存', { ...options, runtimeDir: options.modelDir }), /混合检索失败/)
  const lexical = await recall([original], 'demo', '缓存', { ...options, mode: 'lexical' })
  assert.deepEqual(originals(lexical), [original])
})

test('自然问句（中英文单核心词）、实质例外规则与多候选词法覆盖不漏召回，同时拦截无关与缺属性问题', async t => {
  const options = isolated(t)
  const cacheLease = record('cache-lease', {
    aliases: ['cacheGuard', '缓存租约'],
    condition: '读取热点配置走只读缓存时',
    finding: '只读路径只校验缓存版本与单批上限，不刷新底层租约',
    exception: '正式写入时才刷新租约；超时回滚自动重建',
    evidence: 'src/CacheService.java:58',
  })
  const mdc = record('worker-mdc-restore', {
    project: 'backend',
    aliases: ['CALLER_RUNS', 'MDC透传'],
    condition: '使用 WorkerPool 执行异步任务且触发 CALLER_RUNS 时',
    finding: 'finally 必须恢复原线程 prev MDC，而不能直接 clear',
    exception: '普通工作线程原本 MDC 为空时恢复等同于清空',
    evidence: 'src/WorkerPool.java:437',
  })
  const abort = record('worker-abort-policy', {
    project: 'backend',
    aliases: ['ABORT', '拒绝策略'],
    condition: '在线 Web 请求线程向共享线程池提交任务且池满时',
    finding: '默认采用 ABORT 拒绝策略而非 CALLER_RUNS，避免拖垮主线程',
    exception: '离线定时任务可显式指定 CALLER_RUNS',
    evidence: 'src/WorkerPool.java:68',
  })
  const entries = [cacheLease, mdc, abort]

  // Chinese & English single-term natural questions + substantive exception recall
  for (const query of ['什么是缓存', '缓存呢', '缓存相关', '介绍一下租约', '租约吗', 'how does cache work', '超时回滚会自动重建吗']) {
    const res = await recall(entries, 'demo', query, options)
    assert.deepEqual(originals(res), [cacheLease], query)
  }
  for (const query of ['为什么用ABORT', 'ABORT是什么', 'why use ABORT', '离线定时任务用什么策略', '离线定时任务能用 CALLER_RUNS 吗']) {
    const res = await recall(entries, 'backend', query, options)
    assert.deepEqual(originals(res), [abort], query)
  }
  for (const query of ['什么是MDC', 'MDC是什么', 'how does MDC work', '为什么不能清空MDC']) {
    const res = await recall(entries, 'backend', query, options)
    assert.deepEqual(originals(res), [mdc], query)
  }
  // Full 100% lexical coverage keeps all matching WorkerPool rules, while narrower query focuses
  assert.deepEqual(originals(await recall(entries, 'backend', 'WorkerPool怎么用', options)), [mdc, abort])
  assert.deepEqual(originals(await recall(entries, 'backend', 'WorkerPool 拒绝策略', options)), [abort])

  // Anti-hallucination negative checks remain 0
  for (const [proj, query] of [
    ['demo', '今天天气怎么样'],
    ['demo', '缓存错误码是什么'],
    ['demo', '缓存 不相关'],
    ['demo', 'how does cache error code work'],
    ['demo', 'what is this'],
    ['demo', '什么'],
    ['backend', 'ABORT 错误码是什么'],
    ['backend', 'WorkerPool 超时时间'],
  ]) {
    assert.equal((await recall(entries, proj, query, options)).total, 0, `${proj}:${query}`)
  }

  // explainMatch reports readable fields, merged Han terms, and normalized strength without mutating entry.match
  const hit = (await recall(entries, 'demo', '超时回滚会自动重建吗', options)).entries[0]
  const info = explainMatch(hit, '超时回滚会自动重建吗')
  assert.ok(info.matchedFields.includes('exception'))
  assert.ok(info.matchedTerms.includes('超时回滚'))
  assert.ok(info.matchedTerms.includes('自动重建'))
  assert.ok(info.strength >= 50 && info.strength <= 100)
})

test('时间单位(ms/s)、防属性词劫持（同项目含错误码/过期规则不抢占无关主题）与词法多分支问句', async t => {
  const options = isolated(t)
  const cacheLease = record('cache-lease', {
    aliases: ['cacheGuard', '缓存租约'],
    condition: '读取热点配置走只读缓存时',
    finding: '只读路径只校验缓存版本与单批上限，不刷新底层租约',
    exception: '正式写入时才刷新租约；超时回滚自动重建',
    evidence: 'src/CacheService.java:58',
  })
  const rateLimit = record('api-rate-limit', {
    aliases: ['RATE_TOO_FAST', '接口限流'],
    condition: '按租户调用热点查询接口时',
    finding: '单租户默认限流每秒 20 次，触发后返回 HTTP 429 与错误码 RATE_TOO_FAST',
    exception: '白名单租户可在后台配置独立速率上限',
    evidence: 'src/ApiRateLimiter.java:31',
  })
  const mdc = record('worker-mdc-restore', {
    aliases: ['CALLER_RUNS', 'MDC透传'],
    condition: '使用 WorkerPool 执行异步任务且触发 CALLER_RUNS 时',
    finding: 'finally 必须恢复原线程 prev MDC，而不能直接 clear',
    exception: '普通工作线程原本 MDC 为空时恢复等同于清空',
    evidence: 'src/WorkerPool.java:437',
  })
  const abort = record('worker-abort-policy', {
    aliases: ['ABORT', '拒绝策略'],
    condition: '在线 Web 请求线程向共享线程池提交任务且池满时',
    finding: '默认采用 ABORT 拒绝策略而非 CALLER_RUNS，避免拖垮主线程',
    exception: '离线定时任务可显式指定 CALLER_RUNS',
    evidence: 'src/WorkerPool.java:68',
  })
  const retry = record('http-retry-get-only', {
    aliases: ['gateway.retry.max', '网关重试'],
    condition: '外部网关 HttpClient 调用发生网络超时或 502 异常时',
    finding: '仅对幂等 GET 请求自动重试最多 2 次，间隔 200ms 退避',
    exception: 'POST 写接口禁止自动重试，须由业务方显式补偿',
    evidence: 'src/GatewayHttpClient.java:153',
  })
  const cursor = record('db-cursor-pagination', {
    aliases: ['深分页', '游标分页'],
    condition: '导出超过 10 万行历史账单做深分页查询时',
    finding: '禁止使用 LIMIT OFFSET，必须改用按主键 id 递增的游标分页',
    exception: '后台运营页面前 50 页允许保留传统页码分页',
    evidence: 'src/BillExportMapper.xml:76',
  })
  const entries = [cacheLease, rateLimit, mdc, abort, retry, cursor]

  // English duration unit (200ms) satisfies Chinese duration facet ("多少毫秒")
  assert.deepEqual(originals(await recall(entries, 'demo', '网关重试退避间隔是多少毫秒', options)), [retry])
  // Legitimate facet question still hits the owning memory
  assert.deepEqual(originals(await recall(entries, 'demo', '接口限流触发后返回什么错误码', options)), [rateLimit])
  assert.deepEqual(originals(await recall(entries, 'demo', '错误码是什么', options)), [rateLimit])
  // Multi-branch lexical query retains both branches
  const multiRes = originals(await recall(entries, 'demo', '线程池拒绝策略和 MDC 透传分别怎么处理的', options))
  assert.ok(multiRes.some(r => r.topic === 'worker-abort-policy'))
  assert.ok(multiRes.some(r => r.topic === 'worker-mdc-restore'))
  // Facet hijack prevention: unrelated memory with "错误码" or "保留" must NOT steal other subjects
  for (const query of ['ABORT 错误码是什么', '缓存租约的错误码是什么', 'MDC 触发后返回什么错误码', '深分页 过期时间是多少']) {
    assert.equal((await recall(entries, 'demo', query, options)).total, 0, query)
  }
})
