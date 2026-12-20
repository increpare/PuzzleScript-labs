param([string]$Game, [switch]$CpuOnly, [switch]$Previous, [switch]$Throughput, [switch]$Rules, [switch]$Auto, [switch]$Search)
$ErrorActionPreference = 'Stop'
$versions = [ordered]@{
    Auto = '../../build/mis95-auto/win-unpacked/mis95.exe'
    Rules = '../../build/mis95-rules/win-unpacked/mis95.exe'
    Throughput = '../../build/mis95-throughput/win-unpacked/mis95.exe'
    Previous = 'desktop/release-r5/mis95.exe'
    Search = '../../build/mis95-search-desktop/win-unpacked/mis95.exe'
}
$selection = @()
foreach ($version in $versions.Keys) {
    if ($PSBoundParameters[$version]) { $selection += $version }
}
if ($selection.Count -gt 1) { throw 'Choose one preview version.' }
if ($selection.Count -eq 1) {
    $taskExe = Join-Path $PSScriptRoot $versions[$selection[0]]
    if (!(Test-Path -LiteralPath $taskExe -PathType Leaf)) { throw "The $($selection[0]) preview is missing." }
} else {
    $taskExe = Join-Path $PSScriptRoot $versions.Previous
    foreach ($version in $versions.Keys) {
        if ($version -eq 'Search') { continue }
        $candidatePath = Join-Path $PSScriptRoot $versions[$version]
        if (Test-Path -LiteralPath $candidatePath -PathType Leaf) { $taskExe = $candidatePath; break }
    }
}
if (!(Test-Path -LiteralPath $taskExe)) { throw 'Build the package with node gpu/mis/package-desktop.cjs first.' }
$taskProfile = Join-Path $PSScriptRoot 'desktop/user-profile'
$env:MIS95_USER_DATA = $taskProfile
$env:PUZZLESCRIPT_MIS_USER_DATA = $taskProfile
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Remove-Item Env:MIS95_TEST_HIDDEN -ErrorAction SilentlyContinue
if ($CpuOnly) { $env:MIS95_DISABLE_CUDA = '1' } else { Remove-Item Env:MIS95_DISABLE_CUDA -ErrorAction SilentlyContinue }
if ($Game) { & $taskExe (Resolve-Path -LiteralPath $Game).Path } else { & $taskExe }
