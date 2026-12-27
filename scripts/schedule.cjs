'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { check, digest, Invalid } = require('./storage.cjs')
const { atomicWrite } = require('./fs-safe.cjs')
const { dream } = require('./review.cjs')
const { notifyConnectors } = require('../plugins/index.cjs')

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/
const DEFAULT_TIME = '21:00'

function parseTime(raw = DEFAULT_TIME) {
  check(typeof raw === 'string' && TIME_PATTERN.test(raw.trim()), '时间格式须为 HH:MM（24 小时制，如 21:00）')
  const [, hh, mm] = TIME_PATTERN.exec(raw.trim())
  return { hour: Number(hh), minute: Number(mm), formatted: `${hh}:${mm}` }
}

function scheduleId(ctx) {
  return digest(`${ctx.workDir}:${ctx.scope}:${ctx.agentId}`).slice(0, 10)
}

function xmlEscape(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function buildScheduleSpec(ctx, {
  time = DEFAULT_TIME,
  notify = false,
  platform = process.platform,
  homeDir = os.homedir(),
  cliPath = path.resolve(__dirname, 'cli.cjs'),
  nodePath = process.execPath,
} = {}) {
  const { hour, minute, formatted } = parseTime(time)
  const id = scheduleId(ctx)
  const label = `com.agent-memory.dream.${id}`
  const taskName = `AgentMemoryDream_${id}`
  const logFile = path.join(ctx.root, 'state', 'schedule.log')
  const runArgs = [cliPath, 'schedule', 'run', ...(notify ? ['--notify'] : [])]

  if (platform === 'darwin') {
    const plistPath = path.join(homeDir, 'Library', 'LaunchAgents', `${label}.plist`)
    const envEntries = [
      ['AGENT_MEMORY_WORK_DIR', ctx.workDir],
      ['AGENT_MEMORY_AGENT_ID', ctx.agentId],
      ['AGENT_MEMORY_SCOPE', ctx.scope],
    ]
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xmlEscape(label)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(nodePath)}</string>
${runArgs.map(a => `    <string>${xmlEscape(a)}</string>`).join('\n')}
  </array>
  <key>WorkingDirectory</key>
  <string>${xmlEscape(ctx.workDir)}</string>
  <key>EnvironmentVariables</key>
  <dict>
${envEntries.map(([k, v]) => `    <key>${xmlEscape(k)}</key>\n    <string>${xmlEscape(v)}</string>`).join('\n')}
  </dict>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>${hour}</integer>
    <key>Minute</key>
    <integer>${minute}</integer>
  </dict>
  <key>StandardOutPath</key>
  <string>${xmlEscape(logFile)}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(logFile)}</string>
</dict>
</plist>
`
    return {
      platform,
      scheduler: 'launchd',
      id,
      label,
      time: formatted,
      notify: Boolean(notify),
      definitionPath: plistPath,
      logFile,
      content: plist,
      command: `${JSON.stringify(nodePath)} ${runArgs.map(a => JSON.stringify(a)).join(' ')}`,
    }
  }

  if (platform === 'win32') {
    const taskCmd = `"${nodePath}" "${cliPath}" schedule run${notify ? ' --notify' : ''}`
    const schtasksArgs = ['/Create', '/F', '/SC', 'DAILY', '/TN', taskName, '/TR', taskCmd, '/ST', formatted]
    return {
      platform,
      scheduler: 'schtasks',
      id,
      label: taskName,
      time: formatted,
      notify: Boolean(notify),
      definitionPath: taskName,
      logFile,
      schtasksArgs,
      content: `schtasks ${schtasksArgs.map(a => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`,
      command: taskCmd,
    }
  }

  // Linux / POSIX crontab
  const marker = `# agent-memory-dream:${id}`
  const envPrefix = `AGENT_MEMORY_WORK_DIR=${JSON.stringify(ctx.workDir)} AGENT_MEMORY_AGENT_ID=${JSON.stringify(ctx.agentId)} AGENT_MEMORY_SCOPE=${JSON.stringify(ctx.scope)}`
  const cronLine = `${minute} ${hour} * * * cd ${JSON.stringify(ctx.workDir)} && ${envPrefix} ${JSON.stringify(nodePath)} ${runArgs.map(a => JSON.stringify(a)).join(' ')} >> ${JSON.stringify(logFile)} 2>&1 ${marker}`
  return {
    platform,
    scheduler: 'cron',
    id,
    label,
    marker,
    time: formatted,
    notify: Boolean(notify),
    definitionPath: 'user crontab',
    logFile,
    content: cronLine,
    command: cronLine,
  }
}

function scheduleStatus(ctx, { platform = process.platform, homeDir = os.homedir(), runner = spawnSync } = {}) {
  const spec = buildScheduleSpec(ctx, { platform, homeDir })
  let installed = false
  if (platform === 'darwin') {
    installed = fs.existsSync(spec.definitionPath)
  } else if (platform === 'win32') {
    const res = runner('schtasks', ['/Query', '/TN', spec.label], { encoding: 'utf8' })
    installed = res.status === 0
  } else {
    const res = runner('crontab', ['-l'], { encoding: 'utf8' })
    installed = res.status === 0 && String(res.stdout || '').includes(spec.marker)
  }
  const logStat = fs.lstatSync(spec.logFile, { throwIfNoEntry: false })
  return {
    installed,
    platform,
    scheduler: spec.scheduler,
    label: spec.label,
    definitionPath: spec.definitionPath,
    logFile: spec.logFile,
    lastRunAt: logStat ? new Date(logStat.mtimeMs).toISOString() : null,
  }
}

function installSchedule(ctx, {
  time = DEFAULT_TIME,
  notify = false,
  dryRun = false,
  platform = process.platform,
  homeDir = os.homedir(),
  runner = spawnSync,
} = {}) {
  const spec = buildScheduleSpec(ctx, { time, notify, platform, homeDir })
  if (dryRun) {
    return { status: 'dry_run', ...spec }
  }
  if (platform === 'darwin') {
    fs.mkdirSync(path.dirname(spec.definitionPath), { recursive: true })
    atomicWrite(spec.definitionPath, spec.content, { mode: 0o644 })
    runner('launchctl', ['unload', spec.definitionPath], { stdio: 'ignore' })
    const loaded = runner('launchctl', ['load', spec.definitionPath], { encoding: 'utf8' })
    return {
      status: 'installed',
      loaded: loaded.status === 0,
      ...spec,
    }
  }
  if (platform === 'win32') {
    const res = runner('schtasks', spec.schtasksArgs, { encoding: 'utf8' })
    if (res.status !== 0) throw new Invalid('Windows 计划任务注册失败，请检查权限或使用 --dry-run 预览命令')
    return { status: 'installed', ...spec }
  }
  // Linux crontab
  const current = runner('crontab', ['-l'], { encoding: 'utf8' })
  const lines = (current.status === 0 ? String(current.stdout || '') : '')
    .split(/\r?\n/)
    .filter(line => line.trim() && !line.includes(spec.marker))
  lines.push(spec.content)
  const apply = runner('crontab', ['-'], { input: lines.join('\n') + '\n', encoding: 'utf8' })
  if (apply.status !== 0) throw new Invalid('crontab 写入失败，请检查系统 cron 服务或使用 --dry-run 预览')
  return { status: 'installed', ...spec }
}

function uninstallSchedule(ctx, {
  dryRun = false,
  platform = process.platform,
  homeDir = os.homedir(),
  runner = spawnSync,
} = {}) {
  const spec = buildScheduleSpec(ctx, { platform, homeDir })
  if (dryRun) {
    return { status: 'dry_run', action: 'uninstall', label: spec.label, definitionPath: spec.definitionPath }
  }
  if (platform === 'darwin') {
    if (fs.existsSync(spec.definitionPath)) {
      runner('launchctl', ['unload', spec.definitionPath], { stdio: 'ignore' })
      fs.rmSync(spec.definitionPath, { force: true })
    }
    return { status: 'uninstalled', label: spec.label, definitionPath: spec.definitionPath }
  }
  if (platform === 'win32') {
    runner('schtasks', ['/Delete', '/F', '/TN', spec.label], { encoding: 'utf8' })
    return { status: 'uninstalled', label: spec.label }
  }
  const current = runner('crontab', ['-l'], { encoding: 'utf8' })
  if (current.status === 0) {
    const kept = String(current.stdout || '').split(/\r?\n/).filter(line => line.trim() && !line.includes(spec.marker))
    runner('crontab', ['-'], { input: kept.length ? kept.join('\n') + '\n' : '', encoding: 'utf8' })
  }
  return { status: 'uninstalled', label: spec.label }
}

/**
 * Runs one scheduled reflection cycle:
 * 1. Consolidates candidates into pending proposals (`dream --include-today`).
 * 2. Optionally notifies enabled IM/webhook connectors with a sanitized summary (daily idempotent).
 */
async function runScheduledReflection(ctx, { notify = false, dryRun = false, env = process.env, transport } = {}) {
  const report = dream(ctx, '--include-today')
  const summary = `Candidates: ${report.count}, Open proposals: ${report.unresolved.length}, Active memories: ${report.activeCount}.`
  let notification = null
  if (notify && Array.isArray(ctx.connectors) && ctx.connectors.some(c => c.enabled !== false)) {
    notification = await notifyConnectors(
      {
        day: ctx.today,
        title: `Agent Memory Daily Reflection (${ctx.today})`,
        summary,
      },
      ctx,
      { dryRun, env, ...(transport ? { transport } : {}) },
    )
  }
  return {
    status: 'completed',
    day: ctx.today,
    candidates: report.count,
    unresolved: report.unresolved.length,
    activeCount: report.activeCount,
    summary,
    notification,
  }
}

module.exports = {
  DEFAULT_TIME,
  parseTime,
  buildScheduleSpec,
  scheduleStatus,
  installSchedule,
  uninstallSchedule,
  runScheduledReflection,
}
