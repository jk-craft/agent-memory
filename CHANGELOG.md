# Changelog

## 3.2.0 (Auto-Capture Loop: Two-Way Stop Hook, Nightly Reflection Scheduler & Cold-Start Docs Bootstrap)
- **双向 Hook 自动沉淀闭环（`scripts/hook.cjs`）**：在原有 `UserPromptSubmit` 自动召回基础上，新增 `agent-memory hook stop` 与 `hook config --with-stop`。支持 **零额外 API Key 的 `nudge` 轻推模式**（发现用户纠偏或带源码定位的排障结论时提醒宿主 Agent 自动提交候选）和 **可选本地 Ollama / OpenAI 兼容接口的 `extract` 后台提炼模式**，内置 `stop_hook_active` 防死循环、会话摘要冷却去重与严格隐私脱敏校验（永不自动生效，全部进待审队列）。
- **跨平台定时反思守护（`scripts/schedule.cjs`）**：新增 `agent-memory schedule <status|show|install|uninstall|run>`，零依赖适配 macOS `launchd`、Linux `cron` 与 Windows Task Scheduler（`schtasks`），每晚自动执行 `dream` 并可选通过 7 大办公插件推送脱敏摘要；工作台「接入与自检」页签同步集成定时状态与一键执行。
- **现有文档冷启动导入器（`scripts/bootstrap.cjs`）**：新增 `agent-memory bootstrap`、第 14 个 MCP 工具 `memory_bootstrap` 与工作台「提交候选」页签可视化冷启动卡片，自动扫描仓库内的 `docs/adr/`、`ARCHITECTURE.md`、`CONTRIBUTING.md`、`RUNBOOK.md` 等文档，自动推断 `decision` / `diagnostic` / `procedure` / `rule` 并过滤含敏感词段落，预览后一键导入待审队列。

## 3.1.1 (Architecture Hardening: Cross-Process Write Lock, Unified Safe FS, Workbench Speedup & Modular React Frontend)
- **修复工作台共享项目清单管理（`POST /api/projects`）**：新增人工控制台专用的 `updateProjects()`（[scripts/setup.cjs](scripts/setup.cjs)），与 CLI `configure()` 安全白名单隔离，同时保留原样 `.bak` 备份与跨进程写锁，修复工作台「接入与自检」页签增删共享项目报错的问题。
- **跨进程写锁与统一安全 I/O 原语（`scripts/fs-safe.cjs`）**：收敛原本分散在 `storage.cjs`、`notify.cjs`、`plugins/common.cjs` 中的跨平台原子写、目录刷盘、无跟随读写与独占占位锁；新增支持同进程重入与僵尸锁自动回收的 `withWriteLock` / `withWriteLockSync`，保护 `publish`、`review`、`dream`、`configure`、`updateProjects` 与 `git import` 多端并发安全。
- **工作台性能优化、临时索引 GC 与 Web 导出沙箱**：
  - `GET /api/overview` 对 `doctor(true)`（30s TTL，变更即失效）与 `checkDrift`（按快照版本缓存）做服务端缓存，并新增 `POST /api/doctor` 按需触发全量自检，避免每次按钮刷新反复加载混合检索模型或外调 CLI。
  - `scripts/retrieval.cjs` 新增 `pruneStaleIndexes()`，在召回建库与 `reindex` 后自动清理超过并发宽限期的过期 SQLite 索引与残留 `.tmp` 文件。
  - Web 控制台 `POST /api/export` / `POST /api/import` / `POST /api/git/status` 强制启用 `confineToWorkDir: true`，禁止浏览器 API 越界读写工作区外目录。
- **前端工程模块化重构**：将原 2,053 行单体 `web/src/App.jsx` 拆分为 `web/src/i18n.js`、`MemoryPrimitives.jsx`、`ReviseDialog.jsx` 及 5 个独立 Tab 组件（`ReviewTab`、`MemoriesTab`、`CaptureTab`、`SyncPluginsTab`、`SetupTab`），保持单文件零依赖构建输出不变。

## 3.1.0 (Evidence Drift Detection, Cross-Platform Windows Support & Public Anti-Hallucination Benchmark)
- **代码证据漂移检测（`scripts/drift.cjs`）**：新增只读证据漂移引擎，逐条核验生效记忆的 `file:line` 主证据及附加来源引用，精准识别 `verified`（附近命中代码符号）、`shifted`（自动定位新行号 `suggestedLine` 与 `lineDelta`）、`out_of_range`、`missing` 及 14 天临期提醒（`expiringSoon`），并打通 CLI（`agent-memory drift`）、第 13 个 MCP Tool（`memory_drift`）、`doctor --full` 摘要以及本地 React 工作台（`POST /api/drift` 与卡片内联告警/仅看漂移筛选）。
- **跨平台完整支持 Windows**：重构 `setup.cjs` / `storage.cjs` / `retrieval.cjs` / `notify.cjs` / `node24.cjs` / `cli.cjs` 消除 `/tmp`、`process.getuid()`、POSIX 目录 `fsync` 等平台假设；新增 Windows PowerShell 安装脚本 [`scripts/install.ps1`](scripts/install.ps1)（支持 `fnm` / `nvm-windows` / `winget` 自动装 Node 24 与 Claude Code / Codex / Antigravity MCP 注册）；GitHub Actions CI 矩阵扩展至 **`ubuntu-latest` + `macos-latest` + `windows-latest`** 三端全覆盖。
- **公开防幻觉召回评测基准（`benchmarks/recall-benchmark.cjs`）**：新增 83 题可复现中英文召回与抗幻觉基准（`npm run benchmark`，同步接入 CI），实测 **Recall@1 100.0% / 幻觉误召回率 0.0% / 本地 FTS5 延迟 p50 0.26 ms**；并加固 `retrieval.cjs` 对单专有名词/TitleCase 标识（如 `Webhook`、`Redis`）的防属性词劫持护栏。
- **中英文明暗自适应 SVG 架构图**：新增 `docs/assets/architecture-{en,zh}-{light,dark}.svg` 替代默认 Mermaid 图，随 GitHub 亮/暗主题自动切换。

## 3.0.0 (One Core, Multi-Interface: MCP Server + Auto-Recall Hook + React/shadcn Workbench + Git Sync + Official IM Plugins)
- **标准 MCP Server（`scripts/mcp.cjs` / `agent-memory-mcp`）**：零第三方依赖实现的 JSON-RPC 2.0 stdio MCP 服务，原生兼容 Claude Code、OpenAI Codex、Google Antigravity、Cursor、Windsurf、Cline、Claude Desktop 等所有 MCP 客户端，暴露 12 个结构化 Tools、2 个只读 Resources 与 2 个内置 Prompts。
- **React 19 + shadcn/ui 本地工作台（`scripts/ui.cjs` / `agent-memory ui`）**：预构建单文件包（`scripts/ui-dist/index.html`），零运行时依赖，仅绑定 `127.0.0.1`、带 Host/CSRF/CSP 防护与默认端口冲突自动递进；全 5 个页签完整支持中英双语与明暗主题、修订弹窗与旧版 Diff、跨项目实时召回与字段高亮、在线管理共享项目、Git PR 共享状态与 7 平台官方规范演练预览。
- **召回引擎准确性强化（`scripts/retrieval.cjs`）**：支持中英文单核心词自然问句、实质性例外边界（`exception`）覆盖、英文时长单位（`ms/s/min/h`）、词法多分支并列查询，以及主题-属性分离与全大写标识护栏防止跨主题属性词劫持。
- **7 大办公通讯插件按最新官方 API 对齐（`plugins/`）**：新增**飞书 / Lark 自定义机器人 v2 Webhook**（支持国内/海外双域名、交互卡片与官方秒级 HMAC-SHA256 加签，兼容 `lark-cli`），升级 **Microsoft Teams Workflows（Power Automate）** Adaptive Card（适配 2026 年 5 月旧 Connector 退场），补齐企业微信 4096 UTF-8 字节安全截断、钉钉加签、Slack `"ok"` 校验与 Discord HTTP 204 校验。
- **自动召回 Hook（`scripts/hook.cjs`）与 Git PR 团队共享（`scripts/git-sync.cjs`）**：支持 Claude Code `UserPromptSubmit` 跨项目按相关度排序自动召回，以及可 Git Diff 的 JSON + `INDEX.md` 团队共享流程。
- **国际化、工程规范与 CI**：新增 `AGENT_MEMORY_TIMEZONE`、多语言离线向量模型预设、GitHub Actions CI（`.github/workflows/ci.yml` + Web 构建校验）、`CONTRIBUTING.md`、`SECURITY.md` 与 GitHub Issue/PR 模板。

## 2.6.0 (Open-Source & Multi-Agent Adaptation)
- **去内部化与通用 Agent 适配**：移除特定内部平台绑定，默认支持零环境变量开箱即用（`agentId = default`、`workDir = cwd`），新增通用环境变量 `AGENT_MEMORY_AGENT_ID` / `AGENT_MEMORY_WORK_DIR`。
- **Claude Code & OpenAI Codex 适配**：
  - 自动识别 `CLAUDE_PROJECT_DIR`、`CLAUDE_WORK_DIR`、`CODEX_WORK_DIR`。
  - 新增 Codex Skill 元数据 [`agents/openai.yaml`](agents/openai.yaml)。
  - 新增一键安装脚本 [`scripts/install-skill.sh`](scripts/install-skill.sh) 及接入文档（[`integrations/claude-code/`](integrations/claude-code/README.md)、[`integrations/codex/`](integrations/codex/README.md)）。
- **办公软件与通讯工具全插件化（全部可选）**：
  - 新增 `plugins/` 插件体系，支持 **Slack、Microsoft Teams、Discord、企业微信（WeCom）、钉钉（DingTalk）、通用 HTTPS Webhook（Notion / Linear / n8n / Zapier）** 及 **飞书（Feishu/Lark）**，支持 `node scripts/memory.cjs plugins` 查看状态与 `notify --connectors [--dry-run]` 幂等推送。
  - 配置中仅存环境变量名（`webhookEnv` / `secretEnv`），不落盘密钥或 URL，内置域名白名单与防 SSRF 校验。
- **自动环境检测与依赖下载**：
  - `scripts/install-skill.sh` 自动检测本地 Node.js 24（支持 NVM、fnm、mise、asdf、Volta、Homebrew），缺失时自动下载安装；支持 `--with-hybrid` 自动安装混合检索依赖并下载离线 BGE 模型（内置 `scripts/download-model.sh` 与 SHA-256 校验）。
- **开源双语文档**：英文主页 `README.md` + 中文版 `README.zh-CN.md` 互相跳转，补齐 `LICENSE`（MIT）、`.gitignore`、`CHANGELOG.md` 与 `plugins/README.md`，清洗评测样本中的特定命名。

## 2.5.2
- 区分部分技术术语（如 `@Transactional`、`TokenBucket`、泛型表达式）与真实凭据值。
- 历史提案通过完整性校验后若正文触发安全规则，仅隔离该项并单列计数，不移动文件、不改审核状态、不外发原文。

## 2.5.1
- 要求每轮独立确认权限后直接执行 `recall`，明确区分 `HIT` / `MISS` / 失败 / 未执行。
- 新增只读统计命令 `stats [YYYY-MM-DD]`，支持维护人即时查看当日检索、判断与采用情况。

## 2.5.0
- 新增脱敏使用反馈机制（`recall --track` → `assess` → `feedback`），统计命中率、直接支持率、采用率与明确纠偏。

## 2.4.0
- 引入 `assess` 原文核验批次机制与隔离采信评测（`adoption-eval.cjs`），避免检索候选被盲目采信。

## 2.3.0
- 优化混合检索（BGE-small-zh-v1.5 + sqlite-vec + RRF + IDF 覆盖 + MMR 去重），显著提升 Recall@5、Precision@5 与 MRR 并降低负例误召回。
