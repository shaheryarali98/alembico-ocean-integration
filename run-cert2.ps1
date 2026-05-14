<#
  Run elevated. Gets SSL cert then starts AlembicOcean service.
#>
$ErrorActionPreference = 'Continue'

$env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')

# Stop service and kill stray node processes
net stop alembicocean.exe 2>&1 | Out-Null
Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 2

# Get cert
& node "C:\alembico\ocean-integration\get-cert.js" 2>&1 | Out-Null

# Start service
net start alembicocean.exe 2>&1 | Out-Null

# Write status
$certExists = Test-Path "C:\alembico\certs\dev.alembico.com-chain.pem"
"cert_exists=$certExists" | Out-File "C:\alembico\ocean-integration\cert-status.txt" -Force
