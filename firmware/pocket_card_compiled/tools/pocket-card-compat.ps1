param(
    [string] $EngineRoot = "",
    [string] $Output = "compat\report.json"
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")

function Resolve-EngineRoot {
    param([string] $RequestedRoot)

    $Candidates = @()
    if (-not [string]::IsNullOrWhiteSpace($RequestedRoot)) { $Candidates += $RequestedRoot }
    if (-not [string]::IsNullOrWhiteSpace($env:PUZZLESCRIPT_LABS_ENGINE_ROOT)) {
        $Candidates += $env:PUZZLESCRIPT_LABS_ENGINE_ROOT
    }
    $Candidates += (Join-Path $RepoRoot "..\..")

    foreach ($Candidate in $Candidates) {
        $Resolved = Resolve-Path $Candidate -ErrorAction SilentlyContinue
        if ($null -ne $Resolved -and (Test-Path (Join-Path $Resolved "native\include\puzzlescript\gba.h"))) {
            return $Resolved
        }
    }
    throw "Could not find the canonical PuzzleScript-labs engine checkout."
}

function Resolve-BuiltTool {
    param([string] $Root, [string] $Name)

    $Candidates = @(
        (Join-Path $Root "build-32\native\Release\$Name.exe"),
        (Join-Path $Root "build\native\Release\$Name.exe"),
        (Join-Path $Root "build\native\Debug\$Name.exe")
    )
    foreach ($Candidate in $Candidates) {
        if (Test-Path $Candidate) { return (Resolve-Path $Candidate) }
    }
    throw "Could not find built $Name under $Root."
}

$Engine = Resolve-EngineRoot $EngineRoot
$Exporter = Resolve-BuiltTool $Engine "puzzlescript_cpp"
$HandheldReport = Resolve-BuiltTool $Engine "puzzlescript_handheld_report"
$DemoDir = Join-Path $Engine "src\demo"
$Games = @(
    (Join-Path $RepoRoot "games\smoke-sokoban.ps"),
    (Join-Path $RepoRoot "games\compat-again.ps"),
    (Join-Path $RepoRoot "games\compat-realtime.ps"),
    (Join-Path $RepoRoot "games\compat-save.ps"),
    (Join-Path $DemoDir "sokoban_basic.txt"),
    (Join-Path $DemoDir "againexample.txt"),
    (Join-Path $DemoDir "dropswap.txt"),
    (Join-Path $DemoDir "easyenigma.txt"),
    (Join-Path $DemoDir "bouncers.txt"),
    (Join-Path $DemoDir "sok7.txt"),
    (Join-Path $DemoDir "sokoban_basic_zoomscreen.txt"),
    (Join-Path $DemoDir "atlas shrank.txt"),
    (Join-Path $DemoDir "actiontest.txt")
) | ForEach-Object { (Resolve-Path $_).Path }

$ReportArguments = @("--display", "320x240")
foreach ($Game in $Games) { $ReportArguments += @("--source", $Game) }
$LayoutJson = (& $HandheldReport @ReportArguments | Out-String).Trim()
if ($LASTEXITCODE -ne 0) { throw "Handheld compatibility report failed." }
$Layout = $LayoutJson | ConvertFrom-Json

$OutputPath = if ([System.IO.Path]::IsPathRooted($Output)) {
    [System.IO.Path]::GetFullPath($Output)
} else {
    [System.IO.Path]::GetFullPath((Join-Path $RepoRoot $Output))
}
$OutputDirectory = Split-Path -Parent $OutputPath
$CartridgeRoot = Join-Path $OutputDirectory "cartridges"
New-Item -ItemType Directory -Force -Path $CartridgeRoot | Out-Null

$Exports = @()
for ($Index = 0; $Index -lt $Games.Count; ++$Index) {
    $Game = $Games[$Index]
    $Slug = [System.IO.Path]::GetFileNameWithoutExtension($Game) -replace '[^A-Za-z0-9_-]', '-'
    $CartridgeDir = Join-Path $CartridgeRoot ("{0:D2}-{1}" -f $Index, $Slug)
    New-Item -ItemType Directory -Force -Path $CartridgeDir | Out-Null
    $ToolOutput = @(& $Exporter export-gba $Game --out $CartridgeDir --no-mmutil --no-lcd-contrast 2>&1)
    $ExitCode = $LASTEXITCODE
    $ManifestPath = Join-Path $CartridgeDir "gba_manifest.json"
    $Manifest = if ($ExitCode -eq 0 -and (Test-Path $ManifestPath)) {
        Get-Content -Raw $ManifestPath | ConvertFrom-Json
    } else { $null }
    $Exports += [ordered]@{
        source = $Game
        export_ok = $ExitCode -eq 0
        exit_code = $ExitCode
        object_count = if ($null -ne $Manifest) { $Manifest.object_count } else { $null }
        level_count = if ($null -ne $Manifest) { $Manifest.level_count } else { $null }
        estimated_session_bytes = if ($null -ne $Manifest) { $Manifest.estimated_session_bytes } else { $null }
        estimated_ewram_bytes = if ($null -ne $Manifest) { $Manifest.estimated_ewram_bytes } else { $null }
        generated_rule_source_bytes = if ($null -ne $Manifest) { $Manifest.generated_rule_source_bytes } else { $null }
        diagnostics = if ($null -ne $Manifest) { @($Manifest.diagnostics) } else { @($ToolOutput) }
    }
}

$Result = [ordered]@{
    schema_version = 1
    display_width = 320
    display_height = 240
    engine_root = $Engine.Path
    summary = [ordered]@{
        game_count = $Games.Count
        analyzed_ok = $Layout.summary.compiled_games
        layout_degraded_levels = $Layout.summary.degraded_levels
        exported_ok = @($Exports | Where-Object { $_.export_ok }).Count
        export_failures = @($Exports | Where-Object { -not $_.export_ok }).Count
    }
    exports = $Exports
    layout = $Layout
}

$Result | ConvertTo-Json -Depth 20 | Set-Content -Encoding UTF8 $OutputPath
Write-Output ("Pocket Card compatibility: analyzed={0}/{1} exported={2}/{1} degraded_levels={3}" -f `
    $Result.summary.analyzed_ok, $Result.summary.game_count, $Result.summary.exported_ok, $Result.summary.layout_degraded_levels)
Write-Output "Report: $OutputPath"
if ($Result.summary.export_failures -ne 0) { exit 1 }
