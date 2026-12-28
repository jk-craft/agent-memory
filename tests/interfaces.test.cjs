'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')

const MCP_ENTRY = path.resolve(__dirname, '../scripts/mcp.cjs')
const CLI_ENTRY = path.resolve(__dirname, '../scripts/cli.cjs')
const { createServer } = require('../scripts/ui.cjs')

function spawnMcp(env, cwd) {
  const child = spawn(process.execPath, [MCP_ENTRY], { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] })
  let buffer = ''
  const waiters = []
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', chunk => {
    buffer += chunk
    let idx
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim()
      buffer = buffer.slice(idx + 1)
      if (!line) continue
      const msg = JSON.parse(line)
      const waiter = waiters.shift()
      if (waiter) waiter(msg)
    }
  })
  function send(msg) {
    child.stdin.write(JSON.stringify(msg) + '\n')
  }
  function request(msg) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('MCP timeout for ' + msg.method)), 10000)
      waiters.push(reply => {
        clearTimeout(timer)
        resolve(reply)
      })
      send(msg)
    })
  }
  return { child, send, request }
}

test('MCP Server stdio 全生命周期：initialize → tools/resources/prompts → init → capture → dream → review → recall → assess → feedback → stats', async t => {
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-mcp-')))
  const env = { AGENT_MEMORY_WORK_DIR: workDir, AGENT_MEMORY_AGENT_ID: 'claude-code' }
  const { child, send, request } = spawnMcp(env, workDir)
  t.after(async () => {
    try { child.stdin.end() } catch {}
    if (child.exitCode === null) {
      const exited = new Promise(resolve => {
        child.once('close', resolve)
        setTimeout(resolve, 2000).unref()
      })
      child.kill()
      await exited
    }
    fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })

  const init = await request({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } } })
  assert.equal(init.result.protocolVersion, '2025-03-26')
  assert.equal(init.result.serverInfo.name, require('../package.json').name)
  assert.ok(init.result.instructions.includes('memory_recall'))

  send({ jsonrpc: '2.0', method: 'notifications/initialized' })
  assert.deepEqual((await request({ jsonrpc: '2.0', id: 2, method: 'ping' })).result, {})

  const tools = (await request({ jsonrpc: '2.0', id: 3, method: 'tools/list' })).result.tools
  assert.equal(tools.length, 22)
  assert.ok(tools.some(t => t.name === 'memory_drift'))
  assert.ok(tools.some(t => t.name === 'memory_bootstrap'))
  assert.ok(tools.some(t => t.name === 'memory_graph'))
  assert.ok(tools.some(t => t.name === 'memory_reanchor'))
  assert.ok(tools.some(t => t.name === 'memory_core_update'))
  assert.ok(tools.some(t => t.name === 'memory_episode_log'))
  assert.ok(tools.some(t => t.name === 'memory_fact_assert'))
  assert.ok(tools.some(t => t.name === 'memory_consolidate'))
  const resources = (await request({ jsonrpc: '2.0', id: 4, method: 'resources/list' })).result.resources
  assert.equal(resources.length, 4)
  const pluginsRes = await request({ jsonrpc: '2.0', id: 5, method: 'resources/read', params: { uri: 'memory://plugins' } })
  assert.equal(JSON.parse(pluginsRes.result.contents[0].text).plugins.length, 7)

  const prompts = (await request({ jsonrpc: '2.0', id: 6, method: 'prompts/list' })).result.prompts
  assert.equal(prompts.length, 2)
  const promptMsg = await request({ jsonrpc: '2.0', id: 7, method: 'prompts/get', params: { name: 'project-qa-with-memory', arguments: { project: 'demo', question: 'cache policy?' } } })
  assert.match(promptMsg.result.messages[0].content.text, /memory_recall/)

  let reqId = 10
  async function call(name, args = {}) {
    const reply = await request({ jsonrpc: '2.0', id: reqId++, method: 'tools/call', params: { name, arguments: args } })
    return { isError: reply.result.isError, data: JSON.parse(reply.result.content[0].text) }
  }

  assert.equal((await call('memory_init', { scope: 'local', projects: ['demo'], mode: 'lexical' })).data.status, 'initialized')
  assert.equal((await call('memory_doctor', { full: true })).data.ok, true)

  const candidate = {
    project: 'demo', topic: 'cache-lease', kind: 'rule',
    condition: '读取热点配置走只读缓存时', finding: '读路径只校验缓存版本，不刷新租约',
    exception: '正式写入时另行刷新缓存', evidence: 'src/CacheService.java:42', aliases: ['缓存版本校验'],
  }
  assert.equal((await call('memory_capture_check', candidate)).data.status, 'valid')
  assert.equal((await call('memory_capture', candidate)).data.status, 'pending')

  // Rejects secret without echoing it
  const leaked = await call('memory_capture_check', { ...candidate, finding: 'secret=SUPER_SECRET_TOKEN_99' })
  assert.equal(leaked.isError, true)
  assert.doesNotMatch(JSON.stringify(leaked.data), /SUPER_SECRET_TOKEN_99/)

  const dreamed = await call('memory_dream', { includeToday: true })
  assert.equal(dreamed.data.proposals.length, 1)
  const pending = (await call('memory_pending')).data
  assert.equal(pending.length, 1)

  const p = pending[0]
  const reviewed = await call('memory_review', {
    proposalId: p.proposalId, proposalDigest: p.proposalDigest, memoryId: p.memoryId,
    baseRevision: p.baseRevision, decision: 'accept', verifiedEvidence: 'src/CacheService.java:42', expiresOn: '2027-12-31',
  })
  assert.equal(reviewed.data.status, 'accepted')

  const recalled = (await call('memory_recall', { project: 'demo', query: '缓存 刷新租约', track: true })).data
  assert.equal(recalled.status, 'HIT')
  assert.equal(recalled.usageStatus, 'recorded')
  assert.equal(recalled.entries[0].memoryId, 'demo/cache-lease')

  const assessed = (await call('memory_assess', {
    project: 'demo', query: '缓存 刷新租约', batch: recalled.batch, usageId: recalled.usageId,
    decisions: [{ memoryId: 'demo/cache-lease', revision: 1, verdict: 'direct', reason: 'answers', field: 'finding' }],
  })).data
  assert.equal(assessed.results[0].quote, candidate.finding)

  const fb = (await call('memory_feedback', {
    project: 'demo', usageId: recalled.usageId, adopted: [{ memoryId: 'demo/cache-lease', revision: 1 }],
  })).data
  assert.equal(fb.status, 'recorded')

  const stats = (await call('memory_stats')).data
  assert.equal(stats.searches, 1)
  assert.equal(stats.adopted, 1)

  const unknownTool = await request({ jsonrpc: '2.0', id: 99, method: 'tools/call', params: { name: 'no_such_tool', arguments: {} } })
  assert.equal(unknownTool.error.code, -32602)
})

test('本地 Web 审核台（ui.cjs）：CSRF/Host 防护与完整 init → capture → dream → accept → recall → withdraw 闭环', async t => {
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-ui-')))
  const prevWork = process.env.AGENT_MEMORY_WORK_DIR
  const prevAgent = process.env.AGENT_MEMORY_AGENT_ID
  const prevScope = process.env.AGENT_MEMORY_SCOPE
  process.env.AGENT_MEMORY_WORK_DIR = workDir
  process.env.AGENT_MEMORY_AGENT_ID = 'ui-reviewer'
  delete process.env.AGENT_MEMORY_SCOPE

  const app = await createServer({ port: 0 })
  t.after(async () => {
    await app.close()
    if (prevWork === undefined) delete process.env.AGENT_MEMORY_WORK_DIR; else process.env.AGENT_MEMORY_WORK_DIR = prevWork
    if (prevAgent === undefined) delete process.env.AGENT_MEMORY_AGENT_ID; else process.env.AGENT_MEMORY_AGENT_ID = prevAgent
    if (prevScope === undefined) delete process.env.AGENT_MEMORY_SCOPE; else process.env.AGENT_MEMORY_SCOPE = prevScope
    fs.rmSync(workDir, { recursive: true, force: true })
  })

  // 1. GET / serves HTML with CSP
  const page = await fetch(app.url + '/')
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/)
  assert.match(await page.text(), /Agent Memory/)

  // 2. Rejects POST without CSRF token
  const noCsrf = await fetch(app.url + '/api/init', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ scope: 'local', projects: ['demo'], mode: 'lexical', feishu: null }),
  })
  assert.equal(noCsrf.status, 403)

  // 3. Rejects DNS-rebinding Host header
  const badHost = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: app.port, path: '/api/overview', headers: { Host: 'evil.example.com' } }, res => {
      res.resume()
      res.on('end', () => resolve(res.statusCode))
    })
    req.on('error', reject)
    req.end()
  })
  assert.equal(badHost, 403)

  const post = async (route, body) => {
    const res = await fetch(app.url + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': app.csrfToken },
      body: JSON.stringify(body),
    })
    return { status: res.status, data: await res.json() }
  }

  // 4. Uninitialized overview -> init -> capture -> dream -> accept -> recall -> withdraw
  assert.equal((await (await fetch(app.url + '/api/overview')).json()).initialized, false)
  assert.equal((await post('/api/init', { scope: 'local', projects: ['demo', 'api'], mode: 'lexical', feishu: null })).status, 200)

  const entry = {
    project: 'demo', topic: 'cache-ttl', kind: 'rule',
    condition: '查询缓存过期时间时', finding: '默认缓存 TTL 为 300 秒',
    exception: '热点配置项单独延长', evidence: 'src/Cache.java:18', aliases: ['CACHE_TTL'],
  }
  const apiEntry = {
    project: 'api', topic: 'abort-policy', kind: 'rule',
    condition: 'Web 线程提交到共享线程池且池满时', finding: '默认采用 ABORT 拒绝策略',
    exception: '离线任务可改用 CALLER_RUNS', evidence: 'src/Pool.java:68', aliases: ['ABORT'],
  }
  assert.equal((await post('/api/capture/check', entry)).data.status, 'valid')
  assert.equal((await post('/api/capture', entry)).data.status, 'pending')
  assert.equal((await post('/api/capture', apiEntry)).data.status, 'pending')
  assert.equal((await post('/api/dream', { includeToday: true })).data.proposals.length, 2)

  const beforeAccept = await (await fetch(app.url + '/api/overview')).json()
  assert.equal(beforeAccept.initialized, true)
  assert.equal(beforeAccept.proposals.length, 2)
  assert.equal(beforeAccept.active.length, 0)

  const p = beforeAccept.proposals.find(x => x.entry.project === 'demo')
  const pApi = beforeAccept.proposals.find(x => x.entry.project === 'api')
  assert.equal((await post('/api/review', {
    proposalId: p.proposalId, proposalDigest: p.proposalDigest, memoryId: p.memoryId,
    baseRevision: p.baseRevision, decision: 'accept', verifiedEvidence: entry.evidence, expiresOn: '2027-12-31',
  })).data.status, 'accepted')
  assert.equal((await post('/api/review', {
    proposalId: pApi.proposalId, proposalDigest: pApi.proposalDigest, memoryId: pApi.memoryId,
    baseRevision: pApi.baseRevision, decision: 'accept', verifiedEvidence: apiEntry.evidence, expiresOn: '2027-12-31',
  })).data.status, 'accepted')

  const recalled = await post('/api/recall', { project: 'demo', query: '缓存 TTL' })
  assert.equal(recalled.status, 200)
  assert.equal(recalled.data.status, 'HIT')
  assert.ok(recalled.data.entries[0].uiMatch.strength >= 70)

  // Cross-project recall ("all") finds api memory via natural question and enforces security checks
  const crossAll = await post('/api/recall', { project: 'all', query: '为什么用ABORT' })
  assert.equal(crossAll.status, 200)
  assert.equal(crossAll.data.status, 'HIT')
  assert.equal(crossAll.data.entries[0].memoryId, 'api/abort-policy')
  assert.deepEqual(crossAll.data.searchedProjects, ['demo', 'api'])
  assert.ok(crossAll.data.entries[0].uiMatch.matchedTerms.includes('ABORT'))

  const sampleAll = await post('/api/recall', { project: 'all', query: '' })
  assert.equal(sampleAll.status, 200)
  assert.equal(sampleAll.data.status, 'SAMPLE')
  assert.equal(sampleAll.data.entries.length, 2)

  // Unshared project still blocked with 403; unsafe query still blocked with 400
  assert.equal((await post('/api/recall', { project: 'other', query: 'ABORT' })).status, 403)
  assert.equal((await post('/api/recall', { project: 'all', query: 'secret=TOP_SECRET_123' })).status, 400)

  assert.equal((await post('/api/review', {
    proposalId: p.proposalId, proposalDigest: p.proposalDigest, memoryId: p.memoryId,
    baseRevision: p.baseRevision, decision: 'withdraw', verifiedEvidence: entry.evidence,
  })).data.status, 'withdrawn')

  const afterWithdraw = await (await fetch(app.url + '/api/overview')).json()
  assert.equal(afterWithdraw.active.length, 1)
})

test('统一 CLI（cli.cjs）：help、version、mcp-config、init 与 doctor 均正常', t => {
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-cli-')))
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }))
  const run = args => spawnSync(process.execPath, [CLI_ENTRY, ...args], {
    cwd: workDir, env: {}, encoding: 'utf8', timeout: 10000,
  })
  assert.equal(run(['--help']).status, 0)
  assert.match(run(['--help']).stdout, /agent-memory mcp/)
  assert.match(run(['--version']).stdout.trim(), /^\d+\.\d+\.\d+$/)
  assert.match(run(['mcp-config', '--client', 'codex']).stdout, /\[mcp_servers\.agent-memory\]/)
  assert.match(run(['mcp-config', '--client', 'claude']).stdout, /claude mcp add/)
  assert.equal(JSON.parse(run(['mcp-config', '--client', 'generic']).stdout).mcpServers['agent-memory'].args[0], MCP_ENTRY)
  const npxCfg = JSON.parse(run(['mcp-config', '--client', 'generic', '--npx', 'github:demo/agent-memory']).stdout)
  assert.deepEqual(npxCfg.mcpServers['agent-memory'], { command: 'npx', args: ['-y', 'github:demo/agent-memory', 'mcp'] })
  assert.match(run(['mcp-config', '--client', 'codex', '--npx', 'github:demo/agent-memory']).stdout, /command = "npx"/)

  const init = run(['init', '--scope', 'local', '--project', 'demo,api'])
  assert.equal(init.status, 0, init.stderr)
  assert.deepEqual(JSON.parse(init.stdout).projects, ['demo', 'api'])
  assert.equal(JSON.parse(run(['doctor', '--full']).stdout).ok, true)
})
