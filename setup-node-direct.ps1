<#
.SYNOPSIS
  setup-node-direct.ps1  – Run as Administrator
  Stops IIS, gets a Let's Encrypt SSL cert, registers Node.js as a
  Windows service on ports 80 & 443 using NSSM.
#>

$ErrorActionPreference = 'Stop'
Start-Transcript -Path "C:\alembico\ocean-integration\setup-direct-log.txt" -Force

$projectRoot = "C:\alembico\ocean-integration"
$domain       = "dev.alembico.com"
$certDir      = "C:\alembico\certs"
$nssmDir      = "C:\tools\nssm"
$wacmeDir     = "C:\tools\win-acme"

# Refresh PATH
$env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')
$nodeExe = (Get-Command node -ErrorAction Stop).Source
Write-Host "Node.js: $nodeExe"

# ─────────────────────────────────────────────────
# 1.  Stop IIS so port 80 & 443 are free
# ─────────────────────────────────────────────────
Write-Host "`n=== Stopping IIS ==="
Stop-Service W3SVC -Force -ErrorAction SilentlyContinue
Set-Service  W3SVC -StartupType Disabled
Write-Host "IIS stopped and disabled (re-enable later with: Set-Service W3SVC -StartupType Automatic)"

# ─────────────────────────────────────────────────
# 2.  Get SSL certificate from Let's Encrypt
# ─────────────────────────────────────────────────
Write-Host "`n=== SSL Certificate ==="
New-Item -ItemType Directory -Path $certDir -Force | Out-Null

# Download win-acme if not already present
if (-not (Test-Path "$wacmeDir\wacs.exe")) {
    Write-Host "Downloading win-acme..."
    New-Item -ItemType Directory -Path $wacmeDir -Force | Out-Null
    $url = "https://github.com/win-acme/win-acme/releases/download/v2.2.9.1701/win-acme.v2.2.9.1701.x64.trimmed.zip"
    Invoke-WebRequest -Uri $url -OutFile "$env:TEMP\win-acme.zip" -UseBasicParsing
    Expand-Archive "$env:TEMP\win-acme.zip" -DestinationPath $wacmeDir -Force
}

Write-Host "Requesting Let's Encrypt certificate for $domain ..."
Write-Host "(Using standalone HTTP validation on port 80)"
& "$wacmeDir\wacs.exe" `
    --target manual `
    --host $domain `
    --validation selfhosting `
    --store pemfiles `
    --pemfilespath $certDir `
    --accepttos `
    --emailaddress "admin@alembico.com" `
    --force 2>&1 | ForEach-Object { Write-Host $_ }

# Check if cert files were created
$certFile = Join-Path $certDir "$domain-chain.pem"
$keyFile  = Join-Path $certDir "$domain-key.pem"
if ((Test-Path $certFile) -and (Test-Path $keyFile)) {
    Write-Host "SSL certificate saved to $certDir"
    Write-Host "  Cert : $certFile"
    Write-Host "  Key  : $keyFile"
} else {
    Write-Host "WARNING: PEM files not found in expected location. Checking alternatives..."
    Get-ChildItem $certDir -Recurse | ForEach-Object { Write-Host "  $($_.FullName)" }
}

# ─────────────────────────────────────────────────
# 3.  Download NSSM (Non-Sucking Service Manager)
# ─────────────────────────────────────────────────
Write-Host "`n=== NSSM ==="
if (-not (Test-Path "$nssmDir\nssm.exe")) {
    Write-Host "Downloading NSSM..."
    New-Item -ItemType Directory -Path $nssmDir -Force | Out-Null
    Invoke-WebRequest -Uri "https://nssm.cc/release/nssm-2.24.zip" -OutFile "$env:TEMP\nssm.zip" -UseBasicParsing
    Expand-Archive "$env:TEMP\nssm.zip" -DestinationPath "$env:TEMP\nssm-extract" -Force
    Copy-Item "$env:TEMP\nssm-extract\nssm-2.24\win64\nssm.exe" -Destination $nssmDir -Force
    Write-Host "NSSM installed to $nssmDir"
}

# ─────────────────────────────────────────────────
# 4.  Remove old service if it exists, then create new one
# ─────────────────────────────────────────────────
Write-Host "`n=== Creating Windows Service ==="
$nssm    = "$nssmDir\nssm.exe"
$svcName = "AlembicOcean"

& $nssm stop $svcName 2>$null
& $nssm remove $svcName confirm 2>$null

& $nssm install $svcName "$nodeExe" "server.js"
& $nssm set $svcName AppDirectory $projectRoot
& $nssm set $svcName Description "Alembico OceanMD Integration (Node.js)"
& $nssm set $svcName Start SERVICE_AUTO_START
& $nssm set $svcName AppStdout "$projectRoot\service-stdout.log"
& $nssm set $svcName AppStderr "$projectRoot\service-stderr.log"
& $nssm set $svcName AppRotateFiles 1
& $nssm set $svcName AppRotateBytes 5242880

# Set environment variables for the service (PORT=443 is handled in server.js)
& $nssm set $svcName AppEnvironmentExtra "NODE_ENV=production"

& $nssm start $svcName
Write-Host "Service '$svcName' started."

# ─────────────────────────────────────────────────
# 5.  Open firewall ports
# ─────────────────────────────────────────────────
Write-Host "`n=== Firewall ==="
New-NetFirewallRule -DisplayName "Node.js HTTP" -Direction Inbound -Protocol TCP -LocalPort 80 -Action Allow -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName "Node.js HTTPS" -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow -ErrorAction SilentlyContinue
Write-Host "Firewall rules added for ports 80 & 443"

# ─────────────────────────────────────────────────
Write-Host "`n=========================================="
Write-Host " Setup complete!"
Write-Host " HTTP:  http://$domain/"
Write-Host " HTTPS: https://$domain/"
Write-Host " Service name: $svcName"
Write-Host "=========================================="
Stop-Transcript
