'use strict'

const { parseHttpsUrl, hmacSha256Base64 } = require('./common.cjs')

const meta = {
  type: 'dingtalk',
  name: 'DingTalk (钉钉)',
  region: 'CN',
  requiresCli: false,
  capabilities: ['webhook-notify', 'markdown', 'hmac-sign'],
  requiredFields: ['type', 'name', 'webhookEnv'],
  optionalFields: ['secretEnv', 'enabled'],
  supportsSecret: true,
  defaultWebhookEnv: 'AGENT_MEMORY_DINGTALK_WEBHOOK',
  defaultSecretEnv: 'AGENT_MEMORY_DINGTALK_SECRET',
  urlPattern: 'https://oapi.dingtalk.com/robot/send?access_token=<token>',
  authNote: '钉钉群 → 机器人管理 → 自定义机器人（推荐使用「加签」将 SEC... 密钥存入 secretEnv；也可配合自定义关键词或 IP 白名单）。',
  authNoteEn: 'DingTalk Group → Bot Management → Custom Bot. Enable Sign (SEC...) via secretEnv (or Custom Keyword / IP Allowlist).',
  rateLimit: '20 req/min per bot (exceeding triggers 10 min block)',
}

function validateUrl(raw) {
  const url = parseHttpsUrl(raw)
  const token = url?.searchParams.get('access_token') || ''
  return Boolean(url && url.hostname === 'oapi.dingtalk.com' && url.pathname === '/robot/send' && /^[A-Za-z0-9_-]{2,}$/.test(token))
}

/**
 * 钉钉自定义机器人官方加签算法：
 * 1) timestamp 为毫秒级时间戳（误差 <= 1 小时）
 * 2) HmacSHA256(key = secret, message = `${timestamp}\n${secret}`) -> Base64 -> URL 编码拼接到 query
 */
function signUrl(rawUrl, secret, timestamp = Date.now()) {
  if (!secret) return rawUrl
  const url = new URL(rawUrl)
  const sign = hmacSha256Base64(secret, `${timestamp}\n${secret}`)
  url.searchParams.set('timestamp', String(timestamp))
  url.searchParams.set('sign', sign)
  return url.toString()
}

function buildRequest(rawUrl, message, { secret, timestamp } = {}) {
  const title = message.title || `Agent Memory 每日报告 (${message.day})`
  const lines = [
    `### ${title}`,
    '',
    `> ${message.summary}`,
  ]
  if (message.reportUrl) lines.push('', `- 日报：[查看完整报告](${message.reportUrl})`)
  if (message.reviewUrl) lines.push(`- 审核：[打开审核入口](${message.reviewUrl})`)
  lines.push('', `> scope: \`${message.scope || 'local'}\` · agent: \`${message.agentId || 'default'}\` · ${message.day}`)
  return {
    url: signUrl(rawUrl, secret, timestamp),
    headers: {},
    body: {
      msgtype: 'markdown',
      markdown: { title: title.slice(0, 120), text: lines.join('\n') },
    },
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

module.exports = { meta, validateUrl, signUrl, buildRequest, checkResponse }
