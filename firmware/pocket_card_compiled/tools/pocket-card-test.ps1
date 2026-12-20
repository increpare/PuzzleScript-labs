param(
    [string] $Port = "",
    [string] $Game = "games\smoke-sokoban.ps",
    [switch] $NoRestore
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "esp-env.ps1")

function Resolve-SerialPort {
    param([string] $RequestedPort)

    if (-not [string]::IsNullOrWhiteSpace($RequestedPort)) {
        return $RequestedPort
    }

    $Ports = @([System.IO.Ports.SerialPort]::GetPortNames() | Sort-Object)
    if ($Ports.Count -eq 1) {
        return $Ports[0]
    }
    if ($Ports.Count -eq 0) {
        throw "No serial ports detected. Pass -Port COMx."
    }
    throw "Multiple serial ports detected: $($Ports -join ', '). Pass -Port COMx."
}

$ResolvedPort = Resolve-SerialPort $Port
$Python = Join-Path $env:IDF_PYTHON_ENV_PATH "Scripts\python.exe"
$env:PYTHONIOENCODING = "utf-8"
$Runner = Join-Path $PSScriptRoot "pocket-card.ps1"
$SerialTest = Join-Path $PSScriptRoot "serial_protocol_test.py"
$Failure = $null

function Flash-Game {
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Runner `
        -Action flash `
        -Port $ResolvedPort `
        -Game $Game
    if ($LASTEXITCODE -ne 0) {
        throw "Pocket Card single-game flash failed with exit code $LASTEXITCODE"
    }
}

function Flash-Catalog {
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Runner `
        -Action flash `
        -Port $ResolvedPort
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to restore the Pocket Card catalog"
    }
}

try {
    Flash-Game
    & $Python $SerialTest --port $ResolvedPort --start-with-action
    if ($LASTEXITCODE -ne 0) {
        throw "Pocket Card serial protocol test failed with exit code $LASTEXITCODE"
    }
} catch {
    $Failure = $_
} finally {
    if (-not $NoRestore) {
        Write-Host "Restoring the default multi-game catalog..."
        Flash-Catalog
    }
}

if ($null -ne $Failure) { throw $Failure }
