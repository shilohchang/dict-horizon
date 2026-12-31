# ============================================================================
# DICT Horizon (DICT 远见视界) Production Build & Packaging Script (Windows)
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\pack_release.ps1 -Domain "https://your-domain.example.com"
#   powershell -ExecutionPolicy Bypass -File scripts\pack_release.ps1 -Domain "https://your-domain.example.com" -SkipFrontendInstall
# ============================================================================
param(
    [string]$Domain = "https://your-domain.example.com",
    [string]$ApiBaseUrl = "",
    [switch]$SkipFrontendInstall,
    [switch]$SkipBackendCheck
)

$ErrorActionPreference = "Stop"

$Domain = $Domain.TrimEnd("/")
if (-not $ApiBaseUrl) {
    if ($Domain -eq "https://your-domain.example.com") {
        $ApiBaseUrl = "/api/v1"
    } else {
        $ApiBaseUrl = "$Domain/api/v1"
    }
}

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DistDir = Join-Path $Root "dist"
$ReleaseName = "dict-horizon-release"
$ReleaseDir = Join-Path $DistDir $ReleaseName
$ZipPath = Join-Path $DistDir "$ReleaseName.zip"
$TarGzPath = Join-Path $DistDir "$ReleaseName.tar.gz"

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Write-TextFile {
    param(
        [string]$Path,
        [string]$Content,
        [switch]$LF
    )
    $dir = Split-Path -Parent $Path
    if ($dir -and -not (Test-Path $dir)) {
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
    }
    if ($LF) {
        $Content = $Content -replace "`r`n", "`n"
    }
    [System.IO.File]::WriteAllText($Path, $Content, $Utf8NoBom)
}

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host " DICT Horizon Production Packaging (Windows PowerShell)" -ForegroundColor Cyan
Write-Host " Target Domain : $Domain" -ForegroundColor Cyan
Write-Host " API Base URL  : $ApiBaseUrl" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

# ----------------------------------------------------------------------------
# [1/5] Backend syntax verification
# ----------------------------------------------------------------------------
if (-not $SkipBackendCheck) {
    Write-Host "[1/5] Verifying backend Python syntax..." -ForegroundColor Cyan
    $VenvPython = Join-Path $Root "backend\.venv\Scripts\python.exe"
    $PyCmd = if (Test-Path $VenvPython) { $VenvPython } else { "python" }
    & $PyCmd -m compileall -q (Join-Path $Root "backend\app")
    if ($LASTEXITCODE -ne 0) { throw "Backend Python syntax check failed." }
} else {
    Write-Host "[1/5] Skipping backend syntax verification." -ForegroundColor Yellow
}

# ----------------------------------------------------------------------------
# [2/5] Build Next.js standalone frontend
# ----------------------------------------------------------------------------
Write-Host "[2/5] Building Next.js standalone frontend..." -ForegroundColor Cyan
$FrontendDir = Join-Path $Root "frontend"
Write-TextFile -Path (Join-Path $FrontendDir ".env.production") -Content "NEXT_PUBLIC_API_BASE_URL=$ApiBaseUrl`n" -LF

Push-Location $FrontendDir
try {
    if (-not $SkipFrontendInstall -and -not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
        Write-Host "      Installing frontend dependencies..." -ForegroundColor DarkCyan
        npm install --legacy-peer-deps
        if ($LASTEXITCODE -ne 0) { throw "Frontend npm install failed." }
    }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend Next.js build failed." }
} finally {
    Pop-Location
}

$StandaloneDir = Join-Path $FrontendDir ".next\standalone"
if (-not (Test-Path (Join-Path $StandaloneDir "server.js"))) {
    throw "Next.js standalone output not found at $StandaloneDir. Ensure output: 'standalone' is enabled in next.config.ts."
}

# ----------------------------------------------------------------------------
# [3/5] Assemble self-contained release directory
# ----------------------------------------------------------------------------
Write-Host "[3/5] Assembling release bundle at $ReleaseDir..." -ForegroundColor Cyan
if (Test-Path $ReleaseDir) { Remove-Item -Recurse -Force $ReleaseDir }
New-Item -ItemType Directory -Force -Path `
    "$ReleaseDir\frontend\.next", `
    "$ReleaseDir\backend", `
    "$ReleaseDir\sql", `
    "$ReleaseDir\extension", `
    "$ReleaseDir\deploy", `
    "$ReleaseDir\logs" | Out-Null

# 3.1 Frontend standalone + static + public
Copy-Item -Path "$StandaloneDir\*" -Destination "$ReleaseDir\frontend" -Recurse -Force
Copy-Item -Path "$FrontendDir\.next\static" -Destination "$ReleaseDir\frontend\.next\static" -Recurse -Force
Copy-Item -Path "$FrontendDir\public" -Destination "$ReleaseDir\frontend\public" -Recurse -Force

# Patch release frontend/package.json so `npm run start` invokes `node server.js`
$PkgPath = Join-Path $ReleaseDir "frontend\package.json"
if (Test-Path $PkgPath) {
    $pkg = Get-Content -Raw -Encoding UTF8 $PkgPath | ConvertFrom-Json
    if ($pkg.scripts) {
        $pkg.scripts.start = "node server.js"
    }
    $pkgJson = $pkg | ConvertTo-Json -Depth 10
    Write-TextFile -Path $PkgPath -Content "$pkgJson`n" -LF
}

# 3.2 Backend source (clean, no __pycache__, no .venv, no local .env)
Copy-Item -Path "$Root\backend\app" -Destination "$ReleaseDir\backend\app" -Recurse -Force
Copy-Item -Path "$Root\backend\requirements.txt" -Destination "$ReleaseDir\backend\requirements.txt" -Force
Get-ChildItem -Path "$ReleaseDir\backend" -Recurse -Directory -Filter "__pycache__" -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force
Get-ChildItem -Path "$ReleaseDir\backend" -Recurse -File -Filter "*.pyc" -ErrorAction SilentlyContinue | Remove-Item -Force

# 3.3 SQL schema and migrations
Copy-Item -Path "$Root\sql\*.sql" -Destination "$ReleaseDir\sql" -Force

# 3.4 Browser extension source (for dynamic ZIP download endpoint)
Copy-Item -Path "$Root\extension\*" -Destination "$ReleaseDir\extension" -Recurse -Force

# 3.5 Production backend .env.example (UTF-8 no BOM, LF)
$BackendEnvExample = @"
APP_NAME=DICT Horizon API
APP_DISPLAY_NAME=DICT Horizon
APP_ENV=production
APP_HOST=127.0.0.1
APP_PORT=8000
CORS_ORIGINS=$Domain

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
"@
Write-TextFile -Path "$ReleaseDir\backend\.env.example" -Content "$BackendEnvExample`n" -LF

# 3.6 Linux server setup & control scripts (UTF-8 no BOM, LF)
$SetupSh = @'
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
'@
Write-TextFile -Path "$ReleaseDir\setup_server.sh" -Content "$SetupSh`n" -LF

$StartBackendSh = @'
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
'@
Write-TextFile -Path "$ReleaseDir\start_backend.sh" -Content "$StartBackendSh`n" -LF

$StartFrontendSh = @'
#!/usr/bin/env bash
set -euo pipefail
BASE_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$BASE_DIR/frontend"
export NODE_ENV=production
export HOSTNAME="${FRONTEND_HOST:-127.0.0.1}"
export PORT="${FRONTEND_PORT:-3000}"
exec node "$BASE_DIR/frontend/server.js"
'@
Write-TextFile -Path "$ReleaseDir\start_frontend.sh" -Content "$StartFrontendSh`n" -LF

$StartAllSh = @'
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
'@
Write-TextFile -Path "$ReleaseDir\start_all.sh" -Content "$StartAllSh`n" -LF

$StopAllSh = @'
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
'@
Write-TextFile -Path "$ReleaseDir\stop_all.sh" -Content "$StopAllSh`n" -LF

# 3.7 Windows server startup scripts
$StartFrontendPs1 = @'
$env:NODE_ENV = "production"
$env:PORT = "3000"
$env:HOSTNAME = "127.0.0.1"
Set-Location (Join-Path $PSScriptRoot "frontend")
node server.js
'@
Write-TextFile -Path "$ReleaseDir\start_frontend.ps1" -Content "$StartFrontendPs1`r`n"

$StartBackendPs1 = @'
Set-Location (Join-Path $PSScriptRoot "backend")
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips="127.0.0.1"
'@
Write-TextFile -Path "$ReleaseDir\start_backend.ps1" -Content "$StartBackendPs1`r`n"

# 3.8 Nginx reverse proxy template
$ServerHost = ($Domain -replace "^https?://", "") -replace "/.*$", ""
$NginxConf = @"
server {
    listen 80;
    server_name $ServerHost;

    # Backend FastAPI proxy
    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host `$host;
        proxy_set_header X-Real-IP `$remote_addr;
        proxy_set_header X-Forwarded-For `$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto `$scheme;
        proxy_read_timeout 120s;
    }

    # Hashed Next.js static assets (immutable long-term cache)
    location /_next/static/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host `$host;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
    }

    # Frontend Next.js standalone proxy (disable HTML stale caching)
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade `$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host `$host;
        proxy_set_header X-Real-IP `$remote_addr;
        proxy_set_header X-Forwarded-For `$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto `$scheme;
        proxy_hide_header Cache-Control;
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
    }
}
"@
Write-TextFile -Path "$ReleaseDir\deploy\nginx.conf.example" -Content "$NginxConf`n" -LF

# 3.9 Deployment guide inside archive
$DeployMd = @"
# DICT Horizon Deployment Guide

## 1. Extract Archive
Upload and extract this archive on your server (e.g., `/opt/dict-horizon` or `/www/wwwroot/dict-horizon`).

## 2. Initialize MySQL 5.7+
Run `sql/init_mysql57.sql` and then all `sql/migrate_v*.sql` files in order:
```bash
mysql -u root -p < sql/init_mysql57.sql
for f in sql/migrate_v*.sql; do
  mysql -u root -p dict_horizon < "$f"
done
```

## 3. Install Backend Dependencies & Configure `.env` (Linux)
```bash
chmod +x setup_server.sh start_*.sh stop_all.sh
./setup_server.sh
# Edit backend/.env with your production DATABASE_URL, JWT_SECRET_KEY, and CORS_ORIGINS
```

## 4. Start Services
- **Linux**: `./start_all.sh` (logs in `logs/backend.log` and `logs/frontend.log`, stop with `./stop_all.sh`)
- **Windows**: Run `start_backend.ps1` and `start_frontend.ps1`

## 5. Configure Reverse Proxy (Nginx)
Refer to `deploy/nginx.conf.example` to route `/api/` to `127.0.0.1:8000` and `/` to `127.0.0.1:3000`.
Verify health at `$Domain/api/v1/health`.
"@
Write-TextFile -Path "$ReleaseDir\DEPLOY.md" -Content "$DeployMd`n" -LF

# ----------------------------------------------------------------------------
# [4/5] Compress release archives (POSIX '/' ZIP for Linux/Windows + .tar.gz)
# ----------------------------------------------------------------------------
Write-Host "[4/5] Compressing release archive (POSIX '/' paths for Linux compatibility)..." -ForegroundColor Cyan
if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zipStream = [System.IO.File]::Open($ZipPath, [System.IO.FileMode]::Create)
try {
    $archive = New-Object System.IO.Compression.ZipArchive($zipStream, [System.IO.Compression.ZipArchiveMode]::Create, $false)
    try {
        $basePrefix = $ReleaseDir.TrimEnd('\', '/') + '\'
        Get-ChildItem -Path $ReleaseDir -Recurse -File -Force | ForEach-Object {
            $relPath = $_.FullName.Substring($basePrefix.Length).Replace('\', '/')
            [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive,
                $_.FullName,
                $relPath,
                [System.IO.Compression.CompressionLevel]::Optimal
            )
        }
    } finally {
        $archive.Dispose()
    }
} finally {
    $zipStream.Dispose()
}
$ZipSizeMB = [math]::Round((Get-Item $ZipPath).Length / 1MB, 2)

$TarCmd = Get-Command tar.exe -ErrorAction SilentlyContinue
if ($TarCmd) {
    if (Test-Path $TarGzPath) { Remove-Item -Force $TarGzPath }
    & tar.exe -czf $TarGzPath -C $ReleaseDir .
    $TarSizeMB = [math]::Round((Get-Item $TarGzPath).Length / 1MB, 2)
}

Write-Host "[5/5] Packaging complete!" -ForegroundColor Green
Write-Host "      Release Folder : $ReleaseDir" -ForegroundColor Green
Write-Host "      ZIP Archive    : $ZipPath ($ZipSizeMB MB)" -ForegroundColor Green
if ($TarCmd -and (Test-Path $TarGzPath)) {
    Write-Host "      TAR.GZ Archive : $TarGzPath ($TarSizeMB MB)" -ForegroundColor Green
}
