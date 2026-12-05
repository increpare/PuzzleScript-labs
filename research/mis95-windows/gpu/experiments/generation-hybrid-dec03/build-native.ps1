param([Parameter(Mandatory)][string]$Work)
$ErrorActionPreference='Stop'
$root="$env:USERPROFILE/Documents/GitHub/PuzzleScript-labs"
$dir=(Resolve-Path "$Work/native").Path
$libs=(Resolve-Path gpu/mis/build-refresh-on-r1/native).Path
& 'C:/Program Files/Microsoft Visual Studio/2022/Community/Common7/Tools/Launch-VsDevShell.ps1' -Arch amd64 -HostArch amd64 -SkipAutomaticLocation | Out-Null
& cl.exe /nologo /EHsc /O2 /Ob2 /DNDEBUG /std:c++20 /MD /bigobj /DPS_INTERPRETER_OBJECT_CELL_INDEX=1 /DPS_MASK_WORD_BITS=32 /D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_NONE "/I$root/native/src" "/I$root/native/include" "/I$root/native/third_party/simdjson" "/Fo$dir\\" "/Fe$dir/mis-turn-worker.exe" "$dir/turns.cpp" "$dir/difficulty.cpp" "$libs/CMakeFiles/puzzlescript_mis_worker.dir/src/desktop/mis_worker.cpp.obj" "$libs/puzzlescript_native.lib" "$libs/puzzlescript_compiler.lib"
exit $LASTEXITCODE
