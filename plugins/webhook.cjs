'use strict'

const { parseHttpsUrl, hmacSha256Hex } = require('./common.cjs')

const meta = {
  type: 'webhook',
  name: 'Generic HTTPS Webhook (n8n / Zapier / Make / Mattermost / Custom)',
  region: 'Global',
  requiresCli: false,
  capabilities: ['webhook-notify', 'hmac-sign'],
  requiredFields: ['type', 'name', 'webhookEnv'],
  optionalFields: ['secretEnv', 'enabled'],
  supportsSecret: true,
  defaultWebhookEnv: 'AGENT_MEMORY_CUSTOM_WEBHOOK',
  defaultSecretEnv: 'AGENT_MEMORY_CUSTOM_SECRET',
  urlPattern: 'https://<your-public-host>/webhook',
  authNote: '仅允许公网 HTTPS（自动拦截内网/回环 SSRF）。若配置 secretEnv，将在请求头附带 X-Agent-Memory-Signature-256（sha256=hex）与 X-Agent-Memory-Timestamp。',
  authNoteEn: 'Public HTTPS only (SSRF protected). Optional secretEnv adds X-Agent-Memory-Signature-256 (sha256=<hex>) and X-Agent-Memory-Timestamp headers.',
  rateLimit: 'Defined by receiver',
}

function validateUrl(raw) {
  return parseHttpsUrl(raw) !== null
}

function buildRequest(url, message, { secret, timestamp = Date.now() } = {}) {
  const payload = {
    event: 'agent_memory.daily_report',
    day: message.day,
    scope: message.scope,
    agentId: message.agentId,
    title: message.title || `Agent Memory Daily Report (${message.day})`,
    summary: message.summary,
    ...(message.reportUrl ? { reportUrl: message.reportUrl } : {}),
    ...(message.reviewUrl ? { reviewUrl: message.reviewUrl } : {}),
  }
  const serialized = JSON.stringify(payload)
  const headers = { 'x-agent-memory-event': payload.event, 'x-agent-memory-timestamp': String(timestamp) }
  if (secret) {
    headers['x-agent-memory-signature-256'] = `sha256=${hmacSha256Hex(secret, `${timestamp}.${serialized}`)}`
  }
  return { url, headers, body: serialized }
}

function checkResponse(res) {
  return Boolean(res.ok)
}

module.exports = { meta, validateUrl, buildRequest, checkResponse }
