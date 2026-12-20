param([Parameter(Mandatory)][ValidatePattern('^[a-z0-9-]+$')][string]$Variant,[switch]$Verify,[switch]$Profile,[string]$Libraries)
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$product = if ($env:PS_ENGINE) {$env:PS_ENGINE} else {"$env:USERPROFILE/Documents/GitHub/PuzzleScript-labs"}
$native = Join-Path $product 'native'
$lib = if($Libraries){$Libraries} else {Join-Path $root 'gpu/mis/build-refresh-on-r1/native'}
$dir = Join-Path $root "tmp/mis95-throughput/rules/$Variant"
node "$PSScriptRoot/../native.cjs" fast
if($LASTEXITCODE){throw 'Failed to prepare solver'}
node "$PSScriptRoot/stage.cjs" $Variant
if($LASTEXITCODE){throw 'Failed to stage'}
& 'C:/Program Files/Microsoft Visual Studio/2022/Community/Common7/Tools/Launch-VsDevShell.ps1' -Arch amd64 -HostArch amd64 -SkipAutomaticLocation | Out-Null
Push-Location -LiteralPath $dir
try {
    $flags = @('/nologo','/EHsc','/O2','/Ob2','/DNDEBUG','/std:c++20','/MD','/bigobj','/DWIN32','/D_WINDOWS','/DNOMINMAX','/DPS_INTERPRETER_OBJECT_CELL_INDEX=1','/DPS_MASK_WORD_BITS=32','/DPS_INTERPRETER_TUNING=1','/DPS_PATTERN_MATCH_KERNEL=11','/D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_NONE',"/I$native/src","/I$native/src/wasm","/I$native/include","/I$native/third_party/simdjson")
    if ($Verify) { $flags += '/DMIS_VERIFY_TURNS=1' }
    if ($Profile) { $flags += '/DMIS_COUNTERS=1' }
    & cl.exe @flags /Fe:mis-native-worker.exe /MP "$native/src/desktop/mis_worker.cpp" solver.cpp difficulty.cpp core.cpp "$lib/puzzlescript_native.lib" "$lib/puzzlescript_compiler.lib" /link /INCREMENTAL:NO
    if ($LASTEXITCODE) {throw "Build failed $LASTEXITCODE"}
} finally { Pop-Location }
