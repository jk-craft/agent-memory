import React from 'react'
import { AlertCircle, CheckCircle2, FileCode2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function ReviseDialog({
  t,
  busy,
  reviseTarget,
  reviseForm,
  reviseCheckMsg,
  setReviseTarget,
  setReviseForm,
  onPrecheck,
  onSubmit,
}) {
  return (
    <Dialog open={Boolean(reviseTarget)} onOpenChange={open => { if (!open) setReviseTarget(null) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileCode2 className="h-4 w-4" />
            {t('reviseTitle')}
            {reviseTarget && <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{reviseTarget.memoryId}</code>}
          </DialogTitle>
          <DialogDescription>{t('reviseDesc')}</DialogDescription>
        </DialogHeader>

        {reviseForm && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">Kind</label>
                <Select value={reviseForm.kind} onValueChange={v => setReviseForm(f => ({ ...f, kind: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="rule">rule</SelectItem>
                    <SelectItem value="diagnostic">diagnostic</SelectItem>
                    <SelectItem value="procedure">procedure</SelectItem>
                    <SelectItem value="decision">decision</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">{t('evidence')}</label>
                <Input value={reviseForm.evidence} onChange={e => setReviseForm(f => ({ ...f, evidence: e.target.value }))} className="font-mono" />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">{t('condition')}</label>
              <Input maxLength={160} value={reviseForm.condition} onChange={e => setReviseForm(f => ({ ...f, condition: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">{t('finding')}</label>
              <Textarea maxLength={160} value={reviseForm.finding} onChange={e => setReviseForm(f => ({ ...f, finding: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">{t('exception')}</label>
              <Input maxLength={160} value={reviseForm.exception} onChange={e => setReviseForm(f => ({ ...f, exception: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">Aliases (comma-separated)</label>
              <Input value={reviseForm.aliases} onChange={e => setReviseForm(f => ({ ...f, aliases: e.target.value }))} />
            </div>

            {reviseCheckMsg && (
              <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                reviseCheckMsg.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'
              }`}>
                {reviseCheckMsg.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
                {reviseCheckMsg.text}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onPrecheck}>{t('precheck')}</Button>
          <Button variant="ghost" onClick={() => setReviseTarget(null)}>{t('cancel')}</Button>
          <Button onClick={onSubmit} disabled={busy}>{t('submitRevise')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
