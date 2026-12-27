#!/usr/bin/env bash
set -euo pipefail

# Agent Memory Installer & Environment Bootstrapper
# - Detects local Node.js 24+ (and auto-installs it if missing, unless --no-auto-install)
# - Installs the agent-memory skill for Claude Code and/or OpenAI Codex
# - Optionally installs hybrid semantic search dependencies & offline BGE model (--with-hybrid)
# - Runs `doctor` to verify SQLite FTS5 readiness

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SKILL_NAME="agent-memory"
NVM_INSTALL_VERSION="v0.40.3"

TARGET_CLAUDE=false
TARGET_CODEX=false
TARGET_ANTIGRAVITY=false
PROJECT_MODE=false
PROJECT_DIR=""
COPY_MODE=false
AUTO_INSTALL=true
WITH_HYBRID=false
DRY_RUN=false
INIT_SCOPE="local"
INIT_PROJECT=""

usage() {
  cat <<'EOF'
Usage: install-skill.sh [OPTIONS]

Install targets:
  --claude               Install for Claude Code (~/.claude/skills/agent-memory or <DIR>/.claude/skills/agent-memory)
  --codex                Install for OpenAI Codex (~/.codex/skills/agent-memory or <DIR>/.agents/skills/agent-memory)
  --antigravity          Install for Antigravity (~/.gemini/config/skills/agent-memory or <DIR>/.agents/skills/agent-memory)
  --all                  Install for Claude Code, OpenAI Codex, and Antigravity
  --project [DIR]        Install into a project repository instead of user home (default DIR: current directory)
  --copy                 Copy skill files instead of creating a symlink

Environment & dependencies:
  --no-auto-install      Detect local environment only; do not auto-download missing Node.js 24
  --with-hybrid          Also download hybrid search npm deps (sqlite-vec, transformers, onnxruntime)
                         and offline BGE-small-zh-v1.5 model for the current/project workspace
  --scope NAME           Workspace scope when initializing hybrid mode (default: local)
  --project-name NAME    Shared project name when initializing hybrid mode (default: directory basename)
  --dry-run              Preview detected environment and actions without modifying disk or downloading
  -h, --help             Show this help

Environment variables:
  HF_ENDPOINT            Custom HuggingFace mirror for --with-hybrid (e.g. https://hf-mirror.com)
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --claude) TARGET_CLAUDE=true; shift ;;
    --codex)  TARGET_CODEX=true; shift ;;
    --antigravity) TARGET_ANTIGRAVITY=true; shift ;;
    --all)    TARGET_CLAUDE=true; TARGET_CODEX=true; TARGET_ANTIGRAVITY=true; shift ;;
    --project)
      PROJECT_MODE=true
      if [[ $# -gt 1 && "${2:-}" != --* ]]; then
        PROJECT_DIR="$2"
        shift 2
      else
        PROJECT_DIR="$(pwd)"
        shift
      fi
      ;;
    --copy)            COPY_MODE=true; shift ;;
    --no-auto-install) AUTO_INSTALL=false; shift ;;
    --with-hybrid)     WITH_HYBRID=true; shift ;;
    --scope)           INIT_SCOPE="${2:?Missing value for --scope}"; shift 2 ;;
    --project-name)    INIT_PROJECT="${2:?Missing value for --project-name}"; shift 2 ;;
    --dry-run)         DRY_RUN=true; shift ;;
    -h|--help)         usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

if [[ "$TARGET_CLAUDE" == false && "$TARGET_CODEX" == false && "$TARGET_ANTIGRAVITY" == false ]]; then
  echo "Please specify --claude, --codex, --antigravity, or --all." >&2
  usage >&2
  exit 1
fi

if [[ "$PROJECT_MODE" == true ]]; then
  PROJECT_DIR="$(cd "$PROJECT_DIR" && pwd)"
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
    echo "$AGENT_MEMORY_NODE24"
    return 0
  fi
  if command -v node >/dev/null 2>&1; then
    local cur
    cur="$(command -v node)"
    if is_node24 "$cur"; then
      echo "$cur"
      return 0
    fi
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
        if is_node24 "$candidate"; then
          echo "$candidate"
          return 0
        fi
      done
    done < <(ls -1 "$dir" 2>/dev/null | grep -E '^v?24\.' | sort -rV || true)
  done

  for candidate in \
    "/opt/homebrew/opt/node@24/bin/node" \
    "/usr/local/opt/node@24/bin/node" \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node"; do
    if is_node24 "$candidate"; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

auto_install_node24() {
  local nvm_dir="${NVM_DIR:-$HOME/.nvm}"
  if [[ -s "$nvm_dir/nvm.sh" ]]; then
    echo "[env] Node.js 24 not found; installing via existing NVM ($nvm_dir)..."
    if [[ "$DRY_RUN" == true ]]; then
      echo "[dry-run] Would run: source \"$nvm_dir/nvm.sh\" && nvm install 24"
      return 0
    fi
    # shellcheck disable=SC1090
    source "$nvm_dir/nvm.sh"
    nvm install 24
    return 0
  fi

  if command -v fnm >/dev/null 2>&1; then
    echo "[env] Node.js 24 not found; installing via fnm..."
    if [[ "$DRY_RUN" == true ]]; then
      echo "[dry-run] Would run: fnm install 24"
      return 0
    fi
    fnm install 24
    return 0
  fi

  if command -v mise >/dev/null 2>&1; then
    echo "[env] Node.js 24 not found; installing via mise..."
    if [[ "$DRY_RUN" == true ]]; then
      echo "[dry-run] Would run: mise install node@24"
      return 0
    fi
    mise install node@24
    return 0
  fi

  if command -v brew >/dev/null 2>&1; then
    echo "[env] Node.js 24 not found; installing via Homebrew (node@24)..."
    if [[ "$DRY_RUN" == true ]]; then
      echo "[dry-run] Would run: brew install node@24"
      return 0
    fi
    brew install node@24
    return 0
  fi

  if command -v curl >/dev/null 2>&1; then
    echo "[env] Node.js 24 not found; installing NVM ($NVM_INSTALL_VERSION) + Node.js 24..."
    if [[ "$DRY_RUN" == true ]]; then
      echo "[dry-run] Would install NVM $NVM_INSTALL_VERSION and run: nvm install 24"
      return 0
    fi
    PROFILE=/dev/null curl -fsSL "https://raw.githubusercontent.com/nvm-sh/nvm/${NVM_INSTALL_VERSION}/install.sh" | bash
    export NVM_DIR="$HOME/.nvm"
    # shellcheck disable=SC1091
    source "$NVM_DIR/nvm.sh"
    nvm install 24
    return 0
  fi

  echo "[env] Error: Node.js 24 is required, and no supported auto-installer (nvm/fnm/mise/brew/curl) was found." >&2
  echo "[env] Please install Node.js 24 manually from https://nodejs.org/ and re-run." >&2
  exit 1
}

NODE24_BIN=""
if NODE24_BIN="$(detect_node24)"; then
  echo "[env] Detected Node.js 24: $NODE24_BIN ($("$NODE24_BIN" --version))"
else
  if [[ "$AUTO_INSTALL" == false ]]; then
    echo "[env] Node.js 24 not found (--no-auto-install set). Please install Node.js 24 manually." >&2
    exit 1
  fi
  auto_install_node24
  if [[ "$DRY_RUN" == false ]]; then
    NODE24_BIN="$(detect_node24)" || {
      echo "[env] Failed to locate Node.js 24 after installation." >&2
      exit 1
    }
    echo "[env] Installed Node.js 24: $NODE24_BIN ($("$NODE24_BIN" --version))"
  fi
fi

# ---------- 2. Install skill into Claude Code / Codex ----------

install_to() {
  local label="$1"
  local dest="$2"
  if [[ "$DRY_RUN" == true ]]; then
    if [[ "$COPY_MODE" == true ]]; then
      echo "[dry-run] [$label] Would copy skill to $dest"
    else
      echo "[dry-run] [$label] Would symlink $dest -> $SKILL_ROOT"
    fi
    return 0
  fi

  mkdir -p "$(dirname "$dest")"
  if [[ -L "$dest" ]]; then
    rm "$dest"
  elif [[ -e "$dest" ]]; then
    echo "[$label] Target already exists and is not a symlink: $dest" >&2
    echo "[$label] Remove or back it up first, then re-run." >&2
    exit 1
  fi

  if [[ "$COPY_MODE" == true ]]; then
    mkdir -p "$dest"
    cp "$SKILL_ROOT/SKILL.md" "$SKILL_ROOT/package.json" "$SKILL_ROOT/config.example.json" "$dest/"
    cp -R "$SKILL_ROOT/scripts" "$SKILL_ROOT/references" "$SKILL_ROOT/plugins" "$SKILL_ROOT/agents" "$dest/"
    echo "[$label] Copied skill to $dest"
  else
    ln -s "$SKILL_ROOT" "$dest"
    echo "[$label] Symlinked $dest -> $SKILL_ROOT"
  fi
}

if [[ "$TARGET_CLAUDE" == true ]]; then
  if [[ "$PROJECT_MODE" == true ]]; then
    install_to "Claude Code" "$PROJECT_DIR/.claude/skills/$SKILL_NAME"
  else
    install_to "Claude Code" "${HOME}/.claude/skills/$SKILL_NAME"
  fi
fi

if [[ "$TARGET_CODEX" == true ]]; then
  if [[ "$PROJECT_MODE" == true ]]; then
    install_to "Codex" "$PROJECT_DIR/.agents/skills/$SKILL_NAME"
  else
    install_to "Codex" "${HOME}/.codex/skills/$SKILL_NAME"
  fi
fi

if [[ "$TARGET_ANTIGRAVITY" == true ]]; then
  if [[ "$PROJECT_MODE" == true ]]; then
    if [[ "$TARGET_CODEX" == false ]]; then
      install_to "Antigravity" "$PROJECT_DIR/.agents/skills/$SKILL_NAME"
    else
      echo "[Antigravity] Shares project skill path with Codex: $PROJECT_DIR/.agents/skills/$SKILL_NAME"
    fi
  else
    install_to "Antigravity" "${HOME}/.gemini/config/skills/$SKILL_NAME"
  fi
fi

# ---------- 3. Optional hybrid dependencies & model bootstrap ----------

if [[ "$WITH_HYBRID" == true ]]; then
  WORK_ROOT="${AGENT_MEMORY_WORK_DIR:-${PROJECT_DIR:-$(pwd)}}"
  WORK_ROOT="$(cd "$WORK_ROOT" && pwd -P)"
  AGENT_ID="${AGENT_MEMORY_AGENT_ID:-default}"
  PROJ_NAME="${INIT_PROJECT:-$(basename "$WORK_ROOT" | tr -cd 'A-Za-z0-9_.-')}"
  [[ -n "$PROJ_NAME" ]] || PROJ_NAME="demo"
  MODEL_DIR="$WORK_ROOT/.agent-memory/$INIT_SCOPE/$AGENT_ID/runtime/models/bge-small-zh-v1.5"

  if [[ "$DRY_RUN" == true ]]; then
    echo "[dry-run] [hybrid] Would initialize $WORK_ROOT/.agent-memory/$INIT_SCOPE/$AGENT_ID (project=$PROJ_NAME)"
    echo "[dry-run] [hybrid] Would install locked npm dependencies (sqlite-vec, onnxruntime-node, @huggingface/transformers)"
    "$SCRIPT_DIR/download-model.sh" "$MODEL_DIR" --dry-run
  else
    export AGENT_MEMORY_WORK_DIR="$WORK_ROOT"
    export AGENT_MEMORY_AGENT_ID="$AGENT_ID"
    export AGENT_MEMORY_SCOPE="$INIT_SCOPE"
    MEM="$SKILL_ROOT/scripts/memory.cjs"
    if [[ ! -f "$WORK_ROOT/.agent-memory/$INIT_SCOPE/$AGENT_ID/config.json" ]]; then
      echo "[hybrid] Initializing workspace config ($INIT_SCOPE / $AGENT_ID / project=$PROJ_NAME)..."
      printf '{"scope":"%s","projects":["%s"],"mode":"lexical","feishu":null}\n' "$INIT_SCOPE" "$PROJ_NAME" | "$NODE24_BIN" "$MEM" setup --init
    fi
    echo "[hybrid] Downloading offline BGE-small-zh-v1.5 model..."
    MODEL_OUT="$("$SCRIPT_DIR/download-model.sh" "$MODEL_DIR")"
    echo "$MODEL_OUT"
    MODEL_SHA="$(printf '%s\n' "$MODEL_OUT" | sed -n 's/^MODEL_SHA256=//p' | tail -n 1)"
    echo "[hybrid] Switching config to hybrid mode (sha256=${MODEL_SHA:0:12}...)..."
    printf '{"mode":"hybrid","modelVersion":"bge-small-zh-v1.5-q8","modelSha256":"%s"}\n' "$MODEL_SHA" | "$NODE24_BIN" "$MEM" setup --configure
    echo "[hybrid] Installing pinned hybrid npm packages (sqlite-vec, onnxruntime-node, @huggingface/transformers)..."
    "$NODE24_BIN" "$MEM" setup --install-online
    echo "[hybrid] Running full offline inference verification..."
    "$NODE24_BIN" "$MEM" doctor --full
  fi
fi

# ---------- 4. Verify environment with doctor ----------

if [[ "$DRY_RUN" == false && -n "$NODE24_BIN" ]]; then
  echo "[verify] Running agent-memory doctor..."
  "$NODE24_BIN" "$SKILL_ROOT/scripts/memory.cjs" doctor
fi

echo ""
echo "Installed agent-memory successfully!"
echo "- Built-in mode: lexical (zero external dependencies, SQLite FTS5 ready)"
echo "- Optional hybrid semantic search: re-run with --with-hybrid (or ./scripts/download-model.sh)"
echo "- Optional office/IM plugins: Slack, Teams, Discord, WeCom, DingTalk, Generic Webhook (zero CLI needed), Feishu (requires lark-cli)"
if [[ "$SKILL_ROOT" != *"/_npx/"* ]]; then
  echo "  Run: node \"$SKILL_ROOT/scripts/memory.cjs\" plugins"
fi
