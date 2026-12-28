'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const PROBE_MS = 5000

function isSupportedVersion(raw) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(raw || '').trim())
  if (!m) return false
  const major = Number.parseInt(m[1], 10)
  const minor = Number.parseInt(m[2], 10)
  return major >= 23 || (major === 22 && minor >= 13)
}

function isSupportedNode(version = process.versions.node) {
  if (!isSupportedVersion(version)) return false
  try {
    const sqlite = require('node:sqlite')
    return typeof sqlite?.DatabaseSync === 'function'
  } catch {
    return false
  }
}

function probeNode(file) {
  if (!file || !path.isAbsolute(file) || !fs.existsSync(file)) return null
  const result = spawnSync(file, ['--version'], { encoding: 'utf8', timeout: PROBE_MS })
  if (result.status === 0 && isSupportedVersion(result.stdout.trim())) return file
  return null
}

function scanVersionDir(dir, prefix, suffix) {
  if (!dir || !path.isAbsolute(dir) || !fs.existsSync(dir)) return null
  const pattern = new RegExp(`^${prefix}(\\d+)\\.(\\d+)\\.(\\d+)$`)
  const names = fs.readdirSync(dir).filter(name => {
    const m = pattern.exec(name)
    if (!m) return false
    const major = Number.parseInt(m[1], 10)
    const minor = Number.parseInt(m[2], 10)
    return major >= 23 || (major === 22 && minor >= 13)
  })
  for (const name of names.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))) {
    const found = probeNode(path.join(dir, name, ...suffix))
    if (found) return found
  }
  return null
}

// 仅检查本机可信安装目录中 >= 22.13（支持 node:sqlite）的 Node.js；不执行 shell 配置、不在运行时联网下载。
function findNode() {
  const home = os.homedir()
  const explicit = probeNode(process.env.AGENT_MEMORY_NODE || process.env.AGENT_MEMORY_NODE24)
  if (explicit) return explicit

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
    const nvmHome = process.env.NVM_HOME || path.join(appData, 'nvm')
    const winManagerDirs = [
      [nvmHome, 'v', ['node.exe']],
      [path.join(appData, 'fnm', 'node-versions'), 'v', ['installation', 'node.exe']],
      [path.join(localAppData, 'fnm_multishells'), 'v', ['node.exe']],
      [path.join(localAppData, 'Volta', 'tools', 'image', 'node'), '', ['node.exe']],
      [path.join(home, '.volta', 'tools', 'image', 'node'), '', ['node.exe']],
      [path.join(home, 'scoop', 'apps', 'nodejs', 'current'), '', ['node.exe']],
    ]
    for (const [dir, prefix, suffix] of winManagerDirs) {
      const found = scanVersionDir(dir, prefix, suffix)
      if (found) return found
    }
    for (const candidate of [
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe'),
      path.join(localAppData, 'Programs', 'nodejs', 'node.exe'),
      path.join(home, 'scoop', 'apps', 'nodejs', 'current', 'node.exe'),
    ]) {
      const found = probeNode(candidate)
      if (found) return found
    }
    return null
  }

  const nvmRoot = process.env.NVM_DIR || path.join(home, '.nvm')
  const fromNvm = scanVersionDir(path.join(nvmRoot, 'versions', 'node'), 'v', ['bin', 'node'])
  if (fromNvm) return fromNvm

  const managerDirs = [
    [path.join(home, '.local', 'share', 'fnm', 'node-versions'), 'v', ['installation', 'bin', 'node']],
    [path.join(home, 'Library', 'Application Support', 'fnm', 'node-versions'), 'v', ['installation', 'bin', 'node']],
    [path.join(home, '.fnm', 'node-versions'), 'v', ['installation', 'bin', 'node']],
    [path.join(home, '.local', 'share', 'mise', 'installs', 'node'), '', ['bin', 'node']],
    [path.join(home, '.asdf', 'installs', 'nodejs'), '', ['bin', 'node']],
    [path.join(home, '.volta', 'tools', 'image', 'node'), '', ['bin', 'node']],
  ]
  for (const [dir, prefix, suffix] of managerDirs) {
    const found = scanVersionDir(dir, prefix, suffix)
    if (found) return found
  }

  for (const candidate of [
    '/opt/homebrew/opt/node@24/bin/node',
    '/usr/local/opt/node@24/bin/node',
    '/opt/homebrew/opt/node@22/bin/node',
    '/usr/local/opt/node@22/bin/node',
    '/opt/homebrew/bin/node',
    '/usr/local/bin/node',
  ]) {
    const found = probeNode(candidate)
    if (found) return found
  }
  return null
}

function restart() {
  try {
    const node = findNode()
    if (node) {
      const child = spawnSync(node, process.argv.slice(1), { stdio: 'inherit' })
      process.exit(child.status ?? 1)
    }
  } catch {
    // 统一提示，不输出环境变量与系统异常。
  }
  const message = '未找到可用的 Node.js >= 22.13（含 Node 22 LTS / 24 / 25+），请运行 ./scripts/install.sh 自动安装或设置 AGENT_MEMORY_NODE'
  console.error(process.argv[2] === 'recall' ? JSON.stringify({ status: 'RUNTIME_ERROR', message }) : message)
  process.exit(1)
}

module.exports = { isSupportedVersion, isSupportedNode, findNode, restart }
