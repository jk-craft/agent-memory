import React from 'react'
import { Bell, Play, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { CopyButton } from '@/components/MemoryPrimitives'

export function SyncPluginsTab({
  t,
  lang,
  busy,
  state,
  gitDir,
  setGitDir,
  gitProject,
  setGitProject,
  gitStatus,
  gitLastResult,
  connForm,
  setConnForm,
  selectedPluginMeta,
  connectorHealthByName,
  dryRunResult,
  setDryRunResult,
  onRefreshGitStatus,
  onGitExport,
  onGitImport,
  onSelectPlatform,
  onAddConnector,
  onToggleConnector,
  onRemoveConnector,
  onDryRunConnectors,
  showToast,
}) {
  const sharedInfo = gitStatus || state.gitShared
  const envLabels = t('envStatus')
  const exportCmdLines = [
    `export ${connForm.webhookEnv.trim() || selectedPluginMeta?.defaultWebhookEnv || 'AGENT_MEMORY_WEBHOOK'}="${selectedPluginMeta?.urlPattern?.split(' ')[0] || 'https://...'}"`,
    ...(selectedPluginMeta?.supportsSecret && (connForm.secretEnv.trim() || selectedPluginMeta?.defaultSecretEnv)
      ? [`export ${connForm.secretEnv.trim() || selectedPluginMeta?.defaultSecretEnv}="<your-signing-secret>"`]
      : []),
  ].join('\n')

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle>{t('gitTitle')}</CardTitle>
              <CardDescription>{t('gitDesc')}</CardDescription>
            </div>
            <Badge variant="info" className="shrink-0 whitespace-nowrap">{t('gitBadge')}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-4 space-y-1.5">
              <label className="text-xs text-muted-foreground">{t('gitProjectLabel')}</label>
              <Select value={gitProject} onValueChange={setGitProject}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('allProjects')}</SelectItem>
                  {state.instance.projects.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-8 space-y-1.5">
              <label className="text-xs text-muted-foreground">{t('gitDirLabel')}</label>
              <Input
                value={gitDir}
                onChange={e => setGitDir(e.target.value)}
                onBlur={() => onRefreshGitStatus(gitDir)}
                className="font-mono"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={onGitExport} disabled={busy}>{t('gitExport')}</Button>
            <Button variant="outline" onClick={() => onGitImport(false)} disabled={busy}>{t('gitImportPending')}</Button>
            <Button variant="success" onClick={() => onGitImport(true)} disabled={busy}>{t('gitImportApprove')}</Button>
          </div>

          {sharedInfo && (
            <div className="rounded-lg border border-border/80 bg-muted/30 p-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={sharedInfo.exists ? 'success' : 'outline'}>
                    {sharedInfo.exists ? t('gitStatusReady') : t('gitStatusEmpty')}
                  </Badge>
                  <span className="font-mono text-[11px] text-muted-foreground">{sharedInfo.dir}</span>
                  {sharedInfo.exists && (
                    <span className="text-muted-foreground">
                      · {sharedInfo.count} {lang === 'zh' ? '条记忆' : 'memories'}
                      {sharedInfo.hasIndex ? ' · INDEX.md' : ''}
                      {sharedInfo.digest ? ` · sha256:${sharedInfo.digest.slice(0, 10)}` : ''}
                    </span>
                  )}
                </div>
                {gitLastResult && (
                  <Badge variant="secondary" className="font-mono text-[10.5px]">
                    {gitLastResult.kind === 'export'
                      ? `exported ${gitLastResult.count}`
                      : `imported ${gitLastResult.imported} / skipped ${gitLastResult.skipped}`}
                  </Badge>
                )}
              </div>
              {sharedInfo.files?.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-[11px] text-muted-foreground">{t('gitFilesLabel')}:</span>
                  {sharedInfo.files.map(f => (
                    <Badge key={f} variant="outline" className="font-mono text-[10.5px]">{f}</Badge>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>{t('pluginsTitle')}</CardTitle>
              <CardDescription>{t('pluginsDesc')}</CardDescription>
            </div>
            {(state.connectors || []).length > 0 && (
              <Button variant="outline" size="sm" onClick={onDryRunConnectors} disabled={busy}>
                <Play className="h-3 w-3" />
                {t('dryRunBtn')}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {(state.connectors || []).length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {state.connectors.map(c => {
                const h = connectorHealthByName.get(c.name)
                const reason = h?.reason || (c.enabled === false ? 'disabled' : 'ok')
                const statusVariant = reason === 'ok' ? 'success' : reason === 'disabled' ? 'outline' : reason === 'invalid_webhook_url' ? 'destructive' : 'warning'
                return (
                  <div key={c.name} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold">{c.name}</span>
                        <Badge variant="secondary">{c.type}</Badge>
                        <Badge variant={statusVariant} className="text-[10px]">
                          {envLabels[reason] || reason}
                        </Badge>
                      </div>
                      <div className="truncate font-mono text-[11px] text-muted-foreground">
                        {c.webhookEnv}{c.secretEnv ? ` · ${c.secretEnv}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Switch checked={c.enabled !== false} onCheckedChange={val => onToggleConnector(c.name, val)} />
                      <Button variant="ghost" size="icon" onClick={() => onRemoveConnector(c.name)}>
                        <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {dryRunResult && (
            <div className="rounded-lg border border-border bg-muted/25 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium">{t('dryRunPreviewTitle')}</span>
                <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={() => setDryRunResult(null)}>
                  <X className="h-3 w-3" />
                </Button>
              </div>
              <div className="space-y-2">
                {dryRunResult.results.map(item => (
                  <div key={item.name} className="rounded-md border border-border/80 bg-background p-2.5 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold">{item.name}</span>
                      <Badge variant="secondary">{item.type}</Badge>
                      <Badge variant={item.status === 'dry_run' ? 'success' : 'warning'}>{item.status}</Badge>
                      {item.host && <span className="font-mono text-[11px] text-muted-foreground">→ {item.host}</span>}
                      {item.signed !== undefined && (
                        <Badge variant="outline" className="text-[10px]">
                          {item.signed ? (lang === 'zh' ? 'HMAC 已加签' : 'HMAC Signed') : (lang === 'zh' ? 'URL 鉴权' : 'URL Auth')}
                        </Badge>
                      )}
                    </div>
                    {item.payload && (
                      <pre className="max-h-44 overflow-auto rounded bg-muted/40 p-2 font-mono text-[10.5px] leading-relaxed">
                        {JSON.stringify(item.payload, null, 2)}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={onAddConnector} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">{t('platformLabel')}</label>
                <Select value={connForm.type} onValueChange={onSelectPlatform}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="feishu">Feishu / Lark (飞书)</SelectItem>
                    <SelectItem value="wecom">WeCom (企业微信)</SelectItem>
                    <SelectItem value="dingtalk">DingTalk (钉钉)</SelectItem>
                    <SelectItem value="slack">Slack</SelectItem>
                    <SelectItem value="teams">Microsoft Teams</SelectItem>
                    <SelectItem value="discord">Discord</SelectItem>
                    <SelectItem value="webhook">Generic HTTPS Webhook</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">{t('connNameLabel')}</label>
                <Input
                  value={connForm.name}
                  onChange={e => setConnForm(f => ({ ...f, name: e.target.value }))}
                  placeholder={`team-${connForm.type}`}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">{t('webhookEnvLabel')}</label>
                <Input
                  value={connForm.webhookEnv}
                  onChange={e => setConnForm(f => ({ ...f, webhookEnv: e.target.value }))}
                  placeholder={selectedPluginMeta?.defaultWebhookEnv || 'AGENT_MEMORY_WEBHOOK'}
                  className="font-mono"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">{t('secretEnvLabel')}</label>
                <Input
                  value={selectedPluginMeta?.supportsSecret ? connForm.secretEnv : ''}
                  onChange={e => setConnForm(f => ({ ...f, secretEnv: e.target.value }))}
                  placeholder={selectedPluginMeta?.supportsSecret ? (selectedPluginMeta?.defaultSecretEnv || 'SECRET_ENV') : 'N/A'}
                  disabled={!selectedPluginMeta?.supportsSecret}
                  title={!selectedPluginMeta?.supportsSecret ? t('noSecretNeeded') : undefined}
                  className="font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit" disabled={busy}>
                <Bell className="h-3.5 w-3.5" />
                {t('save')}
              </Button>
            </div>
          </form>

          {selectedPluginMeta && (
            <div className="rounded-lg border border-border/80 bg-muted/25 p-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-foreground">{selectedPluginMeta.name}</span>
                  <Badge variant="outline" className="text-[10px]">{selectedPluginMeta.region}</Badge>
                  {(selectedPluginMeta.capabilities || []).map(cap => (
                    <Badge key={cap} variant="secondary" className="font-mono text-[10px]">{cap}</Badge>
                  ))}
                </div>
                {selectedPluginMeta.rateLimit && (
                  <span className="text-[11px] text-muted-foreground">
                    {t('rateLimit')}: <code className="font-mono">{selectedPluginMeta.rateLimit}</code>
                  </span>
                )}
              </div>
              <div className="text-[11.5px] leading-relaxed text-muted-foreground">
                {lang === 'zh' ? selectedPluginMeta.authNote : (selectedPluginMeta.authNoteEn || selectedPluginMeta.authNote)}
              </div>
              {selectedPluginMeta.urlPattern && (
                <div className="font-mono text-[11px] text-foreground/90 break-all">
                  URL: <code className="rounded bg-background px-1.5 py-0.5">{selectedPluginMeta.urlPattern}</code>
                </div>
              )}
              {selectedPluginMeta.type === 'feishu' && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <span>{t('feishuDualNote')}</span>
                  {state.feishuCliEnabled && <Badge variant="success">lark-cli active</Badge>}
                </div>
              )}
              <div className="rounded-md border border-border/70 bg-background p-2 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] text-muted-foreground">{t('runtimeEnvHint')}</span>
                  <CopyButton text={exportCmdLines} label={t('copy')} copiedLabel={t('copied')} onToast={showToast} />
                </div>
                <pre className="overflow-auto font-mono text-[10.5px] leading-relaxed text-foreground/90">{exportCmdLines}</pre>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-muted-foreground">
            <span>{t('supportedPlugins')}:</span>
            {state.plugins.map(p => (
              <button
                key={p.type}
                type="button"
                onClick={() => onSelectPlatform(p.type)}
                className="cursor-pointer"
              >
                <Badge
                  variant={p.enabled ? 'success' : connForm.type === p.type ? 'info' : 'outline'}
                  className="transition-colors hover:border-foreground/40"
                >
                  {p.type}
                </Badge>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
