# MIS95 CPU + GPU generation on the RTX 4080 SUPER

The [next rule optimization passes](rules/RESULTS.md) reached 2.64× on mean wait and 4.21× on total harder grids across 65 matched gallery titles.

**Follow-up.** The [broader gallery comparison](gallery/RESULTS.md) found
a 1.61× mean wait speedup and 3.33× total yield on 65 matched games.
The six games below were used in tuning and overstate the general gain.

19 December 2026 · Windows 11 Pro 10.0.26300 · DESKTOP-JGRH0EH · Ryzen 7 7800X3D · NVIDIA GeForce RTX 4080 SUPER · driver 617.42 · Node 22.12.0

## What improved

**Mean capped wait for four different, harder, solved options fell from 2.413 seconds to 163 ms (14.79×)** across 15 starting levels in six games. The median of the 15 individual speedups was 8.15×. All 15 were faster, and all 15 produced more distinct harder grids in the time allowed. The biggest improvement was getting useful results out of searches that previously exhausted the observation window.

Use `./gpu/mis/launch.ps1 -Throughput` from the hardware checkout to open [the optimized unpacked application from this study](../../../build/mis95-throughput/win-unpacked/mis95.exe). `-CpuOnly` remains available. `-Previous` selects the historical release-r5 package. The comparison below used the newer packaged MIS95 in the sibling product checkout as the control. The product checkout and installed application are unchanged.

| Measure | Packaged control | Optimized |
|---|---:|---:|
| Mean wait, counting misses at the cutoff | 2,413 ms | 163 ms |
| Median wait across starts | 683 ms | 85 ms |
| Starts missing four options | 4 / 15 | 0 / 15 |
| Distinct harder grids by 250 ms | 49 | 478 |
| By 500 ms | 81 | 1,102 |
| By 1 second | 128 | 2,261 |
| By 2 seconds | 473 | 5,296 |
| Over the full windows | 2,681 | 14,325 |
| First found on CPU | 2,023 | 12,499 |
| First found via GPU | 658 | 1,826 |
| Mean top-eight effort relative to base | 5.93× | 9.55× |

The first-second gain was 17.66×. Over the complete 85 seconds per arm the gain was **5.34×**. A fixed batch of 75 identical boards assessed outside generation took **30.01 s → 2.35 s (12.75×)**. The separate tests distinguish search speed from the effects of scheduling, duplicate avoidance and budget choices.

## Per-level results

Level IDs are zero-based source indices. Time is milliseconds to the first qualifying set of four. A dash means no set before the cutoff. The window was 5 s except for Atlas 6, which had 15 s. The last two columns give the highest first-reported effort among distinct harder grids for that level.

| Game | Level | ms before | ms after | Grids before | Grids after | Best before | Best after |
|---|---:|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | 0 | 213 | 40 | 143 | 395 | 1,020 | 1,091 |
| Sokoban Basic | 1 | 500 | 40 | 492 | 1,661 | 1,930 | 1,974 |
| IceCrates | 1 | 1,350 | 85 | 438 | 930 | 44 | 69 |
| IceCrates | 3 | 791 | 52 | 560 | 2,995 | 146 | 252 |
| IceCrates | 5 | 417 | 128 | 71 | 519 | 304 | 408 |
| IceCrates | 7 | — | 186 | 3 | 54 | 1,693 | 6,723 |
| Atlas Shrank | 1 | 137 | 54 | 195 | 1,510 | 29 | 44 |
| Atlas Shrank | 4 | — | 201 | 5 | 156 | 869 | 3,119 |
| Atlas Shrank | 5 | — | 361 | 3 | 50 | 395 | 2,100 |
| Atlas Shrank | 6 | — | 870 | 5 | 24 | 4,115 | 12,151 |
| Lunar Lockout | 1 | 323 | 52 | 320 | 2,891 | 5,653 | 9,349 |
| Lunar Lockout | 3 | 423 | 58 | 82 | 1,377 | 5,641 | 29,794 |
| Lunar Lockout | 5 | 683 | 84 | 33 | 727 | 9,300 | 9,793 |
| NotSnake | 0 | 138 | 85 | 41 | 158 | 2,835 | 3,470 |
| Dungeon Janitor | 2 | 1,215 | 152 | 290 | 878 | 1,010 | 501 |

## How to interpret the timings

[The driver](run.cjs) uses the current desktop Generate handler, its worker bridge in process, Auto with the game's compiled preset analysis, seven CPU worker slots, two scorers and real CUDA. Both arms had the same game, base, eight requested seeds, transform count and time window. Their order alternated. The clock starts on Generate with the game loaded and workers warmed. It ends for each result at candidate emission. Loading, GPU initialization, Electron IPC, painting and independent replay sit outside this clock. A separate [packaged desktop test](smoke.cjs) clicked Generate, saw cards in the DOM, confirmed GPU work and stopped the jobs.

The [measurement](../mis95-overnight-dec03/generator-followup.cjs) counts the first qualifying result per grid within each run. Effort must exceed the base and agree with the minimum reported search effort, floored at one. For the wait metric, each pair in a set of four must differ on at least two tiles or 2% of the grid rounded up, whichever is larger. The [quartet check](../mis95-overnight-dec03/board-variety.cjs) tests all combinations as candidates arrive. A run can have five distinct grids and still miss. This measures structural variety. Two boards may have equivalent gameplay. Effort is a solver proxy for difficulty. Relative top-eight effort uses a fixed denominator of eight, filling missing entries with zero.

The mean uses the time limit for every miss, so the control's true wait on those starts is unknown. The four misses account for 30 s of the control's 36.19 s total. The median paired ratio gives each starting level equal weight. These are matched case studies with one seed per level in the main comparison and a second seed on six starts. The numbers depend on game mix, initial conditions, random choices and worker scheduling.

### Second seed and stricter scoring

The desktop may skip extra searches for candidates below a local shortlist threshold. In [a second comparison](evidence/strict.json) the order flipped and the instrumentation separately counted only results with `refined && !bfsDeferred`. Supplemental searches can still hit their normal limits. This filter left all twelve first-four measurements unchanged. The mean wait fell from 3.456 s to 281 ms (12.28×), the median paired ratio was 8.83×, and misses fell from one to zero. Total harder grids rose from 487 to 2,138. **Grids passing the stricter filter rose from 476 to 1,184 (2.49×)**.

| Game and level | Filtered before | Filtered after | Best before | Best after |
|---|---:|---:|---:|---:|
| Sokoban 0 | 158 | 328 | 1,071 | 987 |
| IceCrates 7 | 6 | 50 | 1,390 | 5,023 |
| Atlas 6 | 3 | 21 | 3,845 | 16,419 |
| Lunar 5 | 33 | 287 | 5,325 | 8,256 |
| NotSnake 0 | 42 | 120 | 3,378 | 2,835 |
| Dungeon Janitor 2 | 234 | 378 | 1,705 | 706 |

The best score increased on 14 of 15 main starts and three of six repeats. Dungeon Janitor regressed on both seeds. Shorter searches favor quick discoveries and can pass over expensive boards. Keep that in mind when the goal is a single exceptionally difficult puzzle.

## Where the time went

The initial instrumented runs counted requests by the full grid, status, primary expansions, transport and validation time, latency percentiles, event loop occupancy, discovery and scoring activity. Timing around asynchronous calls includes queueing and overlaps between workers. The heavier probes were disabled for both arms of the confirmation runs.

- On Sokoban 0 the control submitted 16,574 discovery requests in 5 s. Of these, 7,454 repeated an earlier grid. Its CPU pool repeated 1,635 of 4,493 assessments. The coordinator was busy 99.6% of the time. After tuning, the matching pilot had 0 repeats in 6,635 discovery calls and 85 repeats in 10,399 CPU requests. The coordinator remained busy.
- On Dungeon Janitor 2, 1,115 of 1,172 scoring requests had previously reached a native pool. This fell to 22 of 93. CPU requests that timed out still consumed about 32 cumulative seconds across concurrent calls during each 5 s window.
- On Atlas 6 the control completed 29 CPU assessments. The same starting board was requested by eight replicas. The pilot got no harder grids within 5 s. Reducing duplicate work alone still left that game without a harder grid.

### Optimization passes

These six-level, 5 s pilots used the default transform list before enabling the desktop's static preset analysis. The rows record observed variants with a single pilot seed. They are useful for diagnosis and include changes that did poorly. The confirmation runs used fresh seeds and the desktop's compiled Auto selection.

| Version | Sokoban 0 | Ice 7 | Atlas 6 | Lunar 5 | Snake 0 | Janitor 2 | Harder total |
|---|---:|---:|---:|---:|---:|---:|---:|
| Packaged control | 36 | 5 | 0 | 22 | 26 | 17 | 106 |
| Shared work and 64 discovery streams | 89 | 6 | 0 | 26 | 37 | 21 | 179 |
| Compact native turns | 141 | 49 | 16 | 51 | 38 | 29 | 324 |
| Cached transitions | 90 | 61 | 10 | 50 | 35 | 17 | 263 |
| Mixed search budgets and offsets | 185 | 82 | 13 | 55 | 34 | 8 | 377 |
| Rotate depleted transforms and tune backoff | 129 | 77 | 13 | 41 | 112 | 49 | 421 |
| 24 discovery streams and preserve early CPU order | 225 | 97 | 13 | 42 | 125 | 27 | 529 |

1. [Coordinate replicas](cohort.cjs). Share one base assessment and bounded sets of attempted grids for matching assignments. Keep separate CPU and GPU sets so a GPU miss leaves a CPU search possible. Scope cancellation to the last owner. The old GPU replica stride was 7,919, exactly the spacing of the desktop's worker seeds. Different pairs of workers and replicas could start identically. Give GPU replicas a distinct stride. Limit JavaScript discovery producers to 24 for the usual single-level session, with at least one per eligible assignment. The CUDA service binary is unchanged.
2. [Reduce work per explored edge](quick-turn.hpp). Compile eligible native rules into short instructions once per game and board shape. Pick rare required objects as anchors, maintain bitsets of their tile positions, and check full predicates only at possible starts. Preserve row ordering and recheck overlapping matches. Use compact nodes in each search, materialize a full parent only when required, and keep board and RNG comparisons exact on hash collisions.
3. [Reuse successors across searches](dispatch.inc). A bounded 8,192-entry table stores deterministic moves as sparse edits for plans with at least 16 instructions. Hits require complete parent-board equality. Larger changes bypass storage. In [the first fixed set](evidence/fixed.jsonl), stock, compact and cached workers took 33.05, 3.62 and 2.92 s. The isolated cache improvement did not translate to a consistent live gain in the pilot.
4. [Vary search effort](stage.cjs). In the usual eight-replica job two CPU slots keep the full budget. The others try primary expansion caps of 3, 6 or 12 times the starting board's primary cost with a floor of 192. Preserve explicit limits, the normal supplemental search policy and original validation. A timeout is inconclusive. The shared attempt window can suppress a second try until eviction. Keep early CPU replicas on the default Auto order, vary the other starts, rotate after repeated samples and briefly back off after 48 unproductive steps.

## Correctness and coverage

The [native overlay](native.cjs) patches staged worker sources only. The fast evaluator supports deterministic rules with one 32-bit object word and movement word per tile, up to 256 tiles and six layers, and up to two rows of three cells per rule. Unsupported features such as random effects, rigid groups, explicit loops, certain bindings, ellipses and message commands fall back to the ordinary interpreter. Bounded scratch space and turn limits also trigger fallback. No game title selects an optimization.

- [Identical-board comparison](evidence/parity.jsonl) used 15 authored boards and 60 previously archived generated boards. All 75 solved with identical status, primary expansions, reported per-search counts, effort, solution and refinement flag on control, optimized and verification workers. Same primary cap of 60,000 states and 60 s time limits, deterministic search, refinement enabled. The measured assessment includes native validation. The extra verification worker and independent replay were outside the optimized timing.
- The [verification worker](dispatch.inc) also ran the original turn on every fast edge. It compared win state and, on non-winning edges, resulting objects and RNG. [Logged checkpoints](evidence/verify.json) give a lower bound of 1.3 million comparisons on the fixed set. The two games without fast turns here were NotSnake and Dungeon Janitor.
- [Broader comparison](evidence/corpus.jsonl) sampled up to three authored levels per demo. All three workers agreed on all 200 levels across 94 games. There were 81 solves, eight unsolvable results and 111 searches stopped at 512 states. The fast path ran on 34 games. The first run of Robot Arm hit the 10 s wall clock at 337 versus 338 states. Rerunning the full suite with 60 s of headroom put all three Robot Arm levels at the same 512-state limit. This check covers bounded search and does not establish solvability for timed-out levels.
- The packaged original JavaScript engine replayed 52,390 board-and-solution pairs in the main comparison and 9,718 in the second comparison, deduplicated within each run. **No failed replays or GPU errors** in either comparison. Replay caching was disabled. The [desktop smoke test](evidence/desktop.json) recorded 623 CPU assessments, 296 GPU attempts, 47 GPU witnesses and 43 auxiliary solves. Eight card solutions replayed successfully and all jobs stopped.

| Fixed batch | Boards | Control ms | Optimized ms | Speedup |
|---|---:|---:|---:|---:|
| Sokoban Basic | 10 | 143.7 | 34.3 | 4.19× |
| IceCrates | 20 | 5,805.7 | 293.4 | 19.79× |
| Atlas Shrank | 20 | 22,722.2 | 1,617.5 | 14.05× |
| Lunar Lockout | 15 | 1,120.3 | 236.3 | 4.74× |
| NotSnake | 5 | 181.6 | 133.5 | 1.36× |
| Dungeon Janitor | 5 | 39.1 | 38.2 | 1.02× |

## Build and reproduction

[Per-run CSV](evidence/runs.csv) · [Main aggregate](evidence/paired.json) · [Second aggregate](evidence/strict.json) · [Executable and backend hashes](evidence/provenance.json) · [Full local receipts](../../../tmp/mis95-throughput/)

The compact JSON receipts retain hardware, game and binary hashes, seeds, candidate counters, the four qualifying examples where available and independent replay totals. The CSV includes a separate six-cell stock repeat triggered during argument testing. It is excluded from all paired comparisons and the pilot table. An initial renderer shim error ended before a usable measurement. In the CSV, the per-request trace fields are populated on pilots and the extra refinement fields were enabled for the second seed. The first-generation historical pilots require their archived binaries to reproduce exactly.

Build from the root of this Windows checkout with Node, MSVC 2022 and the sibling PuzzleScript-labs product checkout at revision `63fe5543` including `release/mis/win-unpacked`. The default path is under `Documents/GitHub` and can be set with `PS_ENGINE`. The build uses the local 32-bit-mask libraries when present and otherwise builds them with CMake and Ninja. Source replacements check their anchors. A rebuild preserves the measured package by writing a timestamped sibling if the default output already exists. The script prints its location.

```powershell
$x = 'gpu/experiments/mis95-throughput'
& "$x/build-preview.ps1"
& "$x/build-preview.ps1" -Variant check
node --test "$x/cohort.test.cjs" "$x/evidence.test.cjs"
```

The timing and validation commands below are specific to DESKTOP-JGRH0EH and this checkout's December fixtures under `tmp/mis95-overnight-dec03`. Check the Windows host, GPU and driver, current processes and latest receipt before resuming. Keep a single supervisor. Run each command to completion in this chat on the target PC. The driver locks the study and records a cutoff. Completed cells are reused by label. Use a fresh label for a new build.

```powershell
node "$x/fixed.cjs" parity stock,final,check
node "$x/corpus.cjs"
node "$x/run.cjs" paired stock,final confirm '2:6,1:7,3:5,0:0,5:2,4:0,2:4,1:5,2:5,3:3,0:1,1:3,2:1,3:1,1:1' 17
node "$x/run.cjs" strict stock,final confirm '2:6,1:7,3:5,0:0,5:2,4:0' 18
node "$x/summary.cjs" paired
node "$x/summary.cjs" strict
node "$x/smoke.cjs"
```
