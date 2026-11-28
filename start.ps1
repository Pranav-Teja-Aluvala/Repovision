param([switch]$Setup, [int]$Port = 8765)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
$frontend = Join-Path $root 'frontend'
if (!(Test-Path -LiteralPath $python)) {
    & python -m venv (Join-Path $root '.venv')
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $Setup = $true
}
if ($Setup -or !(Test-Path -LiteralPath (Join-Path $frontend 'dist\index.html'))) {
    & $python -m pip install -r (Join-Path $root 'backend\requirements.txt')
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Push-Location $frontend
    try {
        & npm.cmd ci --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally { Pop-Location }
}
Push-Location (Join-Path $root 'backend')
try {
    & $python -m repovision serve --port $Port
    exit $LASTEXITCODE
} finally { Pop-Location }
