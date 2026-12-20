# Gallery benchmark methods

The question is how much of the original six-game speedup carries over to the official gallery and which additional rule features would be worth supporting. The generation comparison uses the unchanged control and optimized packages from [the first study](../RESULTS.md). [The supervisor](common.cjs) verifies each worker against the saved SHA-256 digests, including the CUDA executable, and checks the package manifests. The gallery study has no game-specific optimization or performance-based admission rule.

## Archive and sampling

The official sample is the 142-entry local gallery profiling snapshot from October, SHA-256 `14ea19b290217fd6d90ade918daf91b32421e880759e504bb0695bcc29cc5937`. All 142 cached source digests matched their manifest. The two provisional attributions have their own flag. The snapshot can differ from the current public gallery. The benchmark excludes IceCrates, Atlas Shrank and Dungeon Janitor by title. The other three tuning games were absent. We also report a sensitivity check that removes matches against the earlier demo suite using whitespace-normalized file endings and trimmed text for exact matches, plus lowercase ASCII letters and digits from filenames, source titles and manifest titles for title matches. This check can miss renamed variants.

[Board selection](fixed.cjs) takes playable levels up to the CUDA limit of 512 tiles. It tries the first level, then the middle level and, if neither qualifies, the second, skipping duplicate indices. The initial compiler ceiling was 10 s. All five deadlines were retried at 30 s before any live trials. One starting level per game prevents a title with hundreds of levels from dominating the wait metric. We use the first sampled board solved by the control with positive effort, a nonempty solution and original-engine replay. A rejected or budget-limited sample says nothing about the rest of the game's levels. The short search favors tractable starts.

### Fixed boards

- The stock and optimized workers each do a two-state warmup and a deterministic assessment. Primary expansion cap 1,024. Primary and refinement time limits 1,500 ms. Supplemental searches enabled. The packaged native backend times grid transport, solver work and original-game validation. Timings exclude compilation, setup and the extra verification worker.
- The order alternates by game and level. The first pair supplies the headline numbers. Pairs taking under 25 ms on both sides also run in reverse order to check stability. Repeats can see cached work and are reported separately.
- A verification build compares each accelerated edge to a reference turn. The recorded fast-path flag means at least one such edge was seen during bounded assessment of that game. The flag cannot establish the fraction of generated turns that ran on that path. The comparison checks status, expansions, effort, solution, per-lane counts and refinement state. JS replay on solved control boards is independent of native timing.

### Live generation

[The driver](live.cjs) fixes order by a hash of the source digest, alternates which build runs first and sets a per-game seed before either arm runs. Each arm uses a fresh desktop backend with seven CPU workers, two scorers, a CUDA worker, Auto with compiled preset analysis and eight requested seeds. It exercises the Generate handler and desktop bridge in-process. Game loading, preset analysis, CPU and GPU warmup, Electron painting and independent replay are outside the five-second observation window. One seed per game measures breadth. Scheduling noise remains relevant to small differences and isolated regressions.

A valid pair requires matching input, difficulty threshold, seed list, transform count, hardware and duration. Both sides must initialize CUDA and produce receipts. Runs without harder boards stay in the data. A failure to start or verify either side is recorded separately. A solved candidate must pass the regular original-game validation and the minimum reported lane effort must exceed the base. All emitted board-and-solution pairs, unique within a run, are replayed in the packaged original JavaScript engine with caching disabled. The count includes easier candidates. It is not a count of distinct puzzles.

- **Time to four** starts at Generate and ends at the earliest candidate emission giving four harder grids that differ pairwise on at least two tiles or 2% of tiles rounded up, whichever is larger. The [quartet check](../../mis95-overnight-dec03/board-variety.cjs) tests all combinations. A miss contributes 5,000 ms on either side. When both miss the capped wait ties. The mean speedup divides total capped control time by total capped optimized time. The median individual speedup includes these ties. The both-finished subset is descriptive and excludes many difficult cases.
- **Yield** counts distinct harder grids in each window, without the quartet spacing requirement. Aggregate yield favors productive games. The per-game win/loss counts give each game an equal vote. Reports include the first CPU or GPU discovery of each distinct harder board.
- **Refined results** restrict both metrics to emissions marked `refined && !bfsDeferred`. Supplemental searches can still have hit their normal budgets. The best observed solver effort is a proxy for difficulty. Fast discovery does not guarantee a high peak or distinct gameplay.
- [The summary](metrics.cjs) also resamples whole paired games with replacement 20,000 times and reports the 2.5th and 97.5th percentiles. This checks sensitivity to the mix of recorded games. It does not measure variance across seeds, computers or game revisions.

## Rule coverage

[The separate static scan](survey.cjs) reads the game's native compiled rule representation. [The probe](coverage.cpp) constructs the actual plan from the prefix of [quick-turn.hpp](../quick-turn.hpp) on a one-cell shape to test whether a plan can be built. Root frequencies choose an anchor, with real dimensions checked separately. It also enumerates all identifiable obstacles so a game can count toward several categories. Dynamic limits like overflow of the match buffer can still cause fallback. A structural fit alone is not evidence that a particular game will generate good levels quickly.

There are two distinct views. The desktop view uses the source the packaged MIS optimizer and backend selected for the measured gallery levels. The cross-archive view uses raw source compiled by the native compiler for all three collections. It requires a WIN command or win condition and at least one playable board of at most 512 tiles. The evaluator's current shape cap is 256. A game fits if any eligible board meets that cap and its rules pass. Unfinished games can still qualify. Win syntax is not proof of solvability.

The local PedroPSI sample uses all files with the `PEDROPSI_DATABASE_` prefix from the processed archive. The broad sample uses the existing compile-filtered archive. The collections overlap, so their counts must not be added. In the broad sample, sources are also grouped by the existing canonical mechanics skeletons in `dumpprocessed_classified`. Every represented family has one vote shared equally by its eligible versions. This reduces the influence of near-duplicates while leaving some WIPs and related games. The precomputed family partition is an approximation. [Coverage results](coverage-results.cjs) include single obstacles and combinations. A projected count assumes support for every named feature and no change to other guards. It is a coverage ceiling, not a projected speedup.

## Reproducing locally

The Windows host, ownership checks and current-receipt requirements in the repository instructions apply. Use the same checkout and keep one supervisor at a time. The packages and verification worker are those recorded in the first report. Set `MIS95_GALLERY` to the cached gallery directory with the matching manifest and `MIS95_CORPUS` to the root containing the existing scraped archive and classification directories if their local defaults differ. CPU and CUDA generation are serialized. The archival scan runs after the timing study. No game sources are published by these scripts.

```powershell
$dir = 'gpu/experiments/mis95-throughput/gallery'
node "$dir/fixed.cjs"
node "$dir/fixed.cjs" --retry-deadlines
node "$dir/live.cjs"
node "$dir/results.cjs" --export
& "$dir/build-coverage.ps1"
node "$dir/survey.cjs"
node "$dir/survey.cjs" --retry
node "$dir/coverage-results.cjs"
node --test "$dir/metrics.test.cjs" "$dir/audit.test.cjs"
```

The fixed and live drivers resume at unrecorded cells. The static scan resumes after the last complete game record in each collection. [Local working receipts](../../../../tmp/mis95-throughput/gallery/) include the logs, individual measurements and first qualifying examples. [Compact exports](evidence/) contain the audit data without game sources.
