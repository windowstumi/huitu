param(
    [ValidateSet('all', 'server', 'client', 'admin')]
    [string]$Target = 'all'
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$candidates = @($env:HUITUAI_NODE)
$candidates += @(Get-Command node -All -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
$candidates += Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
$selectedNode = $null
foreach ($candidate in ($candidates | Where-Object { $_ } | Select-Object -Unique)) {
    if (-not (Test-Path -LiteralPath $candidate)) { continue }
    $version = & $candidate -p 'process.versions.node' 2>$null
    if ($LASTEXITCODE -eq 0 -and $version -match '^(\d+)\.(\d+)\.' -and ([int]$Matches[1] -gt 22 -or ([int]$Matches[1] -eq 22 -and [int]$Matches[2] -ge 13))) {
        $selectedNode = $candidate
        break
    }
}
if (-not $selectedNode) { throw 'Node.js 24 LTS (minimum 22.13) is required. Install it or set HUITUAI_NODE to its full executable path.' }
# The launcher calls npm-cli.js with the selected Node, bypassing broken old npm.cmd wrappers.
if ($Target -eq 'all') { & $selectedNode scripts/dev.mjs }
else { & $selectedNode scripts/dev.mjs $Target }
exit $LASTEXITCODE
