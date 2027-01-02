#!/usr/bin/env bash
set -euo pipefail
BASE_DIR="$(cd "$(dirname "$0")" && pwd)"
for svc in backend frontend; do
  PID_FILE="$BASE_DIR/logs/${svc}.pid"
  if [ -f "$PID_FILE" ]; then
    PID="$(cat "$PID_FILE")"
    if kill -0 "$PID" 2>/dev/null; then
      kill "$PID" && echo "Stopped $svc (PID $PID)"
    fi
    rm -f "$PID_FILE"
  fi
done
