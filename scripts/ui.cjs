#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { randomBytes } = require('node:crypto')
const { spawn } = require('node:child_process')

if (require.main === module && !require('./node24.cjs').isSupportedNode()) {
  require('./node24.cjs').restart()
}

const pkg = require('../package.json')
const { Invalid, check, clock, queryText, snapshot } = require('./storage.cjs')
const { NotInitialized, initialize, configure, updateProjects, configuration, context, instance } = require('./setup.cjs')
const { execute, ProjectNotShared } = require('./memory.cjs')
const { explainMatch } = require('./retrieval.cjs')
const { doctor } = require('./doctor.cjs')
const { MODEL_PRESETS } = require('./models.cjs')
const { formatHookConfig } = require('./hook.cjs')
const { exportMemories, importMemories, inspectSharedDir } = require('./git-sync.cjs')
const { checkDrift } = require('./drift.cjs')
const { bootstrapFromDocs } = require('./bootstrap.cjs')
const { buildScheduleSpec, scheduleStatus, runScheduledReflection } = require('./schedule.cjs')
const { listPlugins, inspectConnectors } = require('../plugins/index.cjs')
const {
  runAstDrift,
  reanchorMemory,
  renewMemory,
  queryGraph,
  captureWithTieredAutonomy,
  updateCoreMemory,
  logEpisodeMemory,
  assertSemanticFact,
  consolidateCognitiveMemory,
  getCognitiveOverview,
} = require('./v4-bridge.cjs')

const MAX_BODY = 64 * 1024
const MCP_ENTRY = path.resolve(__dirname, 'mcp.cjs')
const CLI_ENTRY = path.resolve(__dirname, 'cli.cjs')
const UI_BUNDLE = path.resolve(__dirname, 'ui-dist', 'index.html')

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    req.on('data', chunk => {
      total += chunk.length
      if (total > MAX_BODY) {
        req.destroy()
        reject(new Invalid('请求体过大'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!total) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Invalid('请求体须为合法 JSON'))
      }
    })
    req.on('error', () => reject(new Invalid('读取请求失败')))
  })
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(body)
}

function allowedHost(hostHeader, port) {
  if (typeof hostHeader !== 'string') return false
  const allowed = new Set([`127.0.0.1:${port}`, `localhost:${port}`, '127.0.0.1', 'localhost'])
  return allowed.has(hostHeader.toLowerCase())
}

function sanitizeError(error) {
  if (error instanceof NotInitialized) return { status: 400, code: 'NOT_INITIALIZED', error: error.message }
  if (error instanceof ProjectNotShared) return { status: 403, code: 'PROJECT_NOT_SHARED', error: error.message }
  if (error instanceof Invalid) return { status: 400, code: 'INVALID', error: error.message }
  return { status: 500, code: 'RUNTIME_ERROR', error: '操作失败，请检查输入与工作目录状态' }
}

function buildSnippets() {
  const nodeBin = process.execPath
  return {
    claudeCli: `claude mcp add -s user agent-memory -- ${JSON.stringify(nodeBin)} ${JSON.stringify(MCP_ENTRY)}`,
    claudeJson: JSON.stringify({ mcpServers: { 'agent-memory': { command: nodeBin, args: [MCP_ENTRY] } } }, null, 2),
    codexToml: `[mcp_servers.agent-memory]\ncommand = ${JSON.stringify(nodeBin)}\nargs = [${JSON.stringify(MCP_ENTRY)}]`,
    claudeHook: formatHookConfig({ client: 'claude', cliPath: CLI_ENTRY, nodePath: nodeBin }),
    claudeHookTwoWay: formatHookConfig({ client: 'claude', withStop: true, stopMode: 'nudge', cliPath: CLI_ENTRY, nodePath: nodeBin }),
  }
}

const DOCTOR_CACHE_TTL_MS = 30 * 1000

async function getOverview(cache) {
  let cfg = null
  let initialized = false
  try {
    cfg = configuration()
    initialized = true
  } catch (error) {
    if (!(error instanceof NotInitialized)) throw error
  }
  const now = Date.now()
  let health
  if (cache && cache.doctor && now - cache.doctorAt < DOCTOR_CACHE_TTL_MS && cache.doctorInit === initialized) {
    health = cache.doctor
  } else {
    health = await doctor(true)
    if (cache) {
      cache.doctor = health
      cache.doctorAt = now
      cache.doctorInit = initialized
    }
  }
  const inst = instance()
  const plugins = listPlugins(cfg)
  const snippets = buildSnippets()
  const modelPresets = Object.values(MODEL_PRESETS)
  const timeZone = clock.timeZone()
  if (!initialized) {
    return {
      initialized: false, version: pkg.version, timeZone, instance: inst,
      health, plugins, connectors: [], connectorHealth: { ok: true, items: [] }, feishuCliEnabled: false, gitShared: null,
      drift: null, schedule: null, modelPresets, snippets, active: [], proposals: [], stats: null,
    }
  }
  const ctx = context(cfg)
  const snap = snapshot(ctx)
  const active = snap.records.filter(r => !r.withdrawn && r.expiresOn > ctx.today && ctx.projects.includes(r.project))
  const proposals = await execute(ctx, ['pending'])
  let stats = null
  try { stats = await execute(ctx, ['stats']) } catch {}
  let schedule = null
  try {
    schedule = {
      status: scheduleStatus(ctx),
      spec: buildScheduleSpec(ctx, { time: '21:00', notify: Array.isArray(cfg.connectors) && cfg.connectors.some(c => c.enabled !== false) }),
    }
  } catch {}
  const driftKey = `${snap.version || 'empty'}:${ctx.today}:${ctx.projects.join(',')}`
  let drift = null
  if (cache && cache.drift && cache.driftKey === driftKey) {
    drift = cache.drift
  } else {
    try {
      drift = checkDrift(ctx)
      if (cache) {
        cache.drift = drift
        cache.driftKey = driftKey
      }
    } catch {}
  }
  return {
    initialized: true,
    version: pkg.version,
    timeZone,
    instance: {
      agentId: ctx.agentId, workDir: ctx.workDir, scope: ctx.scope, mode: ctx.mode,
      modelName: ctx.modelPreset?.name || 'bge-small-zh-v1.5',
      projects: ctx.projects, today: ctx.today,
    },
    health,
    plugins,
    connectors: Array.isArray(cfg.connectors) ? cfg.connectors : [],
    connectorHealth: inspectConnectors(Array.isArray(cfg.connectors) ? cfg.connectors : []),
    feishuCliEnabled: Boolean(cfg.feishu),
    gitShared: inspectSharedDir(ctx, { confineToWorkDir: true }),
    drift,
    schedule,
    modelPresets,
    snippets,
    active,
    proposals,
    stats,
  }
}

function loadUiHtml(csrfToken) {
  if (!fs.existsSync(UI_BUNDLE)) {
    throw new Error('Web UI bundle missing. Run `npm run ui:build` first.')
  }
  const template = fs.readFileSync(UI_BUNDLE, 'utf8')
  return template.replace('__CSRF_TOKEN__', csrfToken)
}

function createServer({ port = 3456 } = {}) {
  const csrfToken = randomBytes(32).toString('hex')
  const html = loadUiHtml(csrfToken)
  const cache = { doctor: null, doctorAt: 0, doctorInit: null, drift: null, driftKey: null }
  const invalidateCache = () => {
    cache.doctor = null
    cache.doctorAt = 0
    cache.drift = null
    cache.driftKey = null
  }

  const server = http.createServer(async (req, res) => {
    const addr = server.address()
    const boundPort = typeof addr === 'object' && addr ? addr.port : port
    if (!allowedHost(req.headers.host, boundPort)) {
      return sendJson(res, 403, { error: 'Forbidden Host' })
    }
    const url = new URL(req.url, `http://127.0.0.1:${boundPort}`)
    const { pathname } = url

    if (req.method === 'GET' && pathname === '/') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'",
      })
      res.end(html)
      return
    }

    if (req.method === 'POST' && pathname.startsWith('/api/')) {
      const origin = req.headers.origin
      if (origin && ![`http://127.0.0.1:${boundPort}`, `http://localhost:${boundPort}`].includes(origin.toLowerCase())) {
        return sendJson(res, 403, { code: 'FORBIDDEN_ORIGIN', error: 'Forbidden Origin' })
      }
      if (req.headers['x-csrf-token'] !== csrfToken) {
        return sendJson(res, 403, {
          code: 'CSRF_MISMATCH',
          error: '会话令牌已失效（本地服务可能已重启），请刷新页面后重试',
        })
      }
    }

    try {
      if (req.method === 'GET' && pathname === '/api/overview') {
        return sendJson(res, 200, await getOverview(cache))
      }
      if (req.method === 'POST' && pathname === '/api/doctor') {
        invalidateCache()
        const health = await doctor(true)
        cache.doctor = health
        cache.doctorAt = Date.now()
        return sendJson(res, 200, health)
      }
      if (req.method === 'POST' && pathname === '/api/init') {
        const body = await readBody(req)
        const resInit = initialize(body)
        invalidateCache()
        return sendJson(res, 200, resInit)
      }
      if (req.method === 'POST' && pathname === '/api/configure') {
        const body = await readBody(req)
        const resCfg = configure(body)
        invalidateCache()
        return sendJson(res, 200, resCfg)
      }
      if (req.method === 'POST' && pathname === '/api/projects') {
        const body = await readBody(req)
        const resProj = updateProjects(body?.projects)
        invalidateCache()
        return sendJson(res, 200, resProj)
      }
      if (req.method === 'POST' && pathname === '/api/capture/check') {
        const body = await readBody(req)
        const ctx = context(configuration())
        return sendJson(res, 200, await execute(ctx, ['capture', '--check'], () => body))
      }
      if (req.method === 'POST' && pathname === '/api/capture') {
        const body = await readBody(req)
        const ctx = context(configuration())
        return sendJson(res, 200, await execute(ctx, ['capture'], () => body))
      }
      if (req.method === 'POST' && pathname === '/api/dream') {
        const body = await readBody(req)
        const ctx = context(configuration())
        const args = body?.includeToday === false ? ['dream'] : ['dream', '--include-today']
        return sendJson(res, 200, await execute(ctx, args))
      }
      if (req.method === 'POST' && pathname === '/api/review') {
        const body = await readBody(req)
        const ctx = context(configuration())
        return sendJson(res, 200, await execute(ctx, ['review'], () => body))
      }
      if (req.method === 'POST' && pathname === '/api/recall') {
        const body = await readBody(req)
        const ctx = context(configuration())
        const project = typeof body.project === 'string' && body.project.trim() ? body.project.trim() : 'all'
        const rawQuery = typeof body.query === 'string' ? body.query.trim() : ''
        const track = body.track === true

        if (project === 'all') {
          if (!rawQuery) {
            const snap = snapshot(ctx)
            const active = snap.records.filter(r => !r.withdrawn && r.expiresOn > ctx.today && ctx.projects.includes(r.project))
            return sendJson(res, 200, {
              status: 'SAMPLE',
              total: active.length,
              entries: active,
              mode: ctx.mode,
              searchedProjects: ctx.projects,
              query: '',
            })
          }
          const keyword = queryText(rawQuery)
          const merged = []
          let total = 0
          const projectHits = {}
          for (const proj of ctx.projects) {
            const args = track ? ['recall', proj, keyword, '--track'] : ['recall', proj, keyword]
            const part = await execute(ctx, args)
            total += part.total || 0
            projectHits[proj] = part.total || 0
            for (const entry of part.entries || []) {
              merged.push({ ...entry, uiMatch: explainMatch(entry, keyword) })
            }
          }
          const rankTier = entry => {
            const src = entry.match?.sources || []
            if (src.includes('topic')) return 4
            if (src.includes('alias')) return 3
            if (src.includes('lexical')) return 2
            return 1
          }
          merged.sort((a, b) =>
            rankTier(b) - rankTier(a) ||
            (b.uiMatch?.strength || 0) - (a.uiMatch?.strength || 0) ||
            (b.match?.rerankScore || 0) - (a.match?.rerankScore || 0) ||
            (b.match?.weightedCoverage || 0) - (a.match?.weightedCoverage || 0)
          )
          return sendJson(res, 200, {
            status: merged.length ? 'HIT' : 'MISS',
            total,
            entries: merged,
            mode: ctx.mode,
            searchedProjects: ctx.projects,
            projectHits,
            query: keyword,
          })
        }

        const args = rawQuery
          ? (track ? ['recall', project, rawQuery, '--track'] : ['recall', project, rawQuery])
          : ['recall', project]
        const result = await execute(ctx, args)
        result.status = !rawQuery ? 'SAMPLE' : result.entries.length ? 'HIT' : 'MISS'
        result.searchedProjects = [project]
        result.query = rawQuery
        if (rawQuery) {
          result.entries = (result.entries || []).map(entry => ({ ...entry, uiMatch: explainMatch(entry, rawQuery) }))
        }
        return sendJson(res, 200, result)
      }
      if (req.method === 'POST' && pathname === '/api/bootstrap') {
        const body = await readBody(req)
        const ctx = context(configuration())
        const rawPaths = Array.isArray(body?.paths)
          ? body.paths
          : typeof body?.paths === 'string'
            ? body.paths.split(',').map(s => s.trim()).filter(Boolean)
            : []
        const result = bootstrapFromDocs(ctx, {
          project: body?.project || null,
          paths: rawPaths,
          apply: body?.apply === true,
          ...(body?.limit ? { limit: Number(body.limit) } : {}),
        })
        if (body?.apply === true) invalidateCache()
        return sendJson(res, 200, result)
      }
      if (req.method === 'POST' && pathname === '/api/schedule/spec') {
        const body = await readBody(req)
        const ctx = context(configuration())
        return sendJson(res, 200, buildScheduleSpec(ctx, {
          time: typeof body?.time === 'string' && body.time.trim() ? body.time.trim() : '21:00',
          notify: Boolean(body?.notify),
        }))
      }
      if (req.method === 'POST' && pathname === '/api/schedule/run') {
        const body = await readBody(req)
        const ctx = context(configuration())
        const result = await runScheduledReflection(ctx, {
          notify: Boolean(body?.notify),
          dryRun: Boolean(body?.dryRun),
        })
        invalidateCache()
        return sendJson(res, 200, result)
      }
      if (req.method === 'POST' && pathname === '/api/drift') {
        const body = await readBody(req)
        const ctx = context(configuration())
        const resDrift = body.ast === false
          ? checkDrift(ctx, {
              project: body.project && body.project !== 'all' ? body.project : null,
              repoPath: typeof body.repoPath === 'string' && body.repoPath.trim() ? body.repoPath.trim() : null,
            })
          : runAstDrift(ctx, {
              project: body.project && body.project !== 'all' ? body.project : null,
              repoPath: typeof body.repoPath === 'string' && body.repoPath.trim() ? body.repoPath.trim() : null,
            })
        if (!body.project && !body.repoPath) {
          const snap = snapshot(ctx)
          cache.drift = resDrift
          cache.driftKey = `${snap.version || 'empty'}:${ctx.today}:${ctx.projects.join(',')}`
        }
        return sendJson(res, 200, resDrift)
      }
      if (req.method === 'POST' && pathname === '/api/reanchor') {
        const body = await readBody(req)
        const ctx = context(configuration())
        const resReanchor = await reanchorMemory(ctx, {
          memoryId: body.memoryId,
          suggestedEvidence: body.suggestedEvidence,
          autoApprove: body.autoApprove !== false,
          expiresOn: body.expiresOn || null,
        })
        invalidateCache()
        return sendJson(res, 200, resReanchor)
      }
      if (req.method === 'POST' && pathname === '/api/renew') {
        const body = await readBody(req)
        const ctx = context(configuration())
        const resRenew = await renewMemory(ctx, {
          memoryId: body.memoryId,
          days: body.days || 180,
        })
        invalidateCache()
        return sendJson(res, 200, resRenew)
      }
      if (req.method === 'POST' && pathname === '/api/graph') {
        const body = await readBody(req)
        const ctx = context(configuration())
        return sendJson(res, 200, queryGraph(ctx, {
          memoryId: body.memoryId || null,
          depth: body.depth || 2,
          asOf: body.asOf || null,
          project: body.project || null,
        }))
      }
      if (req.method === 'POST' && pathname === '/api/capture/tiered') {
        const body = await readBody(req)
        const ctx = context(configuration())
        const resTier = await captureWithTieredAutonomy(ctx, body.entry || body, { policy: body.policy || {} })
        invalidateCache()
        return sendJson(res, 200, resTier)
      }
      if (req.method === 'POST' && pathname === '/api/review/batch') {
        const body = await readBody(req)
        const ctx = context(configuration())
        const items = Array.isArray(body.items) ? body.items : []
        check(items.length > 0 && items.length <= 50, '批量审核须包含 1-50 条提案')
        const results = []
        for (const item of items) {
          const r = await execute(ctx, ['review'], () => item)
          results.push({ proposalId: item.proposalId, memoryId: item.memoryId, ...r })
        }
        invalidateCache()
        return sendJson(res, 200, { count: results.length, results })
      }
      if (req.method === 'POST' && pathname === '/api/cognitive/overview') {
        const body = await readBody(req)
        const ctx = context(configuration())
        return sendJson(res, 200, getCognitiveOverview(ctx, { project: body.project || null }))
      }
      if (req.method === 'POST' && pathname === '/api/cognitive/core') {
        const body = await readBody(req)
        const ctx = context(configuration())
        const updated = updateCoreMemory(ctx, {
          blockKey: body.blockKey,
          operation: body.operation || 'replace',
          content: body.content ?? '',
          label: body.label,
          charLimit: body.charLimit,
          updatedBy: 'workbench',
        })
        return sendJson(res, 200, updated)
      }
      if (req.method === 'POST' && pathname === '/api/cognitive/episode') {
        const body = await readBody(req)
        const ctx = context(configuration())
        return sendJson(res, 200, logEpisodeMemory(ctx, body))
      }
      if (req.method === 'POST' && pathname === '/api/cognitive/fact') {
        const body = await readBody(req)
        const ctx = context(configuration())
        return sendJson(res, 200, assertSemanticFact(ctx, body))
      }
      if (req.method === 'POST' && pathname === '/api/cognitive/consolidate') {
        const body = await readBody(req)
        const ctx = context(configuration())
        const report = await consolidateCognitiveMemory(ctx, {
          project: body.project || null,
          stagePromotions: body.stagePromotions === true,
        })
        invalidateCache()
        return sendJson(res, 200, report)
      }
      if (req.method === 'POST' && pathname === '/api/git/status') {
        const body = await readBody(req)
        const ctx = context(configuration())
        return sendJson(res, 200, inspectSharedDir(ctx, { dir: body.dir || '.agent-memory-shared', confineToWorkDir: true }))
      }
      if (req.method === 'POST' && pathname === '/api/export') {
        const body = await readBody(req)
        const ctx = context(configuration())
        return sendJson(res, 200, exportMemories(ctx, {
          outDir: body.outDir || '.agent-memory-shared',
          project: body.project && body.project !== 'all' ? body.project : null,
          confineToWorkDir: true,
        }))
      }
      if (req.method === 'POST' && pathname === '/api/import') {
        const body = await readBody(req)
        const ctx = context(configuration())
        const resImp = await importMemories(ctx, {
          fromDir: body.fromDir || '.agent-memory-shared',
          approve: Boolean(body.approve),
          project: body.project && body.project !== 'all' ? body.project : null,
          confineToWorkDir: true,
        })
        invalidateCache()
        return sendJson(res, 200, resImp)
      }
      if (req.method === 'POST' && pathname === '/api/notify/dry-run') {
        const body = await readBody(req)
        const ctx = context(configuration())
        return sendJson(res, 200, await execute(ctx, ['notify', '--connectors', '--dry-run'], () => body))
      }
      if (req.method === 'POST' && pathname === '/api/notify/send') {
        const body = await readBody(req)
        const ctx = context(configuration())
        return sendJson(res, 200, await execute(ctx, ['notify', '--connectors'], () => body))
      }
      return sendJson(res, 404, { error: 'Not Found' })
    } catch (error) {
      const info = sanitizeError(error)
      return sendJson(res, info.status, { code: info.code, error: info.error })
    }
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      const actualPort = server.address().port
      resolve({
        server,
        port: actualPort,
        url: `http://127.0.0.1:${actualPort}`,
        csrfToken,
        close: () => new Promise(done => server.close(() => done())),
      })
    })
  })
}

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open'
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url]
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' })
    child.unref()
  } catch {}
}

async function startWithFallback(port, explicitPort) {
  const maxAttempts = explicitPort || port === 0 ? 1 : 10
  for (let offset = 0; offset < maxAttempts; offset++) {
    try {
      return await createServer({ port: port + offset })
    } catch (error) {
      if (error.code === 'EADDRINUSE' && offset + 1 < maxAttempts) continue
      throw error
    }
  }
}

if (require.main === module) {
  const args = process.argv.slice(2)
  let port = 3456
  let explicitPort = false
  let shouldOpen = true
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-h' || args[i] === '--help') {
      console.log('Usage: agent-memory ui [--port 3456] [--no-open]')
      process.exit(0)
    }
    if (args[i] === '--port' && args[i + 1]) { port = Number(args[++i]); explicitPort = true; continue }
    if (args[i] === '--no-open') { shouldOpen = false; continue }
    console.error('Unknown ui option:', args[i])
    process.exit(1)
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('Invalid --port value')
    process.exit(1)
  }
  startWithFallback(port, explicitPort).then(instance => {
    console.log(`Agent Memory Workbench running at ${instance.url} (loopback only)`)
    console.log('Press Ctrl+C to stop.')
    if (shouldOpen) openBrowser(instance.url)
    const shutdown = () => {
      instance.close().finally(() => process.exit(0))
    }
    process.once('SIGINT', shutdown)
    process.once('SIGTERM', shutdown)
  }).catch(error => {
    if (error.code === 'EADDRINUSE') {
      console.error(`Port ${port} is already in use. Retry with: agent-memory ui --port ${port + 1}`)
    } else {
      console.error('Failed to start Web UI:', error.message)
    }
    process.exit(1)
  })
}

module.exports = { createServer }
