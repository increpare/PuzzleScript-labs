$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/../../../..").Path
$product=if ($env:PS_ENGINE) {$env:PS_ENGINE} else {"$env:USERPROFILE/Documents/GitHub/PuzzleScript-labs"}
$native=Join-Path $product 'native'
$lib=Join-Path $root 'gpu/mis/build-refresh-on-r1/native'
$dir=Join-Path $root 'tmp/mis95-throughput/gallery/survey'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$header=Get-Content -LiteralPath "$PSScriptRoot/../quick-turn.hpp" -Raw
$end=$header.IndexOf('struct Starts {')
if($end -lt 1){throw 'Missing end of plan'}
Set-Content -LiteralPath "$dir/measured-plan.hpp" -Value ($header.Substring(0,$end)+'}') -Encoding Ascii
& 'C:/Program Files/Microsoft Visual Studio/2022/Community/Common7/Tools/Launch-VsDevShell.ps1' -Arch amd64 -HostArch amd64 -SkipAutomaticLocation | Out-Null
Push-Location -LiteralPath $dir
try{
    $flags=@('/nologo','/EHsc','/O2','/DNDEBUG','/std:c++20','/MD','/DWIN32','/D_WINDOWS','/DNOMINMAX','/DPS_INTERPRETER_OBJECT_CELL_INDEX=1','/DPS_MASK_WORD_BITS=32',"/I$native/src","/I$native/include","/I$dir")
    & cl.exe @flags "$PSScriptRoot/coverage.cpp" /Fe:survey.exe "$lib/puzzlescript_native.lib" "$lib/puzzlescript_compiler.lib" /link /INCREMENTAL:NO
    if($LASTEXITCODE){throw "Build failed $LASTEXITCODE"}
}finally{Pop-Location}
