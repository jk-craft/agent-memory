#!/usr/bin/env bash
set -euo pipefail

# Universal Agent Memory Installer (MCP Server + CLI + Optional Skill + Auto Node 24 Bootstrap)
#
# - Auto-detects Node.js 24+ across PATH / nvm / fnm / mise / asdf / volta / Homebrew
# - Auto-downloads & installs Node.js 24 if missing (disable with --no-auto-install)
# - Registers MCP server for Claude Code and/or OpenAI Codex (--claude / --codex / --all)
# - Optionally installs local CLI symlinks (~/.local/bin/agent-memory & agent-memory-mcp) (--link-cli)
# - Optionally installs legacy/companion SKILL.md mode (--with-skill)
# - Optionally downloads hybrid semantic search deps + offline BGE model (--with-hybrid)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
NVM_INSTALL_VERSION="v0.40.3"

TARGET_CLAUDE=false
TARGET_CODEX=false
TARGET_ANTIGRAVITY=false
WITH_SKILL=false
WITH_HYBRID=false
LINK_CLI=true
AUTO_INSTALL=true
DRY_RUN=false
INIT_SCOPE="local"
INIT_PROJECT=""
MODEL_PRESET="bge-small-zh-v1.5"
NPX_SPEC=""
IN_NPX_CACHE=false
if [[ "$REPO_ROOT" == *"/_npx/"* ]]; then
  IN_NPX_CACHE=true
fi

usage() {
  cat <<'EOF'
Usage: install.sh [OPTIONS]

Client setup (MCP Server — recommended, works without Skill mode):
  --claude               Register MCP server for Claude Code
  --codex                Register MCP server for OpenAI Codex
  --antigravity          Register MCP server for Google Antigravity (~/.gemini/config/mcp_config.json)
  --all                  Register MCP server for Claude Code, OpenAI Codex, and Antigravity (default if none given)
  --npx SPEC             Register MCP using `npx -y <SPEC> mcp` (e.g. github:jk-craft/agent-memory)
                         instead of hardcoding a local checkout path (recommended when invoked via npx)

Optional extras:
  --with-skill           Also install SKILL.md companion skill for selected client(s)
  --with-hybrid          Auto-download hybrid search npm deps & offline BGE-small-zh-v1.5 model
  --no-link-cli          Skip symlinking `agent-memory` & `agent-memory-mcp` into ~/.local/bin
  --no-auto-install      Do not auto-download Node.js 24 if missing
  --scope NAME           Scope name for --with-hybrid bootstrap (default: local)
  --project-name NAME    Project name for --with-hybrid bootstrap (default: current dir basename)
  --model PRESET         Embedding model preset for --with-hybrid:
                         bge-small-zh-v1.5 (default) | bge-small-en-v1.5 | multilingual-e5-small
  --dry-run              Preview detected environment & planned actions without making changes
  -h, --help             Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --claude)          TARGET_CLAUDE=true; shift ;;
    --codex)           TARGET_CODEX=true; shift ;;
    --antigravity)     TARGET_ANTIGRAVITY=true; shift ;;
    --all)             TARGET_CLAUDE=true; TARGET_CODEX=true; TARGET_ANTIGRAVITY=true; shift ;;
    --npx)             NPX_SPEC="${2:?Missing value for --npx}"; shift 2 ;;
    --with-skill)      WITH_SKILL=true; shift ;;
    --with-hybrid)     WITH_HYBRID=true; shift ;;
    --no-link-cli)     LINK_CLI=false; shift ;;
    --no-auto-install) AUTO_INSTALL=false; shift ;;
    --scope)           INIT_SCOPE="${2:?Missing value for --scope}"; shift 2 ;;
    --project-name)    INIT_PROJECT="${2:?Missing value for --project-name}"; shift 2 ;;
    --model)           MODEL_PRESET="${2:?Missing value for --model}"; shift 2 ;;
    --dry-run)         DRY_RUN=true; shift ;;
    -h|--help)         usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

if [[ "$IN_NPX_CACHE" == true && -z "$NPX_SPEC" ]]; then
  echo "[env] Detected ephemeral npx cache ($REPO_ROOT)." >&2
  echo "[env] Pass --npx github:jk-craft/agent-memory (or --npx <npm-pkg>) so MCP config never points into a temporary npx cache." >&2
  exit 1
fi

if [[ "$TARGET_CLAUDE" == false && "$TARGET_CODEX" == false && "$TARGET_ANTIGRAVITY" == false ]]; then
  TARGET_CLAUDE=true
  TARGET_CODEX=true
  TARGET_ANTIGRAVITY=true
fi

# ---------- 1. Detect or auto-install Node.js 24 ----------

is_node24() {
  local bin="$1"
  [[ -n "$bin" && -x "$bin" ]] || return 1
  local ver
  ver="$("$bin" --version 2>/dev/null || true)"
  [[ "$ver" =~ ^v24\.[0-9]+\.[0-9]+$ ]]
}

detect_node24() {
  if [[ -n "${AGENT_MEMORY_NODE24:-}" ]] && is_node24 "$AGENT_MEMORY_NODE24"; then
    echo "$AGENT_MEMORY_NODE24"; return 0
  fi
  if command -v node >/dev/null 2>&1; then
    local cur; cur="$(command -v node)"
    if is_node24 "$cur"; then echo "$cur"; return 0; fi
  fi
  local nvm_dir="${NVM_DIR:-$HOME/.nvm}"
  local candidate
  for dir in \
    "$nvm_dir/versions/node" \
    "$HOME/.local/share/fnm/node-versions" \
    "$HOME/Library/Application Support/fnm/node-versions" \
    "$HOME/.fnm/node-versions" \
    "$HOME/.local/share/mise/installs/node" \
    "$HOME/.asdf/installs/nodejs" \
    "$HOME/.volta/tools/image/node"; do
    [[ -d "$dir" ]] || continue
    while IFS= read -r entry; do
      for rel in "bin/node" "installation/bin/node"; do
        candidate="$dir/$entry/$rel"
        if is_node24 "$candidate"; then echo "$candidate"; return 0; fi
      done
    done < <(ls -1 "$dir" 2>/dev/null | grep -E '^v?24\.' | sort -rV || true)
  done
  for candidate in \
    "/opt/homebrew/opt/node@24/bin/node" \
    "/usr/local/opt/node@24/bin/node" \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node"; do
    if is_node24 "$candidate"; then echo "$candidate"; return 0; fi
  done
  return 1
}

auto_install_node24() {
  local nvm_dir="${NVM_DIR:-$HOME/.nvm}"
  if [[ -s "$nvm_dir/nvm.sh" ]]; then
    echo "[env] Node.js 24 missing; installing via NVM..."
    [[ "$DRY_RUN" == true ]] && { echo "[dry-run] Would run: nvm install 24"; return 0; }
    # shellcheck disable=SC1090
    source "$nvm_dir/nvm.sh" && nvm install 24; return 0
  fi
  if command -v fnm >/dev/null 2>&1; then
    echo "[env] Node.js 24 missing; installing via fnm..."
    [[ "$DRY_RUN" == true ]] && { echo "[dry-run] Would run: fnm install 24"; return 0; }
    fnm install 24; return 0
  fi
  if command -v mise >/dev/null 2>&1; then
    echo "[env] Node.js 24 missing; installing via mise..."
    [[ "$DRY_RUN" == true ]] && { echo "[dry-run] Would run: mise install node@24"; return 0; }
    mise install node@24; return 0
  fi
  if command -v brew >/dev/null 2>&1; then
    echo "[env] Node.js 24 missing; installing via Homebrew (node@24)..."
    [[ "$DRY_RUN" == true ]] && { echo "[dry-run] Would run: brew install node@24"; return 0; }
    brew install node@24; return 0
  fi
  if command -v curl >/dev/null 2>&1; then
    echo "[env] Node.js 24 missing; installing NVM ($NVM_INSTALL_VERSION) + Node.js 24..."
    [[ "$DRY_RUN" == true ]] && { echo "[dry-run] Would install NVM $NVM_INSTALL_VERSION and run: nvm install 24"; return 0; }
    PROFILE=/dev/null curl -fsSL "https://raw.githubusercontent.com/nvm-sh/nvm/${NVM_INSTALL_VERSION}/install.sh" | bash
    export NVM_DIR="$HOME/.nvm"
    # shellcheck disable=SC1091
    source "$NVM_DIR/nvm.sh" && nvm install 24; return 0
  fi
  echo "[env] Error: Node.js 24 is required and no auto-installer was found." >&2
  exit 1
}

NODE24_BIN=""
if NODE24_BIN="$(detect_node24)"; then
  echo "[env] Detected Node.js 24: $NODE24_BIN ($("$NODE24_BIN" --version))"
else
  if [[ "$AUTO_INSTALL" == false ]]; then
    echo "[env] Node.js 24 not found (--no-auto-install set)." >&2
    exit 1
  fi
  auto_install_node24
  if [[ "$DRY_RUN" == false ]]; then
    NODE24_BIN="$(detect_node24)" || { echo "[env] Failed to locate Node.js 24 after install." >&2; exit 1; }
    echo "[env] Installed Node.js 24: $NODE24_BIN ($("$NODE24_BIN" --version))"
  else
    NODE24_BIN="<installed-node24>"
  fi
fi

MCP_SCRIPT="$REPO_ROOT/scripts/mcp.cjs"
CLI_SCRIPT="$REPO_ROOT/scripts/cli.cjs"

# ---------- 2. Link standalone CLI commands ----------

if [[ "$LINK_CLI" == true ]]; then
  if [[ "$IN_NPX_CACHE" == true || -n "$NPX_SPEC" ]]; then
    echo "[CLI] Skipping symlink into ephemeral npx cache. For a permanent global command, run: npm i -g ${NPX_SPEC:-agent-memory}"
  else
    BIN_DIR="${HOME}/.local/bin"
    if [[ "$DRY_RUN" == true ]]; then
      echo "[dry-run] [CLI] Would symlink $BIN_DIR/agent-memory -> $CLI_SCRIPT"
      echo "[dry-run] [CLI] Would symlink $BIN_DIR/agent-memory-mcp -> $MCP_SCRIPT"
    else
      mkdir -p "$BIN_DIR"
      ln -sf "$CLI_SCRIPT" "$BIN_DIR/agent-memory"
      ln -sf "$MCP_SCRIPT" "$BIN_DIR/agent-memory-mcp"
      echo "[CLI] Linked $BIN_DIR/agent-memory and $BIN_DIR/agent-memory-mcp"
    fi
  fi
fi

# ---------- 3. Register MCP Server for Claude Code & Codex ----------

if [[ -n "$NPX_SPEC" ]]; then
  MCP_CMD="npx"
  MCP_ARGS=(-y "$NPX_SPEC" mcp)
else
  MCP_CMD="$NODE24_BIN"
  MCP_ARGS=("$MCP_SCRIPT")
fi

register_claude_mcp() {
  if command -v claude >/dev/null 2>&1; then
    if [[ "$DRY_RUN" == true ]]; then
      echo "[dry-run] [Claude Code MCP] Would run: claude mcp add -s user agent-memory -- \"$MCP_CMD\" ${MCP_ARGS[*]}"
    else
      claude mcp remove -s user agent-memory >/dev/null 2>&1 || true
      claude mcp add -s user agent-memory -- "$MCP_CMD" "${MCP_ARGS[@]}"
      echo "[Claude Code MCP] Registered user-scoped MCP server 'agent-memory'"
    fi
  else
    echo "[Claude Code MCP] 'claude' CLI not found on PATH. Add this to ~/.claude.json or .mcp.json:"
    if [[ -n "$NPX_SPEC" ]]; then
      "$NODE24_BIN" "$CLI_SCRIPT" mcp-config --client generic --npx "$NPX_SPEC" 2>/dev/null || \
        printf '{"mcpServers":{"agent-memory":{"command":"npx","args":["-y","%s","mcp"]}}}\n' "$NPX_SPEC"
    else
      "$NODE24_BIN" "$CLI_SCRIPT" mcp-config --client generic 2>/dev/null || \
        printf '{"mcpServers":{"agent-memory":{"command":"%s","args":["%s"]}}}\n' "$NODE24_BIN" "$MCP_SCRIPT"
    fi
  fi
}

register_codex_mcp() {
  if command -v codex >/dev/null 2>&1; then
    if [[ "$DRY_RUN" == true ]]; then
      echo "[dry-run] [Codex MCP] Would run: codex mcp add agent-memory -- \"$MCP_CMD\" ${MCP_ARGS[*]}"
    else
      codex mcp remove agent-memory >/dev/null 2>&1 || true
      codex mcp add agent-memory -- "$MCP_CMD" "${MCP_ARGS[@]}"
      echo "[Codex MCP] Registered MCP server 'agent-memory'"
    fi
  else
    local cfg="$HOME/.codex/config.toml"
    if [[ "$DRY_RUN" == true ]]; then
      echo "[dry-run] [Codex MCP] 'codex' CLI not on PATH; would append [mcp_servers.agent-memory] ($MCP_CMD ${MCP_ARGS[*]}) to $cfg"
    else
      mkdir -p "$(dirname "$cfg")"
      if [[ -f "$cfg" ]] && grep -q '^\[mcp_servers\.agent-memory\]' "$cfg"; then
        echo "[Codex MCP] [mcp_servers.agent-memory] already exists in $cfg (unchanged)"
      else
        {
          echo ""
          if [[ -n "$NPX_SPEC" ]]; then
            "$NODE24_BIN" "$CLI_SCRIPT" mcp-config --client codex --npx "$NPX_SPEC" | tail -n +2
          else
            "$NODE24_BIN" "$CLI_SCRIPT" mcp-config --client codex | tail -n +2
          fi
        } >> "$cfg"
        echo "[Codex MCP] Appended [mcp_servers.agent-memory] to $cfg"
      fi
    fi
  fi
}

register_antigravity_mcp() {
  local cfg="$HOME/.gemini/config/mcp_config.json"
  if [[ "$DRY_RUN" == true ]]; then
    echo "[dry-run] [Antigravity MCP] Would merge mcpServers.agent-memory ($MCP_CMD ${MCP_ARGS[*]}) into $cfg"
    return 0
  fi
  mkdir -p "$(dirname "$cfg")"
  "$NODE24_BIN" - "$cfg" "$MCP_CMD" "${MCP_ARGS[@]}" <<'NODE'
const fs = require('node:fs')
const [cfgPath, command, ...args] = process.argv.slice(2)
let data = {}
if (fs.existsSync(cfgPath)) {
  const raw = fs.readFileSync(cfgPath, 'utf8').trim()
  if (raw) data = JSON.parse(raw)
}
if (!data.mcpServers || typeof data.mcpServers !== 'object' || Array.isArray(data.mcpServers)) {
  data.mcpServers = {}
}
data.mcpServers['agent-memory'] = { command, args }
fs.writeFileSync(cfgPath, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 })
NODE
  echo "[Antigravity MCP] Registered mcpServers.agent-memory in $cfg"
}

[[ "$TARGET_CLAUDE" == true ]] && register_claude_mcp
[[ "$TARGET_CODEX" == true ]] && register_codex_mcp
[[ "$TARGET_ANTIGRAVITY" == true ]] && register_antigravity_mcp

# ---------- 4. Optional companion Skill installation ----------

if [[ "$WITH_SKILL" == true ]]; then
  SKILL_ARGS=(--no-auto-install)
  [[ "$IN_NPX_CACHE" == true ]] && SKILL_ARGS+=(--copy)
  [[ "$TARGET_CLAUDE" == true ]] && SKILL_ARGS+=(--claude)
  [[ "$TARGET_CODEX" == true ]] && SKILL_ARGS+=(--codex)
  [[ "$TARGET_ANTIGRAVITY" == true ]] && SKILL_ARGS+=(--antigravity)
  [[ "$DRY_RUN" == true ]] && SKILL_ARGS+=(--dry-run)
  "$SCRIPT_DIR/install-skill.sh" "${SKILL_ARGS[@]}"
fi

# ---------- 5. Optional hybrid semantic search bootstrap ----------

if [[ "$WITH_HYBRID" == true ]]; then
  WORK_ROOT="$(cd "${AGENT_MEMORY_WORK_DIR:-$(pwd)}" && pwd -P)"
  AGENT_ID="${AGENT_MEMORY_AGENT_ID:-default}"
  PROJ_NAME="${INIT_PROJECT:-$(basename "$WORK_ROOT" | tr -cd 'A-Za-z0-9_.-')}"
  [[ -n "$PROJ_NAME" ]] || PROJ_NAME="demo"
  MODEL_DIR="$WORK_ROOT/.agent-memory/$INIT_SCOPE/$AGENT_ID/runtime/models/$MODEL_PRESET"

  if [[ "$DRY_RUN" == true ]]; then
    echo "[dry-run] [hybrid] Would initialize $WORK_ROOT/.agent-memory/$INIT_SCOPE/$AGENT_ID (project=$PROJ_NAME, model=$MODEL_PRESET)"
    "$SCRIPT_DIR/download-model.sh" "$MODEL_DIR" --model "$MODEL_PRESET" --dry-run
  else
    export AGENT_MEMORY_WORK_DIR="$WORK_ROOT" AGENT_MEMORY_AGENT_ID="$AGENT_ID" AGENT_MEMORY_SCOPE="$INIT_SCOPE"
    MEM="$REPO_ROOT/scripts/memory.cjs"
    if [[ ! -f "$WORK_ROOT/.agent-memory/$INIT_SCOPE/$AGENT_ID/config.json" ]]; then
      printf '{"scope":"%s","projects":["%s"],"mode":"lexical","feishu":null}\n' "$INIT_SCOPE" "$PROJ_NAME" | "$NODE24_BIN" "$MEM" setup --init
    fi
    MODEL_OUT="$("$SCRIPT_DIR/download-model.sh" "$MODEL_DIR" --model "$MODEL_PRESET")"
    echo "$MODEL_OUT"
    MODEL_SHA="$(printf '%s\n' "$MODEL_OUT" | sed -n 's/^MODEL_SHA256=//p' | tail -n 1)"
    printf '{"mode":"hybrid","modelName":"%s","modelVersion":"%s-q8","modelSha256":"%s"}\n' "$MODEL_PRESET" "$MODEL_PRESET" "$MODEL_SHA" | "$NODE24_BIN" "$MEM" setup --configure
    "$NODE24_BIN" "$MEM" setup --install-online
    "$NODE24_BIN" "$MEM" doctor --full
  fi
fi

# ---------- 6. Verify ----------

if [[ "$DRY_RUN" == false ]]; then
  echo "[verify] Running agent-memory doctor..."
  "$NODE24_BIN" "$CLI_SCRIPT" doctor
fi

echo ""
echo "Agent Memory setup complete!"
echo "- MCP Server: registered (works with Claude Code, Codex, Cursor, Claude Desktop, Windsurf, etc.)"
if [[ -n "$NPX_SPEC" ]]; then
  echo "- Local Web Review Console: run 'npx -y $NPX_SPEC ui'"
  echo "- Initialize a repo:        run 'npx -y $NPX_SPEC init --project my-app'"
  echo "- Optional IM plugins:      run 'npx -y $NPX_SPEC plugins'"
else
  echo "- Local Web Review Console: run 'agent-memory ui' (or 'node \"$CLI_SCRIPT\" ui')"
  echo "- Initialize a repo:        run 'agent-memory init --project my-app'"
  echo "- Optional IM plugins:      run 'agent-memory plugins'"
fi
