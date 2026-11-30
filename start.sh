#!/usr/bin/env sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
cd "$SCRIPT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "[Error] Node.js not found. Please install Node.js first: https://nodejs.org/" >&2
  exit 1
fi

exec node "$SCRIPT_DIR/scripts/start.js" "$@"
