import React from 'react'
import { AlertCircle, FileCode2, RefreshCw, Search, Undo2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FieldCell, HighlightText } from '@/components/MemoryPrimitives'

export function MemoriesTab({
  t,
  lang,
  busy,
  projects,
  proposals,
  acceptedProposalIds,
  recallProject,
  recallQuery,
  setRecallQuery,
  recallResults,
  setRecallResults,
  searchInputRef,
  quickQueries,
  displayedMemories,
  activeDrift,
  driftById,
  driftRepoPath,
  setDriftRepoPath,
  driftOnly,
  setDriftOnly,
  onRecall,
  onRecallProjectChange,
  onQuickRecall,
  onResetRecall,
  onCheckDrift,
  onReanchor,
  onRenew,
  onWithdraw,
}) {
  return (
    <div className="space-y-4">
      <Card className="p-3 space-y-2.5">
        <form onSubmit={onRecall} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="sm:w-44">
            <Select value={recallProject} onValueChange={onRecallProjectChange}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('allProjects')}</SelectItem>
                {projects.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              value={recallQuery}
              onChange={e => {
                const val = e.target.value
                setRecallQuery(val)
                if (!val.trim()) setRecallResults(null)
              }}
              placeholder={t('searchPlaceholder')}
              className="pl-8 pr-8"
            />
            {recallQuery && (
              <button
                type="button"
                onClick={() => { setRecallQuery(''); setRecallResults(null); searchInputRef.current?.focus() }}
                className="absolute right-2 top-1.5 rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                title={t('clearBtn')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <Button type="submit" disabled={busy}>{t('searchBtn')}</Button>
            {(recallResults || recallQuery || recallProject !== 'all') && (
              <Button type="button" variant="outline" onClick={onResetRecall}>
                {t('clearBtn')}
              </Button>
            )}
          </div>
        </form>

        {quickQueries.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] text-muted-foreground">{t('quickTry')}:</span>
            {quickQueries.map(q => (
              <button
                key={q}
                type="button"
                onClick={() => onQuickRecall(q)}
                className="rounded-md border border-border/80 bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground/30 hover:bg-secondary hover:text-foreground cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        )}
      </Card>

      {activeDrift && (
        <Card className="p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <FileCode2 className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="font-medium text-foreground">{t('driftTitle')}</span>
              <Badge variant="success" className="text-[10.5px]">
                {t('driftVerified')}: {activeDrift.summary.verified}
              </Badge>
              {activeDrift.summary.shifted > 0 && (
                <Badge variant="warning" className="text-[10.5px]">
                  {t('driftShifted')}: {activeDrift.summary.shifted}
                </Badge>
              )}
              {activeDrift.summary.outOfRange > 0 && (
                <Badge variant="destructive" className="text-[10.5px]">
                  {t('driftOutOfRange')}: {activeDrift.summary.outOfRange}
                </Badge>
              )}
              {activeDrift.summary.missing > 0 && (
                <Badge variant="destructive" className="text-[10.5px]">
                  {t('driftMissing')}: {activeDrift.summary.missing}
                </Badge>
              )}
              {activeDrift.summary.expiringSoon > 0 && (
                <Badge variant="warning" className="text-[10.5px]">
                  {t('driftExpiring')}: {activeDrift.summary.expiringSoon}
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Input
                value={driftRepoPath}
                onChange={e => setDriftRepoPath(e.target.value)}
                placeholder={t('driftRepoPlaceholder')}
                className="h-7 w-56 font-mono text-[11px]"
              />
              <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" disabled={busy} onClick={onCheckDrift}>
                <RefreshCw className="h-3 w-3" />
                {t('driftCheckBtn')}
              </Button>
              {activeDrift.summary.driftedTotal > 0 && (
                <Button
                  type="button"
                  variant={driftOnly ? 'default' : 'outline'}
                  size="sm"
                  className="h-7 text-[11px]"
                  onClick={() => setDriftOnly(v => !v)}
                >
                  {t('driftOnly')} ({activeDrift.summary.driftedTotal})
                </Button>
              )}
            </div>
          </div>
        </Card>
      )}

      {recallResults && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={recallResults.status === 'HIT' ? 'success' : 'secondary'}>{recallResults.status}</Badge>
            <span>
              {lang === 'zh' ? `命中 ${recallResults.total} 条` : `${recallResults.total} hits`}
              {' · '}
              {t('scopeLabel')}: <code className="font-mono text-foreground">{(recallResults.searchedProjects || [recallProject]).join(', ')}</code>
              {' · '}
              mode <code className="font-mono text-foreground">{recallResults.mode}</code>
            </span>
          </div>
          {recallResults.status === 'MISS' && recallProject !== 'all' && projects.length > 1 && (
            <Button type="button" variant="outline" size="sm" className="h-6 text-[11px]" onClick={() => onRecallProjectChange('all')}>
              {t('retryAllProjects')}
            </Button>
          )}
        </div>
      )}

      {displayedMemories.length === 0 ? (
        <Card className="p-10 text-center space-y-2.5">
          <div className="text-sm font-medium text-foreground">
            {recallResults ? t('noMemoriesMiss') : t('noMemoriesActive')}
          </div>
          {recallResults && (
            <div className="mx-auto max-w-lg text-xs text-muted-foreground">
              {t('missHintLexical')}
            </div>
          )}
          {recallResults && recallProject !== 'all' && projects.length > 1 && (
            <div className="pt-1">
              <Button type="button" variant="outline" size="sm" onClick={() => onRecallProjectChange('all')}>
                {t('retryAllProjects')}
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <div className="space-y-3">
          {displayedMemories.map(m => {
            const canWithdraw = acceptedProposalIds.has(m.proposalId)
            const propObj = canWithdraw ? proposals.find(p => p.proposalId === m.proposalId) : null
            const uiMatch = m.uiMatch
            const matchedFieldSet = new Set(uiMatch?.matchedFields || [])
            const matchedTerms = uiMatch?.matchedTerms || []
            const sourceLabels = t('sourceLabels')
            const fieldLabels = t('fieldLabels')
            const readableSources = (m.match?.sources || []).map(s => sourceLabels[s] || s)
            const driftItem = driftById.get(m.memoryId)
            const driftBadge = driftItem ? (
              driftItem.status === 'verified'
                ? { variant: 'success', text: t('driftVerified') }
                : driftItem.status === 'shifted'
                  ? { variant: 'warning', text: driftItem.suggestedLine ? `${t('driftShifted')} → L${driftItem.suggestedLine}` : t('driftShifted') }
                  : driftItem.status === 'out_of_range'
                    ? { variant: 'destructive', text: t('driftOutOfRange') }
                    : { variant: 'destructive', text: t('driftMissing') }
            ) : null

            return (
              <Card key={m.memoryId} className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/25 px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary" className="font-mono text-[10.5px]">{m.project}</Badge>
                    <span className="font-mono text-xs font-semibold">
                      <HighlightText text={m.topic} terms={matchedFieldSet.has('topic') ? matchedTerms : []} />
                    </span>
                    <Badge variant="info">{m.kind}</Badge>
                    <Badge variant="outline">rev {m.revision}</Badge>
                    {driftBadge && (
                      <Badge variant={driftBadge.variant} className="text-[10.5px]">{driftBadge.text}</Badge>
                    )}
                    {driftItem?.anchor?.symbolPath && (
                      <Badge variant="outline" className="font-mono text-[10px]">AST: {driftItem.anchor.symbolPath}</Badge>
                    )}
                    {driftItem?.expiringSoon && (
                      <Badge variant="warning" className="text-[10.5px]">
                        {t('driftExpiring')} ({driftItem.daysUntilExpiry}d)
                      </Badge>
                    )}
                    {m.match && (
                      <Badge variant="success">
                        {readableSources.join(' + ')}
                        {uiMatch?.strength !== undefined ? ` · ${t('strength')} ${uiMatch.strength}%` : ''}
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">expires {m.expiresOn}</Badge>
                    {driftItem?.expiringSoon && driftItem?.status === 'verified' && onRenew && (
                      <Button variant="outline" size="sm" disabled={busy} onClick={() => onRenew(m.memoryId)}>
                        {t('renewBtn')}
                      </Button>
                    )}
                    {propObj && (
                      <Button variant="destructive-outline" size="sm" disabled={busy} onClick={() => onWithdraw(propObj)}>
                        <Undo2 className="h-3 w-3" />
                        {t('withdraw')}
                      </Button>
                    )}
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  {driftItem && driftItem.status !== 'verified' && (() => {
                    const driftReasonText = lang === 'zh'
                      ? driftItem.reason
                      : (driftItem.reasonEn || (driftItem.status === 'missing'
                        ? 'Evidence file not found (may have been renamed or deleted).'
                        : driftItem.status === 'out_of_range'
                          ? (driftItem.suggestedLine
                            ? `Cited line L${driftItem.citedLine} exceeds file length (${driftItem.totalLines} lines); anchor found at L${driftItem.suggestedLine}.`
                            : `Cited line L${driftItem.citedLine} exceeds file length (${driftItem.totalLines} lines).`)
                          : (driftItem.suggestedLine && driftItem.matchedSymbols?.length
                            ? `Anchor symbol (${driftItem.matchedSymbols.join(', ')}) not found near L${driftItem.citedLine} (±10 lines); detected at L${driftItem.suggestedLine}.`
                            : 'Evidence anchor may have shifted; please re-verify the latest source location.')))
                    const targetEv = driftItem.suggestedEvidence || (driftItem.suggestedLine ? `${m.evidence.split(':')[0]}:${driftItem.suggestedLine}` : null)
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/35 bg-amber-500/[0.08] px-3 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                        <span className="flex items-center gap-1.5">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>{driftReasonText}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          {driftItem.suggestedLine && (
                            <span className="font-mono font-medium">
                              {lang === 'zh' ? `${t('driftSuggested')} ${driftItem.suggestedLine} 行` : `${t('driftSuggested')}: L${driftItem.suggestedLine}`}
                            </span>
                          )}
                          {targetEv && onReanchor && (
                            <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[10.5px]" disabled={busy} onClick={() => onReanchor(m.memoryId, targetEv)}>
                              {t('reanchorBtn')} → {targetEv.split(':').pop()}
                            </Button>
                          )}
                        </span>
                      </div>
                    )
                  })()}
                  {uiMatch && (uiMatch.matchedFields.length > 0 || matchedTerms.length > 0) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                      {uiMatch.matchedFields.length > 0 && (
                        <span>
                          <span className="opacity-75">{t('matchedFields')}: </span>
                          {uiMatch.matchedFields.map(f => fieldLabels[f] || f).join(lang === 'zh' ? '、' : ', ')}
                        </span>
                      )}
                      {matchedTerms.length > 0 && (
                        <span>
                          <span className="opacity-75">{t('matchedTerms')}: </span>
                          <span className="font-mono font-medium">{matchedTerms.join(', ')}</span>
                        </span>
                      )}
                    </div>
                  )}

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <FieldCell label={t('condition')} value={m.condition} highlight={matchedFieldSet.has('condition')} terms={matchedTerms} />
                    <FieldCell label={t('finding')} value={m.finding} highlight={matchedFieldSet.has('finding')} terms={matchedTerms} />
                    <FieldCell label={t('exception')} value={m.exception} highlight={matchedFieldSet.has('exception')} terms={matchedTerms} />
                    <FieldCell label={t('evidence')} value={m.evidence} mono highlight={matchedFieldSet.has('evidence')} terms={matchedTerms} />
                  </div>

                  {((m.aliases && m.aliases.length > 0) || (m.sources && m.sources.length > 0)) && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] text-muted-foreground">
                      {m.aliases && m.aliases.length > 0 && (
                        <>
                          <span>{t('aliases')}:</span>
                          {m.aliases.map(alias => (
                            <Badge
                              key={alias}
                              variant={matchedFieldSet.has('aliases') && matchedTerms.some(term => alias.toLowerCase().includes(term.toLowerCase())) ? 'success' : 'outline'}
                              className="font-mono text-[10.5px]"
                            >
                              {alias}
                            </Badge>
                          ))}
                        </>
                      )}
                      {m.sources && m.sources.length > 0 && (
                        <div className="ml-auto flex flex-wrap items-center gap-1.5">
                          {m.sources.map((s, idx) => (
                            <Badge key={idx} variant="secondary" className="font-mono text-[10px]">
                              {s.type}{s.ref ? `:${s.ref}` : ''} · {s.supports}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
