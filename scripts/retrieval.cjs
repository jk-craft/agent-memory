'use strict'

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createHash, randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const { openEmbedding } = require('./embedding.cjs')

const DEFAULT_LIMIT = 5
const INDEX_VERSION = 2
const MAX_CACHED_INDEXES = 16
const STALE_TMP_MS = 5 * 60 * 1000
const STALE_INDEX_GRACE_MS = 60 * 1000
const INDEX_FILE = /^[a-f0-9]{64}\.sqlite$/
const NFS_MAGIC = 0x6969
const RRF_K = 60
const MMR_WEIGHT = 0.75
const VECTOR_WINDOW = 50
// 仅对当前 BGE q8 的余弦分数校准。宽窗口找候选，是否可用由后面的绝对、相对门槛共同决定。
const MIN_NEIGHBOR = 0.48
const STRONG_SEMANTIC = 0.65
const MIN_FRAGMENT = 6
const MIN_PARTIAL = 2
const MIN_COVERAGE = 0.38
const MIN_RELATIVE = 0.65
const UNKNOWN_WEIGHT = 0.75
// 顺序同 coverage 中的主题与别名、结论、条件、实质例外、证据。
const FIELD_WEIGHTS = [1, 1, 0.7, 0.7, 0.6]
const SCORE = { similarity: 0.8, lexical: 0.12, relative: 0.05, fusion: 0.03 }
const MIN_SINGLE = 0.57
const MIN_MULTI = 0.51
const CLOSE_GAP = 0.009
const MULTI_GAP = 0.20
const FOLLOW_UP_GAP = 0.10
const MIN_BRANCH_COVERAGE = 0.38
const MIN_BODY = 0.58
const STRONG_BODY = 0.63
const JOINT_BODY = 0.55
const MIN_MARGIN = 0.05
const MIN_DISTINCT = 0.50
const MIN_LEXICAL = 0.28
const MIN_SIGNAL = 0.14
const MIN_BRANCHES = 2
const CHANNELS = 2
const VECTOR_VIEWS = 2
const FILLER = /介绍一下|解释一下|说明一下|讲一下|说一下|查一下|看一下|为什么|会不会|能不能|是不是|有没有|要不要|怎么回事|怎么办|什么意思|啥意思|什么是|是什么|有哪些|有什么|干什么|做什么|怎么用(?![量户途法例])|如何用(?![量户途法例])|用什么|干嘛的|干嘛|怎么|如何|是否|什么|哪个|哪些|一下|请问|介绍|讲讲|说说|解释|告诉我|帮我|关于|(?<!不)相关|这个|那个|这些|那些|时候|应该|可以|需要|的|吗|呢|了|啊|呀|嘛/g
const EN_STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'done', 'have', 'has', 'had',
  'what', 'why', 'how', 'when', 'where', 'which', 'who', 'whom', 'whose',
  'can', 'could', 'should', 'would', 'will', 'shall', 'may', 'might', 'must',
  'this', 'that', 'these', 'those', 'it', 'its', 'they', 'them', 'their', 'we', 'our', 'you', 'your',
  'of', 'in', 'on', 'at', 'to', 'for', 'from', 'with', 'by', 'about', 'into', 'as', 'and', 'or', 'but', 'if', 'then',
  'use', 'using', 'used', 'work', 'works', 'working', 'explain', 'describe', 'tell', 'me', 'please',
])
const EXCEPTION_REDIRECT = /另查|另行核实|不涵盖|不包含|不包括|不涉及|不负责|与本规则无关/
const MULTI = /又是|两处|分别|各自|各看|以及|、|两件事|同时检查|完整|，[^，]+又(?:怎么|如何|按|看|认|往)/
const QUESTION = /怎么|如何|多久|是否|多少|要不要|能不能|哪|还是|会变|什么|吗/
// 只用通用属性信号排除明显错题；同一单位不代表足以回答，最终仍须核实。
const FACETS = [
  [/(?<!这|近|前|那)(?:几|多少)(?:个)?(?:自然日|工作日|天|分钟|毫秒|秒|小时|月|年|周)|多久|时长/, /[零一二两三四五六七八九十百千\d]+ *(?:(?:个)?(?:年|月|自然日|工作日|天|分钟|毫秒|秒|小时|周)|(?:ms|sec|min|hr|s|h)\b)|时长|期限|到期/i],
  [/(?:几|多少)(?:个)?工作日/, /工作日|营业日/],
  [/(?:几|多少)(?:个)?(?:月|年)/, /[一二两三四五六七八九十百千\d]+ *(?:个)?(?:年|月)/],
  [/(?:几|多少)(?:次|轮)|次数|轮数/, /[两一二三四五六七八九十百千\d]+ *[次轮]|次数|轮数/],
  [/(?<!哪)(?:几|多少)(?:笔|份|张)|笔数/, /[两二三四五六七八九十百千\d]+ *[笔份张]|仅一笔|最多一笔|笔数/],
  [/(?:几|多少)(?:条|行)/, /[两一二三四五六七八九十百千\d]+ *[条行]|行数|条数|去重|分别保留/],
  [/倒计时/, /倒计时|剩余时间|时限|满.{1,5}(?:小时|分钟|秒|天)/],
  [/毫秒|精度/, /毫秒|精度|\d+ *ms/i],
  [/间隔|退避/, /间隔|退避|周期|频率|定时/],
  [/频率|每秒/, /频率|每秒|窗口|周期|限速/],
  [/(?<!好|这|那|哪|前|后|每|多|的)几个(?!月|工作日|自然日)|多少个(?!月|工作日|自然日)|数量|个数/, /[零一二两三四五六七八九十百千\d]+ *个|数量|个数/],
  [/发给谁|发给.+负责人|哪个负责人/, /负责人|接收人|发送给/],
  [/短信还是|还是短信|邮件还是|通知方式|通知渠道|推送渠道/, /短信|邮件|消息|推送|通知渠道/],
  [/(?:实际|今天|当前|目前|昨日|昨天).{0,16}多少/, /实时|实际值|监控|查询统计/],
  [/审批|批下来|多久.{0,4}批/, /审批|获批|批准/],
  [/几点|定时任务的时间/, /[零一二两三四五六七八九十\d]+点|\d{1,2}:\d{2}|定时|cron/i],
  [/多少字节|多大|大小上限|分块大小/, /[\d一二两三四五六七八九十]+ *(?:字节|[kmgt]?b)/i],
  [/固定.{0,6}(?:金额|元|费用|收费)/, /固定|定额|每笔|每次/],
  [/错误码|异常码/, /错误码|异常码|错误代码|返回码/],
  [/过期|有效期|保留时间|\bttl\b/i, /过期|有效期|保留.{0,6}(?:[零一二两三四五六七八九十百千\d]|时间|时长|期限|天|小时|分钟|秒|月|年|周|永久)|到期|留存|\bttl\b/i],
  [/错误信息|错误消息|报错文案/, /错误信息|错误消息|报错|提示语/],
  [/排序|顺序排|插入顺序|升序|降序/, /排[序列]|正序|倒序|升序|降序/],
  [/字符编码|编码格式/, /编码|utf-?\d|gbk/i],
  [/数字还是|字母还是/, /字母|数字|字符串|整数/],
  [/上限/, /上限|最大|最多|不超过/],
  [/长度|多长|字符|几位/, /长度|字符|字节|位数|窗口|周期/],
  [/格式|类型|(?:数字|整数)还是字符串/, /格式|类型|字符串|整数|编码/],
  [/哪个(?:团队|服务|接口|页面|群)|发到哪/, /负责|归属|团队|服务|接口|页面|接收方|群/],
  [/多少钱|收多少|费用|收费标准|服务费/, /元(?!数据)|金额|收费|免费|费用/],
  [/免收|免费/, /免收|免费|起收|最低|不计费/],
  [/在后台|后台配置/, /后台|控制台|管理端/],
  [/谁出|谁承担|跟谁|谁来|归谁|由.+承担/, /承担|归属|负责|支付方|归[\p{Script=Han}]+/u],
  [/哪里下载|在哪儿下载|哪个页面|手机端/, /下载|页面|入口|客户端|手机端/],
  [/预警|告警/, /预警|告警|报警/],
  [/默认.+多少|默认值是多少/, /默认|缺省/],
  [/除以多少|乘以多少/, /[乘除加减]|计算|公式|比例|[+*/%]/],
]
const ATTRIBUTE = /错误类型|参数名|分摊|(?<!不)同名|回源|清零|样本|隐藏文件|计息|利率|权重|超时时间|权限|赔付|利息|姓名|重置|赔偿|电话|证件|转义|升级|费率表/g
const TECHNICAL_TERM = /[a-zA-Z][a-zA-Z0-9]*(?:[_-][a-zA-Z0-9]+)*/g
const NAMED_SYMBOL = /[a-z][A-Z]|[a-zA-Z]_[a-zA-Z]/
const UPPER_SYMBOL = /^[A-Z][A-Z0-9]{1,}$/
const CONJUNCTION = /、|和|以及|同时检查/
const ANCHOR = /(?:[\w.-]+\/)*[\w-]+\.[a-zA-Z0-9]+:[1-9]\d*/g
const QUALIFIED = /[a-zA-Z][a-zA-Z0-9_-]*(?:\.[a-zA-Z0-9_-]+){2,}/g
const EXCLUSION = /[，。！？；,;]\s*(?:不问|不是问|不是指|排除|别把|不考虑)/
const HAS_HAN = /\p{Script=Han}/u
const IDENTIFIER = /^[a-zA-Z][a-zA-Z0-9]+$/
const WORDS = /\p{Script=Han}+|[[\p{L}\p{N}]--\p{Script=Han}]+/gv
const HAN = /^\p{Script=Han}/u
const CAMEL = /(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g

function indexDirectory(dir, readOnly = false) {
  if (!path.isAbsolute(dir)) throw new Error('索引目录无效')
  const isWin = process.platform === 'win32'
  const roots = isWin ? [os.tmpdir()] : process.platform === 'darwin' ? ['/tmp', os.tmpdir()] : ['/tmp']
  const target = path.resolve(dir)
  const norm = p => (isWin ? p.toLowerCase() : p)
  const targetNorm = norm(target)
  const isNfs = p => !isWin && fs.statfsSync(p).type === NFS_MAGIC
  for (const root of roots) {
    let current = fs.realpathSync(root)
    const base = [root, current].find(prefix => {
      const pNorm = norm(prefix)
      const withSep = pNorm.endsWith(path.sep) ? pNorm : pNorm + path.sep
      return targetNorm.startsWith(withSep)
    })
    if (!base) continue
    for (const part of path.relative(base, target).split(path.sep).filter(Boolean)) {
      if (isNfs(current)) throw new Error('索引必须存放在本地')
      current = path.join(current, part)
      if (readOnly && !fs.lstatSync(current, { throwIfNoEntry: false })) return path.dirname(current)
      if (!readOnly) fs.mkdirSync(current, { recursive: true, mode: 0o700 })
      if (!fs.lstatSync(current).isDirectory()) throw new Error('索引目录无效')
    }
    if (!isNfs(current)) return current
  }
  throw new Error('索引必须存放在独立临时目录')
}

// 汉字逐字入库、连续字按短语匹配，不依赖词典；路径、驼峰和中英边界拆词。
function terms(text, expand = false) {
  const words = text.normalize('NFKC').match(WORDS) || []
  return words.flatMap(word => {
    if (HAN.test(word)) return [Array.from(word).join(' ')]
    const parts = word.split(CAMEL)
    return expand && parts.length > 1 ? [word, ...parts] : parts
  })
}

function fields(entry) {
  const evidence = [entry.evidence, ...(entry.sources ?? []).map(s => [s.type, s.ref, s.supports].filter(Boolean).join(' '))]
  return [entry.topic, entry.aliases.join(' '),
    [entry.kind, entry.condition, entry.finding, entry.exception].join(' '), evidence.join(' ')]
}

function fingerprint(records, options) {
  const { mode, modelDir, modelVersion } = options
  const model = mode === 'hybrid' ? [modelDir, modelVersion] : null
  const data = records.map(item => [item.project, item.memoryId, item.revision, item.expiresOn,
    item.topic, item.aliases, item.kind, item.condition, item.finding, item.exception, item.evidence, item.sources])
  return createHash('sha256').update(JSON.stringify([INDEX_VERSION, mode, model, data])).digest('hex')
}

// 每份项目快照单独建库，关库后原子发布；不同版本和并发读者不会共享可写数据库。
async function build(file, digest, records, engine, vectors) {
  const replace = fs.existsSync(file)
  const temporary = `${file}.${randomUUID()}.tmp`
  fs.writeFileSync(temporary, '', { flag: 'wx', mode: 0o600 })
  try {
    const db = new DatabaseSync(temporary)
    try {
      db.exec(`PRAGMA temp_store = MEMORY;
        BEGIN;
        CREATE TABLE metadata (fingerprint TEXT NOT NULL);
        CREATE VIRTUAL TABLE docs USING fts5(topic, aliases, body, evidence, embedding UNINDEXED, bodyVector UNINDEXED)`)
      const insert = db.prepare('INSERT INTO docs(rowid, topic, aliases, body, evidence, embedding, bodyVector) VALUES (?, ?, ?, ?, ?, ?, ?)')
      for (const [i, entry] of records.entries()) {
        const columns = fields(entry)
        const vector = engine ? (vectors?.get(entry.memoryId) ?? await engine.embed(columns.join('\n'))) : null
        // 正式向量含标识符和证据路径。另在本机缓存正文向量，避免它们淹没自然语言改述。
        const body = [entry.condition, entry.finding, entry.exception].join(' ')
        const bodyVector = engine ? await engine.embed(body) : null
        insert.run(i + 1, ...columns.map(text => terms(text, true).join(' ')), vector, bodyVector)
      }
      db.prepare('INSERT INTO metadata VALUES (?)').run(digest)
      db.exec('COMMIT')
    } finally {
      db.close()
    }
    if (replace) {
      fs.renameSync(temporary, file)
    } else {
      // 首次发布不覆盖并发进程刚建好的同指纹文件。
      try {
        fs.linkSync(temporary, file)
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
      }
    }
  } finally {
    fs.rmSync(temporary, { force: true })
  }
}

function cached(file, digest, count, hybrid) {
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return null
  let db
  try {
    db = new DatabaseSync(file, { readOnly: true, allowExtension: hybrid })
    db.exec('PRAGMA temp_store = MEMORY')
    const meta = db.prepare('SELECT fingerprint, (SELECT count(*) FROM docs) AS n FROM metadata').get()
    if (meta?.fingerprint === digest && meta.n === count) return db
  } catch {
    // 索引不是事实来源。元数据损坏或旧格式均用当前已审核快照重建。
  }
  db?.close()
  return null
}

// 只拼接分词后的 FTS 表达式，整条表达式作为绑定参数，查询不解释用户输入的操作符。
function matchRows(db, words, join) {
  const match = words.map(word => '"' + word + '"').join(join)
  return db.prepare(`SELECT rowid FROM docs WHERE docs MATCH ?
    ORDER BY bm25(docs, 8, 5, 1, 3), rowid`).all(match)
}

function fragments(word) {
  if (!HAN.test(word)) return [word]
  const chars = word.split(' ')
  return chars.slice(1).map((next, i) => chars[i] + ' ' + next)
}

function substantiveException(text) {
  if (!text) return ''
  return text.split(/[；;。]/).filter(clause => clause.trim() && !EXCEPTION_REDIRECT.test(clause)).join(' ')
}

function queryParts(query) {
  const words = terms(query.replace(FILLER, ' '))
    .flatMap(fragments)
    .map(w => w.toLowerCase())
    .filter(w => !EN_STOPWORDS.has(w))
  return [...new Set(words)]
}

// 按查询去重统计项目内 df。正文中的例外若只是排除/指引另一项业务则不计为局部支持；实质性例外规则参与覆盖计算。
function coverage(db, records, query) {
  const parts = queryParts(query)
  if (!parts.length) return new Map()
  const frequency = new Map()
  const rows = matchRows(db, parts, ' OR ').map(({ rowid }) => {
    const entry = records[rowid - 1]
    const [topic, aliases, , evidence] = fields(entry)
    const columns = [topic + ' ' + aliases, entry.finding, entry.condition, substantiveException(entry.exception), evidence]
      .map(s => ' ' + terms(s, true).join(' ').toLowerCase() + ' ')
    const matched = []
    for (const part of parts) {
      const field = columns.findIndex(c => c.includes(' ' + part + ' '))
      if (field < 0) continue
      matched.push({ part, field })
      frequency.set(part, (frequency.get(part) || 0) + 1)
    }
    return { id: rowid, matched }
  })
  // 中文跨词边界也会形成二元片段。未见片段只占小权重，但不能从分母消失。
  const weights = new Map(parts.map(part => {
    const df = frequency.get(part)
    return [part, df ? 1 + Math.log((records.length + 1) / (df + 1)) : UNKNOWN_WEIGHT]
  }))
  const total = [...weights.values()].reduce((sum, w) => sum + w, 0)
  const features = new Map()
  let best = 0
  for (const { id, matched } of rows) {
    if (!matched.length) continue
    const weight = matched.reduce((sum, m) => sum + weights.get(m.part), 0)
    const fieldScore = matched.reduce((sum, m) => sum + weights.get(m.part) * FIELD_WEIGHTS[m.field], 0) / weight
    const weightedCoverage = weight / total
    best = Math.max(best, weightedCoverage)
    const singleEligible = parts.length === 1 && matched.length === 1 && matched[0].part.length >= 2 && !/^\d+$/.test(matched[0].part)
    features.set(id, { count: matched.length, weightedCoverage, fieldScore, singleEligible })
  }
  for (const row of features.values()) row.relativeCoverage = row.weightedCoverage / best
  return features
}

// 源码行号和点分配置项是完整定位符，不能用另一条相近路径或配置替代。
function locator(records, query) {
  const anchors = query.match(ANCHOR)
  const names = anchors || query.match(QUALIFIED)
  if (names?.length !== 1) return null
  const name = names[0].toLowerCase()
  const ids = []
  for (const [i, entry] of records.entries()) {
    const refs = [entry.evidence, ...(entry.sources ?? []).map(s => s.ref).filter(Boolean)]
    const match = anchors ? refs.some(ref => ref.toLowerCase() === name || ref.toLowerCase().endsWith('/' + name)) :
      fields(entry).some(column => column.toLowerCase().match(QUALIFIED)?.includes(name))
    if (match) ids.push(i + 1)
  }
  return { source: 'lexical', ids, pinned: true }
}

function lexical(db, records, query, features) {
  const words = [...new Set(terms(query).map(w => w.toLowerCase()))]
  if (!words.length) return { source: 'lexical', ids: [] }
  // 单个明确类名或字段名限定了问题对象。即使同项目有相近知识，也不替换未命中的标识符。
  const names = query.match(TECHNICAL_TERM) || []
  const symbol = names.length === 1 && NAMED_SYMBOL.test(names[0])
  if (symbol && HAS_HAN.test(query) && !CONJUNCTION.test(query)) {
    const phrase = names[0].match(WORDS).join(' ')
    const ids = matchRows(db, [phrase], ' AND ').map(row => row.rowid)
    return { source: 'partial', ids, pinned: true }
  }
  const strict = matchRows(db, words, ' AND ')
  if (strict.length) return { source: 'lexical', ids: strict.map(r => r.rowid) }
  // 单个残缺类名只查标识符和证据，不按驼峰中的通用单词扩大匹配。
  if (IDENTIFIER.test(query)) {
    const ids = []
    if (query.length >= MIN_FRAGMENT) {
      for (const [i, entry] of records.entries()) {
        const names = [entry.topic, ...entry.aliases, entry.evidence]
        if (names.some(name => name.toLowerCase().includes(query.toLowerCase()))) ids.push(i + 1)
      }
    }
    return { source: 'partial', ids, pinned: true }
  }
  // 保留单个稀有词与向量相互印证的机会，避免“结论首词”抢占唯一名额。
  const ids = [...features.keys()].sort((a, b) => features.get(b).weightedCoverage - features.get(a).weightedCoverage)
  return { source: 'partial', ids }
}

function priority(entry, query) {
  if (entry.topic.toLowerCase() === query) return 2
  return entry.aliases.some(alias => alias.toLowerCase() === query) ? 1 : 0
}

// 两路分数尺度不同，RRF 只使用名次；精确主题和别名独立于分数，不能被多样性惩罚挤掉。
function rank(records, query, lists) {
  const hits = new Map()
  function get(id) {
    if (!hits.has(id)) hits.set(id, { id, priority: 0, score: 0, overlap: 0, match: { sources: [] } })
    return hits.get(id)
  }
  for (const [i, entry] of records.entries()) {
    const exact = priority(entry, query)
    if (!exact) continue
    const hit = get(i + 1)
    hit.priority = exact
    hit.match.sources.push(exact === 2 ? 'topic' : 'alias')
  }
  for (const { source, ids, similarities } of lists) {
    for (const [i, id] of ids.entries()) {
      const hit = get(id)
      hit.score += 1 / (RRF_K + i + 1)
      hit.match.sources.push(source)
      if (source === 'semantic') {
        hit.match.semanticRank = i + 1
        hit.match.similarity = similarities[i]
      } else hit.match.lexicalRank = i + 1
    }
  }
  // 同分时优先有字面证据的记录，不让快照顺序决定跨通道平局。
  return Array.from(hits.values()).sort((a, b) => b.priority - a.priority || b.score - a.score ||
    Number(Boolean(b.match.lexicalRank)) - Number(Boolean(a.match.lexicalRank)) || a.id - b.id)
}

// 按已选集合的最大余弦相似度增量更新 MMR，避免构造全量相似度矩阵。
function diversify(db, hits, limit) {
  const selected = []
  const best = hits.reduce((max, hit) => Math.max(max, hit.score), 0)
  if (hits.length <= 1 || !(best > 0) || !Number.isFinite(best)) return hits.slice(0, limit)
  const value = hit => MMR_WEIGHT * hit.score / best - (1 - MMR_WEIGHT) * hit.overlap
  const similarity = db.prepare(`SELECT 1 - vec_distance_cosine(a.embedding, b.embedding) AS score
    FROM docs a, docs b WHERE a.rowid = ? AND b.rowid = ?`)
  while (hits.length && selected.length < limit) {
    const next = hits.reduce((a, b) => b.priority === a.priority && value(b) > value(a) ? b : a)
    hits.splice(hits.indexOf(next), 1)
    selected.push(next)
    if (selected.length === limit) break
    for (const hit of hits) {
      const score = similarity.get(hit.id, next.id).score
      if (Number.isFinite(score)) hit.overlap = Math.max(hit.overlap, score)
    }
  }
  return selected
}

async function semantic(db, engine, query, limit) {
  const vector = await engine.embed(query, true)
  const rows = db.prepare(`SELECT rowid, vec_distance_cosine(embedding, ?) AS distance FROM docs
    ORDER BY distance NULLS LAST, rowid LIMIT ?`).all(vector, Math.max(limit, VECTOR_WINDOW))
  // 正文只用于重排，不为原通道外的近邻额外放宽门槛。
  const body = HAS_HAN.test(query) ? db.prepare(
    'SELECT rowid, vec_distance_cosine(bodyVector, ?) AS distance FROM docs ORDER BY distance NULLS LAST, rowid LIMIT ?'
  ).all(vector, VECTOR_WINDOW).filter(r => Number.isFinite(r.distance)) : []
  const minimum = HAS_HAN.test(query) ? MIN_NEIGHBOR : STRONG_SEMANTIC
  const hits = rows.filter(r => Number.isFinite(r.distance) && 1 - r.distance >= minimum)
  return { source: 'semantic', ids: hits.map(r => r.rowid), similarities: hits.map(r => 1 - r.distance), body }
}

// 一个问题里可能有多个独立请求。只放过正文确有词法支撑且属性匹配的子问题。
function supportsClause(entry, clause) {
  if (!QUESTION.test(clause) || unsupported(clause, entry)) return false
  const parts = queryParts(clause)
  const target = [entry.finding, substantiveException(entry.exception)].join(' ').toLowerCase()
  return parts.some(part => target.includes(part.replaceAll(' ', '')))
}

function unsupported(query, entry) {
  const scope = [entry.condition, entry.finding, entry.exception].join(' ')
  const attributes = query.match(ATTRIBUTE) || []
  if (attributes.some(attribute => !scope.includes(attribute))) return true
  return FACETS.some(([ask, answer]) => ask.test(query) && !answer.test(scope))
}

function stripAskedFacets(query) {
  let stripped = query
  for (const [ask] of FACETS) {
    if (!ask.test(stripped)) continue
    const flags = ask.flags.includes('g') ? ask.flags : ask.flags + 'g'
    stripped = stripped.replace(new RegExp(ask.source, flags), ' ')
  }
  return stripped.replace(ATTRIBUTE, ' ')
}

/** 部分匹配要同时衡量绝对覆盖和项目内相对覆盖；语义近邻可通过独立证据补足改述。 */
function rerank(hits, { features, subjectFeatures, requiredIds, query, words, records, semanticList }) {
  const request = words.pinned ? query.replace(ANCHOR, '').replace(QUALIFIED, '') : query
  const clauses = request.split(/[，,；;？?。]/).filter(part => part.trim())
  const explicit = MULTI.test(query) || CONJUNCTION.test(clauses.at(-1) || '')
  const multi = explicit || /[？?][^？?。\s]+/.test(query) ||
    clauses.filter(clause => QUESTION.test(clause)).length >= MIN_BRANCHES
  const [first = 0, second = MIN_NEIGHBOR] = semanticList?.similarities || []
  const body = new Map(semanticList?.body.map(r => [r.rowid, 1 - r.distance]))
  const scored = []
  for (const hit of hits) {
    const { match } = hit
    const { count = 0, weightedCoverage = 0, relativeCoverage = 0, fieldScore = 0, singleEligible = false } = features.get(hit.id) || {}
    const lexical = weightedCoverage * fieldScore
    const original = match.similarity ?? 0
    const bodySimilarity = body.get(hit.id) ?? 0
    const similarity = bodySimilarity >= MIN_BODY && original ? (original + bodySimilarity) / VECTOR_VIEWS : original
    const exact = hit.priority || (match.lexicalRank && words.source === 'lexical')
    // 完整词法交集优先于仅语义近似；精确主题、别名仍排最前，MMR 也遵守该顺序。
    const pinned = words.pinned && match.lexicalRank
    if (requiredIds && !exact && !requiredIds.has(hit.id)) continue
    const subjectOk = !subjectFeatures || (() => {
      const sub = subjectFeatures.get(hit.id)
      return Boolean(sub && sub.count >= 1 && sub.relativeCoverage >= MIN_RELATIVE &&
        (sub.singleEligible || sub.weightedCoverage >= MIN_COVERAGE))
    })()
    const multiBranch = !semanticList && explicit && subjectOk && count >= MIN_PARTIAL &&
      fieldScore >= 0.9 && weightedCoverage >= 0.16
    const supported = (subjectOk && (count >= MIN_PARTIAL || (singleEligible && fieldScore >= 0.7)) &&
      weightedCoverage >= MIN_COVERAGE && relativeCoverage >= MIN_RELATIVE) || multiBranch
    const fusion = hit.score * (RRF_K + 1) / CHANNELS
    const score = SCORE.similarity * similarity + SCORE.lexical * lexical + SCORE.relative * relativeCoverage + SCORE.fusion * fusion
    const distinct = match.semanticRank === 1 && similarity >= MIN_DISTINCT && first - second >= MIN_MARGIN
    const strong = similarity >= STRONG_SEMANTIC || (similarity >= MIN_SINGLE && weightedCoverage >= MIN_SIGNAL)
    const joint = multi && count && similarity >= MIN_MULTI
    const corroborated = similarity >= MIN_DISTINCT && count >= MIN_PARTIAL && weightedCoverage >= MIN_LEXICAL
    const semantic = distinct || strong || joint || corroborated
    const confirmed = bodySimilarity >= JOINT_BODY && match.semanticRank === 1 && match.lexicalRank === 1
    const bodyMatch = bodySimilarity >= STRONG_BODY && original >= MIN_NEIGHBOR
    const relevant = supported || (semanticList && semantic) || confirmed || bodyMatch
    if (!exact && !pinned && !relevant) continue
    hit.exactName = Boolean(hit.priority)
    if (original && bodySimilarity) match.bodySimilarity = bodySimilarity
    Object.assign(match, { rrfScore: hit.score, weightedCoverage, relativeCoverage, fieldScore, rerankScore: score })
    hit.score = score
    if (exact) hit.priority += 1
    // 仅在混合模式保护未入围向量通道、且片段均命中主题或结论的强词法候选。
    const literalOnly = semanticList && supported && fieldScore === 1 && !similarity
    // 在纯词法/标识符限定模式下，100% 覆盖查询词的记录不因字段权重微差被误删。
    const fullLexicalCoverage = !semanticList && (pinned || supported) && weightedCoverage >= 0.999
    hit.keep = exact || literalOnly || fullLexicalCoverage
    scored.push(hit)
  }
  const best = scored.reduce((max, h) => Math.max(max, h.score), 0)
  const branches = Math.max(MIN_BRANCHES, query.split('、').length)
  const gap = explicit ? MULTI_GAP : FOLLOW_UP_GAP
  return scored.sort((a, b) => b.priority - a.priority || b.score - a.score)
    .filter((hit, index) => {
      if (hit.keep || hit.score >= best - CLOSE_GAP) return true
      if (!multi || index >= branches || hit.score < best - gap) return false
      return explicit || hit.match.relativeCoverage >= MIN_BRANCH_COVERAGE
    })
    // 不让低相关项仅凭单位相同递补。定位符锁定对象，附带问题仍需正文支持。
    .filter(hit => {
      const entry = records[hit.id - 1]
      if (hit.exactName || !unsupported(request, entry)) return true
      return multi && clauses.some(part => supportsClause(entry, part))
    })
}

async function search(db, records, query, context) {
  const { engine, limit, mode } = context
  const focus = query.split(EXCLUSION, 1)[0].trim() || query
  const location = locator(records, focus)
  const features = location ? new Map() : coverage(db, records, focus)
  const subjectText = location ? '' : stripAskedFacets(focus)
  const subjectFeatures = !location && subjectText !== focus && queryParts(subjectText).length
    ? coverage(db, records, subjectText)
    : null
  // 若非并列中英混排问句中含单个明确英文技术标识/专有名词（如 ABORT、MDC、Webhook、Redis），
  // 且库内确有匹配项，则不允许完全不含该标识的条目仅凭通用动词或属性词抢占召回。
  let requiredIds = null
  if (!location && HAS_HAN.test(focus) && !CONJUNCTION.test(focus) && !MULTI.test(focus)) {
    const anchorTerms = (subjectText.match(TECHNICAL_TERM) || []).filter(t =>
      (UPPER_SYMBOL.test(t) || /^[A-Z][a-zA-Z0-9]{2,}$/.test(t)) && !EN_STOPWORDS.has(t.toLowerCase())
    )
    if (anchorTerms.length === 1) {
      const matchedIds = matchRows(db, [anchorTerms[0].toLowerCase()], ' AND ').map(r => r.rowid)
      if (matchedIds.length) requiredIds = new Set(matchedIds)
    }
  }
  const words = location || lexical(db, records, focus, features)
  const lists = [words]
  if (engine && !words.pinned) lists.push(await semantic(db, engine, focus, limit))
  const hits = rerank(rank(records, focus.toLowerCase(), lists), { features, subjectFeatures, requiredIds, query: focus, words, records, semanticList: lists[1] })
  const total = hits.length
  const top = engine ? diversify(db, hits, limit) : hits.slice(0, limit)
  const entries = top.map(hit => ({ ...records[hit.id - 1], match: hit.match }))
  return { total, entries, mode }
}

function checkExtension(engine) {
  if (!engine) return
  const db = new DatabaseSync(':memory:', { allowExtension: true })
  try {
    engine.load(db)
    const unit = Buffer.from(new Float32Array([1]).buffer)
    db.prepare('SELECT vec_distance_cosine(?, ?)').get(unit, unit)
  } finally {
    db.close()
  }
}

async function run(options, action) {
  const { mode, limit = DEFAULT_LIMIT } = options || {}
  if (!['lexical', 'hybrid'].includes(mode) || !Number.isSafeInteger(limit) || limit < 1) {
    throw new Error('检索模式或条数无效')
  }
  try {
    const dir = indexDirectory(options.indexDir)
    const engine = mode === 'hybrid' ? await openEmbedding(options) : null
    try {
      return await action({ dir, mode, limit, engine })
    } finally {
      await engine?.dispose()
    }
  } catch {
    throw new Error(mode === 'hybrid' ? '混合检索失败，请检查本地依赖、模型与索引目录' : '词法检索失败，请检查索引目录与数据')
  }
}

/** 清理过期的本地临时 SQLite 索引与残留 .tmp 文件，保护并发读写宽限期内的快照文件。 */
function pruneStaleIndexes(dir, keepNames = new Set(), { maxKeep = MAX_CACHED_INDEXES, exact = false, graceMs = STALE_INDEX_GRACE_MS } = {}) {
  let removed = 0
  try {
    const now = Date.now()
    const sqliteFiles = []
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      const stat = fs.lstatSync(full, { throwIfNoEntry: false })
      if (!stat || !stat.isFile()) continue
      if (name.endsWith('.tmp') && now - stat.mtimeMs > STALE_TMP_MS) {
        try { fs.rmSync(full, { force: true }); removed++ } catch {}
        continue
      }
      if (!INDEX_FILE.test(name)) continue
      if (keepNames.has(name)) continue
      const ageMs = now - stat.mtimeMs
      if (exact && ageMs >= graceMs) {
        try { fs.rmSync(full, { force: true }); removed++ } catch {}
      } else if (!exact) {
        sqliteFiles.push({ full, mtimeMs: stat.mtimeMs, ageMs })
      }
    }
    if (!exact && sqliteFiles.length > Math.max(0, maxKeep - keepNames.size)) {
      sqliteFiles.sort((a, b) => b.mtimeMs - a.mtimeMs)
      const budget = Math.max(0, maxKeep - keepNames.size)
      for (const item of sqliteFiles.slice(budget)) {
        if (item.ageMs < graceMs) continue
        try { fs.rmSync(item.full, { force: true }); removed++ } catch {}
      }
    }
  } catch {
    // 清理为尽力而为，不阻断主检索路径。
  }
  return removed
}

/** 调用方先排除失效和撤回记录。带检索词时在返回副本附加匹配依据，total 为截断前候选数。 */
async function recall(entries, project, query = '', options) {
  return run(options, async context => {
    const { dir, engine, limit, mode } = context
    const records = entries.filter(item => item.project === project)
    const text = query.trim()
    if (!text || !records.length) {
      checkExtension(engine)
      return { total: records.length, entries: records.slice(0, limit), mode }
    }
    const digest = fingerprint(records, options)
    const fileName = `${digest}.sqlite`
    const file = path.join(dir, fileName)
    let db = cached(file, digest, records.length, Boolean(engine))
    if (!db) {
      await build(file, digest, records, engine, options.vectors)
      pruneStaleIndexes(dir, new Set([fileName]))
      db = cached(file, digest, records.length, Boolean(engine))
    }
    try {
      engine?.load(db)
      return await search(db, records, text, context)
    } finally {
      db.close()
    }
  })
}

/** 逐项目重建当前可用快照，并回收不再活跃的旧指纹索引文件。 */
async function reindex(entries, options) {
  return run(options, async ({ dir, mode, engine }) => {
    checkExtension(engine)
    const groups = Map.groupBy(entries, item => item.project)
    const activeFiles = new Set()
    for (const records of groups.values()) {
      const digest = fingerprint(records, options)
      const fileName = `${digest}.sqlite`
      activeFiles.add(fileName)
      await build(path.join(dir, fileName), digest, records, engine, options.vectors)
    }
    pruneStaleIndexes(dir, activeFiles, { exact: true })
    return { status: 'indexed', total: entries.length, projects: groups.size, mode }
  })
}

/** 发布时只重新计算新增、修改或更换模型的知识，向量顺序与正式快照一致。 */
async function materialize(records, options) {
  const engine = await openEmbedding(options)
  try {
    const buffers = []
    for (const entry of records) {
      const cached = entry.memoryId === options.changed ? undefined : options.vectors?.get(entry.memoryId)
      buffers.push(cached ?? await engine.embed(fields(entry).join('\n')))
    }
    return Buffer.concat(buffers)
  } finally { await engine.dispose() }
}

/** 仅供工作台等界面层展示命中字段、命中关键词和归一化匹配度，不修改 entry.match 结构。 */
function explainMatch(entry, query) {
  const raw = typeof query === 'string' ? query.trim() : ''
  const match = entry.match || {}
  const sources = Array.isArray(match.sources) ? match.sources : []
  const fieldTexts = {
    topic: entry.topic || '',
    aliases: (entry.aliases || []).join(' '),
    condition: entry.condition || '',
    finding: entry.finding || '',
    exception: entry.exception || '',
    evidence: [entry.evidence, ...(entry.sources ?? []).map(s => s.ref).filter(Boolean)].join(' '),
  }
  const fieldEntries = Object.entries(fieldTexts)
  const matchedFields = new Set()
  const matchedTerms = []
  const seenTerms = new Set()
  const addTerm = term => {
    const clean = term.trim()
    if (!clean) return
    const key = clean.toLowerCase()
    if (seenTerms.has(key)) return
    seenTerms.add(key)
    matchedTerms.push(clean)
  }

  if (raw) {
    const focus = raw.split(EXCLUSION, 1)[0].trim() || raw
    const anchors = focus.match(ANCHOR)
    const qualified = !anchors && focus.match(QUALIFIED)
    if (anchors?.length === 1) {
      addTerm(anchors[0])
      matchedFields.add('evidence')
    } else if (qualified?.length === 1) {
      addTerm(qualified[0])
      const lower = qualified[0].toLowerCase()
      for (const [key, value] of fieldEntries) {
        if (value.toLowerCase().includes(lower)) matchedFields.add(key)
      }
    } else {
      const lower = focus.toLowerCase()
      if (entry.topic?.toLowerCase() === lower) {
        matchedFields.add('topic')
        addTerm(entry.topic)
      }
      for (const alias of entry.aliases || []) {
        if (alias.toLowerCase() === lower) {
          matchedFields.add('aliases')
          addTerm(alias)
        }
      }
      const cleaned = focus.replace(FILLER, ' ').normalize('NFKC')
      // 1) Non-Han technical terms (preserving camelCase / snake_case / hyphenated forms)
      const techTokens = cleaned.match(/[a-zA-Z0-9][a-zA-Z0-9_.-]*/g) || []
      for (const token of techTokens) {
        if (EN_STOPWORDS.has(token.toLowerCase())) continue
        const tokenParts = terms(token, false).map(w => w.toLowerCase()).filter(w => !EN_STOPWORDS.has(w))
        if (!tokenParts.length) continue
        let hit = false
        for (const [key, value] of fieldEntries) {
          const norm = ' ' + terms(value, true).join(' ').toLowerCase() + ' '
          const direct = value.toLowerCase().includes(token.toLowerCase())
          const byParts = tokenParts.every(p => norm.includes(' ' + p + ' '))
          if (direct || byParts) {
            matchedFields.add(key)
            hit = true
          }
        }
        if (hit) addTerm(token)
      }
      // 2) Contiguous Han spans merged from matched bigrams (or single-char strict query)
      const hanRuns = cleaned.match(/\p{Script=Han}+/gu) || []
      const allFieldLower = Object.fromEntries(fieldEntries.map(([k, v]) => [k, v.toLowerCase()]))
      for (const run of hanRuns) {
        const chars = Array.from(run)
        if (chars.length === 1) {
          if (hanRuns.length === 1 && !techTokens.length) {
            let hit = false
            for (const [key, value] of Object.entries(allFieldLower)) {
              if (value.includes(chars[0])) {
                matchedFields.add(key)
                hit = true
              }
            }
            if (hit) addTerm(chars[0])
          }
          continue
        }
        const gramHits = new Array(chars.length - 1).fill(false)
        for (let i = 0; i < chars.length - 1; i++) {
          const gram = chars[i] + chars[i + 1]
          let gramHit = false
          for (const [key, value] of Object.entries(allFieldLower)) {
            if (value.includes(gram)) {
              matchedFields.add(key)
              gramHit = true
            }
          }
          if (gramHit) gramHits[i] = true
        }
        const fieldValues = Object.values(allFieldLower)
        let i = 0
        while (i < gramHits.length) {
          if (!gramHits[i]) { i++; continue }
          const start = i
          while (i < gramHits.length && gramHits[i]) i++
          const span = chars.slice(start, i + 1).join('')
          if (fieldValues.some(v => v.includes(span))) {
            addTerm(span)
          } else {
            for (let j = start; j < i; j++) addTerm(chars[j] + chars[j + 1])
          }
        }
      }
    }
  }

  let strength = 0
  if (sources.includes('topic') || sources.includes('alias')) {
    strength = 100
  } else if (match.similarity > 0) {
    strength = Math.round(Math.min(1, match.rerankScore || match.similarity) * 100)
  } else if (sources.includes('lexical')) {
    strength = match.weightedCoverage === 0
      ? 100
      : Math.round(Math.min(1, 0.85 + 0.15 * (match.fieldScore || 0.7)) * 100)
  } else if (sources.includes('partial')) {
    strength = Math.round(Math.min(1, (match.weightedCoverage || 0) * 0.75 + (match.fieldScore || 0) * 0.25) * 100)
  }

  return {
    matchedFields: [...matchedFields],
    matchedTerms,
    strength,
  }
}

module.exports = { recall, reindex, materialize, checkExtension, indexDirectory, explainMatch, pruneStaleIndexes }
