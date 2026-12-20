param([ValidateSet("inspect","check","fast","control")][string]$Mode="fast",[string]$Libraries)
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$product = if ($env:PS_ENGINE) {$env:PS_ENGINE} else {"$env:USERPROFILE/Documents/GitHub/PuzzleScript-labs"}
$native = Join-Path $product 'native'
$lib = if($Libraries){$Libraries} else {Join-Path $root 'gpu/mis/build-refresh-on-r1/native'}
$dir = Join-Path $root "tmp/mis95-throughput/$Mode"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
& 'C:/Program Files/Microsoft Visual Studio/2022/Community/Common7/Tools/Launch-VsDevShell.ps1' -Arch amd64 -HostArch amd64 -SkipAutomaticLocation | Out-Null
Push-Location -LiteralPath $dir
try {
    $flags = @('/nologo','/EHsc','/O2','/Ob2','/DNDEBUG','/std:c++20','/MD','/bigobj','/DWIN32','/D_WINDOWS','/DNOMINMAX','/DPS_INTERPRETER_OBJECT_CELL_INDEX=1','/DPS_MASK_WORD_BITS=32','/D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_NONE',"/I$native/src","/I$native/src/wasm","/I$native/include","/I$native/third_party/simdjson","/I$PSScriptRoot")
    if ($Mode -eq "inspect") {
        $inputs = @("$PSScriptRoot/inspect.cpp")
    } else {
        $inputs = @('/MP',"$native/src/desktop/mis_worker.cpp","$dir/solver.cpp","$dir/difficulty.cpp")
        if ($Mode -eq 'check') { $flags += '/DMIS_VERIFY_TURNS=1' }
    }
    & cl.exe @flags /Fe:mis-native-worker.exe @inputs "$lib/puzzlescript_native.lib" "$lib/puzzlescript_compiler.lib" /link /INCREMENTAL:NO
    if ($LASTEXITCODE) {throw "Build failed $LASTEXITCODE"}
    if ($Mode -eq "inspect") {
        $games = Get-ChildItem '../game*.txt' | ForEach-Object {$_.FullName}
        & .\mis-native-worker.exe @games
    }
} finally { Pop-Location }
