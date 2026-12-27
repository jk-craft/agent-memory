'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')

const { withWriteLock, withWriteLockSync } = require('../scripts/fs-safe.cjs')
const { initialize, configure, updateProjects, configuration } = require('../scripts/setup.cjs')
const { pruneStaleIndexes } = require('../scripts/retrieval.cjs')
const { createServer } = require('../scripts/ui.cjs')

function withWorkspace(t, projects = ['demo']) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-memory-harden-')))
  const saved = {
    AGENT_MEMORY_AGENT_ID: process.env.AGENT_MEMORY_AGENT_ID,
    AGENT_MEMORY_WORK_DIR: process.env.AGENT_MEMORY_WORK_DIR,
    AGENT_MEMORY_SCOPE: process.env.AGENT_MEMORY_SCOPE,
  }
  process.env.AGENT_MEMORY_AGENT_ID = 'harden-tester'
  process.env.AGENT_MEMORY_WORK_DIR = dir
  process.env.AGENT_MEMORY_SCOPE = 'local'
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  initialize({ scope: 'local', projects, mode: 'lexical', feishu: null })
  return dir
}

test('跨进程写锁支持同进程重入、跨进程串行等待、僵尸锁自动回收与超时拒绝', async t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-memory-lock-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const lockDir = path.join(dir, 'state')
  fs.mkdirSync(lockDir, { recursive: true })
  const lockFile = path.join(lockDir, '.write.lock')

  // 1. Re-entrant calls within same process never deadlock
  const nested = await withWriteLock(lockDir, async () => {
    assert.equal(fs.existsSync(lockFile), true)
    return withWriteLockSync(lockDir, () => 'reentrant-ok')
  })
  assert.equal(nested, 'reentrant-ok')
  assert.equal(fs.existsSync(lockFile), false)

  // 2. Cross-process serialization: child holds lock for 200ms, parent waits cleanly
  const holderScript = `
    const fs = require('node:fs');
    const lock = process.argv[1];
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: 'wx' });
    console.log('LOCKED');
    setTimeout(() => { fs.rmSync(lock, { force: true }); }, 200);
  `
  const child = spawn(process.execPath, ['-e', holderScript, lockFile], { stdio: ['ignore', 'pipe', 'pipe'] })
  const childClosed = new Promise(resolve => child.once('close', resolve))
  await new Promise((resolve, reject) => {
    child.stdout.once('data', resolve)
    child.once('error', reject)
  })
  const start = Date.now()
  const acquired = await withWriteLock(lockDir, async () => 'after-child', { timeoutMs: 3000, pollMs: 20 })
  assert.equal(acquired, 'after-child')
  assert.ok(Date.now() - start >= 120)
  await childClosed

  // 3. Active lock past timeout rejects with LOCK_TIMEOUT
  fs.writeFileSync(lockFile, JSON.stringify({ pid: 99999, at: Date.now() }))
  await assert.rejects(
    withWriteLock(lockDir, async () => 'never', { timeoutMs: 80, staleMs: 60000, pollMs: 15 }),
    err => err.code === 'LOCK_TIMEOUT',
  )

  // 4. Stale lock older than staleMs is automatically reclaimed
  const past = new Date(Date.now() - 120000)
  fs.utimesSync(lockFile, past, past)
  const reclaimed = await withWriteLock(lockDir, async () => 'reclaimed', { timeoutMs: 500, staleMs: 5000 })
  assert.equal(reclaimed, 'reclaimed')
  assert.equal(fs.existsSync(lockFile), false)
})

test('临时 SQLite 索引 GC 清理过期索引与 .tmp 文件，保护活跃指纹与宽限期内文件', t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-memory-gc-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))

  const activeName = 'a'.repeat(64) + '.sqlite'
  const freshName = 'b'.repeat(64) + '.sqlite'
  const oldName = 'c'.repeat(64) + '.sqlite'
  const staleTmp = 'd'.repeat(64) + '.sqlite.1234.tmp'

  for (const name of [activeName, freshName, oldName, staleTmp]) {
    fs.writeFileSync(path.join(dir, name), 'dummy')
  }
  const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000)
  fs.utimesSync(path.join(dir, oldName), tenMinAgo, tenMinAgo)
  fs.utimesSync(path.join(dir, staleTmp), tenMinAgo, tenMinAgo)

  const removed = pruneStaleIndexes(dir, new Set([activeName]), { exact: true, graceMs: 60 * 1000 })
  assert.equal(removed, 2)
  assert.equal(fs.existsSync(path.join(dir, activeName)), true)
  assert.equal(fs.existsSync(path.join(dir, freshName)), true)
  assert.equal(fs.existsSync(path.join(dir, oldName)), false)
  assert.equal(fs.existsSync(path.join(dir, staleTmp)), false)
})

test('Web 工作台 POST /api/projects 更新共享项目白名单、保留备份、拦截越界导出并支持 POST /api/doctor', async t => {
  const dir = withWorkspace(t, ['demo'])

  // CLI configure() must still reject projects changes for agent safety
  assert.throws(() => configure({ projects: ['demo', 'backend'] }), /仅可调整/)

  // Direct updateProjects works & deduplicates
  const direct = updateProjects(['demo', 'backend', 'demo'])
  assert.equal(direct.status, 'updated')
  assert.deepEqual(direct.projects, ['demo', 'backend'])
  assert.deepEqual(configuration().projects, ['demo', 'backend'])

  const srv = await createServer({ port: 0 })
  t.after(() => srv.close())
  const post = (pathname, body) => fetch(`${srv.url}${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': srv.csrfToken },
    body: JSON.stringify(body),
  })

  // 1. POST /api/projects adds & removes projects cleanly
  const addRes = await post('/api/projects', { projects: ['demo', 'backend', 'payments'] })
  assert.equal(addRes.status, 200)
  const addJson = await addRes.json()
  assert.deepEqual(addJson.projects, ['demo', 'backend', 'payments'])

  const badRes = await post('/api/projects', { projects: ['bad/project'] })
  assert.equal(badRes.status, 400)

  const emptyRes = await post('/api/projects', { projects: [] })
  assert.equal(emptyRes.status, 400)

  // 2. POST /api/export rejects paths escaping workDir
  const escapeRel = await post('/api/export', { outDir: '../escaped-outside' })
  assert.equal(escapeRel.status, 400)
  const escapeAbs = await post('/api/export', { outDir: path.join(os.tmpdir(), 'escaped-abs-' + Date.now()) })
  assert.equal(escapeAbs.status, 400)

  // Valid in-workspace export succeeds
  const okExp = await post('/api/export', { outDir: '.agent-memory-shared' })
  assert.equal(okExp.status, 200)
  assert.equal(fs.existsSync(path.join(dir, '.agent-memory-shared', 'manifest.json')), true)

  // 3. POST /api/doctor forces fresh diagnostics and returns ok: true
  const docRes = await post('/api/doctor', {})
  assert.equal(docRes.status, 200)
  const docJson = await docRes.json()
  assert.equal(docJson.ok, true)
  assert.equal(docJson.fts5, true)
})
