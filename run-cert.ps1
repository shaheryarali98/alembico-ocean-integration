<#
.SYNOPSIS
  Run as Administrator.
  Stops IIS+WAS, gets SSL cert via Node.js ACME, starts AlembicOcean service.
#>
$ErrorActionPreference = 'Continue'
Start-Transcript -Path "C:\alembico\ocean-integration\cert-log.txt" -Force

$env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')
$node = (Get-Command node -ErrorAction Stop).Source

# 1. Stop everything on port 80
Write-Host "`n=== Stopping WAS + IIS ==="
net stop WAS /y 2>&1 | Out-Host
Set-Service W3SVC -StartupType Disabled -ErrorAction SilentlyContinue
Set-Service WAS   -StartupType Disabled -ErrorAction SilentlyContinue

# Also stop the AlembicOcean service if running
net stop AlembicOcean 2>&1 | Out-Host

# Kill stray node processes
Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 3

# Verify port 80 is free
$busy = Get-NetTCPConnection -LocalPort 80 -ErrorAction SilentlyContinue
if ($busy) {
    Write-Host "Port 80 held by PID $($busy[0].OwningProcess) – killing..."
    Stop-Process -Id $busy[0].OwningProcess -Force -ErrorAction SilentlyContinue
    Start-Sleep 2
}
Write-Host "Port 80 is free"

# 2. Get cert using our Node.js ACME client
Write-Host "`n=== Getting SSL certificate ==="
& $node "C:\alembico\ocean-integration\get-cert.js" 2>&1 | Out-Host

# 3. Start the service
Write-Host "`n=== Starting AlembicOcean service ==="
net start AlembicOcean 2>&1 | Out-Host

# Wait for it to start
Start-Sleep 5

# 4. Test
Write-Host "`n=== Testing ==="
try {
    [System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }
    $r = Invoke-WebRequest "https://localhost/health" -UseBasicParsing -TimeoutSec 10
    Write-Host "HTTPS: $($r.StatusCode) - $($r.Content)"
} catch {
    Write-Host "HTTPS: $($_.Exception.Message)"
}
try {
    $r = Invoke-WebRequest "http://localhost/health" -UseBasicParsing -TimeoutSec 10
    Write-Host "HTTP:  $($r.StatusCode) - $($r.Content)"
} catch {
    Write-Host "HTTP:  $($_.Exception.Message)"
}

Write-Host "`nDone!"
Stop-Transcript
