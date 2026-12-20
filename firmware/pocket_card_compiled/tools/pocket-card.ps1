param(
    [ValidateSet("configure", "build", "flash", "monitor", "flash-monitor", "chip-id")]
    [string] $Action = "build",

    [string] $Port = "",

    [string] $Game = "",

    [string] $Catalog = "games.json",

    [string] $EngineRoot = ""
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "esp-env.ps1")

# esp-env.ps1 serves the existing RISC-V ESP32-P4 project too. Let ESP-IDF's
# target toolchain file select the Xtensa compiler for this ESP32-S3 build.
foreach ($CompilerVariable in @("CC", "CXX", "ASM")) {
    Remove-Item -Path "Env:$CompilerVariable" -ErrorAction SilentlyContinue
}
$XtensaBin = "C:\Espressif\tools\xtensa-esp-elf\esp-15.2.0_20251204\xtensa-esp-elf\bin"
$NinjaDir = "C:\Espressif\tools\ninja\1.12.1"
$CleanPath = "$NinjaDir;$XtensaBin;$env:PATH"
[Environment]::SetEnvironmentVariable("Path", $null, [EnvironmentVariableTarget]::Process)
[Environment]::SetEnvironmentVariable("PATH", $CleanPath, [EnvironmentVariableTarget]::Process)
$env:CC = Join-Path $XtensaBin "xtensa-esp32s3-elf-gcc.exe"
$env:CXX = Join-Path $XtensaBin "xtensa-esp32s3-elf-g++.exe"
$env:ASM = $env:CC

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$ProjectDir = $RepoRoot
$BuildDir = Join-Path $ProjectDir "build"
$Python = Join-Path $env:IDF_PYTHON_ENV_PATH "Scripts\python.exe"
$IdfPy = Join-Path $env:IDF_PATH "tools\idf.py"
$Ninja = Join-Path $NinjaDir "ninja.exe"

function Resolve-EngineRoot {
    param([string] $RequestedRoot)

    $Candidates = @()
    if (-not [string]::IsNullOrWhiteSpace($RequestedRoot)) {
        $Candidates += $RequestedRoot
    }
    if (-not [string]::IsNullOrWhiteSpace($env:PUZZLESCRIPT_LABS_ENGINE_ROOT)) {
        $Candidates += $env:PUZZLESCRIPT_LABS_ENGINE_ROOT
    }
    $Candidates += (Join-Path $RepoRoot "..\..")

    foreach ($Candidate in $Candidates) {
        if ([string]::IsNullOrWhiteSpace($Candidate)) { continue }
        $Resolved = Resolve-Path $Candidate -ErrorAction SilentlyContinue
        if ($null -ne $Resolved -and (Test-Path (Join-Path $Resolved "native\include\puzzlescript\gba.h"))) {
            return $Resolved
        }
    }
    throw "Could not find the canonical PuzzleScript-labs engine checkout. Pass -EngineRoot or set PUZZLESCRIPT_LABS_ENGINE_ROOT."
}

function Resolve-Exporter {
    param([string] $Root)

    $Candidates = @(
        (Join-Path $Root "build-32\native\Release\puzzlescript_cpp.exe"),
        (Join-Path $Root "build\native\Release\puzzlescript_cpp.exe"),
        (Join-Path $Root "build\native\puzzlescript_cpp.exe")
    )
    foreach ($Candidate in $Candidates) {
        if (Test-Path $Candidate) { return (Resolve-Path $Candidate) }
    }
    throw "The native PuzzleScript exporter is not built under $Root. Build the puzzlescript_cpp target first."
}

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

function Invoke-Idf {
    param(
        [string] $NativeDir,
        [string] $CartridgeDir,
        [Parameter(ValueFromRemainingArguments = $true)][string[]] $Arguments
    )

    $env:PS_NATIVE_DIR = $NativeDir
    $env:PS_CARTRIDGE_DIR = $CartridgeDir
    & $Python $IdfPy -C $ProjectDir -B $BuildDir `
        -D "IDF_TARGET=esp32s3" `
        -D "CMAKE_MAKE_PROGRAM=$Ninja" `
        -D "CMAKE_PROGRAM_PATH=$XtensaBin" `
        -D "PS_NATIVE_DIR=$NativeDir" `
        -D "PS_CARTRIDGE_DIR=$CartridgeDir" `
        @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "idf.py failed with exit code $LASTEXITCODE"
    }
}

if ($Action -eq "chip-id") {
    $ResolvedPort = Resolve-SerialPort $Port
    & $Python -m esptool -p $ResolvedPort chip-id
    if ($LASTEXITCODE -ne 0) {
        throw "esptool chip-id failed with exit code $LASTEXITCODE"
    }
    return
}

$ResolvedEngineRoot = Resolve-EngineRoot $EngineRoot
$Exporter = Resolve-Exporter $ResolvedEngineRoot
$FontGenerator = Join-Path $PSScriptRoot "generate_pocket_card_font.py"
$FontSource = Join-Path $ResolvedEngineRoot "src\js\font.js"
$FontOutput = Join-Path $ProjectDir "main\generated_puzzlescript_font.h"
& $Python $FontGenerator --source $FontSource --output $FontOutput
if ($LASTEXITCODE -ne 0) {
    throw "PuzzleScript font generation failed with exit code $LASTEXITCODE"
}
$GeneratedDir = Join-Path $ProjectDir "generated"
$CatalogGenerator = Join-Path $PSScriptRoot "pocket_card_catalog.py"
$GeneratorArguments = @(
    $CatalogGenerator,
    "--exporter", $Exporter,
    "--repo-root", $RepoRoot,
    "--engine-root", $ResolvedEngineRoot,
    "--out", $GeneratedDir
)
if (-not [string]::IsNullOrWhiteSpace($Game)) {
    if ([System.IO.Path]::IsPathRooted($Game)) {
        $GamePath = Resolve-Path $Game
    } else {
        $GamePath = Resolve-Path (Join-Path $RepoRoot $Game)
    }
    $GeneratorArguments += @("--game", $GamePath)
} else {
    if ([System.IO.Path]::IsPathRooted($Catalog)) {
        $CatalogPath = Resolve-Path $Catalog
    } else {
        $CatalogPath = Resolve-Path (Join-Path $RepoRoot $Catalog)
    }
    $GeneratorArguments += @("--catalog", $CatalogPath)
}
& $Python @GeneratorArguments
if ($LASTEXITCODE -ne 0) {
    throw "PuzzleScript catalog generation failed with exit code $LASTEXITCODE"
}
$NativeDir = (Join-Path $ResolvedEngineRoot "native").Replace('\', '/')
$CartridgeDir = $GeneratedDir.Replace('\', '/')

if ($Action -eq "configure") {
    Invoke-Idf -NativeDir $NativeDir -CartridgeDir $CartridgeDir reconfigure
    return
}

if ($Action -eq "monitor") {
    $ResolvedPort = Resolve-SerialPort $Port
    Invoke-Idf -NativeDir $NativeDir -CartridgeDir $CartridgeDir -p $ResolvedPort monitor
    return
}

Invoke-Idf -NativeDir $NativeDir -CartridgeDir $CartridgeDir build

$LinkMap = Join-Path $BuildDir "pocket_card_puzzlescript.map"
if (-not (Test-Path $LinkMap)) {
    throw "Pocket Card link map was not produced: $LinkMap"
}
$ForbiddenFirmwareObjects = @(Select-String -Path $LinkMap `
    -Pattern 'src[\\/](compiler|solver|search)[\\/]|simdjson|src[\\/]runtime[\\/]json' `
    -AllMatches)
if ($ForbiddenFirmwareObjects.Count -ne 0) {
    throw "Host-only compiler/loader code leaked into the Pocket Card firmware link map."
}
Write-Host "Runtime-only link gate passed (no compiler, JSON loader, solver, or search objects)."

if ($Action -eq "flash" -or $Action -eq "flash-monitor") {
    $ResolvedPort = Resolve-SerialPort $Port
    Invoke-Idf -NativeDir $NativeDir -CartridgeDir $CartridgeDir -p $ResolvedPort flash
}

if ($Action -eq "flash-monitor") {
    Invoke-Idf -NativeDir $NativeDir -CartridgeDir $CartridgeDir -p $ResolvedPort monitor
}
