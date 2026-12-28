/**
 * Agent Memory v4.1 — Cognitive Sleep Consolidation & Unified 4-Tier Recall Engine
 *
 * Implements the true 2026 Agent Memory lifecycle loop:
 *   1. EXTRACT     — Distill structured Semantic Triples from Episodic experiences (rule-based + optional LLM)
 *   2. RESOLVE     — Bi-temporally supersede outdated conflicting `(subject, predicate)` facts
 *   3. REINFORCE   — Spaced-repetition activation boost on recall (Ebbinghaus / ACT-R curve)
 *   4. PROMOTE     — Automatically synthesize Procedural rule candidates when similar Episodes recur
 *                    (or reach high reinforcement + verified live code anchor)
 *   5. DECAY       — Archive low-activation cold episodes so memory stays sharp and clutter-free
 */

import type {
  AssertTripleInput,
  CognitiveConsolidationReport,
  CognitiveRecallBundle,
  EpisodicMemory,
  PromotionCandidate,
} from '../types/memory.ts'
import type { SqliteMemoryEngine } from '../storage/sqlite-engine.ts'
import { hybridRecall, type HybridRecallOptions } from '../retrieval/hybrid-engine.ts'
import { tokenizeCodeText } from '../retrieval/tokenizer.ts'
import { extractSymbolAnchor } from '../drift/ast-anchor.ts'

const TRIPLE_PATTERNS: Array<{
  regex: RegExp
  build: (m: RegExpMatchArray) => { subject: string; predicate: string; object: string } | null
}> = [
  // "payment-service migrated from Redis to Valkey" / "auth-api switched to OAuth2"
  {
    regex: /\b([A-Za-z][A-Za-z0-9_.-]{1,36})\s+(?:migrated|switched|moved)\s+(?:from\s+[A-Za-z0-9_.-]+\s+)?to\s+([A-Za-z0-9_.-]{2,36})\b/gi,
    build: m => ({ subject: m[1]!, predicate: 'uses', object: m[2]! }),
  },
  // "WorkerPool uses ABORT" / "GatewayHttpClient requires IDEM_KEY"
  {
    regex: /\b([A-Za-z][A-Za-z0-9_.-]{1,36})\s+(uses|requires|avoids|forbids|depends_on|returns)\s+([A-Za-z0-9_.:-]{2,36})\b/gi,
    build: m => ({ subject: m[1]!, predicate: m[2]!.toLowerCase(), object: m[3]! }),
  },
  // Chinese: "支付服务 改用 Valkey" / "缓存层 迁移到 Valkey" / "线程池 必须使用 ABORT"
  {
    regex: /([\p{Script=Han}A-Za-z0-9_.-]{2,20})\s*(?:改用|切换为|迁移到|采用|使用)\s*([A-Za-z0-9_.-]{2,32}|[\p{Script=Han}]{2,12})/gu,
    build: m => ({ subject: m[1]!, predicate: 'uses', object: m[2]! }),
  },
  {
    regex: /([\p{Script=Han}A-Za-z0-9_.-]{2,20})\s*(?:严禁使用|禁止使用|不要用)\s*([A-Za-z0-9_.-]{2,32}|[\p{Script=Han}]{2,12})/gu,
    build: m => ({ subject: m[1]!, predicate: 'forbids', object: m[2]! }),
  },
]

/**
 * Deterministic zero-dependency semantic triple extraction from episode text.
 */
export function extractTriplesFromEpisode(ep: EpisodicMemory): AssertTripleInput[] {
  const text = `${ep.goal}. ${ep.resolution}`
  const found: AssertTripleInput[] = []
  const seen = new Set<string>()
  const primaryEvidence = ep.files[0] && /^.+:\d+$/.test(ep.files[0]) ? ep.files[0] : null

  for (const rule of TRIPLE_PATTERNS) {
    for (const m of text.matchAll(rule.regex)) {
      const built = rule.build(m)
      if (!built) continue
      const key = `${built.subject.toLowerCase()}|${built.predicate}|${built.object.toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      found.push({
        project: ep.project,
        subject: built.subject,
        predicate: built.predicate,
        object: built.object,
        confidence: ep.outcome === 'solved' ? 0.85 : 0.65,
        sourceEpisodeId: ep.episodeId,
        evidence: primaryEvidence,
        validFrom: ep.createdAt,
      })
    }
  }
  return found
}

function slugifyTopic(raw: string): string {
  const ascii = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return ascii.length >= 3 ? ascii : `lesson-${Math.abs(hashSimple(raw)).toString(36).slice(0, 8)}`
}

function hashSimple(str: string): number {
  let h = 0
  for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0
  return h
}

function episodeClusterKey(ep: EpisodicMemory): string {
  const anchorFile = (ep.files[0] || '').split(':')[0]?.toLowerCase() || ''
  const topSym = (ep.symbols[0] || '').toLowerCase()
  if (anchorFile && topSym) return `${ep.project}|${anchorFile}|${topSym}`
  if (anchorFile) return `${ep.project}|file:${anchorFile}`
  const toks = tokenizeCodeText(ep.goal).slice(0, 3).sort().join('_')
  return `${ep.project}|tok:${toks || ep.episodeId}`
}

function clampText(text: string, maxLen = 156): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length <= maxLen ? clean : `${clean.slice(0, maxLen - 1)}…`
}

export interface ConsolidationOptions {
  project?: string | null
  nowIso?: string
  decayThreshold?: number
  minRecurrenceForPromotion?: number
  minRecallCountForFastPromotion?: number
  repoRoot?: string | null
  /** Optional pluggable LLM/Ollama triple extractor to augment deterministic extraction */
  llmExtractTriples?: (episode: EpisodicMemory) => Promise<AssertTripleInput[]>
}

/**
 * Execute the full 4-Tier Cognitive Sleep Consolidation Cycle:
 *   Extract -> Resolve/Supersede -> Reinforce/Decay -> Auto-Promote Episodic to Procedural!
 */
export async function runCognitiveConsolidation(
  engine: SqliteMemoryEngine,
  options: ConsolidationOptions = {},
): Promise<CognitiveConsolidationReport> {
  const nowIso = options.nowIso ?? new Date().toISOString()
  const project = options.project && options.project !== 'all' ? options.project : null
  const decayThreshold = options.decayThreshold ?? 0.22
  const minRecurrence = options.minRecurrenceForPromotion ?? 2
  const fastRecallThreshold = options.minRecallCountForFastPromotion ?? 3

  const coreBlocks = engine.ensureDefaultCoreBlocks(nowIso)
  const episodes = engine.listEpisodes({ project, includeArchived: false, limit: 500, nowIso })

  let triplesExtracted = 0
  let triplesSuperseded = 0
  const archivedEpisodeIds: string[] = []
  const survivingSolved: EpisodicMemory[] = []

  // Step 1 & 2: Extract Semantic Triples + Bi-Temporal Supersession; Step 5: Decay cold episodes
  for (const ep of episodes) {
    const triples = [
      ...extractTriplesFromEpisode(ep),
      ...(options.llmExtractTriples ? await options.llmExtractTriples(ep) : []),
    ]
    for (const t of triples) {
      const res = engine.assertTriple(t, nowIso)
      if (res.action === 'inserted' || res.action === 'superseded') triplesExtracted++
      if (res.action === 'superseded') triplesSuperseded += res.supersededTriples.length
    }

    // Ebbinghaus Decay: archive stale low-activation episodes
    const shouldArchive =
      (ep.activation < decayThreshold && ep.recallCount === 0) ||
      (ep.activation < decayThreshold * 0.65)
    if (shouldArchive) {
      engine.archiveEpisode(ep.episodeId)
      archivedEpisodeIds.push(ep.episodeId)
    } else if (ep.outcome === 'solved' && !ep.promotedMemoryId) {
      survivingSolved.push(ep)
    }
  }

  // Step 4: Promote recurring or heavily reinforced Episodic lessons into Procedural Rule Candidates
  const clusters = new Map<string, EpisodicMemory[]>()
  for (const ep of survivingSolved) {
    const key = episodeClusterKey(ep)
    if (!clusters.has(key)) clusters.set(key, [])
    clusters.get(key)!.push(ep)
  }

  const promotionCandidates: PromotionCandidate[] = []
  for (const group of clusters.values()) {
    const totalRecalls = group.reduce((s, e) => s + e.recallCount, 0)
    const avgActivation = Number((group.reduce((s, e) => s + e.activation, 0) / group.length).toFixed(3))
    const qualifies = group.length >= minRecurrence || totalRecalls >= fastRecallThreshold
    if (!qualifies) continue

    const lead = group.slice().sort((a, b) => b.activation - a.activation)[0]!
    const rawEvidence = group.flatMap(e => e.files).find(f => /^.+:\d+$/.test(f)) || null
    let verifiedEvidence = rawEvidence
    if (verifiedEvidence && options.repoRoot) {
      const anchor = extractSymbolAnchor(options.repoRoot, verifiedEvidence)
      if (!anchor) verifiedEvidence = null
    }
    if (!verifiedEvidence) continue // Procedural rules still require a valid file:line anchor!

    const uniqueFailures = [...new Set(group.flatMap(e => e.failures))].slice(0, 2)
    const topicSeed = lead.symbols[0] || lead.goal
    promotionCandidates.push({
      project: lead.project,
      topic: slugifyTopic(topicSeed),
      kind: uniqueFailures.length ? 'diagnostic' : 'procedure',
      condition: clampText(lead.goal),
      finding: clampText(lead.resolution),
      exception: clampText(uniqueFailures.length ? `Avoid failed paths: ${uniqueFailures.join('; ')}` : 'Verify against latest live code before applying'),
      evidence: verifiedEvidence,
      sourceEpisodeIds: group.map(e => e.episodeId),
      recurrence: group.length,
      avgActivation,
    })
  }

  return {
    runAt: nowIso,
    project: project ?? 'all',
    decayedCount: archivedEpisodeIds.length,
    archivedEpisodeIds,
    activeEpisodes: episodes.length - archivedEpisodeIds.length,
    triplesExtracted,
    triplesSuperseded,
    promotionCandidates,
    coreBlockCount: coreBlocks.length,
  }
}

/**
 * Unified 4-Tier Cognitive Recall:
 *   Tier 1 (Core Working Memory — 0ms always-hot)
 * + Tier 2 (Episodic Memory — Ebbinghaus activation-weighted & spaced-repetition reinforced)
 * + Tier 3 (Semantic Triples — active bi-temporal entity facts)
 * + Tier 4 (Procedural Rules — code-anchored hybrid FTS5 + Vector + Graph + RRF)
 */
export async function cognitiveRecall(
  engine: SqliteMemoryEngine,
  query: string,
  options: HybridRecallOptions & { reinforceEpisodes?: boolean; nowIso?: string } = {},
): Promise<CognitiveRecallBundle> {
  const start = performance.now()
  const project = options.project && options.project !== 'all' ? options.project : null
  const nowIso = options.nowIso ?? new Date().toISOString()

  const coreBlocks = engine.listCoreBlocks().filter(b => b.content.trim().length > 0)
  const episodes = engine.searchEpisodes(query, {
    project,
    limit: options.limit ?? 5,
    reinforce: options.reinforceEpisodes ?? true,
    nowIso,
  })
  const semanticTriples = engine.searchTriples(query, { project, limit: 8 })
  const procedural = await hybridRecall(engine, query, options)

  return {
    query,
    project: project ?? 'all',
    coreBlocks,
    episodes,
    semanticTriples,
    proceduralRules: procedural.hits,
    latencyMs: Number((performance.now() - start).toFixed(2)),
  }
}
