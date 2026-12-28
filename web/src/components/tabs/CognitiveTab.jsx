import React, { useEffect, useState } from 'react'
import { Brain, Flame, GitCommitHorizontal, Plus, RefreshCw, Save, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export function CognitiveTab({
  t,
  lang,
  busy,
  projects,
  cognitive,
  onLoadCognitive,
  onSaveCoreBlock,
  onLogEpisode,
  onAssertFact,
  onRunConsolidate,
}) {
  const [drafts, setDrafts] = useState({})
  const [epForm, setEpForm] = useState({
    project: projects[0] || '',
    goal: '',
    failures: '',
    resolution: '',
    files: '',
  })
  const [factForm, setFactForm] = useState({
    project: projects[0] || '',
    subject: '',
    predicate: 'uses',
    object: '',
    evidence: '',
  })

  useEffect(() => {
    if (!cognitive) onLoadCognitive()
  }, [cognitive, onLoadCognitive])

  useEffect(() => {
    if (!cognitive?.coreBlocks) return
    setDrafts(prev => {
      const next = { ...prev }
      for (const b of cognitive.coreBlocks) {
        if (next[b.blockKey] === undefined) next[b.blockKey] = b.content
      }
      return next
    })
  }, [cognitive?.coreBlocks])

  const blocks = cognitive?.coreBlocks || []
  const episodes = cognitive?.episodes || []
  const triples = cognitive?.triples || []
  const telemetry = cognitive?.telemetry

  const submitEpisode = async e => {
    e.preventDefault()
    if (!epForm.goal.trim() || !epForm.resolution.trim()) return
    const ok = await onLogEpisode({
      project: epForm.project || projects[0],
      goal: epForm.goal.trim(),
      failures: epForm.failures.split(/[,;\n]/).map(s => s.trim()).filter(Boolean),
      resolution: epForm.resolution.trim(),
      files: epForm.files.split(',').map(s => s.trim()).filter(Boolean),
    })
    if (ok) setEpForm(f => ({ ...f, goal: '', failures: '', resolution: '', files: '' }))
  }

  const submitFact = async e => {
    e.preventDefault()
    if (!factForm.subject.trim() || !factForm.predicate.trim() || !factForm.object.trim()) return
    const ok = await onAssertFact({
      project: factForm.project || projects[0],
      subject: factForm.subject.trim(),
      predicate: factForm.predicate.trim(),
      object: factForm.object.trim(),
      ...(factForm.evidence.trim() ? { evidence: factForm.evidence.trim() } : {}),
    })
    if (ok) setFactForm(f => ({ ...f, subject: '', object: '', evidence: '' }))
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Brain className="h-4 w-4 text-blue-500" />
                {t('cogTitle')}
              </CardTitle>
              <CardDescription>{t('cogDesc')}</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {telemetry && (
                <Badge variant="outline" className="font-mono text-[10.5px]">
                  WAL · {telemetry.activeEpisodes} ep · {telemetry.activeTriples} facts
                </Badge>
              )}
              <Button variant="outline" size="sm" disabled={busy} onClick={onLoadCognitive}>
                <RefreshCw className="h-3.5 w-3.5" />
                {t('refresh')}
              </Button>
              <Button size="sm" disabled={busy} onClick={() => onRunConsolidate(true)}>
                <Sparkles className="h-3.5 w-3.5" />
                {t('cogConsolidateBtn')}
              </Button>
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* Tier 1: Self-Editing Core Working Memory Blocks */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">{t('cogCoreTitle')}</CardTitle>
          <CardDescription>{t('cogCoreDesc')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 md:grid-cols-2">
            {blocks.map(b => {
              const val = drafts[b.blockKey] ?? b.content
              const pct = Math.min(100, Math.round((val.length / b.charLimit) * 100))
              const dirty = val !== b.content
              return (
                <div key={b.blockKey} className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-semibold text-foreground">{b.blockKey}</span>
                      <span className="ml-2 text-[11px] text-muted-foreground">{b.label}</span>
                    </div>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      v{b.version} · {val.length}/{b.charLimit}
                    </Badge>
                  </div>
                  <textarea
                    value={val}
                    onChange={e => setDrafts(d => ({ ...d, [b.blockKey]: e.target.value }))}
                    rows={3}
                    placeholder={lang === 'zh' ? '输入常驻工作记忆（如编码偏好、当前任务约束，绝不填密钥）...' : 'Always-on hot context (coding style, active constraints; no secrets)...'}
                    className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <div
                        className={`h-full rounded-full ${pct > 85 ? 'bg-amber-500' : 'bg-blue-500'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={dirty ? 'default' : 'outline'}
                      className="h-6 px-2 text-[11px]"
                      disabled={busy || !dirty}
                      onClick={() => onSaveCoreBlock(b.blockKey, val)}
                    >
                      <Save className="h-3 w-3" />
                      {lang === 'zh' ? '保存' : 'Save'}
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {/* Tier 2: Episodic Memory Stream (Trial-and-Error + Ebbinghaus Activation) */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Flame className="h-4 w-4 text-amber-500" />
            {t('cogEpisodesTitle')} ({episodes.length})
          </CardTitle>
          <CardDescription>{t('cogEpisodesDesc')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={submitEpisode} className="grid gap-2 rounded-lg border border-border/80 bg-muted/20 p-3 sm:grid-cols-2">
            <Select value={epForm.project || projects[0]} onValueChange={v => setEpForm(f => ({ ...f, project: v }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {projects.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input
              value={epForm.files}
              onChange={e => setEpForm(f => ({ ...f, files: e.target.value }))}
              placeholder={lang === 'zh' ? '关联文件定位（如 src/Pool.java:18）' : 'Touched file:line (e.g. src/Pool.java:18)'}
              className="font-mono text-xs"
            />
            <Input
              value={epForm.goal}
              onChange={e => setEpForm(f => ({ ...f, goal: e.target.value }))}
              placeholder={lang === 'zh' ? '任务目标 / 排障背景（必填）' : 'Debugging goal / task (required)'}
              className="text-xs"
            />
            <Input
              value={epForm.failures}
              onChange={e => setEpForm(f => ({ ...f, failures: e.target.value }))}
              placeholder={lang === 'zh' ? '走过的弯路 / 失败尝试（逗号分隔）' : 'Failed attempts to avoid (comma-separated)'}
              className="text-xs"
            />
            <Input
              value={epForm.resolution}
              onChange={e => setEpForm(f => ({ ...f, resolution: e.target.value }))}
              placeholder={lang === 'zh' ? '最终解法与关键收获（必填）' : 'Final working resolution (required)'}
              className="text-xs sm:col-span-2"
            />
            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" size="sm" variant="outline" disabled={busy || !epForm.goal.trim() || !epForm.resolution.trim()}>
                <Plus className="h-3.5 w-3.5" />
                {t('cogLogEpisodeBtn')}
              </Button>
            </div>
          </form>

          {episodes.length === 0 ? (
            <div className="py-4 text-center text-xs text-muted-foreground">{t('cogEpisodesEmpty')}</div>
          ) : (
            <div className="space-y-2">
              {episodes.map(ep => {
                const actPct = Math.min(100, Math.round(ep.activation * 100))
                return (
                  <div key={ep.episodeId} className="rounded-lg border border-border p-3 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary" className="font-mono text-[10px]">{ep.project}</Badge>
                        <span className="font-medium text-foreground">{ep.goal}</span>
                        <Badge variant={ep.archived ? 'outline' : 'success'} className="text-[10px]">
                          {ep.archived ? (lang === 'zh' ? '已衰减归档' : 'Archived') : ep.outcome}
                        </Badge>
                        {ep.promotedMemoryId && (
                          <Badge variant="info" className="font-mono text-[10px]">→ {ep.promotedMemoryId}</Badge>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        act {(ep.activation * 100).toFixed(0)}% · hits {ep.recallCount} · half-life {ep.stabilityDays}d
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                      <div className={`h-full rounded-full ${ep.archived ? 'bg-muted-foreground/40' : 'bg-emerald-500'}`} style={{ width: `${actPct}%` }} />
                    </div>
                    <div className="text-foreground/90">
                      <span className="font-medium text-emerald-600 dark:text-emerald-400">{lang === 'zh' ? '解法：' : 'Fix: '}</span>
                      {ep.resolution}
                    </div>
                    {ep.failures.length > 0 && (
                      <div className="text-amber-700 dark:text-amber-300">
                        <span className="font-medium">{lang === 'zh' ? '避坑：' : 'Avoid: '}</span>
                        {ep.failures.join(' · ')}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Tier 3: Bi-Temporal Semantic Fact Triples */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <GitCommitHorizontal className="h-4 w-4 text-purple-500" />
            {t('cogTriplesTitle')} ({triples.filter(x => !x.validTo).length} active)
          </CardTitle>
          <CardDescription>{t('cogTriplesDesc')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={submitFact} className="grid gap-2 rounded-lg border border-border/80 bg-muted/20 p-3 sm:grid-cols-5">
            <Input
              value={factForm.subject}
              onChange={e => setFactForm(f => ({ ...f, subject: e.target.value }))}
              placeholder={lang === 'zh' ? '主体 (如 payment-service)' : 'Subject (payment-service)'}
              className="font-mono text-xs"
            />
            <Input
              value={factForm.predicate}
              onChange={e => setFactForm(f => ({ ...f, predicate: e.target.value }))}
              placeholder={lang === 'zh' ? '关系 (uses_cache)' : 'Predicate (uses_cache)'}
              className="font-mono text-xs"
            />
            <Input
              value={factForm.object}
              onChange={e => setFactForm(f => ({ ...f, object: e.target.value }))}
              placeholder={lang === 'zh' ? '客体 (Valkey)' : 'Object (Valkey)'}
              className="font-mono text-xs"
            />
            <Input
              value={factForm.evidence}
              onChange={e => setFactForm(f => ({ ...f, evidence: e.target.value }))}
              placeholder={lang === 'zh' ? '可选源码定位' : 'Optional file:line'}
              className="font-mono text-xs"
            />
            <Button type="submit" size="sm" variant="outline" disabled={busy || !factForm.subject.trim() || !factForm.object.trim()}>
              <Plus className="h-3.5 w-3.5" />
              {t('cogAssertFactBtn')}
            </Button>
          </form>

          {triples.length === 0 ? (
            <div className="py-4 text-center text-xs text-muted-foreground">{t('cogTriplesEmpty')}</div>
          ) : (
            <div className="space-y-1.5">
              {triples.map(tr => {
                const superseded = Boolean(tr.validTo)
                return (
                  <div
                    key={tr.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs font-mono ${
                      superseded ? 'border-border/50 bg-muted/20 text-muted-foreground line-through' : 'border-border bg-card text-foreground'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" className="text-[10px]">{tr.project}</Badge>
                      <span className="font-semibold">{tr.subject}</span>
                      <span className="text-purple-500">—({tr.predicate})→</span>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">{tr.object}</span>
                    </div>
                    <div className="flex items-center gap-2 text-[10.5px]">
                      {tr.evidence && <span className="text-muted-foreground">{tr.evidence}</span>}
                      <Badge variant={superseded ? 'outline' : 'success'} className="text-[10px]">
                        {superseded ? `superseded #${tr.supersededBy}` : `active · ${Math.round(tr.confidence * 100)}%`}
                      </Badge>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
