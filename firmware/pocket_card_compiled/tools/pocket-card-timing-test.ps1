param(
    [string] $Port = "COM5",
    [switch] $NoRestore
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "esp-env.ps1")

$Python = Join-Path $env:IDF_PYTHON_ENV_PATH "Scripts\python.exe"
$Runner = Join-Path $PSScriptRoot "pocket-card.ps1"
$TimingTest = Join-Path $PSScriptRoot "pocket_card_timing_test.py"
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
    Flash-Game "games\compat-realtime.ps"
    & $Python $TimingTest --port $Port --mode realtime
    if ($LASTEXITCODE -ne 0) { throw "Realtime timing test failed" }

    Flash-Game "games\compat-again.ps"
    & $Python $TimingTest --port $Port --mode again
    if ($LASTEXITCODE -ne 0) { throw "Again timing test failed" }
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
