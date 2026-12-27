'use strict'

const { check } = require('../scripts/storage.cjs')
const {
  ENV_NAME,
  CONNECTOR_NAME,
  validPlainText,
  validDay,
  validOptionalUrl,
  statusFile,
  previousStatus,
  reserveStatus,
  markSent,
  defaultTransport,
} = require('./common.cjs')

const feishu = require('./feishu.cjs')
const wecom = require('./wecom.cjs')
const dingtalk = require('./dingtalk.cjs')
const slack = require('./slack.cjs')
const teams = require('./teams.cjs')
const discord = require('./discord.cjs')
const webhook = require('./webhook.cjs')

const WEBHOOK_PLUGINS = { feishu, wecom, dingtalk, slack, teams, discord, webhook }
const ALL_PLUGINS = { ...WEBHOOK_PLUGINS }

function listPlugins(ctx = null) {
  const configuredConnectors = Array.isArray(ctx?.connectors) ? ctx.connectors : []
  return Object.values(ALL_PLUGINS).map(({ meta }) => {
    const connectorEnabled = configuredConnectors.some(item => item.type === meta.type && item.enabled !== false)
    const enabled = meta.type === 'feishu'
      ? Boolean(ctx?.feishu) || connectorEnabled
      : connectorEnabled
    return { ...meta, enabled }
  })
}

/**
 * Validate optional `connectors` array in config.json.
 * Secrets/URLs are never persisted in config.json; only env var names are stored.
 */
function validateConnectors(connectors) {
  check(Array.isArray(connectors) && connectors.length <= 16, 'connectors 须为数组且不超过 16 项')
  const names = new Set()
  for (const item of connectors) {
    check(item && typeof item === 'object' && !Array.isArray(item), '插件配置项须为对象')
    const plugin = WEBHOOK_PLUGINS[item.type]
    check(plugin, '不支持的插件类型，可选：feishu、wecom、dingtalk、slack、teams、discord、webhook')
    const allowed = new Set([...plugin.meta.requiredFields, ...(plugin.meta.optionalFields || [])])
    check(Object.keys(item).every(key => allowed.has(key)), '插件配置包含不支持的字段')
    check(typeof item.name === 'string' && CONNECTOR_NAME.test(item.name) && !names.has(item.name), '插件名称无效或重复')
    names.add(item.name)
    check(typeof item.webhookEnv === 'string' && ENV_NAME.test(item.webhookEnv), 'webhookEnv 须为合法环境变量名（不得直接存密钥/URL）')
    if (item.secretEnv !== undefined) {
      check(typeof item.secretEnv === 'string' && ENV_NAME.test(item.secretEnv), 'secretEnv 须为合法环境变量名（不得直接存密钥）')
    }
    if (item.enabled !== undefined) {
      check(typeof item.enabled === 'boolean', 'enabled 须为布尔值')
    }
  }
}

/** Read-only check for `doctor --full` (does not send HTTP requests or echo URLs). */
function inspectConnectors(connectors, env = process.env) {
  const items = []
  let ok = true
  for (const item of connectors) {
    if (item.enabled === false) {
      items.push({ name: item.name, type: item.type, enabled: false, ok: true, webhookReady: null, secretReady: null, reason: 'disabled' })
      continue
    }
    const plugin = WEBHOOK_PLUGINS[item.type]
    const rawUrl = env[item.webhookEnv]
    const hasWebhookEnv = Boolean(typeof rawUrl === 'string' && rawUrl.trim())
    const webhookReady = Boolean(plugin && plugin.validateUrl(rawUrl))
    const secretReady = item.secretEnv ? Boolean(typeof env[item.secretEnv] === 'string' && env[item.secretEnv].trim()) : null
    const itemOk = webhookReady && (secretReady === null || secretReady)
    let reason = 'ok'
    if (!hasWebhookEnv) reason = 'missing_webhook_env'
    else if (!webhookReady) reason = 'invalid_webhook_url'
    else if (secretReady === false) reason = 'missing_secret_env'
    if (!itemOk) ok = false
    items.push({ name: item.name, type: item.type, enabled: true, ok: itemOk, webhookReady, secretReady, reason })
  }
  return { ok, items }
}

function validateNotifyInput(input) {
  check(input && typeof input === 'object' && !Array.isArray(input), '通知输入须为对象')
  const allowed = new Set(['day', 'summary', 'title', 'reportUrl', 'reviewUrl', 'connectors'])
  check(Object.keys(input).every(key => allowed.has(key)), '通知输入包含不支持的字段')
  check(validDay(input.day), '日期无效')
  check(validPlainText(input.summary), '摘要无效或包含敏感内容')
  if (input.title !== undefined) check(validPlainText(input.title), '标题无效或包含敏感内容')
  check(validOptionalUrl(input.reportUrl), 'reportUrl 须为公网 HTTPS 地址')
  check(validOptionalUrl(input.reviewUrl), 'reviewUrl 须为公网 HTTPS 地址')
  if (input.connectors !== undefined) {
    check(Array.isArray(input.connectors) && input.connectors.every(n => typeof n === 'string' && CONNECTOR_NAME.test(n)), 'connectors 筛选无效')
  }
}

async function notifyConnectors(input, ctx, { transport = defaultTransport, env = process.env, dryRun = false } = {}) {
  validateNotifyInput(input)
  const configured = Array.isArray(ctx.connectors) ? ctx.connectors : []
  validateConnectors(configured)
  const targets = configured.filter(item => {
    if (item.enabled === false) return false
    if (input.connectors) return input.connectors.includes(item.name)
    return true
  })
  check(targets.length > 0, '未找到已启用的通知插件')

  const results = []
  for (const item of targets) {
    const plugin = WEBHOOK_PLUGINS[item.type]
    const rawUrl = env[item.webhookEnv]
    const secret = item.secretEnv ? env[item.secretEnv] : undefined
    if (!plugin.validateUrl(rawUrl) || (item.secretEnv && (!secret || !secret.trim()))) {
      results.push({ name: item.name, type: item.type, day: input.day, status: 'misconfigured' })
      continue
    }
    const file = statusFile(ctx.stateDir, input.day, item.name)
    const prev = previousStatus(file)
    if (prev) {
      results.push({ name: item.name, type: item.type, day: input.day, status: prev })
      continue
    }
    const message = {
      day: input.day,
      scope: ctx.scope,
      agentId: ctx.agentId,
      title: input.title,
      summary: input.summary,
      reportUrl: input.reportUrl,
      reviewUrl: input.reviewUrl,
    }
    const req = plugin.buildRequest(rawUrl, message, { secret })
    if (dryRun) {
      let host = ''
      try { host = new URL(req.url).hostname } catch {}
      let payload = req.body
      if (typeof payload === 'string') {
        try { payload = JSON.parse(payload) } catch {}
      }
      if (payload && typeof payload === 'object' && Object.hasOwn(payload, 'sign')) {
        payload = { ...payload, sign: '<redacted>' }
      }
      results.push({
        name: item.name,
        type: item.type,
        day: input.day,
        status: 'dry_run',
        host,
        signed: Boolean(secret),
        payload,
      })
      continue
    }
    try {
      reserveStatus(file, ctx.stateDir)
    } catch (error) {
      results.push({ name: item.name, type: item.type, day: input.day, status: error.code === 'EEXIST' ? 'unknown' : 'failed' })
      continue
    }
    try {
      const res = await transport(req.url, { method: 'POST', headers: req.headers, body: req.body })
      if (!plugin.checkResponse(res)) {
        results.push({ name: item.name, type: item.type, day: input.day, status: 'unknown' })
        continue
      }
      markSent(file)
      results.push({ name: item.name, type: item.type, day: input.day, status: 'sent' })
    } catch {
      results.push({ name: item.name, type: item.type, day: input.day, status: 'unknown' })
    }
  }
  const hasUnknown = results.some(r => r.status === 'unknown' || r.status === 'failed' || r.status === 'misconfigured')
  return { day: input.day, status: hasUnknown ? 'unknown' : 'ok', results }
}

module.exports = {
  ALL_PLUGINS,
  WEBHOOK_PLUGINS,
  listPlugins,
  validateConnectors,
  inspectConnectors,
  notifyConnectors,
}
