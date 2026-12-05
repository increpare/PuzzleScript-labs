param([Parameter(Mandatory)][string]$Output, [Parameter(Mandatory)][string]$Product, [Parameter(Mandatory)][string]$Libraries)
$ErrorActionPreference = 'Stop'
$native = Join-Path $Product 'native'
& 'C:/Program Files/Microsoft Visual Studio/2022/Community/Common7/Tools/Launch-VsDevShell.ps1' -Arch amd64 -HostArch amd64 -SkipAutomaticLocation | Out-Null
Push-Location -LiteralPath $Output
try {
    & cl.exe /nologo /EHsc /O2 /Ob2 /DNDEBUG /std:c++20 /MD /bigobj /DWIN32 /D_WINDOWS /DNOMINMAX /DPS_INTERPRETER_OBJECT_CELL_INDEX=1 /DPS_MASK_WORD_BITS=32 /D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_NONE "/I$native/src" "/I$native/src/wasm" "/I$native/include" "/I$native/third_party/simdjson" /Fe:mis-native-worker.exe mis_worker.cpp resume_difficulty.cpp "$Libraries/puzzlescript_native.lib" "$Libraries/puzzlescript_compiler.lib" /link /INCREMENTAL:NO
    exit $LASTEXITCODE
} finally { Pop-Location }
