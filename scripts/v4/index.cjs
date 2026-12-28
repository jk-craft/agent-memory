// Agent Memory v4.0 Core Engine (Compiled from strict TypeScript ESM via esbuild; 0 runtime dependencies)
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf, __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: !0 });
}, __copyProps = (to, from, except, desc) => {
  if (from && typeof from == "object" || typeof from == "function")
    for (let key of __getOwnPropNames(from))
      !__hasOwnProp.call(to, key) && key !== except && __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: !0 }) : target,
  mod
)), __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: !0 }), mod);

// src/index.ts
var index_exports = {};
__export(index_exports, {
  DEFAULT_AUTONOMY_POLICY: () => DEFAULT_AUTONOMY_POLICY,
  MIN_NODE_MAJOR: () => MIN_NODE_MAJOR,
  MIN_NODE_MINOR_FOR_22: () => MIN_NODE_MINOR_FOR_22,
  SqliteMemoryEngine: () => SqliteMemoryEngine,
  bufferToFloat32: () => bufferToFloat32,
  buildIndexDocument: () => buildIndexDocument,
  checkAstDriftBatch: () => checkAstDriftBatch,
  checkAstDriftForRecord: () => checkAstDriftForRecord,
  clearTreeSitterAdapter: () => clearTreeSitterAdapter,
  cognitiveRecall: () => cognitiveRecall,
  computeEpisodeActivation: () => computeEpisodeActivation,
  cosineSimilarity: () => cosineSimilarity,
  createEmbeddingProvider: () => createEmbeddingProvider,
  createStreamableHttpMcpServer: () => createStreamableHttpMcpServer,
  detectContradictions: () => detectContradictions,
  detectGitRename: () => detectGitRename,
  detectLanguage: () => detectLanguage,
  escapeFtsToken: () => escapeFtsToken,
  evaluateTieredAutonomy: () => evaluateTieredAutonomy,
  extractCjkTokens: () => extractCjkTokens,
  extractSymbolAnchor: () => extractSymbolAnchor,
  extractTriplesFromEpisode: () => extractTriplesFromEpisode,
  float32ToBuffer: () => float32ToBuffer,
  getActiveParserMode: () => getActiveParserMode,
  hashNormalizedBlock: () => hashNormalizedBlock,
  hybridRecall: () => hybridRecall,
  isSupportedNodeVersion: () => isSupportedNodeVersion,
  normalizeCodeBlock: () => normalizeCodeBlock,
  parseSemver: () => parseSemver,
  parseStructuralSymbols: () => parseStructuralSymbols,
  probeRuntime: () => probeRuntime,
  registerTreeSitterAdapter: () => registerTreeSitterAdapter,
  runCognitiveConsolidation: () => runCognitiveConsolidation,
  runPrDriftGuard: () => runPrDriftGuard,
  splitCodeIdentifier: () => splitCodeIdentifier,
  tokenizeCodeText: () => tokenizeCodeText
});
module.exports = __toCommonJS(index_exports);

// src/core/runtime.ts
var MIN_NODE_MAJOR = 22, MIN_NODE_MINOR_FOR_22 = 13;
function parseSemver(version) {
  let parts = version.replace(/^v/, "").trim().split(".").map((n) => Number.parseInt(n, 10) || 0);
  return { major: parts[0] ?? 0, minor: parts[1] ?? 0, patch: parts[2] ?? 0 };
}
function isSupportedNodeVersion(version) {
  let { major, minor } = parseSemver(version);
  return major >= 23 || major === 22 && minor >= 13;
}
function probeRuntime(nodeVersion = process.versions.node) {
  let { major, minor, patch } = parseSemver(nodeVersion), versionOk = isSupportedNodeVersion(nodeVersion), sqliteAvailable = !1, sqliteVersion = null;
  if (versionOk)
    try {
      let mod = require("node:sqlite");
      if (typeof mod?.DatabaseSync == "function") {
        let db = new mod.DatabaseSync(":memory:");
        try {
          sqliteVersion = db.prepare("SELECT sqlite_version() AS v").get()?.v ?? null, sqliteAvailable = !0;
        } finally {
          db.close();
        }
      }
    } catch {
      sqliteAvailable = !1;
    }
  return {
    nodeVersion,
    major,
    minor,
    patch,
    supported: versionOk && sqliteAvailable,
    sqliteAvailable,
    sqliteVersion,
    nativeTypeStripping: major >= 23 || major === 22 && minor >= 18
  };
}

// src/retrieval/tokenizer.ts
var EN_STOPWORDS = /* @__PURE__ */ new Set([
  "a",
  "an",
  "the",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "do",
  "does",
  "did",
  "done",
  "have",
  "has",
  "had",
  "what",
  "why",
  "how",
  "when",
  "where",
  "which",
  "who",
  "whom",
  "whose",
  "can",
  "could",
  "should",
  "would",
  "will",
  "shall",
  "may",
  "might",
  "must",
  "this",
  "that",
  "these",
  "those",
  "it",
  "its",
  "they",
  "them",
  "we",
  "our",
  "you",
  "your",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "from",
  "with",
  "by",
  "about",
  "into",
  "as",
  "and",
  "or",
  "but",
  "if",
  "then",
  "use",
  "using",
  "used",
  "work",
  "works",
  "working",
  "explain",
  "describe",
  "tell",
  "me",
  "please"
]), ZH_FILLER = /介绍一下|解释一下|说明一下|讲一下|说一下|查一下|看一下|为什么|会不会|能不能|是不是|有没有|要不要|怎么回事|怎么办|什么意思|啥意思|什么是|是什么|有哪些|有什么|干什么|做什么|怎么用|如何用|用什么|干嘛|怎么|如何|是否|什么|哪个|哪些|一下|请问|告诉我|帮我|关于|这个|那个|时候|应该|可以|需要|的|吗|呢|了|啊|呀|嘛/g, CJK_RUN = /[\p{Script=Han}]{2,}/gu, IDENT_RUN = /[A-Za-z0-9][A-Za-z0-9_./:-]*/g;
function splitCodeIdentifier(raw) {
  let out = /* @__PURE__ */ new Set(), clean = raw.replace(/^[:./-]+|[:./-]+$/g, "");
  if (!clean) return [];
  let lower = clean.toLowerCase();
  lower.length >= 2 && out.add(lower);
  let delimParts = clean.split(/[_\-./:]+/).filter(Boolean);
  for (let part of delimParts) {
    let pLow = part.toLowerCase();
    pLow.length >= 2 && out.add(pLow);
    let camelParts = part.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(/\s+/).filter(Boolean);
    for (let cp of camelParts) {
      let cLow = cp.toLowerCase();
      cLow.length >= 2 && out.add(cLow);
    }
  }
  return [...out];
}
function extractCjkTokens(text) {
  let out = /* @__PURE__ */ new Set(), cleaned = text.replace(ZH_FILLER, " ");
  for (let match of cleaned.matchAll(CJK_RUN)) {
    let run = match[0];
    run.length <= 6 && out.add(run);
    for (let i = 0; i < run.length - 1; i++)
      out.add(run.slice(i, i + 2));
  }
  return [...out];
}
function tokenizeCodeText(text, { dropStopwords = !0 } = {}) {
  let normalized = String(text || "").normalize("NFKC"), tokens = /* @__PURE__ */ new Set();
  for (let match of normalized.matchAll(IDENT_RUN))
    for (let sub of splitCodeIdentifier(match[0]))
      dropStopwords && EN_STOPWORDS.has(sub) || sub.length >= 2 && tokens.add(sub);
  for (let cjk of extractCjkTokens(normalized))
    tokens.add(cjk);
  return [...tokens];
}
function buildIndexDocument(fields) {
  let parts = [
    fields.topic,
    ...fields.aliases ?? [],
    fields.symbolPath ?? "",
    fields.finding,
    fields.condition,
    fields.exception,
    fields.evidence
  ], all = /* @__PURE__ */ new Set();
  for (let p of parts)
    for (let tok of tokenizeCodeText(p, { dropStopwords: !1 }))
      all.add(tok);
  return [...all].join(" ");
}
function escapeFtsToken(token) {
  return `"${token.replace(/"/g, '""')}"`;
}

// src/storage/sqlite-engine.ts
var import_node_fs = __toESM(require("node:fs")), import_node_path = __toESM(require("node:path")), import_node_sqlite = require("node:sqlite"), import_node_crypto = require("node:crypto");
var SCHEMA_VERSION = 5, SCHEMA_SQL = `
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
`;
function rowToRevision(row) {
  return {
    memoryId: row.memory_id,
    revision: row.revision,
    project: row.project,
    topic: row.topic,
    kind: row.kind,
    condition: row.condition_text,
    finding: row.finding_text,
    exception: row.exception_text,
    evidence: row.evidence,
    aliases: JSON.parse(row.aliases_json || "[]"),
    sources: JSON.parse(row.sources_json || "[]"),
    expiresOn: row.expires_on,
    trustLevel: row.trust_level || "human-approved",
    withdrawn: !!row.withdrawn,
    symbolPath: row.symbol_path ?? null,
    contentHash: row.content_hash ?? null,
    validFrom: row.valid_from,
    validTo: row.valid_to ?? null,
    recordedAt: row.recorded_at,
    supersededBy: row.superseded_by ?? null
  };
}
function extractFilePath(evidence) {
  let m = /^(.+?):(\d+)$/.exec(String(evidence || "").trim());
  return m ? m[1] : null;
}
function extractGraphSymbols(record) {
  let out = /* @__PURE__ */ new Set();
  record.symbolPath && out.add(record.symbolPath);
  for (let alias of record.aliases ?? []) {
    let clean = alias.trim();
    clean.length >= 2 && clean.length <= 48 && out.add(clean);
  }
  let text = `${record.finding} ${record.condition} ${record.exception}`, symPattern = /\b(?:[A-Z][A-Z0-9_]{2,}|[A-Z][a-z0-9]+[A-Z][a-zA-Z0-9]*|[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9.]+)\b/g;
  for (let m of text.matchAll(symPattern))
    if (out.add(m[0]), out.size >= 10) break;
  return [...out];
}
function float32ToBuffer(vec) {
  return new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength);
}
function bufferToFloat32(buf) {
  let copy = new Uint8Array(buf.byteLength);
  return copy.set(buf), new Float32Array(copy.buffer);
}
function cosineSimilarity(a, b) {
  let len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < len; i++) {
    let av = a[i], bv = b[i];
    dot += av * bv, normA += av * av, normB += bv * bv;
  }
  return normA === 0 || normB === 0 ? 0 : dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
var SECRET_BLOCK_GUARD = /(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[\w-]{8,}|eyJ[\w-]+\.[\w-]+\.[\w-]+|BEGIN .*PRIVATE KEY|(?:password|secret|api[_-]?key|token)\s*[:=]\s*\S+/iu, DEFAULT_CORE_BLOCKS = [
  { key: "user_preferences", label: "User Preferences & Coding Style", charLimit: 1200 },
  { key: "active_task", label: "Active Task & Working Scratchpad", charLimit: 1500 },
  { key: "project_context", label: "Project Architecture Persona", charLimit: 1500 },
  { key: "hot_constraints", label: "Always-On Critical Guardrails", charLimit: 1200 }
];
function computeEpisodeActivation(params) {
  let nowMs = Date.parse(params.nowIso ?? (/* @__PURE__ */ new Date()).toISOString()), lastMs = Date.parse(params.lastRecalledAt), ageDays = Number.isFinite(nowMs) && Number.isFinite(lastMs) ? Math.max(0, (nowMs - lastMs) / 864e5) : 0, stability = Math.max(1, params.stabilityDays || 14), recencyDecay = Math.exp(-ageDays / stability), freqBoost = 1 + 0.35 * Math.log(1 + Math.max(0, params.recallCount || 0)), importance = Math.max(0.1, Math.min(1, params.importance || 0.65));
  return Number(Math.min(1.5, importance * recencyDecay * freqBoost).toFixed(4));
}
function normKey(raw) {
  return String(raw || "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}
function rowToCoreBlock(r) {
  return {
    blockKey: r.block_key,
    label: r.label,
    content: r.content,
    charLimit: r.char_limit,
    version: r.version,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by
  };
}
function rowToEpisode(r, nowIso) {
  return {
    episodeId: r.episode_id,
    project: r.project,
    sessionId: r.session_id ?? null,
    goal: r.goal,
    attempts: JSON.parse(r.attempts_json || "[]"),
    failures: JSON.parse(r.failures_json || "[]"),
    resolution: r.resolution,
    files: JSON.parse(r.files_json || "[]"),
    symbols: JSON.parse(r.symbols_json || "[]"),
    outcome: r.outcome || "solved",
    importance: r.importance,
    stabilityDays: r.stability_days,
    recallCount: r.recall_count,
    activation: computeEpisodeActivation({
      importance: r.importance,
      lastRecalledAt: r.last_recalled_at,
      stabilityDays: r.stability_days,
      recallCount: r.recall_count,
      nowIso
    }),
    archived: !!r.archived,
    promotedMemoryId: r.promoted_memory_id ?? null,
    createdAt: r.created_at,
    lastRecalledAt: r.last_recalled_at
  };
}
function rowToTriple(r) {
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
    supersededBy: r.superseded_by ?? null
  };
}
var SqliteMemoryEngine = class {
  dbPath;
  db;
  constructor(dbPath) {
    this.dbPath = dbPath, dbPath !== ":memory:" && import_node_fs.default.mkdirSync(import_node_path.default.dirname(dbPath), { recursive: !0 }), this.db = new import_node_sqlite.DatabaseSync(dbPath), this.db.exec(SCHEMA_SQL), this.db.prepare("INSERT OR REPLACE INTO engine_meta(key, value) VALUES (?, ?)").run("schema_version", String(SCHEMA_VERSION));
  }
  close() {
    this.db.close();
  }
  runTransaction(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      let result = fn();
      return this.db.exec("COMMIT"), result;
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
      }
      throw err;
    }
  }
  /**
   * Insert or update an immutable memory revision inside an ACID transaction,
   * automatically maintaining bi-temporal `valid_to` / `superseded_by` links
   * and refreshing Knowledge Graph nodes & edges.
   */
  upsertRevision(record, nowIso = (/* @__PURE__ */ new Date()).toISOString()) {
    let validFrom = record.validFrom ?? nowIso, recordedAt = record.recordedAt ?? nowIso, trustLevel = record.trustLevel ?? "human-approved", symbolPath = record.symbolAnchor?.symbolPath ?? null, contentHash = record.symbolAnchor?.contentHash ?? null, searchTokens = buildIndexDocument({
      topic: record.topic,
      condition: record.condition,
      finding: record.finding,
      exception: record.exception,
      evidence: record.evidence,
      aliases: record.aliases,
      symbolPath
    });
    return this.runTransaction(() => {
      this.db.prepare(`
        UPDATE memory_revisions
           SET valid_to = COALESCE(valid_to, ?),
               superseded_by = COALESCE(superseded_by, ?)
         WHERE memory_id = ? AND revision < ? AND valid_to IS NULL
      `).run(validFrom, record.revision, record.memoryId, record.revision), this.db.prepare(`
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
        record.withdrawn ? nowIso : record.validTo ?? null,
        recordedAt,
        record.supersededBy ?? null
      ), this.syncGraphForRecord(record, symbolPath, validFrom);
      let row = this.db.prepare(
        "SELECT * FROM memory_revisions WHERE memory_id = ? AND revision = ?"
      ).get(record.memoryId, record.revision);
      return rowToRevision(row);
    });
  }
  syncGraphForRecord(record, symbolPath, validFrom) {
    let upsertNode = this.db.prepare(`
      INSERT INTO graph_nodes(id, type, label, project, metadata_json)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET label = excluded.label, metadata_json = excluded.metadata_json
    `), upsertEdge = this.db.prepare(`
      INSERT INTO graph_edges(source_id, target_id, relation, weight, valid_from, valid_to)
      VALUES (?, ?, ?, ?, ?, NULL)
      ON CONFLICT(source_id, target_id, relation) DO UPDATE SET weight = excluded.weight, valid_to = NULL
    `), memNodeId = `mem:${record.memoryId}`, projNodeId = `proj:${record.project}`;
    upsertNode.run(memNodeId, "memory", record.topic, record.project, JSON.stringify({ kind: record.kind, revision: record.revision })), upsertNode.run(projNodeId, "project", record.project, record.project, "{}"), upsertEdge.run(memNodeId, projNodeId, "belongs_to", 1, validFrom);
    let filePath = extractFilePath(record.evidence);
    if (filePath) {
      let fileNodeId = `file:${record.project}:${filePath}`;
      upsertNode.run(fileNodeId, "file", filePath, record.project, "{}"), upsertEdge.run(memNodeId, fileNodeId, "anchored_in", 1, validFrom);
    }
    let symbols = extractGraphSymbols({
      finding: record.finding,
      condition: record.condition,
      exception: record.exception,
      aliases: record.aliases,
      symbolPath
    });
    for (let sym of symbols) {
      let symNodeId = `sym:${record.project}:${sym.toLowerCase()}`;
      upsertNode.run(symNodeId, "symbol", sym, record.project, "{}"), upsertEdge.run(memNodeId, symNodeId, "references_symbol", 0.9, validFrom);
    }
  }
  /**
   * Add an explicit typed relationship between two memories (e.g. `contradicts`, `related_to`, `supersedes`).
   */
  linkMemories(sourceMemoryId, targetMemoryId, relation, weight = 1, validFrom = (/* @__PURE__ */ new Date()).toISOString()) {
    this.db.prepare(`
      INSERT INTO graph_edges(source_id, target_id, relation, weight, valid_from, valid_to)
      VALUES (?, ?, ?, ?, ?, NULL)
      ON CONFLICT(source_id, target_id, relation) DO UPDATE SET weight = excluded.weight, valid_to = NULL
    `).run(`mem:${sourceMemoryId}`, `mem:${targetMemoryId}`, relation, weight, validFrom);
  }
  /**
   * Sync an entire array of snapshot records into SQLite WAL (idempotent & transactional).
   */
  syncFromSnapshot(records, nowIso = (/* @__PURE__ */ new Date()).toISOString()) {
    let count = 0;
    for (let rec of records)
      this.upsertRevision(rec, nowIso), count++;
    return count;
  }
  /**
   * Return currently active revisions (not superseded, not withdrawn, not expired).
   */
  listActive({ project = null, today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10) } = {}) {
    let sql = project ? `SELECT * FROM memory_revisions
          WHERE project = ? AND withdrawn = 0 AND valid_to IS NULL AND expires_on > ?
          ORDER BY memory_id ASC` : `SELECT * FROM memory_revisions
          WHERE withdrawn = 0 AND valid_to IS NULL AND expires_on > ?
          ORDER BY memory_id ASC`;
    return (project ? this.db.prepare(sql).all(project, today) : this.db.prepare(sql).all(today)).map(rowToRevision);
  }
  /**
   * Bi-temporal time-travel query: what memories were valid at a given point in time?
   */
  getActiveAsOf(asOfIso, project = null) {
    let sql = project ? `SELECT * FROM memory_revisions
          WHERE project = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)
          ORDER BY memory_id ASC, revision DESC` : `SELECT * FROM memory_revisions
          WHERE valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)
          ORDER BY memory_id ASC, revision DESC`;
    return (project ? this.db.prepare(sql).all(project, asOfIso, asOfIso) : this.db.prepare(sql).all(asOfIso, asOfIso)).map(rowToRevision);
  }
  /**
   * Return full immutable revision timeline for a single memoryId.
   */
  getTimeline(memoryId) {
    return this.db.prepare(
      "SELECT * FROM memory_revisions WHERE memory_id = ? ORDER BY revision ASC"
    ).all(memoryId).map(rowToRevision);
  }
  /**
   * Code-aware FTS5 BM25 search against currently active revisions.
   */
  searchFts(query, {
    project = null,
    today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
    limit = 10
  } = {}) {
    let tokens = tokenizeCodeText(query);
    if (!tokens.length) return [];
    let ftsQuery = tokens.map(escapeFtsToken).join(" OR "), sql = project ? `SELECT r.*, bm25(memory_fts, 0.0, 0.0, 3.0, 2.5, 1.5, 1.2, 1.8, 2.0) AS rank_score
           FROM memory_fts
           JOIN memory_revisions r ON r.id = memory_fts.rowid
          WHERE memory_fts MATCH ?
            AND r.project = ?
            AND r.withdrawn = 0
            AND r.valid_to IS NULL
            AND r.expires_on > ?
          ORDER BY rank_score ASC
          LIMIT ?` : `SELECT r.*, bm25(memory_fts, 0.0, 0.0, 3.0, 2.5, 1.5, 1.2, 1.8, 2.0) AS rank_score
           FROM memory_fts
           JOIN memory_revisions r ON r.id = memory_fts.rowid
          WHERE memory_fts MATCH ?
            AND r.withdrawn = 0
            AND r.valid_to IS NULL
            AND r.expires_on > ?
          ORDER BY rank_score ASC
          LIMIT ?`;
    return (project ? this.db.prepare(sql).all(ftsQuery, project, today, limit) : this.db.prepare(sql).all(ftsQuery, today, limit)).map((row) => {
      let rev = rowToRevision(row), docText = `${rev.topic} ${rev.finding} ${rev.condition} ${rev.exception} ${rev.evidence} ${rev.aliases.join(" ")} ${rev.symbolPath ?? ""}`.toLowerCase(), matchedTokens = tokens.filter((t) => docText.includes(t) || tokenizeCodeText(docText, { dropStopwords: !1 }).includes(t));
      return { revision: rev, bm25: row.rank_score, matchedTokens };
    });
  }
  /**
   * Store a dense Float32Array embedding BLOB for a specific memory revision.
   */
  upsertVector(memoryId, revision, model, vector, updatedAt = (/* @__PURE__ */ new Date()).toISOString()) {
    this.db.prepare(`
      INSERT INTO memory_vectors(memory_id, revision, model, dims, vector_blob, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(memory_id, revision, model) DO UPDATE SET
        dims = excluded.dims,
        vector_blob = excluded.vector_blob,
        updated_at = excluded.updated_at
    `).run(memoryId, revision, model, vector.length, float32ToBuffer(vector), updatedAt);
  }
  /**
   * Pure-JS cosine similarity search over embedded Float32Array BLOBs (zero C++ addons).
   */
  searchVectors(queryVector, {
    model,
    project = null,
    today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
    limit = 10,
    minSimilarity = 0.25
  }) {
    let sql = project ? `SELECT r.*, v.vector_blob
           FROM memory_vectors v
           JOIN memory_revisions r ON r.memory_id = v.memory_id AND r.revision = v.revision
          WHERE v.model = ?
            AND r.project = ?
            AND r.withdrawn = 0
            AND r.valid_to IS NULL
            AND r.expires_on > ?` : `SELECT r.*, v.vector_blob
           FROM memory_vectors v
           JOIN memory_revisions r ON r.memory_id = v.memory_id AND r.revision = v.revision
          WHERE v.model = ?
            AND r.withdrawn = 0
            AND r.valid_to IS NULL
            AND r.expires_on > ?`, rows = project ? this.db.prepare(sql).all(model, project, today) : this.db.prepare(sql).all(model, today), scored = [];
    for (let row of rows) {
      let vec = bufferToFloat32(row.vector_blob), sim = cosineSimilarity(queryVector, vec);
      sim >= minSimilarity && scored.push({ revision: rowToRevision(row), similarity: sim });
    }
    return scored.sort((a, b) => b.similarity - a.similarity), scored.slice(0, limit);
  }
  /**
   * Knowledge Graph multi-hop neighborhood traversal via SQLite `WITH RECURSIVE` CTE.
   * Discovers memories sharing the same file, symbol, or explicit causal edge in < 1 ms.
   */
  getNeighborhood(memoryId, depth = 2) {
    let startId = memoryId.startsWith("mem:") ? memoryId : `mem:${memoryId}`, maxDepth = Math.max(1, Math.min(4, depth)), nodeIds = this.db.prepare(`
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
    `).all(startId, startId, maxDepth).map((r) => r.node_id);
    if (!nodeIds.length)
      return { centerId: startId, depth: maxDepth, nodes: [], edges: [], relatedMemoryIds: [] };
    let placeholders = nodeIds.map(() => "?").join(","), rawNodes = this.db.prepare(
      `SELECT id, type, label, project, metadata_json FROM graph_nodes WHERE id IN (${placeholders})`
    ).all(...nodeIds), rawEdges = this.db.prepare(
      `SELECT source_id, target_id, relation, weight, valid_from, valid_to
         FROM graph_edges
        WHERE source_id IN (${placeholders})
          AND target_id IN (${placeholders})
          AND valid_to IS NULL`
    ).all(...nodeIds, ...nodeIds), nodes = rawNodes.map((n) => ({
      id: n.id,
      type: n.type,
      label: n.label,
      project: n.project,
      metadata: JSON.parse(n.metadata_json || "{}")
    })), edges = rawEdges.map((e) => ({
      sourceId: e.source_id,
      targetId: e.target_id,
      relation: e.relation,
      weight: e.weight,
      validFrom: e.valid_from,
      validTo: e.valid_to
    })), relatedMemoryIds = nodes.filter((n) => n.type === "memory" && n.id !== startId).map((n) => n.id.replace(/^mem:/, ""));
    return { centerId: startId, depth: maxDepth, nodes, edges, relatedMemoryIds };
  }
  // ==========================================================================
  // Tier 1: Self-Editing Core Working Memory Blocks (Letta / MemGPT style)
  // ==========================================================================
  ensureDefaultCoreBlocks(nowIso = (/* @__PURE__ */ new Date()).toISOString()) {
    let stmt = this.db.prepare(`
      INSERT OR IGNORE INTO core_memory_blocks(block_key, label, content, char_limit, version, updated_at, updated_by)
      VALUES (?, ?, '', ?, 1, ?, 'system')
    `);
    for (let b of DEFAULT_CORE_BLOCKS)
      stmt.run(b.key, b.label, b.charLimit, nowIso);
    return this.listCoreBlocks();
  }
  listCoreBlocks() {
    return this.db.prepare(
      "SELECT * FROM core_memory_blocks ORDER BY block_key ASC"
    ).all().map(rowToCoreBlock);
  }
  getCoreBlock(blockKey) {
    let row = this.db.prepare(
      "SELECT * FROM core_memory_blocks WHERE block_key = ?"
    ).get(blockKey);
    return row ? rowToCoreBlock(row) : null;
  }
  updateCoreBlock(params) {
    let key = String(params.blockKey || "").trim();
    if (!/^[a-zA-Z0-9_-]{2,48}$/.test(key))
      throw new Error(`Invalid Core Memory block key: ${key}`);
    let incoming = String(params.content ?? "").trim();
    if (incoming && SECRET_BLOCK_GUARD.test(incoming))
      throw new Error("Core Memory block rejected: suspected secret/credential detected");
    let nowIso = params.nowIso ?? (/* @__PURE__ */ new Date()).toISOString(), updatedBy = params.updatedBy ?? "agent";
    return this.runTransaction(() => {
      let existing = this.getCoreBlock(key), charLimit = Math.max(200, Math.min(4e3, params.charLimit ?? existing?.charLimit ?? 1500)), label = params.label ?? existing?.label ?? key, prevContent = existing?.content ?? "", nextContent = "";
      if (params.operation === "clear" ? nextContent = "" : params.operation === "append" ? nextContent = prevContent ? `${prevContent}
${incoming}` : incoming : nextContent = incoming, nextContent.length > charLimit)
        throw new Error(`Core Memory block "${key}" exceeds char budget (${nextContent.length}/${charLimit}). Compact or replace instead of blindly appending.`);
      let nextVersion = existing ? existing.version + 1 : 1;
      return this.db.prepare(`
        INSERT INTO core_memory_blocks(block_key, label, content, char_limit, version, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(block_key) DO UPDATE SET
          label = excluded.label,
          content = excluded.content,
          char_limit = excluded.char_limit,
          version = excluded.version,
          updated_at = excluded.updated_at,
          updated_by = excluded.updated_by
      `).run(key, label, nextContent, charLimit, nextVersion, nowIso, updatedBy), this.db.prepare(`
        INSERT INTO core_block_history(block_key, version, operation, previous_content, new_content, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(key, nextVersion, params.operation, prevContent, nextContent, nowIso, updatedBy), this.getCoreBlock(key);
    });
  }
  getCoreBlockHistory(blockKey, limit = 20) {
    return this.db.prepare(
      "SELECT * FROM core_block_history WHERE block_key = ? ORDER BY version DESC LIMIT ?"
    ).all(blockKey, limit).map((r) => ({
      id: r.id,
      blockKey: r.block_key,
      version: r.version,
      operation: r.operation,
      previousContent: r.previous_content,
      newContent: r.new_content,
      updatedAt: r.updated_at,
      updatedBy: r.updated_by
    }));
  }
  // ==========================================================================
  // Tier 2: Episodic Memory (Cross-Session Trial-and-Error + Ebbinghaus Decay)
  // ==========================================================================
  logEpisode(input) {
    let goal = String(input.goal || "").trim(), resolution = String(input.resolution || "").trim();
    if (!goal || !resolution) throw new Error("Episode requires non-empty goal and resolution");
    let combinedText = [goal, resolution, ...input.attempts ?? [], ...input.failures ?? []].join(" ");
    if (SECRET_BLOCK_GUARD.test(combinedText))
      throw new Error("Episode rejected: suspected secret/credential detected");
    let nowIso = input.createdAt ?? (/* @__PURE__ */ new Date()).toISOString(), episodeId = `ep_${(0, import_node_crypto.randomUUID)().replace(/-/g, "").slice(0, 12)}`, attempts = (input.attempts ?? []).map((s) => s.trim()).filter(Boolean), failures = (input.failures ?? []).map((s) => s.trim()).filter(Boolean), files = (input.files ?? []).map((s) => s.trim()).filter(Boolean), symbols = (input.symbols ?? []).map((s) => s.trim()).filter(Boolean), outcome = input.outcome ?? "solved", importance = Math.max(0.1, Math.min(1, input.importance ?? (failures.length > 0 ? 0.78 : 0.62))), searchTokens = tokenizeCodeText(
      [goal, ...attempts, ...failures, resolution, ...files, ...symbols].join(" "),
      { dropStopwords: !1 }
    ).join(" ");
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
        nowIso
      );
      let row = this.db.prepare("SELECT * FROM episodic_memories WHERE episode_id = ?").get(episodeId);
      return rowToEpisode(row, nowIso);
    });
  }
  listEpisodes({
    project = null,
    includeArchived = !1,
    limit = 50,
    nowIso = (/* @__PURE__ */ new Date()).toISOString()
  } = {}) {
    let clauses = [], params = [];
    project && project !== "all" && (clauses.push("project = ?"), params.push(project)), includeArchived || clauses.push("archived = 0");
    let where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    return params.push(limit), this.db.prepare(
      `SELECT * FROM episodic_memories ${where} ORDER BY last_recalled_at DESC LIMIT ?`
    ).all(...params).map((r) => rowToEpisode(r, nowIso)).sort((a, b) => b.activation - a.activation);
  }
  searchEpisodes(query, {
    project = null,
    limit = 5,
    includeArchived = !1,
    reinforce = !0,
    nowIso = (/* @__PURE__ */ new Date()).toISOString()
  } = {}) {
    let tokens = tokenizeCodeText(query);
    if (!tokens.length) return [];
    let ftsQuery = tokens.map(escapeFtsToken).join(" OR "), clauses = ["episodic_fts MATCH ?"], params = [ftsQuery];
    project && project !== "all" && (clauses.push("e.project = ?"), params.push(project)), includeArchived || clauses.push("e.archived = 0"), params.push(limit * 3);
    let scored = this.db.prepare(`
      SELECT e.*, bm25(episodic_fts, 0.0, 0.0, 2.5, 2.0, 2.2, 1.8) AS rank_score
        FROM episodic_fts
        JOIN episodic_memories e ON e.id = episodic_fts.rowid
       WHERE ${clauses.join(" AND ")}
       ORDER BY rank_score ASC
       LIMIT ?
    `).all(...params).map((row, idx) => {
      let ep = rowToEpisode(row, nowIso), lexicalScore = 1 / (1 + idx * 0.35), score = Number((lexicalScore * 0.65 + ep.activation * 0.35).toFixed(4));
      return { episode: ep, score };
    });
    scored.sort((a, b) => b.score - a.score);
    let top = scored.slice(0, limit);
    if (reinforce && top.length > 0) {
      let reinforceStmt = this.db.prepare(`
        UPDATE episodic_memories
           SET recall_count = recall_count + 1,
               stability_days = MIN(365.0, stability_days * 1.45),
               last_recalled_at = ?
         WHERE episode_id = ?
      `);
      this.runTransaction(() => {
        for (let item of top)
          reinforceStmt.run(nowIso, item.episode.episodeId), item.episode.recallCount += 1, item.episode.stabilityDays = Math.min(365, Number((item.episode.stabilityDays * 1.45).toFixed(2))), item.episode.lastRecalledAt = nowIso, item.episode.activation = computeEpisodeActivation({
            importance: item.episode.importance,
            lastRecalledAt: nowIso,
            stabilityDays: item.episode.stabilityDays,
            recallCount: item.episode.recallCount,
            nowIso
          });
      });
    }
    return top;
  }
  archiveEpisode(episodeId) {
    this.db.prepare("UPDATE episodic_memories SET archived = 1 WHERE episode_id = ?").run(episodeId);
  }
  markEpisodePromoted(episodeId, memoryId) {
    this.db.prepare("UPDATE episodic_memories SET promoted_memory_id = ? WHERE episode_id = ?").run(memoryId, episodeId);
  }
  // ==========================================================================
  // Tier 3: Bi-Temporal Semantic Triples with Automatic Contradiction Supersession
  // ==========================================================================
  assertTriple(input, nowIso = (/* @__PURE__ */ new Date()).toISOString()) {
    let subject = String(input.subject || "").trim(), predicate = String(input.predicate || "").trim(), object = String(input.object || "").trim();
    if (!subject || !predicate || !object)
      throw new Error("Semantic triple requires non-empty subject, predicate, and object");
    if (SECRET_BLOCK_GUARD.test(`${subject} ${predicate} ${object}`))
      throw new Error("Semantic triple rejected: suspected secret/credential detected");
    let sNorm = normKey(subject), pNorm = normKey(predicate), oNorm = normKey(object), validFrom = input.validFrom ?? nowIso, confidence = Math.max(0.1, Math.min(1, input.confidence ?? 0.85));
    return this.runTransaction(() => {
      let activeSame = this.db.prepare(`
        SELECT * FROM semantic_triples
         WHERE project = ? AND subject_norm = ? AND predicate_norm = ? AND valid_to IS NULL
      `).all(input.project, sNorm, pNorm), exact = activeSame.find((r) => normKey(r.object) === oNorm);
      if (exact) {
        let boosted = Number(Math.min(1, exact.confidence + 0.05).toFixed(3));
        this.db.prepare("UPDATE semantic_triples SET confidence = ?, recorded_at = ? WHERE id = ?").run(boosted, nowIso, exact.id);
        let updated = this.db.prepare("SELECT * FROM semantic_triples WHERE id = ?").get(exact.id);
        return { triple: rowToTriple(updated), action: "reinforced", supersededTriples: [] };
      }
      let info = this.db.prepare(`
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
        nowIso
      ), newId = Number(info.lastInsertRowid), supersededTriples = [];
      if (activeSame.length > 0) {
        let closeStmt = this.db.prepare(
          "UPDATE semantic_triples SET valid_to = ?, superseded_by = ? WHERE id = ?"
        );
        for (let old of activeSame)
          closeStmt.run(validFrom, newId, old.id), supersededTriples.push({ ...rowToTriple(old), validTo: validFrom, supersededBy: newId });
      }
      let upsertNode = this.db.prepare(`
        INSERT INTO graph_nodes(id, type, label, project, metadata_json)
        VALUES (?, 'concept', ?, ?, '{}')
        ON CONFLICT(id) DO UPDATE SET label = excluded.label
      `), subNode = `ent:${input.project}:${sNorm}`, objNode = `ent:${input.project}:${oNorm}`;
      if (upsertNode.run(subNode, subject, input.project), upsertNode.run(objNode, object, input.project), supersededTriples.length)
        for (let old of supersededTriples)
          this.db.prepare(`
            UPDATE graph_edges SET valid_to = ?
             WHERE source_id = ? AND target_id = ? AND relation = 'related_to' AND valid_to IS NULL
          `).run(validFrom, subNode, `ent:${input.project}:${normKey(old.object)}`);
      this.db.prepare(`
        INSERT INTO graph_edges(source_id, target_id, relation, weight, valid_from, valid_to)
        VALUES (?, ?, 'related_to', ?, ?, NULL)
        ON CONFLICT(source_id, target_id, relation) DO UPDATE SET weight = excluded.weight, valid_to = NULL
      `).run(subNode, objNode, confidence, validFrom);
      let created = this.db.prepare("SELECT * FROM semantic_triples WHERE id = ?").get(newId);
      return {
        triple: rowToTriple(created),
        action: supersededTriples.length > 0 ? "superseded" : "inserted",
        supersededTriples
      };
    });
  }
  listTriples({
    project = null,
    includeSuperseded = !1,
    asOf = null,
    limit = 100
  } = {}) {
    let clauses = [], params = [];
    project && project !== "all" && (clauses.push("project = ?"), params.push(project)), asOf ? (clauses.push("valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)"), params.push(asOf, asOf)) : includeSuperseded || clauses.push("valid_to IS NULL");
    let where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    return params.push(limit), this.db.prepare(
      `SELECT * FROM semantic_triples ${where} ORDER BY recorded_at DESC, id DESC LIMIT ?`
    ).all(...params).map(rowToTriple);
  }
  searchTriples(query, { project = null, limit = 8 } = {}) {
    let tokens = tokenizeCodeText(query);
    return tokens.length ? this.listTriples({ project, includeSuperseded: !1, limit: 200 }).map((t) => {
      let text = `${t.subject} ${t.predicate} ${t.object}`.toLowerCase(), toks = new Set(tokenizeCodeText(text, { dropStopwords: !1 })), hits = tokens.filter((q) => text.includes(q) || toks.has(q)).length;
      return { triple: t, score: hits * t.confidence };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.triple) : [];
  }
  /**
   * Return lightweight engine telemetry across all 4 cognitive tiers.
   */
  stats() {
    let jm = this.db.prepare("PRAGMA journal_mode").get(), count = (sql) => this.db.prepare(sql).get()?.c ?? 0;
    return {
      schemaVersion: SCHEMA_VERSION,
      journalMode: String(jm?.journal_mode ?? "unknown"),
      revisions: count("SELECT COUNT(*) AS c FROM memory_revisions"),
      activeMemories: count("SELECT COUNT(*) AS c FROM memory_revisions WHERE withdrawn = 0 AND valid_to IS NULL"),
      graphNodes: count("SELECT COUNT(*) AS c FROM graph_nodes"),
      graphEdges: count("SELECT COUNT(*) AS c FROM graph_edges WHERE valid_to IS NULL"),
      vectors: count("SELECT COUNT(*) AS c FROM memory_vectors"),
      coreBlocks: count("SELECT COUNT(*) AS c FROM core_memory_blocks"),
      activeEpisodes: count("SELECT COUNT(*) AS c FROM episodic_memories WHERE archived = 0"),
      archivedEpisodes: count("SELECT COUNT(*) AS c FROM episodic_memories WHERE archived = 1"),
      activeTriples: count("SELECT COUNT(*) AS c FROM semantic_triples WHERE valid_to IS NULL"),
      supersededTriples: count("SELECT COUNT(*) AS c FROM semantic_triples WHERE valid_to IS NOT NULL")
    };
  }
};

// src/drift/ast-anchor.ts
var import_node_fs2 = __toESM(require("node:fs")), import_node_path2 = __toESM(require("node:path")), import_node_crypto2 = require("node:crypto"), import_node_child_process = require("node:child_process"), MAX_SOURCE_BYTES = 2 * 1024 * 1024, REF_PATTERN = /^((?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.[a-zA-Z0-9]+):([1-9]\d{0,6})$/, EXPIRING_SOON_DAYS = 14, DAY_MS = 864e5, activeTreeSitterAdapter = null;
function registerTreeSitterAdapter(adapter) {
  activeTreeSitterAdapter = adapter;
}
function clearTreeSitterAdapter() {
  activeTreeSitterAdapter = null;
}
function getActiveParserMode() {
  return activeTreeSitterAdapter ? `tree-sitter:${activeTreeSitterAdapter.name}` : "lexer-state-machine";
}
function detectLanguage(filePath) {
  switch (import_node_path2.default.extname(filePath).toLowerCase()) {
    case ".ts":
    case ".tsx":
    case ".mts":
    case ".cts":
      return "typescript";
    case ".js":
    case ".jsx":
    case ".mjs":
    case ".cjs":
      return "javascript";
    case ".java":
    case ".kt":
      return "java";
    case ".py":
      return "python";
    case ".go":
      return "go";
    case ".rs":
      return "rust";
    case ".c":
    case ".cc":
    case ".cpp":
    case ".h":
    case ".hpp":
      return "cpp";
    default:
      return "generic";
  }
}
function normalizeCodeBlock(source, language) {
  let clean = source;
  return language === "python" ? clean = clean.replace(/#.*$/gm, "") : clean = clean.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""), clean.replace(/\s+/g, " ").trim();
}
function hashNormalizedBlock(source, language) {
  let norm = normalizeCodeBlock(source, language);
  return (0, import_node_crypto2.createHash)("sha256").update(norm).digest("hex").slice(0, 16);
}
function findBraceBlockEnd(lines, startIdx) {
  let depth = 0, seenOpen = !1, inBlockComment = !1, inTemplate = !1;
  for (let i = startIdx; i < lines.length; i++) {
    let line = lines[i], inSingle = !1, inDouble = !1;
    for (let j = 0; j < line.length; j++) {
      let ch = line[j], next = line[j + 1] ?? "";
      if (inBlockComment) {
        ch === "*" && next === "/" && (inBlockComment = !1, j++);
        continue;
      }
      if (inSingle) {
        if (ch === "\\") {
          j++;
          continue;
        }
        ch === "'" && (inSingle = !1);
        continue;
      }
      if (inDouble) {
        if (ch === "\\") {
          j++;
          continue;
        }
        ch === '"' && (inDouble = !1);
        continue;
      }
      if (inTemplate) {
        if (ch === "\\") {
          j++;
          continue;
        }
        ch === "`" && (inTemplate = !1);
        continue;
      }
      if (ch === "/" && next === "/") break;
      if (ch === "/" && next === "*") {
        inBlockComment = !0, j++;
        continue;
      }
      if (ch === "'") {
        inSingle = !0;
        continue;
      }
      if (ch === '"') {
        inDouble = !0;
        continue;
      }
      if (ch === "`") {
        inTemplate = !0;
        continue;
      }
      if (ch === "{")
        depth++, seenOpen = !0;
      else if (ch === "}" && (depth--, seenOpen && depth <= 0))
        return i + 1;
    }
    if (!seenOpen && !inBlockComment && /;\s*$/.test(line)) return i + 1;
  }
  return Math.min(lines.length, startIdx + 1);
}
function findIndentBlockEnd(lines, startIdx) {
  let baseLine = lines[startIdx] ?? "", baseIndent = baseLine.length - baseLine.trimStart().length, lastNonEmpty = startIdx + 1;
  for (let i = startIdx + 1; i < lines.length; i++) {
    let raw = lines[i] ?? "";
    if (!raw.trim()) continue;
    if (raw.length - raw.trimStart().length <= baseIndent) break;
    lastNonEmpty = i + 1;
  }
  return lastNonEmpty;
}
function parseStructuralSymbols(source, filePath) {
  let language = detectLanguage(filePath);
  if (activeTreeSitterAdapter) {
    let tsBlocks = activeTreeSitterAdapter.parseSymbols(source, filePath, language);
    if (tsBlocks && tsBlocks.length > 0) return tsBlocks;
  }
  let lines = source.split(/\r?\n/), blocks = [], containerStack = [], popExpired = (lineNum) => {
    for (; containerStack.length && containerStack[containerStack.length - 1].endLine < lineNum; )
      containerStack.pop();
  };
  for (let i = 0; i < lines.length; i++) {
    let lineNum = i + 1;
    popExpired(lineNum);
    let trimmed = (lines[i] ?? "").trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("#")) continue;
    let match = null, kind = null, name = null;
    if (language === "python")
      (match = trimmed.match(/^class\s+([A-Za-z_]\w*)/)) ? (kind = "class", name = match[1]) : (match = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_]\w*)/)) ? (kind = containerStack.length ? "method" : "function", name = match[1]) : (match = trimmed.match(/^([A-Z][A-Z0-9_]{2,})\s*=/)) && (kind = "const", name = match[1]);
    else if (language === "go")
      (match = trimmed.match(/^type\s+([A-Za-z_]\w*)\s+struct\b/)) ? (kind = "struct", name = match[1]) : (match = trimmed.match(/^type\s+([A-Za-z_]\w*)\s+interface\b/)) ? (kind = "interface", name = match[1]) : (match = trimmed.match(/^func\s+(?:\([^)]+\)\s+)?([A-Za-z_]\w*)\s*\(/)) ? (kind = "function", name = match[1]) : (match = trimmed.match(/^(?:const|var)\s+([A-Za-z_]\w*)/)) && (kind = "const", name = match[1]);
    else if (language === "rust")
      (match = trimmed.match(/^(?:pub\s+)?struct\s+([A-Za-z_]\w*)/)) ? (kind = "struct", name = match[1]) : (match = trimmed.match(/^(?:pub\s+)?trait\s+([A-Za-z_]\w*)/)) ? (kind = "interface", name = match[1]) : (match = trimmed.match(/^impl(?:<[^>]+>)?\s+(?:[A-Za-z_]\w*\s+for\s+)?([A-Za-z_]\w*)/)) ? (kind = "class", name = match[1]) : (match = trimmed.match(/^(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/)) ? (kind = containerStack.length ? "method" : "function", name = match[1]) : (match = trimmed.match(/^(?:pub\s+)?const\s+([A-Z][A-Z0-9_]+)/)) && (kind = "const", name = match[1]);
    else if (match = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:public\s+|private\s+|protected\s+)?(?:abstract\s+|final\s+)?class\s+([A-Za-z_$][\w$]*)/))
      kind = "class", name = match[1];
    else if (match = trimmed.match(/^(?:export\s+)?(?:public\s+)?interface\s+([A-Za-z_$][\w$]*)/))
      kind = "interface", name = match[1];
    else if (match = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/))
      kind = "function", name = match[1];
    else if (match = trimmed.match(/^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\(|[A-Za-z_$][\w$]*\s*=>)/))
      kind = "function", name = match[1];
    else if (match = trimmed.match(/^(?:public|private|protected)\s+static\s+final\s+[\w<>, ?[\]]+\s+([A-Z][A-Z0-9_]{1,})\s*=/))
      kind = "const", name = match[1];
    else if (match = trimmed.match(/^(?:export\s+)?const\s+([A-Z][A-Z0-9_]{2,})\s*=/))
      kind = "const", name = match[1];
    else if (containerStack.length && (match = trimmed.match(/^(?:public|private|protected|static|async|override|\s)*(?:[\w<>, ?[\]]+\s+)?([a-zA-Z_$][\w$]*)\s*\([^;]*\)\s*(?::\s*[\w<>|&[\]\s]+)?\s*\{/))) {
      let candidate = match[1];
      ["if", "for", "while", "switch", "catch", "return", "new"].includes(candidate) || (kind = "method", name = candidate);
    }
    if (!kind || !name) continue;
    let endLine = kind === "const" ? lineNum : language === "python" ? findIndentBlockEnd(lines, i) : findBraceBlockEnd(lines, i), parentPrefix = containerStack.map((c) => c.name).join("."), symbolPath = parentPrefix ? `${parentPrefix}.${name}` : name, snippet = lines.slice(i, endLine).join(`
`);
    blocks.push({
      name,
      kind,
      symbolPath,
      startLine: lineNum,
      endLine,
      signature: trimmed.slice(0, 120),
      contentHash: hashNormalizedBlock(snippet, language)
    }), (kind === "class" || kind === "interface" || kind === "struct") && containerStack.push({ name, endLine });
  }
  return blocks;
}
function extractSymbolAnchor(rootDir, evidenceRef) {
  let m = REF_PATTERN.exec(String(evidenceRef || "").trim());
  if (!m) return null;
  let filePath = m[1], citedLine = Number.parseInt(m[2], 10), resolved = safeResolveFile(rootDir, filePath);
  if (!resolved) return null;
  let source = import_node_fs2.default.readFileSync(resolved, "utf8"), language = detectLanguage(filePath), lines = source.split(/\r?\n/);
  if (citedLine < 1 || citedLine > lines.length) return null;
  let best = parseStructuralSymbols(source, filePath).filter((b) => citedLine >= b.startLine && citedLine <= b.endLine).sort((a, b) => a.endLine - a.startLine - (b.endLine - b.startLine))[0];
  if (best)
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
      normalizedSignature: best.signature
    };
  let wStart = Math.max(1, citedLine - 2), wEnd = Math.min(lines.length, citedLine + 2), snippet = lines.slice(wStart - 1, wEnd).join(`
`);
  return {
    filePath,
    language,
    citedLine,
    symbolName: null,
    symbolKind: "block",
    symbolPath: null,
    startLine: wStart,
    endLine: wEnd,
    contentHash: hashNormalizedBlock(snippet, language),
    normalizedSignature: (lines[citedLine - 1] ?? "").trim().slice(0, 120)
  };
}
function safeResolveFile(rootDir, relPath) {
  try {
    let realRoot = import_node_fs2.default.realpathSync(rootDir), target = import_node_path2.default.resolve(realRoot, relPath), rel = import_node_path2.default.relative(realRoot, target);
    if (!rel || rel.startsWith("..") || import_node_path2.default.isAbsolute(rel) || !import_node_fs2.default.existsSync(target)) return null;
    let st = import_node_fs2.default.lstatSync(target);
    return st.isSymbolicLink() || !st.isFile() || st.size > MAX_SOURCE_BYTES ? null : target;
  } catch {
    return null;
  }
}
function detectGitRename(repoRoot, oldRelPath) {
  try {
    let out = (0, import_node_child_process.execFileSync)(
      "git",
      ["log", "--diff-filter=R", "--summary", "-n", "5", "--follow", "--name-status", "--format=", "--", oldRelPath],
      { cwd: repoRoot, encoding: "utf8", timeout: 2500, stdio: ["ignore", "pipe", "ignore"] }
    );
    for (let line of out.split(/\r?\n/)) {
      let m = /^R\d*\t([^\t]+)\t([^\t]+)$/.exec(line.trim());
      if (m) {
        let newPath = m[2].trim();
        if (safeResolveFile(repoRoot, newPath)) return newPath;
      }
    }
    let statusOut = (0, import_node_child_process.execFileSync)(
      "git",
      ["status", "--porcelain"],
      { cwd: repoRoot, encoding: "utf8", timeout: 2e3, stdio: ["ignore", "pipe", "ignore"] }
    );
    for (let line of statusOut.split(/\r?\n/)) {
      let m = /^R.\s+(.+?)\s+->\s+(.+)$/.exec(line);
      if (m && m[1].trim() === oldRelPath) {
        let newPath = m[2].trim();
        if (safeResolveFile(repoRoot, newPath)) return newPath;
      }
    }
  } catch {
  }
  return null;
}
function extractFallbackKeywords(record) {
  let out = /* @__PURE__ */ new Set();
  for (let a of record.aliases ?? [])
    /^[A-Za-z_][A-Za-z0-9_.:-]{2,}$/.test(a.trim()) && out.add(a.trim());
  let text = `${record.finding} ${record.condition} ${record.exception}`;
  for (let m of text.matchAll(/\b(?:[A-Z][A-Z0-9_]{2,}|[A-Z][a-z0-9]+[A-Z][a-zA-Z0-9]*|[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9.]+)\b/g))
    out.add(m[0]);
  return [...out];
}
function daysUntil(expiresOn, today) {
  let exp = Date.parse(`${expiresOn}T00:00:00Z`), cur = Date.parse(`${today}T00:00:00Z`);
  return !Number.isFinite(exp) || !Number.isFinite(cur) ? null : Math.round((exp - cur) / DAY_MS);
}
function checkAstDriftForRecord(record, repoRoot, { today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10) } = {}) {
  let remaining = daysUntil(record.expiresOn, today), expiringSoon = remaining !== null && remaining <= EXPIRING_SOON_DAYS, base = {
    memoryId: record.memoryId,
    project: record.project,
    topic: record.topic,
    kind: record.kind,
    revision: record.revision,
    evidence: record.evidence,
    expiresOn: record.expiresOn,
    daysUntilExpiry: remaining,
    expiringSoon
  }, m = REF_PATTERN.exec(String(record.evidence || "").trim());
  if (!m)
    return {
      ...base,
      status: "invalid_ref",
      confidence: "file-missing",
      reason: "\u8BC1\u636E\u5F15\u7528\u683C\u5F0F\u65E0\u6548\uFF08\u987B\u4E3A file:line\uFF09",
      reasonEn: "Invalid evidence reference format (must be file:line).",
      citedLine: null,
      totalLines: null,
      suggestedLine: null,
      suggestedEvidence: null,
      renamedTo: null,
      lineDelta: null,
      anchor: null,
      matchedSymbols: []
    };
  let filePath = m[1], citedLine = Number.parseInt(m[2], 10), roots = [repoRoot, import_node_path2.default.join(repoRoot, record.project)], resolvedFile = null, matchedRoot = repoRoot;
  for (let r of roots) {
    let f = safeResolveFile(r, filePath);
    if (f) {
      resolvedFile = f, matchedRoot = r;
      break;
    }
  }
  if (!resolvedFile) {
    let renamed = detectGitRename(repoRoot, filePath);
    if (renamed) {
      let newAnchor = extractSymbolAnchor(repoRoot, `${renamed}:${citedLine}`), targetLine = newAnchor?.startLine ?? citedLine;
      return {
        ...base,
        status: "renamed",
        confidence: "git-renamed",
        reason: `\u8BC1\u636E\u6587\u4EF6\u5DF2\u91CD\u547D\u540D\u4E3A ${renamed}`,
        reasonEn: `Evidence file was renamed to ${renamed}.`,
        citedLine,
        totalLines: null,
        suggestedLine: targetLine,
        suggestedEvidence: `${renamed}:${targetLine}`,
        renamedTo: renamed,
        lineDelta: targetLine - citedLine,
        anchor: newAnchor,
        matchedSymbols: newAnchor?.symbolPath ? [newAnchor.symbolPath] : []
      };
    }
    return {
      ...base,
      status: "missing",
      confidence: "file-missing",
      reason: "\u8BC1\u636E\u6587\u4EF6\u4E0D\u5B58\u5728\u6216\u5DF2\u88AB\u5220\u9664",
      reasonEn: "Evidence file not found (may have been deleted or moved).",
      citedLine,
      totalLines: null,
      suggestedLine: null,
      suggestedEvidence: null,
      renamedTo: null,
      lineDelta: null,
      anchor: null,
      matchedSymbols: []
    };
  }
  let source = import_node_fs2.default.readFileSync(resolvedFile, "utf8"), lines = source.split(/\r?\n/), totalLines = lines.length, blocks = parseStructuralSymbols(source, filePath), storedAnchor = record.symbolAnchor ?? null, keywords = extractFallbackKeywords(record);
  if (storedAnchor?.symbolPath) {
    let byPath = blocks.find((b) => b.symbolPath === storedAnchor.symbolPath);
    if (byPath) {
      let hashChanged = !!(storedAnchor.contentHash && byPath.contentHash !== storedAnchor.contentHash), moved = citedLine < byPath.startLine || citedLine > byPath.endLine, currentAnchor = {
        filePath,
        language: detectLanguage(filePath),
        citedLine: byPath.startLine,
        symbolName: byPath.name,
        symbolKind: byPath.kind,
        symbolPath: byPath.symbolPath,
        startLine: byPath.startLine,
        endLine: byPath.endLine,
        contentHash: byPath.contentHash,
        normalizedSignature: byPath.signature
      };
      if (!moved && !hashChanged)
        return {
          ...base,
          status: "verified",
          confidence: "ast-exact",
          reason: `AST \u7B26\u53F7 ${byPath.symbolPath} \u4F4D\u7F6E\u4E0E\u8BED\u4E49\u54C8\u5E0C\u5747\u5B8C\u5168\u5339\u914D`,
          reasonEn: `AST symbol ${byPath.symbolPath} and structural hash verified.`,
          citedLine,
          totalLines,
          suggestedLine: null,
          suggestedEvidence: null,
          renamedTo: null,
          lineDelta: 0,
          anchor: currentAnchor,
          matchedSymbols: [byPath.symbolPath]
        };
      if (hashChanged) {
        let sugLine = moved ? byPath.startLine : citedLine;
        return {
          ...base,
          status: "symbol_modified",
          confidence: "symbol-modified",
          reason: `AST \u7B26\u53F7 ${byPath.symbolPath} \u5185\u90E8\u5B9E\u73B0\u5DF2\u53D8\u66F4\uFF08L${byPath.startLine}-L${byPath.endLine}\uFF09\uFF0C\u8BF7\u590D\u6838\u8BB0\u5FC6\u7ED3\u8BBA\u662F\u5426\u4ECD\u6210\u7ACB`,
          reasonEn: `Implementation inside AST symbol ${byPath.symbolPath} (L${byPath.startLine}-L${byPath.endLine}) changed; please re-verify.`,
          citedLine,
          totalLines,
          suggestedLine: sugLine,
          suggestedEvidence: `${filePath}:${sugLine}`,
          renamedTo: null,
          lineDelta: sugLine - citedLine,
          anchor: currentAnchor,
          matchedSymbols: [byPath.symbolPath]
        };
      }
      return {
        ...base,
        status: "shifted",
        confidence: "ast-shifted",
        reason: `AST \u7B26\u53F7 ${byPath.symbolPath} \u5DF2\u6574\u4F53\u79FB\u52A8\u81F3\u7B2C ${byPath.startLine} \u884C\uFF08\u8BED\u4E49\u54C8\u5E0C\u672A\u53D8\uFF09`,
        reasonEn: `AST symbol ${byPath.symbolPath} moved to L${byPath.startLine} (structural hash unchanged).`,
        citedLine,
        totalLines,
        suggestedLine: byPath.startLine,
        suggestedEvidence: `${filePath}:${byPath.startLine}`,
        renamedTo: null,
        lineDelta: byPath.startLine - citedLine,
        anchor: currentAnchor,
        matchedSymbols: [byPath.symbolPath]
      };
    }
    if (storedAnchor.contentHash) {
      let byHash = blocks.find((b) => b.contentHash === storedAnchor.contentHash);
      if (byHash)
        return {
          ...base,
          status: "shifted",
          confidence: "ast-shifted",
          reason: `\u539F\u7B26\u53F7 ${storedAnchor.symbolPath} \u5DF2\u91CD\u547D\u540D\u4E3A ${byHash.symbolPath}\uFF08\u7B2C ${byHash.startLine} \u884C\uFF0C\u4EE3\u7801\u4F53\u672A\u53D8\uFF09`,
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
            normalizedSignature: byHash.signature
          },
          matchedSymbols: [byHash.symbolPath]
        };
    }
  }
  let liveAnchor = citedLine <= totalLines ? extractSymbolAnchor(matchedRoot, record.evidence) : null, windowStart = Math.max(1, citedLine - 10), windowEnd = Math.min(totalLines, citedLine + 10), windowText = lines.slice(windowStart - 1, windowEnd).join(`
`).toLowerCase(), nearHits = keywords.filter((k) => windowText.includes(k.toLowerCase()));
  if (citedLine > totalLines) {
    let bestLine = null, bestHits = [];
    for (let i = 0; i < lines.length; i++) {
      let low = lines[i].toLowerCase(), hits = keywords.filter((k) => low.includes(k.toLowerCase()));
      hits.length > bestHits.length && (bestHits = hits, bestLine = i + 1);
    }
    return {
      ...base,
      status: "out_of_range",
      confidence: "line-bounds",
      reason: bestLine ? `\u5F15\u7528\u884C\u53F7 ${citedLine} \u8D85\u51FA\u603B\u884C\u6570\uFF08${totalLines}\uFF09\uFF0C\u5173\u8054\u7B26\u53F7\u51FA\u73B0\u5728\u7B2C ${bestLine} \u884C` : `\u5F15\u7528\u884C\u53F7 ${citedLine} \u8D85\u51FA\u5F53\u524D\u6587\u4EF6\u603B\u884C\u6570\uFF08${totalLines}\uFF09`,
      reasonEn: bestLine ? `Cited line L${citedLine} exceeds file length (${totalLines}); symbol detected at L${bestLine}.` : `Cited line L${citedLine} exceeds file length (${totalLines}).`,
      citedLine,
      totalLines,
      suggestedLine: bestLine,
      suggestedEvidence: bestLine ? `${filePath}:${bestLine}` : null,
      renamedTo: null,
      lineDelta: bestLine ? bestLine - citedLine : null,
      anchor: bestLine ? extractSymbolAnchor(matchedRoot, `${filePath}:${bestLine}`) : null,
      matchedSymbols: bestHits
    };
  }
  if (keywords.length && !nearHits.length) {
    let bestLine = null, bestHits = [];
    for (let i = 0; i < lines.length; i++) {
      let low = lines[i].toLowerCase(), hits = keywords.filter((k) => low.includes(k.toLowerCase()));
      hits.length > bestHits.length && (bestHits = hits, bestLine = i + 1);
    }
    if (bestLine && Math.abs(bestLine - citedLine) > 10) {
      let movedAnchor = extractSymbolAnchor(matchedRoot, `${filePath}:${bestLine}`);
      return {
        ...base,
        status: "shifted",
        confidence: movedAnchor?.symbolPath ? "ast-shifted" : "line-bounds",
        reason: `\u5F15\u7528\u4F4D\u7F6E\u9644\u8FD1\uFF08\xB110 \u884C\uFF09\u672A\u547D\u4E2D\u5173\u952E\u6807\u8BC6\uFF0C\u5728\u7B2C ${bestLine} \u884C${movedAnchor?.symbolPath ? `\uFF08${movedAnchor.symbolPath}\uFF09` : ""}\u53D1\u73B0 ${bestHits.join(", ")}`,
        reasonEn: `Anchor symbol (${bestHits.join(", ")}) not found near L${citedLine}; detected at L${bestLine}${movedAnchor?.symbolPath ? ` (${movedAnchor.symbolPath})` : ""}.`,
        citedLine,
        totalLines,
        suggestedLine: bestLine,
        suggestedEvidence: `${filePath}:${bestLine}`,
        renamedTo: null,
        lineDelta: bestLine - citedLine,
        anchor: movedAnchor,
        matchedSymbols: bestHits
      };
    }
  }
  return {
    ...base,
    status: "verified",
    confidence: liveAnchor?.symbolPath ? "ast-exact" : "line-bounds",
    reason: liveAnchor?.symbolPath ? `\u6E90\u7801\u6709\u6548\uFF0C\u5DF2\u81EA\u52A8\u7ED1\u5B9A AST \u7B26\u53F7 ${liveAnchor.symbolPath}\uFF08L${liveAnchor.startLine}-L${liveAnchor.endLine}\uFF09` : `\u6E90\u7801\u5B58\u5728\u4E14\u884C\u53F7\u6709\u6548\uFF08\u5171 ${totalLines} \u884C\uFF09`,
    reasonEn: liveAnchor?.symbolPath ? `Verified and bound to AST symbol ${liveAnchor.symbolPath} (L${liveAnchor.startLine}-L${liveAnchor.endLine}).` : `Source file exists and line bounds are valid (${totalLines} lines).`,
    citedLine,
    totalLines,
    suggestedLine: null,
    suggestedEvidence: null,
    renamedTo: null,
    lineDelta: 0,
    anchor: liveAnchor,
    matchedSymbols: nearHits.length ? nearHits : liveAnchor?.symbolPath ? [liveAnchor.symbolPath] : []
  };
}
function checkAstDriftBatch(records, repoRoot, options) {
  let summary = {
    verified: 0,
    shifted: 0,
    symbolModified: 0,
    renamed: 0,
    outOfRange: 0,
    missing: 0,
    driftedTotal: 0,
    expiringSoon: 0
  }, items = records.map((r) => {
    let res = checkAstDriftForRecord(r, repoRoot, options);
    return res.expiringSoon && summary.expiringSoon++, res.status === "verified" ? summary.verified++ : res.status === "shifted" ? (summary.shifted++, summary.driftedTotal++) : res.status === "symbol_modified" ? (summary.symbolModified++, summary.driftedTotal++) : res.status === "renamed" ? (summary.renamed++, summary.driftedTotal++) : res.status === "out_of_range" ? (summary.outOfRange++, summary.driftedTotal++) : (summary.missing++, summary.driftedTotal++), res;
  });
  return { summary, items };
}

// src/retrieval/hybrid-engine.ts
var RRF_K = 60, FTS_WEIGHT = 1, VECTOR_WEIGHT = 1.05, GRAPH_WEIGHT = 0.45;
function createEmbeddingProvider(config) {
  if (!config || config.provider === "none") return null;
  let timeoutMs = config.timeoutMs ?? 8e3;
  if (config.provider === "ollama") {
    let endpoint = (config.endpoint || process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/$/, ""), model = config.model || "nomic-embed-text";
    return {
      name: `ollama:${model}`,
      async embed(texts) {
        let res = await fetch(`${endpoint}/api/embed`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model, input: texts }),
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (!res.ok) throw new Error(`Ollama embed HTTP ${res.status}`);
        let data = await res.json();
        if (!Array.isArray(data.embeddings)) throw new Error("Invalid Ollama embeddings response");
        return data.embeddings.map((arr) => Float32Array.from(arr));
      }
    };
  }
  if (config.provider === "openai-compatible") {
    let endpoint = (config.endpoint || "https://api.openai.com/v1").replace(/\/$/, ""), model = config.model || "text-embedding-3-small", apiKeyEnv = config.apiKeyEnv || "OPENAI_API_KEY";
    return {
      name: `openai:${model}`,
      async embed(texts) {
        let apiKey = process.env[apiKeyEnv];
        if (!apiKey) throw new Error(`Missing embedding API key in env ${apiKeyEnv}`);
        let res = await fetch(`${endpoint}/embeddings`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({ model, input: texts }),
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (!res.ok) throw new Error(`Embedding API HTTP ${res.status}`);
        let data = await res.json();
        if (!Array.isArray(data.data)) throw new Error("Invalid OpenAI-compatible embeddings response");
        return data.data.slice().sort((a, b) => a.index - b.index).map((item) => Float32Array.from(item.embedding));
      }
    };
  }
  return null;
}
function recordEmbeddingText(r) {
  return `${r.topic} | ${r.condition} | ${r.finding} | ${r.exception} | ${r.evidence} | ${r.aliases.join(" ")}`;
}
async function hybridRecall(engine, query, options = {}) {
  let start = performance.now(), project = options.project && options.project !== "all" ? options.project : null, today = options.today ?? (/* @__PURE__ */ new Date()).toISOString().slice(0, 10), limit = options.limit ?? 5, tokens = tokenizeCodeText(query), provider = options.embeddingProvider ?? null, enableGraph = options.enableGraphExpansion ?? !0, acc = /* @__PURE__ */ new Map(), ensure = (rev) => {
    let item = acc.get(rev.memoryId);
    return item || (item = {
      memory: rev,
      score: 0,
      ftsRank: null,
      vectorRank: null,
      vectorSimilarity: null,
      graphHop: null,
      matchedTokens: /* @__PURE__ */ new Set(),
      channels: /* @__PURE__ */ new Set()
    }, acc.set(rev.memoryId, item)), item;
  };
  engine.searchFts(query, { project, today, limit: limit * 3 }).forEach((hit, idx) => {
    let rank = idx + 1, item = ensure(hit.revision);
    item.ftsRank = rank, item.channels.add("fts");
    for (let t of hit.matchedTokens) item.matchedTokens.add(t);
    let coverageBoost = tokens.length ? hit.matchedTokens.length / tokens.length : 0;
    item.score += FTS_WEIGHT / (RRF_K + rank) * (1 + 0.5 * coverageBoost);
  });
  let usedVector = !1;
  if (provider) {
    let activeList = engine.listActive({ project, today });
    if (activeList.length) {
      let existingCheck = engine.searchVectors(new Float32Array([1]), {
        model: provider.name,
        project,
        today,
        limit: activeList.length,
        minSimilarity: -2
      }), indexedIds = new Set(existingCheck.map((x) => `${x.revision.memoryId}@${x.revision.revision}`)), missing = activeList.filter((r) => !indexedIds.has(`${r.memoryId}@${r.revision}`));
      if (missing.length) {
        let vecs = await provider.embed(missing.map(recordEmbeddingText));
        missing.forEach((rev, i) => {
          let vec = vecs[i];
          vec && engine.upsertVector(rev.memoryId, rev.revision, provider.name, vec);
        });
      }
      let [queryVec] = await provider.embed([query]);
      queryVec && (usedVector = !0, engine.searchVectors(queryVec, {
        model: provider.name,
        project,
        today,
        limit: limit * 3,
        minSimilarity: options.minVectorSimilarity ?? 0.42
      }).forEach((hit, idx) => {
        let rank = idx + 1, item = ensure(hit.revision);
        item.vectorRank = rank, item.vectorSimilarity = Number(hit.similarity.toFixed(4)), item.channels.add("vector"), item.score += VECTOR_WEIGHT / (RRF_K + rank) * (0.8 + 0.4 * hit.similarity);
      }));
    }
  }
  let usedGraph = !1;
  if (enableGraph && acc.size > 0) {
    let seeds = [...acc.values()].sort((a, b) => b.score - a.score).slice(0, 2), activeById = new Map(engine.listActive({ project, today }).map((r) => [r.memoryId, r])), graphDepth = options.graphDepth ?? 2;
    for (let seed of seeds)
      engine.getNeighborhood(seed.memory.memoryId, graphDepth).relatedMemoryIds.forEach((relId, idx) => {
        let rev = activeById.get(relId);
        if (!rev) return;
        usedGraph = !0;
        let item = ensure(rev);
        item.channels.add("graph"), item.graphHop = item.graphHop === null ? 1 : Math.min(item.graphHop, 1), item.score += GRAPH_WEIGHT / (RRF_K + idx + 1);
      });
  }
  let ranked = [...acc.values()].filter((item) => item.channels.has("fts") ? !(tokens.length >= 2 && item.matchedTokens.size === 0) : item.channels.has("vector") && (item.vectorSimilarity ?? 0) >= (options.minVectorSimilarity ?? 0.45) ? !0 : item.channels.has("graph")).sort((a, b) => b.score - a.score).slice(0, limit).map((item) => ({
    memory: item.memory,
    score: Number(item.score.toFixed(5)),
    ftsRank: item.ftsRank,
    vectorRank: item.vectorRank,
    vectorSimilarity: item.vectorSimilarity,
    graphHop: item.graphHop,
    matchedTokens: [...item.matchedTokens],
    channels: [...item.channels]
  }));
  options.rerank && ranked.length > 0 && (ranked = await options.rerank(query, ranked));
  let latencyMs = Number((performance.now() - start).toFixed(2)), mode = usedVector ? "fts+vector+graph" : usedGraph ? "fts+graph" : "fts";
  return {
    status: ranked.length > 0 ? "HIT" : "MISS",
    query,
    tokens,
    mode,
    provider: provider ? provider.name : "builtin-fts5",
    latencyMs,
    hits: ranked
  };
}

// src/governance/tiered-autonomy.ts
var DEFAULT_AUTONOMY_POLICY = {
  enabled: !0,
  autoApproveKinds: ["diagnostic", "procedure"],
  requireVerifiedAnchor: !0,
  blockOnContradiction: !0,
  defaultAutoExpiryDays: 90
}, POSITIVE_MARKERS = /(?:必须|始终|总是|允许|开启|启用|默认|always|must|enable|allow)/iu, NEGATIVE_MARKERS = /(?:严禁|禁止|不得|不能|不要|禁用|关闭|never|forbid|must not|disable|do not)/iu;
function addDaysIso(today, days) {
  let dt = /* @__PURE__ */ new Date(`${today}T00:00:00Z`);
  return dt.setUTCDate(dt.getUTCDate() + days), dt.toISOString().slice(0, 10);
}
function extractFile(evidence) {
  return String(evidence || "").split(":")[0] ?? "";
}
function extractNumbers(text) {
  return [...String(text || "").matchAll(/\b\d+(?:\.\d+)?\s*(?:ms|s|sec|min|h|hr|kb|mb|gb|%|次|秒|分钟|小时|天)?\b/giu)].map((m) => m[0].toLowerCase().replace(/\s+/g, ""));
}
function detectContradictions(candidate, activeMemories) {
  let conflicts = [], candFile = extractFile(candidate.evidence), candTokens = new Set(tokenizeCodeText(`${candidate.topic} ${candidate.finding} ${candidate.condition}`)), candPos = POSITIVE_MARKERS.test(candidate.finding), candNeg = NEGATIVE_MARKERS.test(candidate.finding), candNums = extractNumbers(candidate.finding);
  for (let existing of activeMemories) {
    if (existing.project !== candidate.project) continue;
    if (existing.memoryId === candidate.memoryId) {
      conflicts.push({
        memoryId: existing.memoryId,
        topic: existing.topic,
        reason: `\u4FEE\u6539\u5DF2\u751F\u6548\u8BB0\u5FC6 ${existing.memoryId} (rev ${existing.revision})\uFF0C\u987B\u4EBA\u5DE5 Diff \u5BA1\u6838`
      });
      continue;
    }
    let sameFile = candFile && extractFile(existing.evidence) === candFile, existTokens = tokenizeCodeText(`${existing.topic} ${existing.finding} ${existing.condition}`), overlap = existTokens.filter((t) => candTokens.has(t)), overlapRatio = existTokens.length ? overlap.length / Math.min(existTokens.length, Math.max(1, candTokens.size)) : 0;
    if (!sameFile && overlapRatio < 0.45) continue;
    let existPos = POSITIVE_MARKERS.test(existing.finding), existNeg = NEGATIVE_MARKERS.test(existing.finding);
    if (candPos && existNeg && !candNeg || candNeg && existPos && !candPos) {
      conflicts.push({
        memoryId: existing.memoryId,
        topic: existing.topic,
        reason: `\u4E0E\u5DF2\u6709\u8BB0\u5FC6 ${existing.topic} \u5B58\u5728\u80AF\u5B9A/\u7981\u6B62\u6781\u6027\u51B2\u7A81\uFF08\u5171\u951A\u6587\u4EF6\u6216\u9AD8\u8BCD\u5143\u91CD\u5408\uFF09`
      });
      continue;
    }
    let existNums = extractNumbers(existing.finding);
    sameFile && overlap.length >= 2 && candNums.length && existNums.length && (candNums.some((n) => existNums.includes(n)) || conflicts.push({
      memoryId: existing.memoryId,
      topic: existing.topic,
      reason: `\u4E0E\u540C\u6587\u4EF6\u8BB0\u5FC6 ${existing.topic} \u7684\u9608\u503C/\u6570\u503C\u4E0D\u4E00\u81F4\uFF08${candNums.join(",")} vs ${existNums.join(",")}\uFF09`
    }));
  }
  return conflicts;
}
function evaluateTieredAutonomy(candidate, activeMemories, repoRoot, policyInput = {}, today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)) {
  let policy = { ...DEFAULT_AUTONOMY_POLICY, ...policyInput }, reasons = [], anchor = extractSymbolAnchor(repoRoot, candidate.evidence), anchorVerified = anchor !== null, contradictions = detectContradictions(candidate, activeMemories), suggestedExpiresOn = addDaysIso(today, policy.defaultAutoExpiryDays);
  if (!policy.enabled)
    return reasons.push("\u5206\u7EA7\u81EA\u6CBB\u672A\u5F00\u542F\uFF0C\u7EDF\u4E00\u8FDB\u5165\u4EBA\u5DE5\u5BA1\u6838\u961F\u5217"), { decision: "require-human-review", trustLevel: "human-approved", reasons, contradictions, anchorVerified, anchor, suggestedExpiresOn };
  if (policy.autoApproveKinds.includes(candidate.kind) || reasons.push(`\u7C7B\u578B ${candidate.kind} \u5C5E\u4E8E\u9AD8\u5F71\u54CD\u5DE5\u7A0B\u89C4\u8303\uFF0C\u987B\u4EBA\u5DE5\u5BA1\u6838\u786E\u8BA4`), policy.requireVerifiedAnchor && !anchorVerified && reasons.push(`\u6E90\u7801\u8BC1\u636E ${candidate.evidence} \u672A\u80FD\u5728\u672C\u5730\u4ED3\u5E93\u901A\u8FC7 AST \u6838\u9A8C`), policy.blockOnContradiction && contradictions.length > 0)
    for (let c of contradictions) reasons.push(c.reason);
  return reasons.length > 0 ? {
    decision: "require-human-review",
    trustLevel: "human-approved",
    reasons,
    contradictions,
    anchorVerified,
    anchor,
    suggestedExpiresOn
  } : {
    decision: "auto-approve",
    trustLevel: "auto-verified",
    reasons: [
      `\u901A\u8FC7 Tier-1 \u81EA\u52A8\u51C6\u5165\uFF1A${anchor?.symbolPath ? `AST \u7B26\u53F7 ${anchor.symbolPath} \u6838\u9A8C\u901A\u8FC7` : "\u6E90\u7801\u8BC1\u636E\u5B58\u5728"}\u3001\u65E0\u89C4\u5219\u51B2\u7A81\u3001\u7C7B\u578B ${candidate.kind} \u5141\u8BB8\u81EA\u52A8\u751F\u6548\uFF08\u6709\u6548\u671F\u81F3 ${suggestedExpiresOn}\uFF0C\u53EF\u968F\u65F6\u64A4\u56DE\uFF09`
    ],
    contradictions: [],
    anchorVerified,
    anchor,
    suggestedExpiresOn
  };
}

// src/cognitive/consolidation.ts
var TRIPLE_PATTERNS = [
  // "payment-service migrated from Redis to Valkey" / "auth-api switched to OAuth2"
  {
    regex: /\b([A-Za-z][A-Za-z0-9_.-]{1,36})\s+(?:migrated|switched|moved)\s+(?:from\s+[A-Za-z0-9_.-]+\s+)?to\s+([A-Za-z0-9_.-]{2,36})\b/gi,
    build: (m) => ({ subject: m[1], predicate: "uses", object: m[2] })
  },
  // "WorkerPool uses ABORT" / "GatewayHttpClient requires IDEM_KEY"
  {
    regex: /\b([A-Za-z][A-Za-z0-9_.-]{1,36})\s+(uses|requires|avoids|forbids|depends_on|returns)\s+([A-Za-z0-9_.:-]{2,36})\b/gi,
    build: (m) => ({ subject: m[1], predicate: m[2].toLowerCase(), object: m[3] })
  },
  // Chinese: "支付服务 改用 Valkey" / "缓存层 迁移到 Valkey" / "线程池 必须使用 ABORT"
  {
    regex: /([\p{Script=Han}A-Za-z0-9_.-]{2,20})\s*(?:改用|切换为|迁移到|采用|使用)\s*([A-Za-z0-9_.-]{2,32}|[\p{Script=Han}]{2,12})/gu,
    build: (m) => ({ subject: m[1], predicate: "uses", object: m[2] })
  },
  {
    regex: /([\p{Script=Han}A-Za-z0-9_.-]{2,20})\s*(?:严禁使用|禁止使用|不要用)\s*([A-Za-z0-9_.-]{2,32}|[\p{Script=Han}]{2,12})/gu,
    build: (m) => ({ subject: m[1], predicate: "forbids", object: m[2] })
  }
];
function extractTriplesFromEpisode(ep) {
  let text = `${ep.goal}. ${ep.resolution}`, found = [], seen = /* @__PURE__ */ new Set(), primaryEvidence = ep.files[0] && /^.+:\d+$/.test(ep.files[0]) ? ep.files[0] : null;
  for (let rule of TRIPLE_PATTERNS)
    for (let m of text.matchAll(rule.regex)) {
      let built = rule.build(m);
      if (!built) continue;
      let key = `${built.subject.toLowerCase()}|${built.predicate}|${built.object.toLowerCase()}`;
      seen.has(key) || (seen.add(key), found.push({
        project: ep.project,
        subject: built.subject,
        predicate: built.predicate,
        object: built.object,
        confidence: ep.outcome === "solved" ? 0.85 : 0.65,
        sourceEpisodeId: ep.episodeId,
        evidence: primaryEvidence,
        validFrom: ep.createdAt
      }));
    }
  return found;
}
function slugifyTopic(raw) {
  let ascii = raw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return ascii.length >= 3 ? ascii : `lesson-${Math.abs(hashSimple(raw)).toString(36).slice(0, 8)}`;
}
function hashSimple(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h << 5) - h + str.charCodeAt(i) | 0;
  return h;
}
function episodeClusterKey(ep) {
  let anchorFile = (ep.files[0] || "").split(":")[0]?.toLowerCase() || "", topSym = (ep.symbols[0] || "").toLowerCase();
  if (anchorFile && topSym) return `${ep.project}|${anchorFile}|${topSym}`;
  if (anchorFile) return `${ep.project}|file:${anchorFile}`;
  let toks = tokenizeCodeText(ep.goal).slice(0, 3).sort().join("_");
  return `${ep.project}|tok:${toks || ep.episodeId}`;
}
function clampText(text, maxLen = 156) {
  let clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= maxLen ? clean : `${clean.slice(0, maxLen - 1)}\u2026`;
}
async function runCognitiveConsolidation(engine, options = {}) {
  let nowIso = options.nowIso ?? (/* @__PURE__ */ new Date()).toISOString(), project = options.project && options.project !== "all" ? options.project : null, decayThreshold = options.decayThreshold ?? 0.22, minRecurrence = options.minRecurrenceForPromotion ?? 2, fastRecallThreshold = options.minRecallCountForFastPromotion ?? 3, coreBlocks = engine.ensureDefaultCoreBlocks(nowIso), episodes = engine.listEpisodes({ project, includeArchived: !1, limit: 500, nowIso }), triplesExtracted = 0, triplesSuperseded = 0, archivedEpisodeIds = [], survivingSolved = [];
  for (let ep of episodes) {
    let triples = [
      ...extractTriplesFromEpisode(ep),
      ...options.llmExtractTriples ? await options.llmExtractTriples(ep) : []
    ];
    for (let t of triples) {
      let res = engine.assertTriple(t, nowIso);
      (res.action === "inserted" || res.action === "superseded") && triplesExtracted++, res.action === "superseded" && (triplesSuperseded += res.supersededTriples.length);
    }
    ep.activation < decayThreshold && ep.recallCount === 0 || ep.activation < decayThreshold * 0.65 ? (engine.archiveEpisode(ep.episodeId), archivedEpisodeIds.push(ep.episodeId)) : ep.outcome === "solved" && !ep.promotedMemoryId && survivingSolved.push(ep);
  }
  let clusters = /* @__PURE__ */ new Map();
  for (let ep of survivingSolved) {
    let key = episodeClusterKey(ep);
    clusters.has(key) || clusters.set(key, []), clusters.get(key).push(ep);
  }
  let promotionCandidates = [];
  for (let group of clusters.values()) {
    let totalRecalls = group.reduce((s, e) => s + e.recallCount, 0), avgActivation = Number((group.reduce((s, e) => s + e.activation, 0) / group.length).toFixed(3));
    if (!(group.length >= minRecurrence || totalRecalls >= fastRecallThreshold)) continue;
    let lead = group.slice().sort((a, b) => b.activation - a.activation)[0], verifiedEvidence = group.flatMap((e) => e.files).find((f) => /^.+:\d+$/.test(f)) || null;
    if (verifiedEvidence && options.repoRoot && (extractSymbolAnchor(options.repoRoot, verifiedEvidence) || (verifiedEvidence = null)), !verifiedEvidence) continue;
    let uniqueFailures = [...new Set(group.flatMap((e) => e.failures))].slice(0, 2), topicSeed = lead.symbols[0] || lead.goal;
    promotionCandidates.push({
      project: lead.project,
      topic: slugifyTopic(topicSeed),
      kind: uniqueFailures.length ? "diagnostic" : "procedure",
      condition: clampText(lead.goal),
      finding: clampText(lead.resolution),
      exception: clampText(uniqueFailures.length ? `Avoid failed paths: ${uniqueFailures.join("; ")}` : "Verify against latest live code before applying"),
      evidence: verifiedEvidence,
      sourceEpisodeIds: group.map((e) => e.episodeId),
      recurrence: group.length,
      avgActivation
    });
  }
  return {
    runAt: nowIso,
    project: project ?? "all",
    decayedCount: archivedEpisodeIds.length,
    archivedEpisodeIds,
    activeEpisodes: episodes.length - archivedEpisodeIds.length,
    triplesExtracted,
    triplesSuperseded,
    promotionCandidates,
    coreBlockCount: coreBlocks.length
  };
}
async function cognitiveRecall(engine, query, options = {}) {
  let start = performance.now(), project = options.project && options.project !== "all" ? options.project : null, nowIso = options.nowIso ?? (/* @__PURE__ */ new Date()).toISOString(), coreBlocks = engine.listCoreBlocks().filter((b) => b.content.trim().length > 0), episodes = engine.searchEpisodes(query, {
    project,
    limit: options.limit ?? 5,
    reinforce: options.reinforceEpisodes ?? !0,
    nowIso
  }), semanticTriples = engine.searchTriples(query, { project, limit: 8 }), procedural = await hybridRecall(engine, query, options);
  return {
    query,
    project: project ?? "all",
    coreBlocks,
    episodes,
    semanticTriples,
    proceduralRules: procedural.hits,
    latencyMs: Number((performance.now() - start).toFixed(2))
  };
}

// src/mcp/streamable-http.ts
var import_node_http = __toESM(require("node:http")), import_node_crypto3 = require("node:crypto"), MAX_BODY_BYTES = 512 * 1024, SESSION_TTL_MS = 1800 * 1e3;
function safeEqualToken(a, b) {
  let bufA = Buffer.from(a), bufB = Buffer.from(b);
  return bufA.length !== bufB.length ? !1 : (0, import_node_crypto3.timingSafeEqual)(bufA, bufB);
}
function isOriginAllowed(origin, allowedOrigins) {
  return origin ? allowedOrigins?.length ? allowedOrigins.includes(origin) : /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(origin) : !0;
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let chunks = [], total = 0;
    req.on("data", (chunk) => {
      if (total += chunk.length, total > MAX_BODY_BYTES) {
        reject(new Error("Request body too large")), req.destroy();
        return;
      }
      chunks.push(chunk);
    }), req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8"))), req.on("error", reject);
  });
}
async function createStreamableHttpMcpServer(options) {
  let host = options.host ?? "127.0.0.1", port = options.port ?? 3457, bearerToken = options.bearerToken ?? process.env.AGENT_MEMORY_MCP_TOKEN ?? null, sessions = /* @__PURE__ */ new Map(), cleanupTimer = setInterval(() => {
    let now = Date.now();
    for (let [id, s] of sessions.entries())
      now - s.lastSeenAt > SESSION_TTL_MS && s.sseClients.size === 0 && sessions.delete(id);
  }, 6e4);
  cleanupTimer.unref();
  let checkAuth = (req, res) => {
    if (!isOriginAllowed(req.headers.origin, options.allowedOrigins))
      return res.writeHead(403, { "content-type": "application/json; charset=utf-8" }), res.end(JSON.stringify({ error: "Forbidden Origin" })), !1;
    if (bearerToken) {
      let auth = String(req.headers.authorization || ""), prefix = "Bearer ";
      if (!auth.startsWith(prefix) || !safeEqualToken(auth.slice(prefix.length), bearerToken))
        return res.writeHead(401, { "content-type": "application/json; charset=utf-8", "www-authenticate": "Bearer" }), res.end(JSON.stringify({ error: "Unauthorized: invalid or missing Bearer token" })), !1;
    }
    return !0;
  }, server = import_node_http.default.createServer(async (req, res) => {
    let reqUrl = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    if (req.method === "OPTIONS") {
      if (!isOriginAllowed(req.headers.origin, options.allowedOrigins)) {
        res.writeHead(403), res.end();
        return;
      }
      res.writeHead(204, {
        ...req.headers.origin ? { "access-control-allow-origin": req.headers.origin } : {},
        "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
        "access-control-allow-headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, MCP-Protocol-Version",
        "access-control-expose-headers": "Mcp-Session-Id"
      }), res.end();
      return;
    }
    if (reqUrl.pathname === "/health" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }), res.end(JSON.stringify({
        ok: !0,
        transport: "streamable-http",
        protocolVersion: "2025-06-18",
        activeSessions: sessions.size,
        authRequired: !!bearerToken
      }));
      return;
    }
    if (reqUrl.pathname !== "/mcp") {
      res.writeHead(404, { "content-type": "application/json; charset=utf-8" }), res.end(JSON.stringify({ error: "Not Found. Use /mcp or /health." }));
      return;
    }
    if (!checkAuth(req, res)) return;
    let corsHeaders = {
      ...req.headers.origin ? { "access-control-allow-origin": req.headers.origin } : {},
      "access-control-expose-headers": "Mcp-Session-Id",
      "cache-control": "no-store"
    };
    if (req.method === "DELETE") {
      let sid = String(req.headers["mcp-session-id"] || ""), session = sessions.get(sid);
      if (!session) {
        res.writeHead(404, { "content-type": "application/json; charset=utf-8", ...corsHeaders }), res.end(JSON.stringify({ error: "Unknown Mcp-Session-Id" }));
        return;
      }
      for (let client of session.sseClients)
        try {
          client.end();
        } catch {
        }
      sessions.delete(sid), res.writeHead(200, { "content-type": "application/json; charset=utf-8", ...corsHeaders }), res.end(JSON.stringify({ closed: !0, sessionId: sid }));
      return;
    }
    if (req.method === "GET") {
      let sid = String(req.headers["mcp-session-id"] || ""), session = sessions.get(sid);
      if (!session) {
        res.writeHead(400, { "content-type": "application/json; charset=utf-8", ...corsHeaders }), res.end(JSON.stringify({ error: "Missing or unknown Mcp-Session-Id header" }));
        return;
      }
      session.lastSeenAt = Date.now(), res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        connection: "keep-alive",
        "mcp-session-id": sid,
        ...corsHeaders
      }), res.write(`: connected session=${sid}

`), session.sseClients.add(res);
      let ping = setInterval(() => {
        try {
          res.write(`: ping

`);
        } catch {
        }
      }, 25e3);
      ping.unref(), req.on("close", () => {
        clearInterval(ping), session.sseClients.delete(res);
      });
      return;
    }
    if (req.method === "POST") {
      let parsed;
      try {
        let raw = await readBody(req);
        parsed = JSON.parse(raw);
      } catch (err) {
        res.writeHead(400, { "content-type": "application/json; charset=utf-8", ...corsHeaders }), res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: err instanceof Error ? err.message : "Parse error" } }));
        return;
      }
      let messages = Array.isArray(parsed) ? parsed : [parsed], isInit = messages.some((m) => m?.method === "initialize"), sid = String(req.headers["mcp-session-id"] || "");
      if (isInit)
        sid = (0, import_node_crypto3.randomBytes)(16).toString("hex"), sessions.set(sid, { id: sid, createdAt: Date.now(), lastSeenAt: Date.now(), sseClients: /* @__PURE__ */ new Set() });
      else if (sid) {
        let existing = sessions.get(sid);
        if (!existing) {
          res.writeHead(404, { "content-type": "application/json; charset=utf-8", ...corsHeaders }), res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Session expired or not found" } }));
          return;
        }
        existing.lastSeenAt = Date.now();
      }
      let responses = [];
      for (let msg of messages) {
        let resp = await options.handler(msg);
        resp && responses.push(resp);
      }
      let headers = {
        ...corsHeaders,
        ...sid ? { "mcp-session-id": sid } : {}
      };
      if (responses.length === 0) {
        res.writeHead(202, headers), res.end();
        return;
      }
      let accept = String(req.headers.accept || ""), wantsSseOnly = accept.includes("text/event-stream") && !accept.includes("application/json"), payload = Array.isArray(parsed) ? responses : responses[0];
      if (wantsSseOnly) {
        res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", ...headers });
        for (let r of responses)
          res.write(`event: message
data: ${JSON.stringify(r)}

`);
        res.end();
      } else
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", ...headers }), res.end(JSON.stringify(payload));
      return;
    }
    res.writeHead(405, { "content-type": "application/json; charset=utf-8", allow: "GET, POST, DELETE, OPTIONS" }), res.end(JSON.stringify({ error: "Method Not Allowed" }));
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject), server.listen(port, host, () => resolve());
  });
  let actualPort = server.address().port, url = `http://${host}:${actualPort}`;
  return {
    url,
    mcpUrl: `${url}/mcp`,
    port: actualPort,
    host,
    notifySession(sessionId, notification) {
      let s = sessions.get(sessionId);
      if (!s || s.sseClients.size === 0) return !1;
      let frame = `event: message
data: ${JSON.stringify(notification)}

`;
      for (let client of s.sseClients)
        try {
          client.write(frame);
        } catch {
        }
      return !0;
    },
    async close() {
      clearInterval(cleanupTimer);
      for (let s of sessions.values())
        for (let client of s.sseClients)
          try {
            client.end();
          } catch {
          }
      sessions.clear(), await new Promise((resolve) => server.close(() => resolve()));
    }
  };
}

// src/ci/pr-drift-guard.ts
var import_node_fs3 = __toESM(require("node:fs")), import_node_path3 = __toESM(require("node:path")), import_node_child_process2 = require("node:child_process");
function collectSharedMemories(sharedDir) {
  let memRoot = import_node_path3.default.join(sharedDir, "memories");
  if (!import_node_fs3.default.existsSync(memRoot)) return [];
  let records = [];
  for (let projEntry of import_node_fs3.default.readdirSync(memRoot, { withFileTypes: !0 })) {
    if (!projEntry.isDirectory()) continue;
    let projDir = import_node_path3.default.join(memRoot, projEntry.name);
    for (let fileEntry of import_node_fs3.default.readdirSync(projDir, { withFileTypes: !0 }))
      if (!(!fileEntry.isFile() || !fileEntry.name.endsWith(".json")))
        try {
          let raw = JSON.parse(import_node_fs3.default.readFileSync(import_node_path3.default.join(projDir, fileEntry.name), "utf8"));
          if (!raw.project || !raw.topic || !raw.evidence) continue;
          records.push({
            memoryId: `${raw.project}/${raw.topic}`,
            project: raw.project,
            topic: raw.topic,
            kind: raw.kind ?? "rule",
            revision: raw.revision ?? 1,
            condition: raw.condition ?? "",
            finding: raw.finding ?? "",
            exception: raw.exception ?? "",
            evidence: raw.evidence,
            aliases: raw.aliases ?? [],
            sources: raw.sources ?? [],
            expiresOn: raw.expiresOn ?? "2099-12-31",
            symbolAnchor: raw.symbolAnchor ?? null
          });
        } catch {
        }
  }
  return records.sort((a, b) => a.memoryId.localeCompare(b.memoryId)), records;
}
function detectGitChangedFiles(repoRoot, baseRef) {
  let ref = baseRef || (process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : null);
  try {
    let args = ref ? ["diff", "--name-only", `${ref}...HEAD`] : ["diff", "--name-only", "HEAD~1...HEAD"];
    return (0, import_node_child_process2.execFileSync)("git", args, {
      cwd: repoRoot,
      encoding: "utf8",
      timeout: 5e3,
      stdio: ["ignore", "pipe", "ignore"]
    }).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}
function evidenceFile(evidence) {
  return String(evidence || "").split(":")[0]?.replace(/\\/g, "/") ?? "";
}
function renderPrMarkdown(report) {
  let lines = [
    "<!-- agent-memory-pr-drift-guard -->",
    report.driftedAffected > 0 ? `### \u26A0\uFE0F Agent Memory PR Drift Guard \u2014 ${report.driftedAffected} affected memory(ies) drifted` : report.driftedTotal > 0 ? `### \u2139\uFE0F Agent Memory PR Drift Guard \u2014 PR changes clean (${report.driftedTotal} pre-existing drift outside PR)` : `### \u2705 Agent Memory PR Drift Guard \u2014 All ${report.totalMemories} shared memories verified`,
    "",
    `- **Shared memories audited**: \`${report.totalMemories}\``,
    `- **Memories anchored in PR changed files**: \`${report.affectedMemories}\``,
    `- **Drifted by this PR**: \`${report.driftedAffected}\` \xB7 **Total drifted**: \`${report.driftedTotal}\``,
    ""
  ], drifted = report.findings.filter((f) => f.status !== "verified");
  if (drifted.length) {
    lines.push("| Scope | Memory | Status | Current Evidence | Suggested Re-anchor | Details |"), lines.push("| --- | --- | --- | --- | --- | --- |");
    for (let f of drifted) {
      let scope = f.affectedByPr ? "\u{1F534} **PR Changed**" : "\u{1F7E1} Pre-existing", sug = f.suggestedEvidence ? `\`${f.suggestedEvidence}\`` : "\u2014";
      lines.push(`| ${scope} | \`${f.memoryId}\` | \`${f.status}\` | \`${f.evidence}\` | ${sug} | ${f.reason.replace(/\|/g, "\\|")} |`);
    }
    lines.push(""), lines.push("> \u{1F4A1} Fix locally in one command: `npx -y github:jk-craft/agent-memory drift --fix && npx -y github:jk-craft/agent-memory export`"), lines.push("");
  }
  return lines.push('<sub>Powered by <a href="https://github.com/jk-craft/agent-memory">Agent Memory v4.0</a> \xB7 AST Symbol Drift Engine</sub>'), lines.join(`
`);
}
function runPrDriftGuard(options) {
  let repoRoot = import_node_path3.default.resolve(options.repoRoot), sharedDir = import_node_path3.default.resolve(repoRoot, options.sharedDir ?? ".agent-memory-shared"), changed = (options.changedFiles ?? detectGitChangedFiles(repoRoot, options.baseRef)).map((f) => f.replace(/\\/g, "/").replace(/^\.\//, "")), changedSet = new Set(changed), records = collectSharedMemories(sharedDir), affectedMemories = 0, driftedAffected = 0, driftedTotal = 0, findings = records.map((rec) => {
    let res = checkAstDriftForRecord(rec, repoRoot, { today: options.today }), file = evidenceFile(rec.evidence), affectedByPr = changedSet.size > 0 && (changedSet.has(file) || changedSet.has(`${rec.project}/${file}`) || res.renamedTo !== null && changedSet.has(res.renamedTo));
    return affectedByPr && affectedMemories++, res.status !== "verified" && (driftedTotal++, affectedByPr && driftedAffected++), {
      memoryId: rec.memoryId,
      project: rec.project,
      topic: rec.topic,
      evidence: rec.evidence,
      status: res.status,
      suggestedEvidence: res.suggestedEvidence,
      renamedTo: res.renamedTo,
      reason: res.reasonEn,
      affectedByPr
    };
  }), failOnAffected = options.failOnAffectedDrift ?? !0, failOnAny = options.failOnAnyDrift ?? !1, passed = (!failOnAffected || driftedAffected === 0) && (!failOnAny || driftedTotal === 0), base = {
    checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
    sharedDir,
    changedFiles: changed,
    totalMemories: records.length,
    affectedMemories,
    driftedAffected,
    driftedTotal,
    passed,
    findings
  };
  return {
    ...base,
    markdown: renderPrMarkdown(base)
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DEFAULT_AUTONOMY_POLICY,
  MIN_NODE_MAJOR,
  MIN_NODE_MINOR_FOR_22,
  SqliteMemoryEngine,
  bufferToFloat32,
  buildIndexDocument,
  checkAstDriftBatch,
  checkAstDriftForRecord,
  clearTreeSitterAdapter,
  cognitiveRecall,
  computeEpisodeActivation,
  cosineSimilarity,
  createEmbeddingProvider,
  createStreamableHttpMcpServer,
  detectContradictions,
  detectGitRename,
  detectLanguage,
  escapeFtsToken,
  evaluateTieredAutonomy,
  extractCjkTokens,
  extractSymbolAnchor,
  extractTriplesFromEpisode,
  float32ToBuffer,
  getActiveParserMode,
  hashNormalizedBlock,
  hybridRecall,
  isSupportedNodeVersion,
  normalizeCodeBlock,
  parseSemver,
  parseStructuralSymbols,
  probeRuntime,
  registerTreeSitterAdapter,
  runCognitiveConsolidation,
  runPrDriftGuard,
  splitCodeIdentifier,
  tokenizeCodeText
});
