'use strict'

const { parseHttpsUrl } = require('./common.cjs')

const DISCORD_HOSTS = new Set(['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com'])

const meta = {
  type: 'discord',
  name: 'Discord',
  region: 'Global',
  requiresCli: false,
  capabilities: ['webhook-notify', 'embeds'],
  requiredFields: ['type', 'name', 'webhookEnv'],
  optionalFields: ['enabled'],
  supportsSecret: false,
  defaultWebhookEnv: 'AGENT_MEMORY_DISCORD_WEBHOOK',
  urlPattern: 'https://discord.com/api/webhooks/<id>/<token>',
  authNote: '频道设置 → 整合 → Webhook → 复制 Webhook URL（可选拼接 ?thread_id=... 推送至子区；成功返回 HTTP 204 No Content）。',
  authNoteEn: 'Channel Settings → Integrations → Webhooks → Copy URL (supports ?thread_id=...; returns HTTP 204 No Content on success).',
  rateLimit: '5 req / 2 sec per webhook (dynamic rate-limit headers)',
}

function validateUrl(raw) {
  const url = parseHttpsUrl(raw)
  return Boolean(url && DISCORD_HOSTS.has(url.hostname) &&
    /^\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{10,}$/.test(url.pathname))
}

function buildRequest(url, message) {
  const title = (message.title || `Agent Memory Daily Report (${message.day})`).slice(0, 256)
  const fields = []
  if (message.reportUrl) fields.push({ name: 'Report', value: `[Open Report](${message.reportUrl})`, inline: true })
  if (message.reviewUrl) fields.push({ name: 'Review', value: `[Open Review Queue](${message.reviewUrl})`, inline: true })
  return {
    url,
    headers: {},
    body: {
      embeds: [{
        title,
        description: message.summary.slice(0, 4096),
        color: 0x10b981,
        ...(message.reportUrl ? { url: message.reportUrl } : {}),
        ...(fields.length ? { fields } : {}),
        footer: { text: `scope: ${message.scope || 'local'} · agent: ${message.agentId || 'default'} · ${message.day}` },
      }],
    },
  }
}

function checkResponse(res) {
  if (!res.ok) return false
  return res.status === undefined || res.status === 204 || res.status === 200
}

module.exports = { meta, validateUrl, buildRequest, checkResponse }
