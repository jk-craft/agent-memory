/**
 * Agent Memory v4.0 — Code-Aware Multilingual Tokenizer
 * Splits CamelCase, PascalCase, snake_case, kebab-case, and dot.notation identifiers
 * alongside CJK bigrams so natural-language queries match code symbols cleanly
 * (e.g. "rate limit" matches `ApiRateLimiter`, `RATE_TOO_FAST`, `gateway.retry.max`)
 * with zero external runtime dependencies.
 */

const EN_STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'done', 'have', 'has', 'had',
  'what', 'why', 'how', 'when', 'where', 'which', 'who', 'whom', 'whose',
  'can', 'could', 'should', 'would', 'will', 'shall', 'may', 'might', 'must',
  'this', 'that', 'these', 'those', 'it', 'its', 'they', 'them', 'we', 'our', 'you', 'your',
  'of', 'in', 'on', 'at', 'to', 'for', 'from', 'with', 'by', 'about', 'into', 'as', 'and', 'or', 'but', 'if', 'then',
  'use', 'using', 'used', 'work', 'works', 'working', 'explain', 'describe', 'tell', 'me', 'please',
])

const ZH_FILLER = /介绍一下|解释一下|说明一下|讲一下|说一下|查一下|看一下|为什么|会不会|能不能|是不是|有没有|要不要|怎么回事|怎么办|什么意思|啥意思|什么是|是什么|有哪些|有什么|干什么|做什么|怎么用|如何用|用什么|干嘛|怎么|如何|是否|什么|哪个|哪些|一下|请问|告诉我|帮我|关于|这个|那个|时候|应该|可以|需要|的|吗|呢|了|啊|呀|嘛/g

const CJK_RUN = /[\p{Script=Han}]{2,}/gu
const IDENT_RUN = /[A-Za-z0-9][A-Za-z0-9_./:-]*/g

/**
 * Split a single code identifier into sub-tokens while preserving the original identifier.
 * Example: `ApiRateLimiter` -> [`apiratelimiter`, `api`, `rate`, `limiter`]
 * Example: `RATE_TOO_FAST` -> [`rate_too_fast`, `rate`, `too`, `fast`]
 * Example: `gateway.retry.max` -> [`gateway.retry.max`, `gateway`, `retry`, `max`]
 */
export function splitCodeIdentifier(raw: string): string[] {
  const out = new Set<string>()
  const clean = raw.replace(/^[:./-]+|[:./-]+$/g, '')
  if (!clean) return []
  const lower = clean.toLowerCase()
  if (lower.length >= 2) out.add(lower)

  // Split by delimiters (_, -, ., /, :)
  const delimParts = clean.split(/[_\-./:]+/).filter(Boolean)
  for (const part of delimParts) {
    const pLow = part.toLowerCase()
    if (pLow.length >= 2) out.add(pLow)

    // Split CamelCase / PascalCase / acronyms (HTTPServer -> HTTP, Server; retryMax -> retry, Max)
    const camelParts = part
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .split(/\s+/)
      .filter(Boolean)
    for (const cp of camelParts) {
      const cLow = cp.toLowerCase()
      if (cLow.length >= 2) out.add(cLow)
    }
  }
  return [...out]
}

/**
 * Generate CJK bigrams + full short phrases for FTS5 matching without external CJK segmenters.
 */
export function extractCjkTokens(text: string): string[] {
  const out = new Set<string>()
  const cleaned = text.replace(ZH_FILLER, ' ')
  for (const match of cleaned.matchAll(CJK_RUN)) {
    const run = match[0]
    if (run.length <= 6) out.add(run)
    for (let i = 0; i < run.length - 1; i++) {
      out.add(run.slice(i, i + 2))
    }
  }
  return [...out]
}

/**
 * Tokenize arbitrary bilingual + code text into deduplicated normalized search terms.
 */
export function tokenizeCodeText(text: string, { dropStopwords = true } = {}): string[] {
  const normalized = String(text || '').normalize('NFKC')
  const tokens = new Set<string>()

  for (const match of normalized.matchAll(IDENT_RUN)) {
    for (const sub of splitCodeIdentifier(match[0])) {
      if (dropStopwords && EN_STOPWORDS.has(sub)) continue
      if (sub.length >= 2) tokens.add(sub)
    }
  }

  for (const cjk of extractCjkTokens(normalized)) {
    tokens.add(cjk)
  }

  return [...tokens]
}

/**
 * Build a space-delimited FTS5 token string from structured memory fields.
 */
export function buildIndexDocument(fields: {
  topic: string
  condition: string
  finding: string
  exception: string
  evidence: string
  aliases?: string[]
  symbolPath?: string | null
}): string {
  const parts = [
    fields.topic,
    ...(fields.aliases ?? []),
    fields.symbolPath ?? '',
    fields.finding,
    fields.condition,
    fields.exception,
    fields.evidence,
  ]
  const all = new Set<string>()
  for (const p of parts) {
    for (const tok of tokenizeCodeText(p, { dropStopwords: false })) {
      all.add(tok)
    }
  }
  return [...all].join(' ')
}

/**
 * Escape a token safely for SQLite FTS5 MATCH queries.
 */
export function escapeFtsToken(token: string): string {
  return `"${token.replace(/"/g, '""')}"`
}
