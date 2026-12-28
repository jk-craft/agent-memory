/**
 * Agent Memory v4.0 — MCP Streamable HTTP Transport Server (2025-06-18 Spec)
 *
 * Complements local `stdio` transport with standard Streamable HTTP:
 *  - `POST /mcp`   : JSON-RPC 2.0 request/response (JSON or SSE stream), issues `Mcp-Session-Id` on `initialize`
 *  - `GET /mcp`    : Server-Sent Events (SSE) push channel bound to `Mcp-Session-Id`
 *  - `DELETE /mcp` : Clean session teardown
 *  - `GET /health` : Readiness / session telemetry
 *  - Security      : Loopback default (`127.0.0.1`), Origin allowlist (anti-DNS-rebinding), optional Bearer token
 */

import http from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'

export interface JsonRpcRequest {
  jsonrpc: string
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: string | number | null
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

export type McpRpcHandler = (msg: JsonRpcRequest) => Promise<JsonRpcResponse | null> | JsonRpcResponse | null

export interface StreamableHttpOptions {
  host?: string
  port?: number
  bearerToken?: string | null
  allowedOrigins?: string[]
  handler: McpRpcHandler
}

interface SessionState {
  id: string
  createdAt: number
  lastSeenAt: number
  sseClients: Set<http.ServerResponse>
}

const MAX_BODY_BYTES = 512 * 1024
const SESSION_TTL_MS = 30 * 60 * 1000

function safeEqualToken(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

function isOriginAllowed(origin: string | undefined, allowedOrigins?: string[]): boolean {
  if (!origin) return true // Non-browser MCP clients (Claude Code, Codex, curl) omit Origin
  if (allowedOrigins?.length) return allowedOrigins.includes(origin)
  return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(origin)
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

export async function createStreamableHttpMcpServer(options: StreamableHttpOptions): Promise<{
  url: string
  mcpUrl: string
  port: number
  host: string
  close: () => Promise<void>
  notifySession: (sessionId: string, notification: Record<string, unknown>) => boolean
}> {
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? 3457
  const bearerToken = options.bearerToken ?? process.env.AGENT_MEMORY_MCP_TOKEN ?? null
  const sessions = new Map<string, SessionState>()

  const cleanupTimer = setInterval(() => {
    const now = Date.now()
    for (const [id, s] of sessions.entries()) {
      if (now - s.lastSeenAt > SESSION_TTL_MS && s.sseClients.size === 0) {
        sessions.delete(id)
      }
    }
  }, 60_000)
  cleanupTimer.unref()

  const checkAuth = (req: http.IncomingMessage, res: http.ServerResponse): boolean => {
    if (!isOriginAllowed(req.headers.origin, options.allowedOrigins)) {
      res.writeHead(403, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: 'Forbidden Origin' }))
      return false
    }
    if (bearerToken) {
      const auth = String(req.headers.authorization || '')
      const prefix = 'Bearer '
      if (!auth.startsWith(prefix) || !safeEqualToken(auth.slice(prefix.length), bearerToken)) {
        res.writeHead(401, { 'content-type': 'application/json; charset=utf-8', 'www-authenticate': 'Bearer' })
        res.end(JSON.stringify({ error: 'Unauthorized: invalid or missing Bearer token' }))
        return false
      }
    }
    return true
  }

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)

    // CORS preflight for browser-based MCP clients on allowed origins
    if (req.method === 'OPTIONS') {
      if (!isOriginAllowed(req.headers.origin, options.allowedOrigins)) {
        res.writeHead(403); res.end(); return
      }
      res.writeHead(204, {
        ...(req.headers.origin ? { 'access-control-allow-origin': req.headers.origin } : {}),
        'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
        'access-control-allow-headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id, MCP-Protocol-Version',
        'access-control-expose-headers': 'Mcp-Session-Id',
      })
      res.end()
      return
    }

    if (reqUrl.pathname === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify({
        ok: true,
        transport: 'streamable-http',
        protocolVersion: '2025-06-18',
        activeSessions: sessions.size,
        authRequired: Boolean(bearerToken),
      }))
      return
    }

    if (reqUrl.pathname !== '/mcp') {
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: 'Not Found. Use /mcp or /health.' }))
      return
    }

    if (!checkAuth(req, res)) return

    const corsHeaders: Record<string, string> = {
      ...(req.headers.origin ? { 'access-control-allow-origin': req.headers.origin } : {}),
      'access-control-expose-headers': 'Mcp-Session-Id',
      'cache-control': 'no-store',
    }

    // DELETE /mcp — Tear down session
    if (req.method === 'DELETE') {
      const sid = String(req.headers['mcp-session-id'] || '')
      const session = sessions.get(sid)
      if (!session) {
        res.writeHead(404, { 'content-type': 'application/json; charset=utf-8', ...corsHeaders })
        res.end(JSON.stringify({ error: 'Unknown Mcp-Session-Id' }))
        return
      }
      for (const client of session.sseClients) {
        try { client.end() } catch {}
      }
      sessions.delete(sid)
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', ...corsHeaders })
      res.end(JSON.stringify({ closed: true, sessionId: sid }))
      return
    }

    // GET /mcp — SSE Stream bound to an active session
    if (req.method === 'GET') {
      const sid = String(req.headers['mcp-session-id'] || '')
      const session = sessions.get(sid)
      if (!session) {
        res.writeHead(400, { 'content-type': 'application/json; charset=utf-8', ...corsHeaders })
        res.end(JSON.stringify({ error: 'Missing or unknown Mcp-Session-Id header' }))
        return
      }
      session.lastSeenAt = Date.now()
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        connection: 'keep-alive',
        'mcp-session-id': sid,
        ...corsHeaders,
      })
      res.write(`: connected session=${sid}\n\n`)
      session.sseClients.add(res)
      const ping = setInterval(() => {
        try { res.write(': ping\n\n') } catch {}
      }, 25_000)
      ping.unref()
      req.on('close', () => {
        clearInterval(ping)
        session.sseClients.delete(res)
      })
      return
    }

    // POST /mcp — JSON-RPC 2.0 invocation (single or batch)
    if (req.method === 'POST') {
      let parsed: unknown
      try {
        const raw = await readBody(req)
        parsed = JSON.parse(raw)
      } catch (err) {
        res.writeHead(400, { 'content-type': 'application/json; charset=utf-8', ...corsHeaders })
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err instanceof Error ? err.message : 'Parse error' } }))
        return
      }

      const messages: JsonRpcRequest[] = Array.isArray(parsed) ? parsed : [parsed as JsonRpcRequest]
      const isInit = messages.some(m => m?.method === 'initialize')
      let sid = String(req.headers['mcp-session-id'] || '')

      if (isInit) {
        sid = randomBytes(16).toString('hex')
        sessions.set(sid, { id: sid, createdAt: Date.now(), lastSeenAt: Date.now(), sseClients: new Set() })
      } else if (sid) {
        const existing = sessions.get(sid)
        if (!existing) {
          res.writeHead(404, { 'content-type': 'application/json; charset=utf-8', ...corsHeaders })
          res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Session expired or not found' } }))
          return
        }
        existing.lastSeenAt = Date.now()
      }

      const responses: JsonRpcResponse[] = []
      for (const msg of messages) {
        const resp = await options.handler(msg)
        if (resp) responses.push(resp)
      }

      const headers: Record<string, string> = {
        ...corsHeaders,
        ...(sid ? { 'mcp-session-id': sid } : {}),
      }

      if (responses.length === 0) {
        res.writeHead(202, headers)
        res.end()
        return
      }

      const accept = String(req.headers.accept || '')
      const wantsSseOnly = accept.includes('text/event-stream') && !accept.includes('application/json')
      const payload = Array.isArray(parsed) ? responses : responses[0]!

      if (wantsSseOnly) {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', ...headers })
        for (const r of responses) {
          res.write(`event: message\ndata: ${JSON.stringify(r)}\n\n`)
        }
        res.end()
      } else {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', ...headers })
        res.end(JSON.stringify(payload))
      }
      return
    }

    res.writeHead(405, { 'content-type': 'application/json; charset=utf-8', allow: 'GET, POST, DELETE, OPTIONS' })
    res.end(JSON.stringify({ error: 'Method Not Allowed' }))
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolve())
  })

  const addr = server.address() as { port: number }
  const actualPort = addr.port
  const url = `http://${host}:${actualPort}`

  return {
    url,
    mcpUrl: `${url}/mcp`,
    port: actualPort,
    host,
    notifySession(sessionId: string, notification: Record<string, unknown>): boolean {
      const s = sessions.get(sessionId)
      if (!s || s.sseClients.size === 0) return false
      const frame = `event: message\ndata: ${JSON.stringify(notification)}\n\n`
      for (const client of s.sseClients) {
        try { client.write(frame) } catch {}
      }
      return true
    },
    async close(): Promise<void> {
      clearInterval(cleanupTimer)
      for (const s of sessions.values()) {
        for (const client of s.sseClients) {
          try { client.end() } catch {}
        }
      }
      sessions.clear()
      await new Promise<void>(resolve => server.close(() => resolve()))
    },
  }
}
