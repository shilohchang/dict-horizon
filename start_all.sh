#!/usr/bin/env bash
set -euo pipefail
BASE_DIR="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$BASE_DIR/logs"

nohup "$BASE_DIR/start_backend.sh" > "$BASE_DIR/logs/backend.log" 2>&1 &
echo $! > "$BASE_DIR/logs/backend.pid"

nohup "$BASE_DIR/start_frontend.sh" > "$BASE_DIR/logs/frontend.log" 2>&1 &
echo $! > "$BASE_DIR/logs/frontend.pid"

echo "DICT Horizon started:"
echo "  Backend  PID $(cat "$BASE_DIR/logs/backend.pid") -> http://127.0.0.1:${BACKEND_PORT:-8000}"
echo "  Frontend PID $(cat "$BASE_DIR/logs/frontend.pid") -> http://127.0.0.1:${FRONTEND_PORT:-3000}"
