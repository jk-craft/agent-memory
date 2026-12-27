import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, AlertCircle, Bell, Brain, Check, CheckCircle2, Clock, Copy,
  Database, FileCode2, GitBranch, Globe, Inbox, Languages, Moon, Pencil,
  Play, Plus, RefreshCw, Search, ShieldCheck, Sparkles, Sun, Terminal,
  Trash2, Undo2, X,
} from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'

const I18N = {
  en: {
    dream: 'Consolidate',
    refresh: 'Refresh',
    tabs: { review: 'Review', active: 'Memories', capture: 'Capture', sync: 'Sync & Plugins', setup: 'Setup & Health' },
    kpiActive: 'Active Memories',
    kpiPending: 'Pending Review',
    kpiSearches: 'Today Searches / Hits',
    kpiHealth: 'Workspace Health',
    healthy: 'Healthy',
    issues: 'Attention',
    awaitingFeedback: 'Awaiting adoption feedback',
    noTracked: 'No tracked recalls today',
    adoption: 'Adoption',
    fOpen: 'Open',
    fPending: 'Pending',
    fDeferred: 'Deferred',
    fHistory: 'History',
    allProjects: 'All projects',
    emptyQueue: 'No proposals in this view. Capture a verified lesson or run Consolidate.',
    condition: 'Condition',
    finding: 'Finding',
    exception: 'Exception',
    evidence: 'Evidence',
    accept: 'Accept',
    revise: 'Revise',
    defer: 'Defer',
    reject: 'Reject',
    withdraw: 'Withdraw',
    diffTitle: 'Changes vs. Active',
    searchPlaceholder: 'Press / to search memories (natural question, keyword, symbol, or file:line)...',
    searchBtn: 'Recall',
    clearBtn: 'Reset',
    quickTry: 'Quick try',
    aliases: 'Aliases',
    matchedFields: 'Matched fields',
    matchedTerms: 'Matched terms',
    strength: 'Match',
    scopeLabel: 'Scope',
    retryAllProjects: 'Search across all projects',
    noMemoriesActive: 'No active memories in this project.',
    noMemoriesMiss: 'No memory matched this query.',
    missHintLexical: 'In lexical mode, recall checks keyword coverage and blocks mismatched attributes/facets to avoid hallucinations.',
    sourceLabels: { topic: 'Exact Topic', alias: 'Exact Alias', lexical: 'Full Match', partial: 'Partial Match', semantic: 'Semantic' },
    fieldLabels: { topic: 'Topic', aliases: 'Aliases', condition: 'Condition', finding: 'Finding', exception: 'Exception', evidence: 'Evidence' },
    precheck: 'Pre-check',
    submitCap: 'Submit Candidate',
    reviseTitle: 'Revise Proposal',
    reviseDesc: 'Edit fields below, run a privacy/schema pre-check, and create a new replacement proposal.',
    submitRevise: 'Create Revision',
    cancel: 'Cancel',
    copy: 'Copy',
    copied: 'Copied',
    save: 'Save Connector',
    gitTitle: 'Git PR Shared Memory',
    gitDesc: 'Export clean, deterministic JSON + INDEX.md for GitHub/GitLab PR review; teammates import after git pull.',
    gitBadge: 'Zero-Server',
    gitDirLabel: 'Shared Directory',
    gitProjectLabel: 'Project Scope',
    gitExport: 'Export for PR',
    gitImportPending: 'Import (Pending)',
    gitImportApprove: 'Import & Approve',
    gitStatusReady: 'Exported',
    gitStatusEmpty: 'Not exported yet',
    gitFilesLabel: 'Exported files',
    pluginsTitle: 'Optional Office & IM Plugins',
    pluginsDesc: 'Only environment variable names are stored in config.json — webhook URLs and signing secrets never touch disk.',
    dryRunBtn: 'Dry-Run Preview',
    platformLabel: 'Platform',
    connNameLabel: 'Connector Name',
    webhookEnvLabel: 'Webhook Env Var',
    secretEnvLabel: 'Signing Secret Env (optional)',
    noSecretNeeded: 'Not used by this platform (auth via Webhook URL)',
    supportedPlugins: 'All 7 supported platforms (click to inspect spec)',
    officialSpec: 'Official Webhook Spec',
    rateLimit: 'Rate limit',
    runtimeEnvHint: 'Export secrets in shell / CI before sending (never saved in config.json):',
    envStatus: {
      ok: 'Env Ready',
      disabled: 'Disabled',
      missing_webhook_env: 'Missing Webhook Env',
      invalid_webhook_url: 'Invalid URL Format',
      missing_secret_env: 'Missing Secret Env',
    },
    feishuDualNote: 'Feishu / Lark also supports optional lark-cli full mode (Bitable review-table sync + Docx report + bot DM) via references/feishu.md.',
    dryRunPreviewTitle: 'Dry-Run Payload Preview (No HTTP Request Sent)',
    initTitle: 'Initialize Agent Memory Workspace',
    initDesc: 'No config.json found in this directory. Confirm scope, shared projects, and retrieval mode.',
    initBtn: 'Initialize Workspace',
    totalRecorded: 'total recorded',
    captureDesc: 'Captured memories pass through PII/secret filters and enter the pending queue — never auto-published.',
    projectLabel: 'Project',
    topicLabel: 'Topic (slug)',
    kindLabel: 'Kind',
    aliasesInputLabel: 'Aliases (comma-separated, optional)',
    intentDocLabel: 'Intent doc reference (optional, e.g. docs/ADR.md:12; blank = owner intent)',
    workspaceTitle: 'Workspace & Shared Projects',
    workspaceDesc: 'Manage the shared project allowlist for this workspace without editing config.json manually.',
    addProjectPlaceholder: 'Add project name (e.g. backend)',
    addProjectBtn: 'Add Project',
    keepOneProject: 'At least one shared project is required',
    snippetsTitle: 'MCP Server & Auto-Recall Hook Snippets',
    snippetsDesc: 'Connect Claude Code, OpenAI Codex, Google Antigravity, Cursor, Windsurf, or any MCP client.',
    npxConfigTitle: 'Zero-Clone npx MCP Config',
    doctorTitle: 'Doctor Diagnostics & Multilingual Models',
    doctorDesc: 'Read-only runtime check and supported offline embedding presets.',
    checksOk: 'ALL CHECKS OK',
    checksIssues: 'ISSUES',
    driftTitle: 'Evidence Drift Check',
    driftRepoPlaceholder: 'Source repo path (blank = workspace root)',
    driftCheckBtn: 'Check Drift',
    driftOnly: 'Drifted Only',
    driftVerified: 'Evidence Verified',
    driftShifted: 'Line Shifted',
    driftOutOfRange: 'Out of Range',
    driftMissing: 'File Missing',
    driftExpiring: 'Expiring Soon',
    driftSuggested: 'Suggested line',
    driftCleanNote: 'All active memories match live source files.',
  },
  zh: {
    dream: '整理待审',
    refresh: '刷新',
    tabs: { review: '人工审核', active: '有效记忆', capture: '提交候选', sync: 'Git 与插件', setup: '接入与自检' },
    kpiActive: '有效记忆',
    kpiPending: '待人工审核',
    kpiSearches: '今日检索 / 命中',
    kpiHealth: '工作区自检',
    healthy: '正常',
    issues: '异常',
    awaitingFeedback: '已记录检索，等待定稿反馈',
    noTracked: '今日尚无统计检索',
    adoption: '采用率',
    fOpen: '全部未决',
    fPending: '待审',
    fDeferred: '暂缓',
    fHistory: '历史已决',
    allProjects: '全部项目',
    emptyQueue: '当前筛选下没有提案。可先录入候选，或点击右上角「整理待审」。',
    condition: '适用条件',
    finding: '核心结论',
    exception: '例外边界',
    evidence: '源码证据',
    accept: '采纳发布',
    revise: '修订',
    defer: '暂缓',
    reject: '拒绝',
    withdraw: '撤回',
    diffTitle: '与当前生效版本的差异',
    searchPlaceholder: '按 / 聚焦搜索（支持自然问句、业务词、类名或 file:line）...',
    searchBtn: '召回测试',
    clearBtn: '重置',
    quickTry: '快捷测试',
    aliases: '别名',
    matchedFields: '命中字段',
    matchedTerms: '命中词',
    strength: '匹配度',
    scopeLabel: '检索范围',
    retryAllProjects: '改为检索全部项目',
    noMemoriesActive: '当前项目暂无已生效记忆。',
    noMemoriesMiss: '未召回符合条件的有效记忆。',
    missHintLexical: '当前为词法检索（lexical）模式：需包含核心词面，并会自动拦截缺失属性/维度的问题以防止幻觉。',
    sourceLabels: { topic: '精确主题', alias: '别名命中', lexical: '词面全匹配', partial: '片段召回', semantic: '语义召回' },
    fieldLabels: { topic: '主题', aliases: '别名', condition: '适用条件', finding: '核心结论', exception: '例外边界', evidence: '源码证据' },
    precheck: '隐私预检',
    submitCap: '提交待审',
    reviseTitle: '修订提案',
    reviseDesc: '编辑字段后可先做隐私与格式预检，提交将生成新版本待审提案。',
    submitRevise: '提交修订版',
    cancel: '取消',
    copy: '复制',
    copied: '已复制',
    save: '保存插件',
    gitTitle: 'Git PR 团队共享记忆',
    gitDesc: '将已审核记忆导出为可读 JSON + INDEX.md 提交 PR 评审；团队成员 git pull 后可一键导入待审或直接生效。',
    gitBadge: '零服务端',
    gitDirLabel: '共享目录',
    gitProjectLabel: '导出/导入范围',
    gitExport: '导出为 PR 文件',
    gitImportPending: '导入至待审队列',
    gitImportApprove: '导入并直接生效',
    gitStatusReady: '已存在共享快照',
    gitStatusEmpty: '当前目录尚未导出',
    gitFilesLabel: '已导出文件',
    pluginsTitle: '办公软件与通知插件（可选）',
    pluginsDesc: 'config.json 仅保存环境变量名，真实 Webhook 地址与加签密钥不落盘，全部按各平台官方规范校验与组装消息。',
    dryRunBtn: '模拟演练预览',
    platformLabel: '接入平台',
    connNameLabel: '插件别名',
    webhookEnvLabel: 'Webhook 环境变量名',
    secretEnvLabel: '加签密钥环境变量（可选）',
    noSecretNeeded: '该平台通过 Webhook URL 自身鉴权，无需额外加签密钥',
    supportedPlugins: '全部 7 个官方适配平台（点击切换查看真实规范）',
    officialSpec: '平台官方接入规范',
    rateLimit: '限流说明',
    runtimeEnvHint: '发送前在终端 / CI 注入环境变量（不写入 config.json）：',
    envStatus: {
      ok: '环境变量就绪',
      disabled: '已停用',
      missing_webhook_env: '未设置 Webhook 变量',
      invalid_webhook_url: 'URL 不符合官方域名/格式',
      missing_secret_env: '未设置加签密钥变量',
    },
    feishuDualNote: '飞书 / Lark 除下方零依赖「自定义机器人 Webhook」外，也保留可选 lark-cli 完整模式（多维表格审核同步 + 云文档日报 + 机器人私聊，详见 references/feishu.md）。',
    dryRunPreviewTitle: '模拟演练报文预览（未发起真实 HTTP 请求）',
    initTitle: '初始化 Agent Memory 工作区',
    initDesc: '当前目录尚未初始化 config.json，确认环境名、共享项目和检索模式即可创建。',
    initBtn: '立即初始化',
    totalRecorded: '条历史提案',
    captureDesc: '候选记忆会经过隐私与密钥过滤后进入待审队列，永不自动生效，必须由负责人明确审批。',
    projectLabel: '所属项目',
    topicLabel: '主题标识 (slug)',
    kindLabel: '记忆类型',
    aliasesInputLabel: '别名 / 同义检索词（逗号分隔，可选）',
    intentDocLabel: '设计意图文档定位（可选，如 docs/ADR.md:12；留空表示负责人确认意图）',
    workspaceTitle: '工作区与共享项目清单',
    workspaceDesc: '在线增删当前工作区允许检索与采集的共享项目，无需手改 config.json。',
    addProjectPlaceholder: '输入新项目名（如 backend）',
    addProjectBtn: '添加项目',
    keepOneProject: '共享清单至少需保留 1 个项目',
    snippetsTitle: 'MCP Server 与自动召回 Hook 接入片段',
    snippetsDesc: '一键接入 Claude Code、OpenAI Codex、Google Antigravity、Cursor、Windsurf 或任意 MCP 客户端。',
    npxConfigTitle: '零克隆 npx 一键 MCP 配置',
    doctorTitle: '环境自检（Doctor）与多语言模型预设',
    doctorDesc: '只读核验 Node 24、SQLite FTS5、时区与离线向量模型预设。',
    checksOk: '全部正常',
    checksIssues: '存在异常',
    driftTitle: '代码证据漂移检测',
    driftRepoPlaceholder: '源码仓库路径（留空默认检测当前工作区）',
    driftCheckBtn: '检测代码漂移',
    driftOnly: '仅看漂移项',
    driftVerified: '证据有效',
    driftShifted: '行号偏移',
    driftOutOfRange: '行号越界',
    driftMissing: '文件缺失',
    driftExpiring: '即将过期',
    driftSuggested: '建议定位至第',
    driftCleanNote: '当前全部有效记忆均与本地源码匹配。',
  },
}

function defaultExpiry() {
  return new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10)
}

function CopyButton({ text, label, copiedLabel, onToast }) {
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

function HighlightText({ text, terms = [] }) {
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

function FieldCell({ label, value, mono = false, highlight = false, terms = [] }) {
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

export default function App() {
  const [state, setState] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState('review')
  const [reviewFilter, setReviewFilter] = useState('open')
  const [projectFilter, setProjectFilter] = useState('all')
  const [lang, setLang] = useState(() => localStorage.getItem('am_lang') || ((navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en'))
  const [theme, setTheme] = useState(() => localStorage.getItem('am_theme') || 'dark')
  const [toast, setToast] = useState(null)

  // Init form state
  const [initForm, setInitForm] = useState({ scope: 'local', projects: 'demo', mode: 'lexical' })

  // Per-proposal review inputs (evidence & expiresOn)
  const [reviewInputs, setReviewInputs] = useState({})

  // Revise modal state
  const [reviseTarget, setReviseTarget] = useState(null)
  const [reviseForm, setReviseForm] = useState(null)
  const [reviseCheckMsg, setReviseCheckMsg] = useState(null)

  // Recall search & Evidence drift state
  const [recallProject, setRecallProject] = useState('all')
  const [recallQuery, setRecallQuery] = useState('')
  const [recallResults, setRecallResults] = useState(null)
  const [driftReport, setDriftReport] = useState(null)
  const [driftRepoPath, setDriftRepoPath] = useState('')
  const [driftOnly, setDriftOnly] = useState(false)
  const searchInputRef = useRef(null)

  // Capture form state
  const [capForm, setCapForm] = useState({
    project: '', topic: '', kind: 'rule', condition: '', finding: '', exception: '', evidence: '', aliases: '', intentDoc: '',
  })
  const [capCheckMsg, setCapCheckMsg] = useState(null)

  // Git sync & Connectors state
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

  useEffect(() => {
    refresh()
  }, [refresh])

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

  const activeById = useMemo(
    () => new Map((state?.active || []).map(r => [r.memoryId, r])),
    [state],
  )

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
    const ok = await runAction(() => apiFetch('/api/init', { scope: initForm.scope.trim(), projects, mode: initForm.mode, feishu: null }), lang === 'zh' ? '工作区初始化成功' : 'Workspace initialized')
    if (ok) await refresh()
  }

  const handleDream = async () => {
    const res = await runAction(() => apiFetch('/api/dream', { includeToday: true }), r => (lang === 'zh' ? `整理完成：候选 ${r.count} 条，未决 ${r.unresolved.length} 项` : `Consolidated: ${r.count} candidates, ${r.unresolved.length} open`))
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
    const entry = buildRevisedEntry()
    const res = await runAction(
      () => apiFetch('/api/review', {
        proposalId: reviseTarget.proposalId,
        proposalDigest: reviseTarget.proposalDigest,
        memoryId: reviseTarget.memoryId,
        baseRevision: reviseTarget.baseRevision,
        decision: 'revise',
        entry,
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
    if (recallQuery.trim() && recallResults) {
      await executeRecall(nextProject, recallQuery)
    } else {
      setRecallResults(null)
    }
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
        ? `漂移检测完成：有效 ${r.summary.verified}，漂移 ${r.summary.driftedTotal}`
        : `Drift check done: ${r.summary.verified} verified, ${r.summary.driftedTotal} drifted`),
    )
    if (res) setDriftReport(res)
  }

  const buildCaptureEntry = () => {
    const aliases = capForm.aliases.split(',').map(s => s.trim()).filter(Boolean)
    return {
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
  }

  const handleCapture = async checkOnly => {
    const entry = buildCaptureEntry()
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
      () => apiFetch('/api/configure', { projects: next }),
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
      () => apiFetch('/api/configure', { projects: next }),
      lang === 'zh' ? `已移除共享项目：${proj}` : `Removed project: ${proj}`,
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
      : stats.searches > 0
        ? t('awaitingFeedback')
        : t('noTracked')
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
        if (lang === 'zh' && /^[A-Z][A-Z0-9_]{1,20}$/.test(firstAlias)) {
          add(`为什么用${firstAlias}`)
        } else {
          add(firstAlias)
        }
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
      {/* Top Navbar */}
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

        {/* Uninitialized Wizard */}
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

        {/* Main Workbench */}
        {!loading && state && state.initialized && (
          <div className="space-y-6">
            {/* KPI Strip */}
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

            {/* Radix Tabs Navigation */}
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList className="w-full justify-start">
                <TabsTrigger value="review">
                  <Inbox className="h-3.5 w-3.5" />
                  {t('tabs').review}
                  {openProposals.length > 0 && (
                    <Badge variant="warning" className="ml-0.5 px-1.5 py-0 text-[10px]">{openProposals.length}</Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="active">
                  <Search className="h-3.5 w-3.5" />
                  {t('tabs').active}
                  <Badge variant="outline" className="ml-0.5 px-1.5 py-0 text-[10px]">{state.active.length}</Badge>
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

              {/* TAB 1: REVIEW QUEUE */}
              <TabsContent value="review" className="space-y-4">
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
                  <div className="w-40">
                    <Select value={projectFilter} onValueChange={setProjectFilter}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t('allProjects')}</SelectItem>
                        {state.instance.projects.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                      </SelectContent>
                    </Select>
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
                                      <Button variant="success" size="sm" disabled={busy} onClick={() => handleReview(p, 'accept')}>
                                        <Check className="h-3.5 w-3.5" />
                                        {t('accept')}
                                      </Button>
                                    )}
                                    <Button variant="outline" size="sm" disabled={busy} onClick={() => openReviseDialog(p)}>
                                      <Pencil className="h-3.5 w-3.5" />
                                      {t('revise')}
                                    </Button>
                                    <Button variant="outline" size="sm" disabled={busy} onClick={() => handleReview(p, 'defer')}>
                                      {t('defer')}
                                    </Button>
                                    <Button variant="destructive-outline" size="sm" disabled={busy} onClick={() => handleReview(p, 'reject')}>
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
                                  <Button variant="destructive-outline" size="sm" disabled={busy} onClick={() => handleReview(p, 'withdraw')}>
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
              </TabsContent>

              {/* TAB 2: ACTIVE MEMORIES & RECALL */}
              <TabsContent value="active" className="space-y-4">
                <Card className="p-3 space-y-2.5">
                  <form onSubmit={handleRecall} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="sm:w-44">
                      <Select value={recallProject} onValueChange={handleRecallProjectChange}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">{t('allProjects')}</SelectItem>
                          {state.instance.projects.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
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
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => { setRecallProject('all'); setRecallQuery(''); setRecallResults(null) }}
                        >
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
                          onClick={() => handleQuickRecall(q)}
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
                        <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" disabled={busy} onClick={handleCheckDrift}>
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
                    {recallResults.status === 'MISS' && recallProject !== 'all' && state.instance.projects.length > 1 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 text-[11px]"
                        onClick={() => handleRecallProjectChange('all')}
                      >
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
                    {recallResults && recallProject !== 'all' && state.instance.projects.length > 1 && (
                      <div className="pt-1">
                        <Button type="button" variant="outline" size="sm" onClick={() => handleRecallProjectChange('all')}>
                          {t('retryAllProjects')}
                        </Button>
                      </div>
                    )}
                  </Card>
                ) : (
                  <div className="space-y-3">
                    {displayedMemories.map(m => {
                      const canWithdraw = acceptedProposalIds.has(m.proposalId)
                      const propObj = canWithdraw ? state.proposals.find(p => p.proposalId === m.proposalId) : null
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
                              {propObj && (
                                <Button variant="destructive-outline" size="sm" disabled={busy} onClick={() => handleReview(propObj, 'withdraw')}>
                                  <Undo2 className="h-3 w-3" />
                                  {t('withdraw')}
                                </Button>
                              )}
                            </div>
                          </div>

                          <div className="p-4 space-y-3">
                            {driftItem && driftItem.status !== 'verified' && (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/35 bg-amber-500/[0.08] px-3 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                                <span className="flex items-center gap-1.5">
                                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                  <span>{driftItem.reason}</span>
                                </span>
                                {driftItem.suggestedLine && (
                                  <span className="font-mono font-medium">
                                    {lang === 'zh' ? `${t('driftSuggested')} ${driftItem.suggestedLine} 行` : `${t('driftSuggested')}: L${driftItem.suggestedLine}`}
                                  </span>
                                )}
                              </div>
                            )}
                            {uiMatch && (uiMatch.matchedFields.length > 0 || matchedTerms.length > 0) && (
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                                {uiMatch.matchedFields.length > 0 && (
                                  <span>
                                    <span className="opacity-75">{t('matchedFields')}: </span>
                                    {uiMatch.matchedFields.map(f => fieldLabels[f] || f).join('、')}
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
              </TabsContent>

              {/* TAB 3: CAPTURE CANDIDATE */}
              <TabsContent value="capture">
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
                            {state.instance.projects.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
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
                      <Button variant="outline" disabled={busy} onClick={() => handleCapture(true)}>{t('precheck')}</Button>
                      <Button disabled={busy} onClick={() => handleCapture(false)}>{t('submitCap')}</Button>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              {/* TAB 4: GIT SYNC & PLUGINS */}
              <TabsContent value="sync" className="space-y-4">
                {(() => {
                  const sharedInfo = gitStatus || state.gitShared
                  const envLabels = t('envStatus')
                  const exportCmdLines = [
                    `export ${connForm.webhookEnv.trim() || selectedPluginMeta?.defaultWebhookEnv || 'AGENT_MEMORY_WEBHOOK'}="${selectedPluginMeta?.urlPattern?.split(' ')[0] || 'https://...'}"`,
                    ...(selectedPluginMeta?.supportsSecret && (connForm.secretEnv.trim() || selectedPluginMeta?.defaultSecretEnv)
                      ? [`export ${connForm.secretEnv.trim() || selectedPluginMeta?.defaultSecretEnv}="<your-signing-secret>"`]
                      : []),
                  ].join('\n')

                  return (
                    <>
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
                                onBlur={() => refreshGitStatus(gitDir)}
                                className="font-mono"
                              />
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button onClick={handleGitExport} disabled={busy}>{t('gitExport')}</Button>
                            <Button variant="outline" onClick={() => handleGitImport(false)} disabled={busy}>{t('gitImportPending')}</Button>
                            <Button variant="success" onClick={() => handleGitImport(true)} disabled={busy}>{t('gitImportApprove')}</Button>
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
                              <Button variant="outline" size="sm" onClick={handleDryRunConnectors} disabled={busy}>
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
                                      <Switch checked={c.enabled !== false} onCheckedChange={val => handleToggleConnector(c.name, val)} />
                                      <Button variant="ghost" size="icon" onClick={() => handleRemoveConnector(c.name)}>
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

                          <form onSubmit={handleAddConnector} className="space-y-3">
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="space-y-1.5">
                                <label className="text-xs text-muted-foreground">{t('platformLabel')}</label>
                                <Select value={connForm.type} onValueChange={handleSelectPlatform}>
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
                                onClick={() => handleSelectPlatform(p.type)}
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
                    </>
                  )
                })()}
              </TabsContent>

              {/* TAB 5: MCP / HOOKS & DIAGNOSTICS */}
              <TabsContent value="setup" className="space-y-4">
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
                              onClick={() => handleRemoveProject(proj)}
                              className="text-muted-foreground hover:text-destructive cursor-pointer"
                              title={`Remove ${proj}`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    <form onSubmit={handleAddProject} className="flex flex-col gap-2 sm:flex-row sm:items-center">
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
                        ['Claude Code Auto-Recall Hook (~/.claude/settings.json)', state.snippets.claudeHook],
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

                <Card>
                  <CardHeader>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <CardTitle>{t('doctorTitle')}</CardTitle>
                        <CardDescription>{t('doctorDesc')}</CardDescription>
                      </div>
                      <Badge variant={state.health.ok ? 'success' : 'destructive'} className="shrink-0 whitespace-nowrap">
                        {state.health.ok ? t('checksOk') : t('checksIssues')}
                      </Badge>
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
              </TabsContent>
            </Tabs>
          </div>
        )}
      </main>

      {/* Revise Proposal Dialog (Radix UI / shadcn) */}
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
            <Button variant="outline" onClick={handleRevisePrecheck}>{t('precheck')}</Button>
            <Button variant="ghost" onClick={() => setReviseTarget(null)}>{t('cancel')}</Button>
            <Button onClick={handleReviseSubmit} disabled={busy}>{t('submitRevise')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sonner-style Toast */}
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
