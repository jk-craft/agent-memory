/**
 * Agent Memory v4.0 — Unified SQLite WAL Storage, Bi-Temporal Ledger & Knowledge Graph Engine
 *
 * Replaces scattered JSON caches + directory locks with a single ACID SQLite WAL database:
 *  1. `memory_revisions` — Bi-temporal immutable snapshots (`valid_from`/`valid_to` + `recorded_at`)
 *  2. `memory_fts`       — Auto-synced FTS5 index kept consistent via SQLite triggers (code-aware tokens)
 *  3. `graph_nodes` & `graph_edges` — Embedded Knowledge Graph with `WITH RECURSIVE` multi-hop CTEs
 *  4. `memory_vectors`   — Native Float32Array BLOB embeddings with pure-JS cosine search (0 C++ addons)
 */

import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type {
  AssertTripleInput,
  AssertTripleResult,
  BiTemporalRevision,
  CoreBlockHistoryEntry,
  CoreMemoryBlock,
  EpisodeOutcome,
  EpisodicMemory,
  GraphEdge,
  GraphEdgeRelation,
  GraphNeighborhood,
  GraphNode,
  GraphNodeType,
  LogEpisodeInput,
  MemoryKind,
  MemoryRecord,
  MemorySource,
  SemanticTriple,
  TrustLevel,
} from '../types/memory.ts'
import { randomUUID } from 'node:crypto'
import { buildIndexDocument, escapeFtsToken, tokenizeCodeText } from '../retrieval/tokenizer.ts'

const SCHEMA_VERSION = 5

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS engine_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  memory_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  project TEXT NOT NULL,
  topic TEXT NOT NULL,
  kind TEXT NOT NULL,
  condition_text TEXT NOT NULL,
  finding_text TEXT NOT NULL,
  exception_text TEXT NOT NULL,
  evidence TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  sources_json TEXT NOT NULL DEFAULT '[]',
  expires_on TEXT NOT NULL,
  trust_level TEXT NOT NULL DEFAULT 'human-approved',
  withdrawn INTEGER NOT NULL DEFAULT 0,
  symbol_path TEXT,
  content_hash TEXT,
  search_tokens TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  recorded_at TEXT NOT NULL,
  superseded_by INTEGER,
  UNIQUE(memory_id, revision)
);

CREATE INDEX IF NOT EXISTS idx_revisions_active
  ON memory_revisions(project, withdrawn, valid_to, expires_on);

CREATE INDEX IF NOT EXISTS idx_revisions_memory_id
  ON memory_revisions(memory_id, revision DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
  memory_id UNINDEXED,
  project UNINDEXED,
  topic,
  finding,
  condition,
  exception,
  evidence,
  search_tokens,
  content='memory_revisions',
  content_rowid='id',
  tokenize='unicode61'
);

CREATE TRIGGER IF NOT EXISTS trg_memory_revisions_ai AFTER INSERT ON memory_revisions BEGIN
  INSERT INTO memory_fts(rowid, memory_id, project, topic, finding, condition, exception, evidence, search_tokens)
  VALUES (new.id, new.memory_id, new.project, new.topic, new.finding_text, new.condition_text, new.exception_text, new.evidence, new.search_tokens);
END;

CREATE TRIGGER IF NOT EXISTS trg_memory_revisions_ad AFTER DELETE ON memory_revisions BEGIN
  INSERT INTO memory_fts(memory_fts, rowid, memory_id, project, topic, finding, condition, exception, evidence, search_tokens)
  VALUES ('delete', old.id, old.memory_id, old.project, old.topic, old.finding_text, old.condition_text, old.exception_text, old.evidence, old.search_tokens);
END;

CREATE TRIGGER IF NOT EXISTS trg_memory_revisions_au AFTER UPDATE ON memory_revisions BEGIN
  INSERT INTO memory_fts(memory_fts, rowid, memory_id, project, topic, finding, condition, exception, evidence, search_tokens)
  VALUES ('delete', old.id, old.memory_id, old.project, old.topic, old.finding_text, old.condition_text, old.exception_text, old.evidence, old.search_tokens);
  INSERT INTO memory_fts(rowid, memory_id, project, topic, finding, condition, exception, evidence, search_tokens)
  VALUES (new.id, new.memory_id, new.project, new.topic, new.finding_text, new.condition_text, new.exception_text, new.evidence, new.search_tokens);
END;

CREATE TABLE IF NOT EXISTS graph_nodes (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  label TEXT NOT NULL,
  project TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_graph_nodes_type ON graph_nodes(type, project);

CREATE TABLE IF NOT EXISTS graph_edges (
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  relation TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 1.0,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  PRIMARY KEY (source_id, target_id, relation),
  FOREIGN KEY (source_id) REFERENCES graph_nodes(id) ON DELETE CASCADE,
  FOREIGN KEY (target_id) REFERENCES graph_nodes(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_graph_edges_target ON graph_edges(target_id, relation);

CREATE TABLE IF NOT EXISTS memory_vectors (
  memory_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  model TEXT NOT NULL,
  dims INTEGER NOT NULL,
  vector_blob BLOB NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (memory_id, revision, model)
);

-- Tier 1: Core Working Memory Blocks (Letta/MemGPT self-editing always-hot context blocks)
CREATE TABLE IF NOT EXISTS core_memory_blocks (
  block_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  char_limit INTEGER NOT NULL DEFAULT 1500,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT 'system'
);

CREATE TABLE IF NOT EXISTS core_block_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  block_key TEXT NOT NULL,
  version INTEGER NOT NULL,
  operation TEXT NOT NULL,
  previous_content TEXT NOT NULL,
  new_content TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

-- Tier 2: Episodic Memory (cross-session trial-and-error experiences with Ebbinghaus activation)
CREATE TABLE IF NOT EXISTS episodic_memories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  episode_id TEXT NOT NULL UNIQUE,
  project TEXT NOT NULL,
  session_id TEXT,
  goal TEXT NOT NULL,
  attempts_json TEXT NOT NULL DEFAULT '[]',
  failures_json TEXT NOT NULL DEFAULT '[]',
  resolution TEXT NOT NULL,
  files_json TEXT NOT NULL DEFAULT '[]',
  symbols_json TEXT NOT NULL DEFAULT '[]',
  outcome TEXT NOT NULL DEFAULT 'solved',
  importance REAL NOT NULL DEFAULT 0.65,
  stability_days REAL NOT NULL DEFAULT 14.0,
  recall_count INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  promoted_memory_id TEXT,
  search_tokens TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_recalled_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_episodic_project ON episodic_memories(project, archived, last_recalled_at DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS episodic_fts USING fts5(
  episode_id UNINDEXED,
  project UNINDEXED,
  goal,
  failures,
  resolution,
  search_tokens,
  content='episodic_memories',
  content_rowid='id',
  tokenize='unicode61'
);

CREATE TRIGGER IF NOT EXISTS trg_episodic_ai AFTER INSERT ON episodic_memories BEGIN
  INSERT INTO episodic_fts(rowid, episode_id, project, goal, failures, resolution, search_tokens)
  VALUES (new.id, new.episode_id, new.project, new.goal, new.failures_json, new.resolution, new.search_tokens);
END;

CREATE TRIGGER IF NOT EXISTS trg_episodic_ad AFTER DELETE ON episodic_memories BEGIN
  INSERT INTO episodic_fts(episodic_fts, rowid, episode_id, project, goal, failures, resolution, search_tokens)
  VALUES ('delete', old.id, old.episode_id, old.project, old.goal, old.failures_json, old.resolution, old.search_tokens);
END;

CREATE TRIGGER IF NOT EXISTS trg_episodic_au AFTER UPDATE ON episodic_memories BEGIN
  INSERT INTO episodic_fts(episodic_fts, rowid, episode_id, project, goal, failures, resolution, search_tokens)
  VALUES ('delete', old.id, old.episode_id, old.project, old.goal, old.failures_json, old.resolution, old.search_tokens);
  INSERT INTO episodic_fts(rowid, episode_id, project, goal, failures, resolution, search_tokens)
  VALUES (new.id, new.episode_id, new.project, new.goal, new.failures_json, new.resolution, new.search_tokens);
END;

-- Tier 3: Bi-Temporal Semantic Fact Triples (Entity-Predicate-Object with auto-supersession)
CREATE TABLE IF NOT EXISTS semantic_triples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project TEXT NOT NULL,
  subject TEXT NOT NULL,
  predicate TEXT NOT NULL,
  object TEXT NOT NULL,
  subject_norm TEXT NOT NULL,
  predicate_norm TEXT NOT NULL,
  object_norm TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.85,
  source_episode_id TEXT,
  evidence TEXT,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  recorded_at TEXT NOT NULL,
  superseded_by INTEGER
);

CREATE INDEX IF NOT EXISTS idx_triples_active ON semantic_triples(project, valid_to, subject_norm, predicate_norm);
`

interface RevisionRow {
  id: number
  memory_id: string
  revision: number
  project: string
  topic: string
  kind: string
  condition_text: string
  finding_text: string
  exception_text: string
  evidence: string
  aliases_json: string
  sources_json: string
  expires_on: string
  trust_level: string
  withdrawn: number
  symbol_path: string | null
  content_hash: string | null
  valid_from: string
  valid_to: string | null
  recorded_at: string
  superseded_by: number | null
}

function rowToRevision(row: RevisionRow): BiTemporalRevision {
  return {
    memoryId: row.memory_id,
    revision: row.revision,
    project: row.project,
    topic: row.topic,
    kind: row.kind as MemoryKind,
    condition: row.condition_text,
    finding: row.finding_text,
    exception: row.exception_text,
    evidence: row.evidence,
    aliases: JSON.parse(row.aliases_json || '[]') as string[],
    sources: JSON.parse(row.sources_json || '[]') as MemorySource[],
    expiresOn: row.expires_on,
    trustLevel: (row.trust_level || 'human-approved') as TrustLevel,
    withdrawn: Boolean(row.withdrawn),
    symbolPath: row.symbol_path ?? null,
    contentHash: row.content_hash ?? null,
    validFrom: row.valid_from,
    validTo: row.valid_to ?? null,
    recordedAt: row.recorded_at,
    supersededBy: row.superseded_by ?? null,
  }
}

function extractFilePath(evidence: string): string | null {
  const m = /^(.+?):(\d+)$/.exec(String(evidence || '').trim())
  return m ? m[1]! : null
}

function extractGraphSymbols(record: {
  finding: string
  condition: string
  exception: string
  aliases?: string[]
  symbolPath?: string | null
}): string[] {
  const out = new Set<string>()
  if (record.symbolPath) out.add(record.symbolPath)
  for (const alias of record.aliases ?? []) {
    const clean = alias.trim()
    if (clean.length >= 2 && clean.length <= 48) out.add(clean)
  }
  const text = `${record.finding} ${record.condition} ${record.exception}`
  const symPattern = /\b(?:[A-Z][A-Z0-9_]{2,}|[A-Z][a-z0-9]+[A-Z][a-zA-Z0-9]*|[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9.]+)\b/g
  for (const m of text.matchAll(symPattern)) {
    out.add(m[0])
    if (out.size >= 10) break
  }
  return [...out]
}

export function float32ToBuffer(vec: Float32Array): Uint8Array {
  return new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength)
}

export function bufferToFloat32(buf: Uint8Array): Float32Array {
  const copy = new Uint8Array(buf.byteLength)
  copy.set(buf)
  return new Float32Array(copy.buffer)
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length)
  if (len === 0) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < len; i++) {
    const av = a[i]!
    const bv = b[i]!
    dot += av * bv
    normA += av * av
    normB += bv * bv
  }
  if (normA === 0 || normB === 0) return 0
  return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}

const SECRET_BLOCK_GUARD = /(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[\w-]{8,}|eyJ[\w-]+\.[\w-]+\.[\w-]+|BEGIN .*PRIVATE KEY|(?:password|secret|api[_-]?key|token)\s*[:=]\s*\S+/iu

const DEFAULT_CORE_BLOCKS: Array<{ key: string; label: string; charLimit: number }> = [
  { key: 'user_preferences', label: 'User Preferences & Coding Style', charLimit: 1200 },
  { key: 'active_task', label: 'Active Task & Working Scratchpad', charLimit: 1500 },
  { key: 'project_context', label: 'Project Architecture Persona', charLimit: 1500 },
  { key: 'hot_constraints', label: 'Always-On Critical Guardrails', charLimit: 1200 },
]

/**
 * Ebbinghaus / ACT-R Cognitive Activation Curve:
 *   activation = importance * exp(-ageDays / stabilityDays) * (1 + 0.35 * ln(1 + recallCount))
 * - Decays exponentially with time since last recall
 * - Spaced repetition: every recall boosts recallCount AND widens stabilityDays
 */
export function computeEpisodeActivation(params: {
  importance: number
  lastRecalledAt: string
  stabilityDays: number
  recallCount: number
  nowIso?: string
}): number {
  const nowMs = Date.parse(params.nowIso ?? new Date().toISOString())
  const lastMs = Date.parse(params.lastRecalledAt)
  const ageDays = Number.isFinite(nowMs) && Number.isFinite(lastMs)
    ? Math.max(0, (nowMs - lastMs) / 86_400_000)
    : 0
  const stability = Math.max(1, params.stabilityDays || 14)
  const recencyDecay = Math.exp(-ageDays / stability)
  const freqBoost = 1 + 0.35 * Math.log(1 + Math.max(0, params.recallCount || 0))
  const importance = Math.max(0.1, Math.min(1.0, params.importance || 0.65))
  return Number(Math.min(1.5, importance * recencyDecay * freqBoost).toFixed(4))
}

function normKey(raw: string): string {
  return String(raw || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
}

interface CoreBlockRow {
  block_key: string
  label: string
  content: string
  char_limit: number
  version: number
  updated_at: string
  updated_by: string
}

interface EpisodeRow {
  id: number
  episode_id: string
  project: string
  session_id: string | null
  goal: string
  attempts_json: string
  failures_json: string
  resolution: string
  files_json: string
  symbols_json: string
  outcome: string
  importance: number
  stability_days: number
  recall_count: number
  archived: number
  promoted_memory_id: string | null
  created_at: string
  last_recalled_at: string
}

interface TripleRow {
  id: number
  project: string
  subject: string
  predicate: string
  object: string
  confidence: number
  source_episode_id: string | null
  evidence: string | null
  valid_from: string
  valid_to: string | null
  recorded_at: string
  superseded_by: number | null
}

function rowToCoreBlock(r: CoreBlockRow): CoreMemoryBlock {
  return {
    blockKey: r.block_key,
    label: r.label,
    content: r.content,
    charLimit: r.char_limit,
    version: r.version,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by,
  }
}

function rowToEpisode(r: EpisodeRow, nowIso?: string): EpisodicMemory {
  return {
    episodeId: r.episode_id,
    project: r.project,
    sessionId: r.session_id ?? null,
    goal: r.goal,
    attempts: JSON.parse(r.attempts_json || '[]') as string[],
    failures: JSON.parse(r.failures_json || '[]') as string[],
    resolution: r.resolution,
    files: JSON.parse(r.files_json || '[]') as string[],
    symbols: JSON.parse(r.symbols_json || '[]') as string[],
    outcome: (r.outcome || 'solved') as EpisodeOutcome,
    importance: r.importance,
    stabilityDays: r.stability_days,
    recallCount: r.recall_count,
    activation: computeEpisodeActivation({
      importance: r.importance,
      lastRecalledAt: r.last_recalled_at,
      stabilityDays: r.stability_days,
      recallCount: r.recall_count,
      nowIso,
    }),
    archived: Boolean(r.archived),
    promotedMemoryId: r.promoted_memory_id ?? null,
    createdAt: r.created_at,
    lastRecalledAt: r.last_recalled_at,
  }
}

function rowToTriple(r: TripleRow): SemanticTriple {
  return {
    id: r.id,
    project: r.project,
    subject: r.subject,
    predicate: r.predicate,
    object: r.object,
    confidence: r.confidence,
    sourceEpisodeId: r.source_episode_id ?? null,
    evidence: r.evidence ?? null,
    validFrom: r.valid_from,
    validTo: r.valid_to ?? null,
    recordedAt: r.recorded_at,
    supersededBy: r.superseded_by ?? null,
  }
}

export class SqliteMemoryEngine {
  readonly dbPath: string
  private readonly db: DatabaseSync

  constructor(dbPath: string) {
    this.dbPath = dbPath
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true })
    }
    this.db = new DatabaseSync(dbPath)
    this.db.exec(SCHEMA_SQL)
    this.db.prepare('INSERT OR REPLACE INTO engine_meta(key, value) VALUES (?, ?)').run('schema_version', String(SCHEMA_VERSION))
  }

  close(): void {
    this.db.close()
  }

  private runTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (err) {
      try { this.db.exec('ROLLBACK') } catch {}
      throw err
    }
  }

  /**
   * Insert or update an immutable memory revision inside an ACID transaction,
   * automatically maintaining bi-temporal `valid_to` / `superseded_by` links
   * and refreshing Knowledge Graph nodes & edges.
   */
  upsertRevision(record: MemoryRecord, nowIso: string = new Date().toISOString()): BiTemporalRevision {
    const validFrom = record.validFrom ?? nowIso
    const recordedAt = record.recordedAt ?? nowIso
    const trustLevel: TrustLevel = record.trustLevel ?? 'human-approved'
    const symbolPath = record.symbolAnchor?.symbolPath ?? null
    const contentHash = record.symbolAnchor?.contentHash ?? null
    const searchTokens = buildIndexDocument({
      topic: record.topic,
      condition: record.condition,
      finding: record.finding,
      exception: record.exception,
      evidence: record.evidence,
      aliases: record.aliases,
      symbolPath,
    })

    return this.runTransaction(() => {
      // Close out prior active revisions for the same memoryId (bi-temporal supersession)
      this.db.prepare(`
        UPDATE memory_revisions
           SET valid_to = COALESCE(valid_to, ?),
               superseded_by = COALESCE(superseded_by, ?)
         WHERE memory_id = ? AND revision < ? AND valid_to IS NULL
      `).run(validFrom, record.revision, record.memoryId, record.revision)

      this.db.prepare(`
        INSERT INTO memory_revisions (
          memory_id, revision, project, topic, kind,
          condition_text, finding_text, exception_text, evidence,
          aliases_json, sources_json, expires_on, trust_level, withdrawn,
          symbol_path, content_hash, search_tokens,
          valid_from, valid_to, recorded_at, superseded_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(memory_id, revision) DO UPDATE SET
          kind = excluded.kind,
          condition_text = excluded.condition_text,
          finding_text = excluded.finding_text,
          exception_text = excluded.exception_text,
          evidence = excluded.evidence,
          aliases_json = excluded.aliases_json,
          sources_json = excluded.sources_json,
          expires_on = excluded.expires_on,
          trust_level = excluded.trust_level,
          withdrawn = excluded.withdrawn,
          symbol_path = COALESCE(excluded.symbol_path, memory_revisions.symbol_path),
          content_hash = COALESCE(excluded.content_hash, memory_revisions.content_hash),
          search_tokens = excluded.search_tokens
      `).run(
        record.memoryId,
        record.revision,
        record.project,
        record.topic,
        record.kind,
        record.condition,
        record.finding,
        record.exception,
        record.evidence,
        JSON.stringify(record.aliases ?? []),
        JSON.stringify(record.sources ?? []),
        record.expiresOn,
        trustLevel,
        record.withdrawn ? 1 : 0,
        symbolPath,
        contentHash,
        searchTokens,
        validFrom,
        record.withdrawn ? nowIso : (record.validTo ?? null),
        recordedAt,
        record.supersededBy ?? null,
      )

      // Update Knowledge Graph nodes and edges
      this.syncGraphForRecord(record, symbolPath, validFrom)

      const row = this.db.prepare(
        'SELECT * FROM memory_revisions WHERE memory_id = ? AND revision = ?'
      ).get(record.memoryId, record.revision) as unknown as RevisionRow
      return rowToRevision(row)
    })
  }

  private syncGraphForRecord(record: MemoryRecord, symbolPath: string | null, validFrom: string): void {
    const upsertNode = this.db.prepare(`
      INSERT INTO graph_nodes(id, type, label, project, metadata_json)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET label = excluded.label, metadata_json = excluded.metadata_json
    `)
    const upsertEdge = this.db.prepare(`
      INSERT INTO graph_edges(source_id, target_id, relation, weight, valid_from, valid_to)
      VALUES (?, ?, ?, ?, ?, NULL)
      ON CONFLICT(source_id, target_id, relation) DO UPDATE SET weight = excluded.weight, valid_to = NULL
    `)

    const memNodeId = `mem:${record.memoryId}`
    const projNodeId = `proj:${record.project}`
    upsertNode.run(memNodeId, 'memory', record.topic, record.project, JSON.stringify({ kind: record.kind, revision: record.revision }))
    upsertNode.run(projNodeId, 'project', record.project, record.project, '{}')
    upsertEdge.run(memNodeId, projNodeId, 'belongs_to', 1.0, validFrom)

    const filePath = extractFilePath(record.evidence)
    if (filePath) {
      const fileNodeId = `file:${record.project}:${filePath}`
      upsertNode.run(fileNodeId, 'file', filePath, record.project, '{}')
      upsertEdge.run(memNodeId, fileNodeId, 'anchored_in', 1.0, validFrom)
    }

    const symbols = extractGraphSymbols({
      finding: record.finding,
      condition: record.condition,
      exception: record.exception,
      aliases: record.aliases,
      symbolPath,
    })
    for (const sym of symbols) {
      const symNodeId = `sym:${record.project}:${sym.toLowerCase()}`
      upsertNode.run(symNodeId, 'symbol', sym, record.project, '{}')
      upsertEdge.run(memNodeId, symNodeId, 'references_symbol', 0.9, validFrom)
    }
  }

  /**
   * Add an explicit typed relationship between two memories (e.g. `contradicts`, `related_to`, `supersedes`).
   */
  linkMemories(sourceMemoryId: string, targetMemoryId: string, relation: GraphEdgeRelation, weight = 1.0, validFrom = new Date().toISOString()): void {
    this.db.prepare(`
      INSERT INTO graph_edges(source_id, target_id, relation, weight, valid_from, valid_to)
      VALUES (?, ?, ?, ?, ?, NULL)
      ON CONFLICT(source_id, target_id, relation) DO UPDATE SET weight = excluded.weight, valid_to = NULL
    `).run(`mem:${sourceMemoryId}`, `mem:${targetMemoryId}`, relation, weight, validFrom)
  }

  /**
   * Sync an entire array of snapshot records into SQLite WAL (idempotent & transactional).
   */
  syncFromSnapshot(records: MemoryRecord[], nowIso = new Date().toISOString()): number {
    let count = 0
    for (const rec of records) {
      this.upsertRevision(rec, nowIso)
      count++
    }
    return count
  }

  /**
   * Return currently active revisions (not superseded, not withdrawn, not expired).
   */
  listActive({ project = null, today = new Date().toISOString().slice(0, 10) }: { project?: string | null; today?: string } = {}): BiTemporalRevision[] {
    const sql = project
      ? `SELECT * FROM memory_revisions
          WHERE project = ? AND withdrawn = 0 AND valid_to IS NULL AND expires_on > ?
          ORDER BY memory_id ASC`
      : `SELECT * FROM memory_revisions
          WHERE withdrawn = 0 AND valid_to IS NULL AND expires_on > ?
          ORDER BY memory_id ASC`
    const rows = (project
      ? this.db.prepare(sql).all(project, today)
      : this.db.prepare(sql).all(today)) as unknown as RevisionRow[]
    return rows.map(rowToRevision)
  }

  /**
   * Bi-temporal time-travel query: what memories were valid at a given point in time?
   */
  getActiveAsOf(asOfIso: string, project: string | null = null): BiTemporalRevision[] {
    const sql = project
      ? `SELECT * FROM memory_revisions
          WHERE project = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)
          ORDER BY memory_id ASC, revision DESC`
      : `SELECT * FROM memory_revisions
          WHERE valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)
          ORDER BY memory_id ASC, revision DESC`
    const rows = (project
      ? this.db.prepare(sql).all(project, asOfIso, asOfIso)
      : this.db.prepare(sql).all(asOfIso, asOfIso)) as unknown as RevisionRow[]
    return rows.map(rowToRevision)
  }

  /**
   * Return full immutable revision timeline for a single memoryId.
   */
  getTimeline(memoryId: string): BiTemporalRevision[] {
    const rows = this.db.prepare(
      'SELECT * FROM memory_revisions WHERE memory_id = ? ORDER BY revision ASC'
    ).all(memoryId) as unknown as RevisionRow[]
    return rows.map(rowToRevision)
  }

  /**
   * Code-aware FTS5 BM25 search against currently active revisions.
   */
  searchFts(query: string, {
    project = null,
    today = new Date().toISOString().slice(0, 10),
    limit = 10,
  }: { project?: string | null; today?: string; limit?: number } = {}): Array<{ revision: BiTemporalRevision; bm25: number; matchedTokens: string[] }> {
    const tokens = tokenizeCodeText(query)
    if (!tokens.length) return []
    const ftsQuery = tokens.map(escapeFtsToken).join(' OR ')

    const sql = project
      ? `SELECT r.*, bm25(memory_fts, 0.0, 0.0, 3.0, 2.5, 1.5, 1.2, 1.8, 2.0) AS rank_score
           FROM memory_fts
           JOIN memory_revisions r ON r.id = memory_fts.rowid
          WHERE memory_fts MATCH ?
            AND r.project = ?
            AND r.withdrawn = 0
            AND r.valid_to IS NULL
            AND r.expires_on > ?
          ORDER BY rank_score ASC
          LIMIT ?`
      : `SELECT r.*, bm25(memory_fts, 0.0, 0.0, 3.0, 2.5, 1.5, 1.2, 1.8, 2.0) AS rank_score
           FROM memory_fts
           JOIN memory_revisions r ON r.id = memory_fts.rowid
          WHERE memory_fts MATCH ?
            AND r.withdrawn = 0
            AND r.valid_to IS NULL
            AND r.expires_on > ?
          ORDER BY rank_score ASC
          LIMIT ?`

    const rows = (project
      ? this.db.prepare(sql).all(ftsQuery, project, today, limit)
      : this.db.prepare(sql).all(ftsQuery, today, limit)) as unknown as Array<RevisionRow & { rank_score: number }>

    return rows.map(row => {
      const rev = rowToRevision(row)
      const docText = `${rev.topic} ${rev.finding} ${rev.condition} ${rev.exception} ${rev.evidence} ${rev.aliases.join(' ')} ${rev.symbolPath ?? ''}`.toLowerCase()
      const matchedTokens = tokens.filter(t => docText.includes(t) || tokenizeCodeText(docText, { dropStopwords: false }).includes(t))
      return { revision: rev, bm25: row.rank_score, matchedTokens }
    })
  }

  /**
   * Store a dense Float32Array embedding BLOB for a specific memory revision.
   */
  upsertVector(memoryId: string, revision: number, model: string, vector: Float32Array, updatedAt = new Date().toISOString()): void {
    this.db.prepare(`
      INSERT INTO memory_vectors(memory_id, revision, model, dims, vector_blob, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(memory_id, revision, model) DO UPDATE SET
        dims = excluded.dims,
        vector_blob = excluded.vector_blob,
        updated_at = excluded.updated_at
    `).run(memoryId, revision, model, vector.length, float32ToBuffer(vector), updatedAt)
  }

  /**
   * Pure-JS cosine similarity search over embedded Float32Array BLOBs (zero C++ addons).
   */
  searchVectors(queryVector: Float32Array, {
    model,
    project = null,
    today = new Date().toISOString().slice(0, 10),
    limit = 10,
    minSimilarity = 0.25,
  }: { model: string; project?: string | null; today?: string; limit?: number; minSimilarity?: number }): Array<{ revision: BiTemporalRevision; similarity: number }> {
    const sql = project
      ? `SELECT r.*, v.vector_blob
           FROM memory_vectors v
           JOIN memory_revisions r ON r.memory_id = v.memory_id AND r.revision = v.revision
          WHERE v.model = ?
            AND r.project = ?
            AND r.withdrawn = 0
            AND r.valid_to IS NULL
            AND r.expires_on > ?`
      : `SELECT r.*, v.vector_blob
           FROM memory_vectors v
           JOIN memory_revisions r ON r.memory_id = v.memory_id AND r.revision = v.revision
          WHERE v.model = ?
            AND r.withdrawn = 0
            AND r.valid_to IS NULL
            AND r.expires_on > ?`

    const rows = (project
      ? this.db.prepare(sql).all(model, project, today)
      : this.db.prepare(sql).all(model, today)) as unknown as Array<RevisionRow & { vector_blob: Uint8Array }>

    const scored: Array<{ revision: BiTemporalRevision; similarity: number }> = []
    for (const row of rows) {
      const vec = bufferToFloat32(row.vector_blob)
      const sim = cosineSimilarity(queryVector, vec)
      if (sim >= minSimilarity) {
        scored.push({ revision: rowToRevision(row), similarity: sim })
      }
    }
    scored.sort((a, b) => b.similarity - a.similarity)
    return scored.slice(0, limit)
  }

  /**
   * Knowledge Graph multi-hop neighborhood traversal via SQLite `WITH RECURSIVE` CTE.
   * Discovers memories sharing the same file, symbol, or explicit causal edge in < 1 ms.
   */
  getNeighborhood(memoryId: string, depth = 2): GraphNeighborhood {
    const startId = memoryId.startsWith('mem:') ? memoryId : `mem:${memoryId}`
    const maxDepth = Math.max(1, Math.min(4, depth))

    const hopRows = this.db.prepare(`
      WITH RECURSIVE traverse(node_id, hop, path) AS (
        SELECT ?, 0, '|' || ? || '|'
        UNION ALL
        SELECT
          CASE WHEN e.source_id = t.node_id THEN e.target_id ELSE e.source_id END AS next_id,
          t.hop + 1,
          t.path || (CASE WHEN e.source_id = t.node_id THEN e.target_id ELSE e.source_id END) || '|'
        FROM traverse t
        JOIN graph_edges e
          ON (e.source_id = t.node_id OR e.target_id = t.node_id)
         AND e.valid_to IS NULL
         AND e.relation != 'belongs_to'
        WHERE t.hop < ?
          AND instr(t.path, '|' || (CASE WHEN e.source_id = t.node_id THEN e.target_id ELSE e.source_id END) || '|') = 0
      )
      SELECT node_id, MIN(hop) AS min_hop FROM traverse GROUP BY node_id
    `).all(startId, startId, maxDepth) as unknown as Array<{ node_id: string; min_hop: number }>

    const nodeIds = hopRows.map(r => r.node_id)
    if (!nodeIds.length) {
      return { centerId: startId, depth: maxDepth, nodes: [], edges: [], relatedMemoryIds: [] }
    }

    const placeholders = nodeIds.map(() => '?').join(',')
    const rawNodes = this.db.prepare(
      `SELECT id, type, label, project, metadata_json FROM graph_nodes WHERE id IN (${placeholders})`
    ).all(...nodeIds) as unknown as Array<{ id: string; type: string; label: string; project: string | null; metadata_json: string }>

    const rawEdges = this.db.prepare(
      `SELECT source_id, target_id, relation, weight, valid_from, valid_to
         FROM graph_edges
        WHERE source_id IN (${placeholders})
          AND target_id IN (${placeholders})
          AND valid_to IS NULL`
    ).all(...nodeIds, ...nodeIds) as unknown as Array<{
      source_id: string
      target_id: string
      relation: string
      weight: number
      valid_from: string
      valid_to: string | null
    }>

    const nodes: GraphNode[] = rawNodes.map(n => ({
      id: n.id,
      type: n.type as GraphNodeType,
      label: n.label,
      project: n.project,
      metadata: JSON.parse(n.metadata_json || '{}') as Record<string, unknown>,
    }))

    const edges: GraphEdge[] = rawEdges.map(e => ({
      sourceId: e.source_id,
      targetId: e.target_id,
      relation: e.relation as GraphEdgeRelation,
      weight: e.weight,
      validFrom: e.valid_from,
      validTo: e.valid_to,
    }))

    const relatedMemoryIds = nodes
      .filter(n => n.type === 'memory' && n.id !== startId)
      .map(n => n.id.replace(/^mem:/, ''))

    return { centerId: startId, depth: maxDepth, nodes, edges, relatedMemoryIds }
  }

  // ==========================================================================
  // Tier 1: Self-Editing Core Working Memory Blocks (Letta / MemGPT style)
  // ==========================================================================

  ensureDefaultCoreBlocks(nowIso = new Date().toISOString()): CoreMemoryBlock[] {
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO core_memory_blocks(block_key, label, content, char_limit, version, updated_at, updated_by)
      VALUES (?, ?, '', ?, 1, ?, 'system')
    `)
    for (const b of DEFAULT_CORE_BLOCKS) {
      stmt.run(b.key, b.label, b.charLimit, nowIso)
    }
    return this.listCoreBlocks()
  }

  listCoreBlocks(): CoreMemoryBlock[] {
    const rows = this.db.prepare(
      'SELECT * FROM core_memory_blocks ORDER BY block_key ASC'
    ).all() as unknown as CoreBlockRow[]
    return rows.map(rowToCoreBlock)
  }

  getCoreBlock(blockKey: string): CoreMemoryBlock | null {
    const row = this.db.prepare(
      'SELECT * FROM core_memory_blocks WHERE block_key = ?'
    ).get(blockKey) as unknown as CoreBlockRow | undefined
    return row ? rowToCoreBlock(row) : null
  }

  updateCoreBlock(params: {
    blockKey: string
    operation: 'replace' | 'append' | 'clear'
    content?: string
    label?: string
    charLimit?: number
    updatedBy?: string
    nowIso?: string
  }): CoreMemoryBlock {
    const key = String(params.blockKey || '').trim()
    if (!/^[a-zA-Z0-9_-]{2,48}$/.test(key)) {
      throw new Error(`Invalid Core Memory block key: ${key}`)
    }
    const incoming = String(params.content ?? '').trim()
    if (incoming && SECRET_BLOCK_GUARD.test(incoming)) {
      throw new Error('Core Memory block rejected: suspected secret/credential detected')
    }
    const nowIso = params.nowIso ?? new Date().toISOString()
    const updatedBy = params.updatedBy ?? 'agent'

    return this.runTransaction(() => {
      const existing = this.getCoreBlock(key)
      const charLimit = Math.max(200, Math.min(4000, params.charLimit ?? existing?.charLimit ?? 1500))
      const label = params.label ?? existing?.label ?? key
      const prevContent = existing?.content ?? ''

      let nextContent = ''
      if (params.operation === 'clear') {
        nextContent = ''
      } else if (params.operation === 'append') {
        nextContent = prevContent ? `${prevContent}\n${incoming}` : incoming
      } else {
        nextContent = incoming
      }

      if (nextContent.length > charLimit) {
        throw new Error(`Core Memory block "${key}" exceeds char budget (${nextContent.length}/${charLimit}). Compact or replace instead of blindly appending.`)
      }

      const nextVersion = existing ? existing.version + 1 : 1
      this.db.prepare(`
        INSERT INTO core_memory_blocks(block_key, label, content, char_limit, version, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(block_key) DO UPDATE SET
          label = excluded.label,
          content = excluded.content,
          char_limit = excluded.char_limit,
          version = excluded.version,
          updated_at = excluded.updated_at,
          updated_by = excluded.updated_by
      `).run(key, label, nextContent, charLimit, nextVersion, nowIso, updatedBy)

      this.db.prepare(`
        INSERT INTO core_block_history(block_key, version, operation, previous_content, new_content, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(key, nextVersion, params.operation, prevContent, nextContent, nowIso, updatedBy)

      return this.getCoreBlock(key)!
    })
  }

  getCoreBlockHistory(blockKey: string, limit = 20): CoreBlockHistoryEntry[] {
    const rows = this.db.prepare(
      'SELECT * FROM core_block_history WHERE block_key = ? ORDER BY version DESC LIMIT ?'
    ).all(blockKey, limit) as unknown as Array<{
      id: number
      block_key: string
      version: number
      operation: string
      previous_content: string
      new_content: string
      updated_at: string
      updated_by: string
    }>
    return rows.map(r => ({
      id: r.id,
      blockKey: r.block_key,
      version: r.version,
      operation: r.operation as CoreBlockHistoryEntry['operation'],
      previousContent: r.previous_content,
      newContent: r.new_content,
      updatedAt: r.updated_at,
      updatedBy: r.updated_by,
    }))
  }

  // ==========================================================================
  // Tier 2: Episodic Memory (Cross-Session Trial-and-Error + Ebbinghaus Decay)
  // ==========================================================================

  logEpisode(input: LogEpisodeInput): EpisodicMemory {
    const goal = String(input.goal || '').trim()
    const resolution = String(input.resolution || '').trim()
    if (!goal || !resolution) throw new Error('Episode requires non-empty goal and resolution')
    const combinedText = [goal, resolution, ...(input.attempts ?? []), ...(input.failures ?? [])].join(' ')
    if (SECRET_BLOCK_GUARD.test(combinedText)) {
      throw new Error('Episode rejected: suspected secret/credential detected')
    }

    const nowIso = input.createdAt ?? new Date().toISOString()
    const episodeId = `ep_${randomUUID().replace(/-/g, '').slice(0, 12)}`
    const attempts = (input.attempts ?? []).map(s => s.trim()).filter(Boolean)
    const failures = (input.failures ?? []).map(s => s.trim()).filter(Boolean)
    const files = (input.files ?? []).map(s => s.trim()).filter(Boolean)
    const symbols = (input.symbols ?? []).map(s => s.trim()).filter(Boolean)
    const outcome: EpisodeOutcome = input.outcome ?? 'solved'
    const importance = Math.max(0.1, Math.min(1.0, input.importance ?? (failures.length > 0 ? 0.78 : 0.62)))
    const searchTokens = tokenizeCodeText(
      [goal, ...attempts, ...failures, resolution, ...files, ...symbols].join(' '),
      { dropStopwords: false },
    ).join(' ')

    return this.runTransaction(() => {
      this.db.prepare(`
        INSERT INTO episodic_memories (
          episode_id, project, session_id, goal, attempts_json, failures_json, resolution,
          files_json, symbols_json, outcome, importance, stability_days, recall_count,
          archived, promoted_memory_id, search_tokens, created_at, last_recalled_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 14.0, 0, 0, NULL, ?, ?, ?)
      `).run(
        episodeId,
        input.project,
        input.sessionId ?? null,
        goal,
        JSON.stringify(attempts),
        JSON.stringify(failures),
        resolution,
        JSON.stringify(files),
        JSON.stringify(symbols),
        outcome,
        importance,
        searchTokens,
        nowIso,
        nowIso,
      )
      const row = this.db.prepare('SELECT * FROM episodic_memories WHERE episode_id = ?').get(episodeId) as unknown as EpisodeRow
      return rowToEpisode(row, nowIso)
    })
  }

  listEpisodes({
    project = null,
    includeArchived = false,
    limit = 50,
    nowIso = new Date().toISOString(),
  }: { project?: string | null; includeArchived?: boolean; limit?: number; nowIso?: string } = {}): EpisodicMemory[] {
    const clauses: string[] = []
    const params: Array<string | number> = []
    if (project && project !== 'all') {
      clauses.push('project = ?')
      params.push(project)
    }
    if (!includeArchived) clauses.push('archived = 0')
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
    params.push(limit)
    const rows = this.db.prepare(
      `SELECT * FROM episodic_memories ${where} ORDER BY last_recalled_at DESC LIMIT ?`
    ).all(...params) as unknown as EpisodeRow[]
    return rows.map(r => rowToEpisode(r, nowIso)).sort((a, b) => b.activation - a.activation)
  }

  searchEpisodes(query: string, {
    project = null,
    limit = 5,
    includeArchived = false,
    reinforce = true,
    nowIso = new Date().toISOString(),
  }: { project?: string | null; limit?: number; includeArchived?: boolean; reinforce?: boolean; nowIso?: string } = {}): Array<{ episode: EpisodicMemory; score: number }> {
    const tokens = tokenizeCodeText(query)
    if (!tokens.length) return []
    const ftsQuery = tokens.map(escapeFtsToken).join(' OR ')

    const clauses = ['episodic_fts MATCH ?']
    const params: Array<string | number> = [ftsQuery]
    if (project && project !== 'all') {
      clauses.push('e.project = ?')
      params.push(project)
    }
    if (!includeArchived) clauses.push('e.archived = 0')
    params.push(limit * 3)

    const rows = this.db.prepare(`
      SELECT e.*, bm25(episodic_fts, 0.0, 0.0, 2.5, 2.0, 2.2, 1.8) AS rank_score
        FROM episodic_fts
        JOIN episodic_memories e ON e.id = episodic_fts.rowid
       WHERE ${clauses.join(' AND ')}
       ORDER BY rank_score ASC
       LIMIT ?
    `).all(...params) as unknown as Array<EpisodeRow & { rank_score: number }>

    const scored = rows.map((row, idx) => {
      const ep = rowToEpisode(row, nowIso)
      // Blend lexical rank with cognitive activation strength (ACT-R style)
      const lexicalScore = 1 / (1 + idx * 0.35)
      const score = Number((lexicalScore * 0.65 + ep.activation * 0.35).toFixed(4))
      return { episode: ep, score }
    })
    scored.sort((a, b) => b.score - a.score)
    const top = scored.slice(0, limit)

    if (reinforce && top.length > 0) {
      const reinforceStmt = this.db.prepare(`
        UPDATE episodic_memories
           SET recall_count = recall_count + 1,
               stability_days = MIN(365.0, stability_days * 1.45),
               last_recalled_at = ?
         WHERE episode_id = ?
      `)
      this.runTransaction(() => {
        for (const item of top) {
          reinforceStmt.run(nowIso, item.episode.episodeId)
          item.episode.recallCount += 1
          item.episode.stabilityDays = Math.min(365, Number((item.episode.stabilityDays * 1.45).toFixed(2)))
          item.episode.lastRecalledAt = nowIso
          item.episode.activation = computeEpisodeActivation({
            importance: item.episode.importance,
            lastRecalledAt: nowIso,
            stabilityDays: item.episode.stabilityDays,
            recallCount: item.episode.recallCount,
            nowIso,
          })
        }
      })
    }

    return top
  }

  archiveEpisode(episodeId: string): void {
    this.db.prepare('UPDATE episodic_memories SET archived = 1 WHERE episode_id = ?').run(episodeId)
  }

  markEpisodePromoted(episodeId: string, memoryId: string): void {
    this.db.prepare('UPDATE episodic_memories SET promoted_memory_id = ? WHERE episode_id = ?').run(memoryId, episodeId)
  }

  // ==========================================================================
  // Tier 3: Bi-Temporal Semantic Triples with Automatic Contradiction Supersession
  // ==========================================================================

  assertTriple(input: AssertTripleInput, nowIso = new Date().toISOString()): AssertTripleResult {
    const subject = String(input.subject || '').trim()
    const predicate = String(input.predicate || '').trim()
    const object = String(input.object || '').trim()
    if (!subject || !predicate || !object) {
      throw new Error('Semantic triple requires non-empty subject, predicate, and object')
    }
    if (SECRET_BLOCK_GUARD.test(`${subject} ${predicate} ${object}`)) {
      throw new Error('Semantic triple rejected: suspected secret/credential detected')
    }

    const sNorm = normKey(subject)
    const pNorm = normKey(predicate)
    const oNorm = normKey(object)
    const validFrom = input.validFrom ?? nowIso
    const confidence = Math.max(0.1, Math.min(1.0, input.confidence ?? 0.85))

    return this.runTransaction(() => {
      const activeSame = this.db.prepare(`
        SELECT * FROM semantic_triples
         WHERE project = ? AND subject_norm = ? AND predicate_norm = ? AND valid_to IS NULL
      `).all(input.project, sNorm, pNorm) as unknown as TripleRow[]

      // Case 1: Identical fact already active -> reinforce confidence
      const exact = activeSame.find(r => normKey(r.object) === oNorm)
      if (exact) {
        const boosted = Number(Math.min(1.0, exact.confidence + 0.05).toFixed(3))
        this.db.prepare('UPDATE semantic_triples SET confidence = ?, recorded_at = ? WHERE id = ?')
          .run(boosted, nowIso, exact.id)
        const updated = this.db.prepare('SELECT * FROM semantic_triples WHERE id = ?').get(exact.id) as unknown as TripleRow
        return { triple: rowToTriple(updated), action: 'reinforced', supersededTriples: [] }
      }

      // Case 2: Insert new fact, and bi-temporally supersede conflicting active `(subject, predicate)` facts!
      const info = this.db.prepare(`
        INSERT INTO semantic_triples (
          project, subject, predicate, object,
          subject_norm, predicate_norm, object_norm,
          confidence, source_episode_id, evidence, valid_from, valid_to, recorded_at, superseded_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL)
      `).run(
        input.project,
        subject,
        predicate,
        object,
        sNorm,
        pNorm,
        oNorm,
        confidence,
        input.sourceEpisodeId ?? null,
        input.evidence ?? null,
        validFrom,
        nowIso,
      )
      const newId = Number(info.lastInsertRowid)

      const supersededTriples: SemanticTriple[] = []
      if (activeSame.length > 0) {
        const closeStmt = this.db.prepare(
          'UPDATE semantic_triples SET valid_to = ?, superseded_by = ? WHERE id = ?'
        )
        for (const old of activeSame) {
          closeStmt.run(validFrom, newId, old.id)
          supersededTriples.push({ ...rowToTriple(old), validTo: validFrom, supersededBy: newId })
        }
      }

      // Mirror semantic triple into graph_nodes & graph_edges so multi-hop CTE sees entity relationships
      const upsertNode = this.db.prepare(`
        INSERT INTO graph_nodes(id, type, label, project, metadata_json)
        VALUES (?, 'concept', ?, ?, '{}')
        ON CONFLICT(id) DO UPDATE SET label = excluded.label
      `)
      const subNode = `ent:${input.project}:${sNorm}`
      const objNode = `ent:${input.project}:${oNorm}`
      upsertNode.run(subNode, subject, input.project)
      upsertNode.run(objNode, object, input.project)
      if (supersededTriples.length) {
        for (const old of supersededTriples) {
          this.db.prepare(`
            UPDATE graph_edges SET valid_to = ?
             WHERE source_id = ? AND target_id = ? AND relation = 'related_to' AND valid_to IS NULL
          `).run(validFrom, subNode, `ent:${input.project}:${normKey(old.object)}`)
        }
      }
      this.db.prepare(`
        INSERT INTO graph_edges(source_id, target_id, relation, weight, valid_from, valid_to)
        VALUES (?, ?, 'related_to', ?, ?, NULL)
        ON CONFLICT(source_id, target_id, relation) DO UPDATE SET weight = excluded.weight, valid_to = NULL
      `).run(subNode, objNode, confidence, validFrom)

      const created = this.db.prepare('SELECT * FROM semantic_triples WHERE id = ?').get(newId) as unknown as TripleRow
      return {
        triple: rowToTriple(created),
        action: supersededTriples.length > 0 ? 'superseded' : 'inserted',
        supersededTriples,
      }
    })
  }

  listTriples({
    project = null,
    includeSuperseded = false,
    asOf = null,
    limit = 100,
  }: { project?: string | null; includeSuperseded?: boolean; asOf?: string | null; limit?: number } = {}): SemanticTriple[] {
    const clauses: string[] = []
    const params: Array<string | number> = []
    if (project && project !== 'all') {
      clauses.push('project = ?')
      params.push(project)
    }
    if (asOf) {
      clauses.push('valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)')
      params.push(asOf, asOf)
    } else if (!includeSuperseded) {
      clauses.push('valid_to IS NULL')
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
    params.push(limit)
    const rows = this.db.prepare(
      `SELECT * FROM semantic_triples ${where} ORDER BY recorded_at DESC, id DESC LIMIT ?`
    ).all(...params) as unknown as TripleRow[]
    return rows.map(rowToTriple)
  }

  searchTriples(query: string, { project = null, limit = 8 }: { project?: string | null; limit?: number } = {}): SemanticTriple[] {
    const tokens = tokenizeCodeText(query)
    if (!tokens.length) return []
    const active = this.listTriples({ project, includeSuperseded: false, limit: 200 })
    const scored = active
      .map(t => {
        const text = `${t.subject} ${t.predicate} ${t.object}`.toLowerCase()
        const toks = new Set(tokenizeCodeText(text, { dropStopwords: false }))
        const hits = tokens.filter(q => text.includes(q) || toks.has(q)).length
        return { triple: t, score: hits * t.confidence }
      })
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score)
    return scored.slice(0, limit).map(x => x.triple)
  }

  /**
   * Return lightweight engine telemetry across all 4 cognitive tiers.
   */
  stats(): {
    schemaVersion: number
    journalMode: string
    revisions: number
    activeMemories: number
    graphNodes: number
    graphEdges: number
    vectors: number
    coreBlocks: number
    activeEpisodes: number
    archivedEpisodes: number
    activeTriples: number
    supersededTriples: number
  } {
    const jm = this.db.prepare('PRAGMA journal_mode').get() as unknown as { journal_mode?: string }
    const count = (sql: string) => ((this.db.prepare(sql).get() as unknown as { c: number })?.c ?? 0)
    return {
      schemaVersion: SCHEMA_VERSION,
      journalMode: String(jm?.journal_mode ?? 'unknown'),
      revisions: count('SELECT COUNT(*) AS c FROM memory_revisions'),
      activeMemories: count('SELECT COUNT(*) AS c FROM memory_revisions WHERE withdrawn = 0 AND valid_to IS NULL'),
      graphNodes: count('SELECT COUNT(*) AS c FROM graph_nodes'),
      graphEdges: count('SELECT COUNT(*) AS c FROM graph_edges WHERE valid_to IS NULL'),
      vectors: count('SELECT COUNT(*) AS c FROM memory_vectors'),
      coreBlocks: count('SELECT COUNT(*) AS c FROM core_memory_blocks'),
      activeEpisodes: count('SELECT COUNT(*) AS c FROM episodic_memories WHERE archived = 0'),
      archivedEpisodes: count('SELECT COUNT(*) AS c FROM episodic_memories WHERE archived = 1'),
      activeTriples: count('SELECT COUNT(*) AS c FROM semantic_triples WHERE valid_to IS NULL'),
      supersededTriples: count('SELECT COUNT(*) AS c FROM semantic_triples WHERE valid_to IS NOT NULL'),
    }
  }
}
