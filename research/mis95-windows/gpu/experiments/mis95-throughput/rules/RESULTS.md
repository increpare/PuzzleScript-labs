# MIS95 gallery performance after accelerating individual rules

**Mean wait for four distinct harder levels fell from 1,624 ms to 615 ms across 65 games.** That is 2.64× faster than fresh stock. The median of the individual game speedups was 3.95×. Fifteen games reached at least 10×. Combined output rose 4.21×. The gallery as a whole remains well short of 10×.

20 December 2026 · DESKTOP-JGRH0EH · Windows 11 Pro 10.0.26300 · Ryzen 7 7800X3D · NVIDIA GeForce RTX 4080 SUPER · driver 617.42 · Node 22.12.0

[Methods and build instructions](METHODS.md) · [Per-game generation results](evidence/paired.csv) · [Fixed boards](evidence/boards.csv) · [Rule counters](evidence/counters.csv) · [Machine and build receipts](evidence/runs.json) · [Summary](evidence/summary.json)

Use `./gpu/mis/launch.ps1 -Rules` for the [preview measured here](../../../../build/mis95-rules/win-unpacked/mis95.exe), `-Throughput` for the preceding optimized preview or `-Previous` for release-r5. The launcher now prefers the [Auto preset preview](../autopresets/RESULTS.md) when available. The installed application and sibling product checkout are unchanged. The [desktop smoke test](evidence/smoke.json) verified that CPU and GPU generation reached the cards view, eight displayed solutions replayed successfully and stopping generation cleared the jobs.

## Live CPU + GPU generation

One starting level per game from the [previous gallery comparison](../gallery/RESULTS.md). Each run used the same worker seeds, transform menu, base effort, five-second budget and diversity threshold. Time starts at Generate with warm workers. The four results must solve the original game, beat the starting effort and differ pairwise by at least two tiles or 2% of the board rounded up. A miss costs five seconds. Compilation, window painting and independent replay are outside the clock.

| Metric across 65 games | Stock, fresh | Previous optimized, archived | New, fresh |
|---|---:|---:|---:|
| Mean capped wait | 1,624 ms | 1,009 ms | **615 ms** |
| Games reaching four | 55 | 57 | **61** |
| Harder grids in the first second | 1,473 | 7,156 | **8,692** |
| Harder grids in five seconds | 11,784 | 42,651 | **49,617** |
| Of those, fully refined | 6,444 | 16,136 | **18,957** |

Stock and the new package ran sequentially in alternating order. The new package won 61 wait comparisons, lost none and tied on the four joint misses. It produced more harder boards in 60 games, fewer in three, and tied in two. Peak effort increased in 42 games and decreased in 12. Fully refined output increased **2.94×** over stock. Requiring full refinement for the quartet still gave a 615 ms mean wait.

The clearest estimate of the additional gain over the previous work is **1.64× on mean wait and 1.16× on output** against the archived optimized run. That comparison has 43 faster games, 18 slower and four tied, with a median paired speedup of 1.14×. The 15 games already using the smaller evaluator went from 91 to 99 ms on average. The archived and fresh stock runs averaged 1,622 and 1,624 ms respectively but their yields varied from 12,808 to 11,784. Small differences between runs are uncertain.

### Where the improvement came from

| Group, based on fixed-board verification | Games | Fresh stock → new mean wait | Speedup | Harder grids, stock → new |
|---|---:|---:|---:|---:|
| Already using compact evaluation | 15 | 1,113 → 99 ms | 11.23× | 7,677 → 25,738 |
| Newly using compact evaluation | 34 | 1,629 → 476 ms | 3.42× | 3,218 → 22,162 |
| Only interpreter turns observed | 16 | 2,093 → 1,394 ms | 1.50× | 889 → 1,717 |

The 50 games previously relying on the interpreter improved **2.31× on wait and 5.81× on yield** against fresh stock. Compared with the archived optimized worker they improved 1.67× and 1.60× respectively. The subgroup flags indicate at least one observed compact turn during an authored-board assessment. Fallback can occur within the same game. Stock comparisons include the prior optimizations to duplicate filtering and search scheduling. Only the native worker changed from the previous optimized package. The CUDA executable, generator policy and scoring criteria stayed fixed.

Across the fresh runs, CPU discoveries went from 9,422 to 36,544 and GPU discoveries from 2,362 to 13,073. The GPU path includes native scoring. This experiment does not isolate a CUDA kernel speedup. All 130 runs had CUDA receipts. Neither arm reported GPU errors. Original-engine replay with caching disabled passed for **41,676 stock and 185,873 new board-and-solution pairs**. These counts include easier outputs and may include the same board with different solutions.

Stock and the verification worker separately reassessed [382 distinct edits](evidence/generated.csv) drawn from both arms’ qualifying quartets on 61 games. All 382 answers matched. At the fixed primary cap they solved 355 and timed out on the same 27. The live generator can spend a different budget on a proposal. All live solutions were independently replayed.

### What keeps the mean above the 10× target

The target mean is about **162 ms**. Four joint misses alone add 308 ms to the mean. Even making those four instantaneous would leave 307 ms on this sample.

| Starting game | New harder boards | Observation |
|---|---:|---|
| Tidy the Cafe! | 3 | One short of four before checking diversity |
| Vines | 2 | Only 82 CPU assessments and 63 GPU attempts in five seconds |
| Coin Counter | 6 | Insufficient separation for a quartet |
| Unconventional Guns | 0 | 2,298 board-and-solution replays, none beat the base effort |

Heroes of Sokoban III, Chaos Wizard, Memories of Castlemouse, Transition, WITCH LIFTER and Singleton Traffic all crossed the threshold where fresh stock timed out. Three games yielded fewer harder grids despite an earlier quartet. They were Rock, Paper, Scissors, The Saga of the Candy Scroll and Being Alan Hazelden.

The next experiment should measure diversity-aware mutation proposals when accepted boards cluster, and different parent or transform selection when almost every proposal solves at the base effort. These choices would need their own paired trial. The thresholds stayed fixed here.

## Native assessment passes

The same 260 authored boards from 125 titles were assessed at a primary cap of 1,024 states. Every answer matched stock on status, expansions, effort, solution, refinement and lane data. The diagnostic builds checked actual search transitions against ordinary native turns. [Per-game times](evidence/games.csv) include validation and transport.

| Stage | All 260 boards | 138 boards from the 65 live titles |
|---|---:|---:|
| Fresh stock | 45.82 s | 14.23 s |
| Previous optimized worker, fresh | 43.14 s | 11.85 s |
| Index individual rows and stream combinations, counters on | 30.99 s | 8.48 s |
| Wider evaluator, gaps, coupled layers, loops | 29.08 s | 5.78 s |
| Packed cell tests, capture support and assessed move reuse | 27.23 s | 5.17 s |
| Sparse masks and dense horizontal scanning | 27.16 s | 5.19 s |
| Packaged worker with both narrow and wide paths | **27.83 s** | **5.17 s** |

The stages ran in separate sweeps except for the fresh controls and sparse build, which ran in rotating order. The last two changes have no clear aggregate advantage over the preceding pass. Keeping the narrow path reduced the combined time on the original 23 compact games from 532 to 446 ms. Its implementation already handles small games efficiently.

Overall, **115 of 125 games were faster than stock**, and 106 beat the preceding optimized worker. Total assessment time improved 1.65× over fresh stock and 1.55× over the preceding build. The median per-game gain over stock was 2.06×. The 71 titles using compact turns improved 3.97×. The other 54 improved 1.33× and still consumed 24.50 of 27.83 seconds. The largest slowdowns in absolute time were Rose and Pornography for Beginners, each about 0.21 seconds slower across its sampled boards.

The final diagnostic worker recorded 231.84 million visits to active rules in ordinary interpreter groups. After pruning and mask checks, the per-rule matcher handled all 29.58 million calls reaching it in this sample. Of those, 20.92 million found no match. The worker streamed 82.58 million combinations, and reused 35,809 of 106,054 eligible interpreted moves across searches. The rule counts exclude random groups and turns completed by the compact evaluators. The counters measure operations. Measuring time spent in each part would require a separate profile.

## Interpretation

The 142-entry snapshot produced 125 titles with usable fixed measurements and 82 qualifying starts. Seventeen of those failed live setup in both earlier builds and remain excluded. The 65 matched titles favor tractable starts. This iteration used the gallery to guide implementation, so it is a development benchmark. Nothing in dispatch tests titles, source hashes or specific puzzle layouts. Removing 26 matches to the earlier demo collection leaves 39 games with a 2.25× mean wait speedup and 4.37× yield ratio.

Paired resampling of whole games gave a 95% interval of 1.95–4.05× for the ratio of mean waits and 2.79–7.86× for total yield. These intervals describe sensitivity to the mix of games. The study used one seed per title and a single PC. It does not measure variance across seeds, other hardware or the whole public gallery.
