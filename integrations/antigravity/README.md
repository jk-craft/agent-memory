# Google Antigravity 接入指南（MCP 推荐 + 可选 Skill）

`agent-memory` 原生支持 **Google Antigravity** 的 MCP Server（`~/.gemini/config/mcp_config.json`）与 Skill 发现机制（`~/.gemini/config/skills/agent-memory` 或项目级 `.agents/skills/agent-memory`）。

---

## 一键安装

```bash
# 自动注册 Antigravity 全局 MCP + 链接 CLI 命令（可追加 --with-skill 同时安装伴生 Skill）
./scripts/install.sh --antigravity --with-skill
```

或手动在 `~/.gemini/config/mcp_config.json` 中添加：

```json
{
  "mcpServers": {
    "agent-memory": {
      "command": "/path/to/node24",
      "args": ["/abs/path/to/agent-memory/scripts/mcp.cjs"]
    }
  }
}
```

也可以用零克隆 `npx` 方式：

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

配置完成后，在 Antigravity 顶部菜单 **Additional Options (...) → MCP Servers** 中即可看到 `agent-memory` 及其 13 个 MCP 工具（`memory_recall`、`memory_assess`、`memory_capture`、`memory_dream`、`memory_review`、`memory_drift` 等）。
