param([string]$Variant='final')
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/../../..").Path
$dir=Join-Path $root 'tmp/mis95-throughput'
$product=if ($env:PS_ENGINE) {$env:PS_ENGINE} else {"$env:USERPROFILE/Documents/GitHub/PuzzleScript-labs"}
if ($Variant -notin @('final','check')) { throw 'Expected final or check' }
$mode=if ($Variant -eq 'check') {'check'} else {'fast'}
Push-Location -LiteralPath $root
try {
    $libs=Join-Path $root 'gpu/mis/build-refresh-on-r1/native'
    if (!(Test-Path "$libs/puzzlescript_native.lib") -or !(Test-Path "$libs/puzzlescript_compiler.lib")) {
        $vs='C:/Program Files/Microsoft Visual Studio/2022/Community/Common7'
        & "$vs/Tools/Launch-VsDevShell.ps1" -Arch amd64 -HostArch amd64 -SkipAutomaticLocation | Out-Null
        $cmake="$vs/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe"
        $ninja="$vs/IDE/CommonExtensions/Microsoft/CMake/Ninja/ninja.exe"
        & $cmake -S $product -B "$dir/libs" -G Ninja "-DCMAKE_MAKE_PROGRAM=$ninja" -DCMAKE_BUILD_TYPE=Release -DPS_MASK_WORD_BITS=32 -DPS_ENABLE_LTO=OFF -DPS_ENABLE_MARCH_NATIVE=OFF
        if ($LASTEXITCODE) {throw 'Configuration failed'}
        & $cmake --build "$dir/libs" --target puzzlescript_native puzzlescript_compiler
        if ($LASTEXITCODE) {throw 'Native build failed'}
        $libs="$dir/libs/native"
    }
    node "$PSScriptRoot/native.cjs" $mode
    if ($LASTEXITCODE) {throw 'Unexpected native sources'}
    & "$PSScriptRoot/build.ps1" -Mode $mode -Libraries $libs
    node "$PSScriptRoot/stage.cjs" $Variant
    if ($LASTEXITCODE) {throw 'Backend staging failed'}
    Copy-Item -LiteralPath "$dir/$mode/mis-native-worker.exe" -Destination "$dir/$Variant/backend/bin/win32-x64"
    if ($Variant -eq 'final') {
        node "$PSScriptRoot/package.cjs" $Variant
        if ($LASTEXITCODE) {throw 'Packaging failed'}
    }
} finally {Pop-Location}
