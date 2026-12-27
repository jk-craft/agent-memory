'use strict'

const { createHmac } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ENV_NAME = /^[A-Z][A-Z0-9_]{1,63}$/
const CONNECTOR_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/
const SUMMARY_LIMIT = 400
const UNSAFE = /[\p{C}\p{Zl}\p{Zp}`]|\d{8,}|password|cookie|bearer|secret|token|api[_-]?key|密码|口令|密钥/iu
const SENT = 'sent\n'
const TIMEOUT_MS = 15000

const PRIVATE_HOST = /^(?:localhost|127(?:\.\d+){3}|0\.0\.0\.0|10(?:\.\d+){3}|192\.168(?:\.\d+){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d+){2}|169\.254(?:\.\d+){2}|\[?(?:::1|f[cd][0-9a-f]{2}:.*|fe80:.*)\]?|.*\.local|.*\.internal)$/i

/** 按 UTF-8 字节长度安全截断，避免中文字符截断乱码（如企业微信 4096 字节硬限制）。 */
function truncateUtf8(str, maxBytes, suffix = '…') {
  const text = String(str ?? '')
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text
  const suffixBytes = Buffer.byteLength(suffix, 'utf8')
  const budget = Math.max(0, maxBytes - suffixBytes)
  let bytes = 0
  let out = ''
  for (const ch of text) {
    const chBytes = Buffer.byteLength(ch, 'utf8')
    if (bytes + chBytes > budget) break
    out += ch
    bytes += chBytes
  }
  return out + suffix
}

function validPlainText(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= SUMMARY_LIMIT && !UNSAFE.test(value)
}

function validDay(day) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(day).toISOString().slice(0, 10) === day
}

function parseHttpsUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 2048) return null
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'https:' || url.username || url.password) return null
    if (!url.hostname || PRIVATE_HOST.test(url.hostname)) return null
    return url
  } catch {
    return null
  }
}

function validOptionalUrl(raw) {
  if (raw === undefined || raw === null || raw === '') return true
  return parseHttpsUrl(raw) !== null
}

function hmacSha256Base64(secret, payload) {
  return createHmac('sha256', secret).update(payload).digest('base64')
}

function hmacSha256Hex(secret, payload) {
  return createHmac('sha256', secret).update(payload).digest('hex')
}

function statusFile(stateDir, day, name) {
  return path.join(stateDir, `${day}.${name}.status`)
}

function previousStatus(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || stat.size !== SENT.length) return 'unknown'
  return fs.readFileSync(file, 'utf8') === SENT ? 'already_sent' : 'unknown'
}

function reserveStatus(file, stateDir) {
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

function markSent(file) {
  fs.writeFileSync(file, SENT, { flag: fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW || 0), flush: true })
}

async function defaultTransport(url, { method = 'POST', headers = {}, body } = {}) {
  const response = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const text = await response.text()
  return { ok: response.ok, status: response.status, text }
}

function formatLines({ title, day, summary, reportUrl, reviewUrl }) {
  const lines = [title || `Agent Memory Daily Report (${day})`, summary]
  if (reportUrl) lines.push(`Report: ${reportUrl}`)
  if (reviewUrl) lines.push(`Review: ${reviewUrl}`)
  return lines
}

module.exports = {
  ENV_NAME,
  CONNECTOR_NAME,
  validPlainText,
  validDay,
  parseHttpsUrl,
  validOptionalUrl,
  truncateUtf8,
  hmacSha256Base64,
  hmacSha256Hex,
  statusFile,
  previousStatus,
  reserveStatus,
  markSent,
  defaultTransport,
  formatLines,
}
