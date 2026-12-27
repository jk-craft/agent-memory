'use strict'

const { createHmac } = require('node:crypto')
const { parseHttpsUrl } = require('./common.cjs')

const FEISHU_HOSTS = new Set(['open.feishu.cn', 'open.larksuite.com'])

const meta = {
  type: 'feishu',
  name: 'Feishu / Lark (飞书)',
  region: 'CN / Global',
  requiresCli: false,
  optionalCli: 'lark-cli',
  capabilities: ['webhook-notify', 'interactive-card', 'hmac-sign', 'review-table-sync', 'docx-report', 'bot-dm'],
  configField: 'feishu',
  requiredFields: ['type', 'name', 'webhookEnv'],
  optionalFields: ['secretEnv', 'enabled'],
  supportsSecret: true,
  defaultWebhookEnv: 'AGENT_MEMORY_FEISHU_WEBHOOK',
  defaultSecretEnv: 'AGENT_MEMORY_FEISHU_SECRET',
  urlPattern: 'https://open.feishu.cn/open-apis/bot/v2/hook/<token> 或 https://open.larksuite.com/open-apis/bot/v2/hook/<token>',
  authNote: '群设置 → 群机器人 → 自定义机器人获取 Webhook；可选开启「签名校验」，密钥填入 secretEnv。',
  authNoteEn: 'Group Settings → Bots → Custom Bot webhook (open.feishu.cn or open.larksuite.com). Optional Signature Verification secret via secretEnv.',
  rateLimit: '100 req/min (burst 5 req/s)',
}

function validateUrl(raw) {
  const url = parseHttpsUrl(raw)
  return Boolean(url && FEISHU_HOSTS.has(url.hostname) && /^\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9_-]{8,}$/.test(url.pathname))
}

/**
 * 飞书 / Lark 自定义机器人官方签名算法：
 * 1) timestamp 为秒级 Unix 时间戳字符串（与服务端误差须 <= 1 小时）
 * 2) stringToSign = `${timestamp}\n${secret}` 作为 HMAC-SHA256 的 key，对空串计算后 Base64
 */
function signPayload(secret, timestampSec = Math.floor(Date.now() / 1000)) {
  const timestamp = String(timestampSec)
  const key = `${timestamp}\n${secret}`
  const sign = createHmac('sha256', key).update('').digest('base64')
  return { timestamp, sign }
}

function buildRequest(url, message, { secret, timestamp } = {}) {
  const title = message.title || `Agent Memory 每日报告 (${message.day})`
  const elements = [
    {
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: message.summary,
      },
    },
  ]

  const actions = []
  if (message.reportUrl) {
    actions.push({
      tag: 'button',
      text: { tag: 'plain_text', content: '查看日报' },
      type: 'primary',
      url: message.reportUrl,
    })
  }
  if (message.reviewUrl) {
    actions.push({
      tag: 'button',
      text: { tag: 'plain_text', content: '打开审核队列' },
      type: 'default',
      url: message.reviewUrl,
    })
  }
  if (actions.length) {
    elements.push({ tag: 'action', actions })
  }

  elements.push({
    tag: 'note',
    elements: [
      {
        tag: 'plain_text',
        content: `scope: ${message.scope || 'local'} · agent: ${message.agentId || 'default'} · ${message.day}`,
      },
    ],
  })

  const body = {
    msg_type: 'interactive',
    card: {
      config: { wide_screen_mode: true, enable_forward: true },
      header: {
        template: 'blue',
        title: { tag: 'plain_text', content: title.slice(0, 120) },
      },
      elements,
    },
  }

  if (secret) {
    const tsSec = timestamp !== undefined
      ? (timestamp > 1e12 ? Math.floor(timestamp / 1000) : Math.floor(timestamp))
      : Math.floor(Date.now() / 1000)
    const sig = signPayload(secret, tsSec)
    body.timestamp = sig.timestamp
    body.sign = sig.sign
  }

  return { url, headers: {}, body }
}

function checkResponse(res) {
  if (!res.ok) return false
  try {
    const data = JSON.parse(res.text)
    if (data.code !== undefined) return data.code === 0
    if (data.StatusCode !== undefined) return data.StatusCode === 0
    return false
  } catch {
    return false
  }
}

module.exports = { meta, validateUrl, signPayload, buildRequest, checkResponse }
