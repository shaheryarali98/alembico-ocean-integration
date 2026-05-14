# start-all.ps1 — Starts Node.js server + Cloudflare quick tunnel
# Run as: powershell -ExecutionPolicy Bypass -File C:\alembico\ocean-integration\start-all.ps1

$ErrorActionPreference = "Continue"
$projectDir = "C:\alembico\ocean-integration"
$cloudflared = "C:\alembico\cloudflared.exe"
$logFile = "$projectDir\tunnel.log"

# Ensure PATH includes Node
$env:Path = [System.Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path', 'User')

# Kill any existing Node servers on port 80
$existing = Get-NetTCPConnection -LocalPort 80 -ErrorAction SilentlyContinue
if ($existing) {
    $existing.OwningProcess | Sort-Object -Unique | ForEach-Object {
        Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Seconds 1
}

# Start Node.js in background
Set-Location $projectDir
$nodeJob = Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory $projectDir -WindowStyle Hidden -PassThru
Write-Host "Node.js started (PID $($nodeJob.Id))"
Start-Sleep -Seconds 2

# Start cloudflared tunnel and capture URL from stderr
$tunnelProc = Start-Process -FilePath $cloudflared -ArgumentList "tunnel --url http://localhost:80" `
    -RedirectStandardError $logFile -WindowStyle Hidden -PassThru
Write-Host "Cloudflared started (PID $($tunnelProc.Id))"

# Wait for the tunnel URL to appear in the log
$maxWait = 30
$tunnelUrl = $null
for ($i = 0; $i -lt $maxWait; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Path $logFile) {
        $content = Get-Content $logFile -Raw -ErrorAction SilentlyContinue
        if ($content -match '(https://[a-z0-9-]+\.trycloudflare\.com)') {
            $tunnelUrl = $Matches[1]
            break
        }
    }
}

if ($tunnelUrl) {
    Write-Host "Tunnel URL: $tunnelUrl"

    # Update .env BASE_URL
    $envFile = "$projectDir\.env"
    $envContent = Get-Content $envFile -Raw
    $envContent = $envContent -replace 'BASE_URL=.*', "BASE_URL=$tunnelUrl"
    Set-Content -Path $envFile -Value $envContent.TrimEnd()

    # Restart Node to pick up new BASE_URL
    Stop-Process -Id $nodeJob.Id -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1
    $nodeJob = Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory $projectDir -WindowStyle Hidden -PassThru
    Write-Host "Node.js restarted with new BASE_URL (PID $($nodeJob.Id))"

    # Save URL for reference
    Set-Content -Path "$projectDir\current-tunnel-url.txt" -Value $tunnelUrl
    Write-Host ""
    Write-Host "=========================================="
    Write-Host " All services running!"
    Write-Host " Tunnel: $tunnelUrl"
    Write-Host " Health: $tunnelUrl/health"
    Write-Host " SMART:  $tunnelUrl/.well-known/smart-configuration"
    Write-Host "=========================================="
} else {
    Write-Host "WARNING: Could not detect tunnel URL after ${maxWait}s"
    Write-Host "Check $logFile for details"
}
