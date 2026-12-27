'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { check, digest, candidate, identity, capture, snapshot } = require('./storage.cjs')
const { dream, list } = require('./review.cjs')

const MAX_DOC_BYTES = 512 * 1024
const MAX_FILES = 40
const MAX_CANDIDATES = 30
const IGNORED_DIRS = new Set(['node_modules', '.git', '.agent-memory', '.agent-memory-shared', 'dist', 'build', 'coverage', '.next', 'target'])
const DEFAULT_ROOT_FILES = ['ARCHITECTURE.md', 'CONTRIBUTING.md', 'RUNBOOK.md', 'TROUBLESHOOTING.md', 'POSTMORTEM.md', 'GUIDELINES.md', 'ENGINEERING.md', 'AGENTS.md', 'CLAUDE.md']
const DEFAULT_DOC_DIRS = ['docs/adr', 'docs/adrs', 'docs/decisions', 'docs/architecture', 'docs/runbooks', 'docs/postmortems', 'adr', 'adrs']

const RULE_SIGNAL = /必须|禁止|严禁|不得|不要|务必|默认|上限|超时|重试|策略|限流|幂等|隔离|回滚|根因|原因|解决方案|注意事项|规范|约定|决策|权衡|must\b|never\b|always\b|avoid\b|do not\b|don't\b|forbidden|required\b|default\b|timeout|retry|rate limit|idempoten|root cause|solution|workaround|decision|consequence|invariant|caveat|pitfall/iu
const SYMBOL_RE = /\b(?:[A-Z][A-Z0-9_]{2,}|[A-Z][a-z0-9]+[A-Z][a-zA-Z0-9]*|[a-z][a-zA-Z0-9]*[A-Z][a-zA-Z0-9]*|[a-zA-Z][a-zA-Z0-9]*_[a-zA-Z0-9_]+)\b/g
const EXCEPTION_LINE = /(?:例外|除外|豁免|除非|特殊情况|白名单|仅限|允许|exception|unless|except|however|caveat|fallback|whitelist|override)/i

function safeDocPath(workReal, rawPath) {
  const resolved = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(workReal, rawPath)
  const rel = path.relative(workReal, resolved)
  check(!rel.startsWith('..') && !path.isAbsolute(rel), '文档路径须位于当前工作区内')
  const stat = fs.lstatSync(resolved, { throwIfNoEntry: false })
  if (!stat) return null
  const real = fs.realpathSync(resolved)
  const realRel = path.relative(workReal, real)
  check(!realRel.startsWith('..') && !path.isAbsolute(realRel), '拒绝符号链接越界文档路径')
  return { real, rel: realRel.replace(/\\/g, '/'), stat }
}

function walkMarkdown(workReal, startDir, out) {
  if (out.length >= MAX_FILES) return
  const entries = fs.readdirSync(startDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (out.length >= MAX_FILES) break
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue
      walkMarkdown(workReal, path.join(startDir, entry.name), out)
    } else if (entry.isFile() && /\.(?:md|markdown)$/i.test(entry.name)) {
      if (/^(?:README|CHANGELOG|LICENSE)/i.test(entry.name)) continue
      const full = path.join(startDir, entry.name)
      const info = safeDocPath(workReal, full)
      if (info && info.stat.isFile() && info.stat.size > 0 && info.stat.size <= MAX_DOC_BYTES) {
        out.push(info)
      }
    }
  }
}

function discoverDocFiles(ctx, inputPaths = []) {
  const workReal = fs.realpathSync(ctx.workDir)
  const found = []
  const seen = new Set()
  const addFile = info => {
    if (!info || seen.has(info.real) || found.length >= MAX_FILES) return
    seen.add(info.real)
    found.push(info)
  }

  const list = Array.isArray(inputPaths) ? inputPaths.filter(p => typeof p === 'string' && p.trim()) : []
  if (list.length) {
    for (const raw of list) {
      const info = safeDocPath(workReal, raw.trim())
      check(info !== null, `文档路径不存在: ${raw}`)
      if (info.stat.isDirectory()) {
        const sub = []
        walkMarkdown(workReal, info.real, sub)
        for (const f of sub) addFile(f)
      } else if (info.stat.isFile()) {
        check(info.stat.size <= MAX_DOC_BYTES, '文档体积超过 512KB 上限')
        addFile(info)
      }
    }
    return found
  }

  for (const relDir of DEFAULT_DOC_DIRS) {
    const info = safeDocPath(workReal, relDir)
    if (info && info.stat.isDirectory()) {
      const sub = []
      walkMarkdown(workReal, info.real, sub)
      for (const f of sub) addFile(f)
    }
  }
  for (const name of DEFAULT_ROOT_FILES) {
    const info = safeDocPath(workReal, name)
    if (info && info.stat.isFile() && info.stat.size <= MAX_DOC_BYTES) addFile(info)
  }
  return found
}

function cleanLine(line) {
  return String(line || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[\s>*+-]+/, '')
    .replace(/^\d+\.\s+/, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function clampText(text, max = 156) {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  if (s.length <= max) return s
  return s.slice(0, max - 1).trimEnd() + '…'
}

function makeTopicSlug(relPath, heading, lineNum) {
  const base = path.basename(relPath, path.extname(relPath)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const head = String(heading || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const suffix = digest(`${relPath}:${lineNum}:${heading}`).slice(0, 6)
  let slug = [base, head].filter(Boolean).join('-')
  if (!slug || !/^[a-z0-9]/.test(slug)) slug = `doc-${suffix}`
  else if (head.length < 3) slug = `${slug}-${suffix}`
  slug = slug.replace(/[^a-z0-9_.-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  if (slug.length > 56) slug = `${slug.slice(0, 49).replace(/-+$/g, '')}-${suffix}`
  return /^[a-zA-Z0-9]/.test(slug) ? slug : `doc-${suffix}`
}

function inferKind(relPath, heading, body) {
  const lower = `${relPath} ${heading}`.toLowerCase()
  if (/(?:adr|decision|architecture|架构|决策|选型)/.test(lower)) return 'decision'
  if (/(?:postmortem|incident|troubleshoot|debug|故障|排障|踩坑|事故)/.test(lower)) return 'diagnostic'
  if (/(?:runbook|playbook|deploy|release|migration|操作|流程|发布|步骤)/.test(lower)) return 'procedure'
  if (/(?:root cause|根因|故障现象)/.test(body.toLowerCase())) return 'diagnostic'
  return 'rule'
}

function extractSections(content) {
  const lines = content.split(/\r?\n/)
  const sections = []
  let inFence = false
  let current = { heading: '', level: 1, startLine: 1, lines: [] }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    if (/^\s*```/.test(raw)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const h = /^(#{1,3})\s+(.+?)\s*#*$/.exec(raw)
    if (h) {
      if (current.lines.length) sections.push(current)
      current = { heading: cleanLine(h[2]), level: h[1].length, startLine: i + 1, lines: [] }
    } else {
      current.lines.push({ text: raw, lineNum: i + 1 })
    }
  }
  if (current.lines.length) sections.push(current)
  return sections
}

function extractAliases(heading, body) {
  const aliases = new Set()
  const symbols = `${heading} ${body}`.match(SYMBOL_RE) || []
  for (const sym of symbols) {
    if (sym.length >= 3 && sym.length <= 32) aliases.add(sym)
    if (aliases.size >= 4) break
  }
  const cleanHead = cleanLine(heading).replace(/^[\d.\s-]+/, '').trim()
  if (cleanHead.length >= 2 && cleanHead.length <= 32 && !/[<>\\@`]/.test(cleanHead)) {
    aliases.add(cleanHead)
  }
  return [...aliases].slice(0, 6)
}

function sectionToCandidate(project, relPath, section) {
  const meaningful = section.lines
    .map(l => ({ text: cleanLine(l.text), lineNum: l.lineNum }))
    .filter(l => l.text.length >= 8 && !/^\|[\s:-]+\|$/.test(l.text) && !/^---+$/.test(l.text))
  if (!meaningful.length) return null

  const joined = `${section.heading} ${meaningful.map(m => m.text).join(' ')}`
  if (!RULE_SIGNAL.test(joined)) return null

  const kind = inferKind(relPath, section.heading, joined)
  const evidenceLine = meaningful[0].lineNum || section.startLine
  const evidence = `${relPath}:${evidenceLine}`

  const findingItem = meaningful.find(m => RULE_SIGNAL.test(m.text)) || meaningful[0]
  const exceptionItem = meaningful.find(m => m !== findingItem && EXCEPTION_LINE.test(m.text))
  const contextItem = meaningful.find(m => m !== findingItem && m !== exceptionItem)

  const condition = clampText(
    section.heading
      ? (contextItem ? `${section.heading}：${contextItem.text}` : `涉及「${section.heading}」相关开发或评审时`)
      : `涉及 ${path.basename(relPath)} 规范场景时`
  )
  const finding = clampText(findingItem.text)
  const exception = clampText(
    exceptionItem
      ? exceptionItem.text
      : '若代码实现或新 ADR 已变更，以当前最新源码与文档核实为准'
  )

  const aliases = extractAliases(section.heading, `${finding} ${condition}`)
  const entry = {
    project,
    topic: makeTopicSlug(relPath, section.heading, section.startLine),
    kind,
    condition,
    finding,
    exception,
    evidence,
    ...(aliases.length ? { aliases } : {}),
    ...(kind === 'decision' ? { sources: [{ type: 'document', ref: evidence, supports: 'intent' }] } : {}),
  }
  return entry
}

/**
 * Cold-start memory bootstrapper from existing repository Markdown documentation
 * (ADRs, ARCHITECTURE.md, CONTRIBUTING.md, RUNBOOK.md, postmortems).
 * - Default (`apply: false`): read-only dry-run preview.
 * - `apply: true`: stages validated candidates into `pending` via capture + dream (NEVER auto-published).
 */
function bootstrapFromDocs(ctx, { project = null, paths = [], apply = false, limit = MAX_CANDIDATES } = {}) {
  const targetProject = project || ctx.projects[0]
  check(typeof targetProject === 'string' && ctx.projects.includes(targetProject), 'project 不在共享清单中')
  check(Number.isInteger(limit) && limit >= 1 && limit <= 100, 'limit 须为 1～100 的整数')

  const files = discoverDocFiles(ctx, paths)
  const snap = snapshot(ctx)
  const existingIds = new Set(
    snap.records.filter(r => !r.withdrawn && r.expiresOn > ctx.today).map(r => r.memoryId)
  )
  for (const p of list(ctx, snap)) {
    if (p.status !== 'isolated' && ['pending', 'deferred'].includes(p.status)) {
      existingIds.add(p.memoryId)
    }
  }

  const candidates = []
  const seenTopics = new Set()
  let skippedDuplicate = 0
  let skippedUnsafe = 0

  for (const file of files) {
    if (candidates.length >= limit) break
    const content = fs.readFileSync(file.real, 'utf8')
    const sections = extractSections(content)
    for (const sec of sections) {
      if (candidates.length >= limit) break
      const raw = sectionToCandidate(targetProject, file.rel, sec)
      if (!raw) continue
      const memId = `${raw.project}/${raw.topic}`
      if (existingIds.has(memId) || seenTopics.has(memId)) {
        skippedDuplicate++
        continue
      }
      try {
        const clean = candidate(raw, ctx.projects)
        seenTopics.add(identity(clean))
        candidates.push(clean)
      } catch {
        skippedUnsafe++
      }
    }
  }

  let staged = 0
  if (apply && candidates.length) {
    for (const entry of candidates) {
      capture(ctx, entry)
      staged++
    }
    dream(ctx, '--include-today')
  }

  return {
    status: apply ? 'staged' : 'preview',
    project: targetProject,
    filesScanned: files.map(f => f.rel),
    extracted: candidates.length,
    staged,
    skippedDuplicate,
    skippedUnsafe,
    candidates,
  }
}

module.exports = {
  bootstrapFromDocs,
  discoverDocFiles,
  extractSections,
  makeTopicSlug,
}
