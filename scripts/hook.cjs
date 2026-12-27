'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { check, Invalid } = require('./storage.cjs')
const { NotInitialized, configuration, context } = require('./setup.cjs')
const { execute } = require('./memory.cjs')

const MAX_STDIN = 64 * 1024
const MAX_QUERY_LEN = 120

/**
 * Sanitize a raw user prompt into safe recall keywords without leaking secrets,
 * URLs, emails, code blocks, or long numeric identifiers.
 */
function sanitizePrompt(raw) {
  if (typeof raw !== 'string') return ''
  let s = raw.normalize('NFKC')
  // Strip fenced code blocks and inline code
  s = s.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ')
  // Strip URLs, emails, and obvious secret/key patterns
  s = s.replace(/\b(?:https?|file|mailto|data|javascript):\/\/\S+/gi, ' ')
  s = s.replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, ' ')
  s = s.replace(/(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[\w-]{6,}/gi, ' ')
  s = s.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, ' ')
  s = s.replace(/\b(?:password|cookie|bearer|secret|token|api[_-]?key|passwd|pwd|authorization)\s*[:=]?\s*\S*/gi, ' ')
  s = s.replace(/(?:密码|口令|密钥|令牌)\s*[:=：]?\s*\S*/gu, ' ')
  // Strip unsafe control chars, angle brackets, backslashes, and >=8 digit runs
  s = s.replace(/[\p{C}\p{Zl}\p{Zp}@`<>\\]/gu, ' ')
  s = s.replace(/\d{8,}/g, ' ')
  s = s.replace(/\s+/g, ' ').trim()
  if (s.length > MAX_QUERY_LEN) s = s.slice(0, MAX_QUERY_LEN).trim()
  return s
}

function parseStdinPayload(rawText) {
  const trimmed = (rawText || '').trim()
  if (!trimmed) return { prompt: '', cwd: null }
  try {
    const data = JSON.parse(trimmed)
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const prompt = typeof data.prompt === 'string' ? data.prompt
        : typeof data.user_prompt === 'string' ? data.user_prompt
          : typeof data.message === 'string' ? data.message : ''
      const cwd = typeof data.cwd === 'string' && path.isAbsolute(data.cwd) ? data.cwd : null
      return { prompt, cwd }
    }
  } catch {
    // Plain-text fallback
  }
  return { prompt: trimmed, cwd: null }
}

function formatLeads(entries) {
  const lines = ['[agent-memory auto-recall — leads only; verify against live source code before citing]']
  for (const e of entries) {
    lines.push(
      `- [${e.memoryId} rev ${e.revision} | ${e.kind}] Condition: ${e.condition} | Finding: ${e.finding} | Exception: ${e.exception} | Evidence: ${e.evidence}`
    )
  }
  return lines.join('\n')
}

async function runPromptHook({ rawInput = '', project = null, limit = 3, format = 'claude' } = {}) {
  check(Number.isInteger(limit) && limit >= 1 && limit <= 5, 'limit 须为 1～5 的整数')
  check(['claude', 'text'].includes(format), 'format 须为 claude 或 text')
  const { prompt, cwd } = parseStdinPayload(rawInput)
  const query = sanitizePrompt(prompt)
  if (query.length < 3) return null

  const prevWorkDir = process.env.AGENT_MEMORY_WORK_DIR
  const setTempWork = Boolean(cwd && !process.env.AGENT_MEMORY_WORK_DIR && !process.env.CLAUDE_PROJECT_DIR && !process.env.CLAUDE_WORK_DIR && !process.env.CODEX_WORK_DIR)
  if (setTempWork) {
    try { process.env.AGENT_MEMORY_WORK_DIR = fs.realpathSync(cwd) } catch {}
  }

  let ctx
  try {
    ctx = context(configuration())
  } catch (error) {
    if (error instanceof NotInitialized) return null
    return null
  } finally {
    if (setTempWork) {
      if (prevWorkDir === undefined) delete process.env.AGENT_MEMORY_WORK_DIR
      else process.env.AGENT_MEMORY_WORK_DIR = prevWorkDir
    }
  }

  const projects = project ? [project].filter(p => ctx.projects.includes(p)) : ctx.projects
  if (!projects.length) return null

  const candidates = []
  const seen = new Set()
  for (const proj of projects) {
    try {
      const res = await execute(ctx, ['recall', proj, query])
      for (const entry of res.entries || []) {
        if (seen.has(entry.memoryId)) continue
        seen.add(entry.memoryId)
        candidates.push(entry)
      }
    } catch {
      // Never block user prompt submission if recall fails on sanitized text
    }
  }

  const rankTier = entry => {
    const src = entry.match?.sources || []
    if (src.includes('topic')) return 4
    if (src.includes('alias')) return 3
    if (src.includes('lexical')) return 2
    return 1
  }
  candidates.sort((a, b) =>
    rankTier(b) - rankTier(a) ||
    (b.match?.rerankScore || 0) - (a.match?.rerankScore || 0) ||
    (b.match?.weightedCoverage || 0) - (a.match?.weightedCoverage || 0)
  )
  const hits = candidates.slice(0, limit)

  if (!hits.length) return null
  const text = formatLeads(hits)
  if (format === 'text') return text
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: text,
    },
  })
}

function formatHookConfig({ client = 'claude', npxSpec = null, cliPath = path.resolve(__dirname, 'cli.cjs'), nodePath = process.execPath } = {}) {
  const command = npxSpec
    ? `npx -y ${npxSpec} hook prompt`
    : `${JSON.stringify(nodePath)} ${JSON.stringify(cliPath)} hook prompt`
  if (client === 'claude') {
    return JSON.stringify({
      hooks: {
        UserPromptSubmit: [
          {
            hooks: [
              {
                type: 'command',
                command,
                timeout: 5,
              },
            ],
          },
        ],
      },
    }, null, 2)
  }
  throw new Invalid('暂仅支持 claude Hook 配置模板（Codex 可通过 MCP + AGENTS.md 使用）')
}

function readStdinText() {
  if (process.stdin.isTTY) return ''
  const buf = Buffer.alloc(MAX_STDIN)
  let offset = 0
  while (offset < buf.length) {
    const n = fs.readSync(0, buf, offset, buf.length - offset)
    if (!n) break
    offset += n
  }
  return buf.toString('utf8', 0, offset)
}

module.exports = { sanitizePrompt, parseStdinPayload, formatLeads, runPromptHook, formatHookConfig, readStdinText }
