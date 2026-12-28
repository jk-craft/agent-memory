#!/usr/bin/env node
'use strict'

const readline = require('node:readline')

if (require.main === module && !require('./node24.cjs').isSupportedNode()) {
  require('./node24.cjs').restart()
}

const pkg = require('../package.json')
const { Invalid, check } = require('./storage.cjs')
const { NotInitialized, initialize, configuration, context } = require('./setup.cjs')
const { execute, ProjectNotShared } = require('./memory.cjs')
const { doctor } = require('./doctor.cjs')
const { checkDrift } = require('./drift.cjs')
const { bootstrapFromDocs } = require('./bootstrap.cjs')
const { listPlugins } = require('../plugins/index.cjs')
const {
  v4,
  runAstDrift,
  reanchorMemory,
  renewMemory,
  queryGraph,
  readCoreMemory,
  updateCoreMemory,
  logEpisodeMemory,
  searchEpisodeMemory,
  assertSemanticFact,
  consolidateCognitiveMemory,
} = require('./v4-bridge.cjs')

const SUPPORTED_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']
const INSTRUCTIONS = [
  'Agent Memory provides governed, human-reviewed long-term project memory.',
  '1. Before analyzing a shared project\'s source code, business rules, architecture decisions, or troubleshooting issues, call `memory_recall` first.',
  '2. When `memory_recall` returns `HIT`, evaluate every candidate independently (`direct`, `lead`, or `discard`) and call `memory_assess` to retrieve verified quotes & source evidence before citing anything. Always verify against current live code.',
  '3. Only capture reusable, verified engineering knowledge (never raw chat logs, PII, credentials, or personal preferences) by calling `memory_capture_check` first and then `memory_capture`. Captured items stay in `pending` until explicitly approved via `memory_review` or the local Web UI (`agent-memory ui`).',
].join('\n')

const TOOLS = [
  {
    name: 'memory_recall',
    description: 'Recall approved project memory before analyzing source code, business rules, architecture decisions, or debugging. Supports single project or project="all" for cross-project search. Returns HIT, MISS, or SAMPLE.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Shared project name configured in agent-memory, or "all" (or omit) to search across all configured projects.' },
        query: { type: 'string', description: 'Sanitized keywords, business concept, identifier, or file:line (do not pass raw user prompt or secrets). Omit only for sampling.' },
        track: { type: 'boolean', description: 'Record anonymized usage metrics (requires prior authorization). Default: false.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'memory_assess',
    description: 'Submit per-candidate relevance verdicts (direct/lead/discard) for a HIT recall batch and retrieve verified quotes and source locations.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Same project passed to memory_recall.' },
        query: { type: 'string', description: 'Same query passed to memory_recall.' },
        batch: { type: 'string', description: 'Batch digest returned by memory_recall.' },
        usageId: { type: 'string', description: 'Optional usageId returned when memory_recall used track=true.' },
        decisions: {
          type: 'array',
          description: 'Verdict for every returned candidate in the exact recall order.',
          items: {
            type: 'object',
            properties: {
              memoryId: { type: 'string' },
              revision: { type: 'integer', minimum: 1 },
              verdict: { type: 'string', enum: ['direct', 'lead', 'discard'] },
              reason: { type: 'string', enum: ['answers', 'context', 'object', 'attribute', 'excluded'] },
              field: { type: 'string', enum: ['condition', 'finding', 'exception'] },
            },
            required: ['memoryId', 'revision', 'verdict', 'reason', 'field'],
            additionalProperties: false,
          },
        },
      },
      required: ['project', 'query', 'batch', 'decisions'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_feedback',
    description: 'Record finalized adopted memories (or an explicit user correction) for a tracked recall usageId.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string' },
        usageId: { type: 'string' },
        adopted: {
          type: 'array',
          items: {
            type: 'object',
            properties: { memoryId: { type: 'string' }, revision: { type: 'integer', minimum: 1 } },
            required: ['memoryId', 'revision'],
            additionalProperties: false,
          },
        },
        corrected: {
          type: 'object',
          properties: { memoryId: { type: 'string' }, revision: { type: 'integer', minimum: 1 } },
          required: ['memoryId', 'revision'],
          additionalProperties: false,
        },
      },
      required: ['project', 'usageId'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_capture_check',
    description: 'Dry-run structure and privacy/secret pre-check for a candidate memory. Does not write to disk.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string' },
        topic: { type: 'string', description: 'Stable short identifier (e.g. cache-lease).' },
        kind: { type: 'string', enum: ['rule', 'diagnostic', 'procedure', 'decision'] },
        condition: { type: 'string', description: 'When this rule/finding applies (<=160 chars).' },
        finding: { type: 'string', description: 'Verified conclusion (<=160 chars).' },
        exception: { type: 'string', description: 'Scope boundaries or exceptions (<=160 chars).' },
        evidence: { type: 'string', description: 'Single repo-relative file:line (e.g. src/CacheService.java:42).' },
        aliases: { type: 'array', items: { type: 'string' }, maxItems: 8 },
        sources: {
          type: 'array',
          maxItems: 6,
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['code', 'document', 'owner'] },
              ref: { type: 'string' },
              supports: { type: 'string', enum: ['condition', 'finding', 'exception', 'intent'] },
            },
            required: ['type', 'supports'],
            additionalProperties: false,
          },
        },
      },
      required: ['project', 'topic', 'kind', 'condition', 'finding', 'exception', 'evidence'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_capture',
    description: 'Submit a verified, pre-checked candidate memory into the pending review queue (never auto-published).',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string' },
        topic: { type: 'string' },
        kind: { type: 'string', enum: ['rule', 'diagnostic', 'procedure', 'decision'] },
        condition: { type: 'string' },
        finding: { type: 'string' },
        exception: { type: 'string' },
        evidence: { type: 'string' },
        aliases: { type: 'array', items: { type: 'string' }, maxItems: 8 },
        sources: {
          type: 'array',
          maxItems: 6,
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['code', 'document', 'owner'] },
              ref: { type: 'string' },
              supports: { type: 'string', enum: ['condition', 'finding', 'exception', 'intent'] },
            },
            required: ['type', 'supports'],
            additionalProperties: false,
          },
        },
      },
      required: ['project', 'topic', 'kind', 'condition', 'finding', 'exception', 'evidence'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_dream',
    description: 'Consolidate captured candidates into reviewable proposals, deduplicate, and group conflicts by project/topic.',
    inputSchema: {
      type: 'object',
      properties: {
        includeToday: { type: 'boolean', description: 'Include today\'s candidates immediately without finalizing today\'s report.' },
        day: { type: 'string', description: 'Optional past date YYYY-MM-DD to backfill local report.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'memory_pending',
    description: 'List pending and historical memory proposals for owner review.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'memory_review',
    description: 'Apply an explicit owner approval decision (accept, revise, reject, defer, withdraw) to a proposal. Never call without explicit human confirmation.',
    inputSchema: {
      type: 'object',
      properties: {
        proposalId: { type: 'string' },
        proposalDigest: { type: 'string' },
        memoryId: { type: 'string' },
        baseRevision: { type: 'integer', minimum: 0 },
        decision: { type: 'string', enum: ['accept', 'revise', 'reject', 'defer', 'withdraw'] },
        verifiedEvidence: { type: 'string' },
        verifiedSources: { type: 'array', items: { type: 'object' } },
        expiresOn: { type: 'string', description: 'Future expiration date YYYY-MM-DD (required for accept).' },
        entry: { type: 'object', description: 'Full sanitized replacement candidate (required for revise).' },
      },
      required: ['proposalId', 'proposalDigest', 'memoryId', 'baseRevision', 'decision'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_stats',
    description: 'View anonymized read-only usage statistics (searches, hit rate, adoption rate, corrections) for a given date.',
    inputSchema: {
      type: 'object',
      properties: {
        day: { type: 'string', description: 'Optional YYYY-MM-DD date (defaults to today in AGENT_MEMORY_TIMEZONE, default Asia/Shanghai).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'memory_doctor',
    description: 'Run read-only environment and workspace diagnostics (Node 24, SQLite FTS5, config, snapshots, optional hybrid & plugins).',
    inputSchema: {
      type: 'object',
      properties: {
        full: { type: 'boolean', description: 'Run full read-only diagnostics including workspace and enabled plugins.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'memory_drift',
    description: 'Check active project memories for source code evidence drift (AST symbol anchors, renamed files, modified blocks, out-of-range lines, shifted symbols, and soon-expiring rules). Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Optional shared project filter. Omit to check all configured projects.' },
        repoPath: { type: 'string', description: 'Optional absolute path to the source repository root if separate from workspace.' },
        ast: { type: 'boolean', description: 'Use v4.0 AST structural symbol anchor & Git rename drift engine (default false for legacy compatibility).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'memory_bootstrap',
    description: 'Cold-start extract candidate memories from existing repo Markdown docs (ADRs, ARCHITECTURE.md, CONTRIBUTING.md, RUNBOOK.md). Previews by default (apply=false); apply=true stages into pending review (never auto-published).',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Target shared project name (defaults to first configured project).' },
        paths: { type: 'array', items: { type: 'string' }, description: 'Optional repo-relative file or directory paths to scan.' },
        apply: { type: 'boolean', description: 'Stage validated candidates into pending review queue. Default: false (preview only).' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max candidates to extract (default 30).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'memory_plugins',
    description: 'List optional office & IM notification plugins (Slack, Teams, Discord, Feishu, WeCom, DingTalk, Generic Webhook) and their status.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'memory_graph',
    description: 'Inspect the SQLite WAL Bi-Temporal Knowledge Graph: multi-hop related memories sharing files/symbols, immutable revision timeline, or point-in-time (`asOf`) time-travel view.',
    inputSchema: {
      type: 'object',
      properties: {
        memoryId: { type: 'string', description: 'Optional project/topic memoryId to explore its neighborhood and revision timeline.' },
        depth: { type: 'integer', minimum: 1, maximum: 4, description: 'Graph traversal hop depth (default 2).' },
        asOf: { type: 'string', description: 'Optional ISO timestamp or YYYY-MM-DD for bi-temporal time-travel lookup.' },
        project: { type: 'string', description: 'Optional project filter.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'memory_reanchor',
    description: '1-click AST evidence re-anchor or expiry renewal for a drifted/expiring memory. Verifies target source file on disk before staging or publishing.',
    inputSchema: {
      type: 'object',
      properties: {
        memoryId: { type: 'string', description: 'Active memoryId (project/topic).' },
        suggestedEvidence: { type: 'string', description: 'New verified file:line evidence path (omit if only renewing expiry).' },
        autoApprove: { type: 'boolean', description: 'Publish immediately instead of staging as pending proposal (default false).' },
        renewDays: { type: 'integer', minimum: 7, maximum: 365, description: 'If set (without suggestedEvidence), verifies anchor and renews expiry by N days.' },
      },
      required: ['memoryId'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_core_read',
    description: 'Read Tier-1 self-editing Core Working Memory Blocks (`user_preferences`, `active_task`, `project_context`, `hot_constraints`) for instant 0ms hot context.',
    inputSchema: {
      type: 'object',
      properties: {
        blockKey: { type: 'string', description: 'Optional single block key to read; omit to list all blocks.' },
        includeHistory: { type: 'boolean', description: 'Include version audit history when reading a single block.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'memory_core_update',
    description: 'Letta/MemGPT-style self-editing update to a Core Working Memory Block (`replace`, `append`, or `clear`) with char budget enforcement and secret filtering.',
    inputSchema: {
      type: 'object',
      properties: {
        blockKey: { type: 'string', description: 'Block key, e.g. user_preferences, active_task, project_context, hot_constraints.' },
        operation: { type: 'string', enum: ['replace', 'append', 'clear'], default: 'replace' },
        content: { type: 'string', description: 'New content to write or append (secrets rejected).' },
        label: { type: 'string', description: 'Optional human-readable label for a custom block.' },
        charLimit: { type: 'integer', minimum: 200, maximum: 4000 },
      },
      required: ['blockKey', 'operation'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_episode_log',
    description: 'Record a Tier-2 Episodic Memory capturing cross-session debugging/engineering experience (`goal`, `attempts`, `failures`, `resolution`, `files`, `symbols`). Auto-extracts semantic facts.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Shared project name (defaults to first configured project).' },
        sessionId: { type: 'string' },
        goal: { type: 'string', description: 'What task or bug was being worked on.' },
        attempts: { type: 'array', items: { type: 'string' }, description: 'Approaches tried.' },
        failures: { type: 'array', items: { type: 'string' }, description: 'Failed attempts and why they failed (prevents repeating mistakes).' },
        resolution: { type: 'string', description: 'Final working solution or takeaway.' },
        files: { type: 'array', items: { type: 'string' }, description: 'Touched file:line references.' },
        symbols: { type: 'array', items: { type: 'string' }, description: 'Key code symbols involved.' },
        outcome: { type: 'string', enum: ['solved', 'failed', 'workaround', 'abandoned'] },
        importance: { type: 'number', minimum: 0.1, maximum: 1.0 },
      },
      required: ['goal', 'resolution'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_episode_search',
    description: 'Search Tier-2 Episodic Memories weighted by Ebbinghaus activation strength (spaced-repetition reinforcement automatically strengthens recalled episodes).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keywords, error message, symbol, or problem description.' },
        project: { type: 'string', description: 'Optional project filter or "all".' },
        limit: { type: 'integer', minimum: 1, maximum: 20 },
        reinforce: { type: 'boolean', description: 'Strengthen recall_count & stability_days on hit (default true).' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_fact_assert',
    description: 'Assert a Tier-3 Bi-Temporal Semantic Fact Triple (`subject`, `predicate`, `object`). Automatically supersedes contradictory active facts for the same (subject, predicate) while preserving history.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string' },
        subject: { type: 'string', description: 'Entity name (e.g. payment-service, WorkerPool).' },
        predicate: { type: 'string', description: 'Relation verb (e.g. uses_cache, forbids, depends_on).' },
        object: { type: 'string', description: 'Target value or entity (e.g. Valkey, CALLER_RUNS).' },
        confidence: { type: 'number', minimum: 0.1, maximum: 1.0 },
        evidence: { type: 'string', description: 'Optional repo-relative file:line.' },
      },
      required: ['subject', 'predicate', 'object'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_consolidate',
    description: 'Run the 4-tier Cognitive Sleep Consolidation cycle: extract semantic triples, supersede contradictions, decay/archive cold episodes, and promote recurring episodic lessons to Procedural rules.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Optional project filter.' },
        decayThreshold: { type: 'number', minimum: 0.05, maximum: 0.9 },
        minRecurrence: { type: 'integer', minimum: 1, maximum: 10 },
        stagePromotions: { type: 'boolean', description: 'Automatically stage qualified promoted rules into pending review (default false).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'memory_init',
    description: 'Initialize a new local agent-memory workspace (only run after explicit user confirmation of scope, projects, and retrieval mode).',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string', description: 'Environment/workspace scope name (e.g. local, team).' },
        projects: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'List of shared project names.' },
        mode: { type: 'string', enum: ['lexical', 'hybrid'], default: 'lexical' },
        modelVersion: { type: 'string' },
        modelSha256: { type: 'string' },
      },
      required: ['scope', 'projects'],
      additionalProperties: false,
    },
  },
]

const RESOURCES = [
  {
    uri: 'memory://status',
    name: 'Agent Memory Status',
    description: 'Read-only runtime health, configured projects, and active workspace summary.',
    mimeType: 'application/json',
  },
  {
    uri: 'memory://plugins',
    name: 'Optional Office & IM Plugins',
    description: 'Catalog of optional workplace notification plugins and their enabled state.',
    mimeType: 'application/json',
  },
  {
    uri: 'memory://graph',
    name: 'Bi-Temporal Knowledge Graph Overview',
    description: 'SQLite WAL graph telemetry, AST symbol bindings, and cross-memory relation counts.',
    mimeType: 'application/json',
  },
  {
    uri: 'memory://core',
    name: 'Core Working Memory Blocks',
    description: 'Tier-1 always-hot self-editing working memory blocks (user preferences, active task, project persona, hot constraints).',
    mimeType: 'application/json',
  },
]

const PROMPTS = [
  {
    name: 'project-qa-with-memory',
    description: 'Answer a project engineering question by recalling verified memory first and cross-checking live code.',
    arguments: [
      { name: 'project', description: 'Shared project name', required: true },
      { name: 'question', description: 'Engineering question to investigate', required: true },
    ],
  },
  {
    name: 'daily-memory-dream',
    description: 'Run the daily reflection workflow to organize candidates, detect conflicts, and summarize pending proposals for owner review.',
    arguments: [],
  },
]

function loadCtx() {
  return context(configuration())
}

async function callTool(name, args = {}) {
  check(args && typeof args === 'object' && !Array.isArray(args), '工具参数须为对象')
  if (name === 'memory_doctor') {
    return doctor(Boolean(args.full))
  }
  if (name === 'memory_plugins') {
    let cfg = null
    try { cfg = configuration() } catch {}
    return { plugins: listPlugins(cfg) }
  }
  if (name === 'memory_init') {
    const payload = {
      scope: args.scope,
      projects: args.projects,
      mode: args.mode || 'lexical',
      feishu: null,
      ...(args.modelVersion ? { modelVersion: args.modelVersion } : {}),
      ...(args.modelSha256 ? { modelSha256: args.modelSha256 } : {}),
    }
    return initialize(payload)
  }

  const ctx = loadCtx()
  if (name === 'memory_recall') {
    const targetProject = args.project && args.project !== 'all' ? args.project : null
    if (!targetProject) {
      check(args.query !== undefined && String(args.query).trim() !== '', '跨项目检索（project="all"）须提供 query')
      const merged = []
      const seen = new Set()
      for (const proj of ctx.projects) {
        const cliArgs = ['recall', proj, args.query]
        if (args.track === true) cliArgs.push('--track')
        const part = await execute(ctx, cliArgs)
        for (const item of part.entries || []) {
          if (seen.has(item.memoryId)) continue
          seen.add(item.memoryId)
          merged.push(item)
        }
      }
      return {
        status: merged.length ? 'HIT' : 'MISS',
        project: 'all',
        searchedProjects: ctx.projects,
        query: args.query,
        entries: merged,
      }
    }
    const cliArgs = ['recall', targetProject]
    if (args.query !== undefined && args.query !== '') cliArgs.push(args.query)
    if (args.track === true) cliArgs.push('--track')
    const result = await execute(ctx, cliArgs)
    result.status = cliArgs.length === 2 ? 'SAMPLE' : result.entries.length ? 'HIT' : 'MISS'
    if (result.usageId) result.usageStatus = 'recorded'
    return result
  }
  if (name === 'memory_assess') {
    const payload = {
      batch: args.batch,
      decisions: args.decisions,
      ...(args.usageId !== undefined ? { usageId: args.usageId } : {}),
    }
    return execute(ctx, ['assess', args.project, args.query], () => payload)
  }
  if (name === 'memory_feedback') {
    const payload = {
      usageId: args.usageId,
      ...(args.adopted !== undefined ? { adopted: args.adopted } : {}),
      ...(args.corrected !== undefined ? { corrected: args.corrected } : {}),
    }
    return execute(ctx, ['feedback', args.project], () => payload)
  }
  if (name === 'memory_capture_check') {
    return execute(ctx, ['capture', '--check'], () => args)
  }
  if (name === 'memory_capture') {
    return execute(ctx, ['capture'], () => args)
  }
  if (name === 'memory_dream') {
    check(!(args.includeToday && args.day), 'includeToday 与 day 不能同时指定')
    const cliArgs = ['dream']
    if (args.includeToday) cliArgs.push('--include-today')
    else if (args.day) cliArgs.push(args.day)
    return execute(ctx, cliArgs)
  }
  if (name === 'memory_pending') {
    return execute(ctx, ['pending'])
  }
  if (name === 'memory_review') {
    return execute(ctx, ['review'], () => args)
  }
  if (name === 'memory_stats') {
    const cliArgs = args.day ? ['stats', args.day] : ['stats']
    return execute(ctx, cliArgs)
  }
  if (name === 'memory_drift') {
    if (args.ast === true) {
      return runAstDrift(ctx, { project: args.project || null, repoPath: args.repoPath || null })
    }
    return checkDrift(ctx, {
      project: args.project || null,
      repoPath: args.repoPath || null,
    })
  }
  if (name === 'memory_graph') {
    return queryGraph(ctx, {
      memoryId: args.memoryId || null,
      depth: args.depth ?? 2,
      asOf: args.asOf || null,
      project: args.project || null,
    })
  }
  if (name === 'memory_reanchor') {
    if (args.renewDays && !args.suggestedEvidence) {
      return renewMemory(ctx, { memoryId: args.memoryId, days: args.renewDays })
    }
    return reanchorMemory(ctx, {
      memoryId: args.memoryId,
      suggestedEvidence: args.suggestedEvidence,
      autoApprove: args.autoApprove === true,
    })
  }
  if (name === 'memory_core_read') {
    return readCoreMemory(ctx, { blockKey: args.blockKey || null, includeHistory: args.includeHistory === true })
  }
  if (name === 'memory_core_update') {
    return updateCoreMemory(ctx, {
      blockKey: args.blockKey,
      operation: args.operation || 'replace',
      content: args.content ?? '',
      label: args.label,
      charLimit: args.charLimit,
      updatedBy: 'mcp-agent',
    })
  }
  if (name === 'memory_episode_log') {
    return logEpisodeMemory(ctx, args)
  }
  if (name === 'memory_episode_search') {
    return searchEpisodeMemory(ctx, {
      query: args.query,
      project: args.project || null,
      limit: args.limit ?? 5,
      reinforce: args.reinforce !== false,
    })
  }
  if (name === 'memory_fact_assert') {
    return assertSemanticFact(ctx, args)
  }
  if (name === 'memory_consolidate') {
    return consolidateCognitiveMemory(ctx, {
      project: args.project || null,
      decayThreshold: args.decayThreshold ?? 0.22,
      minRecurrence: args.minRecurrence ?? 2,
      stagePromotions: args.stagePromotions === true,
    })
  }
  if (name === 'memory_bootstrap') {
    return bootstrapFromDocs(ctx, {
      project: args.project || null,
      paths: Array.isArray(args.paths) ? args.paths : [],
      apply: args.apply === true,
      ...(args.limit !== undefined ? { limit: args.limit } : {}),
    })
  }
  throw new Invalid('未知 MCP 工具: ' + name)
}

async function readResource(uri) {
  if (uri === 'memory://status') {
    const health = await doctor(true)
    return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(health, null, 2) }] }
  }
  if (uri === 'memory://plugins') {
    let cfg = null
    try { cfg = configuration() } catch {}
    return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify({ plugins: listPlugins(cfg) }, null, 2) }] }
  }
  if (uri === 'memory://graph') {
    const ctx = loadCtx()
    return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(queryGraph(ctx), null, 2) }] }
  }
  if (uri === 'memory://core') {
    const ctx = loadCtx()
    return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(readCoreMemory(ctx), null, 2) }] }
  }
  throw new Invalid('未知资源 URI')
}

function getPrompt(name, args = {}) {
  if (name === 'project-qa-with-memory') {
    const project = String(args.project || '<project>')
    const question = String(args.question || '')
    return {
      description: 'Recall verified project memory before analyzing code.',
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Use memory_recall for project "${project}" with sanitized keywords derived from the question below. If HIT, call memory_assess to verify quotes and cross-check live source code before answering:\n\n${question}`,
        },
      }],
    }
  }
  if (name === 'daily-memory-dream') {
    return {
      description: 'Daily reflection and candidate consolidation workflow.',
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: 'Run memory_pending and memory_dream (includeToday=true for immediate consolidation), cross-check pending proposals against existing active memories and source evidence, and summarize review recommendations for the project owner without auto-approving.',
        },
      }],
    }
  }
  throw new Invalid('未知 Prompt: ' + name)
}

function sanitizeError(error) {
  if (error instanceof NotInitialized) return { status: 'NOT_INITIALIZED', message: error.message }
  if (error instanceof ProjectNotShared) return { status: 'PROJECT_NOT_SHARED', message: error.message }
  if (error instanceof Invalid) return { status: 'INVALID', message: error.message }
  return { status: 'RUNTIME_ERROR', message: '记忆操作失败：请检查输入、目录权限、完整性与运行依赖' }
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
  }
  // Notifications have no id and expect no response.
  if (!Object.hasOwn(msg, 'id') || msg.id === undefined) return null

  const { id, method, params = {} } = msg
  try {
    if (method === 'initialize') {
      const requested = params?.protocolVersion
      const protocolVersion = SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0]
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {}, resources: {}, prompts: {} },
          serverInfo: { name: pkg.name, version: pkg.version },
          instructions: INSTRUCTIONS,
        },
      }
    }
    if (method === 'ping') return { jsonrpc: '2.0', id, result: {} }
    if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } }
    if (method === 'tools/call') {
      const toolName = params?.name
      if (typeof toolName !== 'string' || !TOOLS.some(t => t.name === toolName)) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${toolName}` } }
      }
      try {
        const result = await callTool(toolName, params?.arguments || {})
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: false },
        }
      } catch (error) {
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(sanitizeError(error), null, 2) }], isError: true },
        }
      }
    }
    if (method === 'resources/list') return { jsonrpc: '2.0', id, result: { resources: RESOURCES } }
    if (method === 'resources/read') {
      const result = await readResource(params?.uri)
      return { jsonrpc: '2.0', id, result }
    }
    if (method === 'prompts/list') return { jsonrpc: '2.0', id, result: { prompts: PROMPTS } }
    if (method === 'prompts/get') {
      const result = getPrompt(params?.name, params?.arguments)
      return { jsonrpc: '2.0', id, result }
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }
  } catch (error) {
    const info = sanitizeError(error)
    return { jsonrpc: '2.0', id, error: { code: -32602, message: info.message } }
  }
}

function startServer(input = process.stdin, output = process.stdout) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity })
  let chain = Promise.resolve()
  rl.on('line', line => {
    const trimmed = line.trim()
    if (!trimmed) return
    chain = chain.then(async () => {
      let msg
      try {
        msg = JSON.parse(trimmed)
      } catch {
        output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n')
        return
      }
      const reply = await handleMessage(msg)
      if (reply) output.write(JSON.stringify(reply) + '\n')
    }).catch(() => {})
  })
  return rl
}

async function startHttpServer({ host = '127.0.0.1', port = 3457, bearerToken = null, allowedOrigins = undefined } = {}) {
  return v4.createStreamableHttpMcpServer({
    host,
    port,
    bearerToken,
    allowedOrigins,
    handler: handleMessage,
  })
}

if (require.main === module) {
  const args = process.argv.slice(2)
  if (args.includes('--http')) {
    let port = 3457
    let host = '127.0.0.1'
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--port' && args[i + 1]) port = Number(args[++i])
      if (args[i] === '--host' && args[i + 1]) host = args[++i]
    }
    startHttpServer({ host, port }).then(srv => {
      console.log(`Agent Memory MCP Streamable HTTP server running at ${srv.mcpUrl} (protocol 2025-06-18)`)
      console.log(`Health check: ${srv.url}/health`)
      const shutdown = () => srv.close().finally(() => process.exit(0))
      process.once('SIGINT', shutdown)
      process.once('SIGTERM', shutdown)
    }).catch(err => {
      console.error('Failed to start MCP Streamable HTTP server:', err.message)
      process.exit(1)
    })
  } else {
    startServer()
  }
}

module.exports = { TOOLS, RESOURCES, PROMPTS, handleMessage, callTool, startServer, startHttpServer }
