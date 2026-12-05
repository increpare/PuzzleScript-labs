# Ordinary Generate in standalone MIS95

The measurements came from Windows 11 Pro on `DESKTOP-JGRH0EH`, with an AMD Ryzen 7 7800X3D, NVIDIA GeForce RTX 4080 SUPER and NVIDIA driver 617.42. The study used this Windows checkout and one exclusive supervisor at a time. Each packaged trial opened the actual Windows app with its own user-data directory, selected an authored level, and clicked Generate.

The [checkout instructions](../../../AGENTS.md) bind hardware work to this PC and its originating chat. The [runner’s host check](paths.cjs) verifies the Windows hostname and queries the physical NVIDIA adapter and driver before a benchmark phase can start. [Guard tests](host-guard.test.cjs) confirmed that a different machine or OS stops before any GPU command, and that a missing adapter, unreadable driver or lost supervisor stops the work. Those negative checks used simulated probe responses on this Windows PC.

## What to run for ordinary Generate

**Use the FirstCardsCombined preview on this desktop.** Across 12 matched starting-board and seed assignments, it put four structurally different harder boards fully inside the results pane in **1.61 seconds** on average. The released CPU+GPU configuration took **2.28 seconds** and released CPU-only took **2.21 seconds**. The preview reached four within 15 seconds on all 12 and averaged **29.0** distinct harder boards fully in view over 90 seconds, compared with **26.6** for stock CPU+GPU. IceCrates favored CPU-only on both assignments. Dungeon Janitor favored the hybrid on both.

The **FirstCardsCombined** preview was the fastest general configuration across the 288-click independent confirmation. It combines eight native producers, independent random seeds for GPU discovery, a one-word pattern matcher, and an earlier card refresh when the first and fourth harder suggestions arrive. Compared with stock CUDA, mean time to four harder choices together fell from **2.03 to 1.61 seconds**. The preview reached four sooner on **42 of 48** matched assignments, with a median saving of **152 ms**. Its six slower clicks lost at most 101 ms each. It reached four on all 48. Stock CUDA missed twice on Atlas Shrank’s hardest study level. Mean distinct harder cards shown in 15 seconds rose from **28.6 to 29.2**.

| Game | Stock CUDA | Released CPU-only | Combined with early refresh | Workload-gated CUDA | Combined faster than stock |
|---|---:|---:|---:|---:|---:|
| Sokoban Basic | 0.52 s / 37.9 | 0.43 s / 40.8 | 0.42 s / 36.6 | 0.52 s / 43.1 | 8 of 8 |
| IceCrates | 2.96 s / 36.6 | 1.78 s / 36.3 | 2.13 s / 37.9 | 2.37 s / 35.5 | 7 of 8 |
| Atlas Shrank | 6.61 s / 20.5 | 5.69 s / 21.9 | 5.41 s / 21.4 | 6.30 s / 21.1 | 6 of 8 |
| Lunar Lockout | 1.02 s / 34.6 | 0.83 s / 36.6 | 0.83 s / 37.8 | 1.00 s / 35.4 | 7 of 8 |
| NotSnake | 0.46 s / 18.8 | 0.40 s / 16.6 | 0.31 s / 17.9 | 0.46 s / 18.3 | 8 of 8 |
| Dungeon Janitor | 0.63 s / 23.0 | 2.69 s / 7.5 | 0.53 s / 23.8 | 0.63 s / 23.4 | 6 of 8 |

Each cell gives mean seconds from Generate to four structurally different harder cards together in the ranked results list, followed by mean distinct harder cards shown in 15 seconds. The 48 starting-board and seed assignments were shared across all six configurations. A miss contributes 15 seconds. The original shipped engine independently replayed 12,158 paths without using its validation cache. All 12 Stop/restart checks passed.

**Keep the early refresh.** Applied alone to the stock backend it reached four sooner on 39 of 48 assignments, with a median saving of 110 ms. On the combined backend, adding the same UI change saved another 100 ms at the median. **Keep the combined backend available** for ordinary generation. With its original display timer it had the highest mean 15-second yield of the six configurations, 29.7. **Keep the rate-gated portfolio experimental.** Its median saving against stock was 15 ms and its median change in visible yield was zero. Its largest benefit in this confirmation was the number of Sokoban Basic suggestions. IceCrates reached four fastest on the released CPU-only backend.

The later two-stage candidate-search experiment missed four fully visible harder choices on **both** fresh Atlas Shrank level 6 clicks. The same combined preview with its normal search reached four in **14.88** and **12.33 seconds**. The experimental clicks showed two and one distinct harder choices before the 15-second deadline. Across those two clicks the policy restarted 154 deeper native searches. Its tile-distance test deferred zero bounded probes and transferred zero milliseconds of unused time. Keep the existing search for this hard case.

The Windows study launcher opens the tested preview with its isolated settings.

```powershell
.\gpu\experiments\mis95-overnight-dec03\launch-trial.ps1 -Mode FirstCardsCombined
```

### Can a portfolio recognize the workload?

Using only earlier measurements on the identical authored source, board and transforms to select released CPU-only or released CUDA gave **1.62 s / 30.0** on the 48 new seeds. Always using CPU gave **1.97 s / 26.6** and always using CUDA gave **2.03 s / 28.6**. Both choices physically ran on every independent assignment. This is an offline estimate for a previously measured board and excludes the cost of collecting that history.

The saved choice selected the faster mode on **46 of 47 non-tied assignments**. One Sokoban Basic seed favored CPU by 59.6 ms after its earlier runs had favored CUDA. Both modes missed on one Atlas Shrank assignment. Choosing with perfect hindsight would have saved another 1.2 ms per click on average. This evidence applies to a repeat Generate on an already measured source and board. A production selector would also incur the cost of collecting both modes’ results and switching backends.

A separate rule trained on the other five games could inspect grid area and the starting level’s assessed effort. On wholly held-out games it gave **2.02 s / 27.0**. It chose CPU on all eight Dungeon Janitor assignments, where the released hybrid reached four more than two seconds sooner on average. These data support using measured performance history when it exists. They give little support for choosing a solver on an unfamiliar game from board area and starting effort alone.

## Sustained Generate inside the results pane

These 90-second clicks measure four complete harder board previews together without scrolling. Each cell gives mean seconds to four / mean distinct harder board previews fully inside the pane over 90 seconds. There were two assignments per game. A miss contributes 90 seconds and is marked in the relevant cell.

| Game | Stock CPU+GPU | Released CPU-only | Combined preview | Workload-gated CPU+GPU |
|---|---:|---:|---:|---:|
| Sokoban Basic | 0.55 / 29.0 | 0.50 / 38.5 | 0.46 / 31.5 | 0.56 / 31.5 |
| IceCrates | 2.64 / 27.5 | 1.78 / 33.5 | 2.31 / 29.0 | 2.96 / 30.5 |
| Atlas Shrank | 8.53 / 25.0 | 6.79 / 29.0 | 5.10 / 32.5 | 8.35 / 24.0 |
| Lunar Lockout | 0.92 / 30.0 | 0.89 / 28.5 | 0.84 / 29.0 | 0.89 / 30.5 |
| NotSnake | 0.45 / 22.0 | 0.40 / 25.5 | 0.37 / 24.0 | 0.55 / 22.0 |
| Dungeon Janitor | 0.60 / 26.0 | 2.90 / 7.0 | 0.55 / 28.0 | 0.74 / 26.5 |

| Configuration | Four by 15 s / 90 s | Mean seconds to four | Mean visible harder at 15 s / 90 s | New visible harder at 0–30 / 30–60 / 60–90 s, total | Mean Windows CPU busy | Mean GPU busy / watts |
|---|---:|---:|---:|---:|---:|---:|
| Stock CPU+GPU | 11 / 12 of 12 | 2.28 | 18.7 / 26.6 | 253 / 35 / 31 | 48.3% | 83.2% / 74.5 W |
| Released CPU-only | 12 / 12 of 12 | 2.21 | 17.9 / 27.0 | 256 / 46 / 22 | 48.0% | 7.8% / 3.9 W |
| Combined preview | 12 / 12 of 12 | 1.61 | 20.3 / 29.0 | 278 / 47 / 23 | 52.9% | 84.1% / 75.2 W |
| Workload-gated CPU+GPU | 11 / 12 of 12 | 2.34 | 19.3 / 27.5 | 265 / 46 / 19 | 48.9% | 71.1% / 67.0 W |

The ranked list reached four in 48 of 48 clicks. Four complete qualifying board canvases appeared together in 48. Among those hits, the median additional wait for four fully in the pane was 1.5 ms, and 0 clicks took over 200 ms longer. The renderer measured 1360 × 900 CSS pixels. Windows CPU and GPU samples include other desktop processes.

The earlier board-history choice selected CPU-only on 9 of 12 assignments. It selected the faster released mode on 11 of 12 non-tied in-pane comparisons. Its selected clicks averaged 1.81 s to four (12 of 12 reached), with 19.4 different harder boards fully visible by 15 s and 29.8 by 90 s. Both modes ran on every assignment. This offline comparison excludes the cost of measuring a new board and switching modes.

The combined preview reached four fully visible choices sooner than stock on **10 of 12** matched assignments. The median paired saving was 119 ms. Each successful timing has a same-frame witness with four original-engine-validated boards, their canvas bounds and the results pane bounds. The measured layout checks took 328 ms per 90-second click on average. Physical display latency was outside the measurement.

## Directing search toward harder, structurally different boards

The control and candidate used the same combined preview, CUDA discovery, eight CPU producers, starting board, seed and 15-second click. The candidate changed how those CPU producers spent primary search time. A short native probe used up to a quarter of the primary time and 16–256 expansions, scaled to the starting effort. A solved probe retained the usual scoring and original-engine checks. A bounded probe that reached its expansion cap could receive the remaining time if the grid differed from every harder board on the worker’s shortlist by at least two tiles or 2% of the grid. A worker could transfer unused primary time from deferred probes to a later qualifying board. Deep search restarted from the board. The actual expansions and candidate streams could differ between arms.

| Game | Seeds | Mean seconds to four in pane, control / candidate | Misses, control / candidate | Mean distinct harder in pane by 15 s, control / candidate | Candidate slower | Deep searches / solved / harder | Near boards deferred |
|---|---:|---:|---:|---:|---:|---:|---:|
| Atlas Shrank | 2 | 13.60 / 15.00 | 0 / 2 | 5.5 / 1.5 | 2 | 154 / 37 / 4 | 0 |
| Dungeon Janitor | 1 | 0.45 / 0.45 | 0 / 0 | 19.0 / 19.0 | 0 | 341 / 9 / 9 | 23 |
| Sokoban Basic | 1 | 0.33 / 0.35 | 0 / 0 | 25.0 / 27.0 | 1 | 1781 / 483 / 375 | 2 |
| IceCrates | 1 | 4.71 / 3.67 | 0 / 0 | 11.0 / 13.0 | 0 | 201 / 58 / 16 | 0 |
| Lunar Lockout | 1 | 0.98 / 0.97 | 0 / 0 | 23.0 / 24.0 | 0 | 1526 / 1324 / 361 | 1 |
| NotSnake | 1 | 0.36 / 0.37 | 0 / 0 | 13.0 / 11.0 | 1 | 214 / 166 / 140 | 0 |

The study saved 14 of 14 clicks and 7 of seven matched pairs. Atlas Shrank used two fresh seeds on its hardest calibrated level. The five other games each had one planned fresh seed on their highest-effort study level. A miss contributes 15 seconds. The shipped engine independently replayed 592 paths across the saved clicks.

Across matched pairs the candidate made 22218 short probes and transferred 4724 ms of nominal unused primary budget. Completed native calls reported 11,010,462 / 12,112,901 primary expansions and 384,786 / 408,387 ms of primary search (control / candidate). The instrument recorded the first 16 incoming grids per CPU worker in both configurations. It found 328 identical worker-seed/grid/budget combinations in both samples, counting each combination once per click pair. The original engine also replayed 24 sampled harder paths returned by deeper searches, included in the replay total.

## What the released app and the generator preview showed

The primary comparison covered 384 fifteen-second clicks on 15 authored starting levels. Each game had eight matched starting-board and seed assignments, with every configuration running once in every position. Each cell below gives mean seconds to four harder choices together, followed by mean distinct harder cards shown during the click. A miss counts as 15 seconds. The stock CUDA column averages two identical release runs for each seed.

| Game | Released CPU-only | Stock CUDA | Eight CPU producers, independent GPU seeds and one-word matcher |
|---|---:|---:|---:|
| Sokoban Basic | 0.44 s / 43.4 | 0.55 s / 38.7 | 0.55 s / 42.5 |
| IceCrates | 1.79 s / 37.0 | 2.54 s / 36.3 | 2.35 s / 37.6 |
| Atlas Shrank | 5.94 s / 21.3 | 6.17 s / 20.5 | 5.68 s / 22.4 |
| Lunar Lockout | 0.70 s / 36.5 | 0.91 s / 35.4 | 0.83 s / 38.3 |
| NotSnake | 0.39 s / 17.3 | 0.46 s / 17.3 | 0.46 s / 18.0 |
| Dungeon Janitor | 2.76 s / 7.3 | 0.73 s / 25.2 | 0.64 s / 25.0 |

Atlas Shrank accounted for all misses in these three columns. Stock CUDA reached four in 13 of 16 clicks, CPU-only in seven of eight, and the preview in eight of eight. For IceCrates the preview reached four sooner than both stock runs on seven of eight seeds. On NotSnake its median saving against the stock average was 2 ms, alongside a median 20 ms difference between the identical controls.

Each quartet consists of four solved cards present together in the ranked results, each above the editor’s assessed starting effort and differing from the other three by at least two tiles or 2% of the grid, whichever is larger. The harness hid the app window after loading. The released app can show it again after ten seconds. The timing endpoint in this comparison was the card DOM update. The original shipped engine independently replayed 15,918 displayed and restart paths with its validation cache disabled.

## Why the CPU-only control matters

The release normally uses seven native producers with CUDA and eight without it. Enabling CUDA also starts two native workers to score GPU candidates. Holding the producer count at eight, enabling CUDA changed backend yield on eight matched 24-second assignments from 18,307 to 5,833 distinct harder boards on Sokoban Basic, and from 59 to 452 on Dungeon Janitor. Both configurations executed the ordinary authored transform. These counts measure discoveries before card ranking.

On those same eight Sokoban assignments, adding CUDA reduced the CPU producers’ assessment requests from 591,221 to 137,049. Mean native request round-trip time rose from 2.15 to 7.67 ms, and the separate scorer completed 32,907 operations for GPU candidates. On Dungeon Janitor native requests changed from 4,652 to 4,579, and mean round-trip time from 232.21 to 234.06 ms. The GPU added useful discoveries there while the CPU kept nearly its previous request rate. These round trips include the worker and its transport. The boards encountered during generation can change, so the timings alone cannot isolate a particular resource as the cause.

The generic allocation preview counts new harder boards and native assessment requests on the active level. It can pause new GPU admissions for one second when CPU discoveries dominate, provided native workers jointly submitted at least 64 requests per second. Continued CPU progress can renew the pause for up to ten seconds. On three fresh 12-second Sokoban assignments the preview produced 2,479 harder boards, against 612 and 603 from identical stock CUDA controls. On IceCrates it produced 9,199 against 7,633 and 7,619. Dungeon Janitor kept full GPU admission and produced 90 against 109 and 82. On NotSnake it still paused on two of three seeds and produced 139 against 147 and 121. Every level uses the same workload rule.

Early board counts alone were weak predictors. In the equal-eight-producer comparisons, a first-second CPU-dominance rule correctly predicted the more productive control over the remaining 23 seconds in only 23 of 46 non-tied assignments. It picked CPU-only for every NotSnake seed, where the continuing hybrid had higher remaining yield on seven seeds and tied on one.

The same-click diagnostic followed each complete board through the packaged app on two new seeds per game. Across the two stock CUDA clicks, the GPU sent 12,530 Sokoban Basic candidate messages. These represented 1,728 distinct grids when counted separately per click, of which six cleared the starting difficulty. The CPU first supplied all 68 harder cards shown. For Dungeon Janitor the GPU sent 35,091 messages, first supplied 68 harder boards and supplied 45 of the 48 harder cards shown. Both games reached 128 concurrent GPU requests. Repetition occurred in both games. Difficulty and contribution to the ranked cards distinguished them.

| Game | GPU candidate messages | Different GPU grids | Different harder GPU grids | Harder displayed cards first supplied by GPU / CPU |
|---|---:|---:|---:|---:|
| Sokoban Basic | 12,530 | 1,728 | 6 | 0 / 68 |
| IceCrates | 11,964 | 3,216 | 1,026 | 5 / 99 |
| Atlas Shrank | 6,284 | 2,067 | 264 | 5 / 83 |
| Lunar Lockout | 7,301 | 4,682 | 605 | 17 / 65 |
| NotSnake | 47 | 45 | 8 | 1 / 36 |
| Dungeon Janitor | 35,091 | 272 | 70 | 45 / 3 |

These are two 15-second clicks on the first study level per game. A board gets display credit for whichever producer first sent it at qualifying difficulty. All harder displayed boards in the 48 diagnostic clicks across four configurations could be traced to an arrival.

In a separate fixed-work comparison, the same native and CUDA breadth-first search services each received 16 identical boards per game under the same expansion cap. CPU-only, GPU-only and two fixed CPU/GPU splits rotated through every test position. At 256 expansions per board, eight CPU workers took a median 6.9 ms to finish the Sokoban set. Eight concurrent GPU queries took 64.8 ms. Giving eight boards each to the CPU and GPU concurrently took 32.9 ms for the full set. All returned statuses, expansion counts and solution lengths matched. This small, bounded search is one stage of generation. The exact GPU service accepted four games and declined Atlas Shrank’s command set and Dungeon Janitor’s random rule group. The ordinary GPU-assisted discovery path did run on both.

The stronger control let all eight CPU workers take any unfinished board. The GPU worked from the other end of the queue, and a CPU win cancelled the GPU copy. With 48 distinct boards and a cap of 768 expansions per board, the native service reached the exact scorer’s full 32 concurrent GPU queries. Median milliseconds to finish all 48 boards were as follows.

| Game | Eight CPU workers | 32 GPU queries | Both, first answer per board | Both, including cleanup |
|---|---:|---:|---:|---:|
| Sokoban Basic | 39.6 | 192.2 | 45.1 | 45.5 |
| IceCrates | 16.5 | 135.4 | 19.2 | 20.3 |
| Lunar Lockout | 52.9 | 298.4 | 59.4 | 59.7 |
| NotSnake | 50.7 | 213.4 | 56.3 | 56.6 |

Across the six combined repetitions per game, the GPU attempted 797 of the 1,152 boards and finished first on zero. All 48 IceCrates boards and seven Sokoban boards were solved within the expansion cap. The remaining 137 boards hit the cap on both devices. Every completed answer matched the single-worker status, expansion count and solution length. A separate GPU-only arm verified actual device completions. All 1,045 solved reference and trial paths were replayed in the original engine. The 16-board runs had more timing variation, including individual hybrid medians below CPU-only with zero GPU-first answers. The measurements support keeping this particular bounded exact search on CPU. GPU discovery earns its place separately by supplying useful cards on workloads such as Dungeon Janitor.

During the 24 combined 48-board trials, the service counted 6,256 GPU dispatches and 111.9 MiB of metadata copied back to the host. It returned zero ordinary successor-board bytes. The recommended FirstCardsCombined preview uses the existing scoring dispatch. The queue tests measure a possible change to exact scoring separately.

## Time spent waiting for cards

The release coalesces card refreshes for 200 ms. A separate preview requests a 16 ms refresh when the editor accepts its first and fourth harder suggestions. Across 36 same-seed, same-backend comparisons, the median gap from the first qualifying native message to the first harder card fell from 184 ms to 18 ms. The gap fell in every comparison. Four cards appeared together sooner on 31 of 36. Dungeon Janitor had one slow CPU-only repeat and its mean time across the three backends went from 1.10 to 1.17 seconds. All 14 restart checks with a focused card action preserved both its keyboard focus and its board while other native candidates arrived.

## Verification notes

The final audit covered 852 benchmark clicks in five cohorts plus 14 candidate-search clicks. It verified 39,184 uncached shipped-engine solution replays and 42 additional real-app Stop/restart checks in those cohorts. All 507 installed files matched their original hashes. The 142 manifest entries and 18 private previews passed verification. Each click used its own settings directory. The 48 sustained clicks collected 816 desktop samples, with 0 failed reads and 0 post-click intervals over 30 seconds. [Completion receipt](../../../tmp/mis95-overnight-dec03/windows-completion-audit.json) · [Release hashes](../../../tmp/mis95-overnight-dec03/windows-release-audit-20261204T173118161166Z.json)

At 18:30:18 Berlin, Windows reported zero study supervisors, MIS95 apps, native workers or CUDA helper processes. The final audit also verified that the supervisor and GPU ownership markers had cleared.

The two stock 90-second screenshot attempts found the app visible after Stop and the original recorder declined them. Two later combined-preview clicks requested the shipped hidden-test mode and captured the actual 1360 × 900 app surface after Stop. Each image shows five complete board previews without scrolling. On Dungeon Janitor the first four effort labels were 477, 288, 217 and 168 against the starting effort of 22. On Sokoban Basic the four corresponding efforts were 1,057, 1,038, 1,033 and 922 against 280. The shipped engine replayed all eight saved solutions. The images retained a Pause label even though the renderer reported generation stopped before and after each capture. Timing comes from the live renderer samples. [Dungeon Janitor capture](../../../tmp/mis95-overnight-dec03/packaged-generate-priority/5-0-firstCardsMix8-viewport.png) · [Sokoban Basic capture](../../../tmp/mis95-overnight-dec03/packaged-generate-priority/0-0-firstCardsMix8-viewport.png)

The first packaged restart check read a pending diagnostics request too early. The corrected harness awaited the live job counts, checked the paused cards, and sent a marker through the same candidate IPC channel after all jobs drained. The primary cohort resumed from 32 saved trials and measured the other 352. Across the 16 primary restart tests, 7,235 candidate messages arrived after the Pause click, zero arrived after measured job drain, and the paused cards stayed fixed. The board-attribution cohort later exposed a report-format error after all 48 clicks had completed. Regenerating the report reused all 48 receipts.

One IceCrates trial of the matcher-only preview had a 317-second wall-clock interval between consecutive receipts while its renderer measured 15.001 seconds of generation. That phase recorded a monotonic click timer, so the location of the wall-clock gap within the launch cannot be established. The subsequent card pilot, attribution, independent confirmation and sustained clicks record both clocks.

The independent confirmation captured a second delay on Lunar Lockout. The early-refresh stock backend reached four cards in 0.579 s. Both clocks measured 15.001 s of generation, followed by 300.4 s before the receipt was saved. During the wait its private renderer showed eight retained cards and a stopped generator. Its CUDA helper was still alive after the native workers exited. The app closed without intervention, and the original engine verified all 71 recorded paths. The released CUDA service client has a 300-second request timeout. The particular request responsible for this interval was not captured. The sustained trials also timestamp diagnostics, app close and independent replay separately.

All three optional GPU queue comparisons completed before Windows briefly refused the supervisor’s final receipt rename. The supervisor now retries transient Windows sharing conflicts. A second invocation checked and reused the completed fixture files. Both receipts remain available, including the original successful measurement steps and the subsequent successful report publication.

The first 90-second trial also encountered a sharing conflict in its diagnostic progress file. The app had closed, and independent replay had yet to start. That attempt contributed zero measurements. The timing log now appends milestones and the affected trial was rerun in a fresh private profile.

## Reproduce the desktop measurements

From the Windows study checkout, this PowerShell command repeats the same six-way confirmation on its original seeds and writes new measurements into a separate directory. The supervisor checks the target host and GPU and respects an existing study owner.

```powershell
$study = './gpu/experiments/mis95-overnight-dec03'
node -p "require('./gpu/experiments/mis95-overnight-dec03/paths.cjs').verifyBenchmarkHost()"
$until = [DateTimeOffset]::Now.AddHours(2).ToString('o')
node "$study/run-night.cjs" $until --fresh-display finalCards1 myConfirmation1 --holdout released8 cpu8 wordEightSeed8 firstCards8 firstCardsMix8 rate8
```

The fixed-work and sustained comparisons can also be repeated separately from their saved inputs. Each label names a private results directory. A fresh label collects new timings.

```powershell
$until = [DateTimeOffset]::Now.AddMinutes(10).ToString('o')
node "$study/run-night.cjs" $until --repeat-queue portfolioVerify1
node "$study/windows-report.cjs" --queue portfolioVerify1

$until = [DateTimeOffset]::Now.AddHours(2).ToString('o')
node "$study/run-night.cjs" $until --repeat-display sustainedVerify1 --steady released8 cpu8 firstCardsMix8 rate8
node "$study/windows-report.cjs" --display sustainedVerify1 steady
```

The candidate-search comparison runs two fresh assignments on the highest-effort Atlas Shrank study level and one on the highest-effort study level from each other game. Both arms load the same combined preview. The experimental arm installs the [search policy](candidate-search.cjs) inside its isolated Electron process. This command repeats the same boards, seed assignments and worker limits.

```powershell
$until = [DateTimeOffset]::Now.AddMinutes(10).ToString('o')
node "$study/run-night.cjs" $until --repeat-display priorityVerify1 --priority firstCardsMix8 priority8
node "$study/windows-report.cjs" --priority-summary priorityVerify1
```

The [combined generator patch](mis95-word-eight-independent.patch), [early-card refresh patch](mis95-first-cards.patch) and [workload-based GPU allocation patch](mis95-rate-pause.patch) are relative to the product source tree. The first two patches apply to separate source files and are combined in the FirstCardsCombined private preview. The [PowerShell launcher](launch-trial.ps1) keeps its settings under the selected study build.

The [detailed measurement tables and Windows supervisor receipts](../../../tmp/mis95-overnight-dec03/MIS95-Windows-Generate-2026-12-04.md) include CPU and GPU controls, candidate scoring profiles, stricter difficulty thresholds, individual regressions, runnable comparisons and release hashes. The ordinary Generate measurements use the released transforms and frozen-cell handling. The opt-in repeated-mutation experiments have separate results.
