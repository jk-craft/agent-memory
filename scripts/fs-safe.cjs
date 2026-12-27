'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

const IS_WIN = process.platform === 'win32'
const SLEEP_ARR = new Int32Array(new SharedArrayBuffer(4))
const IN_PROCESS_LOCKS = new Map()

function isFsRoot(target) {
  return target === path.parse(target).root
}

function syncDir(dir) {
  if (IS_WIN) return
  const fd = fs.openSync(dir, 'r')
  try {
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

function readNoFollow(file, maxBytes, onError) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.size > maxBytes) {
    if (onError) onError('文件类型或大小异常')
    throw new Error('文件类型或大小异常')
  }
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
  try {
    return fs.readFileSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

function atomicWrite(file, body, { mode = 0o640, maxBytes = null, onTooLarge = null } = {}) {
  if (maxBytes !== null && Buffer.byteLength(body) > maxBytes) {
    if (onTooLarge) onTooLarge('文件超过单份快照上限')
    throw new Error('文件超过单份快照上限')
  }
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    fs.writeFileSync(temp, body, { flag: 'wx', mode, flush: true })
    if (!IS_WIN) fs.chmodSync(temp, mode)
    fs.renameSync(temp, file)
    syncDir(path.dirname(file))
  } finally {
    fs.rmSync(temp, { force: true })
  }
}

function reserveExclusiveFile(file, stateDir, { mode = 0o600 } = {}) {
  if (IS_WIN) {
    fs.writeFileSync(file, '', { flag: 'wx', mode, flush: true })
    return
  }
  const dir = fs.openSync(stateDir, 'r')
  try {
    fs.writeFileSync(file, '', { flag: 'wx', mode, flush: true })
    fs.fsyncSync(dir)
  } finally {
    fs.closeSync(dir)
  }
}

function writeNoFollow(file, body) {
  fs.writeFileSync(file, body, { flag: fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW || 0), flush: true })
}

function tryAcquireLockFile(lockFile, staleMs) {
  const payload = JSON.stringify({ pid: process.pid, at: Date.now() }) + '\n'
  try {
    fs.writeFileSync(lockFile, payload, { flag: 'wx', mode: 0o600, flush: true })
    return true
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    const stat = fs.lstatSync(lockFile, { throwIfNoEntry: false })
    if (stat && Date.now() - stat.mtimeMs > staleMs) {
      fs.rmSync(lockFile, { force: true })
      try {
        fs.writeFileSync(lockFile, payload, { flag: 'wx', mode: 0o600, flush: true })
        return true
      } catch (retryErr) {
        if (retryErr.code !== 'EEXIST') throw retryErr
      }
    }
    return false
  }
}

function sleepSync(ms) {
  Atomics.wait(SLEEP_ARR, 0, 0, ms)
}

function lockPathFor(lockDir) {
  const resolved = path.resolve(lockDir)
  fs.mkdirSync(resolved, { recursive: true, mode: 0o700 })
  return path.join(resolved, '.write.lock')
}

function withWriteLockSync(lockDir, fn, { timeoutMs = 5000, staleMs = 30000, pollMs = 20 } = {}) {
  const lockFile = lockPathFor(lockDir)
  const depth = IN_PROCESS_LOCKS.get(lockFile) || 0
  if (depth > 0) {
    IN_PROCESS_LOCKS.set(lockFile, depth + 1)
    try { return fn() } finally { IN_PROCESS_LOCKS.set(lockFile, depth) }
  }
  const deadline = Date.now() + timeoutMs
  while (!tryAcquireLockFile(lockFile, staleMs)) {
    if (Date.now() >= deadline) {
      const err = new Error('工作区正在执行并发写入，请稍后重试')
      err.code = 'LOCK_TIMEOUT'
      throw err
    }
    sleepSync(pollMs)
  }
  IN_PROCESS_LOCKS.set(lockFile, 1)
  try {
    return fn()
  } finally {
    IN_PROCESS_LOCKS.delete(lockFile)
    fs.rmSync(lockFile, { force: true })
  }
}

async function withWriteLock(lockDir, fn, { timeoutMs = 5000, staleMs = 30000, pollMs = 20 } = {}) {
  const lockFile = lockPathFor(lockDir)
  const depth = IN_PROCESS_LOCKS.get(lockFile) || 0
  if (depth > 0) {
    IN_PROCESS_LOCKS.set(lockFile, depth + 1)
    try { return await fn() } finally { IN_PROCESS_LOCKS.set(lockFile, depth) }
  }
  const deadline = Date.now() + timeoutMs
  while (!tryAcquireLockFile(lockFile, staleMs)) {
    if (Date.now() >= deadline) {
      const err = new Error('工作区正在执行并发写入，请稍后重试')
      err.code = 'LOCK_TIMEOUT'
      throw err
    }
    await new Promise(resolve => setTimeout(resolve, pollMs))
  }
  IN_PROCESS_LOCKS.set(lockFile, 1)
  try {
    return await fn()
  } finally {
    IN_PROCESS_LOCKS.delete(lockFile)
    fs.rmSync(lockFile, { force: true })
  }
}

module.exports = {
  IS_WIN,
  isFsRoot,
  syncDir,
  readNoFollow,
  atomicWrite,
  reserveExclusiveFile,
  writeNoFollow,
  withWriteLock,
  withWriteLockSync,
}
