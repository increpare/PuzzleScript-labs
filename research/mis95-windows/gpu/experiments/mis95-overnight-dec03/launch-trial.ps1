[CmdletBinding(SupportsShouldProcess)]
param(
    [ValidateSet('SharedBest','SharedDiverse','Private','SharedBestLocal','SeedOnly','SeedOnlyLocal','IndependentSeeds','StaggeredPresets','SeedsAndPresets','GpuProbe','WordScan','EightProducers','StartupGpuProbe','EightIndependent','WordEightIndependent','FirstCards','FirstCardsCpu','FirstCardsCombined','NativeRate','ReleasedCpu','ReleasedCuda')]
    [string]$Mode = 'SharedBest',
    [string]$Game,
    [switch]$ReleasedHelpers
)
$ErrorActionPreference = 'Stop'
$root = (Get-Item (Join-Path $PSScriptRoot '../../..')).FullName
$packageName = switch ($Mode) {
    'StaggeredPresets' { 'mis95-presets' }
    'SeedsAndPresets' { 'mis95-seeds-presets' }
    'IndependentSeeds' { 'mis95-presets-seed-control' }
    'GpuProbe' { 'mis95-gpu-probe' }
    'WordScan' { 'mis95-word-scan' }
    'EightProducers' { 'mis95-eight-producers' }
    'StartupGpuProbe' { 'mis95-probe-ramp' }
    'EightIndependent' { 'mis95-eight-independent' }
    'WordEightIndependent' { 'mis95-word-eight-independent' }
    'FirstCards' { 'mis95-first-cards' }
    'FirstCardsCpu' { 'mis95-first-cards' }
    'FirstCardsCombined' { 'mis95-first-cards-combined' }
    'NativeRate' { 'mis95-rate-pause' }
    'ReleasedCpu' { 'mis95-release-comparison' }
    'ReleasedCuda' { 'mis95-release-comparison' }
    default { if ($ReleasedHelpers) { 'mis95-editor-stock' } else { 'mis95-editor' } }
}
$package = Join-Path $root "build/$packageName"
$exePath = Join-Path $package 'win-unpacked/mis95.exe'
if ($Mode -in 'ReleasedCpu','ReleasedCuda') {
    $product = if ($env:PS_ENGINE) { $env:PS_ENGINE } else { Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'GitHub/PuzzleScript-labs' }
    $exePath = Join-Path $product 'release/mis/win-unpacked/mis95.exe'
}
$exe = (Get-Item -LiteralPath $exePath).FullName
$info = [Diagnostics.ProcessStartInfo]::new()
$info.FileName = $exe
$info.WorkingDirectory = Split-Path $exe
$info.UseShellExecute = $false
if ($Game) {
    $resolvedGame = Get-Item -LiteralPath $Game
    if ($resolvedGame.PSIsContainer) { throw 'Choose a PuzzleScript game file.' }
    $info.Arguments = '"' + $resolvedGame.FullName + '"'
}
$parents = @{ SharedBest='best'; SharedDiverse='diverse'; Private=''; SharedBestLocal='best'; SeedOnly=''; SeedOnlyLocal=''; IndependentSeeds=''; StaggeredPresets=''; SeedsAndPresets='' }
$settings = @{
    MIS95_USER_DATA = (Join-Path $package "profiles/$Mode")
    PUZZLESCRIPT_MIS_USER_DATA = (Join-Path $package "profiles/$Mode")
    MIS95_DISABLE_NATIVE = '0'
    MIS95_DISABLE_CUDA = ('0','1')[[int]($Mode -in 'ReleasedCpu','FirstCardsCpu')]
}
$generationSettings = @{
    MIS95_SCORE_LOANS = '1'
    MIS95_NATIVE_PRODUCERS = '4'
    MIS95_GPU_WARP_IO = 'warp'
    MIS95_GPU_POOL_CREDIT = '0'
    MIS95_TURN_CACHE = '1'
    MIS95_COMPACT_NODES = '1'
    MIS95_ADAPTIVE_PRODUCERS = ''
    MIS95_INLINE_BFS_CAP = '0'
    MIS95_PARENT_ARCHIVE = [string]$parents[$Mode]
    MIS95_EDITOR_ELITE = ('0','1')[[int]($Mode -in 'SharedBest','SharedDiverse','Private','SharedBestLocal')]
    MIS95_LOCAL_GPU_PROJECTION = ('0','1')[[int]$Mode.EndsWith('Local')]
}
foreach ($key in $generationSettings.Keys) {
    $info.EnvironmentVariables.Remove($key)
    if ($Mode -in 'SharedBest','SharedDiverse','Private','SharedBestLocal','SeedOnly','SeedOnlyLocal') {
        $info.EnvironmentVariables[$key] = $generationSettings[$key]
    }
}
foreach ($key in $settings.Keys) { $info.EnvironmentVariables[$key] = $settings[$key] }
$info.EnvironmentVariables.Remove('MIS95_NATIVE_EXE')
$info.EnvironmentVariables.Remove('ELECTRON_RUN_AS_NODE')
if ($PSCmdlet.ShouldProcess($exe, "Launch MIS95 with $Mode generation")) {
    [IO.Directory]::CreateDirectory($settings.MIS95_USER_DATA) | Out-Null
    [Diagnostics.Process]::Start($info) | Out-Null
}
