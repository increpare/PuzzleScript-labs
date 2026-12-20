param(
    [string]$Port = $env:POCKET_CARD_PORT,
    [switch]$BuildOnly,
    [switch]$Monitor
)

$ErrorActionPreference = "Stop"

$repo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$firmwareDir = Join-Path $repo "firmware\pocket_card"
$benchBuild = Join-Path $repo "build\pocket-card-mcp-bench"
$benchConfig = Join-Path $benchBuild "sdkconfig"

function Get-IdfPathCandidates {
    $candidates = [System.Collections.Generic.List[string]]::new()
    if ($env:IDF_PATH) { $candidates.Add($env:IDF_PATH) }
    $localPathFile = Join-Path $repo ".idf-path.local"
    if (Test-Path -LiteralPath $localPathFile) {
        $localPath = ([string](Get-Content -LiteralPath $localPathFile -ErrorAction SilentlyContinue |
            Where-Object { $_ -and -not $_.Trim().StartsWith("#") } |
            Select-Object -First 1)).Trim()
        if ($localPath) {
            if (-not [System.IO.Path]::IsPathRooted($localPath)) {
                $localPath = Join-Path $repo $localPath
            }
            $candidates.Add($localPath)
        }
    }
    $candidates.Add((Join-Path $HOME "esp\esp-idf"))
    $frameworksRoot = "C:\Espressif\frameworks"
    if ($env:OS -eq "Windows_NT" -and (Test-Path -LiteralPath $frameworksRoot)) {
        Get-ChildItem -LiteralPath $frameworksRoot -Directory -Filter "esp-idf-v*" |
            Sort-Object Name -Descending |
            ForEach-Object { $candidates.Add($_.FullName) }
    }
    return @($candidates | Where-Object { $_ } | Select-Object -Unique)
}

function Test-SerialPortFree {
    param([string]$PortName)
    try {
        $port = New-Object System.IO.Ports.SerialPort $PortName, 115200, 'None', 8, 'One'
        $port.ReadTimeout = 250
        $port.WriteTimeout = 250
        $port.Open()
        $port.Close()
        $port.Dispose()
        return $true
    }
    catch {
        return $false
    }
}

function Show-ComPortBusyHelp {
    param([string]$PortName)
    Write-Host ""
    Write-Host "COM port $PortName is busy." -ForegroundColor Red
    Write-Host "Common causes:"
    Write-Host "  - an idf.py monitor still running (including a Cursor agent background terminal)"
    Write-Host "  - Arduino Serial Monitor or another terminal on the same port"
    Write-Host ""
    Write-Host "Fix:"
    Write-Host "  1. Close any other serial monitor using $PortName"
    Write-Host "  2. Unplug/replug the USB cable"
    Write-Host "  3. Retry: .\scripts\pocket_card_mcp_bench.ps1 -Port $PortName"
    Write-Host ""
    Write-Host "Tip: flash first without -Monitor, then open monitor only after flash completes."
    Write-Host ""
}

function Ensure-EspIdf {
    if (Get-Command idf.py -ErrorAction SilentlyContinue) { return }
    foreach ($candidate in Get-IdfPathCandidates) {
        $exportScript = Join-Path $candidate "export.ps1"
        if (-not (Test-Path -LiteralPath $exportScript)) { continue }
        Write-Host "==> Loading ESP-IDF from $candidate"
        . $exportScript
        if (Get-Command idf.py -ErrorAction SilentlyContinue) { return }
    }
    throw "ESP-IDF not found. Install v5.4.x or create .idf-path.local"
}

function Assert-BenchConfig {
    $header = Join-Path $benchBuild "config\sdkconfig.h"
    $modes = @(Select-String -LiteralPath $header -Pattern '^#define CONFIG_POCKET_CARD_(MCP23017_BENCH|RUNTIME_PROBE|PLAYER_APP) 1$')
    if ($modes.Count -ne 1 -or $modes[0].Line -ne '#define CONFIG_POCKET_CARD_MCP23017_BENCH 1' -or
        -not (Select-String -LiteralPath $header -Pattern '^#define CONFIG_IDF_TARGET_ESP32S3 1$' -Quiet)) {
        throw "Expected an ESP32-S3 MCP23017 bench build. Refusing to continue."
    }
}

Push-Location $repo
try {
    Ensure-EspIdf
    Push-Location $firmwareDir
    try {
        # Seed only the dedicated bench configuration. The regular project's
        # sdkconfig and build directory may contain a player or probe image.
        New-Item -ItemType Directory -Force -Path $benchBuild | Out-Null
        $seed = @(Get-Content -LiteralPath "sdkconfig.defaults" |
            Where-Object { $_ -notmatch '^(# )?CONFIG_POCKET_CARD_(MCP23017_BENCH|RUNTIME_PROBE|PLAYER_APP)\b' })
        $seed += "CONFIG_POCKET_CARD_MCP23017_BENCH=y"
        Set-Content -LiteralPath $benchConfig -Value $seed -Encoding ascii
        Copy-Item -LiteralPath "dependencies.lock" -Destination $benchBuild -Force
        $idfArgs = @("-B", $benchBuild, "-D", "SDKCONFIG=$benchConfig",
                     "-D", "IDF_TARGET=esp32s3", "-D", "POCKET_CARD_BENCH_ONLY=ON")
        Write-Host "==> Build Pocket Card MCP23017 bench"
        idf.py @idfArgs reconfigure
        if ($LASTEXITCODE -ne 0) { throw "Reconfigure failed (exit $LASTEXITCODE)" }
        Assert-BenchConfig
        idf.py @idfArgs build
        if ($LASTEXITCODE -ne 0) { throw "Build failed (exit $LASTEXITCODE)" }
        Assert-BenchConfig

        if ($BuildOnly) {
            Write-Host "Build complete. Flash with: .\scripts\pocket_card_mcp_bench.ps1 -Port COM3 -Monitor"
            return
        }

        if ([string]::IsNullOrWhiteSpace($Port)) {
            throw "No serial port. Pass -Port COMx or set `$env:POCKET_CARD_PORT"
        }

        if (-not (Test-SerialPortFree -PortName $Port)) {
            Show-ComPortBusyHelp -PortName $Port
            throw "Serial port $Port is not available"
        }

        Write-Host "==> Flash MCP23017 bench on $Port"
        idf.py @idfArgs -p $Port flash
        if ($LASTEXITCODE -ne 0) { throw "Flash failed (exit $LASTEXITCODE)" }
        if ($Monitor) {
            Write-Host "==> Monitor on $Port (Ctrl+] to quit)"
            idf.py @idfArgs -p $Port monitor
            if ($LASTEXITCODE -ne 0) { throw "Monitor failed (exit $LASTEXITCODE)" }
        }
    }
    finally {
        Pop-Location
    }
}
finally {
    Pop-Location
}
