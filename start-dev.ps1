$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$nodeCandidates = @(Get-Command node -All -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
$bundledNode = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
if (Test-Path -LiteralPath $bundledNode) { $nodeCandidates += $bundledNode }
$selectedNode = $null
foreach ($candidate in ($nodeCandidates | Select-Object -Unique)) {
    $nodeVersion = & $candidate -p 'process.versions.node' 2>$null
    if ($nodeVersion -match '^(\d+)\.' -and [int]$Matches[1] -ge 22) { $selectedNode = $candidate; break }
}
if (-not $selectedNode) { throw 'Node.js 22 or newer is required. Install Node.js LTS and run again.' }
$env:PATH = (Split-Path -Parent $selectedNode) + [IO.Path]::PathSeparator + $env:PATH
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) { throw 'pnpm is required. Install pnpm 11 with your package manager and run again.' }
if (-not (Test-Path -LiteralPath '.env')) { & $selectedNode scripts/setup.mjs }
if (-not (Test-Path -LiteralPath 'apps\server\node_modules')) {
    pnpm install
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
}
pnpm dev
