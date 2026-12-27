'use strict'

const { parseHttpsUrl, formatLines } = require('./common.cjs')

const SLACK_HOSTS = new Set(['hooks.slack.com', 'hooks.gov.slack.com'])

const meta = {
  type: 'slack',
  name: 'Slack',
  region: 'Global',
  requiresCli: false,
  capabilities: ['webhook-notify', 'block-kit'],
  requiredFields: ['type', 'name', 'webhookEnv'],
  optionalFields: ['enabled'],
  supportsSecret: false,
  defaultWebhookEnv: 'AGENT_MEMORY_SLACK_WEBHOOK',
  urlPattern: 'https://hooks.slack.com/services/T.../B.../<token>',
  authNote: '在 Slack App 启用 Incoming Webhooks 后绑定频道即可获取 URL（URL 本身即密钥，无额外加签密钥；成功返回纯文本 ok）。',
  authNoteEn: 'Enable Incoming Webhooks in your Slack App and bind to a channel. No separate signing secret; returns HTTP 200 plain text "ok".',
  rateLimit: '1 req/sec sustained',
}

function validateUrl(raw) {
  const url = parseHttpsUrl(raw)
  return Boolean(url && SLACK_HOSTS.has(url.hostname) && /^\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9_-]{8,}$/.test(url.pathname))
}

function buildRequest(url, message) {
  const title = message.title || `Agent Memory Daily Report (${message.day})`
  const blocks = [
    { type: 'header', text: { type: 'plain_text', text: title.slice(0, 150), emoji: true } },
    { type: 'section', text: { type: 'mrkdwn', text: message.summary.slice(0, 3000) } },
  ]
  const buttons = []
  if (message.reportUrl) {
    buttons.push({
      type: 'button',
      text: { type: 'plain_text', text: 'View Report', emoji: true },
      style: 'primary',
      url: message.reportUrl,
    })
  }
  if (message.reviewUrl) {
    buttons.push({
      type: 'button',
      text: { type: 'plain_text', text: 'Open Review Queue', emoji: true },
      url: message.reviewUrl,
    })
  }
  if (buttons.length) {
    blocks.push({ type: 'actions', elements: buttons })
  }
  blocks.push({
    type: 'context',
    elements: [
      { type: 'mrkdwn', text: `scope: \`${message.scope || 'local'}\` · agent: \`${message.agentId || 'default'}\` · ${message.day}` },
    ],
  })
  return {
    url,
    headers: {},
    body: { text: formatLines(message).join('\n'), blocks },
  }
}

function checkResponse(res) {
  if (!res.ok) return false
  if (typeof res.text === 'string' && res.text.trim().length > 0) {
    return res.text.trim() === 'ok'
  }
  return true
}

module.exports = { meta, validateUrl, buildRequest, checkResponse }
