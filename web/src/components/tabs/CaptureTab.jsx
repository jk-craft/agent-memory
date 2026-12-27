import React from 'react'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'

export function CaptureTab({ t, busy, projects, capForm, setCapForm, capCheckMsg, onCapture }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('tabs').capture}</CardTitle>
        <CardDescription>{t('captureDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">{t('projectLabel')}</label>
            <Select value={capForm.project} onValueChange={v => setCapForm(f => ({ ...f, project: v }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {projects.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">{t('topicLabel')}</label>
            <Input value={capForm.topic} onChange={e => setCapForm(f => ({ ...f, topic: e.target.value }))} placeholder="cache-lease" />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">{t('kindLabel')}</label>
            <Select value={capForm.kind} onValueChange={v => setCapForm(f => ({ ...f, kind: v }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="rule">rule</SelectItem>
                <SelectItem value="diagnostic">diagnostic</SelectItem>
                <SelectItem value="procedure">procedure</SelectItem>
                <SelectItem value="decision">decision</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{t('condition')}</span>
              <span className="tabular-nums">{capForm.condition.length}/160</span>
            </div>
            <Input maxLength={160} value={capForm.condition} onChange={e => setCapForm(f => ({ ...f, condition: e.target.value }))} />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">{t('evidence')} (file:line)</label>
            <Input value={capForm.evidence} onChange={e => setCapForm(f => ({ ...f, evidence: e.target.value }))} placeholder="src/CacheService.java:42" className="font-mono" />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{t('finding')}</span>
            <span className="tabular-nums">{capForm.finding.length}/160</span>
          </div>
          <Textarea maxLength={160} value={capForm.finding} onChange={e => setCapForm(f => ({ ...f, finding: e.target.value }))} />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{t('exception')}</span>
              <span className="tabular-nums">{capForm.exception.length}/160</span>
            </div>
            <Input maxLength={160} value={capForm.exception} onChange={e => setCapForm(f => ({ ...f, exception: e.target.value }))} />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">{t('aliasesInputLabel')}</label>
            <Input value={capForm.aliases} onChange={e => setCapForm(f => ({ ...f, aliases: e.target.value }))} placeholder="cacheGuard, 缓存租约" />
          </div>
        </div>

        {capForm.kind === 'decision' && (
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">{t('intentDocLabel')}</label>
            <Input value={capForm.intentDoc} onChange={e => setCapForm(f => ({ ...f, intentDoc: e.target.value }))} placeholder="docs/ADR.md:12" className="font-mono" />
          </div>
        )}

        {capCheckMsg && (
          <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
            capCheckMsg.ok
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
              : 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'
          }`}>
            {capCheckMsg.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
            {capCheckMsg.text}
          </div>
        )}

        <Separator />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => onCapture(true)}>{t('precheck')}</Button>
          <Button disabled={busy} onClick={() => onCapture(false)}>{t('submitCap')}</Button>
        </div>
      </CardContent>
    </Card>
  )
}
