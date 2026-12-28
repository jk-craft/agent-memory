'use strict'

const path = require('node:path')
const v4 = require('./v4/index.cjs')
const { Invalid, check, snapshot, capture, publish, clock } = require('./storage.cjs')
const { withWriteLock } = require('./fs-safe.cjs')
const { dream, review, list } = require('./review.cjs')

function v4DbPath(ctx) {
  return path.join(ctx.root, 'v4-engine.sqlite')
}

function addDays(today, days) {
  const dt = new Date(`${today}T00:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

function activeRecords(ctx, project = null) {
  const snap = snapshot(ctx)
  return snap.records.filter(r =>
    !r.withdrawn &&
    r.expiresOn > ctx.today &&
    ctx.projects.includes(r.project) &&
    (!project || project === 'all' || r.project === project)
  )
}

/**
 * Open the SQLite WAL v4 engine for `ctx` and idempotently synchronize active/historical
 * snapshot records alongside live AST symbol anchors.
 */
function openSyncedV4Engine(ctx, { repoPath = null } = {}) {
  const engine = new v4.SqliteMemoryEngine(v4DbPath(ctx))
  const repoRoot = repoPath ? path.resolve(repoPath) : ctx.workDir
  const snap = snapshot(ctx)
  const enriched = snap.records.map(r => {
    const anchor = (!r.withdrawn && r.expiresOn > ctx.today)
      ? (v4.extractSymbolAnchor(repoRoot, r.evidence) || v4.extractSymbolAnchor(path.join(repoRoot, r.project), r.evidence))
      : null
    return {
      ...r,
      trustLevel: r.trustLevel || 'human-approved',
      symbolAnchor: anchor,
    }
  })
  engine.syncFromSnapshot(enriched)
  return engine
}

/**
 * Run AST Symbol-Level Drift Detection on active workspace memories.
 */
function runAstDrift(ctx, { project = null, repoPath = null } = {}) {
  if (project && project !== 'all') {
    check(ctx.projects.includes(project), '项目不在共享清单')
  }
  const repoRoot = repoPath ? path.resolve(repoPath) : ctx.workDir
  const active = activeRecords(ctx, project)
  const report = v4.checkAstDriftBatch(active, repoRoot, { today: ctx.today })
  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    engine: 'v4-ast-symbol-anchor',
    today: ctx.today,
    project: project || 'all',
    repoRoot,
    total: active.length,
    summary: report.summary,
    items: report.items,
  }
}

/**
 * 1-Click Drift Auto-Reanchor: stages an evidence-only update proposal and optionally publishes it
 * immediately when the user confirms (`autoApprove = true`).
 */
async function reanchorMemory(ctx, { memoryId, suggestedEvidence, autoApprove = false, expiresOn = null }) {
  check(typeof memoryId === 'string' && memoryId.includes('/'), 'memoryId 格式无效')
  check(typeof suggestedEvidence === 'string' && /^.+:\d+$/.test(suggestedEvidence.trim()), 'suggestedEvidence 须为 file:line 格式')
  const active = activeRecords(ctx).find(r => r.memoryId === memoryId)
  check(active, `未找到生效中的记忆: ${memoryId}`)

  const nextEvidence = suggestedEvidence.trim()
  const anchor = v4.extractSymbolAnchor(ctx.workDir, nextEvidence) ||
    v4.extractSymbolAnchor(path.join(ctx.workDir, active.project), nextEvidence)
  check(anchor, `目标源码位置 ${nextEvidence} 在当前工作区不存在或不可读`)

  const entry = {
    project: active.project,
    topic: active.topic,
    kind: active.kind,
    condition: active.condition,
    finding: active.finding,
    exception: active.exception,
    evidence: nextEvidence,
    ...(active.aliases?.length ? { aliases: active.aliases } : {}),
    ...(active.sources?.length ? { sources: active.sources } : {}),
  }

  capture(ctx, entry)
  dream(ctx, '--include-today')
  const pending = list(ctx, snapshot(ctx))
  const prop = pending.find(p => p.memoryId === memoryId && p.status === 'pending')
  check(prop, '未能生成待审重锚提案')

  if (!autoApprove) {
    return {
      status: 'staged',
      memoryId,
      previousEvidence: active.evidence,
      suggestedEvidence: nextEvidence,
      symbolPath: anchor.symbolPath,
      proposalId: prop.proposalId,
    }
  }

  const nextExpiry = expiresOn || (active.expiresOn > ctx.today ? active.expiresOn : addDays(ctx.today, 180))
  const nextRevision = prop.baseRevision + 1
  await review(ctx, {
    proposalId: prop.proposalId,
    proposalDigest: prop.proposalDigest,
    memoryId: prop.memoryId,
    baseRevision: prop.baseRevision,
    decision: 'accept',
    verifiedEvidence: nextEvidence,
    ...(active.sources?.length ? { verifiedSources: active.sources } : {}),
    expiresOn: nextExpiry,
  })

  const engine = openSyncedV4Engine(ctx)
  try {
    return {
      status: 'reanchored',
      memoryId,
      previousEvidence: active.evidence,
      evidence: nextEvidence,
      revision: nextRevision,
      expiresOn: nextExpiry,
      symbolPath: anchor.symbolPath,
      contentHash: anchor.contentHash,
    }
  } finally {
    engine.close()
  }
}

/**
 * 1-Click Expiry Renewal: verifies the source anchor is still intact, then extends `expiresOn`
 * by publishing a verified immutable snapshot revision.
 */
async function renewMemory(ctx, { memoryId, days = 180 }) {
  check(typeof memoryId === 'string' && memoryId.includes('/'), 'memoryId 格式无效')
  const safeDays = Math.max(7, Math.min(365, Number(days) || 180))
  const active = activeRecords(ctx).find(r => r.memoryId === memoryId)
  check(active, `未找到生效中的记忆: ${memoryId}`)

  const driftRes = v4.checkAstDriftForRecord(active, ctx.workDir, { today: ctx.today })
  check(driftRes.status === 'verified', `续期前请先修正证据漂移（当前状态: ${driftRes.status}）`)

  const nextExpiry = addDays(ctx.today, safeDays)
  const nextRevision = active.revision + 1
  await withWriteLock(path.join(ctx.root, 'state'), async () => {
    const snap = snapshot(ctx)
    await publish(ctx, snap, {
      ...active,
      revision: nextRevision,
      expiresOn: nextExpiry,
      withdrawn: false,
    })
  })

  const engine = openSyncedV4Engine(ctx)
  try {
    return {
      status: 'renewed',
      memoryId,
      revision: nextRevision,
      previousExpiresOn: active.expiresOn,
      expiresOn: nextExpiry,
      symbolPath: driftRes.anchor?.symbolPath || null,
    }
  } finally {
    engine.close()
  }
}

/**
 * Query SQLite WAL Knowledge Graph neighborhood, Bi-Temporal timeline, or point-in-time snapshot.
 */
function queryGraph(ctx, { memoryId = null, depth = 2, asOf = null, project = null } = {}) {
  const engine = openSyncedV4Engine(ctx)
  try {
    const telemetry = engine.stats()
    if (asOf) {
      return {
        mode: 'time-travel',
        asOf,
        telemetry,
        records: engine.getActiveAsOf(asOf, project && project !== 'all' ? project : null),
      }
    }
    if (memoryId) {
      return {
        mode: 'neighborhood',
        memoryId,
        telemetry,
        neighborhood: engine.getNeighborhood(memoryId, depth),
        timeline: engine.getTimeline(memoryId),
      }
    }
    const active = engine.listActive({ project: project && project !== 'all' ? project : null, today: ctx.today })
    return {
      mode: 'overview',
      telemetry,
      activeCount: active.length,
      memories: active.map(r => ({
        memoryId: r.memoryId,
        project: r.project,
        topic: r.topic,
        kind: r.kind,
        revision: r.revision,
        trustLevel: r.trustLevel,
        symbolPath: r.symbolPath,
        relatedCount: engine.getNeighborhood(r.memoryId, 2).relatedMemoryIds.length,
      })),
    }
  } finally {
    engine.close()
  }
}

/**
 * Evaluate a sanitized candidate with Human-on-the-Loop Tiered Autonomy and stage or auto-publish.
 */
async function captureWithTieredAutonomy(ctx, entry, { policy = {} } = {}) {
  const engine = openSyncedV4Engine(ctx)
  try {
    const active = engine.listActive({ project: entry.project, today: ctx.today })
    const memoryId = `${entry.project}/${entry.topic}`
    const evaluation = v4.evaluateTieredAutonomy({ ...entry, memoryId }, active, ctx.workDir, policy, ctx.today)

    const cap = capture(ctx, entry)
    dream(ctx, '--include-today')

    if (evaluation.decision === 'auto-approve') {
      const pending = list(ctx, snapshot(ctx))
      const prop = pending.find(p => p.memoryId === memoryId && p.status === 'pending')
      if (prop) {
        const nextRevision = prop.baseRevision + 1
        await review(ctx, {
          proposalId: prop.proposalId,
          proposalDigest: prop.proposalDigest,
          memoryId: prop.memoryId,
          baseRevision: prop.baseRevision,
          decision: 'accept',
          verifiedEvidence: entry.evidence,
          ...(entry.sources?.length ? { verifiedSources: entry.sources } : {}),
          expiresOn: evaluation.suggestedExpiresOn,
        })
        engine.upsertRevision({
          ...entry,
          memoryId,
          revision: nextRevision,
          expiresOn: evaluation.suggestedExpiresOn,
          trustLevel: 'auto-verified',
          symbolAnchor: evaluation.anchor,
        })
        return {
          status: 'auto-published',
          trustLevel: 'auto-verified',
          memoryId,
          revision: nextRevision,
          expiresOn: evaluation.suggestedExpiresOn,
          evaluation,
        }
      }
    }

    return {
      status: 'pending-human-review',
      trustLevel: 'human-approved',
      memoryId,
      capture: cap,
      evaluation,
    }
  } finally {
    engine.close()
  }
}

// ============================================================================
// 2026 Four-Tier Cognitive Memory Bridge (Route A)
// ============================================================================

function readCoreMemory(ctx, { blockKey = null, includeHistory = false } = {}) {
  const engine = openSyncedV4Engine(ctx)
  try {
    const blocks = engine.ensureDefaultCoreBlocks()
    if (blockKey) {
      const block = engine.getCoreBlock(blockKey)
      return {
        block,
        ...(includeHistory && block ? { history: engine.getCoreBlockHistory(blockKey) } : {}),
      }
    }
    return { blocks }
  } finally {
    engine.close()
  }
}

function updateCoreMemory(ctx, { blockKey, operation = 'replace', content = '', label, charLimit, updatedBy = 'agent' }) {
  const engine = openSyncedV4Engine(ctx)
  try {
    engine.ensureDefaultCoreBlocks()
    try {
      return engine.updateCoreBlock({ blockKey, operation, content, label, charLimit, updatedBy })
    } catch (err) {
      throw new Invalid(err.message)
    }
  } finally {
    engine.close()
  }
}

function logEpisodeMemory(ctx, input) {
  check(input && typeof input === 'object', 'episode 参数须为对象')
  const project = input.project || ctx.projects[0]
  check(ctx.projects.includes(project), '项目不在共享清单')
  const engine = openSyncedV4Engine(ctx)
  try {
    engine.ensureDefaultCoreBlocks()
    try {
      const episode = engine.logEpisode({ ...input, project })
      const extracted = v4.extractTriplesFromEpisode(episode)
      const tripleResults = extracted.map(t => engine.assertTriple(t))
      return { episode, extractedTriples: tripleResults }
    } catch (err) {
      throw new Invalid(err.message)
    }
  } finally {
    engine.close()
  }
}

function searchEpisodeMemory(ctx, { query, project = null, limit = 5, reinforce = true } = {}) {
  if (project && project !== 'all') check(ctx.projects.includes(project), '项目不在共享清单')
  const engine = openSyncedV4Engine(ctx)
  try {
    const hits = engine.searchEpisodes(String(query || ''), { project, limit, reinforce })
    return { status: hits.length ? 'HIT' : 'MISS', total: hits.length, hits }
  } finally {
    engine.close()
  }
}

function assertSemanticFact(ctx, input) {
  check(input && typeof input === 'object', 'fact 参数须为对象')
  const project = input.project || ctx.projects[0]
  check(ctx.projects.includes(project), '项目不在共享清单')
  const engine = openSyncedV4Engine(ctx)
  try {
    try {
      return engine.assertTriple({ ...input, project })
    } catch (err) {
      throw new Invalid(err.message)
    }
  } finally {
    engine.close()
  }
}

async function consolidateCognitiveMemory(ctx, {
  project = null,
  decayThreshold = 0.22,
  minRecurrence = 2,
  stagePromotions = false,
  nowIso = undefined,
} = {}) {
  if (project && project !== 'all') check(ctx.projects.includes(project), '项目不在共享清单')
  const engine = openSyncedV4Engine(ctx)
  try {
    const report = await v4.runCognitiveConsolidation(engine, {
      project,
      nowIso,
      decayThreshold,
      minRecurrenceForPromotion: minRecurrence,
      repoRoot: ctx.workDir,
    })
    const stagedPromotions = []
    if (stagePromotions && report.promotionCandidates.length > 0) {
      for (const cand of report.promotionCandidates) {
        try {
          capture(ctx, {
            project: cand.project,
            topic: cand.topic,
            kind: cand.kind,
            condition: cand.condition,
            finding: cand.finding,
            exception: cand.exception,
            evidence: cand.evidence,
          })
          const memId = `${cand.project}/${cand.topic}`
          for (const epId of cand.sourceEpisodeIds) {
            engine.markEpisodePromoted(epId, memId)
          }
          stagedPromotions.push({ memoryId: memId, sourceEpisodeIds: cand.sourceEpisodeIds })
        } catch {
          // Skip candidates that fail strict privacy/schema checks
        }
      }
      if (stagedPromotions.length > 0) {
        dream(ctx, '--include-today')
      }
    }
    return { ...report, stagedPromotions }
  } finally {
    engine.close()
  }
}

function getCognitiveOverview(ctx, { project = null, includeArchived = true, includeSuperseded = true } = {}) {
  const engine = openSyncedV4Engine(ctx)
  try {
    const coreBlocks = engine.ensureDefaultCoreBlocks()
    const episodes = engine.listEpisodes({ project, includeArchived, limit: 60 })
    const triples = engine.listTriples({ project, includeSuperseded, limit: 80 })
    const telemetry = engine.stats()
    return { telemetry, coreBlocks, episodes, triples }
  } finally {
    engine.close()
  }
}

async function runCognitiveRecall(ctx, { query, project = null, limit = 5, reinforceEpisodes = true } = {}) {
  const engine = openSyncedV4Engine(ctx)
  try {
    engine.ensureDefaultCoreBlocks()
    return await v4.cognitiveRecall(engine, String(query || ''), {
      project,
      today: ctx.today,
      limit,
      reinforceEpisodes,
    })
  } finally {
    engine.close()
  }
}

module.exports = {
  v4,
  v4DbPath,
  openSyncedV4Engine,
  runAstDrift,
  reanchorMemory,
  renewMemory,
  queryGraph,
  captureWithTieredAutonomy,
  readCoreMemory,
  updateCoreMemory,
  logEpisodeMemory,
  searchEpisodeMemory,
  assertSemanticFact,
  consolidateCognitiveMemory,
  getCognitiveOverview,
  runCognitiveRecall,
}
