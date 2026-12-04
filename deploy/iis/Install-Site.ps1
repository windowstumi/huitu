param(
    [string]$HostName,
    [string]$CertificateThumbprint,
    [string]$SiteName = 'HuituAI',
    [string]$DeployRoot = 'C:\HuituAI',
    [switch]$ConfigureArr,
    [switch]$LocalPreview
)
$ErrorActionPreference = 'Stop'
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run PowerShell as Administrator.' }
if (-not $LocalPreview -and ($HostName -notmatch '^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$' -or $HostName -notmatch '\.')) { throw 'HostName must be a DNS hostname without scheme or path, or use -LocalPreview.' }
$root = (Resolve-Path -LiteralPath $DeployRoot).Path
$webRoot = Join-Path $root 'www'
if (-not (Test-Path -LiteralPath (Join-Path $webRoot 'web.config'))) { throw 'Copy the generated deployment bundle to DeployRoot first.' }
if (-not $LocalPreview) {
    $thumbprint = $CertificateThumbprint.Replace(' ', '')
    if ($thumbprint -notmatch '^[a-fA-F0-9]{40}$') { throw 'Invalid certificate thumbprint.' }
    $certificate = Get-Item -LiteralPath "Cert:\LocalMachine\My\$thumbprint"
    if (-not $certificate.HasPrivateKey -or $certificate.NotAfter -le (Get-Date)) { throw 'The HTTPS certificate needs a private key and must not be expired.' }
}
Import-Module WebAdministration
if (-not (Get-WebGlobalModule | Where-Object { $_.Name -eq 'RewriteModule' })) { throw 'Install Microsoft IIS URL Rewrite 2.1 first.' }
try { $proxy = Get-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name 'enabled' } catch { throw 'Install Microsoft Application Request Routing 3.0 first.' }
if ($ConfigureArr) {
    # ARR proxy settings apply to the IIS server, including any other existing proxy sites.
    Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name 'enabled' -Value $true
    Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name 'timeout' -Value '00:05:00'
} elseif (-not $proxy.Value) { throw 'ARR proxy is disabled. Enable it in IIS, or pass -ConfigureArr to set server-wide proxy settings.' }
if (Test-Path "IIS:\Sites\$SiteName") { throw 'Site already exists; update its files without recreating or deleting the site.' }
$poolName = "$SiteName-Pool"
if (Test-Path "IIS:\AppPools\$poolName") { throw 'Application pool already exists; choose a different SiteName.' }
$bindings = if ($LocalPreview) { @('127.0.0.1:8080:') } else { @("*:80:$HostName", "*:443:$HostName") }
$collision = Get-WebBinding | Where-Object { $_.bindingInformation -in $bindings }
if ($collision) { throw 'This hostname binding already belongs to an IIS site.' }
New-WebAppPool -Name $poolName | Out-Null
Set-ItemProperty "IIS:\AppPools\$poolName" -Name managedRuntimeVersion -Value ''
if ($LocalPreview) {
    # Loopback-only preview; never bind this HTTP site to the public IP.
    [xml]$config = Get-Content -LiteralPath (Join-Path $webRoot 'web.config') -Raw
    $redirectRule = $config.SelectSingleNode('/configuration/system.webServer/rewrite/rules/rule[@name="HTTPS"]')
    if ($redirectRule) { [void]$redirectRule.ParentNode.RemoveChild($redirectRule) }
    $config.Save((Join-Path $webRoot 'web.config'))
    New-Website -Name $SiteName -PhysicalPath $webRoot -ApplicationPool $poolName -IPAddress '127.0.0.1' -Port 8080 | Out-Null
} else {
    [xml]$config = Get-Content -LiteralPath (Join-Path $webRoot 'web.config') -Raw
    $rules = $config.SelectSingleNode('/configuration/system.webServer/rewrite/rules')
    if (-not $rules) { throw 'The web.config rewrite rules are missing.' }
    if (-not $rules.SelectSingleNode('rule[@name="HTTPS"]')) {
        # Add HTTPS only when an actual certificate and domain binding are provided.
        $redirect = $config.CreateElement('rule')
        $redirect.SetAttribute('name', 'HTTPS')
        $redirect.SetAttribute('stopProcessing', 'true')
        $redirect.InnerXml = '<match url="(.*)" /><conditions><add input="{HTTPS}" pattern="^OFF$" ignoreCase="true" /></conditions><action type="Redirect" url="https://{HTTP_HOST}/{R:1}" redirectType="Permanent" />'
        $clear = $rules.SelectSingleNode('clear')
        if ($clear) { [void]$rules.InsertAfter($redirect, $clear) }
        else { [void]$rules.PrependChild($redirect) }
        $config.Save((Join-Path $webRoot 'web.config'))
    }
    New-Website -Name $SiteName -PhysicalPath $webRoot -ApplicationPool $poolName -Port 80 -HostHeader $HostName | Out-Null
    New-WebBinding -Name $SiteName -Protocol https -Port 443 -HostHeader $HostName -SslFlags 1
    (Get-WebBinding -Name $SiteName -Protocol https).AddSslCertificate($thumbprint, 'My')
}
# Grant the site pool read-only access to static files. Node configuration lives outside www.
& icacls.exe $webRoot /grant "IIS AppPool\${poolName}:(OI)(CI)RX" /T | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Unable to grant the app pool read access.' }
if ($LocalPreview) { Write-Host 'Created local-only preview: http://127.0.0.1:8080. Open it inside Remote Desktop; do not add a public HTTP binding.' }
else { Write-Host "Created https://$HostName. Verify the certificate matches this DNS name and allow inbound 80/443 in the cloud firewall." }
