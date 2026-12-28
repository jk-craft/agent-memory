import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, AlertCircle, Brain, CheckCircle2, Database, GitBranch,
  Inbox, Languages, Moon, Plus, RefreshCw, Search, ShieldCheck,
  Sparkles, Sun, Terminal,
} from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { I18N } from '@/i18n'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { defaultExpiry } from '@/components/MemoryPrimitives'
import { ReviseDialog } from '@/components/ReviseDialog'
import { ReviewTab } from '@/components/tabs/ReviewTab'
import { MemoriesTab } from '@/components/tabs/MemoriesTab'
import { CognitiveTab } from '@/components/tabs/CognitiveTab'
import { CaptureTab } from '@/components/tabs/CaptureTab'
import { SyncPluginsTab } from '@/components/tabs/SyncPluginsTab'
import { SetupTab } from '@/components/tabs/SetupTab'

export default function App() {
  const urlParams = useMemo(() => new URLSearchParams(window.location.search), [])
  const [state, setState] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState(() => {
    const p = new URLSearchParams(window.location.search).get('tab')
    return ['review', 'active', 'cognitive', 'capture', 'sync', 'setup'].includes(p) ? p : 'review'
  })
  const [reviewFilter, setReviewFilter] = useState('open')
  const [projectFilter, setProjectFilter] = useState('all')
  const [lang, setLang] = useState(() => {
    const p = new URLSearchParams(window.location.search).get('lang')
    if (p === 'en' || p === 'zh') return p
    return localStorage.getItem('am_lang') || ((navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en')
  })
  const [theme, setTheme] = useState(() => {
    const p = new URLSearchParams(window.location.search).get('theme')
    if (p === 'light' || p === 'dark') return p
    return localStorage.getItem('am_theme') || 'dark'
  })
  const [toast, setToast] = useState(null)

  const [initForm, setInitForm] = useState({ scope: 'local', projects: 'demo', mode: 'lexical' })
  const [reviewInputs, setReviewInputs] = useState({})
  const [reviseTarget, setReviseTarget] = useState(null)
  const [reviseForm, setReviseForm] = useState(null)
  const [reviseCheckMsg, setReviseCheckMsg] = useState(null)

  const [recallProject, setRecallProject] = useState('all')
  const [recallQuery, setRecallQuery] = useState(() => new URLSearchParams(window.location.search).get('q') || '')
  const [recallResults, setRecallResults] = useState(null)
  const [driftReport, setDriftReport] = useState(null)
  const [driftRepoPath, setDriftRepoPath] = useState('')
  const [driftOnly, setDriftOnly] = useState(false)
  const [cognitive, setCognitive] = useState(null)
  const searchInputRef = useRef(null)

  const [capForm, setCapForm] = useState({
    project: '', topic: '', kind: 'rule', condition: '', finding: '', exception: '', evidence: '', aliases: '', intentDoc: '',
  })
  const [capCheckMsg, setCapCheckMsg] = useState(null)
  const [bootstrapPaths, setBootstrapPaths] = useState('')
  const [bootstrapPreview, setBootstrapPreview] = useState(null)

  const [gitDir, setGitDir] = useState('.agent-memory-shared')
  const [gitProject, setGitProject] = useState('all')
  const [gitStatus, setGitStatus] = useState(null)
  const [gitLastResult, setGitLastResult] = useState(null)
  const [connForm, setConnForm] = useState({
    type: 'feishu',
    name: '',
    webhookEnv: 'AGENT_MEMORY_FEISHU_WEBHOOK',
    secretEnv: 'AGENT_MEMORY_FEISHU_SECRET',
  })
  const [dryRunResult, setDryRunResult] = useState(null)
  const [newProjectName, setNewProjectName] = useState('')
  const [npxRepo, setNpxRepo] = useState(() => localStorage.getItem('am_npx_repo') || 'github:jk-craft/agent-memory')

  const t = useCallback(key => I18N[lang][key], [lang])

  const showToast = useCallback((msg, kind = 'ok') => {
    setToast({ msg, kind, id: Date.now() })
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3800)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('am_theme', theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem('am_lang', lang)
  }, [lang])

  const refresh = useCallback(async () => {
    try {
      const data = await apiFetch('/api/overview')
      setState(data)
      if (data.initialized && data.instance.projects.length) {
        const firstProj = data.instance.projects[0]
        setRecallProject(prev => (prev === 'all' || data.instance.projects.includes(prev) ? prev : 'all'))
        setCapForm(prev => ({ ...prev, project: prev.project && data.instance.projects.includes(prev.project) ? prev.project : firstProj }))
      }
      setReviewInputs(prev => {
        const next = { ...prev }
        for (const p of data.proposals || []) {
          if (p.entry && !next[p.proposalId]) {
            next[p.proposalId] = { evidence: p.entry.evidence, expiresOn: defaultExpiry() }
          }
        }
        return next
      })
    } catch (e) {
      showToast(e.message, 'err')
    } finally {
      setLoading(false)
    }
  }, [showToast])

  useEffect(() => { refresh() }, [refresh])

  useEffect(() => {
    if (!state?.initialized) return
    const initialQ = urlParams.get('q')
    if (initialQ && !recallResults) {
      apiFetch('/api/recall', { project: 'all', query: initialQ.trim() })
        .then(res => { if (res) setRecallResults(res) })
        .catch(() => {})
    }
    if (urlParams.get('drift') === '1' && !driftReport) {
      apiFetch('/api/drift', { project: null, repoPath: null })
        .then(res => { if (res) setDriftReport(res) })
        .catch(() => {})
    }
  }, [urlParams, state?.initialized])

  useEffect(() => {
    const onKey = e => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        e.preventDefault()
        setTab('active')
        setTimeout(() => searchInputRef.current?.focus(), 30)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const openProposals = useMemo(
    () => (state?.proposals || []).filter(p => ['pending', 'deferred', 'stale'].includes(p.status)),
    [state],
  )
  const activeById = useMemo(() => new Map((state?.active || []).map(r => [r.memoryId, r])), [state])
  const acceptedProposalIds = useMemo(
    () => new Set((state?.proposals || []).filter(p => p.status === 'accepted').map(p => p.proposalId)),
    [state],
  )
  const filteredProposals = useMemo(() => {
    return (state?.proposals || []).filter(p => {
      if (p.status === 'isolated') return false
      if (projectFilter !== 'all' && p.entry.project !== projectFilter) return false
      if (reviewFilter === 'open') return ['pending', 'deferred', 'stale'].includes(p.status)
      if (reviewFilter === 'history') return ['accepted', 'rejected', 'revised', 'withdrawn'].includes(p.status)
      return p.status === reviewFilter
    })
  }, [state, projectFilter, reviewFilter])

  const runAction = async (fn, successMsg) => {
    setBusy(true)
    try {
      const res = await fn()
      if (successMsg) showToast(typeof successMsg === 'function' ? successMsg(res) : successMsg)
      return res
    } catch (e) {
      showToast(e.message, 'err')
      return null
    } finally {
      setBusy(false)
    }
  }

  const handleInit = async e => {
    e.preventDefault()
    const projects = initForm.projects.split(',').map(s => s.trim()).filter(Boolean)
    const ok = await runAction(
      () => apiFetch('/api/init', { scope: initForm.scope.trim(), projects, mode: initForm.mode, feishu: null }),
      lang === 'zh' ? '工作区初始化成功' : 'Workspace initialized',
    )
    if (ok) await refresh()
  }

  const handleDream = async () => {
    const res = await runAction(
      () => apiFetch('/api/dream', { includeToday: true }),
      r => (lang === 'zh' ? `整理完成：候选 ${r.count} 条，未决 ${r.unresolved.length} 项` : `Consolidated: ${r.count} candidates, ${r.unresolved.length} open`),
    )
    if (res) await refresh()
  }

  const handleReview = async (proposal, decision) => {
    const payload = {
      proposalId: proposal.proposalId,
      proposalDigest: proposal.proposalDigest,
      memoryId: proposal.memoryId,
      baseRevision: proposal.baseRevision,
      decision,
    }
    if (decision === 'accept') {
      const inp = reviewInputs[proposal.proposalId] || { evidence: proposal.entry.evidence, expiresOn: defaultExpiry() }
      payload.verifiedEvidence = inp.evidence.trim()
      payload.expiresOn = inp.expiresOn
      if (proposal.entry.sources) payload.verifiedSources = proposal.entry.sources
    } else if (decision === 'withdraw') {
      payload.verifiedEvidence = proposal.entry.evidence
      if (proposal.entry.sources) payload.verifiedSources = proposal.entry.sources
    }
    const res = await runAction(() => apiFetch('/api/review', payload), r => `${decision} → ${r.status}`)
    if (res) {
      await refresh()
      if (decision === 'withdraw' && recallResults) {
        if (recallQuery.trim()) {
          const updated = await runAction(() => apiFetch('/api/recall', { project: recallProject || 'all', query: recallQuery.trim() }))
          if (updated) setRecallResults(updated)
        } else {
          setRecallResults(null)
        }
      }
    }
  }

  const openReviseDialog = proposal => {
    setReviseTarget(proposal)
    setReviseCheckMsg(null)
    setReviseForm({
      kind: proposal.entry.kind,
      condition: proposal.entry.condition,
      finding: proposal.entry.finding,
      exception: proposal.entry.exception,
      evidence: proposal.entry.evidence,
      aliases: (proposal.entry.aliases || []).join(', '),
    })
  }

  const buildRevisedEntry = () => {
    const aliases = reviseForm.aliases.split(',').map(s => s.trim()).filter(Boolean)
    return {
      project: reviseTarget.entry.project,
      topic: reviseTarget.entry.topic,
      kind: reviseForm.kind,
      condition: reviseForm.condition.trim(),
      finding: reviseForm.finding.trim(),
      exception: reviseForm.exception.trim(),
      evidence: reviseForm.evidence.trim(),
      ...(aliases.length ? { aliases } : {}),
      ...(reviseTarget.entry.sources
        ? { sources: reviseTarget.entry.sources }
        : reviseForm.kind === 'decision'
          ? { sources: [{ type: 'owner', supports: 'intent' }] }
          : {}),
    }
  }

  const handleRevisePrecheck = async () => {
    try {
      const res = await apiFetch('/api/capture/check', buildRevisedEntry())
      setReviseCheckMsg({ ok: true, text: `Valid (${res.bytes}/${res.maxBytes} bytes)` })
    } catch (e) {
      setReviseCheckMsg({ ok: false, text: e.message })
    }
  }

  const handleReviseSubmit = async () => {
    const res = await runAction(
      () => apiFetch('/api/review', {
        proposalId: reviseTarget.proposalId,
        proposalDigest: reviseTarget.proposalDigest,
        memoryId: reviseTarget.memoryId,
        baseRevision: reviseTarget.baseRevision,
        decision: 'revise',
        entry: buildRevisedEntry(),
      }),
      r => `Revised → ${r.replacement.slice(0, 10)}...`,
    )
    if (res) {
      setReviseTarget(null)
      await refresh()
    }
  }

  const executeRecall = async (projectVal, queryVal) => {
    const trimmed = queryVal.trim()
    if (!trimmed) {
      setRecallResults(null)
      return
    }
    const res = await runAction(() => apiFetch('/api/recall', { project: projectVal || 'all', query: trimmed }))
    if (res) setRecallResults(res)
  }

  const handleRecall = async e => {
    e.preventDefault()
    await executeRecall(recallProject, recallQuery)
  }

  const handleRecallProjectChange = async nextProject => {
    setRecallProject(nextProject)
    if (recallQuery.trim() && recallResults) await executeRecall(nextProject, recallQuery)
    else setRecallResults(null)
  }

  const handleQuickRecall = async queryText => {
    setRecallQuery(queryText)
    await executeRecall(recallProject, queryText)
  }

  const handleCheckDrift = async () => {
    const res = await runAction(
      () => apiFetch('/api/drift', {
        project: recallProject === 'all' ? null : recallProject,
        repoPath: driftRepoPath.trim() || null,
      }),
      r => (lang === 'zh'
        ? `AST 漂移检测完成：有效 ${r.summary.verified}，漂移 ${r.summary.driftedTotal}`
        : `AST drift check done: ${r.summary.verified} verified, ${r.summary.driftedTotal} drifted`),
    )
    if (res) setDriftReport(res)
  }

  const handleReanchor = async (memoryId, suggestedEvidence) => {
    const res = await runAction(
      () => apiFetch('/api/reanchor', { memoryId, suggestedEvidence, autoApprove: true }),
      r => (lang === 'zh' ? `已修正证据为 ${r.evidence} (rev ${r.revision})` : `Re-anchored to ${r.evidence} (rev ${r.revision})`),
    )
    if (res) {
      await refresh()
      await handleCheckDrift()
    }
  }

  const handleRenew = async memoryId => {
    const res = await runAction(
      () => apiFetch('/api/renew', { memoryId, days: 180 }),
      r => (lang === 'zh' ? `已续期至 ${r.expiresOn} (rev ${r.revision})` : `Renewed until ${r.expiresOn} (rev ${r.revision})`),
    )
    if (res) {
      await refresh()
      await handleCheckDrift()
    }
  }

  const handleBatchReview = async (proposalsList, decision) => {
    const items = proposalsList.map(proposal => {
      const payload = {
        proposalId: proposal.proposalId,
        proposalDigest: proposal.proposalDigest,
        memoryId: proposal.memoryId,
        baseRevision: proposal.baseRevision,
        decision,
      }
      if (decision === 'accept') {
        const inp = reviewInputs[proposal.proposalId] || { evidence: proposal.entry.evidence, expiresOn: defaultExpiry() }
        payload.verifiedEvidence = inp.evidence.trim()
        payload.expiresOn = inp.expiresOn
        if (proposal.entry.sources) payload.verifiedSources = proposal.entry.sources
      }
      return payload
    })
    const res = await runAction(
      () => apiFetch('/api/review/batch', { items }),
      r => (lang === 'zh' ? `批量 ${decision} 完成：${r.count} 条` : `Batch ${decision}: ${r.count} proposals`),
    )
    if (res) await refresh()
  }

  const loadCognitive = useCallback(async () => {
    try {
      const res = await apiFetch('/api/cognitive/overview', { project: null })
      if (res) setCognitive(res)
    } catch {}
  }, [])

  const handleSaveCoreBlock = async (blockKey, content) => {
    const res = await runAction(
      () => apiFetch('/api/cognitive/core', { blockKey, operation: 'replace', content }),
      lang === 'zh' ? `工作记忆块 ${blockKey} 已保存` : `Saved Core Memory block ${blockKey}`,
    )
    if (res) await loadCognitive()
  }

  const handleLogEpisode = async payload => {
    const res = await runAction(
      () => apiFetch('/api/cognitive/episode', payload),
      lang === 'zh' ? '情景记忆已记录' : 'Episode logged',
    )
    if (res) { await loadCognitive(); return true }
    return false
  }

  const handleAssertFact = async payload => {
    const res = await runAction(
      () => apiFetch('/api/cognitive/fact', payload),
      r => (lang === 'zh'
        ? `语义事实已处理（${r.action}${r.supersededTriples?.length ? `，覆写 ${r.supersededTriples.length} 条旧事实` : ''}）`
        : `Semantic fact ${r.action}`),
    )
    if (res) { await loadCognitive(); return true }
    return false
  }

  const handleRunConsolidate = async stagePromotions => {
    const res = await runAction(
      () => apiFetch('/api/cognitive/consolidate', { stagePromotions }),
      r => (lang === 'zh'
        ? `睡眠整合完成：归档 ${r.decayedCount} 条冷情景，晋升 ${r.stagedPromotions?.length || 0} 条规则提案`
        : `Consolidated: decayed ${r.decayedCount}, promoted ${r.stagedPromotions?.length || 0}`),
    )
    if (res) {
      await loadCognitive()
      await refresh()
    }
  }

  const handleCapture = async checkOnly => {
    const aliases = capForm.aliases.split(',').map(s => s.trim()).filter(Boolean)
    const entry = {
      project: capForm.project,
      topic: capForm.topic.trim(),
      kind: capForm.kind,
      condition: capForm.condition.trim(),
      finding: capForm.finding.trim(),
      exception: capForm.exception.trim(),
      evidence: capForm.evidence.trim(),
      ...(aliases.length ? { aliases } : {}),
      ...(capForm.kind === 'decision'
        ? { sources: [capForm.intentDoc.trim() ? { type: 'document', ref: capForm.intentDoc.trim(), supports: 'intent' } : { type: 'owner', supports: 'intent' }] }
        : {}),
    }
    if (checkOnly) {
      try {
        const res = await apiFetch('/api/capture/check', entry)
        setCapCheckMsg({ ok: true, text: `Pre-check passed (${res.bytes}/${res.maxBytes} bytes)` })
        showToast('Pre-check passed')
      } catch (e) {
        setCapCheckMsg({ ok: false, text: e.message })
        showToast(e.message, 'err')
      }
      return
    }
    const res = await runAction(async () => {
      const cap = await apiFetch('/api/capture', entry)
      await apiFetch('/api/dream', { includeToday: true })
      return cap
    }, lang === 'zh' ? '已提交至待审队列' : 'Captured to pending queue')
    if (res) {
      setCapCheckMsg(null)
      setCapForm(prev => ({ ...prev, topic: '', condition: '', finding: '', exception: '', evidence: '', aliases: '', intentDoc: '' }))
      await refresh()
      setTab('review')
    }
  }

  const refreshGitStatus = async dirVal => {
    try {
      const info = await apiFetch('/api/git/status', { dir: (dirVal || gitDir).trim() || '.agent-memory-shared' })
      setGitStatus(info)
    } catch {}
  }

  const handleGitExport = async () => {
    const outDir = gitDir.trim() || '.agent-memory-shared'
    const res = await runAction(
      () => apiFetch('/api/export', { outDir, project: gitProject === 'all' ? null : gitProject }),
      r => (lang === 'zh' ? `已导出 ${r.count} 条记忆 → ${outDir}` : `Exported ${r.count} memories → ${r.outDir}`),
    )
    if (res) {
      setGitLastResult({ kind: 'export', ...res })
      await refreshGitStatus(outDir)
      await refresh()
    }
  }

  const handleGitImport = async approve => {
    const fromDir = gitDir.trim() || '.agent-memory-shared'
    const res = await runAction(
      () => apiFetch('/api/import', { fromDir, approve, project: gitProject === 'all' ? null : gitProject }),
      r => (lang === 'zh'
        ? `导入 ${r.imported} 条（${r.mode === 'approved' ? '已生效' : '待审'}），跳过 ${r.skipped}，异常 ${r.invalid}`
        : `Imported ${r.imported} (${r.mode}), skipped ${r.skipped}, invalid ${r.invalid}`),
    )
    if (res) {
      setGitLastResult({ kind: 'import', ...res })
      await refreshGitStatus(fromDir)
      await refresh()
    }
  }

  const selectedPluginMeta = useMemo(
    () => (state?.plugins || []).find(p => p.type === connForm.type) || null,
    [state, connForm.type],
  )
  const connectorHealthByName = useMemo(
    () => new Map((state?.connectorHealth?.items || []).map(item => [item.name, item])),
    [state],
  )

  const handleSelectPlatform = nextType => {
    const meta = (state?.plugins || []).find(p => p.type === nextType)
    setConnForm(prev => ({
      type: nextType,
      name: prev.name,
      webhookEnv: meta?.defaultWebhookEnv || `AGENT_MEMORY_${nextType.toUpperCase()}_WEBHOOK`,
      secretEnv: meta?.supportsSecret ? (meta?.defaultSecretEnv || `AGENT_MEMORY_${nextType.toUpperCase()}_SECRET`) : '',
    }))
  }

  const handleAddConnector = async e => {
    e.preventDefault()
    const supportsSecret = Boolean(selectedPluginMeta?.supportsSecret)
    const item = {
      type: connForm.type,
      name: connForm.name.trim(),
      webhookEnv: connForm.webhookEnv.trim(),
      enabled: true,
      ...(supportsSecret && connForm.secretEnv.trim() ? { secretEnv: connForm.secretEnv.trim() } : {}),
    }
    const next = [...(state.connectors || []).filter(c => c.name !== item.name), item]
    const res = await runAction(
      () => apiFetch('/api/configure', { connectors: next }),
      lang === 'zh' ? `已保存插件：${item.name}` : `Saved connector: ${item.name}`,
    )
    if (res) {
      setConnForm(prev => ({ ...prev, name: '' }))
      setDryRunResult(null)
      await refresh()
    }
  }

  const handleToggleConnector = async (name, enabled) => {
    const next = (state.connectors || []).map(c => (c.name === name ? { ...c, enabled } : c))
    const res = await runAction(() => apiFetch('/api/configure', { connectors: next }), lang === 'zh' ? `已更新 ${name}` : `Updated ${name}`)
    if (res) {
      setDryRunResult(null)
      await refresh()
    }
  }

  const handleRemoveConnector = async name => {
    const next = (state.connectors || []).filter(c => c.name !== name)
    const res = await runAction(() => apiFetch('/api/configure', { connectors: next }), lang === 'zh' ? `已移除 ${name}` : `Removed ${name}`)
    if (res) {
      setDryRunResult(null)
      await refresh()
    }
  }

  const handleDryRunConnectors = async () => {
    const res = await runAction(
      () => apiFetch('/api/notify/dry-run', {
        day: state.instance.today,
        title: lang === 'zh' ? `Agent Memory 每日报告 (${state.instance.today})` : `Agent Memory Daily Report (${state.instance.today})`,
        summary: lang === 'zh'
          ? `当前有效记忆 ${state.active.length} 条，待审核提案 ${openProposals.length} 项（本地工作台模拟演练）。`
          : `Active memories: ${state.active.length}, open proposals: ${openProposals.length} (Workbench dry-run).`,
      }),
      r => (lang === 'zh' ? '演练完成：' : 'Dry-run: ') + r.results.map(x => `${x.name}=${x.status}`).join(', '),
    )
    if (res) setDryRunResult(res)
  }

  const handleAddProject = async e => {
    e.preventDefault()
    const clean = newProjectName.trim()
    if (!clean) return
    const next = [...new Set([...(state?.instance?.projects || []), clean])]
    const res = await runAction(
      () => apiFetch('/api/projects', { projects: next }),
      lang === 'zh' ? `已添加共享项目：${clean}` : `Added project: ${clean}`,
    )
    if (res) {
      setNewProjectName('')
      await refresh()
    }
  }

  const handleRemoveProject = async proj => {
    const current = state?.instance?.projects || []
    if (current.length <= 1) {
      showToast(t('keepOneProject'), 'err')
      return
    }
    const next = current.filter(p => p !== proj)
    const res = await runAction(
      () => apiFetch('/api/projects', { projects: next }),
      lang === 'zh' ? `已移除共享项目：${proj}` : `Removed project: ${proj}`,
    )
    if (res) await refresh()
  }

  const handleRunDoctor = async () => {
    const health = await runAction(
      () => apiFetch('/api/doctor', {}),
      r => (r.ok ? (lang === 'zh' ? '全量环境自检通过' : 'Full diagnostics passed') : (lang === 'zh' ? '自检发现异常项' : 'Diagnostics found issues')),
    )
    if (health) setState(prev => (prev ? { ...prev, health } : prev))
  }

  const handleBootstrap = async apply => {
    const res = await runAction(
      () => apiFetch('/api/bootstrap', {
        project: capForm.project || state?.instance?.projects?.[0],
        paths: bootstrapPaths,
        apply,
      }),
      r => (apply
        ? (lang === 'zh' ? `已从文档导入 ${r.staged} 条候选至待审队列` : `Staged ${r.staged} doc candidates to pending review`)
        : (lang === 'zh' ? `扫描 ${r.filesScanned.length} 份文档，提取 ${r.extracted} 条候选` : `Scanned ${r.filesScanned.length} docs, found ${r.extracted} candidates`)),
    )
    if (res) {
      if (apply) {
        setBootstrapPreview(null)
        await refresh()
        setTab('review')
      } else {
        setBootstrapPreview(res)
      }
    }
  }

  const handleRunSchedule = async () => {
    const res = await runAction(
      () => apiFetch('/api/schedule/run', { notify: false }),
      r => (lang === 'zh' ? `定时整理完成：候选 ${r.candidates}，待审 ${r.unresolved}` : `Reflection done: ${r.candidates} candidates, ${r.unresolved} open`),
    )
    if (res) await refresh()
  }

  const npxJson = useMemo(
    () => JSON.stringify({ mcpServers: { 'agent-memory': { command: 'npx', args: ['-y', npxRepo, 'mcp'] } } }, null, 2),
    [npxRepo],
  )
  const stats = state?.stats?.status === 'ok' ? state.stats : null
  const searchSubtext = stats
    ? stats.adoptionRate !== null
      ? `${t('adoption')} ${Math.round(stats.adoptionRate * 100)}%`
      : stats.searches > 0 ? t('awaitingFeedback') : t('noTracked')
    : t('noTracked')

  const activeDrift = driftReport || state?.drift || null
  const driftById = useMemo(
    () => new Map((activeDrift?.items || []).map(item => [item.memoryId, item])),
    [activeDrift],
  )
  const scopedActiveMemories = useMemo(() => {
    const all = state?.active || []
    if (!recallProject || recallProject === 'all') return all
    return all.filter(m => m.project === recallProject)
  }, [state, recallProject])
  const displayedMemories = useMemo(() => {
    const list = recallResults ? recallResults.entries : scopedActiveMemories
    if (!driftOnly) return list
    return list.filter(m => {
      const d = driftById.get(m.memoryId)
      return d && d.status !== 'verified'
    })
  }, [recallResults, scopedActiveMemories, driftOnly, driftById])

  const quickQueries = useMemo(() => {
    const chips = []
    const seen = new Set()
    const add = q => {
      if (!q || seen.has(q) || chips.length >= 5) return
      seen.add(q)
      chips.push(q)
    }
    for (const m of scopedActiveMemories) {
      if (m.aliases?.length) {
        const firstAlias = m.aliases[0]
        if (lang === 'zh' && /^[A-Z][A-Z0-9_]{1,20}$/.test(firstAlias)) add(`为什么用${firstAlias}`)
        else add(firstAlias)
        if (m.aliases[1]) add(m.aliases[1])
      } else {
        add(m.topic)
      }
      if (m.evidence) add(m.evidence.split('/').pop())
    }
    return chips
  }, [scopedActiveMemories, lang])

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
              <Brain className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight truncate">Agent Memory</span>
            {state && (
              <Badge variant="outline" className="hidden sm:inline-flex font-mono text-[10.5px]">
                {state.initialized
                  ? `${state.instance.scope} / ${state.instance.agentId} · ${state.instance.mode}`
                  : `uninitialized · ${state.instance.agentId}`}
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {state?.initialized && (
              <Button size="sm" onClick={handleDream} disabled={busy}>
                <Sparkles className="h-3.5 w-3.5" />
                {t('dream')}
              </Button>
            )}
            <Button variant="outline" size="icon" onClick={refresh} disabled={busy} title={t('refresh')}>
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            </Button>
            <Button variant="outline" size="icon" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="Toggle theme">
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setLang(lang === 'en' ? 'zh' : 'en')} className="px-2">
              <Languages className="h-3.5 w-3.5" />
              {lang === 'en' ? '中文' : 'EN'}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 pb-20">
        {loading && (
          <div className="flex items-center justify-center py-24 text-xs text-muted-foreground">
            Loading workbench...
          </div>
        )}

        {!loading && state && !state.initialized && (
          <Card className="mx-auto max-w-2xl">
            <CardHeader>
              <CardTitle>{t('initTitle')}</CardTitle>
              <CardDescription>{t('initDesc')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                <span>workDir: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{state.instance.workDir}</code></span>
                <span>agentId: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{state.instance.agentId}</code></span>
              </div>
              <form onSubmit={handleInit} className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">Scope</label>
                  <Input value={initForm.scope} onChange={e => setInitForm(f => ({ ...f, scope: e.target.value }))} required />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">Projects (comma-separated)</label>
                  <Input value={initForm.projects} onChange={e => setInitForm(f => ({ ...f, projects: e.target.value }))} required />
                </div>
                <div className="flex items-end">
                  <Button type="submit" className="w-full" disabled={busy}>{t('initBtn')}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {!loading && state && state.initialized && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{t('kpiActive')}</span>
                  <Database className="h-3.5 w-3.5 opacity-70" />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">{state.active.length}</div>
                <div className="mt-1 truncate text-[11px] text-muted-foreground">{state.instance.projects.join(', ')}</div>
              </Card>
              <Card className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{t('kpiPending')}</span>
                  <Inbox className="h-3.5 w-3.5 opacity-70" />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">{openProposals.length}</div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  {lang === 'zh' ? `累计 ${state.proposals.length} ${t('totalRecorded')}` : `${state.proposals.length} ${t('totalRecorded')}`}
                </div>
              </Card>
              <Card className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{t('kpiSearches')}</span>
                  <Activity className="h-3.5 w-3.5 opacity-70" />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">
                  {stats ? `${stats.searches} / ${stats.hits}` : '0 / 0'}
                </div>
                <div className="mt-1 truncate text-[11px] text-muted-foreground">{searchSubtext}</div>
              </Card>
              <Card className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{t('kpiHealth')}</span>
                  <ShieldCheck className={`h-3.5 w-3.5 ${state.health.ok ? 'text-emerald-500' : 'text-amber-500'}`} />
                </div>
                <div className={`mt-2 flex items-center gap-1.5 text-2xl font-semibold tracking-tight ${state.health.ok ? 'text-emerald-500' : 'text-amber-500'}`}>
                  {state.health.ok ? t('healthy') : t('issues')}
                </div>
                <div className="mt-1 truncate text-[11px] text-muted-foreground">
                  Node {state.health.node} · SQLite {state.health.sqlite}
                </div>
              </Card>
            </div>

            <Tabs value={tab} onValueChange={setTab}>
              <TabsList className="w-full justify-start">
                <TabsTrigger value="review">
                  <Inbox className="h-3.5 w-3.5" />
                  {t('tabs').review}
                  {openProposals.length > 0 && <Badge variant="warning" className="ml-0.5 px-1.5 py-0 text-[10px]">{openProposals.length}</Badge>}
                </TabsTrigger>
                <TabsTrigger value="active">
                  <Search className="h-3.5 w-3.5" />
                  {t('tabs').active}
                  <Badge variant="outline" className="ml-0.5 px-1.5 py-0 text-[10px]">{state.active.length}</Badge>
                </TabsTrigger>
                <TabsTrigger value="cognitive">
                  <Brain className="h-3.5 w-3.5" />
                  {t('tabs').cognitive}
                </TabsTrigger>
                <TabsTrigger value="capture">
                  <Plus className="h-3.5 w-3.5" />
                  {t('tabs').capture}
                </TabsTrigger>
                <TabsTrigger value="sync">
                  <GitBranch className="h-3.5 w-3.5" />
                  {t('tabs').sync}
                </TabsTrigger>
                <TabsTrigger value="setup">
                  <Terminal className="h-3.5 w-3.5" />
                  {t('tabs').setup}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="review">
                <ReviewTab
                  t={t}
                  busy={busy}
                  projects={state.instance.projects}
                  reviewFilter={reviewFilter}
                  setReviewFilter={setReviewFilter}
                  projectFilter={projectFilter}
                  setProjectFilter={setProjectFilter}
                  filteredProposals={filteredProposals}
                  activeById={activeById}
                  reviewInputs={reviewInputs}
                  setReviewInputs={setReviewInputs}
                  onReview={handleReview}
                  onBatchReview={handleBatchReview}
                  onOpenRevise={openReviseDialog}
                />
              </TabsContent>

              <TabsContent value="active">
                <MemoriesTab
                  t={t}
                  lang={lang}
                  busy={busy}
                  projects={state.instance.projects}
                  proposals={state.proposals}
                  acceptedProposalIds={acceptedProposalIds}
                  recallProject={recallProject}
                  recallQuery={recallQuery}
                  setRecallQuery={setRecallQuery}
                  recallResults={recallResults}
                  setRecallResults={setRecallResults}
                  searchInputRef={searchInputRef}
                  quickQueries={quickQueries}
                  displayedMemories={displayedMemories}
                  activeDrift={activeDrift}
                  driftById={driftById}
                  driftRepoPath={driftRepoPath}
                  setDriftRepoPath={setDriftRepoPath}
                  driftOnly={driftOnly}
                  setDriftOnly={setDriftOnly}
                  onRecall={handleRecall}
                  onRecallProjectChange={handleRecallProjectChange}
                  onQuickRecall={handleQuickRecall}
                  onResetRecall={() => { setRecallProject('all'); setRecallQuery(''); setRecallResults(null) }}
                  onCheckDrift={handleCheckDrift}
                  onReanchor={handleReanchor}
                  onRenew={handleRenew}
                  onWithdraw={propObj => handleReview(propObj, 'withdraw')}
                />
              </TabsContent>

              <TabsContent value="cognitive">
                <CognitiveTab
                  t={t}
                  lang={lang}
                  busy={busy}
                  projects={state.instance.projects}
                  cognitive={cognitive}
                  onLoadCognitive={loadCognitive}
                  onSaveCoreBlock={handleSaveCoreBlock}
                  onLogEpisode={handleLogEpisode}
                  onAssertFact={handleAssertFact}
                  onRunConsolidate={handleRunConsolidate}
                />
              </TabsContent>

              <TabsContent value="capture">
                <CaptureTab
                  t={t}
                  lang={lang}
                  busy={busy}
                  projects={state.instance.projects}
                  capForm={capForm}
                  setCapForm={setCapForm}
                  capCheckMsg={capCheckMsg}
                  onCapture={handleCapture}
                  bootstrapPaths={bootstrapPaths}
                  setBootstrapPaths={setBootstrapPaths}
                  bootstrapPreview={bootstrapPreview}
                  onBootstrap={handleBootstrap}
                />
              </TabsContent>

              <TabsContent value="sync">
                <SyncPluginsTab
                  t={t}
                  lang={lang}
                  busy={busy}
                  state={state}
                  gitDir={gitDir}
                  setGitDir={setGitDir}
                  gitProject={gitProject}
                  setGitProject={setGitProject}
                  gitStatus={gitStatus}
                  gitLastResult={gitLastResult}
                  connForm={connForm}
                  setConnForm={setConnForm}
                  selectedPluginMeta={selectedPluginMeta}
                  connectorHealthByName={connectorHealthByName}
                  dryRunResult={dryRunResult}
                  setDryRunResult={setDryRunResult}
                  onRefreshGitStatus={refreshGitStatus}
                  onGitExport={handleGitExport}
                  onGitImport={handleGitImport}
                  onSelectPlatform={handleSelectPlatform}
                  onAddConnector={handleAddConnector}
                  onToggleConnector={handleToggleConnector}
                  onRemoveConnector={handleRemoveConnector}
                  onDryRunConnectors={handleDryRunConnectors}
                  showToast={showToast}
                />
              </TabsContent>

              <TabsContent value="setup">
                <SetupTab
                  t={t}
                  busy={busy}
                  state={state}
                  newProjectName={newProjectName}
                  setNewProjectName={setNewProjectName}
                  npxRepo={npxRepo}
                  setNpxRepo={setNpxRepo}
                  npxJson={npxJson}
                  onAddProject={handleAddProject}
                  onRemoveProject={handleRemoveProject}
                  onRunDoctor={handleRunDoctor}
                  onRunSchedule={handleRunSchedule}
                  showToast={showToast}
                />
              </TabsContent>
            </Tabs>
          </div>
        )}
      </main>

      <ReviseDialog
        t={t}
        busy={busy}
        reviseTarget={reviseTarget}
        reviseForm={reviseForm}
        reviseCheckMsg={reviseCheckMsg}
        setReviseTarget={setReviseTarget}
        setReviseForm={setReviseForm}
        onPrecheck={handleRevisePrecheck}
        onSubmit={handleReviseSubmit}
      />

      {toast && (
        <div className={`fixed bottom-5 right-5 z-50 flex max-w-md items-center gap-2 rounded-lg border bg-card px-3.5 py-2.5 text-xs shadow-lg ${
          toast.kind === 'err' ? 'border-red-500/40 text-red-500' : 'border-border text-foreground'
        }`}>
          {toast.kind === 'err' ? <AlertCircle className="h-4 w-4 shrink-0 text-red-500" /> : <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />}
          <span>{toast.msg}</span>
        </div>
      )}
    </div>
  )
}
