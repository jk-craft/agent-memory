/**
 * Agent Memory v4.0 — Three-Stage Modern Hybrid Retrieval Engine
 *
 * Replaces brittle hand-crafted regex walls with a clean, language-agnostic 3-stage pipeline:
 *   Stage 1 (Multi-Channel Recall):
 *     - Channel A: Code-Aware FTS5 BM25 (CamelCase / snake_case / dot.notation + CJK bigrams)
 *     - Channel B: Embedded Float32 Vector Cosine (Pluggable Ollama / OpenAI-compatible / Custom)
 *     - Channel C: Knowledge Graph 1-Hop / 2-Hop Expansion via SQLite Recursive CTE
 *   Stage 2 (Reciprocal Rank Fusion — RRF + Anti-Hallucination Gate):
 *     - Combines channels via RRF `w / (k + rank)` and enforces strict relevance coverage
 *   Stage 3 (Optional Semantic Reranker / MCP Sampling Verification Hook):
 *     - Clean async hook for local rerankers or MCP `sampling/createMessage`
 */

import type {
  BiTemporalRevision,
  EmbeddingProvider,
  EmbeddingProviderConfig,
  HybridRecallHit,
  HybridRecallResult,
} from '../types/memory.ts'
import type { SqliteMemoryEngine } from '../storage/sqlite-engine.ts'
import { tokenizeCodeText } from './tokenizer.ts'

const RRF_K = 60
const FTS_WEIGHT = 1.0
const VECTOR_WEIGHT = 1.05
const GRAPH_WEIGHT = 0.45

export function createEmbeddingProvider(config: EmbeddingProviderConfig): EmbeddingProvider | null {
  if (!config || config.provider === 'none') return null
  const timeoutMs = config.timeoutMs ?? 8000

  if (config.provider === 'ollama') {
    const endpoint = (config.endpoint || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, '')
    const model = config.model || 'nomic-embed-text'
    return {
      name: `ollama:${model}`,
      async embed(texts: string[]): Promise<Float32Array[]> {
        const res = await fetch(`${endpoint}/api/embed`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model, input: texts }),
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (!res.ok) throw new Error(`Ollama embed HTTP ${res.status}`)
        const data = await res.json() as { embeddings?: number[][] }
        if (!Array.isArray(data.embeddings)) throw new Error('Invalid Ollama embeddings response')
        return data.embeddings.map(arr => Float32Array.from(arr))
      },
    }
  }

  if (config.provider === 'openai-compatible') {
    const endpoint = (config.endpoint || 'https://api.openai.com/v1').replace(/\/$/, '')
    const model = config.model || 'text-embedding-3-small'
    const apiKeyEnv = config.apiKeyEnv || 'OPENAI_API_KEY'
    return {
      name: `openai:${model}`,
      async embed(texts: string[]): Promise<Float32Array[]> {
        const apiKey = process.env[apiKeyEnv]
        if (!apiKey) throw new Error(`Missing embedding API key in env ${apiKeyEnv}`)
        const res = await fetch(`${endpoint}/embeddings`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({ model, input: texts }),
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (!res.ok) throw new Error(`Embedding API HTTP ${res.status}`)
        const data = await res.json() as { data?: Array<{ embedding: number[]; index: number }> }
        if (!Array.isArray(data.data)) throw new Error('Invalid OpenAI-compatible embeddings response')
        return data.data
          .slice()
          .sort((a, b) => a.index - b.index)
          .map(item => Float32Array.from(item.embedding))
      },
    }
  }

  return null
}

function recordEmbeddingText(r: BiTemporalRevision): string {
  return `${r.topic} | ${r.condition} | ${r.finding} | ${r.exception} | ${r.evidence} | ${r.aliases.join(' ')}`
}

export interface HybridRecallOptions {
  project?: string | null
  today?: string
  limit?: number
  enableGraphExpansion?: boolean
  graphDepth?: number
  embeddingProvider?: EmbeddingProvider | null
  minVectorSimilarity?: number
  rerank?: (query: string, hits: HybridRecallHit[]) => Promise<HybridRecallHit[]>
}

/**
 * Execute the Three-Stage Modern Hybrid Retrieval pipeline against SQLite WAL.
 */
export async function hybridRecall(
  engine: SqliteMemoryEngine,
  query: string,
  options: HybridRecallOptions = {},
): Promise<HybridRecallResult> {
  const start = performance.now()
  const project = options.project && options.project !== 'all' ? options.project : null
  const today = options.today ?? new Date().toISOString().slice(0, 10)
  const limit = options.limit ?? 5
  const tokens = tokenizeCodeText(query)
  const provider = options.embeddingProvider ?? null
  const enableGraph = options.enableGraphExpansion ?? true

  interface CandidateAcc {
    memory: BiTemporalRevision
    score: number
    ftsRank: number | null
    vectorRank: number | null
    vectorSimilarity: number | null
    graphHop: number | null
    matchedTokens: Set<string>
    channels: Set<'fts' | 'vector' | 'graph'>
  }

  const acc = new Map<string, CandidateAcc>()
  const ensure = (rev: BiTemporalRevision): CandidateAcc => {
    let item = acc.get(rev.memoryId)
    if (!item) {
      item = {
        memory: rev,
        score: 0,
        ftsRank: null,
        vectorRank: null,
        vectorSimilarity: null,
        graphHop: null,
        matchedTokens: new Set<string>(),
        channels: new Set(),
      }
      acc.set(rev.memoryId, item)
    }
    return item
  }

  // Stage 1A: Code-Aware FTS5 BM25
  const ftsHits = engine.searchFts(query, { project, today, limit: limit * 3 })
  ftsHits.forEach((hit, idx) => {
    const rank = idx + 1
    const item = ensure(hit.revision)
    item.ftsRank = rank
    item.channels.add('fts')
    for (const t of hit.matchedTokens) item.matchedTokens.add(t)
    const coverageBoost = tokens.length ? (hit.matchedTokens.length / tokens.length) : 0
    item.score += (FTS_WEIGHT / (RRF_K + rank)) * (1 + 0.5 * coverageBoost)
  })

  // Stage 1B: Pluggable Vector Embeddings (lazy-indexed inside SQLite BLOBs)
  let usedVector = false
  if (provider) {
    const activeList = engine.listActive({ project, today })
    if (activeList.length) {
      // Lazily ensure vectors exist for active records under this provider model
      const existingCheck = engine.searchVectors(new Float32Array([1]), {
        model: provider.name,
        project,
        today,
        limit: activeList.length,
        minSimilarity: -2,
      })
      const indexedIds = new Set(existingCheck.map(x => `${x.revision.memoryId}@${x.revision.revision}`))
      const missing = activeList.filter(r => !indexedIds.has(`${r.memoryId}@${r.revision}`))
      if (missing.length) {
        const vecs = await provider.embed(missing.map(recordEmbeddingText))
        missing.forEach((rev, i) => {
          const vec = vecs[i]
          if (vec) engine.upsertVector(rev.memoryId, rev.revision, provider.name, vec)
        })
      }
      const [queryVec] = await provider.embed([query])
      if (queryVec) {
        usedVector = true
        const vecHits = engine.searchVectors(queryVec, {
          model: provider.name,
          project,
          today,
          limit: limit * 3,
          minSimilarity: options.minVectorSimilarity ?? 0.42,
        })
        vecHits.forEach((hit, idx) => {
          const rank = idx + 1
          const item = ensure(hit.revision)
          item.vectorRank = rank
          item.vectorSimilarity = Number(hit.similarity.toFixed(4))
          item.channels.add('vector')
          item.score += (VECTOR_WEIGHT / (RRF_K + rank)) * (0.8 + 0.4 * hit.similarity)
        })
      }
    }
  }

  // Stage 1C: Knowledge Graph 1-Hop / 2-Hop Expansion from top seed hits
  let usedGraph = false
  if (enableGraph && acc.size > 0) {
    const seeds = [...acc.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
    const activeById = new Map(engine.listActive({ project, today }).map(r => [r.memoryId, r]))
    const graphDepth = options.graphDepth ?? 2
    for (const seed of seeds) {
      const hood = engine.getNeighborhood(seed.memory.memoryId, graphDepth)
      hood.relatedMemoryIds.forEach((relId, idx) => {
        const rev = activeById.get(relId)
        if (!rev) return
        usedGraph = true
        const item = ensure(rev)
        item.channels.add('graph')
        item.graphHop = item.graphHop === null ? 1 : Math.min(item.graphHop, 1)
        item.score += GRAPH_WEIGHT / (RRF_K + idx + 1)
      })
    }
  }

  // Stage 2: RRF Ranking & Anti-Hallucination Gate
  let ranked: HybridRecallHit[] = [...acc.values()]
    .filter(item => {
      // Must pass lexical token match, strong semantic vector similarity, or explicit graph expansion from a strong seed
      if (item.channels.has('fts')) {
        if (tokens.length >= 2 && item.matchedTokens.size === 0) return false
        return true
      }
      if (item.channels.has('vector') && (item.vectorSimilarity ?? 0) >= (options.minVectorSimilarity ?? 0.45)) {
        return true
      }
      return item.channels.has('graph')
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(item => ({
      memory: item.memory,
      score: Number(item.score.toFixed(5)),
      ftsRank: item.ftsRank,
      vectorRank: item.vectorRank,
      vectorSimilarity: item.vectorSimilarity,
      graphHop: item.graphHop,
      matchedTokens: [...item.matchedTokens],
      channels: [...item.channels],
    }))

  // Stage 3: Optional Semantic Reranker / MCP Sampling Verification
  if (options.rerank && ranked.length > 0) {
    ranked = await options.rerank(query, ranked)
  }

  const latencyMs = Number((performance.now() - start).toFixed(2))
  const mode = usedVector
    ? 'fts+vector+graph'
    : usedGraph
      ? 'fts+graph'
      : 'fts'

  return {
    status: ranked.length > 0 ? 'HIT' : 'MISS',
    query,
    tokens,
    mode,
    provider: provider ? provider.name : 'builtin-fts5',
    latencyMs,
    hits: ranked,
  }
}
