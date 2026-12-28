/**
 * Agent Memory v4.0 — Core Domain Types
 * Strict TypeScript definitions shared across SQLite WAL Storage, Bi-Temporal Knowledge Graph,
 * AST Symbol Anchor Engine, Three-Stage Hybrid Retrieval, Tiered Autonomy Governance,
 * Dual-Transport MCP Server (stdio + Streamable HTTP), and CI PR Drift Guard.
 */

export type MemoryKind = 'rule' | 'diagnostic' | 'procedure' | 'decision'
export type TrustLevel = 'human-approved' | 'auto-verified' | 'git-synced'
export type GovernanceDecision = 'auto-approve' | 'require-human-review'
export type DriftStatus = 'verified' | 'shifted' | 'symbol_modified' | 'renamed' | 'out_of_range' | 'missing' | 'invalid_ref'

export interface MemorySource {
  type: 'code' | 'document' | 'owner'
  ref?: string
  supports: 'condition' | 'finding' | 'exception' | 'intent'
}

export interface MemoryRecord {
  memoryId: string
  project: string
  topic: string
  kind: MemoryKind
  revision: number
  condition: string
  finding: string
  exception: string
  evidence: string
  aliases?: string[]
  sources?: MemorySource[]
  expiresOn: string
  proposalId?: string
  withdrawn?: boolean
  trustLevel?: TrustLevel
  symbolAnchor?: SymbolAnchor | null
  validFrom?: string
  validTo?: string | null
  recordedAt?: string
  supersededBy?: number | null
}

/**
 * Bi-Temporal Row stored in SQLite WAL `memory_revisions` table:
 * - Transaction Time: `recorded_at` (when the engine learned this fact)
 * - Valid Time: `valid_from` .. `valid_to` (when this rule was actually true in the codebase)
 */
export interface BiTemporalRevision {
  memoryId: string
  revision: number
  project: string
  topic: string
  kind: MemoryKind
  condition: string
  finding: string
  exception: string
  evidence: string
  aliases: string[]
  sources: MemorySource[]
  expiresOn: string
  trustLevel: TrustLevel
  withdrawn: boolean
  symbolPath: string | null
  contentHash: string | null
  validFrom: string
  validTo: string | null
  recordedAt: string
  supersededBy: number | null
}

export type GraphNodeType = 'memory' | 'file' | 'symbol' | 'project' | 'concept'
export type GraphEdgeRelation =
  | 'anchored_in'
  | 'references_symbol'
  | 'belongs_to'
  | 'supersedes'
  | 'contradicts'
  | 'related_to'
  | 'shares_symbol'

export interface GraphNode {
  id: string
  type: GraphNodeType
  label: string
  project: string | null
  metadata?: Record<string, unknown>
}

export interface GraphEdge {
  sourceId: string
  targetId: string
  relation: GraphEdgeRelation
  weight: number
  validFrom: string
  validTo: string | null
}

export interface GraphNeighborhood {
  centerId: string
  depth: number
  nodes: GraphNode[]
  edges: GraphEdge[]
  relatedMemoryIds: string[]
}

export interface SymbolAnchor {
  filePath: string
  language: string
  citedLine: number
  symbolName: string | null
  symbolKind: 'class' | 'function' | 'method' | 'interface' | 'struct' | 'const' | 'block'
  symbolPath: string | null
  startLine: number
  endLine: number
  contentHash: string
  normalizedSignature: string
}

export interface AstDriftCheckResult {
  memoryId: string
  project: string
  topic: string
  kind: MemoryKind
  revision: number
  evidence: string
  expiresOn: string
  daysUntilExpiry: number | null
  expiringSoon: boolean
  status: DriftStatus
  confidence: 'ast-exact' | 'ast-shifted' | 'git-renamed' | 'symbol-modified' | 'line-bounds' | 'file-missing'
  reason: string
  reasonEn: string
  citedLine: number | null
  totalLines: number | null
  suggestedLine: number | null
  suggestedEvidence: string | null
  renamedTo: string | null
  lineDelta: number | null
  anchor: SymbolAnchor | null
  matchedSymbols: string[]
}

export interface EmbeddingProviderConfig {
  provider: 'none' | 'ollama' | 'openai-compatible' | 'custom'
  endpoint?: string
  model?: string
  apiKeyEnv?: string
  timeoutMs?: number
}

export interface EmbeddingProvider {
  name: string
  embed(texts: string[]): Promise<Float32Array[]>
}

export interface HybridRecallHit {
  memory: BiTemporalRevision
  score: number
  ftsRank: number | null
  vectorRank: number | null
  vectorSimilarity: number | null
  graphHop: number | null
  matchedTokens: string[]
  channels: Array<'fts' | 'vector' | 'graph'>
}

export interface HybridRecallResult {
  status: 'HIT' | 'MISS'
  query: string
  tokens: string[]
  mode: 'fts' | 'fts+graph' | 'fts+vector+graph'
  provider: string
  latencyMs: number
  hits: HybridRecallHit[]
}

export interface TieredAutonomyPolicy {
  enabled: boolean
  autoApproveKinds: MemoryKind[]
  requireVerifiedAnchor: boolean
  blockOnContradiction: boolean
  defaultAutoExpiryDays: number
}

export interface TieredEvaluationResult {
  decision: GovernanceDecision
  trustLevel: TrustLevel
  reasons: string[]
  contradictions: Array<{ memoryId: string; topic: string; reason: string }>
  anchorVerified: boolean
  anchor: SymbolAnchor | null
  suggestedExpiresOn: string
}

export interface PrDriftFinding {
  memoryId: string
  project: string
  topic: string
  evidence: string
  status: DriftStatus
  suggestedEvidence: string | null
  renamedTo: string | null
  reason: string
  affectedByPr: boolean
}

export interface PrDriftGuardReport {
  checkedAt: string
  sharedDir: string
  changedFiles: string[]
  totalMemories: number
  affectedMemories: number
  driftedAffected: number
  driftedTotal: number
  passed: boolean
  findings: PrDriftFinding[]
  markdown: string
}

// ============================================================================
// 2026 Four-Tier Cognitive Agent Memory Types (Route A)
// ============================================================================

/** Tier 1: Letta/MemGPT-style self-editing Core Working Memory Block */
export type CoreBlockKey = 'user_preferences' | 'active_task' | 'project_context' | 'hot_constraints' | string

export interface CoreMemoryBlock {
  blockKey: CoreBlockKey
  label: string
  content: string
  charLimit: number
  version: number
  updatedAt: string
  updatedBy: string
}

export interface CoreBlockHistoryEntry {
  id: number
  blockKey: string
  version: number
  operation: 'replace' | 'append' | 'clear' | 'init'
  previousContent: string
  newContent: string
  updatedAt: string
  updatedBy: string
}

/** Tier 2: Episodic Memory — cross-session experiences, trial-and-error & Ebbinghaus activation */
export type EpisodeOutcome = 'solved' | 'failed' | 'workaround' | 'abandoned'

export interface EpisodicMemory {
  episodeId: string
  project: string
  sessionId: string | null
  goal: string
  attempts: string[]
  failures: string[]
  resolution: string
  files: string[]
  symbols: string[]
  outcome: EpisodeOutcome
  importance: number        // 0.1 .. 1.0
  stabilityDays: number     // Spaced-repetition half-life (grows on recall)
  recallCount: number
  activation: number        // Computed live via Ebbinghaus / ACT-R curve
  archived: boolean
  promotedMemoryId: string | null
  createdAt: string
  lastRecalledAt: string
}

export interface LogEpisodeInput {
  project: string
  sessionId?: string | null
  goal: string
  attempts?: string[]
  failures?: string[]
  resolution: string
  files?: string[]
  symbols?: string[]
  outcome?: EpisodeOutcome
  importance?: number
  createdAt?: string
}

/** Tier 3: Bi-Temporal Semantic Fact Triple (Zep/Graphiti + Mem0 style auto-supersession) */
export interface SemanticTriple {
  id: number
  project: string
  subject: string
  predicate: string
  object: string
  confidence: number
  sourceEpisodeId: string | null
  evidence: string | null
  validFrom: string
  validTo: string | null
  recordedAt: string
  supersededBy: number | null
}

export interface AssertTripleInput {
  project: string
  subject: string
  predicate: string
  object: string
  confidence?: number
  sourceEpisodeId?: string | null
  evidence?: string | null
  validFrom?: string
}

export interface AssertTripleResult {
  triple: SemanticTriple
  action: 'inserted' | 'reinforced' | 'superseded'
  supersededTriples: SemanticTriple[]
}

/** Cognitive Sleep Consolidation Report (Extract -> Resolve -> Reinforce -> Promote -> Decay) */
export interface PromotionCandidate {
  project: string
  topic: string
  kind: MemoryKind
  condition: string
  finding: string
  exception: string
  evidence: string
  sourceEpisodeIds: string[]
  recurrence: number
  avgActivation: number
}

export interface CognitiveConsolidationReport {
  runAt: string
  project: string
  decayedCount: number
  archivedEpisodeIds: string[]
  activeEpisodes: number
  triplesExtracted: number
  triplesSuperseded: number
  promotionCandidates: PromotionCandidate[]
  coreBlockCount: number
}

/** Unified 4-Tier Cognitive Recall Result */
export interface CognitiveRecallBundle {
  query: string
  project: string
  coreBlocks: CoreMemoryBlock[]
  episodes: Array<{ episode: EpisodicMemory; score: number }>
  semanticTriples: SemanticTriple[]
  proceduralRules: HybridRecallHit[]
  latencyMs: number
}

