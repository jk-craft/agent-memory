import React, { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function defaultExpiry() {
  return new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10)
}

export function CopyButton({ text, label, copiedLabel, onToast }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      onToast(copiedLabel)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      onToast('Clipboard unavailable', 'err')
    }
  }
  return (
    <Button variant="ghost" size="sm" onClick={handleCopy} className="h-6 px-2 text-[11px] text-muted-foreground">
      {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
      {copied ? copiedLabel : label}
    </Button>
  )
}

export function HighlightText({ text, terms = [] }) {
  if (!text || !terms?.length) return text
  const cleaned = [...new Set(terms.map(t => String(t || '').trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
  if (!cleaned.length) return text
  const pattern = new RegExp(`(${cleaned.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  const parts = String(text).split(pattern)
  return parts.map((part, idx) =>
    idx % 2 === 1
      ? <mark key={idx} className="rounded bg-emerald-500/20 px-0.5 text-emerald-700 dark:text-emerald-300 font-medium">{part}</mark>
      : <React.Fragment key={idx}>{part}</React.Fragment>,
  )
}

export function FieldCell({ label, value, mono = false, highlight = false, terms = [] }) {
  return (
    <div className={`rounded-lg border px-3 py-2 transition-colors ${
      highlight ? 'border-emerald-500/40 bg-emerald-500/[0.06]' : 'border-border/70 bg-muted/40'
    }`}>
      <div className="flex items-center justify-between gap-2 text-[10.5px] font-medium uppercase tracking-wider text-muted-foreground">
        <span>{label}</span>
        {highlight && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
      </div>
      <div className={mono ? 'mt-1 font-mono text-xs text-foreground break-all' : 'mt-1 text-xs leading-relaxed text-foreground break-words'}>
        <HighlightText text={value} terms={terms} />
      </div>
    </div>
  )
}
