/**
 * Agent Memory v4.0 — GitHub Actions PR Drift Guard
 *
 * Audits exported team memories (`.agent-memory-shared/memories/**\/*.json`) against live code
 * and PR changed files using the AST Symbol Anchor Engine. Emits a structured report + crisp
 * GitHub PR Comment / Step Summary Markdown so stale rules are caught right during Code Review.
 */

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import type { MemoryRecord, PrDriftFinding, PrDriftGuardReport } from '../types/memory.ts'
import { checkAstDriftForRecord } from '../drift/ast-anchor.ts'

function collectSharedMemories(sharedDir: string): MemoryRecord[] {
  const memRoot = path.join(sharedDir, 'memories')
  if (!fs.existsSync(memRoot)) return []
  const records: MemoryRecord[] = []
  for (const projEntry of fs.readdirSync(memRoot, { withFileTypes: true })) {
    if (!projEntry.isDirectory()) continue
    const projDir = path.join(memRoot, projEntry.name)
    for (const fileEntry of fs.readdirSync(projDir, { withFileTypes: true })) {
      if (!fileEntry.isFile() || !fileEntry.name.endsWith('.json')) continue
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(projDir, fileEntry.name), 'utf8')) as Partial<MemoryRecord>
        if (!raw.project || !raw.topic || !raw.evidence) continue
        records.push({
          memoryId: `${raw.project}/${raw.topic}`,
          project: raw.project,
          topic: raw.topic,
          kind: raw.kind ?? 'rule',
          revision: raw.revision ?? 1,
          condition: raw.condition ?? '',
          finding: raw.finding ?? '',
          exception: raw.exception ?? '',
          evidence: raw.evidence,
          aliases: raw.aliases ?? [],
          sources: raw.sources ?? [],
          expiresOn: raw.expiresOn ?? '2099-12-31',
          symbolAnchor: raw.symbolAnchor ?? null,
        })
      } catch {
        // Ignore malformed JSON files in scan
      }
    }
  }
  records.sort((a, b) => a.memoryId.localeCompare(b.memoryId))
  return records
}

function detectGitChangedFiles(repoRoot: string, baseRef?: string | null): string[] {
  const ref = baseRef || (process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : null)
  try {
    const args = ref
      ? ['diff', '--name-only', `${ref}...HEAD`]
      : ['diff', '--name-only', 'HEAD~1...HEAD']
    const out = execFileSync('git', args, {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return out.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  } catch {
    return []
  }
}

function evidenceFile(evidence: string): string {
  return String(evidence || '').split(':')[0]?.replace(/\\/g, '/') ?? ''
}

function renderPrMarkdown(report: Omit<PrDriftGuardReport, 'markdown'>): string {
  const header = report.driftedAffected > 0
    ? `### ⚠️ Agent Memory PR Drift Guard — ${report.driftedAffected} affected memory(ies) drifted`
    : report.driftedTotal > 0
      ? `### ℹ️ Agent Memory PR Drift Guard — PR changes clean (${report.driftedTotal} pre-existing drift outside PR)`
      : `### ✅ Agent Memory PR Drift Guard — All ${report.totalMemories} shared memories verified`

  const lines: string[] = [
    '<!-- agent-memory-pr-drift-guard -->',
    header,
    '',
    `- **Shared memories audited**: \`${report.totalMemories}\``,
    `- **Memories anchored in PR changed files**: \`${report.affectedMemories}\``,
    `- **Drifted by this PR**: \`${report.driftedAffected}\` · **Total drifted**: \`${report.driftedTotal}\``,
    '',
  ]

  const drifted = report.findings.filter(f => f.status !== 'verified')
  if (drifted.length) {
    lines.push('| Scope | Memory | Status | Current Evidence | Suggested Re-anchor | Details |')
    lines.push('| --- | --- | --- | --- | --- | --- |')
    for (const f of drifted) {
      const scope = f.affectedByPr ? '🔴 **PR Changed**' : '🟡 Pre-existing'
      const sug = f.suggestedEvidence ? `\`${f.suggestedEvidence}\`` : '—'
      lines.push(`| ${scope} | \`${f.memoryId}\` | \`${f.status}\` | \`${f.evidence}\` | ${sug} | ${f.reason.replace(/\|/g, '\\|')} |`)
    }
    lines.push('')
    lines.push('> 💡 Fix locally in one command: `npx -y github:jk-craft/agent-memory drift --fix && npx -y github:jk-craft/agent-memory export`')
    lines.push('')
  }

  lines.push('<sub>Powered by <a href="https://github.com/jk-craft/agent-memory">Agent Memory v4.0</a> · AST Symbol Drift Engine</sub>')
  return lines.join('\n')
}

export function runPrDriftGuard(options: {
  repoRoot: string
  sharedDir?: string
  changedFiles?: string[] | null
  baseRef?: string | null
  failOnAffectedDrift?: boolean
  failOnAnyDrift?: boolean
  today?: string
}): PrDriftGuardReport {
  const repoRoot = path.resolve(options.repoRoot)
  const sharedDir = path.resolve(repoRoot, options.sharedDir ?? '.agent-memory-shared')
  const changed = (options.changedFiles ?? detectGitChangedFiles(repoRoot, options.baseRef))
    .map(f => f.replace(/\\/g, '/').replace(/^\.\//, ''))
  const changedSet = new Set(changed)

  const records = collectSharedMemories(sharedDir)
  let affectedMemories = 0
  let driftedAffected = 0
  let driftedTotal = 0

  const findings: PrDriftFinding[] = records.map(rec => {
    const res = checkAstDriftForRecord(rec, repoRoot, { today: options.today })
    const file = evidenceFile(rec.evidence)
    const affectedByPr = changedSet.size > 0 && (
      changedSet.has(file) ||
      changedSet.has(`${rec.project}/${file}`) ||
      (res.renamedTo !== null && changedSet.has(res.renamedTo))
    )
    if (affectedByPr) affectedMemories++
    if (res.status !== 'verified') {
      driftedTotal++
      if (affectedByPr) driftedAffected++
    }
    return {
      memoryId: rec.memoryId,
      project: rec.project,
      topic: rec.topic,
      evidence: rec.evidence,
      status: res.status,
      suggestedEvidence: res.suggestedEvidence,
      renamedTo: res.renamedTo,
      reason: res.reasonEn,
      affectedByPr,
    }
  })

  const failOnAffected = options.failOnAffectedDrift ?? true
  const failOnAny = options.failOnAnyDrift ?? false
  const passed = (!failOnAffected || driftedAffected === 0) && (!failOnAny || driftedTotal === 0)

  const base = {
    checkedAt: new Date().toISOString(),
    sharedDir,
    changedFiles: changed,
    totalMemories: records.length,
    affectedMemories,
    driftedAffected,
    driftedTotal,
    passed,
    findings,
  }

  return {
    ...base,
    markdown: renderPrMarkdown(base),
  }
}
