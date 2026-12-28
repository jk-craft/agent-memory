'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { check, digest, Invalid } = require('./storage.cjs')
const { atomicWrite } = require('./fs-safe.cjs')
const { NotInitialized, configuration, context } = require('./setup.cjs')
const { execute } = require('./memory.cjs')
const { openSyncedV4Engine } = require('./v4-bridge.cjs')

const MAX_STDIN = 64 * 1024
const MAX_QUERY_LEN = 120
const MAX_TRANSCRIPT_TAIL = 32 * 1024
const MAX_CONTEXT_LEN = 1600
const MAX_SEEN_DIGESTS = 200
const EXTRACT_TIMEOUT_MS = 12000

const CORRECTION_SIGNAL = /不对|不能用|不要用|别用|必须用|务必|千万别|记住|以后都|踩坑|应该用|禁止使用|严禁|不能直接|不要直接|never use|don't use|do not use|must use|always use|remember that|instead of|gotcha|pitfall|avoid using/iu
const ROOT_CAUSE_SIGNAL = /根因|原因在于|导致|修复为|规避|拒绝策略|降级|限流|幂等|环境隔离|超时|并发|死锁|内存泄漏|回滚|重试|root cause|fixed by|workaround|policy|idempoten|rate limit|deadlock|race condition|rollback|retry|backoff/iu
const EVIDENCE_REF = /(?:[\w.-]+\/)*[\w.-]+\.(?:java|ts|tsx|js|jsx|cjs|mjs|py|go|rs|rb|php|cs|cpp|c|h|kt|swift|sql|xml|ya?ml|toml|json|md|sh|ps1):[1-9]\d*/gi
const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])$/i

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

  // Tier 1-3 Cognitive Hot-Injection (Core Working Memory Blocks + Active Matching Episodes + Semantic Triples)
  let coreBlocks = []
  let episodeHits = []
  let tripleHits = []
  try {
    const eng = openSyncedV4Engine(ctx)
    try {
      coreBlocks = eng.listCoreBlocks().filter(b => b.content && b.content.trim().length > 0)
      episodeHits = eng.searchEpisodes(query, { project: project || null, limit: 2, reinforce: true })
      tripleHits = eng.searchTriples(query, { project: project || null, limit: 4 })
    } finally {
      eng.close()
    }
  } catch {
    // Non-fatal: fall back cleanly to procedural leads
  }

  if (!hits.length && !coreBlocks.length && !episodeHits.length && !tripleHits.length) return null

  const sections = []
  if (coreBlocks.length) {
    sections.push('[agent-memory core working memory — always-on preferences & constraints]')
    for (const b of coreBlocks) {
      sections.push(`- <${b.blockKey}>: ${b.content.replace(/\s+/g, ' ').trim()}`)
    }
  }
  if (tripleHits.length) {
    sections.push('[agent-memory semantic facts — current active state]')
    for (const t of tripleHits) {
      sections.push(`- ${t.subject} —(${t.predicate})→ ${t.object}${t.evidence ? ` [${t.evidence}]` : ''}`)
    }
  }
  if (episodeHits.length) {
    sections.push('[agent-memory past episodes — avoid repeating failed attempts]')
    for (const item of episodeHits) {
      const ep = item.episode
      const failNote = ep.failures.length ? ` | Avoid: ${ep.failures.join('; ')}` : ''
      sections.push(`- [${ep.episodeId} | ${ep.outcome}] Goal: ${ep.goal} | Fix: ${ep.resolution}${failNote}`)
    }
  }
  if (hits.length) {
    sections.push(formatLeads(hits))
  }
  const text = sections.join('\n')
  if (format === 'text') return text
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: text,
    },
  })
}

function sanitizeContextBlock(raw, maxLen = MAX_CONTEXT_LEN) {
  if (typeof raw !== 'string') return ''
  let s = raw.normalize('NFKC')
  s = s.replace(/```[\s\S]*?```/g, ' [code] ')
  s = s.replace(/\b(?:https?|file|mailto|data|javascript):\/\/\S+/gi, ' ')
  s = s.replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, ' ')
  s = s.replace(/(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[\w-]{6,}/gi, ' [redacted] ')
  s = s.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, ' [redacted] ')
  s = s.replace(/\b(?:password|cookie|bearer|secret|token|api[_-]?key|passwd|pwd|authorization)\s*[:=]?\s*\S*/gi, ' [redacted] ')
  s = s.replace(/(?:密码|口令|密钥|令牌)\s*[:=：]?\s*\S*/gu, ' [redacted] ')
  s = s.replace(/[\p{C}\p{Zl}\p{Zp}`]/gu, ' ')
  s = s.replace(/\d{8,}/g, ' ')
  s = s.replace(/\s+/g, ' ').trim()
  if (s.length > maxLen) s = s.slice(0, maxLen).trim()
  return s
}

function readTranscriptTail(transcriptPath) {
  if (typeof transcriptPath !== 'string' || !path.isAbsolute(transcriptPath)) return { userText: '', assistantText: '' }
  try {
    const stat = fs.lstatSync(transcriptPath)
    if (!stat.isFile()) return { userText: '', assistantText: '' }
    const start = Math.max(0, stat.size - MAX_TRANSCRIPT_TAIL)
    const length = Math.min(stat.size, MAX_TRANSCRIPT_TAIL)
    const buf = Buffer.alloc(length)
    const fd = fs.openSync(transcriptPath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
    try {
      fs.readSync(fd, buf, 0, length, start)
    } finally {
      fs.closeSync(fd)
    }
    const lines = buf.toString('utf8').split(/\r?\n/).filter(Boolean)
    const userParts = []
    const assistantParts = []
    for (const line of lines.slice(-24)) {
      try {
        const row = JSON.parse(line)
        const role = row.role || row.type || row.message?.role
        const rawContent = row.content ?? row.message?.content ?? row.text
        const text = typeof rawContent === 'string'
          ? rawContent
          : Array.isArray(rawContent)
            ? rawContent.filter(c => c && typeof c.text === 'string').map(c => c.text).join(' ')
            : ''
        if (!text.trim()) continue
        if (role === 'user' || role === 'human') userParts.push(text)
        else if (role === 'assistant') assistantParts.push(text)
      } catch {}
    }
    return {
      userText: userParts.slice(-4).join('\n'),
      assistantText: assistantParts.slice(-3).join('\n'),
    }
  } catch {
    return { userText: '', assistantText: '' }
  }
}

function parseStopPayload(rawText) {
  const trimmed = (rawText || '').trim()
  if (!trimmed) return { stopHookActive: false, cwd: null, sessionId: '', userText: '', assistantText: '' }
  try {
    const data = JSON.parse(trimmed)
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const stopHookActive = data.stop_hook_active === true || data.stopHookActive === true
      const cwd = typeof data.cwd === 'string' && path.isAbsolute(data.cwd) ? data.cwd : null
      const sessionId = typeof data.session_id === 'string' ? data.session_id : typeof data.sessionId === 'string' ? data.sessionId : ''
      let userText = typeof data.prompt === 'string' ? data.prompt : typeof data.user_message === 'string' ? data.user_message : ''
      let assistantText = typeof data.last_assistant_message === 'string'
        ? data.last_assistant_message
        : typeof data.assistant_message === 'string'
          ? data.assistant_message
          : typeof data.response === 'string' ? data.response : ''
      if (Array.isArray(data.messages)) {
        const u = []
        const a = []
        for (const m of data.messages.slice(-10)) {
          if (!m || typeof m.content !== 'string') continue
          if (m.role === 'user') u.push(m.content)
          else if (m.role === 'assistant') a.push(m.content)
        }
        if (u.length) userText = [userText, ...u].filter(Boolean).join('\n')
        if (a.length) assistantText = [assistantText, ...a].filter(Boolean).join('\n')
      }
      if (!userText && !assistantText && data.transcript_path) {
        const tail = readTranscriptTail(data.transcript_path)
        userText = tail.userText
        assistantText = tail.assistantText
      }
      return { stopHookActive, cwd, sessionId, userText, assistantText }
    }
  } catch {}
  return { stopHookActive: false, cwd: null, sessionId: '', userText: trimmed, assistantText: '' }
}

function detectCaptureSignals({ userText = '', assistantText = '' }) {
  const cleanUser = sanitizeContextBlock(userText, 800)
  const cleanAssistant = sanitizeContextBlock(assistantText, 1000)
  const combined = `${cleanUser} ${cleanAssistant}`.trim()
  if (combined.length < 16) {
    return { triggered: false, signals: [], evidenceRefs: [], cleanUser, cleanAssistant }
  }
  const signals = []
  if (CORRECTION_SIGNAL.test(cleanUser) || CORRECTION_SIGNAL.test(cleanAssistant)) signals.push('correction')
  if (ROOT_CAUSE_SIGNAL.test(combined)) signals.push('root_cause')
  const evidenceRefs = [...new Set((combined.match(EVIDENCE_REF) || []).map(r => r.replace(/\\/g, '/')))].slice(0, 4)
  if (evidenceRefs.length) signals.push('evidence')

  const triggered = signals.includes('correction') || (signals.includes('evidence') && signals.includes('root_cause'))
  return { triggered, signals, evidenceRefs, cleanUser, cleanAssistant }
}

function loadContextForCwd(cwd) {
  const prevWorkDir = process.env.AGENT_MEMORY_WORK_DIR
  const setTempWork = Boolean(cwd && !process.env.AGENT_MEMORY_WORK_DIR && !process.env.CLAUDE_PROJECT_DIR && !process.env.CLAUDE_WORK_DIR && !process.env.CODEX_WORK_DIR)
  if (setTempWork) {
    try { process.env.AGENT_MEMORY_WORK_DIR = fs.realpathSync(cwd) } catch {}
  }
  try {
    return context(configuration())
  } catch (error) {
    if (error instanceof NotInitialized) return null
    return null
  } finally {
    if (setTempWork) {
      if (prevWorkDir === undefined) delete process.env.AGENT_MEMORY_WORK_DIR
      else process.env.AGENT_MEMORY_WORK_DIR = prevWorkDir
    }
  }
}

function checkAndMarkStopCooldown(ctx, turnDigest) {
  const file = path.join(ctx.root, 'state', 'hook-stop-seen.json')
  let seen = []
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (Array.isArray(parsed)) seen = parsed.filter(x => typeof x === 'string')
    }
  } catch {}
  if (seen.includes(turnDigest)) return false
  seen.push(turnDigest)
  if (seen.length > MAX_SEEN_DIGESTS) seen = seen.slice(-MAX_SEEN_DIGESTS)
  try {
    atomicWrite(file, JSON.stringify(seen), { mode: 0o600 })
  } catch {}
  return true
}

function validateExtractEndpoint(rawUrl) {
  let url
  try {
    url = new URL(rawUrl)
  } catch {
    throw new Invalid('AGENT_MEMORY_EXTRACT_URL 格式无效')
  }
  if (url.protocol === 'https:') return url.toString()
  if (url.protocol === 'http:' && LOOPBACK_HOST.test(url.hostname)) return url.toString()
  throw new Invalid('外部提炼接口仅允许 HTTPS，本机 Ollama/vLLM 可使用 http://127.0.0.1 或 localhost')
}

async function extractCandidatesViaLlm({ project, cleanUser, cleanAssistant, evidenceRefs, env, transport }) {
  const model = (env.AGENT_MEMORY_EXTRACT_MODEL || '').trim()
  if (!model) return { status: 'skipped_no_model', candidates: [] }
  const endpoint = validateExtractEndpoint((env.AGENT_MEMORY_EXTRACT_URL || 'http://127.0.0.1:11434/v1/chat/completions').trim())
  const apiKey = (env.AGENT_MEMORY_EXTRACT_KEY || '').trim()
  const systemPrompt = [
    'You extract reusable engineering memories from a sanitized coding turn.',
    'Return ONLY strict JSON: {"candidates":[{"topic":"kebab-slug","kind":"rule|diagnostic|procedure|decision","condition":"<=160 chars","finding":"<=160 chars","exception":"<=160 chars","evidence":"relative/file.ext:line","aliases":["term"]}]}',
    'If no concrete verified rule/pitfall with a file:line reference exists, return {"candidates":[]}. Never invent file paths or include secrets.',
  ].join('\n')
  const userPrompt = [
    `Project: ${project}`,
    evidenceRefs.length ? `Observed file references: ${evidenceRefs.join(', ')}` : '',
    cleanUser ? `User: ${cleanUser}` : '',
    cleanAssistant ? `Assistant: ${cleanAssistant}` : '',
  ].filter(Boolean).join('\n')

  const headers = { 'content-type': 'application/json' }
  if (apiKey) headers.authorization = `Bearer ${apiKey}`
  const res = await transport(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(EXTRACT_TIMEOUT_MS),
  })
  if (!res || !res.ok) return { status: 'llm_error', candidates: [] }
  const data = typeof res.json === 'function' ? await res.json() : JSON.parse(res.text || '{}')
  const content = data?.choices?.[0]?.message?.content || ''
  const jsonMatch = String(content).match(/\{[\s\S]*\}/)
  if (!jsonMatch) return { status: 'empty', candidates: [] }
  const parsed = JSON.parse(jsonMatch[0])
  const list = Array.isArray(parsed?.candidates) ? parsed.candidates.slice(0, 3) : []
  return { status: 'ok', candidates: list }
}

/**
 * Stop / SessionEnd Auto-Capture Hook:
 * - Never triggers when stop_hook_active === true (prevents infinite loops).
 * - Mode `nudge` (default, zero extra API key): gently prompts the active agent to call
 *   `memory_capture_check` + `memory_capture` when high-signal corrections or pitfalls occur.
 * - Mode `extract` (optional local Ollama / OpenAI-compatible LLM): extracts structured candidates
 *   into `pending` via strict schema/PII validation (never auto-published).
 */
async function runStopHook({
  rawInput = '',
  project = null,
  mode = 'nudge',
  format = 'claude',
  transport = fetch,
  env = process.env,
} = {}) {
  check(['nudge', 'extract'].includes(mode), 'mode 须为 nudge 或 extract')
  check(['claude', 'text', 'json'].includes(format), 'format 须为 claude、text 或 json')
  const payload = parseStopPayload(rawInput)
  if (payload.stopHookActive) return null

  const detected = detectCaptureSignals(payload)
  if (!detected.triggered) return null

  const ctx = loadContextForCwd(payload.cwd)
  if (!ctx) return null
  const targetProject = project ? (ctx.projects.includes(project) ? project : null) : ctx.projects[0]
  if (!targetProject) return null

  const turnDigest = digest(JSON.stringify([
    ctx.scope,
    ctx.agentId,
    targetProject,
    payload.sessionId,
    detected.cleanUser.slice(0, 200),
    detected.cleanAssistant.slice(0, 200),
  ]))
  if (!checkAndMarkStopCooldown(ctx, turnDigest)) return null

  if (mode === 'extract') {
    let captured = 0
    let rejected = 0
    let llmStatus = 'skipped_no_model'
    try {
      const ext = await extractCandidatesViaLlm({
        project: targetProject,
        cleanUser: detected.cleanUser,
        cleanAssistant: detected.cleanAssistant,
        evidenceRefs: detected.evidenceRefs,
        env,
        transport,
      })
      llmStatus = ext.status
      for (const raw of ext.candidates) {
        if (!raw || typeof raw !== 'object') { rejected++; continue }
        const item = {
          project: targetProject,
          topic: raw.topic,
          kind: raw.kind || 'rule',
          condition: raw.condition,
          finding: raw.finding,
          exception: raw.exception,
          evidence: raw.evidence || detected.evidenceRefs[0],
          ...(Array.isArray(raw.aliases) && raw.aliases.length ? { aliases: raw.aliases } : {}),
          ...(raw.kind === 'decision' ? { sources: [{ type: 'owner', supports: 'intent' }] } : {}),
        }
        try {
          await execute(ctx, ['capture', '--check'], () => item)
          await execute(ctx, ['capture'], () => item)
          captured++
        } catch {
          rejected++
        }
      }
      if (captured > 0) await execute(ctx, ['dream', '--include-today'])
    } catch {
      llmStatus = 'extract_error'
    }
    if (format === 'json') {
      return JSON.stringify({ status: 'extracted', llmStatus, project: targetProject, signals: detected.signals, captured, rejected })
    }
    if (format === 'text' && captured > 0) {
      return `[agent-memory auto-capture] Staged ${captured} candidate(s) for project "${targetProject}" into pending review (run \`agent-memory ui\` to approve).`
    }
    return null
  }

  const refHint = detected.evidenceRefs.length ? `; refs: ${detected.evidenceRefs.join(', ')}` : ''
  const reason = `[agent-memory auto-capture] Detected a reusable engineering rule/correction (signals: ${detected.signals.join(', ')}${refHint}) for project "${targetProject}". Before concluding, call memory_capture_check and memory_capture to stage a concise, sanitized candidate into pending review (never auto-published; owner approves later), then finish.`

  if (format === 'json') {
    return JSON.stringify({ status: 'nudge', project: targetProject, signals: detected.signals, evidenceRefs: detected.evidenceRefs, reason })
  }
  if (format === 'text') return reason
  return JSON.stringify({ decision: 'block', reason })
}

function formatHookConfig({
  client = 'claude',
  npxSpec = null,
  withStop = false,
  stopMode = 'nudge',
  cliPath = path.resolve(__dirname, 'cli.cjs'),
  nodePath = process.execPath,
} = {}) {
  check(['nudge', 'extract'].includes(stopMode), 'stopMode 须为 nudge 或 extract')
  const promptCmd = npxSpec
    ? `npx -y ${npxSpec} hook prompt`
    : `${JSON.stringify(nodePath)} ${JSON.stringify(cliPath)} hook prompt`
  const stopCmd = npxSpec
    ? `npx -y ${npxSpec} hook stop --mode ${stopMode}`
    : `${JSON.stringify(nodePath)} ${JSON.stringify(cliPath)} hook stop --mode ${stopMode}`
  if (client === 'claude') {
    const hooks = {
      UserPromptSubmit: [
        {
          hooks: [
            {
              type: 'command',
              command: promptCmd,
              timeout: 5,
            },
          ],
        },
      ],
    }
    if (withStop) {
      hooks.Stop = [
        {
          hooks: [
            {
              type: 'command',
              command: stopCmd,
              timeout: stopMode === 'extract' ? 15 : 5,
            },
          ],
        },
      ]
    }
    return JSON.stringify({ hooks }, null, 2)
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

module.exports = {
  sanitizePrompt,
  sanitizeContextBlock,
  parseStdinPayload,
  parseStopPayload,
  detectCaptureSignals,
  formatLeads,
  runPromptHook,
  runStopHook,
  formatHookConfig,
  readStdinText,
}
