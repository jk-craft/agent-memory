#!/usr/bin/env node
'use strict'

const path = require('node:path')
const { spawnSync } = require('node:child_process')

if (require.main === module && !require('./node24.cjs').isSupportedNode()) {
  require('./node24.cjs').restart()
}

const pkg = require('../package.json')
const { Invalid } = require('./storage.cjs')
const { initialize, configuration, context, NotInitialized } = require('./setup.cjs')
const { main: memoryMain, ProjectNotShared } = require('./memory.cjs')
const { runPromptHook, runStopHook, formatHookConfig, readStdinText } = require('./hook.cjs')
const { exportMemories, importMemories } = require('./git-sync.cjs')
const { checkDrift } = require('./drift.cjs')
const { buildScheduleSpec, scheduleStatus, installSchedule, uninstallSchedule, runScheduledReflection } = require('./schedule.cjs')
const { bootstrapFromDocs } = require('./bootstrap.cjs')
const {
  v4,
  runAstDrift,
  reanchorMemory,
  renewMemory,
  queryGraph,
  readCoreMemory,
  updateCoreMemory,
  logEpisodeMemory,
  searchEpisodeMemory,
  assertSemanticFact,
  consolidateCognitiveMemory,
} = require('./v4-bridge.cjs')

const MCP_ENTRY = path.resolve(__dirname, 'mcp.cjs')
const UI_ENTRY = path.resolve(__dirname, 'ui.cjs')
const INSTALL_SCRIPT = path.resolve(__dirname, 'install.sh')
const INSTALL_PS1 = path.resolve(__dirname, 'install.ps1')

function isNpxCache(filePath = __dirname) {
  return /[/\\]_npx[/\\]/.test(filePath)
}

function helpText() {
  return `agent-memory v${pkg.version} — Governed long-term project memory (MCP + CLI + Local Web UI)

Usage:
  agent-memory mcp                              Start standard MCP server over stdio (Claude Code / Codex / Cursor / etc.)
  agent-memory ui [--port 3456] [--no-open]     Launch local Web Review & Explorer Console (127.0.0.1 only)
  agent-memory init [--scope local] [--project demo] [--mode lexical]
                                                Initialize workspace memory without crafting JSON manually
  agent-memory install [--all|--claude|--codex|--antigravity] [--npx <spec>] [--with-skill] [--with-hybrid] [--dry-run]
                                                Auto-detect/install Node 24 and register MCP for Claude Code, Codex & Antigravity
  agent-memory mcp-config [--client claude|codex|antigravity|cursor|generic] [--npx <spec>]
                                                Print ready-to-use MCP configuration for your AI client
  agent-memory hook prompt [--project <name>] [--limit 3] [--format claude|text]
                                                Auto-recall relevant leads on UserPromptSubmit hook
  agent-memory hook stop [--project <name>] [--mode nudge|extract] [--format claude|text|json]
                                                Auto-capture high-signal lessons on Stop/SessionEnd hook
  agent-memory hook config [--client claude] [--npx <spec>] [--with-stop] [--stop-mode nudge|extract]
                                                Print Claude Code hook config (add --with-stop for two-way loop)
  agent-memory schedule <status|show|install|uninstall|run> [--time 21:00] [--notify] [--dry-run]
                                                Manage automated nightly dream (+ optional IM digest)
  agent-memory bootstrap [--project <name>] [--path <dir-or-file>] [--apply]
                                                Bootstrap candidate memories from existing ADRs / docs (preview by default)
  agent-memory export [--out .agent-memory-shared] [--project <name>]
                                                Export active memories as clean Git-diffable files for PR sharing
  agent-memory import [--from .agent-memory-shared] [--approve] [--project <name>]
                                                Import memories from a Git-shared directory (pending by default)
  agent-memory doctor [--full]                  Run read-only environment & workspace diagnostics
  agent-memory drift [--project <name>] [--repo <path>]
                                                Check active memories for evidence file/line drift against live code
  agent-memory plugins                          List optional office/IM notification plugins
  agent-memory recall <project> [query] [--track]
  agent-memory assess <project> <query>         (reads JSON from stdin)
  agent-memory feedback <project>               (reads JSON from stdin)
  agent-memory capture [--check]                (reads JSON from stdin)
  agent-memory dream [--include-today | YYYY-MM-DD]
  agent-memory pending
  agent-memory review                           (reads JSON from stdin)
  agent-memory stats [YYYY-MM-DD]
  agent-memory setup [--init | --configure | --install-offline | --install-online]
  agent-memory notify [--connectors] [--dry-run]
`
}

function parseInitArgs(args) {
  let scope = 'local'
  let mode = 'lexical'
  const projects = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--scope' && args[i + 1]) { scope = args[++i]; continue }
    if (arg === '--mode' && args[i + 1]) { mode = args[++i]; continue }
    if ((arg === '--project' || arg === '--projects') && args[i + 1]) {
      for (const p of args[++i].split(',')) {
        const clean = p.trim()
        if (clean) projects.push(clean)
      }
      continue
    }
    throw new Invalid('不支持的 init 参数: ' + arg)
  }
  if (!projects.length) {
    const base = path.basename(process.cwd()).replace(/[^a-zA-Z0-9_.-]/g, '')
    projects.push(base && /^[a-zA-Z0-9]/.test(base) ? base.slice(0, 64) : 'demo')
  }
  return { scope, projects: [...new Set(projects)], mode, feishu: null }
}

function formatMcpConfig(client = 'generic', { npxSpec } = {}) {
  const effectiveSpec = npxSpec || (isNpxCache() ? 'github:jk-craft/agent-memory' : null)
  const command = effectiveSpec ? 'npx' : process.execPath
  const args = effectiveSpec ? ['-y', effectiveSpec, 'mcp'] : [MCP_ENTRY]
  const cliArgs = args.map(a => JSON.stringify(a)).join(' ')

  if (client === 'codex') {
    return [
      `# Add to ~/.codex/config.toml (or run: codex mcp add agent-memory -- ${JSON.stringify(command)} ${cliArgs})`,
      '[mcp_servers.agent-memory]',
      `command = ${JSON.stringify(command)}`,
      `args = [${args.map(a => JSON.stringify(a)).join(', ')}]`,
    ].join('\n')
  }
  if (client === 'claude') {
    return [
      '# Run in terminal:',
      `claude mcp add -s user agent-memory -- ${JSON.stringify(command)} ${cliArgs}`,
      '',
      '# Or add to ~/.claude.json / .mcp.json:',
      JSON.stringify({ mcpServers: { 'agent-memory': { command, args } } }, null, 2),
    ].join('\n')
  }
  if (client === 'antigravity') {
    return [
      '# Add to ~/.gemini/config/mcp_config.json:',
      JSON.stringify({ mcpServers: { 'agent-memory': { command, args } } }, null, 2),
    ].join('\n')
  }
  return JSON.stringify({ mcpServers: { 'agent-memory': { command, args } } }, null, 2)
}

async function runCli(args = process.argv.slice(2)) {
  const [cmd, ...rest] = args
  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    console.log(helpText())
    return
  }
  if (cmd === '-v' || cmd === '--version') {
    console.log(pkg.version)
    return
  }
  if (cmd === 'mcp') {
    const mcpMod = require('./mcp.cjs')
    if (rest.includes('--http')) {
      let port = 3457
      let host = '127.0.0.1'
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === '--port' && rest[i + 1]) port = Number(rest[++i])
        if (rest[i] === '--host' && rest[i + 1]) host = rest[++i]
      }
      const srv = await mcpMod.startHttpServer({ host, port })
      console.log(`Agent Memory MCP Streamable HTTP server running at ${srv.mcpUrl} (protocol 2025-06-18)`)
      console.log(`Health check: ${srv.url}/health`)
      const shutdown = () => srv.close().finally(() => process.exit(0))
      process.once('SIGINT', shutdown)
      process.once('SIGTERM', shutdown)
      return
    }
    mcpMod.startServer()
    return
  }
  if (cmd === 'ui') {
    const child = spawnSync(process.execPath, [UI_ENTRY, ...rest], { stdio: 'inherit' })
    process.exitCode = child.status ?? 0
    return
  }
  if (cmd === 'install') {
    if (process.platform === 'win32') {
      const psBin = spawnSync('pwsh', ['--version'], { stdio: 'ignore' }).status === 0 ? 'pwsh' : 'powershell.exe'
      const child = spawnSync(psBin, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', INSTALL_PS1, ...rest], { stdio: 'inherit' })
      process.exitCode = child.status ?? 0
      return
    }
    const child = spawnSync('bash', [INSTALL_SCRIPT, ...rest], { stdio: 'inherit' })
    process.exitCode = child.status ?? 0
    return
  }
  if (cmd === 'drift') {
    let project = null
    let repoPath = null
    let useAst = false
    let fix = false
    let approve = false
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--project' && rest[i + 1]) { project = rest[++i]; continue }
      if (rest[i] === '--repo' && rest[i + 1]) { repoPath = rest[++i]; continue }
      if (rest[i] === '--ast') { useAst = true; continue }
      if (rest[i] === '--fix') { fix = true; useAst = true; continue }
      if (rest[i] === '--approve') { approve = true; continue }
      throw new Invalid('不支持的 drift 参数: ' + rest[i])
    }
    const ctx = context(configuration())
    const result = useAst ? runAstDrift(ctx, { project, repoPath }) : checkDrift(ctx, { project, repoPath })
    if (fix) {
      const fixed = []
      for (const item of result.items) {
        if ((item.status === 'shifted' || item.status === 'renamed') && item.suggestedEvidence) {
          fixed.push(await reanchorMemory(ctx, {
            memoryId: item.memoryId,
            suggestedEvidence: item.suggestedEvidence,
            autoApprove: approve,
          }))
        }
      }
      console.log(JSON.stringify({ ...result, fixedCount: fixed.length, fixed }, null, 2))
      return
    }
    console.log(JSON.stringify(result, null, 2))
    return
  }
  if (cmd === 'graph') {
    let memoryId = null
    let depth = 2
    let asOf = null
    let project = null
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--depth' && rest[i + 1]) { depth = Number(rest[++i]); continue }
      if (rest[i] === '--as-of' && rest[i + 1]) { asOf = rest[++i]; continue }
      if (rest[i] === '--project' && rest[i + 1]) { project = rest[++i]; continue }
      if (!rest[i].startsWith('-') && !memoryId) { memoryId = rest[i]; continue }
      throw new Invalid('不支持的 graph 参数: ' + rest[i])
    }
    const ctx = context(configuration())
    console.log(JSON.stringify(queryGraph(ctx, { memoryId, depth, asOf, project }), null, 2))
    return
  }
  if (cmd === 'pr-guard') {
    let sharedDir = '.agent-memory-shared'
    let baseRef = null
    let asJson = false
    let failOnDrift = true
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--shared-dir' && rest[i + 1]) { sharedDir = rest[++i]; continue }
      if (rest[i] === '--base' && rest[i + 1]) { baseRef = rest[++i]; continue }
      if (rest[i] === '--json') { asJson = true; continue }
      if (rest[i] === '--no-fail') { failOnDrift = false; continue }
      throw new Invalid('不支持的 pr-guard 参数: ' + rest[i])
    }
    const report = v4.runPrDriftGuard({
      repoRoot: process.cwd(),
      sharedDir,
      baseRef,
      failOnAffectedDrift: failOnDrift,
    })
    console.log(asJson ? JSON.stringify(report, null, 2) : report.markdown)
    if (!report.passed) process.exitCode = 1
    return
  }
  if (cmd === 'core') {
    const [sub, key, ...more] = rest
    const ctx = context(configuration())
    if (!sub || sub === 'list') {
      console.log(JSON.stringify(readCoreMemory(ctx), null, 2))
      return
    }
    if (sub === 'read' && key) {
      console.log(JSON.stringify(readCoreMemory(ctx, { blockKey: key, includeHistory: more.includes('--history') }), null, 2))
      return
    }
    if (['set', 'replace', 'append', 'clear'].includes(sub) && key) {
      const op = sub === 'set' ? 'replace' : sub
      const content = more.join(' ')
      console.log(JSON.stringify(updateCoreMemory(ctx, { blockKey: key, operation: op, content, updatedBy: 'cli' }), null, 2))
      return
    }
    throw new Invalid('core 支持 list | read <key> [--history] | set|append|clear <key> [text]')
  }
  if (cmd === 'episode') {
    const [sub, ...epArgs] = rest
    const ctx = context(configuration())
    if (sub === 'search') {
      const query = epArgs.join(' ').trim()
      console.log(JSON.stringify(searchEpisodeMemory(ctx, { query }), null, 2))
      return
    }
    if (sub === 'log') {
      let project = null; let goal = ''; let resolution = ''; let outcome = 'solved'
      const failures = []; const files = []; const symbols = []
      for (let i = 0; i < epArgs.length; i++) {
        if (epArgs[i] === '--project' && epArgs[i + 1]) { project = epArgs[++i]; continue }
        if (epArgs[i] === '--goal' && epArgs[i + 1]) { goal = epArgs[++i]; continue }
        if (epArgs[i] === '--fix' && epArgs[i + 1]) { resolution = epArgs[++i]; continue }
        if (epArgs[i] === '--failed' && epArgs[i + 1]) { failures.push(epArgs[++i]); continue }
        if (epArgs[i] === '--file' && epArgs[i + 1]) { files.push(epArgs[++i]); continue }
        if (epArgs[i] === '--symbol' && epArgs[i + 1]) { symbols.push(epArgs[++i]); continue }
        if (epArgs[i] === '--outcome' && epArgs[i + 1]) { outcome = epArgs[++i]; continue }
        throw new Invalid('不支持的 episode log 参数: ' + epArgs[i])
      }
      console.log(JSON.stringify(logEpisodeMemory(ctx, { project, goal, resolution, failures, files, symbols, outcome }), null, 2))
      return
    }
    throw new Invalid('episode 支持 log --goal ... --fix ... [--failed ...] [--file ...] | search <query>')
  }
  if (cmd === 'fact') {
    const [subject, predicate, object, ...fArgs] = rest
    let project = null; let evidence = null
    for (let i = 0; i < fArgs.length; i++) {
      if (fArgs[i] === '--project' && fArgs[i + 1]) { project = fArgs[++i]; continue }
      if (fArgs[i] === '--evidence' && fArgs[i + 1]) { evidence = fArgs[++i]; continue }
    }
    const ctx = context(configuration())
    console.log(JSON.stringify(assertSemanticFact(ctx, { project, subject, predicate, object, evidence }), null, 2))
    return
  }
  if (cmd === 'consolidate') {
    let project = null; let stagePromotions = false
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--project' && rest[i + 1]) { project = rest[++i]; continue }
      if (rest[i] === '--promote') { stagePromotions = true; continue }
    }
    const ctx = context(configuration())
    console.log(JSON.stringify(await consolidateCognitiveMemory(ctx, { project, stagePromotions }), null, 2))
    return
  }
  if (cmd === 'init') {
    const config = parseInitArgs(rest)
    const result = initialize(config)
    console.log(JSON.stringify({ ...result, scope: config.scope, projects: config.projects, mode: config.mode }, null, 2))
    return
  }
  if (cmd === 'mcp-config') {
    let client = 'generic'
    let npxSpec = null
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--client' && rest[i + 1]) { client = rest[++i]; continue }
      if (rest[i] === '--npx' && rest[i + 1]) { npxSpec = rest[++i]; continue }
      throw new Invalid('不支持的 mcp-config 参数: ' + rest[i])
    }
    console.log(formatMcpConfig(client, { npxSpec }))
    return
  }
  if (cmd === 'hook') {
    const [sub, ...hookArgs] = rest
    if (sub === 'prompt') {
      let project = null
      let limit = 3
      let format = 'claude'
      for (let i = 0; i < hookArgs.length; i++) {
        if (hookArgs[i] === '--project' && hookArgs[i + 1]) { project = hookArgs[++i]; continue }
        if (hookArgs[i] === '--limit' && hookArgs[i + 1]) { limit = Number(hookArgs[++i]); continue }
        if (hookArgs[i] === '--format' && hookArgs[i + 1]) { format = hookArgs[++i]; continue }
        throw new Invalid('不支持的 hook prompt 参数: ' + hookArgs[i])
      }
      const out = await runPromptHook({ rawInput: readStdinText(), project, limit, format })
      if (out) console.log(out)
      return
    }
    if (sub === 'stop') {
      let project = null
      let mode = 'nudge'
      let format = 'claude'
      for (let i = 0; i < hookArgs.length; i++) {
        if (hookArgs[i] === '--project' && hookArgs[i + 1]) { project = hookArgs[++i]; continue }
        if (hookArgs[i] === '--mode' && hookArgs[i + 1]) { mode = hookArgs[++i]; continue }
        if (hookArgs[i] === '--format' && hookArgs[i + 1]) { format = hookArgs[++i]; continue }
        throw new Invalid('不支持的 hook stop 参数: ' + hookArgs[i])
      }
      const out = await runStopHook({ rawInput: readStdinText(), project, mode, format })
      if (out) console.log(out)
      return
    }
    if (sub === 'config') {
      let client = 'claude'
      let npxSpec = null
      let withStop = false
      let stopMode = 'nudge'
      for (let i = 0; i < hookArgs.length; i++) {
        if (hookArgs[i] === '--client' && hookArgs[i + 1]) { client = hookArgs[++i]; continue }
        if (hookArgs[i] === '--npx' && hookArgs[i + 1]) { npxSpec = hookArgs[++i]; continue }
        if (hookArgs[i] === '--with-stop') { withStop = true; continue }
        if (hookArgs[i] === '--stop-mode' && hookArgs[i + 1]) { stopMode = hookArgs[++i]; withStop = true; continue }
        throw new Invalid('不支持的 hook config 参数: ' + hookArgs[i])
      }
      console.log(formatHookConfig({ client, npxSpec, withStop, stopMode }))
      return
    }
    throw new Invalid('hook 仅支持 prompt、stop 或 config 子命令')
  }
  if (cmd === 'schedule') {
    const [sub, ...schedArgs] = rest
    let time = '21:00'
    let notify = false
    let dryRun = false
    for (let i = 0; i < schedArgs.length; i++) {
      if (schedArgs[i] === '--time' && schedArgs[i + 1]) { time = schedArgs[++i]; continue }
      if (schedArgs[i] === '--notify') { notify = true; continue }
      if (schedArgs[i] === '--dry-run') { dryRun = true; continue }
      throw new Invalid('不支持的 schedule 参数: ' + schedArgs[i])
    }
    const ctx = context(configuration())
    if (sub === 'status') {
      console.log(JSON.stringify(scheduleStatus(ctx), null, 2))
      return
    }
    if (sub === 'show') {
      console.log(JSON.stringify(buildScheduleSpec(ctx, { time, notify }), null, 2))
      return
    }
    if (sub === 'install') {
      console.log(JSON.stringify(installSchedule(ctx, { time, notify, dryRun }), null, 2))
      return
    }
    if (sub === 'uninstall') {
      console.log(JSON.stringify(uninstallSchedule(ctx, { dryRun }), null, 2))
      return
    }
    if (sub === 'run') {
      console.log(JSON.stringify(await runScheduledReflection(ctx, { notify, dryRun }), null, 2))
      return
    }
    throw new Invalid('schedule 仅支持 status、show、install、uninstall 或 run 子命令')
  }
  if (cmd === 'bootstrap') {
    let project = null
    let apply = false
    let limit = 30
    const paths = []
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--project' && rest[i + 1]) { project = rest[++i]; continue }
      if (rest[i] === '--path' && rest[i + 1]) { paths.push(rest[++i]); continue }
      if (rest[i] === '--limit' && rest[i + 1]) { limit = Number(rest[++i]); continue }
      if (rest[i] === '--apply') { apply = true; continue }
      if (rest[i] === '--dry-run') { apply = false; continue }
      throw new Invalid('不支持的 bootstrap 参数: ' + rest[i])
    }
    const ctx = context(configuration())
    console.log(JSON.stringify(bootstrapFromDocs(ctx, { project, paths, apply, limit }), null, 2))
    return
  }
  if (cmd === 'export') {
    let outDir = '.agent-memory-shared'
    let project = null
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--out' && rest[i + 1]) { outDir = rest[++i]; continue }
      if (rest[i] === '--project' && rest[i + 1]) { project = rest[++i]; continue }
      throw new Invalid('不支持的 export 参数: ' + rest[i])
    }
    const ctx = context(configuration())
    console.log(JSON.stringify(exportMemories(ctx, { outDir, project }), null, 2))
    return
  }
  if (cmd === 'import') {
    let fromDir = '.agent-memory-shared'
    let approve = false
    let project = null
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--from' && rest[i + 1]) { fromDir = rest[++i]; continue }
      if (rest[i] === '--approve') { approve = true; continue }
      if (rest[i] === '--project' && rest[i + 1]) { project = rest[++i]; continue }
      throw new Invalid('不支持的 import 参数: ' + rest[i])
    }
    const ctx = context(configuration())
    console.log(JSON.stringify(await importMemories(ctx, { fromDir, approve, project }), null, 2))
    return
  }
  const result = await memoryMain(args)
  console.log(JSON.stringify(result))
}

if (require.main === module) {
  runCli().catch(error => {
    const message = error instanceof Invalid ? error.message : '记忆操作失败：请检查输入、目录权限、完整性与运行依赖'
    if (process.argv[2] === 'recall') {
      let status = 'RUNTIME_ERROR'
      if (error instanceof NotInitialized) status = 'NOT_INITIALIZED'
      if (error instanceof ProjectNotShared) status = 'PROJECT_NOT_SHARED'
      console.error(JSON.stringify({ status, message }))
    } else {
      console.error(message)
    }
    process.exitCode = 1
  })
}

module.exports = { parseInitArgs, formatMcpConfig, isNpxCache, runCli }
