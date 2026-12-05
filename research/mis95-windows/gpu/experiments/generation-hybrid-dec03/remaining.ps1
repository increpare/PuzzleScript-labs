param([string]$Work='tmp/generation-hybrid-dec03')
$ErrorActionPreference='Stop'
function Check-Exit { if($LASTEXITCODE -ne 0){throw "Experiment exited with code $LASTEXITCODE"} }
node "$PSScriptRoot/live-bench.cjs" *> "$Work/live.log"
Check-Exit
node "$PSScriptRoot/live-bench.cjs" --cold *> "$Work/live-cold.log"
Check-Exit
node "$PSScriptRoot/live-reassign.cjs" *> "$Work/reassign.log"
Check-Exit
node "$PSScriptRoot/prepare-dispatch.cjs"
Check-Exit
& "$PSScriptRoot/build-gpu.ps1" "$Work/dispatch" *> "$Work/build-dispatch.log"
Check-Exit
$previousCuda=$env:PS_EXPERIMENT_CUDA
$env:PS_EXPERIMENT_CUDA=(Resolve-Path "$Work/dispatch/gpu-build/puzzlescript-guided-service.exe").Path
node "$PSScriptRoot/gpu-bench.cjs" --dispatch *> "$Work/dispatch-fixed.log"
Check-Exit
foreach($f in 0,2){node "$PSScriptRoot/bulk.cjs" $f --followup *> "$Work/followup-f$f.log"; Check-Exit}
$env:PS_EXPERIMENT_CUDA=$previousCuda

