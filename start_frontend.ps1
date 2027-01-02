$env:NODE_ENV = "production"
$env:PORT = "3000"
$env:HOSTNAME = "127.0.0.1"
Set-Location (Join-Path $PSScriptRoot "frontend")
node server.js
