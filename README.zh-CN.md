# Agent Memory

<p align="center">
  <strong>面向 AI 编程 Agent 与研发团队的受控项目长期记忆系统</strong><br/>
  <em>标准 MCP Server · 自动召回 Hook · 本地 Web 工作台 · Git PR 团队共享 · 可插拔办公插件</em>
</p>

<p align="center">
  <a href="https://github.com/jk-craft/agent-memory/actions/workflows/ci.yml"><img src="https://github.com/jk-craft/agent-memory/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D24-339933?logo=node.js&logoColor=white" alt="Node.js >= 24" />
  <img src="https://img.shields.io/badge/MCP-Compatible-2563eb" alt="MCP Compatible" />
  <img src="https://img.shields.io/badge/License-MIT-blue" alt="MIT License" />
  <img src="https://img.shields.io/badge/Dependencies-0%20Runtime-10b981" alt="Zero Runtime Dependencies" />
</p>

<p align="center">
  <a href="README.md">English</a> | <strong>简体中文</strong>
</p>

---

**Agent Memory** 把研发过程中查证过的**业务规则、架构取舍、排障经验与可复用流程**沉淀为**经人工审核、带有效期的不可变记忆快照**。

它不再局限于单一平台的 Skill 形态，而是采用**“一核多形态”**架构——一套纯本地核心引擎，同时提供 4 种接入方式：
- **标准 MCP Server（`agent-memory-mcp`，主力推荐）**：原生兼容 **Claude Code、OpenAI Codex、Google Antigravity、Cursor、Windsurf、Cline、Claude Desktop、VS Code Copilot** 及所有 MCP 客户端。AI 通过标准 JSON Schema 直接调用工具，不再手拼 Bash 命令。
- **本地 Web 工作台（`agent-memory ui`）**：预构建的 **React 19 + shadcn/ui** 本地控制台（零运行时依赖、仅监听 `127.0.0.1`、带 Host/CSRF/CSP 防护）。负责人可可视化执行**采纳 / 修订 / 暂缓 / 拒绝 / 撤回**、跨项目自然问句召回与命中高亮、在线管理项目与 Git PR 同步、配置并演练 7 大办公插件。
- **独立 CLI（`agent-memory`）**：开发和运维可直接在终端执行 `init` / `recall` / `capture` / `dream` / `review` / `doctor` / `plugins`。
- **可选伴生 Skill（`SKILL.md`）**：仍完整保留，支持按需作为 Skill 配合使用。

---

## 整体架构（一核多形态）

```mermaid
flowchart TD
  subgraph Clients["多形态入口（可任选或组合使用）"]
    MCP["标准 MCP Server<br/>Claude Code · Codex · Cursor · Windsurf · Desktop"]
    UI["本地 Web 可视化审核台<br/>agent-memory ui (127.0.0.1)"]
    CLI["独立 CLI &amp; 可选 Skill<br/>agent-memory init / recall / review"]
  end

  MCP --> CORE
  UI --> CORE
  CLI --> CORE

  subgraph CORE["受控本地核心（Node.js 24 + SQLite FTS5 / 可选离线 BGE 混合检索）"]
    R["1. 召回与判别<br/>（记忆仅作线索，防幻觉）"] --> C["2. 脱敏采集<br/>（拦截隐私与凭据）"]
    C --> D["3. 每日反思<br/>（去重与跨主题核对）"]
    D --> H["4. 人工审批发布<br/>（不可变快照 + 失效日）"]
    H --> R
  end

  CORE -. "可选办公软件插件" .-> IM["Slack · Teams · Discord · 飞书<br/>企业微信 · 钉钉 · 通用 Webhook"]
```

---

## 零克隆 `npx` 一键使用

主包**零第三方运行时依赖（含预构建 React + shadcn/ui 工作台仅 ~280 KB）**，无需 `git clone`，直接通过 GitHub 运行 `npx`：

```bash
# 1. 一键为 Claude Code & Codex 注册 MCP（使用 npx 方式，不绑定临时缓存路径）
npx -y github:jk-craft/agent-memory install --all --npx github:jk-craft/agent-memory

# 2. 在业务仓库一键初始化 & 启动本地 Web 审核台
npx -y github:jk-craft/agent-memory init --project my-app
npx -y github:jk-craft/agent-memory ui
```

也可以直接在任意 MCP 客户端（Claude Code / Codex / Cursor / Windsurf / Claude Desktop）配置：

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

连接 `agent-memory-mcp` 后，AI 客户端将获得 12 个结构化 Tools、2 个只读 Resources 与 2 个内置 Prompts：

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
| `memory_plugins` | 列出全部可选办公软件插件及启用状态 |
| `memory_init` | 经用户确认后初始化工作区记忆库 |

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

## 自动召回 Hook（无感注入上下文）

不必只靠 AI 自觉调用 `memory_recall`——在 Claude Code 中挂载轻量 `UserPromptSubmit` Hook，每次发问自动在 15ms 内用 SQLite FTS5 召回相关记忆线索并注入上下文：

```bash
# 一键输出 ~/.claude/settings.json 所需的 Hook 配置
agent-memory hook config --client claude
# 或零克隆 npx 方式：
npx -y github:jk-craft/agent-memory hook config --client claude --npx github:jk-craft/agent-memory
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
