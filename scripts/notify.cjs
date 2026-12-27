'use strict'

const childProcess = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { isDeepStrictEqual } = require('node:util')

const TIMEOUT_MS = 30000
const MAX_OUTPUT = 64 * 1024
const SUMMARY_LIMIT = 240
const HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const TOKEN = /^[A-Za-z0-9_-]{1,128}$/
const AGENT_ID = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/
const UNSAFE = /[\p{C}\p{Zl}\p{Zp}<>@`/\\]|\.[a-z]|\d{8,}|password|cookie|bearer|secret|token|api[_-]?key|密码|口令|密钥/iu
const MESSAGES = '/open-apis/im/v1/messages'
const SENT = 'sent\n'
const TEXT_FIELDS = ['proposalId', 'memoryId', 'proposalDigest', '候选事实', '证据', '我的补充', '生效状态']
const DECISIONS = ['采纳', '修改', '拒绝', '暂缓']

function plainText(value) {
  return typeof value === 'string' && value.trim() && value.length <= SUMMARY_LIMIT && !UNSAFE.test(value)
}

/** 初始化与发送使用相同的飞书字段校验，不接受额外凭据。 */
function validateFeishu(feishu) {
  const { appId, appName, recipientOpenId, recipientChatId, domain, reportFolderToken, reviewBaseToken, reviewTableId } = feishu
  const keys = ['appId', 'appName', 'recipientOpenId', 'recipientChatId', 'domain', 'reportFolderToken', 'reviewBaseToken', 'reviewTableId']
  if (Object.keys(feishu).length !== keys.length || !keys.every(key => Object.hasOwn(feishu, key))) throw new Error()
  if (!plainText(appName) || typeof domain !== 'string' || !HOST.test(domain)) throw new Error()
  const ids = [appId, recipientOpenId, recipientChatId, reportFolderToken, reviewBaseToken, reviewTableId]
  if (!ids.every(id => typeof id === 'string' && TOKEN.test(id))) throw new Error()
  if (!/^cli_\w+$/.test(appId) || !/^ou_\w+$/.test(recipientOpenId) || !/^oc_\w+$/.test(recipientChatId)) throw new Error()
  if (!/^tbl\w+$/.test(reviewTableId)) throw new Error()
}

function prepare(input, { stateDir, agentId, feishu }) {
  validateFeishu(feishu)
  const { day, summary, reportUrl } = input
  const { appId, appName, recipientOpenId, recipientChatId, domain, reviewBaseToken, reviewTableId } = feishu
  const fields = ['day', 'summary', 'reportUrl']
  if (Object.keys(input).length !== fields.length || !fields.every(key => Object.hasOwn(input, key))) throw new Error()
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || new Date(day).toISOString().slice(0, 10) !== day) throw new Error()
  if (!plainText(summary)) throw new Error()
  const prefix = `https://${domain}/docx/`
  if (typeof reportUrl !== 'string' || !reportUrl.startsWith(prefix) || !TOKEN.test(reportUrl.slice(prefix.length))) throw new Error()
  if (!['string', 'number'].includes(typeof agentId) || !AGENT_ID.test(String(agentId))) throw new Error()
  if (!path.isAbsolute(stateDir) || stateDir === path.parse(stateDir).root || !fs.lstatSync(stateDir).isDirectory()) throw new Error()

  const reviewUrl = `https://${domain}/base/${reviewBaseToken}?table=${reviewTableId}`
  const text = `【${appName}】${day}｜Agent 每日记忆进化报告\n${summary}\n日报：${reportUrl}\n审核：${reviewUrl}`
  const key = createHash('sha256').update(`${appId}:${agentId}:${day}`).digest('hex').slice(0, 40)
  return { day, stateDir, file: path.join(stateDir, `${day}.status`), appId, recipientOpenId, recipientChatId, text, key }
}

/** 正文走 stdin；Base 可指定私有 cwd 读取相对 @文件。仅返回解析后的 JSON，限制 stdout 字节数。 */
function lark(args, input, { cwd, maxOutput = MAX_OUTPUT } = {}) {
  return new Promise((resolve, reject) => {
    if (!Number.isSafeInteger(maxOutput) || maxOutput <= 0) return reject(new Error())
    const child = childProcess.spawn('lark-cli', args, {
      cwd, shell: false, stdio: ['pipe', 'pipe', 'ignore'], timeout: TIMEOUT_MS, killSignal: 'SIGKILL',
      env: { ...process.env, LARKSUITE_CLI_NO_UPDATE_NOTIFIER: '1', LARKSUITE_CLI_NO_SKILLS_NOTIFIER: '1' },
    })
    let output = ''
    let bytes = 0
    child.once('error', reject)
    child.stdin.once('error', reject)
    child.stdout.once('error', reject)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => {
      bytes += Buffer.byteLength(chunk)
      if (bytes > maxOutput) {
        child.kill('SIGKILL')
        reject(new Error())
        return
      }
      output += chunk
    })
    child.once('close', code => {
      if (code !== 0) return reject(new Error())
      try {
        resolve(JSON.parse(output))
      } catch {
        reject(new Error())
      }
    })
    child.stdin.end(input)
  })
}

// 宿主环境注入的应用没有命名 profile，不能把缺失身份当成可用的默认账号。
async function botArgs(appId) {
  const injected = process.env.LARKSUITE_CLI_APP_ID
  if (injected !== undefined && injected !== appId) throw new Error()
  const args = ['--as', 'bot']
  const bot = await lark(['whoami', ...args])
  if (bot.identity !== 'bot' || bot.available !== true || bot.appId !== appId) throw new Error()
  if (bot.error || (Object.hasOwn(bot, 'ok') && bot.ok !== true)) throw new Error()
  if (bot.profile === '' && injected === appId && bot.tokenStatus === 'ready') return args
  if (typeof bot.profile !== 'string' || !bot.profile.trim()) throw new Error()
  return [...args, '--profile', bot.profile]
}

// Base 的列表可能用资源名或 items 包装；不接受冲突的列表或表标识。
function baseList(data, key) {
  if (Object.hasOwn(data, key) && Object.hasOwn(data, 'items')) throw new Error()
  const items = Object.hasOwn(data, key) ? data[key] : data.items
  if (!Array.isArray(items)) throw new Error()
  return items
}

function reviewFields(fields) {
  const byName = new Map()
  for (const field of fields) {
    if (typeof field?.name !== 'string' || !field.name || byName.has(field.name)) return false
    byName.set(field.name, field)
  }
  if (!TEXT_FIELDS.every(name => byName.get(name)?.type === 'text')) return false
  if (byName.get('baseRevision')?.type !== 'number') return false
  const decision = byName.get('我的决策')
  if (decision?.type !== 'select' || Object.hasOwn(decision, 'dynamic_options_source') || !Array.isArray(decision.options)) return false
  if (Object.hasOwn(decision, 'multiple') && decision.multiple !== false) return false
  const names = decision.options.map(option => option?.name)
  return names.length === DECISIONS.length && DECISIONS.every(name => names.includes(name))
}

// 默认 ndjson 会写文件；只在内存中检查一列、至多一行的 JSON 矩阵。
function recordAccess(records) {
  if (!Array.isArray(records.data) || records.data.length > 1) return false
  if (!Array.isArray(records.record_id_list) || records.record_id_list.length !== records.data.length) return false
  if (records.record_id_list.some(id => typeof id !== 'string' || !id)) return false
  if (!Array.isArray(records.fields) || records.fields.length !== 1 || records.fields[0] !== 'proposalId') return false
  if (Object.hasOwn(records, 'ignored_fields') && (!Array.isArray(records.ignored_fields) || records.ignored_fields.length)) return false
  return records.data.every(row => Array.isArray(row) && row.length === 1)
}

/** 供 doctor --full 串行只读探测。首次失败即停，只返回已通过的阶段，不回传 CLI 数据或错误。 */
async function inspectFeishu(feishu) {
  const result = { ok: false, config: false, bot: false, folder: false, table: false, fields: false, records: false }
  try {
    validateFeishu(feishu)
    result.config = true
    const { appId, reportFolderToken, reviewBaseToken, reviewTableId } = feishu
    const identity = await botArgs(appId)
    result.bot = true
    async function list(args) {
      const reply = await lark([...args, ...identity, '--format', 'json'])
      if (reply.ok !== true || reply.identity !== 'bot' || reply.error) throw new Error()
      return reply.data
    }

    const folder = await list(['drive', 'files', 'list', '--folder-token', reportFolderToken, '--page-size', '1'])
    if (!Array.isArray(folder.files) || folder.files.length > 1) return result
    if (folder.files.some(file => typeof file?.token !== 'string' || !file.token)) return result
    if (folder.files.some(file => Object.hasOwn(file, 'parent_token') && file.parent_token !== reportFolderToken)) return result
    result.folder = true

    const base = ['--base-token', reviewBaseToken]
    const table = [...base, '--table-id', reviewTableId]
    const tables = baseList(await list(['base', '+table-list', ...base]), 'tables')
    const ids = tables.map(item => {
      if (Object.hasOwn(item, 'id') && Object.hasOwn(item, 'table_id') && item.id !== item.table_id) throw new Error()
      return Object.hasOwn(item, 'id') ? item.id : item.table_id
    })
    if (!ids.every(id => typeof id === 'string' && /^tbl\w+$/.test(id))) return result
    if (ids.filter(id => id === reviewTableId).length !== 1) return result
    result.table = true
    const fields = baseList(await list(['base', '+field-list', ...table]), 'fields')
    if (!reviewFields(fields)) return result
    result.fields = true

    const records = await list(['base', '+record-list', ...table, '--field-id', 'proposalId', '--limit', '1'])
    result.records = recordAccess(records)
    result.ok = result.records
  } catch {
    return result
  }
  return result
}

function previous(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || stat.size !== SENT.length) return 'unknown'
  return fs.readFileSync(file, 'utf8') === SENT ? 'already_sent' : 'unknown'
}

// 先持久化独占占位。进程中断、并发、写回失败都不得把“可能已发”恢复为“未发”。
function reserve({ file, stateDir }) {
  if (process.platform === 'win32') {
    fs.writeFileSync(file, '', { flag: 'wx', mode: 0o600, flush: true })
    return
  }
  const dir = fs.openSync(stateDir, 'r')
  try {
    fs.writeFileSync(file, '', { flag: 'wx', mode: 0o600, flush: true })
    fs.fsyncSync(dir)
  } finally {
    fs.closeSync(dir)
  }
}

async function messageApi(args, { input, dryRun = false } = {}) {
  const reply = await lark(dryRun ? [...args, '--dry-run'] : args, input)
  if (reply.ok !== true || reply.identity !== 'bot' || reply.error) throw new Error()
  if ((Object.hasOwn(reply, 'dry_run') ? reply.dry_run : false) !== dryRun) throw new Error()
  return reply.data
}

// 1.0.93 的 IM 快捷命令把 --text - 当作字面量。用同一份 API 请求预览和发送，再按 ID 回读原文。
async function sendVerified(job, identity) {
  const params = { receive_id_type: 'open_id' }
  const body = { receive_id: job.recipientOpenId, msg_type: 'text', content: JSON.stringify({ text: job.text }), uuid: job.key }
  const input = JSON.stringify(body)
  const post = ['api', 'POST', MESSAGES, '--params', JSON.stringify(params), '--data', '-', ...identity, '--format', 'json']
  const preview = await messageApi(post, { input, dryRun: true })
  if (preview.context && preview.context.app_id !== job.appId) throw new Error()
  if (!isDeepStrictEqual(preview.api, [{ method: 'POST', url: MESSAGES, params, body }])) throw new Error()

  const receipt = await messageApi(post, { input })
  const id = receipt.message_id
  if (receipt.chat_id !== job.recipientChatId || typeof id !== 'string' || !/^om_\w+$/.test(id)) throw new Error()
  const { items } = await messageApi(['api', 'GET', `${MESSAGES}/${id}`, ...identity, '--format', 'json'])
  if (!Array.isArray(items) || items.length !== 1) throw new Error()
  const [message] = items
  if (message.message_id !== id || message.chat_id !== job.recipientChatId || message.msg_type !== 'text') throw new Error()
  if (message.deleted || typeof message.body?.content !== 'string') throw new Error()
  if (JSON.parse(message.body.content).text !== job.text) throw new Error()
}

/** 仅供已授权的日报流程调用。options 中的通知目标须已独立核验，返回值不含收件人、正文、链接或消息 ID。 */
async function notify(input, options) {
  let job
  let identity
  try {
    job = prepare(input, options)
    const status = previous(job.file)
    if (status) return { day: job.day, status }
  } catch {
    throw new Error('通知参数、配置或状态目录无效')
  }
  try {
    identity = await botArgs(job.appId)
  } catch {
    throw new Error('飞书机器人身份核验失败，未发送')
  }

  const { day, file } = job
  try {
    reserve(job)
  } catch (error) {
    if (error.code === 'EEXIST') return { day, status: 'unknown' }
    throw new Error('通知状态无法持久化，未发送')
  }
  try {
    await sendVerified(job, identity)
    fs.writeFileSync(file, SENT, { flag: fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW || 0), flush: true })
    return { day, status: 'sent' }
  } catch {
    return { day, status: 'unknown' }
  }
}

module.exports = { inspectFeishu, notify, validateFeishu, lark, botArgs, reviewFields, baseList }
