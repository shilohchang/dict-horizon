#!/usr/bin/env bash
set -euo pipefail
BASE_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$BASE_DIR/frontend"
export NODE_ENV=production
export HOSTNAME="${FRONTEND_HOST:-127.0.0.1}"
export PORT="${FRONTEND_PORT:-3000}"
exec node "$BASE_DIR/frontend/server.js"
