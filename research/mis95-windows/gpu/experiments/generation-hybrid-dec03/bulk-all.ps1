$ErrorActionPreference = 'Stop'
foreach ($f in 0..5) {
    node "$PSScriptRoot/bulk.cjs" $f
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

