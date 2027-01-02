#!/usr/bin/env bash
set -euo pipefail
BASE_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$BASE_DIR/backend"
exec "$BASE_DIR/backend/.venv/bin/uvicorn" app.main:app \
  --host "${BACKEND_HOST:-127.0.0.1}" \
  --port "${BACKEND_PORT:-8000}" \
  --workers "${BACKEND_WORKERS:-2}" \
  --proxy-headers \
  --forwarded-allow-ips="127.0.0.1"
