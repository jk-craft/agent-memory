/**
 * Agent Memory v4.0 — Structural AST Symbol Anchor & Drift Engine
 *
 * Upgrades brittle `file:line ±10` regex scanning to structural symbol-level anchoring:
 *  - Extracts enclosing Class / Interface / Struct / Function / Method / Const scope across
 *    Java, TypeScript, JavaScript, Python, Go, Rust, and C/C++ with zero runtime dependencies.
 *  - Computes normalized structural content hash (comment- & whitespace-insensitive) so formatting
 *    edits never trigger false drift while real semantic code edits trigger `symbol_modified`.
 *  - Detects file renames via `git log --follow --name-status` when a cited path goes missing.
 *  - Supports automated re-anchor proposals (`buildReanchorEvidence`) for 1-click drift repair.
 */

import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import type { AstDriftCheckResult, DriftStatus, MemoryRecord, SymbolAnchor } from '../types/memory.ts'

const MAX_SOURCE_BYTES = 2 * 1024 * 1024
const REF_PATTERN = /^((?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.[a-zA-Z0-9]+):([1-9]\d{0,6})$/
const EXPIRING_SOON_DAYS = 14
const DAY_MS = 86400000

interface ParsedBlock {
  name: string
  kind: SymbolAnchor['symbolKind']
  symbolPath: string
  startLine: number
  endLine: number
  signature: string
  contentHash: string
}

/**
 * Optional pluggable Tree-sitter WASM adapter (e.g., `web-tree-sitter`) for full compiler-grade ASTs.
 * Keeps default `npx` distribution at 0 runtime dependencies while allowing seamless Tree-sitter upgrade.
 */
export interface TreeSitterAdapter {
  name: string
  parseSymbols(source: string, filePath: string, language: string): ParsedBlock[] | null
}

let activeTreeSitterAdapter: TreeSitterAdapter | null = null

export function registerTreeSitterAdapter(adapter: TreeSitterAdapter): void {
  activeTreeSitterAdapter = adapter
}

export function clearTreeSitterAdapter(): void {
  activeTreeSitterAdapter = null
}

export function getActiveParserMode(): string {
  return activeTreeSitterAdapter ? `tree-sitter:${activeTreeSitterAdapter.name}` : 'lexer-state-machine'
}

export function detectLanguage(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  switch (ext) {
    case '.ts':
    case '.tsx':
    case '.mts':
    case '.cts': return 'typescript'
    case '.js':
    case '.jsx':
    case '.mjs':
    case '.cjs': return 'javascript'
    case '.java':
    case '.kt': return 'java'
    case '.py': return 'python'
    case '.go': return 'go'
    case '.rs': return 'rust'
    case '.c':
    case '.cc':
    case '.cpp':
    case '.h':
    case '.hpp': return 'cpp'
    default: return 'generic'
  }
}

/**
 * Strip comments and collapse whitespace so code reformatting doesn't break the structural hash.
 */
export function normalizeCodeBlock(source: string, language: string): string {
  let clean = source
  if (language === 'python') {
    clean = clean.replace(/#.*$/gm, '')
  } else {
    clean = clean.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  }
  return clean.replace(/\s+/g, ' ').trim()
}

export function hashNormalizedBlock(source: string, language: string): string {
  const norm = normalizeCodeBlock(source, language)
  return createHash('sha256').update(norm).digest('hex').slice(0, 16)
}

/**
 * String- and comment-aware lexer state machine for accurate brace-delimited block boundaries.
 * Properly ignores `{` and `}` inside single/double/template strings, escaped quotes, and comments.
 */
function findBraceBlockEnd(lines: string[], startIdx: number): number {
  let depth = 0
  let seenOpen = false
  let inBlockComment = false
  let inTemplate = false

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i]!
    let inSingle = false
    let inDouble = false
    for (let j = 0; j < line.length; j++) {
      const ch = line[j]!
      const next = line[j + 1] ?? ''

      if (inBlockComment) {
        if (ch === '*' && next === '/') { inBlockComment = false; j++ }
        continue
      }
      if (inSingle) {
        if (ch === '\\') { j++; continue }
        if (ch === "'") inSingle = false
        continue
      }
      if (inDouble) {
        if (ch === '\\') { j++; continue }
        if (ch === '"') inDouble = false
        continue
      }
      if (inTemplate) {
        if (ch === '\\') { j++; continue }
        if (ch === '`') inTemplate = false
        continue
      }

      if (ch === '/' && next === '/') break // Line comment
      if (ch === '/' && next === '*') { inBlockComment = true; j++; continue }
      if (ch === "'") { inSingle = true; continue }
      if (ch === '"') { inDouble = true; continue }
      if (ch === '`') { inTemplate = true; continue }

      if (ch === '{') { depth++; seenOpen = true }
      else if (ch === '}') {
        depth--
        if (seenOpen && depth <= 0) return i + 1
      }
    }
    if (!seenOpen && !inBlockComment && /;\s*$/.test(line)) return i + 1
  }
  return Math.min(lines.length, startIdx + 1)
}

function findIndentBlockEnd(lines: string[], startIdx: number): number {
  const baseLine = lines[startIdx] ?? ''
  const baseIndent = baseLine.length - baseLine.trimStart().length
  let lastNonEmpty = startIdx + 1
  for (let i = startIdx + 1; i < lines.length; i++) {
    const raw = lines[i] ?? ''
    if (!raw.trim()) continue
    const indent = raw.length - raw.trimStart().length
    if (indent <= baseIndent) break
    lastNonEmpty = i + 1
  }
  return lastNonEmpty
}

/**
 * Parse top-level & nested structural symbol declarations with exact line spans & content hashes.
 */
export function parseStructuralSymbols(source: string, filePath: string): ParsedBlock[] {
  const language = detectLanguage(filePath)
  if (activeTreeSitterAdapter) {
    const tsBlocks = activeTreeSitterAdapter.parseSymbols(source, filePath, language)
    if (tsBlocks && tsBlocks.length > 0) return tsBlocks
  }
  const lines = source.split(/\r?\n/)
  const blocks: ParsedBlock[] = []
  const containerStack: Array<{ name: string; endLine: number }> = []

  const popExpired = (lineNum: number) => {
    while (containerStack.length && containerStack[containerStack.length - 1]!.endLine < lineNum) {
      containerStack.pop()
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1
    popExpired(lineNum)
    const raw = lines[i] ?? ''
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('#')) continue

    let match: RegExpMatchArray | null = null
    let kind: SymbolAnchor['symbolKind'] | null = null
    let name: string | null = null

    if (language === 'python') {
      if ((match = trimmed.match(/^class\s+([A-Za-z_]\w*)/))) {
        kind = 'class'; name = match[1]!
      } else if ((match = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_]\w*)/))) {
        kind = containerStack.length ? 'method' : 'function'; name = match[1]!
      } else if ((match = trimmed.match(/^([A-Z][A-Z0-9_]{2,})\s*=/))) {
        kind = 'const'; name = match[1]!
      }
    } else if (language === 'go') {
      if ((match = trimmed.match(/^type\s+([A-Za-z_]\w*)\s+struct\b/))) {
        kind = 'struct'; name = match[1]!
      } else if ((match = trimmed.match(/^type\s+([A-Za-z_]\w*)\s+interface\b/))) {
        kind = 'interface'; name = match[1]!
      } else if ((match = trimmed.match(/^func\s+(?:\([^)]+\)\s+)?([A-Za-z_]\w*)\s*\(/))) {
        kind = 'function'; name = match[1]!
      } else if ((match = trimmed.match(/^(?:const|var)\s+([A-Za-z_]\w*)/))) {
        kind = 'const'; name = match[1]!
      }
    } else if (language === 'rust') {
      if ((match = trimmed.match(/^(?:pub\s+)?struct\s+([A-Za-z_]\w*)/))) {
        kind = 'struct'; name = match[1]!
      } else if ((match = trimmed.match(/^(?:pub\s+)?trait\s+([A-Za-z_]\w*)/))) {
        kind = 'interface'; name = match[1]!
      } else if ((match = trimmed.match(/^impl(?:<[^>]+>)?\s+(?:[A-Za-z_]\w*\s+for\s+)?([A-Za-z_]\w*)/))) {
        kind = 'class'; name = match[1]!
      } else if ((match = trimmed.match(/^(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/))) {
        kind = containerStack.length ? 'method' : 'function'; name = match[1]!
      } else if ((match = trimmed.match(/^(?:pub\s+)?const\s+([A-Z][A-Z0-9_]+)/))) {
        kind = 'const'; name = match[1]!
      }
    } else {
      // Java / Kotlin / TypeScript / JavaScript / C++
      if ((match = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:public\s+|private\s+|protected\s+)?(?:abstract\s+|final\s+)?class\s+([A-Za-z_$][\w$]*)/))) {
        kind = 'class'; name = match[1]!
      } else if ((match = trimmed.match(/^(?:export\s+)?(?:public\s+)?interface\s+([A-Za-z_$][\w$]*)/))) {
        kind = 'interface'; name = match[1]!
      } else if ((match = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/))) {
        kind = 'function'; name = match[1]!
      } else if ((match = trimmed.match(/^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\(|[A-Za-z_$][\w$]*\s*=>)/))) {
        kind = 'function'; name = match[1]!
      } else if ((match = trimmed.match(/^(?:public|private|protected)\s+static\s+final\s+[\w<>, ?[\]]+\s+([A-Z][A-Z0-9_]{1,})\s*=/))) {
        kind = 'const'; name = match[1]!
      } else if ((match = trimmed.match(/^(?:export\s+)?const\s+([A-Z][A-Z0-9_]{2,})\s*=/))) {
        kind = 'const'; name = match[1]!
      } else if (containerStack.length && (match = trimmed.match(/^(?:public|private|protected|static|async|override|\s)*(?:[\w<>, ?[\]]+\s+)?([a-zA-Z_$][\w$]*)\s*\([^;]*\)\s*(?::\s*[\w<>|&[\]\s]+)?\s*\{/))) {
        const candidate = match[1]!
        if (!['if', 'for', 'while', 'switch', 'catch', 'return', 'new'].includes(candidate)) {
          kind = 'method'; name = candidate
        }
      }
    }

    if (!kind || !name) continue

    const endLine = kind === 'const'
      ? lineNum
      : language === 'python'
        ? findIndentBlockEnd(lines, i)
        : findBraceBlockEnd(lines, i)

    const parentPrefix = containerStack.map(c => c.name).join('.')
    const symbolPath = parentPrefix ? `${parentPrefix}.${name}` : name
    const snippet = lines.slice(i, endLine).join('\n')
    blocks.push({
      name,
      kind,
      symbolPath,
      startLine: lineNum,
      endLine,
      signature: trimmed.slice(0, 120),
      contentHash: hashNormalizedBlock(snippet, language),
    })

    if (kind === 'class' || kind === 'interface' || kind === 'struct') {
      containerStack.push({ name, endLine })
    }
  }

  return blocks
}

/**
 * Extract the tightest enclosing AST symbol anchor at `filePath:line`.
 */
export function extractSymbolAnchor(rootDir: string, evidenceRef: string): SymbolAnchor | null {
  const m = REF_PATTERN.exec(String(evidenceRef || '').trim())
  if (!m) return null
  const filePath = m[1]!
  const citedLine = Number.parseInt(m[2]!, 10)
  const resolved = safeResolveFile(rootDir, filePath)
  if (!resolved) return null

  const source = fs.readFileSync(resolved, 'utf8')
  const language = detectLanguage(filePath)
  const lines = source.split(/\r?\n/)
  if (citedLine < 1 || citedLine > lines.length) return null

  const blocks = parseStructuralSymbols(source, filePath)
  // Pick the narrowest (most specific) enclosing symbol containing `citedLine`
  const enclosing = blocks
    .filter(b => citedLine >= b.startLine && citedLine <= b.endLine)
    .sort((a, b) => (a.endLine - a.startLine) - (b.endLine - b.startLine))

  const best = enclosing[0]
  if (best) {
    return {
      filePath,
      language,
      citedLine,
      symbolName: best.name,
      symbolKind: best.kind,
      symbolPath: best.symbolPath,
      startLine: best.startLine,
      endLine: best.endLine,
      contentHash: best.contentHash,
      normalizedSignature: best.signature,
    }
  }

  // Fallback: 5-line structural window hash
  const wStart = Math.max(1, citedLine - 2)
  const wEnd = Math.min(lines.length, citedLine + 2)
  const snippet = lines.slice(wStart - 1, wEnd).join('\n')
  return {
    filePath,
    language,
    citedLine,
    symbolName: null,
    symbolKind: 'block',
    symbolPath: null,
    startLine: wStart,
    endLine: wEnd,
    contentHash: hashNormalizedBlock(snippet, language),
    normalizedSignature: (lines[citedLine - 1] ?? '').trim().slice(0, 120),
  }
}

function safeResolveFile(rootDir: string, relPath: string): string | null {
  try {
    const realRoot = fs.realpathSync(rootDir)
    const target = path.resolve(realRoot, relPath)
    const rel = path.relative(realRoot, target)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null
    if (!fs.existsSync(target)) return null
    const st = fs.lstatSync(target)
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_SOURCE_BYTES) return null
    return target
  } catch {
    return null
  }
}

/**
 * Detect whether a missing file was renamed/moved in Git history (`git log --follow`).
 */
export function detectGitRename(repoRoot: string, oldRelPath: string): string | null {
  try {
    const out = execFileSync(
      'git',
      ['log', '--diff-filter=R', '--summary', '-n', '5', '--follow', '--name-status', '--format=', '--', oldRelPath],
      { cwd: repoRoot, encoding: 'utf8', timeout: 2500, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    for (const line of out.split(/\r?\n/)) {
      const m = /^R\d*\t([^\t]+)\t([^\t]+)$/.exec(line.trim())
      if (m) {
        const newPath = m[2]!.trim()
        if (safeResolveFile(repoRoot, newPath)) return newPath
      }
    }
    // Also check current git status (unstaged/staged rename)
    const statusOut = execFileSync(
      'git',
      ['status', '--porcelain'],
      { cwd: repoRoot, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    for (const line of statusOut.split(/\r?\n/)) {
      const m = /^R.\s+(.+?)\s+->\s+(.+)$/.exec(line)
      if (m && m[1]!.trim() === oldRelPath) {
        const newPath = m[2]!.trim()
        if (safeResolveFile(repoRoot, newPath)) return newPath
      }
    }
  } catch {
    // Not a git repo or git unavailable
  }
  return null
}

function extractFallbackKeywords(record: Pick<MemoryRecord, 'finding' | 'condition' | 'exception' | 'aliases'>): string[] {
  const out = new Set<string>()
  for (const a of record.aliases ?? []) {
    if (/^[A-Za-z_][A-Za-z0-9_.:-]{2,}$/.test(a.trim())) out.add(a.trim())
  }
  const text = `${record.finding} ${record.condition} ${record.exception}`
  for (const m of text.matchAll(/\b(?:[A-Z][A-Z0-9_]{2,}|[A-Z][a-z0-9]+[A-Z][a-zA-Z0-9]*|[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9.]+)\b/g)) {
    out.add(m[0])
  }
  return [...out]
}

function daysUntil(expiresOn: string, today: string): number | null {
  const exp = Date.parse(`${expiresOn}T00:00:00Z`)
  const cur = Date.parse(`${today}T00:00:00Z`)
  if (!Number.isFinite(exp) || !Number.isFinite(cur)) return null
  return Math.round((exp - cur) / DAY_MS)
}

/**
 * Run AST-aware Drift Detection on a single memory record against a repository root.
 */
export function checkAstDriftForRecord(
  record: MemoryRecord,
  repoRoot: string,
  { today = new Date().toISOString().slice(0, 10) }: { today?: string } = {},
): AstDriftCheckResult {
  const remaining = daysUntil(record.expiresOn, today)
  const expiringSoon = remaining !== null && remaining <= EXPIRING_SOON_DAYS
  const base = {
    memoryId: record.memoryId,
    project: record.project,
    topic: record.topic,
    kind: record.kind,
    revision: record.revision,
    evidence: record.evidence,
    expiresOn: record.expiresOn,
    daysUntilExpiry: remaining,
    expiringSoon,
  }

  const m = REF_PATTERN.exec(String(record.evidence || '').trim())
  if (!m) {
    return {
      ...base,
      status: 'invalid_ref',
      confidence: 'file-missing',
      reason: '证据引用格式无效（须为 file:line）',
      reasonEn: 'Invalid evidence reference format (must be file:line).',
      citedLine: null,
      totalLines: null,
      suggestedLine: null,
      suggestedEvidence: null,
      renamedTo: null,
      lineDelta: null,
      anchor: null,
      matchedSymbols: [],
    }
  }

  const filePath = m[1]!
  const citedLine = Number.parseInt(m[2]!, 10)
  const roots = [repoRoot, path.join(repoRoot, record.project)]
  let resolvedFile: string | null = null
  let matchedRoot = repoRoot
  for (const r of roots) {
    const f = safeResolveFile(r, filePath)
    if (f) { resolvedFile = f; matchedRoot = r; break }
  }

  if (!resolvedFile) {
    const renamed = detectGitRename(repoRoot, filePath)
    if (renamed) {
      const newAnchor = extractSymbolAnchor(repoRoot, `${renamed}:${citedLine}`)
      const targetLine = newAnchor?.startLine ?? citedLine
      return {
        ...base,
        status: 'renamed',
        confidence: 'git-renamed',
        reason: `证据文件已重命名为 ${renamed}`,
        reasonEn: `Evidence file was renamed to ${renamed}.`,
        citedLine,
        totalLines: null,
        suggestedLine: targetLine,
        suggestedEvidence: `${renamed}:${targetLine}`,
        renamedTo: renamed,
        lineDelta: targetLine - citedLine,
        anchor: newAnchor,
        matchedSymbols: newAnchor?.symbolPath ? [newAnchor.symbolPath] : [],
      }
    }
    return {
      ...base,
      status: 'missing',
      confidence: 'file-missing',
      reason: '证据文件不存在或已被删除',
      reasonEn: 'Evidence file not found (may have been deleted or moved).',
      citedLine,
      totalLines: null,
      suggestedLine: null,
      suggestedEvidence: null,
      renamedTo: null,
      lineDelta: null,
      anchor: null,
      matchedSymbols: [],
    }
  }

  const source = fs.readFileSync(resolvedFile, 'utf8')
  const lines = source.split(/\r?\n/)
  const totalLines = lines.length
  const blocks = parseStructuralSymbols(source, filePath)
  const storedAnchor = record.symbolAnchor ?? null
  const keywords = extractFallbackKeywords(record)

  // Strategy 1: Stored AST symbol anchor match (symbol path or content hash!)
  if (storedAnchor?.symbolPath) {
    const byPath = blocks.find(b => b.symbolPath === storedAnchor.symbolPath)
    if (byPath) {
      const hashChanged = Boolean(storedAnchor.contentHash && byPath.contentHash !== storedAnchor.contentHash)
      const moved = citedLine < byPath.startLine || citedLine > byPath.endLine
      const currentAnchor: SymbolAnchor = {
        filePath,
        language: detectLanguage(filePath),
        citedLine: byPath.startLine,
        symbolName: byPath.name,
        symbolKind: byPath.kind,
        symbolPath: byPath.symbolPath,
        startLine: byPath.startLine,
        endLine: byPath.endLine,
        contentHash: byPath.contentHash,
        normalizedSignature: byPath.signature,
      }
      if (!moved && !hashChanged) {
        return {
          ...base,
          status: 'verified',
          confidence: 'ast-exact',
          reason: `AST 符号 ${byPath.symbolPath} 位置与语义哈希均完全匹配`,
          reasonEn: `AST symbol ${byPath.symbolPath} and structural hash verified.`,
          citedLine,
          totalLines,
          suggestedLine: null,
          suggestedEvidence: null,
          renamedTo: null,
          lineDelta: 0,
          anchor: currentAnchor,
          matchedSymbols: [byPath.symbolPath],
        }
      }
      if (hashChanged) {
        const sugLine = moved ? byPath.startLine : citedLine
        return {
          ...base,
          status: 'symbol_modified',
          confidence: 'symbol-modified',
          reason: `AST 符号 ${byPath.symbolPath} 内部实现已变更（L${byPath.startLine}-L${byPath.endLine}），请复核记忆结论是否仍成立`,
          reasonEn: `Implementation inside AST symbol ${byPath.symbolPath} (L${byPath.startLine}-L${byPath.endLine}) changed; please re-verify.`,
          citedLine,
          totalLines,
          suggestedLine: sugLine,
          suggestedEvidence: `${filePath}:${sugLine}`,
          renamedTo: null,
          lineDelta: sugLine - citedLine,
          anchor: currentAnchor,
          matchedSymbols: [byPath.symbolPath],
        }
      }
      return {
        ...base,
        status: 'shifted',
        confidence: 'ast-shifted',
        reason: `AST 符号 ${byPath.symbolPath} 已整体移动至第 ${byPath.startLine} 行（语义哈希未变）`,
        reasonEn: `AST symbol ${byPath.symbolPath} moved to L${byPath.startLine} (structural hash unchanged).`,
        citedLine,
        totalLines,
        suggestedLine: byPath.startLine,
        suggestedEvidence: `${filePath}:${byPath.startLine}`,
        renamedTo: null,
        lineDelta: byPath.startLine - citedLine,
        anchor: currentAnchor,
        matchedSymbols: [byPath.symbolPath],
      }
    }
    // Maybe the symbol was renamed inside the same file — check exact structural content hash!
    if (storedAnchor.contentHash) {
      const byHash = blocks.find(b => b.contentHash === storedAnchor.contentHash)
      if (byHash) {
        return {
          ...base,
          status: 'shifted',
          confidence: 'ast-shifted',
          reason: `原符号 ${storedAnchor.symbolPath} 已重命名为 ${byHash.symbolPath}（第 ${byHash.startLine} 行，代码体未变）`,
          reasonEn: `Symbol ${storedAnchor.symbolPath} was renamed to ${byHash.symbolPath} at L${byHash.startLine} (body unchanged).`,
          citedLine,
          totalLines,
          suggestedLine: byHash.startLine,
          suggestedEvidence: `${filePath}:${byHash.startLine}`,
          renamedTo: null,
          lineDelta: byHash.startLine - citedLine,
          anchor: {
            filePath,
            language: detectLanguage(filePath),
            citedLine: byHash.startLine,
            symbolName: byHash.name,
            symbolKind: byHash.kind,
            symbolPath: byHash.symbolPath,
            startLine: byHash.startLine,
            endLine: byHash.endLine,
            contentHash: byHash.contentHash,
            normalizedSignature: byHash.signature,
          },
          matchedSymbols: [byHash.symbolPath],
        }
      }
    }
  }

  // Strategy 2: No stored AST anchor yet — match against live structural symbols + code keywords
  const liveAnchor = citedLine <= totalLines ? extractSymbolAnchor(matchedRoot, record.evidence) : null
  const windowStart = Math.max(1, citedLine - 10)
  const windowEnd = Math.min(totalLines, citedLine + 10)
  const windowText = lines.slice(windowStart - 1, windowEnd).join('\n').toLowerCase()
  const nearHits = keywords.filter(k => windowText.includes(k.toLowerCase()))

  if (citedLine > totalLines) {
    let bestLine: number | null = null
    let bestHits: string[] = []
    for (let i = 0; i < lines.length; i++) {
      const low = lines[i]!.toLowerCase()
      const hits = keywords.filter(k => low.includes(k.toLowerCase()))
      if (hits.length > bestHits.length) {
        bestHits = hits
        bestLine = i + 1
      }
    }
    return {
      ...base,
      status: 'out_of_range',
      confidence: 'line-bounds',
      reason: bestLine
        ? `引用行号 ${citedLine} 超出总行数（${totalLines}），关联符号出现在第 ${bestLine} 行`
        : `引用行号 ${citedLine} 超出当前文件总行数（${totalLines}）`,
      reasonEn: bestLine
        ? `Cited line L${citedLine} exceeds file length (${totalLines}); symbol detected at L${bestLine}.`
        : `Cited line L${citedLine} exceeds file length (${totalLines}).`,
      citedLine,
      totalLines,
      suggestedLine: bestLine,
      suggestedEvidence: bestLine ? `${filePath}:${bestLine}` : null,
      renamedTo: null,
      lineDelta: bestLine ? bestLine - citedLine : null,
      anchor: bestLine ? extractSymbolAnchor(matchedRoot, `${filePath}:${bestLine}`) : null,
      matchedSymbols: bestHits,
    }
  }

  if (keywords.length && !nearHits.length) {
    let bestLine: number | null = null
    let bestHits: string[] = []
    for (let i = 0; i < lines.length; i++) {
      const low = lines[i]!.toLowerCase()
      const hits = keywords.filter(k => low.includes(k.toLowerCase()))
      if (hits.length > bestHits.length) {
        bestHits = hits
        bestLine = i + 1
      }
    }
    if (bestLine && Math.abs(bestLine - citedLine) > 10) {
      const movedAnchor = extractSymbolAnchor(matchedRoot, `${filePath}:${bestLine}`)
      return {
        ...base,
        status: 'shifted',
        confidence: movedAnchor?.symbolPath ? 'ast-shifted' : 'line-bounds',
        reason: `引用位置附近（±10 行）未命中关键标识，在第 ${bestLine} 行${movedAnchor?.symbolPath ? `（${movedAnchor.symbolPath}）` : ''}发现 ${bestHits.join(', ')}`,
        reasonEn: `Anchor symbol (${bestHits.join(', ')}) not found near L${citedLine}; detected at L${bestLine}${movedAnchor?.symbolPath ? ` (${movedAnchor.symbolPath})` : ''}.`,
        citedLine,
        totalLines,
        suggestedLine: bestLine,
        suggestedEvidence: `${filePath}:${bestLine}`,
        renamedTo: null,
        lineDelta: bestLine - citedLine,
        anchor: movedAnchor,
        matchedSymbols: bestHits,
      }
    }
  }

  return {
    ...base,
    status: 'verified',
    confidence: liveAnchor?.symbolPath ? 'ast-exact' : 'line-bounds',
    reason: liveAnchor?.symbolPath
      ? `源码有效，已自动绑定 AST 符号 ${liveAnchor.symbolPath}（L${liveAnchor.startLine}-L${liveAnchor.endLine}）`
      : `源码存在且行号有效（共 ${totalLines} 行）`,
    reasonEn: liveAnchor?.symbolPath
      ? `Verified and bound to AST symbol ${liveAnchor.symbolPath} (L${liveAnchor.startLine}-L${liveAnchor.endLine}).`
      : `Source file exists and line bounds are valid (${totalLines} lines).`,
    citedLine,
    totalLines,
    suggestedLine: null,
    suggestedEvidence: null,
    renamedTo: null,
    lineDelta: 0,
    anchor: liveAnchor,
    matchedSymbols: nearHits.length ? nearHits : (liveAnchor?.symbolPath ? [liveAnchor.symbolPath] : []),
  }
}

export function checkAstDriftBatch(
  records: MemoryRecord[],
  repoRoot: string,
  options?: { today?: string },
): {
  summary: {
    verified: number
    shifted: number
    symbolModified: number
    renamed: number
    outOfRange: number
    missing: number
    driftedTotal: number
    expiringSoon: number
  }
  items: AstDriftCheckResult[]
} {
  const summary = {
    verified: 0,
    shifted: 0,
    symbolModified: 0,
    renamed: 0,
    outOfRange: 0,
    missing: 0,
    driftedTotal: 0,
    expiringSoon: 0,
  }
  const items = records.map(r => {
    const res = checkAstDriftForRecord(r, repoRoot, options)
    if (res.expiringSoon) summary.expiringSoon++
    if (res.status === 'verified') summary.verified++
    else if (res.status === 'shifted') { summary.shifted++; summary.driftedTotal++ }
    else if (res.status === 'symbol_modified') { summary.symbolModified++; summary.driftedTotal++ }
    else if (res.status === 'renamed') { summary.renamed++; summary.driftedTotal++ }
    else if (res.status === 'out_of_range') { summary.outOfRange++; summary.driftedTotal++ }
    else { summary.missing++; summary.driftedTotal++ }
    return res
  })
  return { summary, items }
}
