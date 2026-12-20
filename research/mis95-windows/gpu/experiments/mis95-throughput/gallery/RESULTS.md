# How well does the MIS95 speedup transfer to gallery games?

The [subsequent rule evaluation study](../rules/RESULTS.md) repeats this live comparison with the new native worker. The results below preserve the earlier builds.

**The gallery gained 1.61× in mean time to four harder boards and 3.33× in total output.** The 14.79× wait improvement on the [six tuning games](../RESULTS.md) substantially overstated the gain on the larger collection. The fast evaluator is particularly effective on the games where it applies, but most of the gallery still uses the general interpreter.

19 December 2026 · DESKTOP-JGRH0EH · Windows 11 Pro 10.0.26300 · Ryzen 7 7800X3D · NVIDIA GeForce RTX 4080 SUPER · driver 617.42 · Node 22.12.0. Both packages, including the CUDA executable, matched the earlier benchmark hashes. No generator code changed for this comparison.

[Per-game live results](evidence/paired.csv) · [All 142 entries and exclusions](evidence/inventory.csv) · [Identical-board results](evidence/identical.csv) · [Summary](evidence/summary.json) · [Methods](METHODS.md)

## Live CPU + GPU generation

One starting level per game, five seconds per build, alternating order. Time starts at Generate with the game and workers warmed and ends at the first qualifying quartet emitted by the backend. The four solved boards must beat the base effort and differ pairwise by at least two tiles or 2% of the board, rounded up. Misses count as five seconds. This is a wait for generated results. It excludes compilation, CUDA setup, window painting and independent replay.

| Games | Count | Mean wait before → after | Speedup | Median paired speedup | Harder grids before → after |
|---|---:|---:|---:|---:|---:|
| All matched games | 65 | 1,622 → 1,009 ms | 1.61× | 2.08× | 12,808 → 42,651 |
| Fast evaluator observed | 15 | 1,076 → 91 ms | 11.86× | 10.76× | 8,545 → 27,721 |
| General interpreter only observed | 50 | 1,786 → 1,284 ms | 1.39× | 1.61× | 4,263 → 14,930 |
| Excluding earlier demo matches | 39 | 1,755 → 1,133 ms | 1.55× | 1.74× | 4,239 → 14,327 |

The last row overlaps the others. The evaluator split is based on independent verification traces on authored boards. Both builds also differ in worker scheduling and candidate selection. Differences between groups reflect their game mix as well as the optimization. The 11.86× figure cannot be attributed solely to the evaluator.

- **53 games were faster, five slower and seven missed in both builds.** Fourteen reached at least 10× on the capped wait. Across the 55 games that finished in both arms the median paired speedup was 2.64×. Comparing the medians of the two full distributions gives 719 → 166 ms, a different statistic.
- Both builds exercised CUDA in every valid pair. Stock missed nine quartets and optimized missed eight. Memories of Castlemouse and Singleton Traffic gained a quartet. Chaos Wizard lost one. Seven games remain without four sufficiently different options, sometimes despite many distinct grids.
- **54 games produced more harder boards, seven produced fewer and four tied.** Among 62 games with positive counts on both sides, the median yield ratio was 2.60×. In the first second, 1,447 → 7,156 harder grids arrived across the 65 games combined. CPU discoveries rose from 10,186 to 29,419 and GPU discoveries from 2,622 to 13,232.
- Retaining only candidates that ran refinement without deferring BFS gave 6,739 → 16,136 harder boards (2.39×) and a 1.58× mean wait speedup. The packaged original engine independently replayed 212,089 distinct board-and-solution pairs counted within runs. Zero rejected replays or GPU errors occurred among the valid pairs.

### How stable are the totals?

Kettle, Midas, Love and Pieces, Ponies Jumping Synchronously and Spacekoban contributed 52.8% of the extra grids. Removing those five leaves a 3.17× yield gain. Leaving out one game at a time gives a wait speedup range of 1.54–1.66× and a yield range of 3.01–4.40×. The middle 95% of 20,000 paired game resamples spans 1.32–2.14× and 2.32–5.99× respectively. The two order groups yielded wait gains of 1.80× and 1.36×. There is only one matched seed per game, so individual regressions warrant repeat runs before intervention.

### Slower starts and difficulty

| Slower game | Wait before | Wait after | Harder boards before → after |
|---|---:|---:|---:|
| Path Lines | 1,250 ms | 2,764 ms | 12 → 8 |
| The Sponge What Lights Up the Seafloor | 1,467 ms | 2,317 ms | 9 → 12 |
| 2D Whale World | 819 ms | 1,063 ms | 51 → 42 |
| Raking Sokoban | 719 ms | 902 ms | 26 → 56 |
| Chaos Wizard | 4,886 ms | Miss | 5 → 4 |

Peak solver effort rose in 34 games, fell in 17 and tied in 14. The median of each game's top-eight effort relative to base rose from 3.07× to 4.57×, but the **mean fell from 39.51× to 34.97×**. Games with very low starting effort can dominate the mean. Mini Nomerads, Kettle and Love and Pieces contributed the largest drops. This is a reason to keep measuring the best finds separately from speed. Solver effort and structural diversity are only proxies for human puzzle quality.

## Identical-board test

| Independent assessment | Games | Boards | Before | After | Speedup |
|---|---:|---:|---:|---:|---:|
| All | 125 | 260 | 41.621 s | 38.936 s | 1.07× |
| Fast evaluator observed | 23 | 46 | 3.386 s | 1.143 s | 2.96× |
| General interpreter only observed | 102 | 214 | 38.235 s | 37.793 s | 1.01× |
| Excluding earlier demo matches | 86 | 184 | 33.804 s | 31.563 s | 1.07× |

All 260 bounded comparisons agreed on search status, primary expansions, effort, solution, reported lane counts and refinement state, including the reference-checking worker. 114 were solved. No wall cutoff interrupted the primary state limit. All 23 games with observed fast turns improved in aggregate time per game. Only one fixed game reached 10×. The 102 other games took nearly 92% of the control's time. Even eliminating the entire fast group's cost would leave over 38 seconds on this workload.

## Which gallery entries counted?

Of 142 hash-checked cached entries, three overlapped the tuning set, Cyber-Lasso failed compilation, and 13 had no playable board within the 512-tile GPU limit. The remaining 125 contributed fixed measurements. For 43, none of the sampled starts met the bounded solvability criteria. This left 82 attempts at live generation. Seventeen could not start both arms and are listed in the [inventory](evidence/inventory.csv).

The 17 setup exclusions consist of eight games blocked on audio in both builds, six on event handling in both, one on the GPU shape limits, one on preset analysis in both, and one with a preset timeout on one side and an audio restriction on the other. The 65 matched pairs therefore measure performance conditional on CPU + GPU availability. Fixing those restrictions would expand the set of supported games. The two provisional gallery attributions contributed fixed measurements only.

## Which specializations would help?

The [compiled-rule survey](evidence/coverage.json) separates **observed** execution from **potential** coverage. On the 125 tested games after desktop preprocessing, 25 passed the static checks. Interconnection and Bring the Ice Cube to the Goal passed those checks without a recorded fast turn. The other 23 showed actual use. Within the 65 live pairs the structural test and verification traces agreed on the same 15 titles. See [the limits for each game](evidence/limits.csv).

**The first target should be movement masks and the rules that use them.** Sixty-five of the 125 games exceeded the movement representation. In 31 games the object masks were too wide. Sixty-six hit at least one of these limits. Lifting both limits alone would admit only seven more games. The evaluator also needs to handle multiple property tests per cell, movements coupled to a particular layer, and bindings that carry matched objects into replacements. These are features of the compiled rules, independent of game names.

| Hypothetical supported features, cumulative | Games passing static checks | Control time spent on those games |
|---|---:|---:|
| Current evaluator | 25 / 125 | 3.82 s |
| Wider movement masks | 30 / 125 | 5.26 s |
| Multiple alternative-object or movement tests per cell | 34 / 125 | 5.74 s |
| Layer-coupled movements | 38 / 125 | 6.70 s |
| Wider object masks | 43 / 125 | 7.36 s |
| Remaining property and aggregate bindings | 47 / 125 | 9.71 s |
| Variable-distance matches using ellipses | 54 / 125 | 11.96 s |

These are upper bounds on reach. They assume the named restrictions are fully resolved and each game's other restrictions stay unchanged. The seconds are the control's cost for the covered titles, including validation and other search work. They are **not expected savings**. With the masks and bindings changes capped at 12 layers and 64 objects, the corresponding estimate is 40 games representing 7.38 s. Even perfect acceleration of those 40 games could remove less than one fifth of the total cost.

The broader opportunity is a fast matcher inside the general interpreter that works on eligible **individual rules**, with fallback at rule or group boundaries where ordering, randomness or rigid rollback require it. A single unsupported rule currently disqualifies a whole game. A future benchmark should measure what fraction of executed rule checks and time that finer-grained design can reach. The live data also point to a separate CUDA preparation issue with audio and event handling. Dropping observable commands would require a correctness argument and replay tests.

### PedroPSI and the large archive

These are static measurements on raw compiled sources. No generation timings from these collections are included in the gallery results. The denominator requires a declared winning mechanism and at least one playable board up to 512 tiles. A match needs at least one board at or below 256 and a rule set accepted by the current evaluator. The raw native compiler and desktop front end have different acceptance and optimization behavior, so the raw gallery line is the relevant comparison for these archives.

| Source collection | Inspected | Qualifying | Current fit | Wider masks plus bindings | Also support ellipses |
|---|---:|---:|---:|---:|---:|
| Gallery snapshot | 142 | 126 | 8.7% | 16.7% | 19.0% |
| PedroPSI database | 955 | 834 | 17.7% | 25.7% | 29.5% |
| Large archive, one vote per source | 30,072 | 25,025 | 25.5% | 31.4% | 36.0% |
| Same archive, one vote per mechanics family | 16,462 | 13,146 | 19.8% | 26.8% | 31.3% |

The large library had 1,723 versions of a single simple block-pushing template. Equal weighting by canonical mechanics family lowers estimated fit by 5.7 percentage points. The PedroPSI collection had 954 distinct normalized source texts out of 955. Of those, 905 matched a large-archive source digest. Giving each qualifying matched family a single vote changes PedroPSI coverage to 16.9% in that subset. The collections overlap and should stay separate.

The raw-source survey also shows why the desktop preprocessing step matters. Sound commands were the only static obstacle on 53 qualifying PedroPSI sources and ten raw gallery entries. They were the only obstacle on zero of the 125 measured desktop games after the optimizer's normal source selection. A raw-source frequency ranking alone would pick a different engineering priority.

One large-archive source, Undo, exceeded the initial 15 s compiler deadline. A separate 60 s retry succeeded and produced 100,142 compiled rules, 68 layers and no declared win. It therefore changes neither qualifying denominator. The primary export preserves the original deadline and records the retry separately.

[Coverage by obstacle](evidence/priorities.csv) · [Full coverage breakdown](evidence/coverage.json) · [Per-game limit combinations](evidence/limits.csv) · [Hardware and build receipts](evidence/runs.json)
