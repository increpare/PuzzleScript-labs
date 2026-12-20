# Solution-informed search in MIS95

**Try `./gpu/mis/launch.ps1 -Search` for the new preview.** The previous [Auto preset build](../autopresets/RESULTS.md) remains the default and is available explicitly with `-Auto`. Search found harder options sooner in several slow games and often raised the best difficulty score. It also produced fewer boards overall. The installed app and sibling product tree are unchanged.

20 December 2026 · DESKTOP-JGRH0EH · Windows 11 Pro 10.0.26300 · Ryzen 7 7800X3D · NVIDIA GeForce RTX 4080 SUPER · driver 617.42 · Node 22.12.0

[Methods and reproduction](METHODS.md) · [Gallery by game](evidence/gallery.csv) · [PedroPSI by game](evidence/holdout.csv) · [Eligibility](evidence/eligibility.csv) · [Pilots](evidence/pilot.csv) · [Full summary](evidence/summary.json) · [Hardware and run receipts](evidence/runs.json)

## Fresh comparisons

Both versions ran with the same starting boards, solver, analyzer, hardware and seeds. Wait ends at four solved boards harder than the base, each pair differing on at least two tiles or 2% of the board rounded up, whichever is larger. A miss costs five seconds. The first seed ran for the entire five seconds. The second stopped at four or the deadline, reversing build order. Output counts distinct harder boards in the full window, without imposing the extra separation requirement. The stricter count also requires completed refinement with no deferred breadth-first search.

| Metric | Gallery, 65 games | New PedroPSI sample, 23 games |
|---|---:|---:|
| Mean wait across two seeds | 499 → 397 ms | 697 → 597 ms |
| Median wait across two seeds | 125 → 122 ms | 69 → 59 ms |
| Misses in paired starts | 5 → 4 of 130 | 4 → 4 of 46 |
| Harder boards per five-second sweep | 139,182 → 117,851 | 82,942 → 77,859 |
| Fully refined boards | 40,589 → 35,735 | 24,015 → 24,399 |
| Titles reaching four refined boards at 10× starting effort | 24 → 36 | 10 → 13 |
| Higher / lower / unchanged best refined effort | 40 / 18 / 7 | 9 / 6 / 8 |

| Ratio and 95% paired game bootstrap interval | Gallery | PedroPSI |
|---|---:|---:|
| Previous mean wait divided by new mean wait | 1.26× [0.98, 1.69] | 1.17× [0.98, 1.90] |
| Harder board output relative to previous | 0.85× [0.73, 0.95] | 0.94× [0.84, 1.01] |
| Fully refined output relative to previous | 0.88× [0.77, 0.99] | 1.02× [0.93, 1.09] |

Both wait intervals include parity. Individual games account for most of the reduction. These are warm Generate measurements, with setup and post-run replay outside the clock. The results are conditional on this machine and two seeds. The [archived stock result](../rules/RESULTS.md) averaged 1,624 ms on the original seed. On that same seed the new preview averaged 420 ms, about 3.87× faster across studies. The tenfold target of 162 ms remains open.

## Where the time went

The gallery mean conceals substantial variation. Across 130 paired starts, the new search was faster 68 times, slower 59 times and tied on three misses. Averaging the two seeds within each title gives 33 faster, 31 slower and one tie. Only 24 games improved on both seeds. The median of the per-game speedups was 1.02×. The median individual wait went from 125 to 122 ms. On the 124 starts where both builds succeeded, mean wait fell from 304 to 210 ms.

| Gallery start | Previous wait | New wait | Observation |
|---|---:|---:|---|
| The sponge what lights up the seafloor | 2,958 ms | 656 ms | 12 → 45 fully refined boards |
| Vines | 5,000 ms | 2,766 ms | Both previous attempts missed. New attempts took 3,639 and 1,893 ms. |
| WITCH LIFTER | 2,323 ms | 433 ms | Peak effort fell from 6,756 to 3,177. |
| chaos wizard | 944 ms | 418 ms | 39 → 78 fully refined boards |
| ParaLands | 1,680 ms | 1,305 ms | 19 → 25 fully refined boards |
| Quantum Rails | 833 ms | 991 ms | 47 → 91 fully refined boards |
| Tidy the Cafe! | 3,549 ms | 5,000 ms | One miss became two. The pilot gain did not repeat. |
| Unconventional Guns | 5,000 ms | 5,000 ms | The same automatic-win interstitial remained in the test. |

The first three rows account for 97.5% of net time saved. Without them the mean speedup is 1.007×. The first seed averaged 458 → 420 ms. The second averaged 539 → 375 ms. Across the 53 gallery games outside the pilots, the mean moved from 179 to 163 ms and the median barely changed. On the 37 games where extra search activated, mean wait fell from 659 to 480 ms, with fully refined output down from 16,611 to 10,979. The other 28 games account for the remainder.

## Difficulty and output

In five seconds, 30 games produced more harder boards and 34 produced fewer, with one tie. For fully refined output the counts were 34 up, 30 down and one tie. Peak fully refined effort improved on 40 games and declined on 18. The median top-eight score rose from 5.58 to 12.79 times the starting effort. Among the 53 non-pilot games, 32 peaked higher and 15 lower. These are measures of solver work. They say little about how enjoyable, visually different or original a puzzle is.

| Fully refined difficulty threshold | Gallery titles with at least one | Gallery titles with at least four |
|---|---:|---:|
| 2× base effort | 63 → 62 | 58 → 61 |
| 5× | 46 → 53 | 34 → 45 |
| 10× | 32 → 44 | 24 → 36 |
| 20× | 21 → 34 | 14 → 23 |
| 50× | 13 → 16 | 7 → 12 |

These counts require different board contents, without the additional visual distance test used for wait. The tradeoff was particularly sharp on Midas (8,544 → 2,730 harder boards, peak effort 7,997 → 26,778) and Pants, Shirt, Cap (4,469 → 1,240 boards, peak 1,614 → 37,415). CPU first discoveries fell from 114,790 to 94,058. GPU first discoveries fell from 24,392 to 23,793.

In the gallery's uninterrupted runs, 35 original solutions supplied route traces. The search used a protective mask on 29,971 draws, tried a successful parent 55,683 times, and promoted 13,301 limited searches. Of those promotions 5,555 returned an effort above the base. Of 923 sampled replays of a base solution on a new board only 126 still worked. These counters include attempts before deduplication. The pilot and final comparison do not isolate a causal benefit for each trigger.

## Fresh PedroPSI check

Before tuning, [the plan](plan.json) reserved 40 sources from the next disjoint block of the previous deduplicated list. The [packages and scripts](freeze.json) were frozen before determining usable starts. Thirteen games lacked a qualifying starting solve. Both arms failed GPU setup on the same four games (three event removal checks and one audio removal check). All remaining 23 games ran on both seeds. Previous static analysis saw this corpus. No generation outcome from this block informed the implementation.

The new version improved the two-seed mean in 15 games, regressed in six and tied on two. The median per-game speedup was 1.05×. **Gem Socketeer** improved from 3,419 to 1,250 ms, accounting for about 95% of the net time saved. It went from 10 to 50 fully refined harder boards. The next largest gain was 3x3 RBG tilt mazes, from 1,330 to 1,143 ms. Dropping the three biggest gains leaves a 0.992× wait ratio. The same two titles missed on both seeds in both builds. Extra search activated on seven titles. Median top-eight effort relative to base rose from 8.82 to 10.66. The sample supports some transfer, with considerable uncertainty about the size of the benefit.

## How the strategy was chosen

The [first version](search.cjs) scored edits by solution activity and distance from the base, then tried progressive primary budgets and a shared set of successful parents. Broadly chaining edits cost too much. On PUSH the best effort climbed from 264 to 2,425 while harder board output fell from 2,917 to 958. The second version sometimes protects the original route, concentrates on a single kind of edit across large boards, and gives workers earlier access to productive presets. It keeps inexpensive starts on the familiar path. Each pilot used one common seed per title across its arms and a different seed from the other pilots.

| Pilot | Variant | Mean wait | Misses | Harder / fully refined |
|---|---|---:|---:|---:|
| 1 · 12 games · 2.4 s | Previous Auto | 1,266 ms | 4 | 3,924 / 1,447 |
| | Route and mixed edits | 1,265 ms | 3 | 3,469 / 1,472 |
| | Plus progressive budgets | 1,213 ms | 4 | 3,152 / 1,378 |
| | Plus shared parents | 1,291 ms | 4 | 1,890 / 1,126 |
| 2 · 12 games · 2.4 s | Previous Auto | 1,339 ms | 5 | 4,061 / 1,432 |
| | Route protection and focused edits | 929 ms | 3 | 3,605 / 1,546 |
| | Plus shared parents | 890 ms | 3 | 3,998 / 1,535 |
| | Plus progressive budgets | 926 ms | 2 | 4,144 / 1,565 |
| 3 · 8 games · 5 s | Focused edits and shared parents | 1,249 ms | 0 | 1,649 / 770 |
| | Plus progressive budgets | 1,024 ms | 0 | 1,583 / 903 |

I selected the progressive version for its lower wait and higher fully refined count in the final pilot. It won only three of those eight individual timing comparisons. The full gallery showed a larger throughput cost than this pilot suggested. A useful next experiment would reserve a fraction of workers for ordinary Auto throughout the run and evaluate whether it retains more output without losing the harder options. A future tuning pass needs another fresh holdout.

## Correctness and recovery

All 778,497 distinct board-and-solution replays counted across the retained windows passed the released JavaScript engine with caching disabled. The [measurements](evidence/live.jsonl) include successful quartet identifiers. No retained run reported GPU request errors. The [methods](METHODS.md) document an interrupted control run whose error failed to reproduce and the repeat of both arms for one seed after GPU request failures. Both previous analyzer limitations and the shared native/JavaScript validator disagreement described in the [prior study](../autopresets/RESULTS.md) remain relevant. Replay verifies the paths found. It cannot certify optimality, difficulty or missed solutions.

The [desktop package](../../../../build/mis95-search-desktop/win-unpacked/mis95.exe) retains the measured backend byte for byte. Its [renderer-only adjustment](evidence/desktop.json) makes the displayed count bounds account for repeated Auto edits. The [desktop check](evidence/smoke.json) verified the updated meter, an editable preset, Auto generation on CPU and GPU, replay of eight displayed cards and shutdown. [Search tests](search.test.cjs), [model checks](package.test.cjs) and [receipt checks](audit.test.cjs) cover the implementation and published measurements.
