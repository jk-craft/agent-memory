'use strict'

const { parseHttpsUrl, truncateUtf8 } = require('./common.cjs')

const MAX_MARKDOWN_BYTES = 4096

const meta = {
  type: 'wecom',
  name: 'WeCom (企业微信)',
  region: 'CN',
  requiresCli: false,
  capabilities: ['webhook-notify', 'markdown'],
  requiredFields: ['type', 'name', 'webhookEnv'],
  optionalFields: ['enabled'],
  supportsSecret: false,
  defaultWebhookEnv: 'AGENT_MEMORY_WECOM_WEBHOOK',
  urlPattern: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=<key>',
  authNote: '企业微信群 → 添加群机器人复制 Webhook（鉴权靠 key 参数，无独立加签密钥；单条 Markdown 上限 4096 UTF-8 字节）。',
  authNoteEn: 'WeCom Group → Add Group Bot to get Webhook URL (authenticated by key param; no signing secret; 4096 UTF-8 byte limit).',
  rateLimit: '20 req/min per bot',
}

function validateUrl(raw) {
  const url = parseHttpsUrl(raw)
  const key = url?.searchParams.get('key') || ''
  return Boolean(url && url.hostname === 'qyapi.weixin.qq.com' && url.pathname === '/cgi-bin/webhook/send' && /^[A-Za-z0-9_-]{2,}$/.test(key))
}

function buildRequest(url, message) {
  const title = message.title || `Agent Memory 每日报告 (${message.day})`
  const lines = [
    `### ${title}`,
    `> ${message.summary}`,
  ]
  if (message.reportUrl) lines.push(`- 日报：[查看完整报告](${message.reportUrl})`)
  if (message.reviewUrl) lines.push(`- 审核：[打开审核入口](${message.reviewUrl})`)
  lines.push(`<font color="comment">scope: ${message.scope || 'local'} · agent: ${message.agentId || 'default'} · ${message.day}</font>`)
  const content = truncateUtf8(lines.join('\n'), MAX_MARKDOWN_BYTES - 96)
  return {
    url,
    headers: {},
    body: { msgtype: 'markdown', markdown: { content } },
  }
}

function checkResponse(res) {
  if (!res.ok) return false
  try {
    const data = JSON.parse(res.text)
    return data.errcode === 0
  } catch {
    return false
  }
}

module.exports = { meta, validateUrl, buildRequest, checkResponse }
