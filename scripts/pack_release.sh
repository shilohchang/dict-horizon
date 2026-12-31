#!/usr/bin/env bash
# ============================================================================
# DICT Horizon (DICT 远见视界) Production Build & Packaging Script (Linux/macOS)
# Usage:
#   ./scripts/pack_release.sh --domain "https://your-domain.example.com"
#   ./scripts/pack_release.sh --domain "https://your-domain.example.com" --skip-frontend-install
# ============================================================================
set -euo pipefail

DOMAIN="https://your-domain.example.com"
API_BASE_URL=""
SKIP_FRONTEND_INSTALL=0
SKIP_BACKEND_CHECK=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain|-d)
      DOMAIN="$2"
      shift 2
      ;;
    --api-base|-a)
      API_BASE_URL="$2"
      shift 2
      ;;
    --skip-frontend-install)
      SKIP_FRONTEND_INSTALL=1
      shift
      ;;
    --skip-backend-check)
      SKIP_BACKEND_CHECK=1
      shift
      ;;
    -h|--help)
      echo "Usage: $0 [--domain https://your-domain.example.com] [--api-base URL] [--skip-frontend-install] [--skip-backend-check]"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

DOMAIN="${DOMAIN%/}"
if [[ -z "$API_BASE_URL" ]]; then
  if [[ "$DOMAIN" == "https://your-domain.example.com" ]]; then
    API_BASE_URL="/api/v1"
  else
    API_BASE_URL="${DOMAIN}/api/v1"
  fi
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DIST_DIR="${ROOT_DIR}/dist"
RELEASE_NAME="dict-horizon-release"
RELEASE_DIR="${DIST_DIR}/${RELEASE_NAME}"
TAR_PATH="${DIST_DIR}/${RELEASE_NAME}.tar.gz"
ZIP_PATH="${DIST_DIR}/${RELEASE_NAME}.zip"
FRONTEND_DIR="${ROOT_DIR}/frontend"
BACKEND_DIR="${ROOT_DIR}/backend"

echo "============================================================"
echo " DICT Horizon Production Packaging (Linux / macOS)"
echo " Target Domain : ${DOMAIN}"
echo " API Base URL  : ${API_BASE_URL}"
echo "============================================================"

# ----------------------------------------------------------------------------
# [1/5] Backend syntax verification
# ----------------------------------------------------------------------------
if [[ "$SKIP_BACKEND_CHECK" -eq 0 ]]; then
  echo "[1/5] Verifying backend Python syntax..."
  if [[ -x "${BACKEND_DIR}/.venv/bin/python" ]]; then
    PY_BIN="${BACKEND_DIR}/.venv/bin/python"
  elif command -v python3 >/dev/null 2>&1; then
    PY_BIN="python3"
  else
    PY_BIN="python"
  fi
  "$PY_BIN" -m compileall -q "${BACKEND_DIR}/app"
else
  echo "[1/5] Skipping backend syntax verification."
fi

# ----------------------------------------------------------------------------
# [2/5] Build Next.js standalone frontend
# ----------------------------------------------------------------------------
echo "[2/5] Building Next.js standalone frontend..."
printf 'NEXT_PUBLIC_API_BASE_URL=%s\n' "${API_BASE_URL}" > "${FRONTEND_DIR}/.env.production"

(
  cd "${FRONTEND_DIR}"
  if [[ "$SKIP_FRONTEND_INSTALL" -eq 0 && ! -d "${FRONTEND_DIR}/node_modules" ]]; then
    echo "      Installing frontend dependencies..."
    npm install --legacy-peer-deps
  fi
  npm run build
)

STANDALONE_DIR="${FRONTEND_DIR}/.next/standalone"
if [[ ! -f "${STANDALONE_DIR}/server.js" ]]; then
  echo "ERROR: Next.js standalone output not found at ${STANDALONE_DIR}." >&2
  echo "Ensure output: 'standalone' is enabled in frontend/next.config.ts." >&2
  exit 1
fi

# ----------------------------------------------------------------------------
# [3/5] Assemble self-contained release directory
# ----------------------------------------------------------------------------
echo "[3/5] Assembling release bundle at ${RELEASE_DIR}..."
rm -rf "${RELEASE_DIR}"
mkdir -p \
  "${RELEASE_DIR}/frontend/.next" \
  "${RELEASE_DIR}/backend" \
  "${RELEASE_DIR}/sql" \
  "${RELEASE_DIR}/extension" \
  "${RELEASE_DIR}/deploy" \
  "${RELEASE_DIR}/logs"

# 3.1 Frontend standalone + static + public
cp -R "${STANDALONE_DIR}/." "${RELEASE_DIR}/frontend/"
cp -R "${FRONTEND_DIR}/.next/static" "${RELEASE_DIR}/frontend/.next/static"
cp -R "${FRONTEND_DIR}/public" "${RELEASE_DIR}/frontend/public"

# Patch release frontend/package.json so `npm run start` runs `node server.js`
if [[ -f "${RELEASE_DIR}/frontend/package.json" ]]; then
  node -e '
    const fs = require("fs");
    const p = process.argv[1];
    const pkg = JSON.parse(fs.readFileSync(p, "utf8"));
    pkg.scripts = pkg.scripts || {};
    pkg.scripts.start = "node server.js";
    fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + "\n", "utf8");
  ' "${RELEASE_DIR}/frontend/package.json"
fi

# 3.2 Backend source (exclude __pycache__, *.pyc, .venv, .env)
cp -R "${BACKEND_DIR}/app" "${RELEASE_DIR}/backend/app"
cp "${BACKEND_DIR}/requirements.txt" "${RELEASE_DIR}/backend/requirements.txt"
find "${RELEASE_DIR}/backend" -type d -name "__pycache__" -exec rm -rf {} +
find "${RELEASE_DIR}/backend" -type f -name "*.pyc" -delete

# 3.3 SQL schema and migrations
cp "${ROOT_DIR}"/sql/*.sql "${RELEASE_DIR}/sql/"

# 3.4 Browser extension source
cp -R "${ROOT_DIR}/extension/." "${RELEASE_DIR}/extension/"

# 3.5 Production backend .env.example
cat > "${RELEASE_DIR}/backend/.env.example" <<EOF
APP_NAME=DICT Horizon API
APP_DISPLAY_NAME=DICT Horizon
APP_ENV=production
APP_HOST=127.0.0.1
APP_PORT=8000
CORS_ORIGINS=${DOMAIN}

# Replace with a strong 64-character random secret in production
JWT_SECRET_KEY=CHANGE_ME_TO_A_64_CHAR_RANDOM_SECRET
JWT_EXPIRE_MINUTES=720

# MySQL 5.7+ connection string
DATABASE_URL=mysql+pymysql://root:CHANGE_ME_DB_PASSWORD@127.0.0.1:3306/dict_horizon?charset=utf8mb4

# LLM provider: demo | llama_cpp
LLM_PROVIDER=demo
LLM_BASE_URL=http://127.0.0.1:8080/v1
LLM_API_KEY=not-required
LLM_MODEL_NAME=demo-rule-v1
EOF

# 3.6 Linux server setup & control scripts
cat > "${RELEASE_DIR}/setup_server.sh" <<'EOF'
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
EOF

cat > "${RELEASE_DIR}/start_backend.sh" <<'EOF'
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
EOF

cat > "${RELEASE_DIR}/start_frontend.sh" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
BASE_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$BASE_DIR/frontend"
export NODE_ENV=production
export HOSTNAME="${FRONTEND_HOST:-127.0.0.1}"
export PORT="${FRONTEND_PORT:-3000}"
exec node "$BASE_DIR/frontend/server.js"
EOF

cat > "${RELEASE_DIR}/start_all.sh" <<'EOF'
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
EOF

cat > "${RELEASE_DIR}/stop_all.sh" <<'EOF'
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
EOF

chmod +x \
  "${RELEASE_DIR}/setup_server.sh" \
  "${RELEASE_DIR}/start_backend.sh" \
  "${RELEASE_DIR}/start_frontend.sh" \
  "${RELEASE_DIR}/start_all.sh" \
  "${RELEASE_DIR}/stop_all.sh"

# 3.7 Windows server startup scripts
cat > "${RELEASE_DIR}/start_frontend.ps1" <<'EOF'
$env:NODE_ENV = "production"
$env:PORT = "3000"
$env:HOSTNAME = "127.0.0.1"
Set-Location (Join-Path $PSScriptRoot "frontend")
node server.js
EOF

cat > "${RELEASE_DIR}/start_backend.ps1" <<'EOF'
Set-Location (Join-Path $PSScriptRoot "backend")
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips="127.0.0.1"
EOF

# 3.8 Nginx reverse proxy template
SERVER_HOST="$(echo "${DOMAIN}" | sed -E 's#^https?://##; s#/.*$##')"
cat > "${RELEASE_DIR}/deploy/nginx.conf.example" <<EOF
server {
    listen 80;
    server_name ${SERVER_HOST};

    # Backend FastAPI proxy
    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
    }

    # Hashed Next.js static assets (immutable long-term cache)
    location /_next/static/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host \$host;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
    }

    # Frontend Next.js standalone proxy (disable HTML stale caching)
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_hide_header Cache-Control;
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
    }
}
EOF

# 3.9 Deployment guide inside archive
cat > "${RELEASE_DIR}/DEPLOY.md" <<EOF
# DICT Horizon Deployment Guide

## 1. Extract Archive
Upload and extract this archive on your server (e.g., \`/opt/dict-horizon\` or \`/www/wwwroot/dict-horizon\`).

## 2. Initialize MySQL 5.7+
Run \`sql/init_mysql57.sql\` and then all \`sql/migrate_v*.sql\` files in order:
\`\`\`bash
mysql -u root -p < sql/init_mysql57.sql
for f in sql/migrate_v*.sql; do
  mysql -u root -p dict_horizon < "\$f"
done
\`\`\`

## 3. Install Backend Dependencies & Configure \`.env\` (Linux)
\`\`\`bash
chmod +x setup_server.sh start_*.sh stop_all.sh
./setup_server.sh
# Edit backend/.env with your production DATABASE_URL, JWT_SECRET_KEY, and CORS_ORIGINS
\`\`\`

## 4. Start Services
- **Linux**: \`./start_all.sh\` (logs in \`logs/backend.log\` and \`logs/frontend.log\`, stop with \`./stop_all.sh\`)
- **Windows**: Run \`start_backend.ps1\` and \`start_frontend.ps1\`

## 5. Configure Reverse Proxy (Nginx)
Refer to \`deploy/nginx.conf.example\` to route \`/api/\` to \`127.0.0.1:8000\` and \`/\` to \`127.0.0.1:3000\`.
Verify health at \`${DOMAIN}/api/v1/health\`.
EOF

# ----------------------------------------------------------------------------
# [4/5] Compress release archives (.tar.gz and optional .zip)
# ----------------------------------------------------------------------------
echo "[4/5] Compressing release archive..."
rm -f "${TAR_PATH}" "${ZIP_PATH}"
tar -czf "${TAR_PATH}" -C "${RELEASE_DIR}" .
TAR_SIZE="$(du -h "${TAR_PATH}" | awk '{print $1}')"

if command -v zip >/dev/null 2>&1; then
  (cd "${RELEASE_DIR}" && zip -rq "${ZIP_PATH}" .)
  ZIP_SIZE="$(du -h "${ZIP_PATH}" | awk '{print $1}')"
fi

echo "[5/5] Packaging complete!"
echo "      Release Folder : ${RELEASE_DIR}"
echo "      TAR.GZ Archive : ${TAR_PATH} (${TAR_SIZE})"
if [[ -f "${ZIP_PATH}" ]]; then
  echo "      ZIP Archive    : ${ZIP_PATH} (${ZIP_SIZE})"
fi
