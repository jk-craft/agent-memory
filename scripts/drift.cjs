'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { DAY_MS, Invalid, check, snapshot } = require('./storage.cjs')

const MAX_SOURCE_BYTES = 2 * 1024 * 1024
const WINDOW_RADIUS = 10
const EXPIRING_SOON_DAYS = 14
const REF_PATTERN = /^(.+):([1-9]\d*)$/
const SYMBOL_PATTERN = /\b(?:[A-Z][A-Z0-9_]{2,}|[A-Z][a-z0-9]+[A-Z][a-zA-Z0-9]*|[a-z][a-zA-Z0-9]*[A-Z][a-zA-Z0-9]*|[a-zA-Z][a-zA-Z0-9]*_[a-zA-Z0-9_]+|[a-zA-Z][a-zA-Z0-9_-]*(?:\.[a-zA-Z0-9_-]+){2,})\b/g
const GENERIC_SYMBOLS = new Set([
  'HTTP', 'HTTPS', 'JSON', 'YAML', 'HTML', 'TEXT', 'UTF', 'NULL', 'TRUE', 'FALSE',
  'GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'TODO', 'NOTE', 'WARN', 'INFO',
  'ERROR', 'DEBUG', 'API', 'SQL', 'TTL', 'PII', 'CLI', 'MCP', 'SDK', 'URL', 'URI',
])

function parseEvidenceRef(ref) {
  if (typeof ref !== 'string') return null
  const match = REF_PATTERN.exec(ref.trim())
  if (!match) return null
  const filePath = match[1].replace(/\\/g, '/')
  const line = Number(match[2])
  if (!filePath || filePath.startsWith('/') || filePath.split('/').includes('..') || !Number.isSafeInteger(line) || line < 1) {
    return null
  }
  return { filePath, line }
}

function extractAnchorSymbols(entry) {
  const pool = [
    entry.topic || '',
    ...(Array.isArray(entry.aliases) ? entry.aliases : []),
    entry.condition || '',
    entry.finding || '',
    entry.exception || '',
  ].join(' ')
  const found = new Set()
  for (const match of pool.matchAll(SYMBOL_PATTERN)) {
    const sym = match[0]
    if (sym.length < 3 || GENERIC_SYMBOLS.has(sym.toUpperCase())) continue
    found.add(sym)
  }
  return [...found].slice(0, 12)
}

function safeResolveInRoot(rootReal, relPath) {
  const segments = relPath.split('/').filter(Boolean)
  if (!segments.length || segments.some(s => s === '.' || s === '..')) return null
  const candidate = path.resolve(rootReal, ...segments)
  const rel = path.relative(rootReal, candidate)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null
  const stat = fs.lstatSync(candidate, { throwIfNoEntry: false })
  if (!stat) return { exists: false, file: candidate }
  if (!stat.isFile()) return { exists: false, file: candidate, nonFile: true }
  let realFile
  try {
    realFile = fs.realpathSync(candidate)
  } catch {
    return { exists: false, file: candidate }
  }
  const realRel = path.relative(rootReal, realFile)
  if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
    return { exists: false, file: candidate, escaped: true }
  }
  return { exists: true, file: realFile, size: stat.size }
}

function resolveCandidateRoots(ctx, repoPath, project) {
  const roots = []
  const pushRoot = dir => {
    if (!dir || typeof dir !== 'string') return
    try {
      const real = fs.realpathSync(path.resolve(dir))
      if (fs.statSync(real).isDirectory() && !roots.includes(real)) roots.push(real)
    } catch {}
  }
  if (repoPath) {
    const resolved = path.resolve(repoPath)
    check(fs.existsSync(resolved) && fs.statSync(resolved).isDirectory(), '指定的仓库路径不存在或不是目录')
    pushRoot(resolved)
    if (project) pushRoot(path.join(resolved, project))
    return roots
  }
  pushRoot(ctx.workDir)
  if (project) pushRoot(path.join(ctx.workDir, project))
  return roots
}

function readSourceLines(file, size) {
  if (size > MAX_SOURCE_BYTES) return { tooLarge: true, lines: null }
  const content = fs.readFileSync(file, 'utf8')
  const lines = content.split(/\r?\n/)
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  return { tooLarge: false, lines }
}

function findSymbolMatches(lines, symbols, citedLine) {
  if (!symbols.length) return { inWindow: [], bestLine: null, bestSymbols: [] }
  const winStart = Math.max(1, citedLine - WINDOW_RADIUS)
  const winEnd = Math.min(lines.length, citedLine + WINDOW_RADIUS)
  const windowText = lines.slice(winStart - 1, winEnd).join('\n').toLowerCase()
  const inWindow = symbols.filter(s => windowText.includes(s.toLowerCase()))
  if (inWindow.length) return { inWindow, bestLine: citedLine, bestSymbols: inWindow }

  // Scan whole file to see if cited symbols moved to another line
  let bestLine = null
  let bestSymbols = []
  let bestScore = 0
  let bestDist = Infinity
  const lowerSymbols = symbols.map(s => [s, s.toLowerCase()])
  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i].toLowerCase()
    const hits = []
    for (const [orig, low] of lowerSymbols) {
      if (lineText.includes(low)) hits.push(orig)
    }
    if (!hits.length) continue
    const lineNum = i + 1
    const dist = Math.abs(lineNum - citedLine)
    if (hits.length > bestScore || (hits.length === bestScore && dist < bestDist)) {
      bestScore = hits.length
      bestDist = dist
      bestLine = lineNum
      bestSymbols = hits
    }
  }
  return { inWindow: [], bestLine, bestSymbols }
}

function inspectSingleRef(roots, ref, symbols) {
  const parsed = parseEvidenceRef(ref)
  if (!parsed) {
    return { ref, status: 'invalid_ref', reason: '证据引用格式无效（须为 file:line）', citedLine: null, totalLines: null }
  }
  let resolved = null
  let matchedRoot = null
  for (const root of roots) {
    const checkRes = safeResolveInRoot(root, parsed.filePath)
    if (checkRes && checkRes.exists) {
      resolved = checkRes
      matchedRoot = root
      break
    }
  }
  if (!resolved) {
    return {
      ref,
      filePath: parsed.filePath,
      citedLine: parsed.line,
      totalLines: null,
      status: 'missing',
      reason: '证据文件不存在或已被重命名/删除',
    }
  }
  const { tooLarge, lines } = readSourceLines(resolved.file, resolved.size)
  if (tooLarge) {
    return {
      ref,
      filePath: parsed.filePath,
      citedLine: parsed.line,
      totalLines: null,
      status: 'verified',
      confidence: 'file-exists',
      reason: '文件存在（超过 2MB，跳过行内扫描）',
    }
  }
  const totalLines = lines.length
  const match = findSymbolMatches(lines, symbols, parsed.line)

  if (parsed.line > totalLines) {
    return {
      ref,
      filePath: parsed.filePath,
      citedLine: parsed.line,
      totalLines,
      status: 'out_of_range',
      suggestedLine: match.bestLine,
      lineDelta: match.bestLine ? match.bestLine - parsed.line : null,
      matchedSymbols: match.bestSymbols,
      reason: match.bestLine
        ? `引用行号 ${parsed.line} 超出当前文件行数（${totalLines}），关联标识出现在第 ${match.bestLine} 行`
        : `引用行号 ${parsed.line} 超出当前文件总行数（${totalLines}）`,
    }
  }

  if (symbols.length && !match.inWindow.length && match.bestLine && Math.abs(match.bestLine - parsed.line) > WINDOW_RADIUS) {
    return {
      ref,
      filePath: parsed.filePath,
      citedLine: parsed.line,
      totalLines,
      status: 'shifted',
      suggestedLine: match.bestLine,
      lineDelta: match.bestLine - parsed.line,
      matchedSymbols: match.bestSymbols,
      reason: `引用位置附近（±${WINDOW_RADIUS} 行）未命中关键标识，但在第 ${match.bestLine} 行发现 ${match.bestSymbols.join(', ')}`,
    }
  }

  const citedText = (lines[parsed.line - 1] || '').trim()
  const nearNonEmpty = [lines[parsed.line - 2], lines[parsed.line - 1], lines[parsed.line]].some(l => l && l.trim())
  if (!citedText && !nearNonEmpty && !match.inWindow.length) {
    return {
      ref,
      filePath: parsed.filePath,
      citedLine: parsed.line,
      totalLines,
      status: 'shifted',
      suggestedLine: match.bestLine,
      lineDelta: match.bestLine ? match.bestLine - parsed.line : null,
      matchedSymbols: match.bestSymbols,
      reason: `第 ${parsed.line} 行及相邻行已为空，建议复核最新源码位置`,
    }
  }

  return {
    ref,
    filePath: parsed.filePath,
    citedLine: parsed.line,
    totalLines,
    status: 'verified',
    confidence: match.inWindow.length ? 'symbol-matched' : 'line-bounds',
    matchedSymbols: match.inWindow,
    resolvedBase: matchedRoot ? path.basename(matchedRoot) : null,
    reason: match.inWindow.length
      ? `源码存在且附近命中关键标识（${match.inWindow.slice(0, 3).join(', ')}）`
      : `源码存在且行号在有效范围内（共 ${totalLines} 行）`,
  }
}

function daysUntil(expiresOn, today) {
  if (!expiresOn || !today) return null
  const exp = Date.parse(`${expiresOn}T00:00:00Z`)
  const cur = Date.parse(`${today}T00:00:00Z`)
  if (!Number.isFinite(exp) || !Number.isFinite(cur)) return null
  return Math.round((exp - cur) / DAY_MS)
}

/**
 * Read-only Evidence Drift Detection:
 * Verifies every active memory's file:line evidence (and secondary source refs) against local repo files.
 * Never returns raw source code lines or mutates memory snapshots.
 */
function checkDrift(ctx, { project = null, repoPath = null } = {}) {
  if (project) {
    check(ctx.projects.includes(project), '项目不在共享清单')
  }
  const snap = snapshot(ctx)
  const active = snap.records.filter(r =>
    !r.withdrawn &&
    r.expiresOn > ctx.today &&
    ctx.projects.includes(r.project) &&
    (!project || r.project === project)
  )

  const summary = {
    verified: 0,
    shifted: 0,
    outOfRange: 0,
    missing: 0,
    driftedTotal: 0,
    expiringSoon: 0,
  }

  const items = active.map(entry => {
    const roots = resolveCandidateRoots(ctx, repoPath, entry.project)
    const symbols = extractAnchorSymbols(entry)
    const primary = inspectSingleRef(roots, entry.evidence, symbols)
    const sourceChecks = (entry.sources || [])
      .filter(s => typeof s.ref === 'string' && REF_PATTERN.test(s.ref))
      .map(s => ({ type: s.type, supports: s.supports, ...inspectSingleRef(roots, s.ref, symbols) }))

    const remainingDays = daysUntil(entry.expiresOn, ctx.today)
    const expiringSoon = remainingDays !== null && remainingDays <= EXPIRING_SOON_DAYS
    if (expiringSoon) summary.expiringSoon++

    const secondaryDrifted = sourceChecks.some(s => s.status !== 'verified')
    let status = primary.status
    if (status === 'verified' && secondaryDrifted) {
      status = 'shifted'
    }

    if (status === 'verified') summary.verified++
    else if (status === 'shifted') { summary.shifted++; summary.driftedTotal++ }
    else if (status === 'out_of_range') { summary.outOfRange++; summary.driftedTotal++ }
    else { summary.missing++; summary.driftedTotal++ }

    return {
      memoryId: entry.memoryId,
      project: entry.project,
      topic: entry.topic,
      kind: entry.kind,
      revision: entry.revision,
      evidence: entry.evidence,
      expiresOn: entry.expiresOn,
      daysUntilExpiry: remainingDays,
      expiringSoon,
      status,
      confidence: primary.confidence || null,
      reason: secondaryDrifted && primary.status === 'verified'
        ? '主证据有效，但附加来源引用已失效或漂移'
        : primary.reason,
      citedLine: primary.citedLine,
      totalLines: primary.totalLines,
      suggestedLine: primary.suggestedLine ?? null,
      lineDelta: primary.lineDelta ?? null,
      matchedSymbols: primary.matchedSymbols || [],
      sourceChecks,
    }
  })

  // Sort drifted items first (missing > out_of_range > shifted > verified)
  const order = { missing: 0, invalid_ref: 0, out_of_range: 1, shifted: 2, verified: 3 }
  items.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || a.memoryId.localeCompare(b.memoryId))

  return {
    ok: summary.driftedTotal === 0,
    checkedAt: ctx.today,
    repoRoot: repoPath ? path.resolve(repoPath) : ctx.workDir,
    project: project || 'all',
    total: items.length,
    summary,
    items,
  }
}

module.exports = {
  checkDrift,
  parseEvidenceRef,
  extractAnchorSymbols,
  WINDOW_RADIUS,
  EXPIRING_SOON_DAYS,
}
