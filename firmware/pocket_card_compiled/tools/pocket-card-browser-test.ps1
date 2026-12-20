param(
    [string] $Port = "COM5"
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "esp-env.ps1")

$Python = Join-Path $env:IDF_PYTHON_ENV_PATH "Scripts\python.exe"
$Runner = Join-Path $PSScriptRoot "pocket-card.ps1"

powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Runner -Action flash -Port $Port
if ($LASTEXITCODE -ne 0) { throw "Pocket Card catalog flash failed" }

& $Python (Join-Path $PSScriptRoot "pocket_card_browser_test.py") --port $Port --expected-games 99
if ($LASTEXITCODE -ne 0) { throw "Pocket Card browser test failed" }
