# Claude Code 接入指南（MCP 推荐 + 可选 Skill）

推荐以 **MCP Server** 方式接入 Claude Code：所有记忆能力（`memory_recall`、`memory_assess`、`memory_capture`、`memory_dream`、`memory_review` 等）以结构化 JSON Schema 工具直接暴露给 Claude，无需拼接 Bash 命令；人工审核可直接用 `agent-memory ui` 本地可视化页面完成。

---

## 方式一：MCP Server（推荐）

### 1. 一键自动安装（自动检测/下载 Node 24 + 注册 MCP）

```bash
./scripts/install.sh --claude
```

或者手动注册：

```bash
# 生成带本机路径的精确命令与 JSON 配置
node scripts/cli.cjs mcp-config --client claude

# 直接使用 claude CLI 注册（用户级，所有项目生效）
claude mcp add -s user agent-memory -- /path/to/node24 /abs/path/to/agent-memory/scripts/mcp.cjs
```

### 2. 项目级 `.mcp.json`（推荐给团队共享仓库）

在业务仓库根目录创建 `.mcp.json`（若用全局 `agent-memory-mcp` 命令）：

```json
{
  "mcpServers": {
    "agent-memory": {
      "command": "agent-memory-mcp"
    }
  }
}
```

### 3. 初始化与可视化审核

```bash
# 在项目目录初始化
agent-memory init --scope local --project my-project

# 打开本地 Web 审核台（采纳/修订/拒绝/测试召回）
agent-memory ui
```

### 4. 可选：跨仓库共享配置

如需多个代码仓库共享同一份记忆库，可在 `~/.claude/settings.json` 中固定目录：

```json
{
  "env": {
    "AGENT_MEMORY_WORK_DIR": "/Users/yourname/agent-memory-home",
    "AGENT_MEMORY_AGENT_ID": "claude-code",
    "AGENT_MEMORY_SCOPE": "team"
  }
}
```

### 5. 可选：在 `CLAUDE.md` 中提醒优先调用 MCP

```markdown
## Project Memory (agent-memory MCP)
- Before analyzing this project's source code, business rules, architectural decisions, or troubleshooting issues, call `memory_recall` first, evaluate hits with `memory_assess`, and verify against live code.
- Capture verified, reusable lessons via `memory_capture_check` -> `memory_capture` (never auto-publish without owner review).
```

---

## 方式二：同时启用伴生 Skill（可选）

如果你还希望 Claude Code 读取完整的 SOP 提示词规范，可附加安装 Skill：

```bash
./scripts/install.sh --claude --with-skill
# 或仅安装 Skill：./scripts/install-skill.sh --claude
```
