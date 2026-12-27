'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { NAME, check, validDate, digest, candidate, identity, folder, read, save, snapshot, publish, capture } = require('./storage.cjs')
const { isFsRoot, withWriteLock } = require('./fs-safe.cjs')
const { dream } = require('./review.cjs')

const SCHEMA_VERSION = 1

function safeTargetDir(raw, baseDir, { confineToWorkDir = false } = {}) {
  check(typeof raw === 'string' && raw.trim().length > 0, '目录路径不能为空')
  const resolved = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(baseDir, raw)
  check(!isFsRoot(resolved), '目标目录无效')
  if (confineToWorkDir) {
    const realBase = fs.realpathSync(baseDir)
    const rel = path.relative(realBase, resolved)
    check(rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel), 'Web 控制台仅允许读写当前工作区内的子目录')
    if (fs.existsSync(resolved)) {
      const realResolved = fs.realpathSync(resolved)
      const realRel = path.relative(realBase, realResolved)
      check(realRel !== '' && !realRel.startsWith('..') && !path.isAbsolute(realRel), '拒绝符号链接越界目录')
    }
  }
  return resolved
}

function factSignature(entry) {
  const norm = s => s.normalize('NFKC').trim().replace(/[。.!！]+$/u, '')
  return digest(JSON.stringify([
    identity(entry),
    entry.kind,
    norm(entry.condition),
    norm(entry.finding),
    norm(entry.exception),
    entry.evidence,
    entry.aliases || [],
    entry.sources || [],
  ]))
}

function toExportRecord(record) {
  const out = {
    project: record.project,
    topic: record.topic,
    kind: record.kind,
    condition: record.condition,
    finding: record.finding,
    exception: record.exception,
    evidence: record.evidence,
  }
  if (record.aliases && record.aliases.length) out.aliases = record.aliases
  if (record.sources && record.sources.length) out.sources = record.sources
  out.expiresOn = record.expiresOn
  out.revision = record.revision
  return out
}

function renderIndexMarkdown(records) {
  const lines = [
    '# Shared Project Memories',
    '',
    '> Exported by `agent-memory export` for Git PR review and team sharing.',
    '> Import after `git pull`: `agent-memory import` (pending review) or `agent-memory import --approve` (trusted PR-merged repo).',
    '',
  ]
  if (!records.length) {
    lines.push('_No active memories exported._', '')
    return lines.join('\n')
  }
  const byProject = new Map()
  for (const r of records) {
    if (!byProject.has(r.project)) byProject.set(r.project, [])
    byProject.get(r.project).push(r)
  }
  for (const [proj, list] of [...byProject.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    lines.push(`## ${proj}`, '')
    lines.push('| Topic | Kind | Condition | Finding | Exception | Evidence | Expires |')
    lines.push('| --- | --- | --- | --- | --- | --- | --- |')
    for (const r of list) {
      const cell = v => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
      lines.push(`| \`${cell(r.topic)}\` | ${cell(r.kind)} | ${cell(r.condition)} | ${cell(r.finding)} | ${cell(r.exception)} | \`${cell(r.evidence)}\` | ${cell(r.expiresOn)} |`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

/**
 * Export all currently active, approved memories into a deterministic, Git-diffable directory.
 */
function exportMemories(ctx, { outDir = '.agent-memory-shared', project = null, confineToWorkDir = false } = {}) {
  const target = safeTargetDir(outDir, ctx.workDir, { confineToWorkDir })
  if (project !== null) check(ctx.projects.includes(project), '指定项目不在共享清单中')
  const snap = snapshot(ctx)
  const active = snap.records
    .filter(r => !r.withdrawn && r.expiresOn > ctx.today && ctx.projects.includes(r.project) && (!project || r.project === project))
    .sort((a, b) => a.memoryId.localeCompare(b.memoryId))

  fs.mkdirSync(target, { recursive: true, mode: 0o755 })
  const memRoot = path.join(target, 'memories')
  fs.mkdirSync(memRoot, { recursive: true, mode: 0o755 })

  const written = new Set()
  const exported = []
  for (const rec of active) {
    const clean = toExportRecord(rec)
    const projDir = path.join(memRoot, rec.project)
    fs.mkdirSync(projDir, { recursive: true, mode: 0o755 })
    const rel = path.posix.join('memories', rec.project, `${rec.topic}.json`)
    save(path.join(target, rel), JSON.stringify(clean, null, 2) + '\n', 0o644)
    written.add(rel)
    exported.push(clean)
  }

  // Prune stale exported JSON files for exported project(s) so withdrawals show cleanly in Git diffs
  for (const entry of fs.readdirSync(memRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !NAME.test(entry.name)) continue
    if (project && entry.name !== project) continue
    const projDir = path.join(memRoot, entry.name)
    for (const file of fs.readdirSync(projDir)) {
      if (!file.endsWith('.json')) continue
      const rel = path.posix.join('memories', entry.name, file)
      if (!written.has(rel)) fs.rmSync(path.join(projDir, file), { force: true })
    }
    if (!fs.readdirSync(projDir).length) fs.rmdirSync(projDir)
  }

  const files = [...written].sort()
  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    count: exported.length,
    digest: digest(JSON.stringify(exported)),
    files,
  }
  save(path.join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 0o644)
  save(path.join(target, 'INDEX.md'), renderIndexMarkdown(exported), 0o644)

  return { status: 'exported', outDir: target, count: exported.length, digest: manifest.digest, files }
}

/**
 * Import shared memories from a Git-tracked directory.
 * - Default (`approve: false`): captures into pending queue + runs `dream --include-today` for local review.
 * - `approve: true`: publishes verified entries directly into the local snapshot (for PR-reviewed team repos).
 */
async function importMemories(ctx, { fromDir = '.agent-memory-shared', approve = false, project = null, confineToWorkDir = false } = {}) {
  const source = safeTargetDir(fromDir, ctx.workDir, { confineToWorkDir })
  const memRoot = path.join(source, 'memories')
  check(fs.existsSync(memRoot) && fs.lstatSync(memRoot).isDirectory(), '共享记忆目录不存在或无效')
  if (project !== null) check(ctx.projects.includes(project), '指定项目不在共享清单中')

  return withWriteLock(path.join(ctx.root, 'state'), async () => {
    let snap = snapshot(ctx)
    const activeById = new Map(
      snap.records.filter(r => !r.withdrawn && r.expiresOn > ctx.today).map(r => [r.memoryId, r])
    )

    const candidates = []
    let invalid = 0
    let skipped = 0

    for (const projEntry of fs.readdirSync(memRoot, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!projEntry.isDirectory() || !NAME.test(projEntry.name)) continue
      if (project && projEntry.name !== project) continue
      if (!ctx.projects.includes(projEntry.name)) {
        skipped++
        continue
      }
      const projDir = path.join(memRoot, projEntry.name)
      check(fs.realpathSync(projDir) === projDir, '拒绝符号链接目录')
      for (const file of fs.readdirSync(projDir).filter(f => f.endsWith('.json')).sort()) {
        const full = path.join(projDir, file)
        try {
          check(fs.realpathSync(full) === full, '拒绝符号链接文件')
          const raw = JSON.parse(read(full))
          const { expiresOn, revision: _rev, ...entryFields } = raw
          const clean = candidate(entryFields, ctx.projects)
          check(clean.project === projEntry.name, '目录与项目名不匹配')
          const memId = identity(clean)
          const existing = activeById.get(memId)
          if (existing && factSignature(existing) === factSignature(clean) && (!approve || existing.expiresOn === expiresOn)) {
            skipped++
            continue
          }
          candidates.push({ entry: clean, expiresOn })
        } catch {
          invalid++
        }
      }
    }

    let imported = 0
    let version = snap.version

    if (approve) {
      for (const { entry, expiresOn } of candidates) {
        if (!validDate(expiresOn) || expiresOn <= ctx.today) {
          invalid++
          continue
        }
        const memId = identity(entry)
        const prevRecord = snap.records.find(r => r.memoryId === memId)
        const nextRev = (prevRecord?.revision ?? 0) + 1
        const importId = digest(JSON.stringify(['git-import', ctx.scope, ctx.agentId, memId, nextRev, entry, expiresOn]))
        const nextRecord = { ...entry, memoryId: memId, proposalId: importId, revision: nextRev, expiresOn, withdrawn: false }
        version = await publish(ctx, snap, nextRecord)
        snap = snapshot(ctx)
        imported++
      }
    } else {
      for (const { entry } of candidates) {
        capture(ctx, entry)
        imported++
      }
      if (imported > 0) dream(ctx, '--include-today')
    }

    return { status: 'imported', mode: approve ? 'approved' : 'pending', fromDir: source, imported, skipped, invalid, version }
  })
}

function inspectSharedDir(ctx, { dir = '.agent-memory-shared', confineToWorkDir = false } = {}) {
  const target = safeTargetDir(dir, ctx.workDir, { confineToWorkDir })
  const manifestPath = path.join(target, 'manifest.json')
  const indexPath = path.join(target, 'INDEX.md')
  if (!fs.existsSync(manifestPath)) {
    return { exists: false, dir, resolvedDir: target, count: 0, digest: null, files: [], hasIndex: fs.existsSync(indexPath) }
  }
  try {
    const manifest = JSON.parse(read(manifestPath))
    return {
      exists: true,
      dir,
      resolvedDir: target,
      count: Number(manifest.count) || 0,
      digest: typeof manifest.digest === 'string' ? manifest.digest : null,
      files: Array.isArray(manifest.files) ? manifest.files : [],
      hasIndex: fs.existsSync(indexPath),
    }
  } catch {
    return { exists: true, dir, resolvedDir: target, count: 0, digest: null, files: [], hasIndex: fs.existsSync(indexPath), invalid: true }
  }
}

module.exports = { exportMemories, importMemories, inspectSharedDir }
