param([string]$Work='tmp/generation-hybrid-dec03')
$ErrorActionPreference='Stop'
$prior=$env:PS_EXPERIMENT_CUDA
try {
 $env:PS_EXPERIMENT_CUDA=(Resolve-Path "$Work/dispatch/gpu-build/puzzlescript-guided-service.exe").Path
 foreach($f in 1,3,4,5){
  node "$PSScriptRoot/bulk.cjs" $f --confirm *> "$Work/confirm-f$f.log"
  if($LASTEXITCODE){throw "Generation failed in family $f"}
 }
} finally {$env:PS_EXPERIMENT_CUDA=$prior}
node "$PSScriptRoot/verify-all.cjs" --confirm *> "$Work/confirm-verify.log"
exit $LASTEXITCODE

