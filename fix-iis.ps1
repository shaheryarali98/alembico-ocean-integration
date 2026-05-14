# fix-iis.ps1 – Run as Administrator
# Fixes IIS site bindings, re-enables the Default Web Site, and sets
# up port 80 and later port 443 (after cert is added).

Start-Transcript -Path "C:\alembico\ocean-integration\fix-iis-output.txt" -Force

Import-Module WebAdministration -ErrorAction Stop

$siteName = "Default Web Site"
$site = Get-Website -Name $siteName

Write-Host "Current state: $($site.State)"
Write-Host "Physical path: $($site.PhysicalPath)"

# --- Remove bad port-443 HTTP binding that disabled the site ---
$bindings = $site | Get-WebBinding
Write-Host "Current bindings:"
$bindings | ForEach-Object { Write-Host "  $($_.protocol) $($_.bindingInformation)" }

# Remove any HTTP binding on port 443 (wrong protocol for that port)
Get-WebBinding -Name $siteName | Where-Object {
    $_.protocol -eq 'http' -and $_.bindingInformation -like '*:443:*'
} | ForEach-Object {
    Write-Host "Removing bad binding: $($_.protocol) $($_.bindingInformation)"
    Remove-WebBinding -Name $siteName -Protocol $_.protocol -BindingInformation $_.bindingInformation
}

# Make sure there's a clean HTTP binding on port 80 for all IPs
$has80 = $bindings | Where-Object { $_.protocol -eq 'http' -and $_.bindingInformation -like '*:80:*' }
if (-not $has80) {
    Write-Host "Adding HTTP port 80 binding..."
    New-WebBinding -Name $siteName -Protocol http -Port 80 -IPAddress '*'
}

# --- Re-enable the site ---
Start-Website -Name $siteName
Write-Host "Site state after fix: $((Get-Website -Name $siteName).State)"

# --- Confirm iisnode module is registered ---
$globalModules = Get-WebConfiguration "system.webServer/globalModules/add" -PSPath "MACHINE/WEBROOT/APPHOST"
$iisnodeModule = $globalModules | Where-Object { $_.name -eq 'iisnode' }
if ($iisnodeModule) {
    Write-Host "iisnode global module: REGISTERED at $($iisnodeModule.image)"
} else {
    Write-Host "iisnode global module NOT found – trying to register..."
    $iisNodeDll = "C:\Program Files\iisnode\iisnode.dll"
    if (Test-Path $iisNodeDll) {
        Add-WebConfiguration "system.webServer/globalModules" -PSPath "MACHINE/WEBROOT/APPHOST" `
            -Value @{ name = "iisnode"; image = $iisNodeDll }
        Write-Host "iisnode registered."
    } else {
        Write-Host "ERROR: iisnode.dll not found at $iisNodeDll"
    }
}

iisreset /restart /noforce
Write-Host "Done."
Stop-Transcript
