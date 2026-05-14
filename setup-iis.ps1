<#
.SYNOPSIS
  setup-iis.ps1 – Run once as Administrator.
  Configures IIS + iisnode + SSL for the Alembico ↔ OceanMD integration.
#>

$ErrorActionPreference = 'Stop'
Start-Transcript -Path "C:\alembico\ocean-integration\setup-iis-log.txt" -Force

$projectRoot  = "C:\alembico\ocean-integration"
$wwwroot      = "C:\inetpub\wwwroot"
$siteName     = "Default Web Site"
$domain       = "dev.alembico.com"
$nodeExe      = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $nodeExe) {
    # Refresh PATH to pick up Node.js
    $env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')
    $nodeExe = (Get-Command node -ErrorAction SilentlyContinue).Source
}
Write-Host "Node.js: $nodeExe"

# ─────────────────────────────────────────────────
# 1.  Register iisnode as a global IIS module
# ─────────────────────────────────────────────────
$iisnodeDll = "C:\Program Files\iisnode\iisnode.dll"
if (-not (Test-Path $iisnodeDll)) {
    Write-Host "ERROR: iisnode.dll not found at $iisnodeDll. Please install iisnode first."
    Stop-Transcript; exit 1
}

Import-Module WebAdministration

# Check if iisnode is already registered
$existing = Get-WebConfiguration "system.webServer/globalModules/add" -PSPath "MACHINE/WEBROOT/APPHOST" |
    Where-Object { $_.name -eq 'iisnode' }

if (-not $existing) {
    Write-Host "Registering iisnode as global module..."
    Add-WebConfigurationProperty -PSPath "MACHINE/WEBROOT/APPHOST" `
        -Filter "system.webServer/globalModules" `
        -Name "." `
        -Value @{ name = "iisnode"; image = $iisnodeDll }

    # Also register in <modules>
    Add-WebConfigurationProperty -PSPath "MACHINE/WEBROOT/APPHOST" `
        -Filter "system.webServer/modules" `
        -Name "." `
        -Value @{ name = "iisnode" }

    Write-Host "iisnode registered."
} else {
    Write-Host "iisnode already registered."
}

# Allow iisnode handler to be used in web.config
$sectionGroup = Get-WebConfiguration "system.webServer/iisnode" -PSPath "MACHINE/WEBROOT/APPHOST" -ErrorAction SilentlyContinue
# Unlock the handlers section (so web.config can add iisnode handler)
Set-WebConfiguration "system.webServer/handlers" -PSPath "MACHINE/WEBROOT/APPHOST" `
    -Metadata overrideMode -Value Allow -ErrorAction SilentlyContinue

# ─────────────────────────────────────────────────
# 2.  Create the server.js bootstrap in wwwroot
# ─────────────────────────────────────────────────
$bootstrapFile = Join-Path $wwwroot "server.js"
$bootstrapCode = @"
// iisnode bootstrap - loads the real Alembico application
'use strict';
process.chdir('$($projectRoot -replace '\\','\\\\')');
require('$($projectRoot -replace '\\','\\\\')\\\\server.js');
"@
Set-Content -Path $bootstrapFile -Value $bootstrapCode -Force
Write-Host "Created bootstrap: $bootstrapFile"

# ─────────────────────────────────────────────────
# 3.  Ensure iisnode-compatible web.config
# ─────────────────────────────────────────────────
$webConfig = @"
<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <system.webServer>
    <handlers>
      <add name="iisnode" path="server.js" verb="*" modules="iisnode" />
    </handlers>
    <rewrite>
      <rules>
        <rule name="NodeInspector" patternSyntax="ECMAScript" stopProcessing="true">
          <match url="^server.js\/debug[\/]?" />
        </rule>
        <rule name="DynamicContent">
          <conditions>
            <add input="{REQUEST_FILENAME}" matchType="IsFile" negate="true" />
          </conditions>
          <action type="Rewrite" url="server.js" />
        </rule>
      </rules>
    </rewrite>
    <iisnode nodeProcessCommandLine="$nodeExe"
             loggingEnabled="true"
             logDirectory="iisnode-logs"
             watchedFiles="web.config;*.js"
             gracefulShutdownTimeout="60000" />
  </system.webServer>
</configuration>
"@
Set-Content -Path (Join-Path $wwwroot "web.config") -Value $webConfig -Force
Write-Host "Updated web.config"

# ─────────────────────────────────────────────────
# 4.  Fix IIS bindings
# ─────────────────────────────────────────────────
# Remove any bad HTTP-on-443 binding
Get-WebBinding -Name $siteName | Where-Object {
    $_.protocol -eq 'http' -and $_.bindingInformation -like '*:443:*'
} | ForEach-Object {
    Write-Host "Removing bad binding: $($_.protocol) $($_.bindingInformation)"
    Remove-WebBinding -Name $siteName -Protocol $_.protocol -BindingInformation $_.bindingInformation
}

# Ensure port 80 is bound
$has80 = Get-WebBinding -Name $siteName | Where-Object {
    $_.protocol -eq 'http' -and $_.bindingInformation -like '*:80:*'
}
if (-not $has80) {
    Write-Host "Adding HTTP *:80 binding..."
    New-WebBinding -Name $siteName -Protocol http -Port 80 -IPAddress '*'
}

# ─────────────────────────────────────────────────
# 5.  Get an SSL certificate (Let's Encrypt via win-acme)
# ─────────────────────────────────────────────────
$wacmeDir = "C:\tools\win-acme"
if (-not (Test-Path "$wacmeDir\wacs.exe")) {
    Write-Host "Downloading win-acme (Let's Encrypt client)..."
    New-Item -ItemType Directory -Path $wacmeDir -Force | Out-Null
    $wacmeUrl = "https://github.com/win-acme/win-acme/releases/download/v2.2.9.1701/win-acme.v2.2.9.1701.x64.trimmed.zip"
    Invoke-WebRequest -Uri $wacmeUrl -OutFile "$env:TEMP\win-acme.zip" -UseBasicParsing
    Expand-Archive -Path "$env:TEMP\win-acme.zip" -DestinationPath $wacmeDir -Force
    Write-Host "win-acme extracted to $wacmeDir"
}

# Run win-acme in unattended mode for dev.alembico.com
# This creates a cert and binds it to IIS automatically
if (Test-Path "$wacmeDir\wacs.exe") {
    Write-Host "Requesting Let's Encrypt SSL certificate for $domain..."
    & "$wacmeDir\wacs.exe" `
        --target manual `
        --host $domain `
        --validation selfhosting `
        --store certificatestore `
        --certificatestore My `
        --installation iis `
        --installationsiteid 1 `
        --accepttos `
        --emailaddress "admin@alembico.com" `
        --force 2>&1 | ForEach-Object { Write-Host $_ }
} else {
    Write-Host "WARNING: win-acme not found. You'll need to install an SSL cert manually."
}

# ─────────────────────────────────────────────────
# 6.  Verify HTTPS binding exists
# ─────────────────────────────────────────────────
$httpsBinding = Get-WebBinding -Name $siteName | Where-Object { $_.protocol -eq 'https' }
if ($httpsBinding) {
    Write-Host "HTTPS binding exists: $($httpsBinding.bindingInformation)"
} else {
    Write-Host "WARNING: No HTTPS binding yet. SSL cert setup may have failed."
    Write-Host "You can manually add an HTTPS binding later via IIS Manager."
}

# ─────────────────────────────────────────────────
# 7.  Set folder permissions so IIS worker can read the project
# ─────────────────────────────────────────────────
$acl = Get-Acl $projectRoot
$iisUser = New-Object System.Security.AccessControl.FileSystemAccessRule(
    "IIS_IUSRS", "ReadAndExecute", "ContainerInherit,ObjectInherit", "None", "Allow"
)
$acl.SetAccessRule($iisUser)
Set-Acl -Path $projectRoot -AclObject $acl
Write-Host "Granted IIS_IUSRS read access to $projectRoot"

# Same for wwwroot iisnode-logs directory
New-Item -ItemType Directory -Path "$wwwroot\iisnode-logs" -Force | Out-Null
$logAcl = Get-Acl "$wwwroot\iisnode-logs"
$logUser = New-Object System.Security.AccessControl.FileSystemAccessRule(
    "IIS_IUSRS", "FullControl", "ContainerInherit,ObjectInherit", "None", "Allow"
)
$logAcl.SetAccessRule($logUser)
Set-Acl -Path "$wwwroot\iisnode-logs" -AclObject $logAcl
Write-Host "Granted IIS_IUSRS write access to iisnode-logs"

# ─────────────────────────────────────────────────
# 8.  Start the site and restart IIS
# ─────────────────────────────────────────────────
iisreset /restart /noforce
Start-Sleep 3
Start-Website -Name $siteName -ErrorAction SilentlyContinue
Write-Host ""
Write-Host "=========================================="
Write-Host " Setup complete!"
Write-Host " Test: http://$domain/"
Write-Host " Test: http://$domain/health"
Write-Host "=========================================="

Stop-Transcript
