/**
 * Agent Memory v4.0 — Human-on-the-Loop Tiered Autonomy Governance Engine
 *
 * Eliminates review fatigue while preserving strict engineering safety guardrails:
 *  - Tier 1 (`auto-approve` -> `trustLevel: 'auto-verified'`):
 *      Low-risk, live-AST-verified, zero-contradiction new facts (`diagnostic` / `procedure` by default)
 *      can take effect immediately with a reversible audit trail and bounded TTL.
 *  - Tier 2 (`require-human-review` -> `trustLevel: 'human-approved'`):
 *      Any update to an existing rule, contradiction with active memories, `decision` / strict `rule`,
 *      or unverified source anchor MUST pass through the Human Review Diff Gate.
 */

import type {
  BiTemporalRevision,
  MemoryKind,
  MemoryRecord,
  TieredAutonomyPolicy,
  TieredEvaluationResult,
} from '../types/memory.ts'
import { extractSymbolAnchor } from '../drift/ast-anchor.ts'
import { tokenizeCodeText } from '../retrieval/tokenizer.ts'

export const DEFAULT_AUTONOMY_POLICY: TieredAutonomyPolicy = {
  enabled: true,
  autoApproveKinds: ['diagnostic', 'procedure'],
  requireVerifiedAnchor: true,
  blockOnContradiction: true,
  defaultAutoExpiryDays: 90,
}

const POSITIVE_MARKERS = /(?:必须|始终|总是|允许|开启|启用|默认|always|must|enable|allow)/iu
const NEGATIVE_MARKERS = /(?:严禁|禁止|不得|不能|不要|禁用|关闭|never|forbid|must not|disable|do not)/iu

function addDaysIso(today: string, days: number): string {
  const dt = new Date(`${today}T00:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

function extractFile(evidence: string): string {
  return String(evidence || '').split(':')[0] ?? ''
}

function extractNumbers(text: string): string[] {
  return [...String(text || '').matchAll(/\b\d+(?:\.\d+)?\s*(?:ms|s|sec|min|h|hr|kb|mb|gb|%|次|秒|分钟|小时|天)?\b/giu)]
    .map(m => m[0].toLowerCase().replace(/\s+/g, ''))
}

/**
 * Detect potential semantic or numeric contradictions between an incoming candidate
 * and active memories in the same project.
 */
export function detectContradictions(
  candidate: Pick<MemoryRecord, 'memoryId' | 'project' | 'topic' | 'finding' | 'condition' | 'evidence'>,
  activeMemories: BiTemporalRevision[],
): Array<{ memoryId: string; topic: string; reason: string }> {
  const conflicts: Array<{ memoryId: string; topic: string; reason: string }> = []
  const candFile = extractFile(candidate.evidence)
  const candTokens = new Set(tokenizeCodeText(`${candidate.topic} ${candidate.finding} ${candidate.condition}`))
  const candPos = POSITIVE_MARKERS.test(candidate.finding)
  const candNeg = NEGATIVE_MARKERS.test(candidate.finding)
  const candNums = extractNumbers(candidate.finding)

  for (const existing of activeMemories) {
    if (existing.project !== candidate.project) continue
    if (existing.memoryId === candidate.memoryId) {
      conflicts.push({
        memoryId: existing.memoryId,
        topic: existing.topic,
        reason: `修改已生效记忆 ${existing.memoryId} (rev ${existing.revision})，须人工 Diff 审核`,
      })
      continue
    }

    const sameFile = candFile && extractFile(existing.evidence) === candFile
    const existTokens = tokenizeCodeText(`${existing.topic} ${existing.finding} ${existing.condition}`)
    const overlap = existTokens.filter(t => candTokens.has(t))
    const overlapRatio = existTokens.length ? overlap.length / Math.min(existTokens.length, Math.max(1, candTokens.size)) : 0

    if (!sameFile && overlapRatio < 0.45) continue

    const existPos = POSITIVE_MARKERS.test(existing.finding)
    const existNeg = NEGATIVE_MARKERS.test(existing.finding)
    if ((candPos && existNeg && !candNeg) || (candNeg && existPos && !candPos)) {
      conflicts.push({
        memoryId: existing.memoryId,
        topic: existing.topic,
        reason: `与已有记忆 ${existing.topic} 存在肯定/禁止极性冲突（共锚文件或高词元重合）`,
      })
      continue
    }

    const existNums = extractNumbers(existing.finding)
    if (sameFile && overlap.length >= 2 && candNums.length && existNums.length) {
      const sameNums = candNums.some(n => existNums.includes(n))
      if (!sameNums) {
        conflicts.push({
          memoryId: existing.memoryId,
          topic: existing.topic,
          reason: `与同文件记忆 ${existing.topic} 的阈值/数值不一致（${candNums.join(',')} vs ${existNums.join(',')}）`,
        })
      }
    }
  }
  return conflicts
}

/**
 * Evaluate which governance tier a sanitized candidate belongs to.
 */
export function evaluateTieredAutonomy(
  candidate: Pick<MemoryRecord, 'memoryId' | 'project' | 'topic' | 'kind' | 'finding' | 'condition' | 'exception' | 'evidence'>,
  activeMemories: BiTemporalRevision[],
  repoRoot: string,
  policyInput: Partial<TieredAutonomyPolicy> = {},
  today: string = new Date().toISOString().slice(0, 10),
): TieredEvaluationResult {
  const policy: TieredAutonomyPolicy = { ...DEFAULT_AUTONOMY_POLICY, ...policyInput }
  const reasons: string[] = []
  const anchor = extractSymbolAnchor(repoRoot, candidate.evidence)
  const anchorVerified = anchor !== null
  const contradictions = detectContradictions(candidate, activeMemories)
  const suggestedExpiresOn = addDaysIso(today, policy.defaultAutoExpiryDays)

  if (!policy.enabled) {
    reasons.push('分级自治未开启，统一进入人工审核队列')
    return { decision: 'require-human-review', trustLevel: 'human-approved', reasons, contradictions, anchorVerified, anchor, suggestedExpiresOn }
  }

  if (!policy.autoApproveKinds.includes(candidate.kind as MemoryKind)) {
    reasons.push(`类型 ${candidate.kind} 属于高影响工程规范，须人工审核确认`)
  }

  if (policy.requireVerifiedAnchor && !anchorVerified) {
    reasons.push(`源码证据 ${candidate.evidence} 未能在本地仓库通过 AST 核验`)
  }

  if (policy.blockOnContradiction && contradictions.length > 0) {
    for (const c of contradictions) reasons.push(c.reason)
  }

  if (reasons.length > 0) {
    return {
      decision: 'require-human-review',
      trustLevel: 'human-approved',
      reasons,
      contradictions,
      anchorVerified,
      anchor,
      suggestedExpiresOn,
    }
  }

  return {
    decision: 'auto-approve',
    trustLevel: 'auto-verified',
    reasons: [
      `通过 Tier-1 自动准入：${anchor?.symbolPath ? `AST 符号 ${anchor.symbolPath} 核验通过` : '源码证据存在'}、无规则冲突、类型 ${candidate.kind} 允许自动生效（有效期至 ${suggestedExpiresOn}，可随时撤回）`,
    ],
    contradictions: [],
    anchorVerified,
    anchor,
    suggestedExpiresOn,
  }
}
