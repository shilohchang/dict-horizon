# ============================================================================
# DICT Horizon 最小化生产打包脚本
# 运行方式：powershell -ExecutionPolicy Bypass -File scripts\pack_release.ps1 -Domain "https://your-domain.example.com"
param(
    [string]$Domain = "https://your-domain.example.com"
)
# ============================================================================
$ErrorActionPreference = "Stop"

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ReleaseDir = Join-Path $Root "dist\dict-horizon-release"
$ZipPath = Join-Path $Root "dist\dict-horizon-release.zip"

Write-Host "[1/4] 写入生产前端环境变量并执行 Next.js standalone 打包..." -ForegroundColor Cyan
Set-Content -Path (Join-Path $Root "frontend\.env.production") -Value "NEXT_PUBLIC_API_BASE_URL=$Domain/api/v1" -Encoding UTF8
Push-Location (Join-Path $Root "frontend")
npm run build
if ($LASTEXITCODE -ne 0) { throw "前端打包失败" }
Pop-Location

Write-Host "[2/4] 组装最小化发布目录..." -ForegroundColor Cyan
if (Test-Path $ReleaseDir) { Remove-Item -Recurse -Force $ReleaseDir }
New-Item -ItemType Directory -Force -Path "$ReleaseDir\frontend\.next", "$ReleaseDir\backend", "$ReleaseDir\extension" | Out-Null

# 前端最小产物：standalone + .next/static + public（不含 500MB+ 完整 node_modules）
Copy-Item -Path "$Root\frontend\.next\standalone\*" -Destination "$ReleaseDir\frontend" -Recurse -Force
Copy-Item -Path "$Root\frontend\.next\static" -Destination "$ReleaseDir\frontend\.next\static" -Recurse -Force
Copy-Item -Path "$Root\frontend\public" -Destination "$ReleaseDir\frontend\public" -Recurse -Force

# 将发布包中的 package.json start 命令改为 node server.js，兼容宝塔/1Panel 直接跑 npm run start
$PkgPath = "$ReleaseDir\frontend\package.json"
if (Test-Path $PkgPath) {
    $pkg = Get-Content -Raw -Encoding UTF8 $PkgPath | ConvertFrom-Json
    $pkg.scripts.start = "node server.js"
    $pkg | ConvertTo-Json -Depth 10 | Set-Content -Path $PkgPath -Encoding UTF8
}

# 后端最小产物：仅 app/ 与 requirements.txt（排除 __pycache__ 与 .venv）
Copy-Item -Path "$Root\backend\app" -Destination "$ReleaseDir\backend\app" -Recurse -Force
Copy-Item -Path "$Root\backend\requirements.txt" -Destination "$ReleaseDir\backend\requirements.txt" -Force
Get-ChildItem -Path "$ReleaseDir\backend" -Recurse -Directory -Filter "__pycache__" | Remove-Item -Recurse -Force

# 浏览器同步插件源码（供顶栏下载接口动态打包）
Copy-Item -Path "$Root\extension\*" -Destination "$ReleaseDir\extension" -Recurse -Force

# 生产后端环境变量模板
@"
APP_ENV=production
CORS_ORIGINS=$Domain
JWT_SECRET_KEY=请替换为64位随机强密钥
JWT_EXPIRE_MINUTES=720
DATABASE_URL=mysql+pymysql://root:你的生产密码@127.0.0.1:3306/dict_horizon?charset=utf8mb4
LLM_PROVIDER=demo
"@ | Set-Content -Path "$ReleaseDir\backend\.env.example" -Encoding UTF8

# 一键启动脚本
@"
`$env:PORT = "3000"
`$env:HOSTNAME = "127.0.0.1"
node "`$PSScriptRoot\frontend\server.js"
"@ | Set-Content -Path "$ReleaseDir\start_frontend.ps1" -Encoding UTF8

@"
Set-Location "`$PSScriptRoot\backend"
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips="127.0.0.1"
"@ | Set-Content -Path "$ReleaseDir\start_backend.ps1" -Encoding UTF8

Write-Host "[3/4] 压缩为单个发布包..." -ForegroundColor Cyan
if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
Compress-Archive -Path "$ReleaseDir\*" -DestinationPath $ZipPath -CompressionLevel Optimal

$sizeMB = [math]::Round((Get-Item $ZipPath).Length / 1MB, 2)
Write-Host "[4/4] 最小化打包完成：$ZipPath ($sizeMB MB)" -ForegroundColor Green
