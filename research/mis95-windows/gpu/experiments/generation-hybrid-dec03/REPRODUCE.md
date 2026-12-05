# Reproducing the hybrid generation experiments

Run the commands below from the Windows puzzlescript-labs workspace. The experiment reads the PuzzleScript-labs engine checkout under the user's Documents/GitHub directory, the archived MIS worker objects in `gpu/mis/build-refresh-on-r1/native`, the scoring service sources in `gpu/mis/scoring/generated-gpu-r2`, and the scoring and generation fixtures. The CUDA build targets compute capability 8.9 with Visual Studio 2022 and the NVIDIA CUDA toolkit. Use a fresh output directory for each run. In a separate PowerShell session, run

```powershell
$experiment = 'gpu/experiments/generation-hybrid-dec03'
$env:PS_EXPERIMENT_WORK = [IO.Path]::GetFullPath('tmp/repeat-hybrid-dec03')
$workDir = $env:PS_EXPERIMENT_WORK
New-Item -ItemType Directory -Path $workDir -ErrorAction Stop
Copy-Item "$experiment/thresholds.json" "$workDir/thresholds.json"
node "$experiment/prepare-native.cjs" $workDir
& "$experiment/build-native.ps1" $workDir
node "$experiment/prepare-gpu.cjs" "$workDir/gpu"
& "$experiment/build-gpu.ps1" $workDir
node "$experiment/native-bench.cjs" --audit
node "$experiment/native-bench.cjs"
node "$experiment/gpu-bench.cjs"
& "$experiment/bulk-all.ps1"
& "$experiment/remaining.ps1" $workDir
node "$experiment/live-bench.cjs" --saturated
node "$experiment/cache-correctness.cjs"
node "$experiment/verify-all.cjs"
& "$experiment/confirm.ps1" $workDir
node "$experiment/analyze.cjs"
node "$experiment/pool-shapes.cjs"
node "$experiment/render-report.cjs"
```

All timing workloads run serially. The verifiers can run concurrently once timings are finished. A failed command or missing summary invalidates its cohort. Results include the timed candidate and evaluation streams, original-engine replay records, native BFS verification records, and the complete per-family and per-trial comparisons in `analysis.json`. The two native and CUDA switches use the same respective binaries for enabled and disabled runs.

The bulk run uses 129 seed boards in each of six games. Each arm gets five seconds per family, after setup and warm-up. The three holdout random seeds are identical across arms in each trial. The order shifts by family and trial. Nine native workers run in the CPU arm. The hybrid dedicates seven workers to generation and two to candidate scoring, sharing one GPU service between discovery and ordered BFS. The interactive test runs one generator per assigned base, as in the actual desktop scheduler.

The difficulty thresholds in `thresholds.json` were fixed before generation. For each base we used the ceiling of the median best effort from the previous study's successful CPU trials. A base with no prior CPU result gets its family's median of those per-base medians, rounded up. Recreate the thresholds from the earlier timing directory with `thresholds.cjs`. Seeds change between the reference study and the evaluation. The base boards are the same.

Time to the first and fourth distinct, difficulty-qualified board includes every base. A miss contributes the entire five seconds to restricted mean time. A hit is counted on its first qualifying emission. Candidate counts use both base identity and complete board contents. Startup is excluded from warm bulk and live metrics. The separate process-cold runs include session creation, compilation, worker startup, CUDA setup and the first assignment in the same five seconds, using existing filesystem caches.

The native variant memoizes ordinary deterministic puzzle turns per assessment. Each search strategy keeps its own queue, visited state, tie order, logical expansion counts, and caps. The prototype stores output boards and applies an approximate 16 MiB per-assessment storage budget. Random rules, random replacements and commands apart from AGAIN and WIN bypass it. Terminal, pending and audio-producing outcomes go through the interpreter.

The CUDA variant stores metadata and object words in each resident search node. It keeps a complete pristine key per query and full transient states. It checks omitted RNG, movement and restart data on ordinary settled successors and retains full-key hashing. The initial storage ablation reserves the original amount for the key budget. The follow-up credits actual storage in the pool planner. Its action-group variant changes the order in which cooperative CUDA blocks process independent edges, preserving the original per-parent logical commit order. The follow-up full-native-scoring variant uses CUDA for discovery and one cached C++ assessment for all scoring lanes.

The live loan variant keeps one native producer slot per assigned base, up to seven, then lends otherwise idle slots to scoring when both dedicated scorers are busy. The parent-sharing arm tries a previously validated board from the same base's shortlist on every eighth auxiliary transform call. All other transform choices, random generators and protected producers use the ordinary policy.

