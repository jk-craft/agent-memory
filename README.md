# Agent Memory

<p align="center">
  <strong>Governed Long-Term Project Memory for Coding Agents &amp; Engineering Teams</strong><br/>
  <em>MCP Server · Auto-Recall Hooks · Local Web Workbench · Git PR Sync · Pluggable IM Connectors</em>
</p>

<p align="center">
  <a href="https://github.com/jk-craft/agent-memory/actions/workflows/ci.yml"><img src="https://github.com/jk-craft/agent-memory/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D24-339933?logo=node.js&logoColor=white" alt="Node.js >= 24" />
  <img src="https://img.shields.io/badge/MCP-Compatible-2563eb" alt="MCP Compatible" />
  <img src="https://img.shields.io/badge/License-MIT-blue" alt="MIT License" />
  <img src="https://img.shields.io/badge/Dependencies-0%20Runtime-10b981" alt="Zero Runtime Dependencies" />
</p>

<p align="center">
  <strong>English</strong> | <a href="README.zh-CN.md">简体中文</a>
</p>

---

**Agent Memory** turns verified engineering knowledge — business rules, architectural decisions, troubleshooting playbooks, and reusable procedures — into **human-reviewed, immutable memory snapshots**.

Instead of locking you into a single Agent Skill format or prompt hack, **one local-first core engine** powers multiple interfaces out of the box:
- **Standard MCP Server (`agent-memory-mcp`)** — works natively in **Claude Code, OpenAI Codex, Google Antigravity, Cursor, Windsurf, Cline, Claude Desktop, VS Code Copilot**, and any MCP client with structured JSON-Schema tools (no brittle shell command construction).
- **Local Web Workbench (`agent-memory ui`)** — prebuilt **React 19 + shadcn/ui** browser console served with **zero runtime dependencies** (`127.0.0.1` loopback-only, CSRF/Host/CSP protected) for humans to review proposals (`Accept` / `Revise` / `Defer` / `Reject` / `Withdraw`), run live cross-project recall with term highlighting, manage projects & Git PR sync, and configure/preview optional IM plugins.
- **Standalone CLI (`agent-memory`)** — ergonomic terminal commands (`init`, `recall`, `capture`, `dream`, `review`, `doctor`, `plugins`) for developers, CI pipelines, and scripts.
- **Optional Companion Skill (`SKILL.md`)** — still included for users who also want Skill-based workflows.

---

## Architecture (One Core, Multi-Interface)

```mermaid
flowchart TD
  subgraph Clients["Interfaces (Choose Any or Combine)"]
    MCP["MCP Server<br/>Claude Code · Codex · Cursor · Windsurf · Desktop"]
    UI["Local Web Review Console<br/>agent-memory ui (127.0.0.1)"]
    CLI["Standalone CLI &amp; Optional Skill<br/>agent-memory init / recall / review"]
  end

  MCP --> CORE
  UI --> CORE
  CLI --> CORE

  subgraph CORE["Governed Local Core (Node.js 24 + SQLite FTS5 / Optional BGE Hybrid)"]
    R["1. Recall &amp; Assess<br/>(Leads, never blind truth)"] --> C["2. Sanitized Capture<br/>(Blocks PII / secrets)"]
    C --> D["3. Daily Dream<br/>(Dedup &amp; conflict check)"]
    D --> H["4. Human Review<br/>(Immutable snapshots + expiry)"]
    H --> R
  end

  CORE -. "Optional Plugins" .-> IM["Slack · Teams · Discord · Feishu/Lark<br/>WeCom · DingTalk · Generic Webhook"]
```

---

## Zero-Clone `npx` & One-Command Setup

The package has **zero runtime dependencies (~280 KB packed, including the prebuilt React + shadcn/ui Workbench)** — you can run it straight from GitHub via `npx` without cloning:

```bash
# 1. Register MCP server for Claude Code & Codex (never hardcodes temporary _npx cache paths)
npx -y github:jk-craft/agent-memory install --all --npx github:jk-craft/agent-memory

# 2. Initialize your project & open the Local Web Review Console
npx -y github:jk-craft/agent-memory init --project my-app
npx -y github:jk-craft/agent-memory ui
```

Or configure any MCP client directly (Claude Code, Codex, Cursor, Windsurf, Claude Desktop):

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

### Local Clone + Auto-Install Node.js 24 (`scripts/install.sh`)

If your machine doesn't have Node.js 24 yet, clone and run `scripts/install.sh` — it **automatically detects and downloads Node.js 24** across `PATH`, `nvm`, `fnm`, `mise`, `asdf`, `volta`, and Homebrew (use `--no-auto-install` to opt out, or `--dry-run` to preview):

```bash
git clone https://github.com/jk-craft/agent-memory.git
cd agent-memory

# Auto-detect/install Node 24, link CLI, and register MCP for Claude Code & Codex
./scripts/install.sh --all

# Optional: also install the companion SKILL.md skill
./scripts/install.sh --all --with-skill

# Optional: auto-download hybrid semantic search deps + offline BGE model
./scripts/install.sh --all --with-hybrid
# (China HuggingFace mirror: HF_ENDPOINT=https://hf-mirror.com ./scripts/install.sh --all --with-hybrid)
```

### Connecting Any MCP Client (Cursor, Windsurf, Claude Desktop, etc.)

Print the exact ready-to-paste MCP configuration for your environment:

```bash
node scripts/cli.cjs mcp-config --client claude
node scripts/cli.cjs mcp-config --client codex
node scripts/cli.cjs mcp-config --client generic   # Cursor / Windsurf / Claude Desktop / Antigravity
```

Client guides:
- [Claude Code Setup (MCP + Optional Skill)](integrations/claude-code/README.md)
- [OpenAI Codex Setup (MCP + Optional Skill)](integrations/codex/README.md)
- [Google Antigravity Setup (MCP + Optional Skill)](integrations/antigravity/README.md)

---

## 2-Minute Quick Start (CLI + Web Review Console)

```bash
# 1. Initialize your project's local memory store (zero external deps, SQLite FTS5)
agent-memory init --scope local --project my-app

# 2. Launch the Local Web Review Console in your browser (127.0.0.1:3456)
agent-memory ui
```

In the Web UI you can:
- Submit a verified candidate with live privacy/secret pre-check (`capture --check`)
- Run **Consolidate (Dream)** and visually **Accept / Revise / Defer / Reject / Withdraw** proposals
- Test live **Recall Search** against active snapshots
- Inspect `doctor --full` health checks and optional IM plugins

Prefer pure terminal? Every action also works from CLI:

```bash
CANDIDATE='{"project":"my-app","topic":"cache-lease","kind":"rule","condition":"Reading hot config via read-only cache","finding":"Read path validates cache version only without refreshing lease","exception":"Write path refreshes lease separately","evidence":"src/CacheService.java:42","aliases":["cache-check"]}'
printf '%s\n' "$CANDIDATE" | agent-memory capture --check
printf '%s\n' "$CANDIDATE" | agent-memory capture
agent-memory dream --include-today
agent-memory pending
agent-memory recall my-app 'cache lease'
```

---

## MCP Tools Exposed to AI Agents

When connected via MCP (`agent-memory-mcp`), your AI agent receives structured tools, resources, and prompts:

| Tool | Purpose |
| --- | --- |
| `memory_recall` | Recall approved project memories (`HIT` / `MISS` / `SAMPLE`) before analyzing code |
| `memory_assess` | Submit per-candidate verdicts (`direct` / `lead` / `discard`) and fetch verified quotes + `evidence` |
| `memory_feedback` | Log adopted memories or explicit user corrections for a tracked `usageId` |
| `memory_capture_check` | Dry-run schema & PII/secret check (no writes) |
| `memory_capture` | Submit a verified candidate into the `pending` queue (never auto-published) |
| `memory_dream` | Consolidate candidates, deduplicate, and surface cross-topic conflicts |
| `memory_pending` | List pending & historical proposals |
| `memory_review` | Apply explicit owner decision (`accept` / `revise` / `reject` / `defer` / `withdraw`) |
| `memory_stats` | Read-only anonymized hit-rate & adoption-rate metrics |
| `memory_doctor` | Read-only environment, SQLite, hybrid model, and plugin diagnostics |
| `memory_plugins` | List optional office & IM plugins and enabled state |
| `memory_init` | Initialize a workspace after explicit user confirmation |

Built-in MCP Resources: `memory://status`, `memory://plugins`
Built-in MCP Prompts: `project-qa-with-memory`, `daily-memory-dream`

---

## Optional Office & IM Plugins

Everything above runs **100% locally** with no chat app required. When your team wants daily report notifications or review workflows, enable any optional plugin (`agent-memory plugins`):

| Plugin (`type`) | Region | Extra CLI | Capabilities |
| --- | --- | --- | --- |
| **`feishu`** | CN / Global | None (Webhook) / Optional (`lark-cli`) | **Feishu / Lark Custom Bot v2 Webhook** (`open.feishu.cn` / `open.larksuite.com`, Interactive Card + HMAC-SHA256) + optional full `lark-cli` Bitable/Docx/DM |
| **`wecom`** | China | None | WeCom (企业微信) Robot Markdown with UTF-8 4096-byte safe truncation |
| **`dingtalk`** | China | None | DingTalk (钉钉) Robot Markdown + HMAC-SHA256 (`SEC...`) signing |
| **`slack`** | Global | None | Slack Incoming Webhooks + Block Kit cards & action buttons |
| **`teams`** | Global | None | Microsoft Teams **Workflows (Power Automate)** Adaptive Card v1.4 (HTTP 202) |
| **`discord`** | Global | None | Discord Webhook Embeds (`?thread_id` supported, HTTP 204) |
| **`webhook`** | Global | None | Generic HTTPS JSON Webhook + HMAC-SHA256 header (n8n, Zapier, Make, Mattermost, custom bots) |

> Webhook URLs and signing secrets are **never stored in `config.json`** — only env var names (`webhookEnv`, `secretEnv`). Strict HTTPS host allowlists, SSRF blocking, and daily idempotent send locks apply to every plugin. See [Optional Plugins Guide](plugins/README.md).

---

## Auto-Recall Hooks (Zero-Effort Context Injection)

Don't rely only on the AI remembering to call `memory_recall`. Attach the lightweight `UserPromptSubmit` hook in Claude Code so every relevant coding question automatically recalls verified leads (< 15ms via SQLite FTS5) and injects them into context:

```bash
# Print ready-to-paste ~/.claude/settings.json hook config
agent-memory hook config --client claude
# Or with zero-clone npx:
npx -y github:jk-craft/agent-memory hook config --client claude --npx github:jk-craft/agent-memory
```

---

## Git PR-Driven Team Memory Sharing (Zero-Server)

Small & medium teams can share and review approved memories directly through **GitHub Pull Requests** — no database server or Feishu required:

```bash
# 1. Export active approved memories into clean, git-diffable JSON + INDEX.md
agent-memory export --out .agent-memory-shared
git add .agent-memory-shared && git commit -m "docs(memory): share verified project rules"

# 2. Teammates pull and import:
agent-memory import --from .agent-memory-shared             # Safe mode: lands in pending review queue
agent-memory import --from .agent-memory-shared --approve   # Trusted PR-merged repo: activates immediately
```

---

## Environment Variables & Multilingual Models

Works out of the box with **zero env vars** (`agentId = default`, `workDir = cwd`). Override when needed:

| Variable | Purpose | Resolution Order / Default |
| --- | --- | --- |
| `AGENT_MEMORY_WORK_DIR` | Persistent `.agent-memory/` root | `AGENT_MEMORY_WORK_DIR` > `CLAUDE_PROJECT_DIR` > `CLAUDE_WORK_DIR` > `CODEX_WORK_DIR` > `cwd` |
| `AGENT_MEMORY_AGENT_ID` | Agent instance ID | `AGENT_MEMORY_AGENT_ID` > `AGENT_CONFIG_ID` > `agent_config_id` > `default` |
| `AGENT_MEMORY_SCOPE` | Environment / workspace scope | Auto-detected when unique; required when multiple scopes exist |
| `AGENT_MEMORY_TIMEZONE` | IANA timezone for daily rollups & expiry | Default `Asia/Shanghai` (e.g. `UTC`, `America/New_York`, `Europe/London`) |
| `AGENT_MEMORY_NODE24` | Explicit Node.js 24 path | Auto-detected across `PATH`, NVM, fnm, mise, asdf, Volta, Homebrew |

**Offline Hybrid Embedding Model Presets** (`./scripts/install.sh --all --with-hybrid --model <preset>`):
- `bge-small-zh-v1.5` *(default, 512-dim)* — Chinese & zh/en mixed repos
- `bge-small-en-v1.5` *(384-dim)* — English repos
- `multilingual-e5-small` *(384-dim)* — 100+ languages

---

## Testing

```bash
# Run full test suite (MCP + Web UI + CLI + Plugins + Storage + Retrieval + Security)
npm test
```

---

## Documentation Index

- **中文文档**: [README.zh-CN.md](README.zh-CN.md)
- **Integrations**: [Claude Code](integrations/claude-code/README.md) | [OpenAI Codex](integrations/codex/README.md) | [Google Antigravity](integrations/antigravity/README.md) | [Optional Plugins](plugins/README.md)
- **Detailed SOPs**: [Recall](references/recall.md) | [Adoption Criteria](references/adoption.md) | [Capture](references/capture.md) | [Daily Dream](references/dream.md) | [Human Review](references/review.md) | [Usage Stats](references/usage.md) | [Setup & Doctor](references/setup.md) | [Feishu SOP](references/feishu.md)
- **Companion Skill**: [SKILL.md](SKILL.md) | [agents/openai.yaml](agents/openai.yaml)
- **Project Policies**: [Contributing](CONTRIBUTING.md) | [Security](SECURITY.md) | [Changelog](CHANGELOG.md)

---

## License

[MIT](LICENSE)
