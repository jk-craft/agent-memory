'use strict'

const { parseHttpsUrl } = require('./common.cjs')

const meta = {
  type: 'teams',
  name: 'Microsoft Teams',
  region: 'Global',
  requiresCli: false,
  capabilities: ['webhook-notify', 'adaptive-card', 'power-automate-workflows'],
  requiredFields: ['type', 'name', 'webhookEnv'],
  optionalFields: ['enabled'],
  supportsSecret: false,
  defaultWebhookEnv: 'AGENT_MEMORY_TEAMS_WEBHOOK',
  urlPattern: 'https://<env>.api.powerplatform.com/... 或 https://prod-xx.<region>.logic.azure.com/workflows/...',
  authNote: '微软已于 2026 年 5 月正式下线旧版 Office 365 Connector；请在 Teams 频道 → Workflows 中选择「Post to a channel when a webhook request is received」获取 Power Automate URL（使用 Adaptive Card，返回 HTTP 202）。',
  authNoteEn: 'Legacy Office 365 Connectors retired May 2026. Use Teams Channel → Workflows ("Post to a channel when a webhook request is received") Power Automate URL (Adaptive Card, HTTP 202 Accepted).',
  rateLimit: 'Power Platform workflow tier limits',
}

const TEAMS_HOST = /\.(?:api\.powerplatform\.com|logic\.azure\.com|webhook\.office\.com)$/i

function validateUrl(raw) {
  const url = parseHttpsUrl(raw)
  return Boolean(url && TEAMS_HOST.test(url.hostname) && url.pathname.length > 1)
}

function buildRequest(url, message) {
  const title = message.title || `Agent Memory Daily Report (${message.day})`
  const body = [
    { type: 'TextBlock', size: 'Medium', weight: 'Bolder', text: title, wrap: true },
    { type: 'TextBlock', text: message.summary, wrap: true },
    {
      type: 'TextBlock',
      size: 'Small',
      isSubtle: true,
      text: `scope: ${message.scope || 'local'} · agent: ${message.agentId || 'default'} · ${message.day}`,
      wrap: true,
    },
  ]
  const actions = []
  if (message.reportUrl) actions.push({ type: 'Action.OpenUrl', title: 'View Report', url: message.reportUrl })
  if (message.reviewUrl) actions.push({ type: 'Action.OpenUrl', title: 'Open Review Queue', url: message.reviewUrl })
  const card = {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard',
    version: '1.4',
    msteams: { width: 'Full' },
    body,
    ...(actions.length ? { actions } : {}),
  }
  return {
    url,
    headers: {},
    body: {
      type: 'message',
      attachments: [{
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: card,
      }],
    },
  }
}

function checkResponse(res) {
  if (!res.ok) return false
  return res.status === undefined || res.status === 200 || res.status === 202
}

module.exports = { meta, validateUrl, buildRequest, checkResponse }
