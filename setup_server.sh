#!/usr/bin/env bash
set -euo pipefail

BASE_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$BASE_DIR"

echo "[1/3] Setting up Python virtual environment in backend/.venv..."
PYTHON_BIN="${PYTHON_BIN:-python3}"
if [ ! -d "$BASE_DIR/backend/.venv" ]; then
  "$PYTHON_BIN" -m venv "$BASE_DIR/backend/.venv"
fi
"$BASE_DIR/backend/.venv/bin/pip" install --upgrade pip
"$BASE_DIR/backend/.venv/bin/pip" install -r "$BASE_DIR/backend/requirements.txt"

echo "[2/3] Checking backend/.env..."
if [ ! -f "$BASE_DIR/backend/.env" ]; then
  cp "$BASE_DIR/backend/.env.example" "$BASE_DIR/backend/.env"
  echo "      Created backend/.env from template. Please edit DATABASE_URL and JWT_SECRET_KEY!"
else
  echo "      backend/.env already exists, skipping."
fi

echo "[3/3] Ensuring executable permissions on scripts..."
chmod +x "$BASE_DIR"/start_*.sh "$BASE_DIR"/stop_all.sh "$BASE_DIR"/setup_server.sh

echo "Setup complete. Next steps:"
echo "  1. Edit backend/.env (DATABASE_URL, JWT_SECRET_KEY, CORS_ORIGINS)"
echo "  2. Import sql/init_mysql57.sql and sql/migrate_v*.sql into MySQL"
echo "  3. Run ./start_all.sh"
