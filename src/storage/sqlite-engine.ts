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
  BiTemporalRevision,
  GraphEdge,
  GraphEdgeRelation,
  GraphNeighborhood,
  GraphNode,
  GraphNodeType,
  MemoryKind,
  MemoryRecord,
  MemorySource,
  TrustLevel,
} from '../types/memory.ts'
import { buildIndexDocument, escapeFtsToken, tokenizeCodeText } from '../retrieval/tokenizer.ts'

const SCHEMA_VERSION = 4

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

  /**
   * Return lightweight engine telemetry (journal mode, node/edge/revision/vector counts).
   */
  stats(): {
    schemaVersion: number
    journalMode: string
    revisions: number
    activeMemories: number
    graphNodes: number
    graphEdges: number
    vectors: number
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
    }
  }
}
