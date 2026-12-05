$ErrorActionPreference = 'Stop'
$engine = Join-Path $env:USERPROFILE 'Documents/GitHub/PuzzleScript-labs/native'
$output = (Resolve-Path 'tmp/mis95-overnight-dec03/routing/native').Path
$libs = (Resolve-Path 'gpu/mis/build-refresh-on-r1/native').Path
$turns = (Resolve-Path 'tmp/generation-hybrid-dec03/native/turns.obj').Path
& 'C:/Program Files/Microsoft Visual Studio/2022/Community/Common7/Tools/Launch-VsDevShell.ps1' -Arch amd64 -HostArch amd64 -SkipAutomaticLocation | Out-Null
& cl.exe /nologo /EHsc /O2 /Ob2 /DNDEBUG /std:c++20 /MD /bigobj /DPS_INTERPRETER_OBJECT_CELL_INDEX=1 /DPS_MASK_WORD_BITS=32 /D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_NONE "/I$engine/src" "/I$engine/include" "/I$engine/third_party/simdjson" "/Fo$output/difficulty.obj" "/Fe$output/mis-turn-worker.exe" "$output/difficulty.cpp" $turns "$libs/CMakeFiles/puzzlescript_mis_worker.dir/src/desktop/mis_worker.cpp.obj" "$libs/puzzlescript_native.lib" "$libs/puzzlescript_compiler.lib"
exit $LASTEXITCODE
