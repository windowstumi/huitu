param(
    [string]$DeployRoot = 'C:\HuituAI',
    [switch]$LocalPreview,
    [string]$PublicOrigin
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $DeployRoot).Path
$envPath = Join-Path $root 'server\.env'
if (Test-Path -LiteralPath $envPath) { throw 'server/.env already exists. Existing credentials are never overwritten.' }
if ($LocalPreview) { $PublicOrigin = 'http://127.0.0.1:8080' }
else {
    $uri = $null
    if (-not [Uri]::TryCreate($PublicOrigin, [UriKind]::Absolute, [ref]$uri) -or $uri.Scheme -ne 'https' -or $uri.AbsolutePath -ne '/' -or $uri.Query -or $uri.Fragment -or $uri.UserInfo) { throw 'Provide an HTTPS origin without a path, e.g. -PublicOrigin https://ai.example.com' }
    $PublicOrigin = $uri.GetLeftPart([UriPartial]::Authority)
}
$databaseHost = Read-Host 'PostgreSQL host [127.0.0.1]'
if (-not $databaseHost) { $databaseHost = '127.0.0.1' }
if ($databaseHost -notmatch '^[a-zA-Z0-9.-]+$') { throw 'Invalid PostgreSQL hostname.' }
$databaseName = Read-Host 'PostgreSQL database [huitu]'
if (-not $databaseName) { $databaseName = 'huitu' }
$databaseUser = Read-Host 'PostgreSQL username [huitu]'
if (-not $databaseUser) { $databaseUser = 'huitu' }
$securePassword = Read-Host 'PostgreSQL password (not displayed)' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try { $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
if (-not $password) { throw 'PostgreSQL password must not be empty.' }
function New-RandomHex([int]$length) {
    $bytes = New-Object byte[] $length
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ([BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
}
$template = if ($LocalPreview) { 'local-preview.env.example' } else { 'server\.env.example' }
$content = [IO.File]::ReadAllText((Join-Path $root $template))
$dbUrl = 'postgresql://{0}:{1}@{2}:5432/{3}' -f [Uri]::EscapeDataString($databaseUser), [Uri]::EscapeDataString($password), $databaseHost, [Uri]::EscapeDataString($databaseName)
$content = $content.Replace('postgresql://huitu:REPLACE_WITH_URL_ENCODED_PASSWORD@127.0.0.1:5432/huitu', $dbUrl)
$content = [regex]::Replace($content, '(?m)^PUBLIC_API_URL=.*$', { param($m) 'PUBLIC_API_URL=' + $PublicOrigin })
$content = [regex]::Replace($content, '(?m)^CORS_ORIGINS=.*$', { param($m) 'CORS_ORIGINS=' + $PublicOrigin })
$content = [regex]::Replace($content, '(?m)^JWT_SECRET=.*$', ('JWT_SECRET=' + (New-RandomHex 32)))
$content = [regex]::Replace($content, '(?m)^ENCRYPTION_KEY=.*$', ('ENCRYPTION_KEY=' + (New-RandomHex 32)))
$content = [regex]::Replace($content, '(?m)^ADMIN_PASSWORD=.*$', ('ADMIN_PASSWORD=' + (New-RandomHex 16)))
[IO.File]::WriteAllText($envPath, $content, (New-Object Text.UTF8Encoding($false)))
$password = $null; $content = $null; $dbUrl = $null
Write-Host 'Created server/.env with random local credentials. View ADMIN_PASSWORD locally; do not share the file.'
Write-Host 'This creates configuration only. Create the PostgreSQL role and database separately before starting the API.'
