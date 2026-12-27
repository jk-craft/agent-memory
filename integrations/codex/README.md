# OpenAI Codex 接入指南（MCP 推荐 + 可选 Skill）

推荐以 **MCP Server** 方式接入 OpenAI Codex CLI / Codex App：Codex 可直接调用 `memory_recall`、`memory_assess`、`memory_capture` 等标准 MCP 工具；人工审批与日常管理直接通过 `agent-memory ui` 本地浏览器控制台完成。

---

## 方式一：MCP Server（推荐）

### 1. 一键自动安装（自动检测/下载 Node 24 + 注册 Codex MCP）

```bash
./scripts/install.sh --codex
```

脚本会自动执行 `codex mcp add`，若本机尚未安装 `codex` CLI 则自动生成并写入 `~/.codex/config.toml`。

也可以手动生成配置并粘贴到 `~/.codex/config.toml`：

```bash
node scripts/cli.cjs mcp-config --client codex
```

示例 `~/.codex/config.toml`：

```toml
[mcp_servers.agent-memory]
command = "/path/to/node24"
args = ["/abs/path/to/agent-memory/scripts/mcp.cjs"]
```

### 2. 初始化与本地 Web 审核台

```bash
# 在项目目录初始化
agent-memory init --scope local --project my-project

# 打开本地 Web 审核台（127.0.0.1:3456）
agent-memory ui
```

### 3. 与 Claude Code 共享或隔离记忆

- **共用同一份记忆库（默认）**：Claude Code 与 Codex 在同一仓库运行时默认都使用 `agentId = default`，两边审批生效的记忆互通。
- **独立隔离**：在环境变量或 MCP `env` 中分别设置 `AGENT_MEMORY_AGENT_ID=codex` 与 `AGENT_MEMORY_AGENT_ID=claude-code`。

### 4. 可选：在 `AGENTS.md` 中提醒优先调用 MCP

```markdown
## Project Memory (agent-memory MCP)
- Before analyzing this repository's source code, business rules, design tradeoffs, or debugging issues, call `memory_recall` first, evaluate candidates with `memory_assess`, and verify against current code.
- Capture verified reusable findings via `memory_capture_check` -> `memory_capture` for human review.
```

---

## 方式二：同时启用伴生 Skill（可选）

`agent-memory` 同时内置 `SKILL.md` 与 [`agents/openai.yaml`](../../agents/openai.yaml)（支持 `$agent-memory` 调用），如需同时启用：

```bash
./scripts/install.sh --codex --with-skill
# 或仓库级安装：./scripts/install-skill.sh --codex --project /path/to/your-repo
```
