# Agent Memory

<p align="center">
  <strong>面向 AI 编程 Agent 与研发团队的 2026 四层认知长期记忆引擎</strong><br/>
  <em>常驻工作记忆块 · 情景遗忘与强化 · 双时间线语义图谱 · AST 源码漂移门禁 · 双传输层 MCP</em>
</p>

<p align="center">
  <a href="https://github.com/jk-craft/agent-memory/actions/workflows/ci.yml"><img src="https://github.com/jk-craft/agent-memory/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933?logo=node.js&logoColor=white" alt="Node.js >= 22.13" />
  <img src="https://img.shields.io/badge/OS-macOS%20%7C%20Linux%20%7C%20Windows-0ea5e9" alt="macOS | Linux | Windows" />
  <img src="https://img.shields.io/badge/MCP-stdio%20%2B%20Streamable%20HTTP-2563eb" alt="MCP 双传输层" />
  <img src="https://img.shields.io/badge/License-MIT-blue" alt="MIT License" />
  <img src="https://img.shields.io/badge/Dependencies-0%20Runtime-10b981" alt="Zero Runtime Dependencies" />
</p>

<p align="center">
  <a href="README.md">English</a> | <strong>简体中文</strong>
</p>

---

**Agent Memory v4.0** 是一套彻底本地优先、基于单文件 **SQLite WAL** 构建的**四层认知 Agent 长期记忆引擎**（零 Docker、零外置数据库、零运行时依赖），不再只是静态知识库：
1. **Tier 1 · 常驻工作记忆块（Working Core Blocks）**：借鉴 Letta/MemGPT，支持 Agent 自主编辑 `user_preferences` / `active_task` / `project_context` / `hot_constraints`，每次会话通过 `UserPromptSubmit` Hook 与 `memory://core` **0ms 热加载**。
2. **Tier 2 · 情景试错记忆流（Episodic Memory）**：记录跨会话的真实排障轨迹（`目标 → 尝试 → 失败弯路 → 最终解法`），内置**艾宾浩斯遗忘与间隔重复强化曲线**——高频命中自动延长半衰期，冷门噪声自动衰减归档。
3. **Tier 3 · 双时间线语义三元组与知识图谱（Semantic Graph）**：维护 `(主体, 关系, 客体)` 实时事实，新认知到来时自动闭合旧事实（如 `Redis → Valkey`）并保留完整时间旅行历史，配合 SQLite 递归 CTE 毫秒级多跳关联。
4. **Tier 4 · 源码锚定程序铁律与 AST 漂移门禁（Procedural Rules）**：睡眠整合引擎将反复出现的排障教训**自动晋升**为绑定真实代码的不可变规则，内置词法状态机 AST、归一化内容哈希、Git 重命名追踪与 **GitHub Actions PR 漂移门禁**。

一套纯本地核心同时输出全部接入形态：
- **双传输层 MCP Server（`agent-memory-mcp`）**：提供 **22 个结构化工具 + 4 个资源**，同时支持本地 `stdio` 与 **2025-06-18 Streamable HTTP**（`agent-memory mcp --http --port 3457`），原生兼容 **Claude Code、OpenAI Codex、Google Antigravity、Cursor、Windsurf、Cline、Claude Desktop、VS Code Copilot**。
- **本地 Web 工作台（`agent-memory ui`）**：预构建的 **React 19 + shadcn/ui** 本地控制台（`127.0.0.1` 仅本机回环 + Host/CSRF/CSP 防护），内置**认知大脑可视化编辑**、红绿 Diff 批量审核、漂移一键修正行号与续期、Git PR 同步及 7 大可选办公插件。
- **独立 CLI 与 PR 门禁**：提供 `core` / `episode` / `fact` / `consolidate` / `drift --fix` / `graph` / `pr-guard` / `bootstrap` 及 `.github/actions/drift-guard` 复合 Action。
- **可选伴生 Skill（`SKILL.md`）**：仍完整保留，支持按需搭配使用。

---

## 整体架构（2026 四层认知记忆 · 单文件 SQLite WAL）

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/architecture-zh-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/architecture-zh-light.svg" />
    <img alt="Agent Memory v4.0 整体架构（四层认知记忆引擎）" src="docs/assets/architecture-zh-light.svg" width="100%" />
  </picture>
</p>

> 想深入了解全部 16 项底层技术原理（SQLite WAL、双时间线、递归 CTE 图谱、艾宾浩斯曲线、RRF 融合、词法 AST、Streamable HTTP MCP）？直接在浏览器离线打开 [`docs/architecture-guide.html`](docs/architecture-guide.html) 即可体验全部交互式原理模拟器。

---

## 本地 Web 工作台预览（`agent-memory ui`）

预构建的 **React 19 + shadcn/ui** 本地治理控制台（零运行时依赖、仅监听 `127.0.0.1:3456`、支持中英文与深浅主题自动适配）：

**1. 认知大脑视图（常驻工作记忆块 · 情景艾宾浩斯激活流 · 双时间线三元组自动覆写）**

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workbench-cognitive-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/workbench-cognitive-light.png" />
    <img alt="Agent Memory 本地工作台 — 四层认知大脑视图" src="docs/assets/workbench-cognitive-light.png" width="100%" />
  </picture>
</p>

**2. 生效程序记忆、跨项目召回与源码证据漂移检测**（自动标出 `Evidence Verified` 与 `Line Shifted → L30` 一键修正行号）

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workbench-memories-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/workbench-memories-light.png" />
    <img alt="Agent Memory 本地工作台 — 生效记忆与证据漂移检测" src="docs/assets/workbench-memories-light.png" width="100%" />
  </picture>
</p>

**3. 人工审核闸门与不可变快照红绿 Diff**（支持多选批量采纳 / 修订 / 暂缓 / 拒绝）

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workbench-review-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/workbench-review-light.png" />
    <img alt="Agent Memory 本地工作台 — 人工审核与快照 Diff" src="docs/assets/workbench-review-light.png" width="100%" />
  </picture>
</p>

---

## 零克隆 `npx` 一键使用

主包**零第三方运行时依赖（含严格 TypeScript 编译的 v4.0 认知内核与预构建 React + shadcn/ui 工作台仅 ~368 KB，支持 Node.js >= 22.13 / 24 / 25+）**，无需 `git clone`，直接通过 GitHub 运行 `npx`：

```bash
# 1. 一键为 Claude Code、Codex 与 Antigravity 注册 MCP（自动避免绑定临时缓存路径）
npx -y github:jk-craft/agent-memory install --all

# 2. 在业务仓库一键初始化 & 启动本地 Web 审核台
npx -y github:jk-craft/agent-memory init --project my-app
npx -y github:jk-craft/agent-memory ui
```

也可以直接在任意 MCP 客户端（Claude Code / Codex / Antigravity / Cursor / Windsurf / Claude Desktop）配置：

```json
{
  "mcpServers": {
    "agent-memory": {
      "command": "npx",
      "args": ["-y", "github:jk-craft/agent-memory", "mcp"]
    }
  }
}
```

### 本地克隆 + 自动检测下载 Node.js 24（`scripts/install.sh`）

如果本机尚未安装 Node.js 24，克隆后运行 `scripts/install.sh`，脚本会自动扫描 `PATH`、NVM、fnm、mise、asdf、Volta、Homebrew，**缺失则自动替你下载安装 Node.js 24**（可加 `--no-auto-install` 关闭或 `--dry-run` 预览）：

```bash
git clone https://github.com/jk-craft/agent-memory.git
cd agent-memory

# 自动检测/安装 Node 24，链接 CLI，并为 Claude Code 和 Codex 注册 MCP
./scripts/install.sh --all

# 可选：同时安装伴生 SKILL.md
./scripts/install.sh --all --with-skill

# 可选：同时自动下载混合语义检索依赖 + 离线 BGE-small-zh-v1.5 模型
./scripts/install.sh --all --with-hybrid
# 国内网络可用镜像加速：HF_ENDPOINT=https://hf-mirror.com ./scripts/install.sh --all --with-hybrid
```

**Windows（PowerShell）：**

```powershell
# 自动检测/安装 Node 24（fnm / nvm-windows / winget），并为 Claude Code、Codex 与 Antigravity 注册 MCP
.\scripts\install.ps1 --all
# 或零克隆 npx 一键注册：
npx -y github:jk-craft/agent-memory install --all
```

### 接入其他 MCP 客户端（Cursor / Windsurf / Claude Desktop 等）

一键生成带本机绝对路径的 MCP 配置片段：

```bash
node scripts/cli.cjs mcp-config --client claude
node scripts/cli.cjs mcp-config --client codex
node scripts/cli.cjs mcp-config --client generic   # 适用于 Cursor / Windsurf / Claude Desktop / Antigravity
```

详细接入文档：
- [Claude Code 接入指南（MCP + 可选 Skill）](integrations/claude-code/README.md)
- [OpenAI Codex 接入指南（MCP + 可选 Skill）](integrations/codex/README.md)
- [Google Antigravity 接入指南（MCP + 可选 Skill）](integrations/antigravity/README.md)

---

## 2 分钟快速上手（CLI + 本地 Web 审核台）

```bash
# 1. 在项目根目录一键初始化（零外部依赖，内置 SQLite FTS5）
agent-memory init --scope local --project my-app

# 2. 启动本地 Web 可视化审核台（自动打开 http://127.0.0.1:3456）
agent-memory ui
```

在浏览器里可以直接：
- 表单录入候选记忆并实时跑**隐私/格式预检**
- 一键点击 **整理待审（Dream）**，可视化对每条提案执行**采纳发布 / 修订 / 暂缓 / 拒绝 / 撤回**
- 实时测试 **召回搜索** 与命中来源
- 查看 `doctor --full` 健康自检和全部可选办公插件状态

也可以全程用 CLI 操作：

```bash
CANDIDATE='{"project":"my-app","topic":"cache-lease","kind":"rule","condition":"读取热点配置走只读缓存时","finding":"读路径只校验缓存版本，不主动刷新租约","exception":"正式写入时另行刷新缓存","evidence":"src/CacheService.java:42","aliases":["缓存版本校验"]}'
printf '%s\n' "$CANDIDATE" | agent-memory capture --check
printf '%s\n' "$CANDIDATE" | agent-memory capture
agent-memory dream --include-today
agent-memory pending
agent-memory recall my-app '缓存 刷新租约'
```

---

## MCP 暴露给 AI 的全部能力

连接 `agent-memory-mcp` 后，AI 客户端将获得 14 个结构化 Tools、2 个只读 Resources 与 2 个内置 Prompts：

| MCP Tool | 作用 |
| --- | --- |
| `memory_recall` | 问答前置召回已审核项目记忆（`HIT` / `MISS` / `SAMPLE`） |
| `memory_assess` | 逐条提交相关度判别（`direct` / `lead` / `discard`）并核验原文与源码定位 |
| `memory_feedback` | 登记定稿实际采用的记忆或用户明确纠偏 |
| `memory_capture_check` | 候选记忆结构与隐私/密钥预检（只读不落盘） |
| `memory_capture` | 提交经查证的候选到 `pending` 待审区（永不自动生效） |
| `memory_dream` | 整理候选为提案、去重并汇总跨主题分歧 |
| `memory_pending` | 查看待审与历史提案列表 |
| `memory_review` | 执行负责人明确决定（`accept` / `revise` / `reject` / `defer` / `withdraw`） |
| `memory_stats` | 查看脱敏命中率、采用率与纠偏统计 |
| `memory_doctor` | 执行只读环境、快照、混合检索与插件自检 |
| `memory_drift` | 检测生效记忆的源码证据漂移（缺失/越界/行号偏移/即将过期，只读） |
| `memory_bootstrap` | 从现有 ADR / 架构文档冷启动提取候选记忆（默认预览，`apply=true` 写入待审） |
| `memory_plugins` | 列出全部可选办公软件插件及启用状态 |
| `memory_init` | 经用户确认后初始化工作区记忆库 |

---

## 代码证据漂移检测（Evidence Drift Detection）

每条记忆都绑定了真实源码位置（`file:line`）。当代码重构、增删行或删除文件时，可通过 `agent-memory drift`、MCP 工具 `memory_drift` 或本地 Web 工作台「有效记忆」页签实时核验（只读，不回传源码原文）：

- **`verified`（证据有效）**：文件存在、行号有效，且附近（±10 行）命中关联代码标识
- **`shifted`（行号偏移）**：关联代码标识已移动至其他行（自动给出建议新行号 `suggestedLine` 与偏移量），或附加文档来源失效
- **`out_of_range`（行号越界）**：文件总行数已小于引用行号（仍尝试扫描移动后的标识位置）
- **`missing`（文件缺失）**：引用文件已被删除或重命名
- **`expiringSoon`（临期提醒）**：14 天内到期的规则自动高亮

```bash
agent-memory drift                        # 检测当前工作区全部共享项目
agent-memory drift --project my-app --repo /path/to/repo
```

---

## 公开防幻觉与精准召回评测基准

普通 RAG / 记忆系统即使查不到也会强行返回 Top-K 片段，导致把无关旧规则塞进 Agent 上下文引发幻觉。Agent Memory 的本地 SQLite FTS5 引擎内置覆盖度校验、属性/维度判别与主题防劫持护栏。

可随时在本地运行 `npm run benchmark` 复现（每次 CI 均在 Linux / macOS / Windows 全量跑通）：

| 评测维度 | 通过 / 总数 | 准确率 |
| --- | ---: | ---: |
| 中英文自然问句召回（单核心词 / 多词 / 标识符） | 24 / 24 | 100.0% |
| 属性维度、时长单位（ms/min）与例外边界精准命中 | 16 / 16 | 100.0% |
| 防幻觉：无关问题与空泛词拦截（必须返回 0 条） | 15 / 15 | 100.0% |
| 防幻觉：缺失属性与跨主题属性劫持拦截（必须返回 0 条） | 18 / 18 | 100.0% |
| 严格跨项目隔离（0 越界泄漏） | 10 / 10 | 100.0% |
| **综合成绩** | **83 / 83** | **100.0%** |

- **Recall@1 / Recall@3**：`100.0%` / `100.0%`（40 条中英文正向用例）
- **幻觉率 / 误召回率（False Positive Rate）**：**`0.0%`**（43 条对抗性、缺属性与跨项目负例）
- **本地检索延迟**：**p50 `0.26 ms` · p95 `0.46 ms`**（零外部依赖、100% 离线）—— 源码见 [benchmarks/recall-benchmark.cjs](benchmarks/recall-benchmark.cjs)

---

## 可选办公与通讯软件插件

核心功能完全独立于任何 IM 软件。团队需要推送每日反思报告时，可按需开启内置插件（`agent-memory plugins` 查看）：

| 插件 (`type`) | 区域 | 额外 CLI | 支持能力 |
| --- | --- | --- | --- |
| **`feishu`** | 国内 / 海外 | 无需（Webhook）/ 可选（`lark-cli`） | **飞书 / Lark 自定义机器人 v2 Webhook**（交互卡片 + 官方 HMAC-SHA256 加签），并兼容 `lark-cli` 多维表格/云文档/私聊 |
| **`wecom`** | 国内 | 无需 | 企业微信群机器人 Markdown（内置 4096 UTF-8 字节安全截断） |
| **`dingtalk`** | 国内 | 无需 | 钉钉自定义机器人 Markdown + 官方毫秒时间戳 HMAC-SHA256（`SEC...`）加签 |
| **`slack`** | 海外 / 全球 | 无需 | Slack Incoming Webhooks + Block Kit 卡片与跳转按钮 |
| **`teams`** | 海外 / 全球 | 无需 | Microsoft Teams **Workflows（Power Automate）** Adaptive Card v1.4（HTTP 202） |
| **`discord`** | 海外 / 开源社区 | 无需 | Discord Webhook Embeds（支持 `?thread_id`，HTTP 204） |
| **`webhook`** | 通用 | 无需 | 通用 HTTPS JSON Webhook + HMAC-SHA256 签名头（n8n / Zapier / Make / Mattermost / 自建机器人） |

> 所有 Webhook URL 与密钥**绝不落盘 `config.json`**（仅配置环境变量名 `webhookEnv` / `secretEnv`），强制 HTTPS 白名单、防 SSRF 与按日幂等防重发。详见 [可选插件指南](plugins/README.md)。

---

## 自动沉淀闭环：双向 Hook、定时反思与文档冷启动

### 1. 双向 Hook：对话前自动召回（`UserPromptSubmit`）+ 对话后自动捕获（`Stop`）

- **对话前（`UserPromptSubmit`）**：毫秒级用本地 SQLite FTS5 自动召回相关线索并注入上下文。
- **对话后（`Stop`）**：检测高信号纠偏/踩坑结论（内置 `stop_hook_active` 防死循环 + 去重冷却），支持双模式且**永不自动生效，全部进待审队列**：
  - **`nudge` 轻推模式（默认，零额外 API Key）**：在回合结束前提醒当前 Agent 自行总结并调用 `memory_capture_check → memory_capture` 提交草稿。
  - **`extract` 后台提炼模式（可选本地 Ollama / OpenAI 兼容接口）**：环境变量配置 `AGENT_MEMORY_EXTRACT_MODEL` 与 `AGENT_MEMORY_EXTRACT_URL`（默认本机 `127.0.0.1:11434`），后台提炼结构化候选并通过隐私/格式校验写入待审。

```bash
# 一键输出含「自动召回 + 自动捕获」双向 Hook 的 ~/.claude/settings.json 片段
agent-memory hook config --client claude --with-stop
# 或零克隆 npx 方式：
npx -y github:jk-craft/agent-memory hook config --client claude --with-stop --npx github:jk-craft/agent-memory
```

### 2. 跨平台定时反思守护（`agent-memory schedule`）

一键接入系统原生调度器（macOS `launchd` / Linux `cron` / Windows `schtasks`），每晚自动跑 `dream` 并可选通过已启用的办公插件推送摘要：

```bash
agent-memory schedule install --time 21:00 --notify --dry-run   # 预览生成的系统定时配置
agent-memory schedule install --time 21:00 --notify             # 安装每晚自动反思任务
agent-memory schedule run --notify --dry-run                    # 立即演练一次完整反思周期
```

### 3. 现有文档冷启动导入（`agent-memory bootstrap`）

新仓库空库不知从何填起？自动扫描仓库已有的 `docs/adr/`、`ARCHITECTURE.md`、`CONTRIBUTING.md`、`RUNBOOK.md` 或故障复盘文档，经隐私脱敏预检后批量生成待审候选（同步支持 MCP `memory_bootstrap` 与本地工作台「提交候选」页签可视化预览导入）：

```bash
agent-memory bootstrap --project my-app                  # 只读预览提取结果（不写盘）
agent-memory bootstrap --project my-app --apply          # 批量导入至待审队列（由负责人一键审核）
```

---

## Git PR 驱动的团队共享记忆（零服务器）

中小团队无需搭服务器、无需配飞书，直接用 **GitHub PR** 审核并共享记忆：

```bash
# 1. 将当前生效记忆导出为干净、可 Git Diff 的 JSON + INDEX.md
agent-memory export --out .agent-memory-shared
git add .agent-memory-shared && git commit -m "docs(memory): share verified project rules"

# 2. 团队成员 git pull 后导入：
agent-memory import --from .agent-memory-shared             # 安全模式：进入本地待审队列
agent-memory import --from .agent-memory-shared --approve   # 信任已合入 PR 的仓库：直接生效
```

---

## 环境变量与多语言模型预设

| 环境变量 | 作用 | 解析优先级 / 默认值 |
| --- | --- | --- |
| `AGENT_MEMORY_WORK_DIR` | `.agent-memory/` 持久化根目录 | `AGENT_MEMORY_WORK_DIR` > `CLAUDE_PROJECT_DIR` > `CLAUDE_WORK_DIR` > `CODEX_WORK_DIR` > `cwd` |
| `AGENT_MEMORY_AGENT_ID` | Agent 实例标识 | `AGENT_MEMORY_AGENT_ID` > `AGENT_CONFIG_ID` > `agent_config_id` > `default` |
| `AGENT_MEMORY_SCOPE` | 环境/共享空间名 | 唯一环境自动识别；多环境时须显式指定 |
| `AGENT_MEMORY_TIMEZONE` | IANA 时区（用于跨日汇总与失效日） | 默认 `Asia/Shanghai`（可设为 `UTC`、`America/New_York` 等） |
| `AGENT_MEMORY_NODE24` | 显式指定 Node.js 24 路径 | 自动从 `PATH`、NVM、fnm、mise、asdf、Volta、Homebrew 检测 |

**离线混合检索模型预设**（`./scripts/install.sh --all --with-hybrid --model <预设>`）：
- `bge-small-zh-v1.5`（默认，512 维）：中文及中英混合项目
- `bge-small-en-v1.5`（384 维）：纯英文项目
- `multilingual-e5-small`（384 维）：100+ 语言通用项目

---

## 测试

```bash
# 运行全部自动化测试（MCP + Web UI + CLI + 插件 + 存储 + 检索 + 安全）
npm test
```

---

## 文档导航

- **English README**: [README.md](README.md)
- **接入与插件**: [Claude Code](integrations/claude-code/README.md) | [OpenAI Codex](integrations/codex/README.md) | [Google Antigravity](integrations/antigravity/README.md) | [可选办公插件指南](plugins/README.md)
- **详细规范**: [召回](references/recall.md) | [采信判据](references/adoption.md) | [采集](references/capture.md) | [每日反思](references/dream.md) | [人工审核](references/review.md) | [使用统计](references/usage.md) | [初始化与排障](references/setup.md) | [飞书 SOP](references/feishu.md)
- **伴生 Skill**: [SKILL.md](SKILL.md) | [agents/openai.yaml](agents/openai.yaml)
- **社区与安全**: [贡献指南](CONTRIBUTING.md) | [安全策略](SECURITY.md) | [更新日志](CHANGELOG.md)

---

## License

[MIT](LICENSE)
