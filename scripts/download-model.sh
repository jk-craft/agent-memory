#!/usr/bin/env bash
set -euo pipefail

# Download an offline quantized embedding model for hybrid semantic retrieval
# and print its SHA-256 checksum for `setup --configure`.
#
# Supported presets (--model):
#   bge-small-zh-v1.5      Xenova/bge-small-zh-v1.5      (512-dim, Chinese / zh-en, default)
#   bge-small-en-v1.5      Xenova/bge-small-en-v1.5      (384-dim, English)
#   multilingual-e5-small  Xenova/multilingual-e5-small  (384-dim, 100+ languages)
#
# Usage:
#   ./scripts/download-model.sh <TARGET_MODEL_DIR> [--model PRESET] [--dry-run]
# Environment:
#   HF_ENDPOINT   Optional HuggingFace mirror (e.g. https://hf-mirror.com)

MODEL_PRESET="bge-small-zh-v1.5"
HF_BASE="${HF_ENDPOINT:-https://huggingface.co}"
HF_BASE="${HF_BASE%/}"
DRY_RUN=false
TARGET_DIR=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --model)   MODEL_PRESET="${2:?Missing value for --model}"; shift 2 ;;
    --dry-run) DRY_RUN=true; shift ;;
    -h|--help)
      echo "Usage: download-model.sh <TARGET_MODEL_DIR> [--model bge-small-zh-v1.5|bge-small-en-v1.5|multilingual-e5-small] [--dry-run]"
      exit 0
      ;;
    *)
      if [[ -z "$TARGET_DIR" ]]; then
        TARGET_DIR="$1"; shift
      else
        echo "Unexpected argument: $1" >&2; exit 1
      fi
      ;;
  esac
done

case "$MODEL_PRESET" in
  bge-small-zh-v1.5)     MODEL_REPO="Xenova/bge-small-zh-v1.5" ;;
  bge-small-en-v1.5)     MODEL_REPO="Xenova/bge-small-en-v1.5" ;;
  multilingual-e5-small) MODEL_REPO="Xenova/multilingual-e5-small" ;;
  *) echo "Unsupported model preset: $MODEL_PRESET" >&2; exit 1 ;;
esac

if [[ -z "$TARGET_DIR" ]]; then
  echo "Usage: download-model.sh <TARGET_MODEL_DIR> [--model PRESET] [--dry-run]" >&2
  exit 1
fi

FILES=(
  "config.json"
  "tokenizer.json"
  "tokenizer_config.json"
  "onnx/model_quantized.onnx"
)

if ! command -v curl >/dev/null 2>&1; then
  echo "Error: curl is required to download model files." >&2
  exit 1
fi

if [[ "$DRY_RUN" == true ]]; then
  echo "[dry-run] Would download $MODEL_REPO ($MODEL_PRESET) from $HF_BASE into $TARGET_DIR:"
  for rel in "${FILES[@]}"; do
    echo "  - $HF_BASE/$MODEL_REPO/resolve/main/$rel -> $TARGET_DIR/$rel"
  done
  exit 0
fi

mkdir -p "$TARGET_DIR/onnx"

for rel in "${FILES[@]}"; do
  dest="$TARGET_DIR/$rel"
  url="$HF_BASE/$MODEL_REPO/resolve/main/$rel"
  if [[ -f "$dest" && -s "$dest" ]]; then
    echo "[model] Exists, skipping: $rel"
    continue
  fi
  echo "[model] Downloading $url ..."
  tmp="${dest}.part.$$"
  trap 'rm -f "$tmp"' ERR
  curl -fL --retry 3 --connect-timeout 15 -o "$tmp" "$url"
  mv "$tmp" "$dest"
done

WEIGHTS="$TARGET_DIR/onnx/model_quantized.onnx"
if command -v shasum >/dev/null 2>&1; then
  SHA="$(shasum -a 256 "$WEIGHTS" | awk '{print $1}')"
elif command -v sha256sum >/dev/null 2>&1; then
  SHA="$(sha256sum "$WEIGHTS" | awk '{print $1}')"
else
  echo "Error: shasum or sha256sum is required to compute model SHA-256." >&2
  exit 1
fi

echo "[model] Ready ($MODEL_PRESET): $TARGET_DIR"
echo "MODEL_NAME=$MODEL_PRESET"
echo "MODEL_SHA256=$SHA"
