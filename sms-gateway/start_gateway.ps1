# ============================================================================
# DICT Horizon Windows SMS Gateway Launcher
# Usage: powershell -ExecutionPolicy Bypass -File start_gateway.ps1
# ============================================================================
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "Created .env from .env.example. Please fill in SMS_GATEWAY_PSK and Cloud MAS credentials first!" -ForegroundColor Yellow
    exit 1
}

if (-not (Test-Path ".venv\Scripts\python.exe")) {
    Write-Host "[1/2] Creating Python virtual environment..." -ForegroundColor Cyan
    python -m venv .venv
    .\.venv\Scripts\pip.exe install --upgrade pip
    .\.venv\Scripts\pip.exe install -r requirements.txt
}

Write-Host "[2/2] Starting DICT Horizon Stealth SMS Gateway (WireGuard UDP)..." -ForegroundColor Green
.\.venv\Scripts\python.exe gateway.py
