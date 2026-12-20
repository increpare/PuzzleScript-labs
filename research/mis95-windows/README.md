# Standalone MIS95 generator experiments on Windows

## December 19–20, 2026

The [throughput study](gpu/experiments/mis95-throughput/RESULTS.md) covers native turn evaluation, duplicate avoidance and scheduling. Later passes measure [gallery coverage](gpu/experiments/mis95-throughput/gallery/RESULTS.md), [individual rule acceleration](gpu/experiments/mis95-throughput/rules/RESULTS.md), [automatic presets](gpu/experiments/mis95-throughput/autopresets/RESULTS.md), [solution-informed search](gpu/experiments/mis95-throughput/search/RESULTS.md), [structural constraints](gpu/experiments/mis95-throughput/hybrid/RESULTS.md) and [solution diversity](gpu/experiments/mis95-throughput/diversity/RESULTS.md).

The [stronger replay comparison](gpu/experiments/mis95-throughput/diversity/ROUTES.md) found four qualifying suggestions for 42 of 83 games, up from 9 after applying the same checks to the previous selections. The workbench exposes this as **Rank by → Different solutions**. The preview generator variants remain experiments.

To check the saved comparisons from this directory with Node 22.12 or newer, run

```powershell
node gpu/experiments/mis95-throughput/diversity/route-report.cjs
node --test gpu/experiments/mis95-throughput/evidence.test.cjs gpu/experiments/mis95-throughput/gallery/audit.test.cjs gpu/experiments/mis95-throughput/rules/audit.test.cjs gpu/experiments/mis95-throughput/autopresets/audit.test.cjs gpu/experiments/mis95-throughput/search/audit.test.cjs
```

These commands read archived results without starting generation. Live trials and package tests depend on the original Windows study workspace, matching builds and local game corpora. The [launcher](gpu/mis/launch.ps1) expects those preview builds to exist. Build outputs, user profiles and external game collections stay local.

## December 3–5, 2026

The December 3–5, 2026 study ran on `DESKTOP-JGRH0EH` with a Ryzen 7 7800X3D and RTX 4080 SUPER. This directory contains the benchmark harness, experimental implementations and patches, original inputs, and measurements. The application builds its shipping generator from the regular product source tree.

| Study | Results |
|---|---|
| Native scoring continuation, 42 runs | [Scores, timings and per-game regressions](results/mis95-overnight-dec03/refinement-resume-dec05/RESULTS.md) · [Tested native source](results/mis95-overnight-dec03/refinement-resume-dec05/native) |
| Deferred scoring and the primary expansion bound | [Fixed-grid tests and live generation](results/mis95-overnight-dec03/refinement-bound-dec05/RESULTS.md) |
| Atlas Shrank candidate selection | [Candidate traces and preset attribution](results/mis95-overnight-dec03/atlas-candidate-origin-dec05/RESULTS.md) · [Authored levels](results/mis95-overnight-dec03/authored-holdout/game2.txt) · [Seven Auto presets](results/mis95-overnight-dec03/refinement-resume-dec05/atlas-auto-presets.txt) |
| CPU and CUDA generation across authored games | [Generator comparison](results/mis95-overnight-dec03/abstract-generator-dec05/RESULTS.md) · [Windows Generate trials](results/mis95-overnight-dec03/MIS95-Windows-Generate-2026-12-04.md) |
| Earlier hybrid search and desktop tests | [Hybrid measurements](gpu/experiments/generation-hybrid-dec03/hybrid-generation-results.md) · [Desktop study](results/mis95-overnight-dec03/MIS95-generation-study-2026-12-04.md) |

The primary end point was elapsed time to four solved boards harder than the authored level and pairwise structurally distinct. On six hard Atlas seeds the current generator averaged 11.98 s and the native continuation averaged 12.40 s. Both missed once at 15 s. The continuation reproduced the packaged scores on all 11 fixed test boards. The latest trials measure warm generator dispatch. Earlier packaged trials measure the desktop Generate interaction.

## Inspect the evidence

From this directory, the following commands restore the saved measurements and regenerate the final report. Use a fresh checkout for this procedure. The extracted paths reproduce the study's original directory layout. This analysis reads completed runs and requires Node.js and an archive reader.

```powershell
tar -xf evidence/measurements.zip
node --test gpu/experiments/mis95-overnight-dec03/refinement-bound.test.cjs gpu/experiments/mis95-overnight-dec03/candidate-search.test.cjs
node gpu/experiments/mis95-overnight-dec03/resume-report.cjs
```

The regenerated report is in `tmp/mis95-overnight-dec03/refinement-resume-dec05/RESULTS.md`. [The archive](evidence/measurements.zip) also contains the supervisor receipts, comparison inputs, board witnesses and replay counts. The separate cohort archives hold the larger event streams as JSON Lines and the earlier study's detailed measurements. Each archive uses paths relative to this directory. The overnight candidate streams are stored decompressed inside their tar archives. After extraction, older readers that expect `candidates.jsonl.gz` can read a gzip-compressed copy of the corresponding `candidates.jsonl`. Archive digests are recorded in [SHA256SUMS](evidence/SHA256SUMS).

## Hardware runs

The [study harness and source patches](gpu/experiments/mis95-overnight-dec03) use the packaged desktop backend, the matching MSVC native libraries and the private preview built on the study PC. The Windows supervisor checks host identity and coordinates one timed run with a cutoff. Follow the [hardware instructions](AGENTS.md) before resuming. Historical receipts retain the paths and executable identities from the machine that produced them. Compiled Electron distributions, toolchains and disposable worker profiles are local build outputs.
