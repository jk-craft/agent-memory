import React, { useMemo, useState } from 'react'
import { Check, Clock, Pencil, Undo2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { FieldCell, defaultExpiry } from '@/components/MemoryPrimitives'

export function ReviewTab({
  t,
  busy,
  projects,
  reviewFilter,
  setReviewFilter,
  projectFilter,
  setProjectFilter,
  filteredProposals,
  activeById,
  reviewInputs,
  setReviewInputs,
  onReview,
  onBatchReview,
  onOpenRevise,
}) {
  const [selectedIds, setSelectedIds] = useState(new Set())
  const actionableList = useMemo(
    () => filteredProposals.filter(p => ['pending', 'deferred'].includes(p.status)),
    [filteredProposals],
  )
  const selectedProposals = useMemo(
    () => actionableList.filter(p => selectedIds.has(p.proposalId)),
    [actionableList, selectedIds],
  )
  const toggleSelect = id => setSelectedIds(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const toggleAll = () => {
    if (selectedProposals.length === actionableList.length) setSelectedIds(new Set())
    else setSelectedIds(new Set(actionableList.map(p => p.proposalId)))
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-1">
          {[['open', t('fOpen')], ['pending', t('fPending')], ['deferred', t('fDeferred')], ['history', t('fHistory')]].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setReviewFilter(key)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                reviewFilter === key ? 'bg-secondary text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actionableList.length >= 2 && onBatchReview && (
            <div className="flex items-center gap-1.5">
              <Button type="button" variant="outline" size="sm" onClick={toggleAll}>
                {t('batchSelectAll')} ({selectedProposals.length}/{actionableList.length})
              </Button>
              {selectedProposals.length > 0 && (
                <>
                  <Button
                    type="button"
                    variant="success"
                    size="sm"
                    disabled={busy}
                    onClick={async () => { await onBatchReview(selectedProposals, 'accept'); setSelectedIds(new Set()) }}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {t('batchAccept')} ({selectedProposals.length})
                  </Button>
                  <Button
                    type="button"
                    variant="destructive-outline"
                    size="sm"
                    disabled={busy}
                    onClick={async () => { await onBatchReview(selectedProposals, 'reject'); setSelectedIds(new Set()) }}
                  >
                    <X className="h-3.5 w-3.5" />
                    {t('batchReject')}
                  </Button>
                </>
              )}
            </div>
          )}
          <div className="w-40">
            <Select value={projectFilter} onValueChange={setProjectFilter}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('allProjects')}</SelectItem>
                {projects.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {filteredProposals.length === 0 ? (
        <Card className="p-10 text-center text-xs text-muted-foreground">{t('emptyQueue')}</Card>
      ) : (
        <div className="space-y-3">
          {filteredProposals.map(p => {
            const actionable = ['pending', 'deferred', 'stale'].includes(p.status)
            const statusVariant = p.status === 'accepted' ? 'success' : ['rejected', 'withdrawn'].includes(p.status) ? 'destructive' : 'warning'
            const prev = activeById.get(p.memoryId)
            const diffFields = actionable && prev
              ? ['condition', 'finding', 'exception', 'evidence'].filter(f => prev[f] !== p.entry[f])
              : []
            const inp = reviewInputs[p.proposalId] || { evidence: p.entry.evidence, expiresOn: defaultExpiry() }

            return (
              <Card key={p.proposalId} className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/25 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {['pending', 'deferred'].includes(p.status) && onBatchReview && (
                      <input
                        type="checkbox"
                        checked={selectedIds.has(p.proposalId)}
                        onChange={() => toggleSelect(p.proposalId)}
                        className="h-3.5 w-3.5 accent-foreground cursor-pointer"
                      />
                    )}
                    <span className="font-mono text-xs font-semibold">{p.memoryId}</span>
                    <Badge variant="info">{p.entry.kind}</Badge>
                    <Badge variant="outline">base rev {p.baseRevision}</Badge>
                  </div>
                  <Badge variant={statusVariant}>
                    <Clock className="h-3 w-3" />
                    {p.status} · {p.day}
                  </Badge>
                </div>

                <div className="p-4 space-y-3">
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <FieldCell label={t('condition')} value={p.entry.condition} />
                    <FieldCell label={t('finding')} value={p.entry.finding} />
                    <FieldCell label={t('exception')} value={p.entry.exception} />
                    <FieldCell label={t('evidence')} value={p.entry.evidence} mono />
                  </div>

                  {diffFields.length > 0 && (
                    <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1.5">
                      <div className="text-[11px] font-medium text-muted-foreground">
                        {t('diffTitle')} (rev {prev.revision})
                      </div>
                      {diffFields.map(f => (
                        <div key={f} className="space-y-0.5 text-xs">
                          <div className="font-mono text-[10.5px] text-muted-foreground">{f}</div>
                          <div className="rounded bg-red-500/10 px-2 py-1 text-red-600 dark:text-red-400 line-through">− {prev[f]}</div>
                          <div className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-700 dark:text-emerald-400">+ {p.entry[f]}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {actionable && (
                    <>
                      <Separator />
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex flex-1 flex-wrap items-center gap-2">
                          <Input
                            value={inp.evidence}
                            onChange={e => setReviewInputs(m => ({ ...m, [p.proposalId]: { ...inp, evidence: e.target.value } }))}
                            className="min-w-[180px] flex-1 font-mono"
                            placeholder="verifiedEvidence"
                          />
                          <Input
                            type="date"
                            value={inp.expiresOn}
                            onChange={e => setReviewInputs(m => ({ ...m, [p.proposalId]: { ...inp, expiresOn: e.target.value } }))}
                            className="w-[138px] shrink-0"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {p.status !== 'stale' && (
                            <Button variant="success" size="sm" disabled={busy} onClick={() => onReview(p, 'accept')}>
                              <Check className="h-3.5 w-3.5" />
                              {t('accept')}
                            </Button>
                          )}
                          <Button variant="outline" size="sm" disabled={busy} onClick={() => onOpenRevise(p)}>
                            <Pencil className="h-3.5 w-3.5" />
                            {t('revise')}
                          </Button>
                          <Button variant="outline" size="sm" disabled={busy} onClick={() => onReview(p, 'defer')}>
                            {t('defer')}
                          </Button>
                          <Button variant="destructive-outline" size="sm" disabled={busy} onClick={() => onReview(p, 'reject')}>
                            <X className="h-3.5 w-3.5" />
                            {t('reject')}
                          </Button>
                        </div>
                      </div>
                    </>
                  )}

                  {p.status === 'accepted' && (
                    <>
                      <Separator />
                      <div className="flex justify-end">
                        <Button variant="destructive-outline" size="sm" disabled={busy} onClick={() => onReview(p, 'withdraw')}>
                          <Undo2 className="h-3.5 w-3.5" />
                          {t('withdraw')}
                        </Button>
                      </div>
                    </>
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
