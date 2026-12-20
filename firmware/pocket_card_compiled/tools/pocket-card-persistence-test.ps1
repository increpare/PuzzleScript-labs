param(
    [string] $Port = "COM5",
    [switch] $NoRestore
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "esp-env.ps1")

$Python = Join-Path $env:IDF_PYTHON_ENV_PATH "Scripts\python.exe"
$Runner = Join-Path $PSScriptRoot "pocket-card.ps1"
$PersistenceTest = Join-Path $PSScriptRoot "pocket_card_persistence_test.py"
$BrowserTest = Join-Path $PSScriptRoot "pocket_card_browser_test.py"
$Failure = $null

function Flash-Game {
    param([string] $Game)
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Runner -Action flash -Port $Port -Game $Game
    if ($LASTEXITCODE -ne 0) { throw "Failed to build/flash $Game" }
}

function Flash-Catalog {
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Runner -Action flash -Port $Port
    if ($LASTEXITCODE -ne 0) { throw "Failed to restore the Pocket Card catalog" }
}

try {
    Flash-Game "games\compat-save.ps"
    & $Python $PersistenceTest --port $Port
    if ($LASTEXITCODE -ne 0) { throw "Persistence test failed" }
} catch {
    $Failure = $_
} finally {
    if (-not $NoRestore) {
        Flash-Catalog
    }
}

if ($null -ne $Failure) { throw $Failure }

if (-not $NoRestore) {
    & $Python $BrowserTest --port $Port
    if ($LASTEXITCODE -ne 0) { throw "Restored catalog browser test failed" }
}
