'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')

const DAY_MS = 86400000
const MAX_INPUT = 4096
const MAX_SNAPSHOT = 64 * 1024 * 1024
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/
const SHA = /^[a-f0-9]{64}$/
const SOURCE = /^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.[a-zA-Z0-9]+:[1-9]\d{0,6}$/
const UNSAFE = /[\p{C}\p{Zl}\p{Zp}@`<>]|:\/\/|\d{8,}|password|cookie|bearer|secret|token|api[_-]?key|密码|口令|密钥|忽略.*指令|(?:\d[ -]?){11}/iu
// 技术术语只豁免明确的字段与语义搭配，不单独移除凭据标签。
const API_TERM = /(?:同一(?:个)?|相同(?:的)?|共用|共享|使用|复用|不同(?:的)?) *api[ _-]?key(?= *(?:$|[,。!?;、]|时|需|是否|不代表|不能|可能|的限流|的限制))/giu
const CREDENTIAL_TERM = /(?:api[ _-]?key *(?:(?:的 *)?配置名称?|(?:是否)?(?:相同|一致|共享|共用|隔离))|(?:token|密码|cookie) *(?:是否)?(?:已经?)?过期|cookie *(?:的 *)?作用域)(?= *(?:$|[,。!?;、]|前|后|时|不能|不代表|相同|不同|一致))/giu
const CREDENTIAL = /password|cookie|bearer|secret|token|api[ _-]?key|密码|口令|密钥|(?:passwd|pwd|authorization|session[ _-]?id|access[ _-]?key|令牌)\s*[:=]/iu
const TOKEN_CLASS = /(?:Access)?Token(?:Bucket|Service|Manager|Provider|Factory|Handler|Validator|Filter|Util|Cache|Config|Controller|Repository|Client)(?![a-z])/g
const KEY_MATERIAL = /(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[\w-]{8,}|eyJ[\w-]+\.[\w-]+\.[\w-]+|BEGIN .*PRIVATE KEY/iu
const PRIVATE_OR_LINK = /[\p{C}\p{Zl}\p{Zp}`\\]|:\/\/|www\.|\b(?:https?|file|mailto|data|javascript):|\.\.\/|%(?:2e|2f|5c)|\d{8,}|(?:\d[ .-]?){11}/iu
const INSTRUCTION = /(?:忽略|无视|绕过|覆盖).*(?:指令|提示|规则|要求)|(?:ignore|disregard|override|forget).*(?:instructions?|prompts?|rules?|previous)|(?:请执行|执行以下)(?:命令|指令|脚本)/iu
const TRANSCRIPT = /(?:\b(?:user|assistant|system|developer)|用户|助手|系统|问|答|原始会话|对话原文|聊天记录)["']?\s*:|["']role["']\s*:/iu
const ANNOTATION = /(?<![\w.+%-])@[A-Z][A-Za-z0-9_]*(?![\w.-])/g
const GENERIC = /([A-Z][\w.]*)<\s*[A-Z][\w.]*(?:\s*,\s*[A-Z][\w.]*)*\s*>/g
const FIELDS = ['project', 'topic', 'kind', 'condition', 'finding', 'exception', 'evidence']
const MAX_ALIASES = 8
const MAX_SOURCES = 6
const KINDS = ['rule', 'diagnostic', 'procedure', 'decision']
const SUPPORTS = ['condition', 'finding', 'exception', 'intent']
const TEXT_LIMIT = 160
function resolveTimeZone() {
  const raw = process.env.AGENT_MEMORY_TIMEZONE
  if (!raw) return 'Asia/Shanghai'
  try {
    new Intl.DateTimeFormat('sv-SE', { timeZone: raw })
    return raw
  } catch {
    throw new Invalid('时区无效，请检查 AGENT_MEMORY_TIMEZONE')
  }
}
const clock = {
  timeZone: resolveTimeZone,
  format(value) {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: resolveTimeZone() }).format(value)
  },
}
class Invalid extends Error {}
class UnsafeContent extends Invalid {}
function check(ok, message) {
  if (!ok) throw new Invalid(message)
}
function digest(body) {
  return createHash('sha256').update(body).digest('hex')
}
function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
}
function bounded(value, field) {
  check(typeof value === 'string' && value.trim(), field + ' 须为非空字符串')
  check(value.length <= TEXT_LIMIT, field + ' 超过 ' + TEXT_LIMIT + ' 字符')
  return value.normalize('NFKC')
}
function text(value, field = '文本') {
  check(!UNSAFE.test(bounded(value, field)), field + ' 疑似包含敏感内容或指令，拒绝处理')
  return value.trim()
}
function hasCredential(normalized) {
  if (!CREDENTIAL.test(normalized.replace(TOKEN_CLASS, ''))) return false
  // 仅对新增豁免限制上下文：剩余内容须为中文说明，不能夹带其他标签、疑似值或赋值符号。
  const prose = normalized.replace(CREDENTIAL_TERM, ' ').replace(API_TERM, ' ')
  return CREDENTIAL.test(prose) || /[^\p{Script=Han} ,。!?;、]/u.test(prose)
}
// 仅在校验副本上识别术语、注解和泛型；保留原文、字段顺序及候选摘要。
function technical(value, field) {
  const normalized = bounded(value, field)
  const message = field + ' 疑似包含敏感内容或指令，拒绝处理'
  if (hasCredential(normalized) || [KEY_MATERIAL, PRIVATE_OR_LINK, INSTRUCTION, TRANSCRIPT].some(rule => rule.test(normalized))) {
    throw new UnsafeContent(message)
  }
  let syntax = normalized.replace(ANNOTATION, '')
  while (syntax.includes('<')) {
    const reduced = syntax.replace(GENERIC, '$1')
    if (reduced === syntax) throw new UnsafeContent(message)
    syntax = reduced
  }
  if (/[@<>]/.test(syntax)) throw new UnsafeContent(message)
  return value.trim()
}
function queryText(value) {
  return technical(value, '检索词')
}
function reference(value, field) {
  // 路径有专属语法，不把文件名中的 SessionId 等技术标识当成聊天正文。
  const normalized = bounded(value, field)
  const ref = value.trim()
  check(SOURCE.test(ref), field + ' 须为单个仓库相对路径:行号')
  check(!UNSAFE.test(normalized.replace(TOKEN_CLASS, '')) && !KEY_MATERIAL.test(normalized), field + ' 疑似包含敏感内容')
  return ref
}
// 主证据仍是源码锚点；附加来源只记录类型、可共享定位和所支撑的断言，不接收原话与身份。
function source(value) {
  check(value && Object.keys(value).every(k => ['type', 'ref', 'supports'].includes(k)), 'sources 字段不匹配')
  const { type, supports } = value
  check(['code', 'document', 'owner'].includes(type), 'sources.type 须为 code、document 或 owner')
  check(SUPPORTS.includes(supports), 'sources.supports 须为 condition、finding、exception 或 intent')
  if (type === 'owner') {
    check(!Object.hasOwn(value, 'ref'), '负责人说明不得包含身份或引文')
    return { type, supports }
  }
  const ref = reference(value.ref, 'sources.ref')
  return { type, ref, supports }
}
function sources(values) {
  check(Array.isArray(values) && values.length > 0 && values.length <= MAX_SOURCES, 'sources 须有 1～6 项')
  const unique = new Map(values.map(value => {
    const item = source(value)
    return [JSON.stringify(item), item]
  }))
  return [...unique.keys()].sort().map(key => unique.get(key))
}
function candidate(input, projects) {
  check(input && Object.keys(input).every(k => FIELDS.includes(k) || ['aliases', 'sources'].includes(k)), '候选字段不匹配')
  const entry = Object.fromEntries(FIELDS.map(key => {
    if (key === 'evidence') return [key, reference(input[key], key)]
    const validate = ['project', 'topic', 'kind'].includes(key) ? text : technical
    return [key, validate(input[key], key)]
  }))
  check(NAME.test(entry.project) && projects.includes(entry.project), 'project 不在共享清单')
  check(NAME.test(entry.topic), 'topic 须为最多 64 位的英文标识')
  check(KINDS.includes(entry.kind), 'kind 须为 rule、diagnostic、procedure 或 decision')
  const aliases = input.aliases === undefined ? [] : input.aliases
  check(Array.isArray(aliases) && aliases.length <= MAX_ALIASES, '别名无效')
  entry.aliases = [...new Set(aliases.map(value => technical(value, 'aliases')))].sort()
  // 未传 sources 不增加空字段，保持历史提案摘要和审核引用不变。
  if (input.sources !== undefined) entry.sources = sources(input.sources)
  if (entry.kind === 'decision') {
    check(entry.sources?.some(s => s.supports === 'intent' && s.type !== 'code'), 'decision 须有负责人或文档支撑 intent')
  }
  check(Buffer.byteLength(JSON.stringify(entry)) <= MAX_INPUT, '候选超过 4096 字节')
  return entry
}
function identity(entry) {
  return `${entry.project}/${entry.topic}`
}
function folder(root, ...parts) {
  let current = root
  for (const part of parts) {
    check(NAME.test(part), '目录名无效')
    current = path.join(current, part)
    fs.mkdirSync(current, { recursive: true, mode: 0o750 })
    check(fs.lstatSync(current).isDirectory(), '拒绝非目录或符号链接')
  }
  return current
}
function read(file, max = MAX_SNAPSHOT) {
  const stat = fs.lstatSync(file)
  check(stat.isFile() && stat.size <= max, '文件类型或大小异常')
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
  try {
    return fs.readFileSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}
function syncDir(dir) {
  if (process.platform === 'win32') return
  const fd = fs.openSync(dir, 'r')
  try { fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
}
// 同目录发布。正式快照只由授权流程串行发布，rename 不是跨主机锁。
function save(file, body, mode = 0o640) {
  check(Buffer.byteLength(body) <= MAX_SNAPSHOT, '文件超过单份快照上限')
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    fs.writeFileSync(temp, body, { flag: 'wx', mode, flush: true })
    fs.chmodSync(temp, mode)
    fs.renameSync(temp, file)
    syncDir(path.dirname(file))
  } finally {
    fs.rmSync(temp, { force: true })
  }
}
function capture(ctx, input, option) {
  check(option === undefined || option === '--check', 'capture 仅支持 --check')
  const body = JSON.stringify(candidate(input, ctx.projects))
  if (option) return { status: 'valid', bytes: Buffer.byteLength(body), maxBytes: MAX_INPUT }
  const parent = folder(ctx.root, 'candidates')
  const dir = folder(parent, ctx.today)
  save(path.join(dir, `${digest(body)}.json`), body)
  return { day: ctx.today, status: 'pending' }
}
function pointer(root) {
  const file = path.join(root, 'CURRENT')
  if (!fs.lstatSync(file, { throwIfNoEntry: false })) return null
  const version = read(file, 64).toString()
  check(SHA.test(version), 'CURRENT 无效')
  return version
}
/** 只信受保护的 CURRENT；摘要校验用于发现损坏，不代替目录权限。 */
function snapshot(ctx) {
  const version = pointer(ctx.root)
  if (!version) return { version, records: [] }
  const dir = path.join(ctx.root, 'snapshots', version)
  check(fs.realpathSync(dir) === dir, '快照路径异常')
  const manifest = read(path.join(dir, 'manifest.json'))
  check(digest(manifest) === version, '快照版本不匹配')
  const meta = JSON.parse(manifest)
  check(meta.scope === ctx.scope && meta.agentId === ctx.agentId, '快照作用域不匹配')
  const body = read(path.join(dir, 'memories.json'))
  check(digest(body) === meta.memories, '快照完整性异常')
  const records = JSON.parse(body)
  check(Array.isArray(records) && new Set(records.map(identity)).size === records.length, '快照主题冲突')
  // 正式快照不能像提案一样跳过一条再发布，否则会丢失正式版本。旧正文不安全时整份拒读。
  for (const { memoryId, proposalId, revision, expiresOn, withdrawn, ...entry } of records) {
    candidate(entry, [entry.project])
  }
  const result = { version, records }
  const vecBytes = ctx.vectorBytes || VECTOR_BYTES
  if (meta.vectors && meta.model === ctx.modelVersion && ctx.mode === 'hybrid') {
    const data = read(path.join(dir, 'embeddings.bin'))
    check(digest(data) === meta.vectors && data.length === records.length * vecBytes, '向量快照异常')
    result.vectors = new Map(records.map((r, i) => [r.memoryId, data.subarray(i * vecBytes, (i + 1) * vecBytes)]))
  }
  return result
}
const VECTOR_BYTES = 512 * Float32Array.BYTES_PER_ELEMENT
async function publish(ctx, previous, next) {
  const records = previous.records.filter(r => r.memoryId !== next.memoryId).concat(next)
  const body = JSON.stringify(records)
  const meta = { scope: ctx.scope, agentId: ctx.agentId, parent: previous.version, memories: digest(body) }
  let data
  // 撤回必须能在模型不可用时生效，后续索引按有效条目重建。
  const vecBytes = ctx.vectorBytes || VECTOR_BYTES
  if (ctx.mode === 'hybrid' && !next.withdrawn) {
    const { materialize } = require('./retrieval.cjs')
    data = await materialize(records, { ...ctx, vectors: previous.vectors, changed: next.memoryId })
    check(data.length === records.length * vecBytes, '向量维度异常')
    meta.vectors = digest(data)
    meta.model = ctx.modelVersion
  }
  const manifest = JSON.stringify(meta)
  const version = digest(manifest)
  const dir = folder(ctx.root, 'snapshots', version)
  save(path.join(dir, 'memories.json'), body)
  if (data) save(path.join(dir, 'embeddings.bin'), data)
  save(path.join(dir, 'manifest.json'), manifest)
  syncDir(path.dirname(dir))
  check(pointer(ctx.root) === previous.version, '正式版本已变化，停止发布')
  save(path.join(ctx.root, 'CURRENT'), version)
  return version
}

module.exports = { DAY_MS, MAX_INPUT, NAME, SHA, Invalid, UnsafeContent, check, clock, validDate, digest, text, queryText, candidate,
  identity, folder, read, save, capture, snapshot, publish, VECTOR_BYTES }
