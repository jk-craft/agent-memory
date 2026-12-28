import React from 'react'
import { Clock, Play, Plus, RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { CopyButton, FieldCell } from '@/components/MemoryPrimitives'

export function SetupTab({
  t,
  busy,
  state,
  newProjectName,
  setNewProjectName,
  npxRepo,
  setNpxRepo,
  npxJson,
  onAddProject,
  onRemoveProject,
  onRunDoctor,
  onRunSchedule,
  showToast,
}) {
  const sched = state.schedule
  const schedInstallCmd = `npx -y ${npxRepo} schedule install --time 21:00 --notify`
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle>{t('workspaceTitle')}</CardTitle>
              <CardDescription>{t('workspaceDesc')}</CardDescription>
            </div>
            <Badge variant="outline" className="shrink-0 font-mono text-[10.5px]">
              {state.instance.scope} / {state.instance.agentId}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="text-xs text-muted-foreground">
            workDir: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground break-all">{state.instance.workDir}</code>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {state.instance.projects.map(proj => (
              <div key={proj} className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs font-mono">
                <span>{proj}</span>
                {state.instance.projects.length > 1 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRemoveProject(proj)}
                    className="text-muted-foreground hover:text-destructive cursor-pointer"
                    title={`Remove ${proj}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
          <form onSubmit={onAddProject} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              value={newProjectName}
              onChange={e => setNewProjectName(e.target.value)}
              placeholder={t('addProjectPlaceholder')}
              className="sm:max-w-xs font-mono"
            />
            <Button type="submit" size="sm" variant="outline" disabled={busy || !newProjectName.trim()}>
              <Plus className="h-3.5 w-3.5" />
              {t('addProjectBtn')}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>{t('snippetsTitle')}</CardTitle>
          <CardDescription>{t('snippetsDesc')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 min-w-0">
          <div className="grid gap-3 md:grid-cols-2">
            {[
              ['Claude Code (CLI)', state.snippets.claudeCli],
              ['OpenAI Codex (~/.codex/config.toml)', state.snippets.codexToml],
              ['Antigravity (~/.gemini/config/mcp_config.json) / Cursor', state.snippets.claudeJson],
              ['Claude Code Two-Way Hooks: Recall + Auto-Capture Stop (~/.claude/settings.json)', state.snippets.claudeHookTwoWay || state.snippets.claudeHook],
              [t('streamableHttpTitle'), `AGENT_MEMORY_MCP_TOKEN=<secret> npx -y ${npxRepo} mcp --http --port 3457\n# Endpoint: http://127.0.0.1:3457/mcp (Spec 2025-06-18)`],
              [t('prGuardTitle'), `- uses: jk-craft/agent-memory/.github/actions/drift-guard@main\n  with:\n    shared-dir: .agent-memory-shared\n    fail-on-drift: 'true'`],
            ].map(([label, code]) => (
              <div key={label} className="min-w-0 rounded-lg border border-border bg-muted/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[11px] font-medium text-muted-foreground">{label}</span>
                  <CopyButton text={code} label={t('copy')} copiedLabel={t('copied')} onToast={showToast} />
                </div>
                <pre className="mt-2 max-h-40 max-w-full overflow-x-auto overflow-y-auto rounded-md bg-background p-2.5 font-mono text-[11px] leading-relaxed">{code}</pre>
              </div>
            ))}
          </div>

          <div className="min-w-0 rounded-lg border border-border bg-muted/30 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted-foreground">{t('npxConfigTitle')}</span>
              <CopyButton text={npxJson} label={t('copy')} copiedLabel={t('copied')} onToast={showToast} />
            </div>
            <Input
              value={npxRepo}
              onChange={e => { setNpxRepo(e.target.value); localStorage.setItem('am_npx_repo', e.target.value) }}
              className="font-mono"
            />
            <pre className="max-w-full overflow-x-auto rounded-md bg-background p-2.5 font-mono text-[11px] leading-relaxed">{npxJson}</pre>
          </div>
        </CardContent>
      </Card>

      {sched && (
        <Card className="overflow-hidden">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Clock className="h-4 w-4" />
                  {t('scheduleTitle')}
                </CardTitle>
                <CardDescription>{t('scheduleDesc')}</CardDescription>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" disabled={busy} onClick={onRunSchedule}>
                  <Play className="h-3 w-3" />
                  {t('scheduleRunBtn')}
                </Button>
                <Badge variant={sched.status?.installed ? 'success' : 'outline'}>
                  {sched.status?.installed ? t('scheduleInstalled') : t('scheduleNotInstalled')}
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="secondary" className="font-mono text-[10.5px]">{sched.status?.scheduler}</Badge>
              <span className="font-mono text-[11px]">{sched.status?.label}</span>
              {sched.status?.lastRunAt && <span>· last run {sched.status.lastRunAt.slice(0, 19).replace('T', ' ')}</span>}
            </div>
            <div className="min-w-0 rounded-lg border border-border bg-muted/30 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">{t('scheduleCmdHint')}</span>
                <CopyButton text={schedInstallCmd} label={t('copy')} copiedLabel={t('copied')} onToast={showToast} />
              </div>
              <pre className="max-w-full overflow-x-auto rounded-md bg-background p-2 font-mono text-[11px]">{schedInstallCmd}</pre>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>{t('doctorTitle')}</CardTitle>
              <CardDescription>{t('doctorDesc')}</CardDescription>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" disabled={busy} onClick={onRunDoctor}>
                <RefreshCw className="h-3 w-3" />
                {t('runDoctorBtn')}
              </Button>
              <Badge variant={state.health.ok ? 'success' : 'destructive'} className="whitespace-nowrap">
                {state.health.ok ? t('checksOk') : t('checksIssues')}
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            {[
              ['Node.js', state.health.node],
              ['SQLite', state.health.sqlite],
              ['FTS5', String(state.health.fts5)],
              ['TimeZone', state.timeZone],
              ['Model Preset', state.instance.modelName],
            ].map(([k, v]) => <FieldCell key={k} label={k} value={v} mono />)}
          </div>
          {state.health.issues?.length > 0 && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500">
              {state.health.issues.join(' | ')}
            </div>
          )}
          <div className="grid gap-2.5 sm:grid-cols-3">
            {state.modelPresets.map(m => (
              <div key={m.name} className="rounded-lg border border-border bg-muted/30 p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold">{m.name}</span>
                  <Badge variant="outline">{m.dimensions}d</Badge>
                </div>
                <div className="text-[11px] text-muted-foreground">{m.languages}</div>
                <div className="font-mono text-[10.5px] text-muted-foreground">{m.repo} · {m.pooling}</div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
