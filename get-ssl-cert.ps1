<#
.SYNOPSIS
  get-ssl-cert.ps1 – Run as Administrator
  Fully frees port 80 (stops IIS + WAS + HTTP.sys reservations),
  gets a Let's Encrypt SSL cert, then starts Node.js.
#>

$ErrorActionPreference = 'Stop'
Start-Transcript -Path "C:\alembico\ocean-integration\get-ssl-log.txt" -Force

$projectRoot = "C:\alembico\ocean-integration"
$certDir     = "C:\alembico\certs"
$domain      = "dev.alembico.com"
$wacmeDir    = "C:\tools\win-acme"

$env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')
$nodeExe  = (Get-Command node -ErrorAction Stop).Source

# ─────────────────────────────────────────────────
# 1.  FULLY free port 80 (stop WAS *and* W3SVC)
# ─────────────────────────────────────────────────
Write-Host "`n=== Freeing port 80 ==="
# Stop WAS first – this takes down W3SVC and releases HTTP.sys reservations
net stop WAS /y 2>&1 | ForEach-Object { Write-Host $_ }
# Disable auto-start
Set-Service W3SVC -StartupType Disabled -ErrorAction SilentlyContinue
Set-Service WAS   -StartupType Disabled -ErrorAction SilentlyContinue

# Also kill any stray Node.js processes
Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 3

# Verify port 80 is free
$listeners = Get-NetTCPConnection -LocalPort 80 -ErrorAction SilentlyContinue
if ($listeners) {
    Write-Host "WARNING: Port 80 still in use by PID $($listeners[0].OwningProcess)"
    # Try to kill whatever holds it
    Stop-Process -Id $listeners[0].OwningProcess -Force -ErrorAction SilentlyContinue
    Start-Sleep 2
} else {
    Write-Host "Port 80 is free."
}

# ─────────────────────────────────────────────────
# 2.  Get SSL certificate
# ─────────────────────────────────────────────────
Write-Host "`n=== Getting SSL certificate ==="
New-Item -ItemType Directory -Path $certDir -Force | Out-Null

& "$wacmeDir\wacs.exe" `
    --target manual `
    --host $domain `
    --validation selfhosting `
    --store pemfiles `
    --pemfilespath $certDir `
    --accepttos `
    --emailaddress "admin@alembico.com" `
    --force `
    --nocache 2>&1 | ForEach-Object { Write-Host $_ }

Write-Host "`n=== Cert directory contents ==="
Get-ChildItem $certDir -Recurse | ForEach-Object { Write-Host "  $($_.FullName) ($($_.Length) bytes)" }

# ─────────────────────────────────────────────────
# 3.  Create Windows service using sc.exe + node-windows
# ─────────────────────────────────────────────────
Write-Host "`n=== Installing node-windows ==="
Set-Location $projectRoot
& $nodeExe (Join-Path (Split-Path $nodeExe) "node_modules\npm\bin\npm-cli.js") install node-windows --save 2>&1 | ForEach-Object { Write-Host $_ }

# Create the service installer script
$serviceScript = @"
const Service = require('node-windows').Service;
const svc = new Service({
  name: 'AlembicOcean',
  description: 'Alembico OceanMD Integration Server',
  script: 'C:\\alembico\\ocean-integration\\server.js',
  nodeOptions: [],
  env: [{ name: 'NODE_ENV', value: 'production' }]
});
svc.on('install', function() {
  console.log('Service installed. Starting...');
  svc.start();
});
svc.on('alreadyinstalled', function() {
  console.log('Already installed. Starting...');
  svc.start();
});
svc.install();
"@
Set-Content -Path "$projectRoot\install-service.js" -Value $serviceScript
& $nodeExe "$projectRoot\install-service.js" 2>&1 | ForEach-Object { Write-Host $_ }
Start-Sleep 5

# ─────────────────────────────────────────────────
# 4.  Firewall
# ─────────────────────────────────────────────────
New-NetFirewallRule -DisplayName "Node.js HTTP 80" -Direction Inbound -Protocol TCP -LocalPort 80 -Action Allow -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName "Node.js HTTPS 443" -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow -ErrorAction SilentlyContinue
Write-Host "Firewall rules OK"

# ─────────────────────────────────────────────────
# 5.  Quick test
# ─────────────────────────────────────────────────
Start-Sleep 5
Write-Host "`n=== Testing ==="
try {
    $r = Invoke-WebRequest "http://localhost/health" -UseBasicParsing -TimeoutSec 10
    Write-Host "HTTP  : $($r.StatusCode) - $($r.Content)"
} catch { Write-Host "HTTP  : $($_.Exception.Message)" }
try {
    $r = Invoke-WebRequest "https://localhost/health" -UseBasicParsing -TimeoutSec 10 -SkipCertificateCheck
    Write-Host "HTTPS : $($r.StatusCode) - $($r.Content)"
} catch { Write-Host "HTTPS : $($_.Exception.Message)" }

Write-Host "`n========================================="
Write-Host " Done! Test in browser:"
Write-Host "   https://$domain/health"
Write-Host "   https://$domain/.well-known/smart-configuration"
Write-Host "========================================="
Stop-Transcript
