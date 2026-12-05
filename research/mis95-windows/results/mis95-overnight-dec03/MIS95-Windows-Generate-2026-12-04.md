# Ordinary Generate in standalone MIS95 on Windows

Study window 4 Dec 2026, 06:31 to 4 Dec 2026, 18:31 Berlin. Measurements updated 5 Dec 2026, 18:51.

DESKTOP-JGRH0EH · Windows 11 Pro · AMD Ryzen 7 7800X3D 8-Core Processor · NVIDIA GeForce RTX 4080 SUPER · NVIDIA driver 617.42

The released control executable is `C:\Users\Anwender\Documents\GitHub\PuzzleScript-labs\release\mis\win-unpacked\mis95.exe`. The study checkout is `C:\Users\Anwender\Documents\puzzlescript-labs`. Packaged trials use a separate user profile for each Generate measurement.

## Independent six-game confirmation

These 288 fresh clicks use an independent seed family. Each result gives mean seconds to four harder choices together / mean distinct harder cards shown in 15 seconds. The stock and early-refresh columns share the same released generators. The combined backend uses independent GPU seeds, eight CPU producers and the one-word matcher. Its early-refresh version changes only the two display milestones. The rate-gated portfolio uses the separate native-throughput policy.

| Game | Stock CUDA | Released CPU-only | Combined backend | Stock with early refresh | Combined with early refresh | Rate-gated portfolio |
|---|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | 0.52 / 37.9 | 0.43 / 40.8 | 0.50 / 37.5 | 0.44 / 38.4 | 0.42 / 36.6 | 0.52 / 43.1 |
| IceCrates | 2.96 / 36.6 | 1.78 / 36.3 | 2.34 / 38.1 | 2.20 / 36.0 | 2.13 / 37.9 | 2.37 / 35.5 |
| Atlas Shrank | 6.61 / 20.5 | 5.69 / 21.9 | 5.84 / 21.8 | 6.61 / 22.0 | 5.41 / 21.4 | 6.30 / 21.1 |
| Lunar Lockout | 1.02 / 34.6 | 0.83 / 36.6 | 0.92 / 36.3 | 0.87 / 33.8 | 0.83 / 37.8 | 1.00 / 35.4 |
| NotSnake | 0.46 / 18.8 | 0.40 / 16.6 | 0.44 / 18.8 | 0.35 / 19.6 | 0.31 / 17.9 | 0.46 / 18.3 |
| Dungeon Janitor | 0.63 / 23.0 | 2.69 / 7.5 | 0.67 / 25.9 | 0.53 / 23.6 | 0.53 / 23.8 | 0.63 / 23.4 |

| Candidate versus stock CUDA | Faster / slower to four | Median paired ms saved to four | Higher / lower 15-second yield | Median paired change in harder cards | Misses out of 48 |
|---|---:|---:|---:|---:|---:|
| Released CPU-only | 36 / 11 | 90 | 20 / 24 | -0.5 | 1 |
| One-word matcher, eight CPU producers and independent seeds | 31 / 16 | 23 | 26 / 19 | 1.0 | 1 |
| Early card refresh with CUDA | 39 / 9 | 110 | 26 / 18 | 1.0 | 0 |
| Early card refresh and all three backend changes | 42 / 6 | 152 | 24 / 20 | 0.5 | 0 |
| GPU pause gated by native assessment rate | 26 / 21 | 15 | 23 / 21 | 0.0 | 1 |

Stock CUDA missed the simultaneous quartet on 2 of its 48 clicks. A miss contributes the full 15 seconds. The detailed matched comparisons include each game’s success count.

| Early refresh on the same backend | Faster / slower to first harder card | Median ms saved to first | Faster / slower to four together | Median ms saved to four | Median change in harder cards |
|---|---:|---:|---:|---:|---:|
| Released CUDA | 44 / 4 | 168 | 39 / 9 | 110 | 1.0 |
| One-word matcher, eight CPU producers and independent seeds | 45 / 3 | 158 | 42 / 6 | 100 | -1.0 |

## Sustained Generate inside the results pane

These 90-second clicks measure four complete harder board previews together without scrolling. Each cell gives mean seconds to four / mean distinct harder board previews fully inside the pane over 90 seconds. There were two assignments per game. A miss contributes 90 seconds and is marked in the relevant cell.

| Game | Released CUDA | Released CPU-only | Early card refresh and all three backend changes | GPU pause gated by native assessment rate |
|---|---:|---:|---:|---:|
| Sokoban Basic | 0.55 / 29.0 | 0.50 / 38.5 | 0.46 / 31.5 | 0.56 / 31.5 |
| IceCrates | 2.64 / 27.5 | 1.78 / 33.5 | 2.31 / 29.0 | 2.96 / 30.5 |
| Atlas Shrank | 8.53 / 25.0 | 6.79 / 29.0 | 5.10 / 32.5 | 8.35 / 24.0 |
| Lunar Lockout | 0.92 / 30.0 | 0.89 / 28.5 | 0.84 / 29.0 | 0.89 / 30.5 |
| NotSnake | 0.45 / 22.0 | 0.40 / 25.5 | 0.37 / 24.0 | 0.55 / 22.0 |
| Dungeon Janitor | 0.60 / 26.0 | 2.90 / 7.0 | 0.55 / 28.0 | 0.74 / 26.5 |

| Configuration | Four by 15 s / 90 s | Mean seconds to four | Mean visible harder at 15 s / 90 s | New visible harder at 0–30 / 30–60 / 60–90 s, total | Mean Windows CPU busy | Mean GPU busy / watts |
|---|---:|---:|---:|---:|---:|---:|
| Released CUDA | 11 / 12 of 12 | 2.28 | 18.7 / 26.6 | 253 / 35 / 31 | 48.3% | 83.2% / 74.5 W |
| Released CPU-only | 12 / 12 of 12 | 2.21 | 17.9 / 27.0 | 256 / 46 / 22 | 48.0% | 7.8% / 3.9 W |
| Early card refresh and all three backend changes | 12 / 12 of 12 | 1.61 | 20.3 / 29.0 | 278 / 47 / 23 | 52.9% | 84.1% / 75.2 W |
| GPU pause gated by native assessment rate | 11 / 12 of 12 | 2.34 | 19.3 / 27.5 | 265 / 46 / 19 | 48.9% | 71.1% / 67.0 W |

The ranked list reached four in 48 of 48 clicks. Four complete qualifying board canvases appeared together in 48. Among those hits, the median additional wait for four fully in the pane was 1.5 ms, and 0 clicks took over 200 ms longer. The renderer measured 1360 × 900 CSS pixels. Windows CPU and GPU samples include other desktop processes.

The earlier board-history choice selected CPU-only on 9 of 12 assignments. It selected the faster released mode on 11 of 12 non-tied in-pane comparisons. Its selected clicks averaged 1.81 s to four (12 of 12 reached), with 19.4 different harder boards fully visible by 15 s and 29.8 by 90 s. Both modes ran on every assignment. This offline comparison excludes the cost of measuring a new board and switching modes.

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

## Can observations select the faster configuration on fresh seeds?

Choices were written before the independent six-game cohort completed. The two options were the released CPU-only and released CUDA configurations. The training target was time to four harder cards together, capped at 15 seconds. The familiar-board choice used earlier matched clicks on the identical authored source, board and transforms, averaging both released CUDA controls. The unfamiliar-game rule could use grid area or starting effort. Each held-out game was excluded from its own training, and each side of a threshold had to include at least two other games. Every selected configuration actually ran on the independent seed. These offline estimates exclude the cost of collecting earlier observations.

| Game | Seeds | Always CUDA | Always CPU | Unfamiliar-game rule | Previously measured board | CPU selections, unfamiliar / measured |
|---|---:|---:|---:|---:|---:|---:|
| All six games | 48 | 2.03 / 28.6 | 1.97 / 26.6 | 2.02 / 27.0 | 1.62 / 30.0 | 34 / 36 |
| Sokoban Basic | 8 | 0.52 / 37.9 | 0.43 / 40.8 | 0.43 / 40.8 | 0.42 / 45.5 | 8 / 4 |
| IceCrates | 8 | 2.96 / 36.6 | 1.78 / 36.3 | 2.03 / 36.5 | 1.78 / 36.3 | 2 / 8 |
| Atlas Shrank | 8 | 6.61 / 20.5 | 5.69 / 21.9 | 5.69 / 21.9 | 5.69 / 21.9 | 8 / 8 |
| Lunar Lockout | 8 | 1.02 / 34.6 | 0.83 / 36.6 | 0.83 / 36.6 | 0.83 / 36.6 | 8 / 8 |
| NotSnake | 8 | 0.46 / 18.8 | 0.40 / 16.6 | 0.46 / 18.8 | 0.40 / 16.6 | 0 / 8 |
| Dungeon Janitor | 8 | 0.63 / 23.0 | 2.69 / 7.5 | 2.69 / 7.5 | 0.63 / 23.0 | 8 / 0 |

Cells give mean seconds to four / distinct harder boards shown in 15 seconds. The [frozen choices](portfolio-choice-predictions.json) include each five-game training set and its selected threshold.

Choosing the faster control after observing both fresh outcomes would give 1.62 s. On 47 non-tied seeds, earlier measurements of the same board selected the faster control 46 times. The rule trained on other games did so 22 times. Their mean extra waits compared with that hindsight bound were 1 and 397 ms.

## What appeared in the standalone app

48 of 48 authored level and seed assignments have all five measurements in this comparison, covering 15 authored starting levels. Each cell gives mean seconds until four structurally different harder cards appeared together / mean distinct harder cards shown during the 15-second click. A miss counts as 15 seconds. The Windows app window is hidden after loading. Timing ends when the card DOM changes. Stock CUDA combines two identical release runs for each seed. The two preview columns use independent GPU seeds and eight CPU producers. The last preview also uses one-word pattern matching.

| Game | Seeds | Released CPU-only | Stock CUDA | Eight CPU + seeds | With matcher | With matcher faster / slower than both stocks | With matcher higher / lower yield than both stocks |
|---|---:|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | 8 | 0.44 / 43.4 | 0.55 / 38.7 | 0.57 / 38.6 | 0.55 / 42.5 | 2 / 5 | 5 / 1 |
| IceCrates | 8 | 1.79 / 37.0 | 2.54 / 36.3 | 2.56 / 35.8 | 2.35 / 37.6 | 7 / 0 | 4 / 4 |
| Atlas Shrank | 8 | 5.94 / 21.3 | 6.17 / 20.5 | 5.96 / 23.9 | 5.68 / 22.4 | 5 / 2 | 4 / 1 |
| Lunar Lockout | 8 | 0.70 / 36.5 | 0.91 / 35.4 | 0.82 / 38.0 | 0.83 / 38.3 | 5 / 2 | 5 / 1 |
| NotSnake | 8 | 0.39 / 17.3 | 0.46 / 17.3 | 0.46 / 17.8 | 0.46 / 18.0 | 3 / 1 | 2 / 0 |
| Dungeon Janitor | 8 | 2.76 / 7.3 | 0.73 / 25.2 | 0.64 / 24.3 | 0.64 / 25.0 | 3 / 4 | 2 / 2 |

The two identical release runs also measure timing and yield variability on the same board and seed. Each preview change below is relative to that seed’s two-run stock average. Positive values mean earlier cards or more cards. Missed quartets use the full 15 seconds.

| Game | Median absolute stock time gap (ms) | Median time saved with all three changes (ms) | Median absolute stock card-count gap | Median extra harder cards with all three changes | Stock pairs reaching four in only one run |
|---|---:|---:|---:|---:|---:|
| Sokoban Basic | 15 | -11 | 3.0 | 4.5 | 0 / 8 |
| IceCrates | 56 | 159 | 2.0 | -0.3 | 0 / 8 |
| Atlas Shrank | 350 | 478 | 2.0 | 1.0 | 1 / 8 |
| Lunar Lockout | 69 | 95 | 2.0 | 2.8 | 0 / 8 |
| NotSnake | 20 | 2 | 2.0 | 0.3 | 0 / 8 |
| Dungeon Janitor | 86 | -10 | 2.5 | -0.3 | 0 / 8 |

On 13 of 48 matched assignments, the combined preview beat both stock runs on both four-card time and harder-card count. It fell below both stock runs on both measures on 0 assignments.

## What has been measured

| Comparison | Passed cells | Distinct board/solution pairs checked, summed over cells |
|---|---:|---:|
| Initial GPU and CPU worker counts | 8 | 2,913 |
| GPU count on a new seed | 4 | 1,469 |
| Seven and eight CPU producers crossed with zero, 32 and 512 GPU streams | 24 | 13,352 |
| CPU, released CUDA and earlier seed preview | 36 | 150,886 |
| Isolated seed and Auto preset controls | 60 | 152,783 |
| GPU pacing, eight CPU producers, independent seeds and release controls | 20 | 13,990 |
| Buffered native transport and rebuilt control | 20 | 18,462 |
| Single-cell mask matching and per-base allocation | 20 | 16,440 |
| Native original-game validation reuse and mask scanning | 24 | 22,103 |
| GPU pause and recheck on two fixed boards | 20 | 21,036 |
| CPU/GPU allocation, seed and matcher variants with repeated stock control | 384 | 1,348,007 |
| Coordinator CPU sampling | 12 | 19,584 |
| Assessment and validation reuse observation | 6 | 8,857 |
| Sharing validated four-lane scores between replicas | 18 | 13,102 |
| Quarter-second GPU startup limit with and without later pacing | 36 | 30,723 |
| Two successive CPU-dominant windows before pausing CUDA | 45 | 50,023 |
| Reusing matches before the first change to the authored board | 45 | 27,449 |
| Single-object predicate against full pattern scanning and two releases | 32 | 56,948 |
| GPU pauses renewed only while the CPU supplies fresh harder boards | 72 | 240,129 |
| Requiring 64 native assessment requests per second before reducing GPU work | 60 | 141,058 |
| GPU seed assignment, seven/eight producers and released/word pattern matching crossed | 162 | 444,782 |

The input is one authored level with its ordinary transform and eight renderer workers. Timing begins at Generate after the backend services are warm. In the matched backend trials the packaged renderer and preload run against the desktop backend in process. Candidate arrival is counted before display ranking. Every distinct board and solution pair receives an original-game validity check. The earlier cohorts used the original validator with its normal cache. The follow-up cohorts recorded 1,017,566 actual replays in a separate worker loaded from the shipped release with that cache disabled. The Generate-button trials also use a separate uncached shipped worker.

A harder board exceeds its starting level’s assessed effort. The higher threshold is a second, fixed target from calibration. Two options must differ by at least two tiles or 2% of the grid, whichever is larger. The allocation holdout and early screens use the first four accepted in arrival order, which can overstate the earliest possible time. Later paired screens search for the first mutually separated quartet when all arms have that measurement. Each missed fourth contributes the full observation window to the mean. A win is one paired run with a strictly better value.

## Decisions to date

The fixed 32-stream cap failed its repeat. On Sokoban Basic, 32 versus 512 streams gave 111 versus 29 harder boards on the first seed, then 87 versus 100. On Dungeon Janitor the two pairs were 11 versus 27 and 9 versus 35. Keep the release cap as the comparison for adaptive allocation.

The previous independent-seed build contains eight additional resource-file differences compared with the isolated seed preview. The independent-seed results below use the isolated change against the release. Earlier-preview measurements provide context for the CPU and CUDA controls.

Buffered native requests reduced fixed-work validation time on all six authored fixtures. With CUDA active, the buffered helper produced fewer harder boards than the unmodified rebuilt helper on all four short assignments. Keep the existing transport for ordinary Generate.

Reject the native replay cache as a default optimization. It avoided repeated checks, but on the two fresh GPU seeds Sokoban Basic yield fell from 390 to 203 harder boards, and Dungeon Janitor from 86 to 65. The separate pattern matcher preserved authored transformations and improved fixed-work speed across all six games.

The 384-cell backend holdout supports different allocations by game. Across eight 24-second Sokoban Basic assignments, released CPU-only generated 18,307 distinct harder boards. Stock CUDA generated 5,774 and 5,985 in its two observations. CPU-only won on all eight seeds. On Dungeon Janitor, CUDA won on every seed, producing 378 and 334 harder boards versus 59 for CPU-only. Its average time to four was 0.24 seconds versus 1.17 seconds.

The one-word matcher beat both stock CUDA yields on all eight Sokoban Basic seeds. A ten-second GPU pause also helped Sokoban Basic, producing 10,956 boards, but reduced NotSnake yield to 477 versus 626 and 556. Keep the pause experimental.

With eight native producers on both sides, adding CUDA changed eight-click backend yield from 18,307 to 5,833 on Sokoban Basic and from 59 to 452 on Dungeon Janitor. Both configurations use the same authored transform and scoring criteria. The hybrid also schedules GPU discoveries on the host and sends successful discoveries to native difficulty scorers. The dedicated board-identity and fixed-work comparisons below test where those additional costs and discoveries matter.

## Packaged six-game holdout

These fresh-seed runs use the Windows app’s Generate and Stop buttons, Electron IPC, card ranking and card DOM updates. Timing starts on Generate after the authored level is ready. Every observed board/path pair, including a replacement path after background proof, is replayed with the original engine. The cumulative time measures the first four mutually different cards above the calibrated effort. The simultaneous time measures when four mutually different cards above the editor’s assessed starting effort were available to choose together. A miss contributes its full 15-second window to the mean.

| Game | Candidate vs release | Pairs | Harder displayed, release → candidate | Higher threshold displayed, release → candidate | Mean seconds to four cumulatively | Four reached | Mean seconds to four together | Four together |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | Released CPU-only | 8 | 307 → 347 | 271 → 303 | 0.54 → 0.44 | 8/8 → 8/8 | 0.54 → 0.44 | 8/8 → 8/8 |
| sokoban_basic | Eight CPU producers and independent seeds | 8 | 307 → 309 | 271 → 270 | 0.54 → 0.57 | 8/8 → 8/8 | 0.54 → 0.57 | 8/8 → 8/8 |
| sokoban_basic | Startup limit and GPU pause | 8 | 307 → 345 | 271 → 301 | 0.54 → 0.57 | 8/8 → 8/8 | 0.54 → 0.57 | 8/8 → 8/8 |
| sokoban_basic | Released CUDA repeat | 8 | 307 → 312 | 271 → 275 | 0.54 → 0.56 | 8/8 → 8/8 | 0.54 → 0.56 | 8/8 → 8/8 |
| sokoban_basic | Independent GPU seeds | 8 | 307 → 312 | 271 → 273 | 0.54 → 0.56 | 8/8 → 8/8 | 0.54 → 0.56 | 8/8 → 8/8 |
| sokoban_basic | One-word matcher with CUDA | 8 | 307 → 301 | 271 → 255 | 0.54 → 0.52 | 8/8 → 8/8 | 0.54 → 0.52 | 8/8 → 8/8 |
| sokoban_basic | One-word matcher, eight CPU producers and independent seeds | 8 | 307 → 340 | 271 → 302 | 0.54 → 0.55 | 8/8 → 8/8 | 0.54 → 0.55 | 8/8 → 8/8 |
| icecrates | Released CPU-only | 8 | 292 → 296 | 281 → 291 | 2.48 → 1.79 | 8/8 → 8/8 | 2.48 → 1.79 | 8/8 → 8/8 |
| icecrates | Eight CPU producers and independent seeds | 8 | 292 → 286 | 281 → 278 | 2.48 → 2.56 | 8/8 → 8/8 | 2.48 → 2.56 | 8/8 → 8/8 |
| icecrates | Startup limit and GPU pause | 8 | 292 → 288 | 281 → 280 | 2.48 → 2.39 | 8/8 → 8/8 | 2.48 → 2.39 | 8/8 → 8/8 |
| icecrates | Released CUDA repeat | 8 | 292 → 288 | 281 → 279 | 2.48 → 2.61 | 8/8 → 8/8 | 2.48 → 2.61 | 8/8 → 8/8 |
| icecrates | Independent GPU seeds | 8 | 292 → 292 | 281 → 287 | 2.48 → 2.54 | 8/8 → 8/8 | 2.48 → 2.54 | 8/8 → 8/8 |
| icecrates | One-word matcher with CUDA | 8 | 292 → 304 | 281 → 297 | 2.48 → 2.49 | 8/8 → 8/8 | 2.48 → 2.49 | 8/8 → 8/8 |
| icecrates | One-word matcher, eight CPU producers and independent seeds | 8 | 292 → 301 | 281 → 290 | 2.48 → 2.35 | 8/8 → 8/8 | 2.48 → 2.35 | 8/8 → 8/8 |
| atlas shrank | Released CPU-only | 8 | 175 → 170 | 140 → 142 | 5.73 → 5.94 | 7/8 → 7/8 | 5.73 → 5.94 | 7/8 → 7/8 |
| atlas shrank | Eight CPU producers and independent seeds | 8 | 175 → 191 | 140 → 156 | 5.73 → 5.96 | 7/8 → 8/8 | 5.73 → 5.96 | 7/8 → 8/8 |
| atlas shrank | Startup limit and GPU pause | 8 | 175 → 162 | 140 → 129 | 5.73 → 6.21 | 7/8 → 6/8 | 5.73 → 6.21 | 7/8 → 6/8 |
| atlas shrank | Released CUDA repeat | 8 | 175 → 153 | 140 → 125 | 5.73 → 6.62 | 7/8 → 6/8 | 5.73 → 6.62 | 7/8 → 6/8 |
| atlas shrank | Independent GPU seeds | 8 | 175 → 177 | 140 → 145 | 5.73 → 6.30 | 7/8 → 7/8 | 5.73 → 6.30 | 7/8 → 7/8 |
| atlas shrank | One-word matcher with CUDA | 8 | 175 → 158 | 140 → 133 | 5.73 → 6.04 | 7/8 → 7/8 | 5.73 → 6.04 | 7/8 → 7/8 |
| atlas shrank | One-word matcher, eight CPU producers and independent seeds | 8 | 175 → 179 | 140 → 156 | 5.73 → 5.68 | 7/8 → 8/8 | 5.73 → 5.68 | 7/8 → 8/8 |
| lunar_lockout | Released CPU-only | 8 | 290 → 292 | 270 → 275 | 0.89 → 0.70 | 8/8 → 8/8 | 0.89 → 0.70 | 8/8 → 8/8 |
| lunar_lockout | Eight CPU producers and independent seeds | 8 | 290 → 304 | 270 → 285 | 0.89 → 0.82 | 8/8 → 8/8 | 0.89 → 0.82 | 8/8 → 8/8 |
| lunar_lockout | Startup limit and GPU pause | 8 | 290 → 295 | 270 → 276 | 0.89 → 0.87 | 8/8 → 8/8 | 0.89 → 0.87 | 8/8 → 8/8 |
| lunar_lockout | Released CUDA repeat | 8 | 290 → 277 | 270 → 258 | 0.89 → 0.92 | 8/8 → 8/8 | 0.89 → 0.92 | 8/8 → 8/8 |
| lunar_lockout | Independent GPU seeds | 8 | 290 → 284 | 270 → 261 | 0.89 → 0.86 | 8/8 → 8/8 | 0.89 → 0.86 | 8/8 → 8/8 |
| lunar_lockout | One-word matcher with CUDA | 8 | 290 → 289 | 270 → 270 | 0.89 → 0.87 | 8/8 → 8/8 | 0.89 → 0.87 | 8/8 → 8/8 |
| lunar_lockout | One-word matcher, eight CPU producers and independent seeds | 8 | 290 → 306 | 270 → 285 | 0.89 → 0.83 | 8/8 → 8/8 | 0.89 → 0.83 | 8/8 → 8/8 |
| notsnake | Released CPU-only | 8 | 142 → 138 | 113 → 111 | 0.46 → 0.39 | 8/8 → 8/8 | 0.46 → 0.39 | 8/8 → 8/8 |
| notsnake | Eight CPU producers and independent seeds | 8 | 142 → 142 | 113 → 112 | 0.46 → 0.46 | 8/8 → 8/8 | 0.46 → 0.46 | 8/8 → 8/8 |
| notsnake | Startup limit and GPU pause | 8 | 142 → 142 | 113 → 111 | 0.46 → 0.41 | 8/8 → 8/8 | 0.46 → 0.41 | 8/8 → 8/8 |
| notsnake | Released CUDA repeat | 8 | 142 → 134 | 113 → 105 | 0.46 → 0.46 | 8/8 → 8/8 | 0.46 → 0.46 | 8/8 → 8/8 |
| notsnake | Independent GPU seeds | 8 | 142 → 138 | 113 → 111 | 0.46 → 0.46 | 8/8 → 8/8 | 0.46 → 0.46 | 8/8 → 8/8 |
| notsnake | One-word matcher with CUDA | 8 | 142 → 129 | 113 → 100 | 0.46 → 0.43 | 8/8 → 8/8 | 0.46 → 0.43 | 8/8 → 8/8 |
| notsnake | One-word matcher, eight CPU producers and independent seeds | 8 | 142 → 144 | 113 → 117 | 0.46 → 0.46 | 8/8 → 8/8 | 0.46 → 0.46 | 8/8 → 8/8 |
| dungeon janitor | Released CPU-only | 8 | 205 → 58 | 162 → 18 | 0.74 → 2.76 | 8/8 → 8/8 | 0.74 → 2.76 | 8/8 → 8/8 |
| dungeon janitor | Eight CPU producers and independent seeds | 8 | 205 → 194 | 162 → 153 | 0.74 → 0.64 | 8/8 → 8/8 | 0.74 → 0.64 | 8/8 → 8/8 |
| dungeon janitor | Startup limit and GPU pause | 8 | 205 → 180 | 162 → 142 | 0.74 → 0.55 | 8/8 → 8/8 | 0.74 → 0.55 | 8/8 → 8/8 |
| dungeon janitor | Released CUDA repeat | 8 | 205 → 198 | 162 → 156 | 0.74 → 0.72 | 8/8 → 8/8 | 0.74 → 0.72 | 8/8 → 8/8 |
| dungeon janitor | Independent GPU seeds | 8 | 205 → 200 | 162 → 159 | 0.74 → 0.65 | 8/8 → 8/8 | 0.74 → 0.65 | 8/8 → 8/8 |
| dungeon janitor | One-word matcher with CUDA | 8 | 205 → 185 | 162 → 143 | 0.74 → 0.69 | 8/8 → 8/8 | 0.74 → 0.69 | 8/8 → 8/8 |
| dungeon janitor | One-word matcher, eight CPU producers and independent seeds | 8 | 205 → 200 | 162 → 159 | 0.74 → 0.64 | 8/8 → 8/8 | 0.74 → 0.64 | 8/8 → 8/8 |

The paired counts below compare each configuration with the released CUDA run on the same seed and starting board. Ties include runs where neither configuration displayed four cards together before the cutoff.

| Game | Configuration | Matched seeds | Higher / lower displayed yield | Faster / slower to four together |
|---|---|---:|---:|---:|
| sokoban_basic | Released CPU-only | 8 | 4 / 4 | 5 / 3 |
| sokoban_basic | Eight CPU producers and independent seeds | 8 | 3 / 4 | 2 / 6 |
| sokoban_basic | Startup limit and GPU pause | 8 | 5 / 3 | 5 / 3 |
| sokoban_basic | Released CUDA repeat | 8 | 5 / 2 | 1 / 7 |
| sokoban_basic | Independent GPU seeds | 8 | 4 / 3 | 0 / 8 |
| sokoban_basic | One-word matcher with CUDA | 8 | 3 / 4 | 3 / 5 |
| sokoban_basic | One-word matcher, eight CPU producers and independent seeds | 8 | 6 / 2 | 2 / 6 |
| icecrates | Released CPU-only | 8 | 4 / 3 | 8 / 0 |
| icecrates | Eight CPU producers and independent seeds | 8 | 3 / 4 | 3 / 5 |
| icecrates | Startup limit and GPU pause | 8 | 3 / 4 | 5 / 3 |
| icecrates | Released CUDA repeat | 8 | 4 / 3 | 4 / 4 |
| icecrates | Independent GPU seeds | 8 | 3 / 4 | 1 / 7 |
| icecrates | One-word matcher with CUDA | 8 | 5 / 3 | 7 / 1 |
| icecrates | One-word matcher, eight CPU producers and independent seeds | 8 | 4 / 4 | 7 / 1 |
| atlas shrank | Released CPU-only | 8 | 3 / 4 | 5 / 3 |
| atlas shrank | Eight CPU producers and independent seeds | 8 | 5 / 2 | 2 / 6 |
| atlas shrank | Startup limit and GPU pause | 8 | 3 / 4 | 4 / 3 |
| atlas shrank | Released CUDA repeat | 8 | 2 / 5 | 1 / 6 |
| atlas shrank | Independent GPU seeds | 8 | 4 / 4 | 2 / 6 |
| atlas shrank | One-word matcher with CUDA | 8 | 3 / 5 | 4 / 4 |
| atlas shrank | One-word matcher, eight CPU producers and independent seeds | 8 | 5 / 3 | 5 / 3 |
| lunar_lockout | Released CPU-only | 8 | 6 / 2 | 8 / 0 |
| lunar_lockout | Eight CPU producers and independent seeds | 8 | 6 / 2 | 5 / 3 |
| lunar_lockout | Startup limit and GPU pause | 8 | 3 / 3 | 5 / 3 |
| lunar_lockout | Released CUDA repeat | 8 | 3 / 5 | 3 / 5 |
| lunar_lockout | Independent GPU seeds | 8 | 3 / 4 | 6 / 2 |
| lunar_lockout | One-word matcher with CUDA | 8 | 4 / 2 | 5 / 3 |
| lunar_lockout | One-word matcher, eight CPU producers and independent seeds | 8 | 6 / 1 | 6 / 2 |
| notsnake | Released CPU-only | 8 | 4 / 3 | 8 / 0 |
| notsnake | Eight CPU producers and independent seeds | 8 | 3 / 4 | 5 / 3 |
| notsnake | Startup limit and GPU pause | 8 | 4 / 4 | 8 / 0 |
| notsnake | Released CUDA repeat | 8 | 4 / 4 | 4 / 4 |
| notsnake | Independent GPU seeds | 8 | 2 / 4 | 6 / 2 |
| notsnake | One-word matcher with CUDA | 8 | 3 / 5 | 7 / 1 |
| notsnake | One-word matcher, eight CPU producers and independent seeds | 8 | 2 / 3 | 5 / 3 |
| dungeon janitor | Released CPU-only | 8 | 0 / 8 | 0 / 8 |
| dungeon janitor | Eight CPU producers and independent seeds | 8 | 2 / 5 | 7 / 1 |
| dungeon janitor | Startup limit and GPU pause | 8 | 1 / 6 | 7 / 1 |
| dungeon janitor | Released CUDA repeat | 8 | 3 / 5 | 4 / 4 |
| dungeon janitor | Independent GPU seeds | 8 | 4 / 4 | 6 / 2 |
| dungeon janitor | One-word matcher with CUDA | 8 | 1 / 7 | 6 / 2 |
| dungeon janitor | One-word matcher, eight CPU producers and independent seeds | 8 | 2 / 5 | 4 / 4 |

0 of 384 runs had an editor starting effort different from the common calibrated starting effort. The simultaneous four-card measure uses the effort shown by the editor in that run.


384 completed packaged runs and 15,753 displayed paths replayed. Each passing quartet has its four displayed boards, solutions and first-appearance times saved in the trial receipt.

In 16 additional restart checks, the same packaged window drained all native jobs after Stop, then produced suggestions under a new revision. The original engine replayed another 149 displayed paths from those restarts.

Across these checks the renderer received 7,235 candidate messages after the Stop click, including 0 after the backend reported zero jobs. The paused cards stayed fixed, as did the backend candidate counter after its jobs drained. No further candidate messages arrived during the 300 ms following a marker sent on that same IPC channel.

Each restart also replayed a path captured directly from its new revision. Across the restarts, 19 distinct displayed boards were absent from the editor’s retained cards when Generate restarted.

With the PowerShell study path and deadline set as below, this reproduces the completed arm rotation in a separate directory.

```powershell
node "$study/run-night.cjs" $until --repeat-display verification2 --holdout released8 wordEightSeed8 cpu8 probeRamp8 seedControl8 releaseRepeat8 eightSeed8 word8
```

## Sustained Generate in the packaged app

These fresh-seed runs use the Windows app’s Generate and Stop buttons, Electron IPC, card ranking and card DOM updates. Timing starts on Generate after the authored level is ready. Every observed board/path pair, including a replacement path after background proof, is replayed with the original engine. The cumulative time measures the first four mutually different cards above the calibrated effort. The simultaneous time measures when four mutually different cards above the editor’s assessed starting effort were available to choose together. A miss contributes its full 90-second window to the mean.

| Game | Candidate vs release | Pairs | Harder displayed, release → candidate | Higher threshold displayed, release → candidate | Mean seconds to four cumulatively | Four reached | Mean seconds to four together | Four together |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | Released CPU-only | 2 | 97 → 116 | 92 → 110 | 0.55 → 0.49 | 2/2 → 2/2 | 0.55 → 0.49 | 2/2 → 2/2 |
| sokoban_basic | Early card refresh and all three backend changes | 2 | 97 → 95 | 92 → 91 | 0.55 → 0.45 | 2/2 → 2/2 | 0.55 → 0.45 | 2/2 → 2/2 |
| sokoban_basic | GPU pause gated by native assessment rate | 2 | 97 → 106 | 92 → 100 | 0.55 → 0.56 | 2/2 → 2/2 | 0.55 → 0.56 | 2/2 → 2/2 |
| icecrates | Released CPU-only | 2 | 81 → 91 | 76 → 82 | 2.64 → 1.78 | 2/2 → 2/2 | 2.64 → 1.78 | 2/2 → 2/2 |
| icecrates | Early card refresh and all three backend changes | 2 | 81 → 84 | 76 → 76 | 2.64 → 2.31 | 2/2 → 2/2 | 2.64 → 2.31 | 2/2 → 2/2 |
| icecrates | GPU pause gated by native assessment rate | 2 | 81 → 83 | 76 → 77 | 2.64 → 2.96 | 2/2 → 2/2 | 2.64 → 2.96 | 2/2 → 2/2 |
| atlas shrank | Released CPU-only | 2 | 90 → 81 | 71 → 68 | 8.52 → 6.79 | 2/2 → 2/2 | 8.52 → 6.79 | 2/2 → 2/2 |
| atlas shrank | Early card refresh and all three backend changes | 2 | 90 → 89 | 71 → 70 | 8.52 → 5.09 | 2/2 → 2/2 | 8.52 → 5.09 | 2/2 → 2/2 |
| atlas shrank | GPU pause gated by native assessment rate | 2 | 90 → 81 | 71 → 64 | 8.52 → 8.35 | 2/2 → 2/2 | 8.52 → 8.35 | 2/2 → 2/2 |
| lunar_lockout | Released CPU-only | 2 | 95 → 90 | 91 → 84 | 0.91 → 0.89 | 2/2 → 2/2 | 0.91 → 0.89 | 2/2 → 2/2 |
| lunar_lockout | Early card refresh and all three backend changes | 2 | 95 → 97 | 91 → 92 | 0.91 → 0.84 | 2/2 → 2/2 | 0.91 → 0.84 | 2/2 → 2/2 |
| lunar_lockout | GPU pause gated by native assessment rate | 2 | 95 → 93 | 91 → 87 | 0.91 → 0.89 | 2/2 → 2/2 | 0.91 → 0.89 | 2/2 → 2/2 |
| notsnake | Released CPU-only | 2 | 69 → 78 | 65 → 71 | 0.45 → 0.39 | 2/2 → 2/2 | 0.45 → 0.39 | 2/2 → 2/2 |
| notsnake | Early card refresh and all three backend changes | 2 | 69 → 64 | 65 → 60 | 0.45 → 0.37 | 2/2 → 2/2 | 0.45 → 0.37 | 2/2 → 2/2 |
| notsnake | GPU pause gated by native assessment rate | 2 | 69 → 66 | 65 → 61 | 0.45 → 0.55 | 2/2 → 2/2 | 0.45 → 0.55 | 2/2 → 2/2 |
| dungeon janitor | Released CPU-only | 2 | 72 → 16 | 59 → 5 | 0.60 → 2.90 | 2/2 → 2/2 | 0.60 → 2.90 | 2/2 → 2/2 |
| dungeon janitor | Early card refresh and all three backend changes | 2 | 72 → 81 | 59 → 70 | 0.60 → 0.55 | 2/2 → 2/2 | 0.60 → 0.55 | 2/2 → 2/2 |
| dungeon janitor | GPU pause gated by native assessment rate | 2 | 72 → 78 | 59 → 67 | 0.60 → 0.74 | 2/2 → 2/2 | 0.60 → 0.74 | 2/2 → 2/2 |

The paired counts below compare each configuration with the released CUDA run on the same seed and starting board. Ties include runs where neither configuration displayed four cards together before the cutoff.

| Game | Configuration | Matched seeds | Higher / lower displayed yield | Faster / slower to four together |
|---|---|---:|---:|---:|
| sokoban_basic | Released CPU-only | 2 | 1 / 0 | 1 / 1 |
| sokoban_basic | Early card refresh and all three backend changes | 2 | 1 / 1 | 2 / 0 |
| sokoban_basic | GPU pause gated by native assessment rate | 2 | 2 / 0 | 0 / 2 |
| icecrates | Released CPU-only | 2 | 2 / 0 | 2 / 0 |
| icecrates | Early card refresh and all three backend changes | 2 | 1 / 1 | 2 / 0 |
| icecrates | GPU pause gated by native assessment rate | 2 | 1 / 1 | 1 / 1 |
| atlas shrank | Released CPU-only | 2 | 0 / 2 | 2 / 0 |
| atlas shrank | Early card refresh and all three backend changes | 2 | 1 / 1 | 2 / 0 |
| atlas shrank | GPU pause gated by native assessment rate | 2 | 0 / 2 | 2 / 0 |
| lunar_lockout | Released CPU-only | 2 | 0 / 1 | 1 / 1 |
| lunar_lockout | Early card refresh and all three backend changes | 2 | 2 / 0 | 1 / 1 |
| lunar_lockout | GPU pause gated by native assessment rate | 2 | 1 / 1 | 2 / 0 |
| notsnake | Released CPU-only | 2 | 2 / 0 | 2 / 0 |
| notsnake | Early card refresh and all three backend changes | 2 | 0 / 2 | 2 / 0 |
| notsnake | GPU pause gated by native assessment rate | 2 | 0 / 2 | 1 / 1 |
| dungeon janitor | Released CPU-only | 2 | 0 / 2 | 0 / 2 |
| dungeon janitor | Early card refresh and all three backend changes | 2 | 1 / 1 | 1 / 1 |
| dungeon janitor | GPU pause gated by native assessment rate | 2 | 2 / 0 | 1 / 1 |

0 of 48 runs had an editor starting effort different from the common calibrated starting effort. The simultaneous four-card measure uses the effort shown by the editor in that run.


48 completed packaged runs and 2,725 displayed paths replayed. Each passing quartet has its four displayed boards, solutions and first-appearance times saved in the trial receipt.

The wall clock and renderer monotonic clock were both recorded around 48 measured clicks. The largest elapsed-time difference was 0.9 ms.

### Four board previews fully inside the results pane

Each refresh measured the board canvas against the scrollable pane and renderer viewport. All four corners and the center of each qualifying canvas had to hit the canvas in the renderer. The four previews must meet the same pairwise tile-distance rule in a single frame, without scrolling. The harness hid the window after loading. The release can show it again after ten seconds. These timings end in the renderer. A miss contributes 90 seconds to the mean.

| Game | Configuration | Trials | Full quartet by 15 s / 90 s | Mean seconds to four in pane / DOM | Distinct harder boards in pane at 15 s / 90 s (mean) |
|---|---|---:|---:|---:|---:|
| Sokoban Basic | Released CPU-only | 2 | 2 / 2 | 0.50 / 0.49 | 25.5 / 38.5 |
| Sokoban Basic | Early card refresh and all three backend changes | 2 | 2 / 2 | 0.46 / 0.45 | 25.0 / 31.5 |
| Sokoban Basic | GPU pause gated by native assessment rate | 2 | 2 / 2 | 0.56 / 0.56 | 24.5 / 31.5 |
| Sokoban Basic | Released CUDA | 2 | 2 / 2 | 0.55 / 0.55 | 24.0 / 29.0 |
| IceCrates | Released CPU-only | 2 | 2 / 2 | 1.78 / 1.78 | 23.0 / 33.5 |
| IceCrates | Early card refresh and all three backend changes | 2 | 2 / 2 | 2.31 / 2.31 | 21.5 / 29.0 |
| IceCrates | GPU pause gated by native assessment rate | 2 | 2 / 2 | 2.96 / 2.96 | 21.5 / 30.5 |
| IceCrates | Released CUDA | 2 | 2 / 2 | 2.64 / 2.64 | 20.0 / 27.5 |
| Atlas Shrank | Released CPU-only | 2 | 2 / 2 | 6.79 / 6.79 | 18.0 / 29.0 |
| Atlas Shrank | Early card refresh and all three backend changes | 2 | 2 / 2 | 5.10 / 5.09 | 19.5 / 32.5 |
| Atlas Shrank | GPU pause gated by native assessment rate | 2 | 1 / 2 | 8.35 / 8.35 | 15.0 / 24.0 |
| Atlas Shrank | Released CUDA | 2 | 1 / 2 | 8.53 / 8.52 | 15.5 / 25.0 |
| Lunar Lockout | Released CPU-only | 2 | 2 / 2 | 0.89 / 0.89 | 23.0 / 28.5 |
| Lunar Lockout | Early card refresh and all three backend changes | 2 | 2 / 2 | 0.84 / 0.84 | 23.5 / 29.0 |
| Lunar Lockout | GPU pause gated by native assessment rate | 2 | 2 / 2 | 0.89 / 0.89 | 23.5 / 30.5 |
| Lunar Lockout | Released CUDA | 2 | 2 / 2 | 0.92 / 0.91 | 23.0 / 30.0 |
| NotSnake | Released CPU-only | 2 | 2 / 2 | 0.40 / 0.39 | 11.0 / 25.5 |
| NotSnake | Early card refresh and all three backend changes | 2 | 2 / 2 | 0.37 / 0.37 | 12.5 / 24.0 |
| NotSnake | GPU pause gated by native assessment rate | 2 | 2 / 2 | 0.55 / 0.55 | 11.0 / 22.0 |
| NotSnake | Released CUDA | 2 | 2 / 2 | 0.45 / 0.45 | 12.0 / 22.0 |
| Dungeon Janitor | Released CPU-only | 2 | 2 / 2 | 2.90 / 2.90 | 7.0 / 7.0 |
| Dungeon Janitor | Early card refresh and all three backend changes | 2 | 2 / 2 | 0.55 / 0.55 | 19.5 / 28.0 |
| Dungeon Janitor | GPU pause gated by native assessment rate | 2 | 2 / 2 | 0.74 / 0.74 | 20.5 / 26.5 |
| Dungeon Janitor | Released CUDA | 2 | 2 / 2 | 0.60 / 0.60 | 17.5 / 26.0 |

The layout checks occupied 327.5 ms per 90-second click on average. Each successful trial includes the four boards, their bounds and the pane clip in its receipt.

The post-Stop app capture for Sokoban Basic was unavailable. The recorder reported “electronApplication.evaluate: Error: Expected the private trial window to be hidden”.

The post-Stop app capture for Dungeon Janitor was unavailable. The recorder reported “electronApplication.evaluate: Error: Expected the private trial window to be hidden”.

Each game uses its first authored study level and its highest-effort remaining starting level from the earlier calibration. Single-level games use two different seeds on the same board. The three intervals count first appearances of distinct harder cards. Windows CPU busy includes all logical processors and programs. GPU counters cover the whole RTX adapter. Samples are taken roughly every five seconds. The Electron main and renderer columns use process CPU counters at both ends of each click and exclude the external native helpers.

| Game | Configuration | Trials | New harder cards at 0–30 / 30–60 / 60–90 s | Samples | Mean CPU busy | Mean GPU busy | Mean GPU watts | Peak GPU °C | Mean main / renderer CPU seconds |
|---|---|---:|---|---:|---:|---:|---:|---:|---:|
| sokoban_basic | Released CPU-only | 2 | 97 / 12 / 7 | 34 | 57.1 | 8.1 | 4.5 | 49.0 | 60.0 / 19.9 |
| sokoban_basic | Early card refresh and all three backend changes | 2 | 79 / 10 / 6 | 34 | 32.3 | 76.0 | 68.9 | 56.0 | 96.2 / 15.7 |
| sokoban_basic | GPU pause gated by native assessment rate | 2 | 93 / 10 / 3 | 34 | 38.6 | 50.2 | 50.2 | 57.0 | 88.3 / 16.4 |
| sokoban_basic | Released CUDA | 2 | 81 / 9 / 7 | 34 | 29.2 | 68.4 | 67.7 | 57.0 | 94.9 / 13.9 |
| icecrates | Released CPU-only | 2 | 74 / 13 / 4 | 34 | 55.6 | 8.3 | 3.3 | 37.0 | 33.9 / 25.6 |
| icecrates | Early card refresh and all three backend changes | 2 | 67 / 13 / 4 | 34 | 70.7 | 96.4 | 69.0 | 55.0 | 45.4 / 29.5 |
| icecrates | GPU pause gated by native assessment rate | 2 | 67 / 11 / 5 | 34 | 63.5 | 86.6 | 64.6 | 57.0 | 44.5 / 26.9 |
| icecrates | Released CUDA | 2 | 62 / 9 / 10 | 34 | 64.0 | 97.1 | 69.4 | 54.0 | 48.3 / 27.6 |
| atlas shrank | Released CPU-only | 2 | 63 / 13 / 5 | 34 | 57.7 | 8.4 | 3.3 | 41.0 | 26.9 / 30.9 |
| atlas shrank | Early card refresh and all three backend changes | 2 | 64 / 16 / 9 | 34 | 65.8 | 92.3 | 70.8 | 46.0 | 33.3 / 32.4 |
| atlas shrank | GPU pause gated by native assessment rate | 2 | 56 / 17 / 8 | 34 | 54.4 | 55.4 | 49.0 | 41.0 | 30.0 / 30.6 |
| atlas shrank | Released CUDA | 2 | 66 / 16 / 8 | 34 | 59.3 | 92.4 | 70.5 | 43.0 | 33.8 / 30.5 |
| lunar_lockout | Released CPU-only | 2 | 81 / 5 / 4 | 34 | 47.0 | 7.6 | 3.6 | 45.0 | 54.1 / 16.0 |
| lunar_lockout | Early card refresh and all three backend changes | 2 | 88 / 6 / 3 | 34 | 66.2 | 83.5 | 85.5 | 55.0 | 75.1 / 25.3 |
| lunar_lockout | GPU pause gated by native assessment rate | 2 | 83 / 8 / 2 | 34 | 55.2 | 77.4 | 82.4 | 57.0 | 77.7 / 22.4 |
| lunar_lockout | Released CUDA | 2 | 83 / 8 / 4 | 34 | 59.0 | 84.8 | 83.4 | 49.0 | 80.0 / 23.0 |
| notsnake | Released CPU-only | 2 | 50 / 17 / 11 | 34 | 39.1 | 7.1 | 4.4 | 51.0 | 80.3 / 9.3 |
| notsnake | Early card refresh and all three backend changes | 2 | 43 / 15 / 6 | 34 | 45.3 | 70.2 | 90.7 | 57.0 | 99.3 / 9.8 |
| notsnake | GPU pause gated by native assessment rate | 2 | 40 / 21 / 5 | 34 | 44.7 | 71.9 | 89.4 | 57.0 | 98.5 / 9.9 |
| notsnake | Released CUDA | 2 | 42 / 14 / 13 | 34 | 41.4 | 71.8 | 88.4 | 55.0 | 98.4 / 9.9 |
| dungeon janitor | Released CPU-only | 2 | 16 / 0 / 0 | 34 | 31.6 | 7.1 | 4.2 | 54.0 | 79.2 / 5.9 |
| dungeon janitor | Early card refresh and all three backend changes | 2 | 54 / 14 / 13 | 34 | 37.4 | 86.1 | 66.1 | 50.0 | 94.3 / 9.8 |
| dungeon janitor | GPU pause gated by native assessment rate | 2 | 54 / 16 / 8 | 34 | 36.8 | 85.2 | 66.4 | 54.0 | 93.2 / 9.0 |
| dungeon janitor | Released CUDA | 2 | 47 / 11 / 14 | 34 | 37.0 | 85.0 | 67.6 | 57.0 | 93.1 / 8.8 |

Windows device sampling recorded 0 failed reads across 48 sustained clicks.


With the PowerShell study path and deadline set as below, this reproduces the completed arm rotation in a separate directory.

```powershell
node "$study/run-night.cjs" $until --repeat-display verification2 --steady released8 cpu8 firstCardsMix8 rate8
```

## Short paired Generate-button trials · cardTiming1

Independent seed series `cardTiming1`. All configurations use the same assigned seed within each level and round.

These fresh-seed runs use the Windows app’s Generate and Stop buttons, Electron IPC, card ranking and card DOM updates. Timing starts on Generate after the authored level is ready. Every observed board/path pair, including a replacement path after background proof, is replayed with the original engine. The cumulative time measures the first four mutually different cards above the calibrated effort. The simultaneous time measures when four mutually different cards above the editor’s assessed starting effort were available to choose together. A miss contributes its full 10-second window to the mean.

| Game | Candidate vs release | Pairs | Harder displayed, release → candidate | Higher threshold displayed, release → candidate | Mean seconds to four cumulatively | Four reached | Mean seconds to four together | Four together |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | Released CPU-only | 3 | 88 → 138 | 77 → 125 | 0.57 → 0.38 | 3/3 → 3/3 | 0.57 → 0.38 | 3/3 → 3/3 |
| sokoban_basic | Early card refresh with CUDA | 3 | 88 → 96 | 77 → 86 | 0.57 → 0.50 | 3/3 → 3/3 | 0.57 → 0.50 | 3/3 → 3/3 |
| sokoban_basic | Early card refresh on CPU | 3 | 88 → 121 | 77 → 108 | 0.57 → 0.35 | 3/3 → 3/3 | 0.57 → 0.35 | 3/3 → 3/3 |
| sokoban_basic | Early card refresh and all three backend changes | 3 | 88 → 100 | 77 → 89 | 0.57 → 0.46 | 3/3 → 3/3 | 0.57 → 0.46 | 3/3 → 3/3 |
| sokoban_basic | Released CUDA repeat | 3 | 88 → 93 | 77 → 82 | 0.57 → 0.58 | 3/3 → 3/3 | 0.57 → 0.58 | 3/3 → 3/3 |
| sokoban_basic | One-word matcher, eight CPU producers and independent seeds | 3 | 88 → 111 | 77 → 99 | 0.57 → 0.57 | 3/3 → 3/3 | 0.57 → 0.57 | 3/3 → 3/3 |
| icecrates | Released CPU-only | 3 | 113 → 115 | 110 → 106 | 0.86 → 0.57 | 3/3 → 3/3 | 0.86 → 0.57 | 3/3 → 3/3 |
| icecrates | Early card refresh with CUDA | 3 | 113 → 115 | 110 → 109 | 0.86 → 0.80 | 3/3 → 3/3 | 0.86 → 0.80 | 3/3 → 3/3 |
| icecrates | Early card refresh on CPU | 3 | 113 → 114 | 110 → 108 | 0.86 → 0.47 | 3/3 → 3/3 | 0.86 → 0.47 | 3/3 → 3/3 |
| icecrates | Early card refresh and all three backend changes | 3 | 113 → 124 | 110 → 116 | 0.86 → 0.66 | 3/3 → 3/3 | 0.86 → 0.66 | 3/3 → 3/3 |
| icecrates | Released CUDA repeat | 3 | 113 → 113 | 110 → 111 | 0.86 → 0.98 | 3/3 → 3/3 | 0.86 → 0.98 | 3/3 → 3/3 |
| icecrates | One-word matcher, eight CPU producers and independent seeds | 3 | 113 → 120 | 110 → 117 | 0.86 → 0.76 | 3/3 → 3/3 | 0.86 → 0.76 | 3/3 → 3/3 |
| notsnake | Released CPU-only | 3 | 44 → 46 | 33 → 34 | 0.54 → 0.40 | 3/3 → 3/3 | 0.54 → 0.40 | 3/3 → 3/3 |
| notsnake | Early card refresh with CUDA | 3 | 44 → 50 | 33 → 42 | 0.54 → 0.36 | 3/3 → 3/3 | 0.54 → 0.36 | 3/3 → 3/3 |
| notsnake | Early card refresh on CPU | 3 | 44 → 44 | 33 → 33 | 0.54 → 0.29 | 3/3 → 3/3 | 0.54 → 0.29 | 3/3 → 3/3 |
| notsnake | Early card refresh and all three backend changes | 3 | 44 → 48 | 33 → 37 | 0.54 → 0.38 | 3/3 → 3/3 | 0.54 → 0.38 | 3/3 → 3/3 |
| notsnake | Released CUDA repeat | 3 | 44 → 47 | 33 → 35 | 0.54 → 0.52 | 3/3 → 3/3 | 0.54 → 0.52 | 3/3 → 3/3 |
| notsnake | One-word matcher, eight CPU producers and independent seeds | 3 | 44 → 46 | 33 → 34 | 0.54 → 0.51 | 3/3 → 3/3 | 0.54 → 0.51 | 3/3 → 3/3 |
| dungeon janitor | Released CPU-only | 3 | 62 → 23 | 45 → 8 | 0.83 → 1.89 | 3/3 → 3/3 | 0.83 → 1.89 | 3/3 → 3/3 |
| dungeon janitor | Early card refresh with CUDA | 3 | 62 → 62 | 45 → 46 | 0.83 → 0.71 | 3/3 → 3/3 | 0.83 → 0.71 | 3/3 → 3/3 |
| dungeon janitor | Early card refresh on CPU | 3 | 62 → 23 | 45 → 7 | 0.83 → 2.28 | 3/3 → 3/3 | 0.83 → 2.28 | 3/3 → 3/3 |
| dungeon janitor | Early card refresh and all three backend changes | 3 | 62 → 72 | 45 → 57 | 0.83 → 0.53 | 3/3 → 3/3 | 0.83 → 0.53 | 3/3 → 3/3 |
| dungeon janitor | Released CUDA repeat | 3 | 62 → 65 | 45 → 49 | 0.83 → 0.77 | 3/3 → 3/3 | 0.83 → 0.77 | 3/3 → 3/3 |
| dungeon janitor | One-word matcher, eight CPU producers and independent seeds | 3 | 62 → 65 | 45 → 50 | 0.83 → 0.59 | 3/3 → 3/3 | 0.83 → 0.59 | 3/3 → 3/3 |

The paired counts below compare each configuration with the released CUDA run on the same seed and starting board. Ties include runs where neither configuration displayed four cards together before the cutoff.

| Game | Configuration | Matched seeds | Higher / lower displayed yield | Faster / slower to four together |
|---|---|---:|---:|---:|
| sokoban_basic | Released CPU-only | 3 | 3 / 0 | 3 / 0 |
| sokoban_basic | Early card refresh with CUDA | 3 | 1 / 2 | 2 / 1 |
| sokoban_basic | Early card refresh on CPU | 3 | 3 / 0 | 3 / 0 |
| sokoban_basic | Early card refresh and all three backend changes | 3 | 3 / 0 | 3 / 0 |
| sokoban_basic | Released CUDA repeat | 3 | 2 / 1 | 2 / 1 |
| sokoban_basic | One-word matcher, eight CPU producers and independent seeds | 3 | 3 / 0 | 2 / 1 |
| icecrates | Released CPU-only | 3 | 2 / 1 | 3 / 0 |
| icecrates | Early card refresh with CUDA | 3 | 1 / 1 | 2 / 1 |
| icecrates | Early card refresh on CPU | 3 | 1 / 2 | 3 / 0 |
| icecrates | Early card refresh and all three backend changes | 3 | 1 / 2 | 3 / 0 |
| icecrates | Released CUDA repeat | 3 | 1 / 2 | 0 / 3 |
| icecrates | One-word matcher, eight CPU producers and independent seeds | 3 | 1 / 1 | 3 / 0 |
| notsnake | Released CPU-only | 3 | 1 / 1 | 3 / 0 |
| notsnake | Early card refresh with CUDA | 3 | 2 / 1 | 3 / 0 |
| notsnake | Early card refresh on CPU | 3 | 1 / 2 | 3 / 0 |
| notsnake | Early card refresh and all three backend changes | 3 | 3 / 0 | 3 / 0 |
| notsnake | Released CUDA repeat | 3 | 2 / 1 | 2 / 1 |
| notsnake | One-word matcher, eight CPU producers and independent seeds | 3 | 2 / 0 | 2 / 1 |
| dungeon janitor | Released CPU-only | 3 | 0 / 3 | 0 / 3 |
| dungeon janitor | Early card refresh with CUDA | 3 | 1 / 1 | 3 / 0 |
| dungeon janitor | Early card refresh on CPU | 3 | 0 / 3 | 0 / 3 |
| dungeon janitor | Early card refresh and all three backend changes | 3 | 2 / 1 | 3 / 0 |
| dungeon janitor | Released CUDA repeat | 3 | 2 / 1 | 1 / 2 |
| dungeon janitor | One-word matcher, eight CPU producers and independent seeds | 3 | 2 / 1 | 3 / 0 |

0 of 84 runs had an editor starting effort different from the common calibrated starting effort. The simultaneous four-card measure uses the effort shown by the editor in that run.


84 completed packaged runs and 2,790 displayed paths replayed. Each passing quartet has its four displayed boards, solutions and first-appearance times saved in the trial receipt.

The wall clock and renderer monotonic clock were both recorded around 84 measured clicks. The largest elapsed-time difference was 1.0 ms.

In 14 additional restart checks, the same packaged window drained all native jobs after Stop, then produced suggestions under a new revision. The original engine replayed another 131 displayed paths from those restarts.

Across these checks the renderer received 4,800 candidate messages after the Stop click, including 0 after the backend reported zero jobs. The paused cards stayed fixed, as did the backend candidate counter after its jobs drained. No further candidate messages arrived during the 300 ms following a marker sent on that same IPC channel.

Each restart also replayed a path captured directly from its new revision. Across the restarts, 17 distinct displayed boards were absent from the editor’s retained cards when Generate restarted.

### Time between a native suggestion and a displayed card

The short trials sampled the first 64 different harder boards, up to 1,024 candidate messages or three seconds. The arrival clock and card DOM clock both run in the renderer. The original engine separately replayed 2,540 sampled native paths. The delay column averages each click’s median only for identical boards seen by both observers. It includes ranking and rendering. The first- and fourth-card refresh changes the display timer on two milestones. All comparisons below keep the same backend.

| Game | Backend | Seeds | Mean ms to first harder native message, normal → early | Mean ms to first harder displayed, normal → early | Mean matched-board delay in ms, normal → early | Mean seconds to four together, normal → early | Distinct harder cards, normal → early |
|---|---|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | Released CUDA | 3 | 309 → 330 | 430 → 348 | 114.7 → 80.9 | 0.57 → 0.50 | 88 → 96 |
| IceCrates | Released CUDA | 3 | 645 → 659 | 788 → 678 | 95.2 → 62.0 | 0.86 → 0.80 | 113 → 115 |
| NotSnake | Released CUDA | 3 | 275 → 270 | 461 → 288 | 155.9 → 61.5 | 0.54 → 0.36 | 44 → 50 |
| Dungeon Janitor | Released CUDA | 3 | 344 → 368 | 535 → 388 | 144.5 → 49.7 | 0.83 → 0.71 | 62 → 62 |
| Sokoban Basic | Released CPU-only | 3 | 239 → 231 | 384 → 250 | 109.1 → 86.4 | 0.38 → 0.35 | 138 → 121 |
| IceCrates | Released CPU-only | 3 | 410 → 395 | 572 → 413 | 65.8 → 45.7 | 0.57 → 0.47 | 115 → 114 |
| NotSnake | Released CPU-only | 3 | 202 → 214 | 400 → 232 | 158.0 → 84.6 | 0.40 → 0.29 | 46 → 44 |
| Dungeon Janitor | Released CPU-only | 3 | 232 → 228 | 428 → 246 | 182.6 → 59.9 | 1.89 → 2.28 | 23 → 23 |
| Sokoban Basic | One-word matcher, eight CPU producers and independent seeds | 3 | 307 → 307 | 427 → 325 | 127.1 → 100.7 | 0.57 → 0.46 | 111 → 100 |
| IceCrates | One-word matcher, eight CPU producers and independent seeds | 3 | 547 → 550 | 693 → 569 | 76.5 → 38.3 | 0.76 → 0.66 | 120 → 124 |
| NotSnake | One-word matcher, eight CPU producers and independent seeds | 3 | 254 → 273 | 443 → 291 | 160.2 → 90.3 | 0.51 → 0.38 | 46 → 48 |
| Dungeon Janitor | One-word matcher, eight CPU producers and independent seeds | 3 | 314 → 307 | 511 → 325 | 162.9 → 49.2 | 0.59 → 0.53 | 65 → 72 |

The first-native column includes matched clicks where both observers saw a qualifying native message before the sample limit. A missing first displayed card contributes the full click duration. The native and first-displayed cards can be different boards.

Across 36 matched seed, level and backend comparisons, the median gap from the first qualifying native message to the first qualifying card was 184 ms with the normal timer and 18 ms with the early timer. The early timer reduced this gap on 36 of these comparisons.


14 of 14 focused card actions retained keyboard focus and the same board during 900 ms of live generation. 14 checks received native candidates while focused.

With the PowerShell study path and deadline set as below, this reproduces the completed arm rotation in a separate directory.

```powershell
node "$study/run-night.cjs" $until --fresh-display cardTiming1 verification2 --pilot released8 firstCards8 cpu8 firstCardsCpu8 wordEightSeed8 firstCardsMix8 releaseRepeat8
```

## Packaged six-game holdout · finalCards1

Independent seed series `finalCards1`. All configurations use the same assigned seed within each level and round.

These fresh-seed runs use the Windows app’s Generate and Stop buttons, Electron IPC, card ranking and card DOM updates. Timing starts on Generate after the authored level is ready. Every observed board/path pair, including a replacement path after background proof, is replayed with the original engine. The cumulative time measures the first four mutually different cards above the calibrated effort. The simultaneous time measures when four mutually different cards above the editor’s assessed starting effort were available to choose together. A miss contributes its full 15-second window to the mean.

| Game | Candidate vs release | Pairs | Harder displayed, release → candidate | Higher threshold displayed, release → candidate | Mean seconds to four cumulatively | Four reached | Mean seconds to four together | Four together |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | Released CPU-only | 8 | 303 → 326 | 259 → 282 | 0.52 → 0.43 | 8/8 → 8/8 | 0.52 → 0.43 | 8/8 → 8/8 |
| sokoban_basic | Early card refresh with CUDA | 8 | 303 → 307 | 259 → 261 | 0.52 → 0.44 | 8/8 → 8/8 | 0.52 → 0.44 | 8/8 → 8/8 |
| sokoban_basic | Early card refresh and all three backend changes | 8 | 303 → 293 | 259 → 256 | 0.52 → 0.42 | 8/8 → 8/8 | 0.52 → 0.42 | 8/8 → 8/8 |
| sokoban_basic | GPU pause gated by native assessment rate | 8 | 303 → 345 | 259 → 302 | 0.52 → 0.52 | 8/8 → 8/8 | 0.52 → 0.52 | 8/8 → 8/8 |
| sokoban_basic | One-word matcher, eight CPU producers and independent seeds | 8 | 303 → 300 | 259 → 267 | 0.52 → 0.50 | 8/8 → 8/8 | 0.52 → 0.50 | 8/8 → 8/8 |
| icecrates | Released CPU-only | 8 | 293 → 290 | 281 → 275 | 2.96 → 1.78 | 8/8 → 8/8 | 2.96 → 1.78 | 8/8 → 8/8 |
| icecrates | Early card refresh with CUDA | 8 | 293 → 288 | 281 → 267 | 2.96 → 2.20 | 8/8 → 8/8 | 2.96 → 2.20 | 8/8 → 8/8 |
| icecrates | Early card refresh and all three backend changes | 8 | 293 → 303 | 281 → 284 | 2.96 → 2.13 | 8/8 → 8/8 | 2.96 → 2.13 | 8/8 → 8/8 |
| icecrates | GPU pause gated by native assessment rate | 8 | 293 → 284 | 281 → 271 | 2.96 → 2.37 | 8/8 → 8/8 | 2.96 → 2.37 | 8/8 → 8/8 |
| icecrates | One-word matcher, eight CPU producers and independent seeds | 8 | 293 → 305 | 281 → 295 | 2.96 → 2.34 | 8/8 → 8/8 | 2.96 → 2.34 | 8/8 → 8/8 |
| atlas shrank | Released CPU-only | 8 | 164 → 175 | 124 → 138 | 6.61 → 5.69 | 6/8 → 7/8 | 6.61 → 5.69 | 6/8 → 7/8 |
| atlas shrank | Early card refresh with CUDA | 8 | 164 → 176 | 124 → 137 | 6.61 → 6.61 | 6/8 → 8/8 | 6.61 → 6.61 | 6/8 → 8/8 |
| atlas shrank | Early card refresh and all three backend changes | 8 | 164 → 171 | 124 → 127 | 6.61 → 5.41 | 6/8 → 8/8 | 6.61 → 5.41 | 6/8 → 8/8 |
| atlas shrank | GPU pause gated by native assessment rate | 8 | 164 → 169 | 124 → 133 | 6.61 → 6.30 | 6/8 → 7/8 | 6.61 → 6.30 | 6/8 → 7/8 |
| atlas shrank | One-word matcher, eight CPU producers and independent seeds | 8 | 164 → 174 | 124 → 137 | 6.61 → 5.84 | 6/8 → 7/8 | 6.61 → 5.84 | 6/8 → 7/8 |
| lunar_lockout | Released CPU-only | 8 | 277 → 293 | 258 → 282 | 1.02 → 0.83 | 8/8 → 8/8 | 1.02 → 0.83 | 8/8 → 8/8 |
| lunar_lockout | Early card refresh with CUDA | 8 | 277 → 270 | 258 → 254 | 1.02 → 0.87 | 8/8 → 8/8 | 1.02 → 0.87 | 8/8 → 8/8 |
| lunar_lockout | Early card refresh and all three backend changes | 8 | 277 → 302 | 258 → 284 | 1.02 → 0.83 | 8/8 → 8/8 | 1.02 → 0.83 | 8/8 → 8/8 |
| lunar_lockout | GPU pause gated by native assessment rate | 8 | 277 → 283 | 258 → 267 | 1.02 → 1.00 | 8/8 → 8/8 | 1.02 → 1.00 | 8/8 → 8/8 |
| lunar_lockout | One-word matcher, eight CPU producers and independent seeds | 8 | 277 → 290 | 258 → 272 | 1.02 → 0.92 | 8/8 → 8/8 | 1.02 → 0.92 | 8/8 → 8/8 |
| notsnake | Released CPU-only | 8 | 150 → 133 | 119 → 109 | 0.46 → 0.40 | 8/8 → 8/8 | 0.46 → 0.40 | 8/8 → 8/8 |
| notsnake | Early card refresh with CUDA | 8 | 150 → 157 | 119 → 129 | 0.46 → 0.35 | 8/8 → 8/8 | 0.46 → 0.35 | 8/8 → 8/8 |
| notsnake | Early card refresh and all three backend changes | 8 | 150 → 143 | 119 → 112 | 0.46 → 0.31 | 8/8 → 8/8 | 0.46 → 0.31 | 8/8 → 8/8 |
| notsnake | GPU pause gated by native assessment rate | 8 | 150 → 146 | 119 → 119 | 0.46 → 0.46 | 8/8 → 8/8 | 0.46 → 0.46 | 8/8 → 8/8 |
| notsnake | One-word matcher, eight CPU producers and independent seeds | 8 | 150 → 150 | 119 → 119 | 0.46 → 0.44 | 8/8 → 8/8 | 0.46 → 0.44 | 8/8 → 8/8 |
| dungeon janitor | Released CPU-only | 8 | 184 → 60 | 142 → 20 | 0.63 → 2.69 | 8/8 → 8/8 | 0.63 → 2.69 | 8/8 → 8/8 |
| dungeon janitor | Early card refresh with CUDA | 8 | 184 → 189 | 142 → 148 | 0.63 → 0.53 | 8/8 → 8/8 | 0.63 → 0.53 | 8/8 → 8/8 |
| dungeon janitor | Early card refresh and all three backend changes | 8 | 184 → 190 | 142 → 148 | 0.63 → 0.53 | 8/8 → 8/8 | 0.63 → 0.53 | 8/8 → 8/8 |
| dungeon janitor | GPU pause gated by native assessment rate | 8 | 184 → 187 | 142 → 146 | 0.63 → 0.63 | 8/8 → 8/8 | 0.63 → 0.63 | 8/8 → 8/8 |
| dungeon janitor | One-word matcher, eight CPU producers and independent seeds | 8 | 184 → 207 | 142 → 164 | 0.63 → 0.67 | 8/8 → 8/8 | 0.63 → 0.67 | 8/8 → 8/8 |

The paired counts below compare each configuration with the released CUDA run on the same seed and starting board. Ties include runs where neither configuration displayed four cards together before the cutoff.

| Game | Configuration | Matched seeds | Higher / lower displayed yield | Faster / slower to four together |
|---|---|---:|---:|---:|
| sokoban_basic | Released CPU-only | 8 | 4 / 4 | 5 / 3 |
| sokoban_basic | Early card refresh with CUDA | 8 | 5 / 3 | 7 / 1 |
| sokoban_basic | Early card refresh and all three backend changes | 8 | 2 / 5 | 8 / 0 |
| sokoban_basic | GPU pause gated by native assessment rate | 8 | 4 / 3 | 6 / 2 |
| sokoban_basic | One-word matcher, eight CPU producers and independent seeds | 8 | 1 / 6 | 6 / 2 |
| icecrates | Released CPU-only | 8 | 3 / 4 | 8 / 0 |
| icecrates | Early card refresh with CUDA | 8 | 4 / 4 | 6 / 2 |
| icecrates | Early card refresh and all three backend changes | 8 | 4 / 3 | 7 / 1 |
| icecrates | GPU pause gated by native assessment rate | 8 | 3 / 5 | 5 / 3 |
| icecrates | One-word matcher, eight CPU producers and independent seeds | 8 | 6 / 2 | 7 / 1 |
| atlas shrank | Released CPU-only | 8 | 5 / 1 | 7 / 0 |
| atlas shrank | Early card refresh with CUDA | 8 | 5 / 2 | 6 / 2 |
| atlas shrank | Early card refresh and all three backend changes | 8 | 6 / 2 | 6 / 2 |
| atlas shrank | GPU pause gated by native assessment rate | 8 | 4 / 4 | 4 / 3 |
| atlas shrank | One-word matcher, eight CPU producers and independent seeds | 8 | 5 / 2 | 5 / 2 |
| lunar_lockout | Released CPU-only | 8 | 5 / 3 | 8 / 0 |
| lunar_lockout | Early card refresh with CUDA | 8 | 3 / 5 | 7 / 1 |
| lunar_lockout | Early card refresh and all three backend changes | 8 | 5 / 2 | 7 / 1 |
| lunar_lockout | GPU pause gated by native assessment rate | 8 | 5 / 3 | 4 / 4 |
| lunar_lockout | One-word matcher, eight CPU producers and independent seeds | 8 | 5 / 3 | 5 / 3 |
| notsnake | Released CPU-only | 8 | 3 / 4 | 8 / 0 |
| notsnake | Early card refresh with CUDA | 8 | 4 / 1 | 8 / 0 |
| notsnake | Early card refresh and all three backend changes | 8 | 3 / 5 | 8 / 0 |
| notsnake | GPU pause gated by native assessment rate | 8 | 4 / 3 | 2 / 6 |
| notsnake | One-word matcher, eight CPU producers and independent seeds | 8 | 4 / 3 | 6 / 2 |
| dungeon janitor | Released CPU-only | 8 | 0 / 8 | 0 / 8 |
| dungeon janitor | Early card refresh with CUDA | 8 | 5 / 3 | 5 / 3 |
| dungeon janitor | Early card refresh and all three backend changes | 8 | 4 / 3 | 6 / 2 |
| dungeon janitor | GPU pause gated by native assessment rate | 8 | 3 / 3 | 5 / 3 |
| dungeon janitor | One-word matcher, eight CPU producers and independent seeds | 8 | 5 / 3 | 2 / 6 |

0 of 288 runs had an editor starting effort different from the common calibrated starting effort. The simultaneous four-card measure uses the effort shown by the editor in that run.


288 completed packaged runs and 12,042 displayed paths replayed. Each passing quartet has its four displayed boards, solutions and first-appearance times saved in the trial receipt.

The wall clock and renderer monotonic clock were both recorded around 288 measured clicks. The largest elapsed-time difference was 1.6 ms.

In 12 additional restart checks, the same packaged window drained all native jobs after Stop, then produced suggestions under a new revision. The original engine replayed another 104 displayed paths from those restarts.

Across these checks the renderer received 5,439 candidate messages after the Stop click, including 0 after the backend reported zero jobs. The paused cards stayed fixed, as did the backend candidate counter after its jobs drained. No further candidate messages arrived during the 300 ms following a marker sent on that same IPC channel.

Each restart also replayed a path captured directly from its new revision. Across the restarts, 8 distinct displayed boards were absent from the editor’s retained cards when Generate restarted.

With the PowerShell study path and deadline set as below, this reproduces the completed arm rotation in a separate directory.

```powershell
node "$study/run-night.cjs" $until --fresh-display finalCards1 verification2 --holdout released8 cpu8 wordEightSeed8 firstCards8 firstCardsMix8 rate8
```

## Following GPU and CPU board identities through Generate · pathFlow1

Independent seed series `pathFlow1`. All configurations use the same assigned seed within each level and round.

These fresh-seed runs use the Windows app’s Generate and Stop buttons, Electron IPC, card ranking and card DOM updates. Timing starts on Generate after the authored level is ready. Every observed board/path pair, including a replacement path after background proof, is replayed with the original engine. The cumulative time measures the first four mutually different cards above the calibrated effort. The simultaneous time measures when four mutually different cards above the editor’s assessed starting effort were available to choose together. A miss contributes its full 15-second window to the mean.

| Game | Candidate vs release | Pairs | Harder displayed, release → candidate | Higher threshold displayed, release → candidate | Mean seconds to four cumulatively | Four reached | Mean seconds to four together | Four together |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | Released CPU-only | 2 | 68 → 99 | 57 → 86 | 0.53 → 0.37 | 2/2 → 2/2 | 0.53 → 0.37 | 2/2 → 2/2 |
| sokoban_basic | Eight CPU producers with CUDA | 2 | 68 → 72 | 57 → 65 | 0.53 → 0.53 | 2/2 → 2/2 | 0.53 → 0.53 | 2/2 → 2/2 |
| sokoban_basic | One-word matcher, eight CPU producers and independent seeds | 2 | 68 → 69 | 57 → 57 | 0.53 → 0.51 | 2/2 → 2/2 | 0.53 → 0.51 | 2/2 → 2/2 |
| icecrates | Released CPU-only | 2 | 104 → 85 | 97 → 85 | 0.80 → 0.58 | 2/2 → 2/2 | 0.80 → 0.58 | 2/2 → 2/2 |
| icecrates | Eight CPU producers with CUDA | 2 | 104 → 86 | 97 → 81 | 0.80 → 0.78 | 2/2 → 2/2 | 0.80 → 0.78 | 2/2 → 2/2 |
| icecrates | One-word matcher, eight CPU producers and independent seeds | 2 | 104 → 87 | 97 → 81 | 0.80 → 0.69 | 2/2 → 2/2 | 0.80 → 0.69 | 2/2 → 2/2 |
| atlas shrank | Released CPU-only | 2 | 88 → 94 | 80 → 89 | 0.80 → 0.61 | 2/2 → 2/2 | 0.80 → 0.61 | 2/2 → 2/2 |
| atlas shrank | Eight CPU producers with CUDA | 2 | 88 → 109 | 80 → 99 | 0.80 → 0.83 | 2/2 → 2/2 | 0.80 → 0.83 | 2/2 → 2/2 |
| atlas shrank | One-word matcher, eight CPU producers and independent seeds | 2 | 88 → 111 | 80 → 105 | 0.80 → 0.76 | 2/2 → 2/2 | 0.80 → 0.76 | 2/2 → 2/2 |
| lunar_lockout | Released CPU-only | 2 | 82 → 78 | 74 → 75 | 0.77 → 0.67 | 2/2 → 2/2 | 0.77 → 0.67 | 2/2 → 2/2 |
| lunar_lockout | Eight CPU producers with CUDA | 2 | 82 → 85 | 74 → 79 | 0.77 → 0.77 | 2/2 → 2/2 | 0.77 → 0.77 | 2/2 → 2/2 |
| lunar_lockout | One-word matcher, eight CPU producers and independent seeds | 2 | 82 → 85 | 74 → 81 | 0.77 → 0.74 | 2/2 → 2/2 | 0.77 → 0.74 | 2/2 → 2/2 |
| notsnake | Released CPU-only | 2 | 37 → 34 | 31 → 27 | 0.45 → 0.38 | 2/2 → 2/2 | 0.45 → 0.38 | 2/2 → 2/2 |
| notsnake | Eight CPU producers with CUDA | 2 | 37 → 44 | 31 → 36 | 0.45 → 0.44 | 2/2 → 2/2 | 0.45 → 0.44 | 2/2 → 2/2 |
| notsnake | One-word matcher, eight CPU producers and independent seeds | 2 | 37 → 39 | 31 → 31 | 0.45 → 0.44 | 2/2 → 2/2 | 0.45 → 0.44 | 2/2 → 2/2 |
| dungeon janitor | Released CPU-only | 2 | 48 → 14 | 38 → 4 | 0.82 → 3.43 | 2/2 → 2/2 | 0.82 → 3.43 | 2/2 → 2/2 |
| dungeon janitor | Eight CPU producers with CUDA | 2 | 48 → 48 | 38 → 38 | 0.82 → 0.82 | 2/2 → 2/2 | 0.82 → 0.82 | 2/2 → 2/2 |
| dungeon janitor | One-word matcher, eight CPU producers and independent seeds | 2 | 48 → 48 | 38 → 38 | 0.82 → 0.48 | 2/2 → 2/2 | 0.82 → 0.48 | 2/2 → 2/2 |

The paired counts below compare each configuration with the released CUDA run on the same seed and starting board. Ties include runs where neither configuration displayed four cards together before the cutoff.

| Game | Configuration | Matched seeds | Higher / lower displayed yield | Faster / slower to four together |
|---|---|---:|---:|---:|
| sokoban_basic | Released CPU-only | 2 | 2 / 0 | 2 / 0 |
| sokoban_basic | Eight CPU producers with CUDA | 2 | 1 / 0 | 1 / 1 |
| sokoban_basic | One-word matcher, eight CPU producers and independent seeds | 2 | 1 / 1 | 2 / 0 |
| icecrates | Released CPU-only | 2 | 0 / 2 | 2 / 0 |
| icecrates | Eight CPU producers with CUDA | 2 | 0 / 2 | 2 / 0 |
| icecrates | One-word matcher, eight CPU producers and independent seeds | 2 | 0 / 2 | 2 / 0 |
| atlas shrank | Released CPU-only | 2 | 1 / 1 | 2 / 0 |
| atlas shrank | Eight CPU producers with CUDA | 2 | 2 / 0 | 0 / 2 |
| atlas shrank | One-word matcher, eight CPU producers and independent seeds | 2 | 1 / 1 | 2 / 0 |
| lunar_lockout | Released CPU-only | 2 | 1 / 1 | 1 / 1 |
| lunar_lockout | Eight CPU producers with CUDA | 2 | 2 / 0 | 1 / 1 |
| lunar_lockout | One-word matcher, eight CPU producers and independent seeds | 2 | 2 / 0 | 1 / 1 |
| notsnake | Released CPU-only | 2 | 0 / 2 | 2 / 0 |
| notsnake | Eight CPU producers with CUDA | 2 | 2 / 0 | 1 / 1 |
| notsnake | One-word matcher, eight CPU producers and independent seeds | 2 | 2 / 0 | 1 / 1 |
| dungeon janitor | Released CPU-only | 2 | 0 / 2 | 0 / 2 |
| dungeon janitor | Eight CPU producers with CUDA | 2 | 1 / 1 | 1 / 1 |
| dungeon janitor | One-word matcher, eight CPU producers and independent seeds | 2 | 1 / 1 | 2 / 0 |

0 of 48 runs had an editor starting effort different from the common calibrated starting effort. The simultaneous four-card measure uses the effort shown by the editor in that run.


48 completed packaged runs and 2,001 displayed paths replayed. Each passing quartet has its four displayed boards, solutions and first-appearance times saved in the trial receipt.

The wall clock and renderer monotonic clock were both recorded around 48 measured clicks. The largest elapsed-time difference was 1.0 ms.

The extra receiver identifies every validated candidate by its complete grid. For each producer, the sequence counts candidate messages, different grids, different grids above the starting effort, grids where that producer first crossed the harder threshold, and those first-credited grids that appeared among the cards. The first three counts can include a board seen by both producers. Each harder board has at most one first producer. These diagnostic clicks use an additional observer.

| Game | Configuration | Clicks | CPU messages → different → harder → first → shown | GPU messages → different → harder → first → shown | Shown without a qualifying arrival |
|---|---|---:|---|---|---:|
| Sokoban Basic | Released CPU-only | 2 | 7,457 → 4,558 → 1,913 → 1,913 → 99 | 0 → 0 → 0 → 0 → 0 | 0 |
| Sokoban Basic | Eight CPU producers with CUDA | 2 | 2,923 → 1,583 → 506 → 506 → 72 | 12,282 → 1,763 → 9 → 8 → 0 | 0 |
| Sokoban Basic | Released CUDA | 2 | 3,137 → 1,446 → 421 → 419 → 68 | 12,530 → 1,728 → 6 → 6 → 0 | 0 |
| Sokoban Basic | One-word matcher, eight CPU producers and independent seeds | 2 | 3,566 → 1,660 → 539 → 538 → 69 | 15,035 → 1,925 → 8 → 8 → 0 | 0 |
| IceCrates | Released CPU-only | 2 | 26,586 → 16,185 → 6,452 → 6,452 → 85 | 0 → 0 → 0 → 0 → 0 | 0 |
| IceCrates | Eight CPU producers with CUDA | 2 | 20,807 → 13,202 → 5,588 → 5,455 → 83 | 11,565 → 3,049 → 986 → 441 → 3 | 0 |
| IceCrates | Released CUDA | 2 | 18,978 → 12,164 → 5,131 → 4,972 → 99 | 11,964 → 3,216 → 1,026 → 498 → 5 | 0 |
| IceCrates | One-word matcher, eight CPU producers and independent seeds | 2 | 22,290 → 13,782 → 5,697 → 5,359 → 68 | 13,397 → 8,462 → 2,571 → 1,493 → 19 | 0 |
| Atlas Shrank | Released CPU-only | 2 | 14,037 → 12,873 → 8,676 → 8,676 → 94 | 0 → 0 → 0 → 0 → 0 | 0 |
| Atlas Shrank | Eight CPU producers with CUDA | 2 | 13,285 → 11,556 → 9,568 → 9,563 → 104 | 6,036 → 1,983 → 258 → 256 → 5 | 0 |
| Atlas Shrank | Released CUDA | 2 | 11,095 → 10,004 → 7,290 → 7,289 → 83 | 6,284 → 2,067 → 264 → 262 → 5 | 0 |
| Atlas Shrank | One-word matcher, eight CPU producers and independent seeds | 2 | 13,784 → 12,664 → 8,832 → 8,812 → 102 | 5,927 → 5,740 → 621 → 614 → 9 | 0 |
| Lunar Lockout | Released CPU-only | 2 | 6,732 → 4,224 → 1,545 → 1,545 → 78 | 0 → 0 → 0 → 0 → 0 | 0 |
| Lunar Lockout | Eight CPU producers with CUDA | 2 | 4,632 → 3,186 → 1,131 → 1,098 → 71 | 7,244 → 4,640 → 564 → 515 → 14 | 0 |
| Lunar Lockout | Released CUDA | 2 | 3,803 → 2,745 → 990 → 965 → 65 | 7,301 → 4,682 → 605 → 563 → 17 | 0 |
| Lunar Lockout | One-word matcher, eight CPU producers and independent seeds | 2 | 4,715 → 3,307 → 1,186 → 1,136 → 69 | 7,004 → 5,461 → 730 → 675 → 16 | 0 |
| NotSnake | Released CPU-only | 2 | 359 → 93 → 62 → 62 → 34 | 0 → 0 → 0 → 0 → 0 | 0 |
| NotSnake | Eight CPU producers with CUDA | 2 | 405 → 137 → 91 → 91 → 43 | 39 → 38 → 10 → 10 → 1 | 0 |
| NotSnake | Released CUDA | 2 | 398 → 129 → 88 → 88 → 36 | 47 → 45 → 8 → 8 → 1 | 0 |
| NotSnake | One-word matcher, eight CPU producers and independent seeds | 2 | 402 → 134 → 90 → 90 → 39 | 51 → 48 → 10 → 10 → 0 | 0 |
| Dungeon Janitor | Released CPU-only | 2 | 406 → 77 → 14 → 14 → 14 | 0 → 0 → 0 → 0 → 0 | 0 |
| Dungeon Janitor | Eight CPU producers with CUDA | 2 | 399 → 77 → 14 → 2 → 2 | 35,246 → 253 → 74 → 72 → 46 | 0 |
| Dungeon Janitor | Released CUDA | 2 | 349 → 79 → 15 → 3 → 3 | 35,091 → 272 → 70 → 68 → 45 | 0 |
| Dungeon Janitor | One-word matcher, eight CPU producers and independent seeds | 2 | 397 → 78 → 16 → 4 → 3 | 37,085 → 314 → 92 → 90 → 45 | 0 |

The service counters below include in-flight work during shutdown. GPU discovery attempts may reuse a previous result. A witness is a discovery result sent for difficulty scoring. Repeated candidates from different generation workers can share a discovery or assessment. The queue measurement averages wait per admitted scorer task.

| Game | Configuration | GPU attempts | Actual device discovery requests | Witnesses sent for scoring | Solved assessments | Mean scorer queue ms | Checked discovery kernel receipts | Peak concurrent GPU requests |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | Eight CPU producers with CUDA | 80,600 | 74,664 | 6,282 | 5,517 | 1582 | 181,059,840 | 128 |
| Sokoban Basic | Released CUDA | 79,327 | 72,545 | 6,555 | 5,744 | 1531 | 176,385,920 | 128 |
| Sokoban Basic | One-word matcher, eight CPU producers and independent seeds | 77,474 | 70,582 | 7,271 | 6,540 | 1316 | 171,968,640 | 128 |
| IceCrates | Eight CPU producers with CUDA | 24,816 | 23,809 | 12,167 | 11,119 | 1147 | 99,098,240 | 128 |
| IceCrates | Released CUDA | 26,053 | 24,848 | 12,596 | 11,566 | 1100 | 104,266,240 | 128 |
| IceCrates | One-word matcher, eight CPU producers and independent seeds | 27,916 | 26,320 | 13,856 | 12,838 | 1023 | 105,068,160 | 128 |
| Atlas Shrank | Eight CPU producers with CUDA | 11,599 | 11,316 | 7,058 | 5,999 | 2164 | 25,149,440 | 128 |
| Atlas Shrank | Released CUDA | 12,187 | 11,886 | 7,313 | 6,253 | 2069 | 26,870,400 | 128 |
| Atlas Shrank | One-word matcher, eight CPU producers and independent seeds | 11,232 | 11,005 | 6,963 | 5,911 | 2205 | 24,500,480 | 128 |
| Lunar Lockout | Eight CPU producers with CUDA | 57,486 | 52,812 | 7,560 | 6,958 | 1174 | 288,307,840 | 128 |
| Lunar Lockout | Released CUDA | 57,869 | 53,424 | 7,768 | 7,002 | 1122 | 291,795,840 | 128 |
| Lunar Lockout | One-word matcher, eight CPU producers and independent seeds | 57,863 | 53,122 | 7,421 | 6,729 | 1193 | 290,892,800 | 128 |
| NotSnake | Eight CPU producers with CUDA | 99,054 | 58,939 | 38 | 38 | 0 | 338,159,360 | 128 |
| NotSnake | Released CUDA | 99,354 | 59,116 | 47 | 47 | 0 | 339,088,640 | 128 |
| NotSnake | One-word matcher, eight CPU producers and independent seeds | 102,198 | 61,012 | 48 | 48 | 0 | 349,800,960 | 128 |
| Dungeon Janitor | Eight CPU producers with CUDA | 55,429 | 9,146 | 7,287 | 6,995 | 929 | 171,347,200 | 128 |
| Dungeon Janitor | Released CUDA | 56,944 | 10,103 | 7,277 | 6,992 | 930 | 187,416,320 | 128 |
| Dungeon Janitor | One-word matcher, eight CPU producers and independent seeds | 61,530 | 10,425 | 7,401 | 7,293 | 876 | 187,899,520 | 128 |

In addition to displayed solutions, the original engine replayed 315 native paths sampled at their first harder-board arrivals.

The shipped shared CUDA service reported up to 128 query slots per pool, 16 parents per query and 128 concurrent device queries. It recorded 1,725,016 dispatches across the hybrid clicks, 43.73 GiB of metadata readback and 0 bytes of ordinary successor readback. The greedy discovery and ordered breadth-first search paths use the same GPU owner.

With the PowerShell study path and deadline set as below, this reproduces the completed arm rotation in a separate directory.

```powershell
node "$study/run-night.cjs" $until --fresh-display pathFlow1 verification2 --funnel released8 cpu8 eight8 wordEightSeed8
```

## Matched forward breadth-first search at 256 expansions

These independent boards came from saved, validated Generate suggestions on the same first authored level of each game. All six modes search exactly the same boards under the same compiled game, deterministic breadth-first search and a limit of 256 expansions per board. Both caps fit the device’s 4,096 states even with five newly discovered successors per expansion. Setup is warm, and CPU and GPU both include their per-board input conversion and service transport. Verification runs after timing. Each column gives median milliseconds for the whole board set across six rotated observations. The two split modes divide independent boards equally between CPU and GPU and swap each board’s assignment every round. They wait for all boards in each group to finish.

| Game | Boards | CPU 1 | CPU 8 | GPU 1 | GPU 8 | 4 CPU + 4 GPU | 8 CPU + 8 GPU | Status or expansion discrepancies | Original-engine solution replays |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | 16 | 31.4 | 6.9 | 417.4 | 64.8 | 59.4 | 32.9 | 0 | 0 |
| IceCrates | 16 | 42.1 | 10.4 | 570.0 | 162.1 | 119.3 | 84.5 | 0 | 576 |
| Atlas Shrank | — | — | — | — | — | — | — | Unsupported by the device compiler | — |
| Lunar Lockout | 16 | 41.0 | 8.8 | 508.0 | 92.8 | 81.1 | 47.2 | 0 | 0 |
| NotSnake | 16 | 37.9 | 8.2 | 423.5 | 70.3 | 62.1 | 35.3 | 0 | 0 |
| Dungeon Janitor | — | — | — | — | — | — | — | Unsupported by the device compiler | — |

Per-board status, expansion count and solution length are checked against the first native width-one result. The GPU search must return hardware receipts with zero CPU expansions and zero CPU fallback. A timing result with a discrepancy does not establish equal work. These are service timings for one forward search stage. The Generate-button comparisons include transformations, scoring, validation and card ranking.

From this checkout, these two commands collect the board set and run the fixed-work comparison. The examples below use the study directory and deadline variables from the reproduction section.

```powershell
node "$study/run-night.cjs" $until --fresh-display pathFlow1 pathFlow1 --funnel released8 cpu8 eight8 wordEightSeed8
node "$study/run-night.cjs" $until --repeat-fixed forwardVerify1 256
```

## Matched forward breadth-first search at 768 expansions

These independent boards came from saved, validated Generate suggestions on the same first authored level of each game. All six modes search exactly the same boards under the same compiled game, deterministic breadth-first search and a limit of 768 expansions per board. Both caps fit the device’s 4,096 states even with five newly discovered successors per expansion. Setup is warm, and CPU and GPU both include their per-board input conversion and service transport. Verification runs after timing. Each column gives median milliseconds for the whole board set across six rotated observations. The two split modes divide independent boards equally between CPU and GPU and swap each board’s assignment every round. They wait for all boards in each group to finish.

| Game | Boards | CPU 1 | CPU 8 | GPU 1 | GPU 8 | 4 CPU + 4 GPU | 8 CPU + 8 GPU | Status or expansion discrepancies | Original-engine solution replays |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | 16 | 81.8 | 17.7 | 1141.9 | 182.8 | 169.9 | 92.1 | 0 | 180 |
| IceCrates | 16 | 42.5 | 9.8 | 568.8 | 161.9 | 119.7 | 84.7 | 0 | 576 |
| Atlas Shrank | — | — | — | — | — | — | — | Unsupported by the device compiler | — |
| Lunar Lockout | 16 | 116.3 | 21.4 | 1513.3 | 269.1 | 236.7 | 134.5 | 0 | 0 |
| NotSnake | 16 | 108.4 | 20.0 | 1255.1 | 203.3 | 180.9 | 102.6 | 0 | 0 |
| Dungeon Janitor | — | — | — | — | — | — | — | Unsupported by the device compiler | — |

Per-board status, expansion count and solution length are checked against the first native width-one result. The GPU search must return hardware receipts with zero CPU expansions and zero CPU fallback. A timing result with a discrepancy does not establish equal work. These are service timings for one forward search stage. The Generate-button comparisons include transformations, scoring, validation and card ranking.

From this checkout, these two commands collect the board set and run the fixed-work comparison. The examples below use the study directory and deadline variables from the reproduction section.

```powershell
node "$study/run-night.cjs" $until --fresh-display pathFlow1 pathFlow1 --funnel released8 cpu8 eight8 wordEightSeed8
node "$study/run-night.cjs" $until --repeat-fixed forwardVerify1 768
```

## Optional GPU work alongside an unrestricted CPU queue

Eight native workers continuously take the next unfinished board in both arms. In the assisted arm the GPU also starts up to eight boards from the back of the queue. A native worker can still take any of those boards. The first valid answer wins and a CPU win cancels a GPU copy. Each pair uses the same 16 boards in the same order. Six rotations alternate which arm runs first. Ready time ends at the last answer. Drain time includes outstanding CPU work and cancellation acknowledgements. All latencies below are medians in milliseconds.

| Game | Expansion cap | CPU ready | Assisted ready | Assisted drain | Assisted faster / six | GPU-first / boards | Cancelled GPU queries | Replayed paths |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | 256 | 6.5 | 7.3 | 7.8 | 2 / 6 | 0 / 96 | 48 | 0 |
| IceCrates | 256 | 8.5 | 9.2 | 9.5 | 2 / 6 | 0 / 96 | 48 | 192 |
| Lunar Lockout | 256 | 8.6 | 8.2 | 8.6 | 4 / 6 | 0 / 96 | 48 | 0 |
| NotSnake | 256 | 7.3 | 7.4 | 7.7 | 2 / 6 | 0 / 96 | 48 | 0 |
| Sokoban Basic | 768 | 16.6 | 15.3 | 15.8 | 3 / 6 | 0 / 96 | 48 | 60 |
| IceCrates | 768 | 8.4 | 9.0 | 9.8 | 2 / 6 | 0 / 96 | 48 | 192 |
| Lunar Lockout | 768 | 17.9 | 22.7 | 23.3 | 1 / 6 | 0 / 96 | 48 | 0 |
| NotSnake | 768 | 19.9 | 20.9 | 21.6 | 2 / 6 | 0 / 96 | 48 | 0 |

All completed native and GPU answers, including losing copies, matched the saved single-worker status, expansion count and solution length for the same board. Every completed solution was independently replayed after timing. The paired study omitted Atlas Shrank (command other than win/again) and Dungeon Janitor (random rule group) because the shipped exact GPU compiler declined those rules. Both games participated in the ordinary Generate comparisons.

To measure the same inputs again under the exclusive supervisor, run `node "$study/run-night.cjs" $until --repeat-queue portfolioVerify1`. Then use `node "$study/windows-report.cjs" --queue portfolioVerify1` for the new tables.

### Filling all 32 exact GPU query slots

The larger cohort uses 48 distinct previously validated boards per game, 768 expansions per board, and all 32 query slots exposed by the shipped exact scoring wrapper. Six rotated trials compare the continuously refilling CPU queue, the continuously refilling GPU queue and both together. In the combined arm the CPU scans from the front and the GPU from the back. Either may finish any board. A separate single-worker native pass supplied the reference for all 48. Service statistics were sampled outside the timed interval.

| Game | Solved within cap / 48 | CPU 8 ready ms | GPU 32 ready ms | Both ready / drained ms | Both faster / six | GPU first in both / 288 | Native service peak active GPU queries | Replayed paths |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | 7 / 48 | 39.6 | 192.2 | 45.1 / 45.5 | 1 / 6 | 0 / 288 | 32 | 133 |
| IceCrates | 48 / 48 | 16.5 | 135.4 | 19.2 / 20.3 | 1 / 6 | 0 / 288 | 32 | 912 |
| Lunar Lockout | 0 / 48 | 52.9 | 298.4 | 59.4 / 59.7 | 2 / 6 | 0 / 288 | 32 | 0 |
| NotSnake | 0 / 48 | 50.7 | 213.4 | 56.3 / 56.6 | 1 / 6 | 0 / 288 | 32 | 0 |

## What happened to the eight native producers when CUDA was added?

Both arms used eight native producers. Each game had eight matched 24-second assignments. Native requests are calls issued by CPU producers. Native request latency is measured around the worker request and response, excluding grid conversion and the subsequent original-engine validation. The mean is summed worker time divided by completed operations. Request mixtures can change during generation. The scorer column counts separate native operations completed for GPU candidates.

| Game | Native requests, CPU → hybrid | Native round trip in ms, CPU → hybrid | Additional scorer completions | Different harder boards before ranking, CPU → hybrid |
|---|---:|---:|---:|---:|
| Sokoban Basic | 591,221 → 137,049 | 2.15 → 7.67 | 32,907 | 18,307 → 5,833 |
| IceCrates | 201,650 → 135,580 | 6.98 → 10.14 | 31,105 | 34,396 → 25,460 |
| Atlas Shrank | 65,980 → 40,425 | 21.97 → 36.05 | 11,574 | 31,010 → 20,445 |
| Lunar Lockout | 58,578 → 42,394 | 23.27 → 32.22 | 46,852 | 6,854 → 6,865 |
| NotSnake | 2,989 → 3,495 | 125.50 → 146.45 | 285 | 526 → 741 |
| Dungeon Janitor | 4,652 → 4,579 | 232.21 → 234.06 | 31,362 | 59 → 452 |

## Can early discoveries identify the better portfolio?

This retrospective check uses the two controls that both had eight native producers. At each observation time, the hybrid’s own early arrivals predict CPU-only if CPU workers first supplied at least eight different harder boards per elapsed second and at least eight times as many as the GPU. Otherwise the prediction is hybrid. The observed winner is whichever continuously running control produced more additional distinct harder boards after the observation, through second 24. This compares predictions with observed controls. A real switch changes the search trajectory and was tested separately in the allocation preview.

| Game | Seeds | Better remaining yield predicted / tied at 1 s | Predicted / tied at 2 s | Predicted / tied at 5 s |
|---|---:|---:|---:|---:|
| Sokoban Basic | 8 | 4 / 0 | 4 / 0 | 3 / 0 |
| IceCrates | 8 | 5 / 0 | 4 / 0 | 5 / 0 |
| Atlas Shrank | 8 | 2 / 1 | 2 / 1 | 2 / 2 |
| Lunar Lockout | 8 | 4 / 0 | 3 / 0 | 4 / 0 |
| NotSnake | 8 | 0 / 1 | 1 / 0 | 6 / 0 |
| Dungeon Janitor | 8 | 8 / 0 | 8 / 0 | 8 / 0 |

## CPU, CUDA and independent GPU seeds

Each cell shows mean distinct harder boards per 24-second Generate run / mean seconds to four structurally different harder boards. Only assignments with all eight configurations finished are included. Released CUDA uses both identical stock observations for each seed. A missed fourth counts as 24 seconds. These timings end at backend candidate delivery.

| Game | Matched seeds | Released CPU-only | Released CUDA | Independent GPU seeds | Ten-second GPU pause |
|---|---:|---:|---:|---:|---:|
| sokoban_basic | 8 | 2288.4 / 0.15 | 734.9 / 0.24 | 805.5 / 0.22 | 1369.5 / 0.24 |
| icecrates | 8 | 4299.5 / 1.14 | 3158.6 / 1.60 | 3336.5 / 1.47 | 3527.9 / 1.46 |
| atlas shrank | 8 | 3876.3 / 3.78 | 2305.7 / 4.27 | 2715.6 / 4.32 | 2979.6 / 4.40 |
| lunar_lockout | 8 | 856.8 / 0.41 | 795.1 / 0.55 | 816.4 / 0.58 | 809.3 / 0.56 |
| notsnake | 8 | 65.8 / 0.08 | 73.9 / 0.17 | 78.1 / 0.16 | 59.6 / 0.17 |
| dungeon janitor | 8 | 7.4 / 1.17 | 44.5 / 0.24 | 51.4 / 0.16 | 41.1 / 0.24 |

### Starting levels and the GPU pause

Authored level numbers are one-based. The pause count shows how many times the policy stopped admitting new GPU work across the matched runs on that level.

| Game | Level | Matched seeds | Released CPU-only | Released CUDA | Ten-second GPU pause | Pauses |
|---|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 1 | 4 | 2361.0 / 0.08 | 337.8 / 0.24 | 1690.8 / 0.23 | 12 |
| sokoban_basic | 2 | 4 | 2215.8 / 0.21 | 1132.1 / 0.24 | 1048.3 / 0.25 | 0 |
| icecrates | 2 | 2 | 5845.5 / 0.16 | 4616.5 / 0.46 | 5432.0 / 0.50 | 4 |
| icecrates | 4 | 2 | 9962.0 / 0.07 | 6912.8 / 0.35 | 7606.0 / 0.36 | 0 |
| icecrates | 6 | 2 | 1357.0 / 0.34 | 1081.3 / 0.64 | 1039.5 / 0.67 | 6 |
| icecrates | 8 | 2 | 33.5 / 3.98 | 23.8 / 4.94 | 34.0 / 4.31 | 0 |
| atlas shrank | 2 | 2 | 15361.5 / 0.06 | 9090.3 / 0.28 | 11785.0 / 0.29 | 4 |
| atlas shrank | 5 | 2 | 70.0 / 3.06 | 60.3 / 3.74 | 66.0 / 3.73 | 0 |
| atlas shrank | 6 | 2 | 56.0 / 2.71 | 56.8 / 3.41 | 53.5 / 3.56 | 0 |
| atlas shrank | 7 | 2 | 17.5 / 9.28 | 15.5 / 9.67 | 14.0 / 10.01 | 0 |
| lunar_lockout | 2 | 3 | 1380.7 / 0.28 | 1435.8 / 0.27 | 1400.3 / 0.29 | 0 |
| lunar_lockout | 4 | 3 | 816.0 / 0.42 | 619.3 / 0.63 | 675.7 / 0.66 | 6 |
| lunar_lockout | 6 | 2 | 132.0 / 0.58 | 97.5 / 0.86 | 123.0 / 0.82 | 4 |
| notsnake | 1 | 8 | 65.8 / 0.08 | 73.9 / 0.17 | 59.6 / 0.17 | 11 |
| dungeon janitor | 3 | 8 | 7.4 / 1.17 | 44.5 / 0.24 | 41.1 / 0.24 | 0 |

## What independent GPU seeds change

The ordinary eight-worker Generate click creates 512 GPU contexts. The release assigned 71 different starting seeds and the preview assigned 512. The repeat percentage counts candidate messages whose board had already arrived from a different renderer worker than the first one to supply it. The last column credits the first worker to find each harder board.

| Game | Seeds | All candidate messages, release → preview | Different boards, release → preview | Repeat from another worker, release → preview | Harder boards first supplied by GPU, release → preview |
|---|---:|---:|---:|---:|---:|
| sokoban_basic | 8 | 73,733 → 76,670 | 22,170 → 25,338 | 61.7% → 58.5% | 2,206 → 2,541 |
| icecrates | 8 | 111,611 → 103,144 | 59,444 → 64,155 | 44.7% → 35.0% | 2,855 → 6,724 |
| atlas shrank | 8 | 39,844 → 40,236 | 28,282 → 34,479 | 28.7% → 13.8% | 842 → 1,926 |
| lunar_lockout | 8 | 86,885 → 87,040 | 41,995 → 46,454 | 47.9% → 42.5% | 1,668 → 1,917 |
| notsnake | 8 | 2,292 → 2,343 | 1,167 → 1,217 | 48.3% → 46.8% | 62 → 65 |
| dungeon janitor | 8 | 158,388 → 158,024 | 1,310 → 1,341 | 86.5% → 86.6% | 360 → 394 |

## CPU producers crossed with GPU stream counts

Each cell shows mean distinct harder boards per eight-second run / mean seconds to four structurally different boards. All six configurations used the same starting level, seeds and time budget within each comparison.

| Game | Native CPU producers | Paired seeds | CPU only | 32 GPU streams | 512 GPU streams |
|---|---:|---:|---:|---:|---:|
| sokoban_basic | 7 | 2 | 512.0 / 0.06 | 158.5 / 0.10 | 126.5 / 0.17 |
| sokoban_basic | 8 | 2 | 491.0 / 0.06 | 149.0 / 0.09 | 192.0 / 0.15 |
| dungeon janitor | 7 | 2 | 5.0 / 6.26 | 9.5 / 0.12 | 24.0 / 0.23 |
| dungeon janitor | 8 | 2 | 7.5 / 2.87 | 9.5 / 0.11 | 37.0 / 0.25 |

## Independent seeds, CPU producers and pattern matching together

All configurations use CUDA. A cell gives mean distinct harder boards in ten seconds / mean seconds to four structurally different harder boards. Stock combines the two identical release measurements. Each row includes only completed nine-way comparisons on the same board and seeds.

| Game | Seeds | Stock | Independent seeds | Eight CPU | Eight CPU + seeds | Word matcher | Word + seeds | Word + eight CPU | All three |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 167.3 / 0.21 | 210.7 / 0.22 | 180.7 / 0.20 | 193.3 / 0.21 | 190.3 / 0.20 | 202.3 / 0.20 | 202.0 / 0.20 | 225.7 / 0.19 |
| icecrates | 3 | 2136.7 / 0.47 | 2494.3 / 0.46 | 2219.7 / 0.44 | 2619.3 / 0.45 | 2215.3 / 0.35 | 2676.0 / 0.34 | 2330.0 / 0.34 | 2787.3 / 0.32 |
| atlas shrank | 3 | 2503.8 / 0.29 | 2562.3 / 0.28 | 2625.7 / 0.31 | 3030.3 / 0.28 | 3416.3 / 0.16 | 3052.0 / 0.17 | 3477.7 / 0.17 | 3578.0 / 0.17 |
| lunar_lockout | 3 | 613.0 / 0.24 | 658.0 / 0.26 | 656.7 / 0.24 | 687.0 / 0.27 | 615.0 / 0.24 | 669.3 / 0.23 | 670.3 / 0.23 | 726.7 / 0.24 |
| notsnake | 3 | 34.7 / 0.16 | 35.0 / 0.13 | 31.0 / 0.15 | 27.3 / 0.15 | 44.3 / 0.15 | 30.0 / 0.14 | 48.7 / 0.13 | 34.3 / 0.12 |
| dungeon janitor | 3 | 28.7 / 0.28 | 42.0 / 0.20 | 34.3 / 0.21 | 49.0 / 0.20 | 27.7 / 0.20 | 41.3 / 0.19 | 32.7 / 0.20 | 41.0 / 0.16 |

## Electron main process during Generate

These dedicated Windows runs profile the packaged main process and renderer together. Synchronous send time covers the call to send one backend message to the renderer. A group counts backend messages observed before the next setImmediate callback. Each profile links to its original V8 samples.

| Game | Configuration | Backend messages | Candidate messages | CPU / GPU candidates | Mean / largest group | Synchronous send time | Largest sampled main-process frame |
|---|---|---:|---:|---:|---:|---:|---|
| sokoban_basic | Released CPU-only | 3,217 | 2,899 | 2,899 / 0 | 1.1 / 4 | 0.053 s | [(runtime) (idle) 0](replications/mainIpc1/packaged-generate-profile/profile-kAR6XM/generate-main.cpuprofile) (24.3%) |
| sokoban_basic | Released CUDA | 6,580 | 6,265 | 1,126 / 5,139 | 3.1 / 29 | 0.104 s | [mis_core.js hasBit 92](replications/mainIpc1/packaged-generate-profile/profile-NmHQJP/generate-main.cpuprofile) (18.6%) |
| sokoban_basic | Independent GPU seeds | 6,594 | 6,280 | 1,249 / 5,031 | 3.0 / 22 | 0.105 s | [mis_core.js hasBit 92](replications/mainIpc1/packaged-generate-profile/profile-XYkYP8/generate-main.cpuprofile) (18.8%) |
| dungeon janitor | Released CPU-only | 318 | 160 | 160 / 0 | 1.0 / 2 | 0.007 s | [(runtime) (idle) 0](replications/mainIpc1/packaged-generate-profile/profile-jrpCmK/generate-main.cpuprofile) (91.8%) |
| dungeon janitor | Released CUDA | 13,856 | 13,540 | 137 / 13,403 | 3.6 / 32 | 0.217 s | [mis_core.js hasBit 92](replications/mainIpc1/packaged-generate-profile/profile-raPXin/generate-main.cpuprofile) (8.8%) |
| dungeon janitor | Independent GPU seeds | 14,172 | 13,858 | 161 / 13,697 | 3.5 / 29 | 0.220 s | [mis_core.js hasBit 92](replications/mainIpc1/packaged-generate-profile/profile-ukg0so/generate-main.cpuprofile) (9.6%) |

## Reusing four-lane scores against both stock controls

| Game | Paired seeds | Stock A / B yield | Candidate yield | Yield above / below both | Median paired change / stock gap | Mean seconds to four, stock → candidate | Faster / slower than both |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 646 / 564 | 528 | 0 / 2 | -14.3% / 13.5% | 0.23 → 0.24 | 0 / 2 |
| dungeon janitor | 3 | 94 / 121 | 114 | 1 / 0 | -1.4% / 24.7% | 0.18 → 0.18 | 0 / 1 |

## Single-object predicates against both stock controls

| Game | Paired seeds | Stock A / B yield | Candidate yield | Yield above / below both | Median paired change / stock gap | Mean seconds to four, stock → candidate | Faster / slower than both |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 396 / 377 | 398 | 1 / 0 | 3.1% / 9.4% | 0.24 → 0.25 | 0 / 0 |
| icecrates | 2 | 4353 / 4426 | 4400 | 1 / 0 | 0.2% / 1.6% | 0.46 → 0.44 | 1 / 1 |
| notsnake | 2 | 49 / 81 | 80 | 1 / 0 | 26.3% / 43.0% | 0.13 → 0.11 | 1 / 0 |
| dungeon janitor | 2 | 61 / 38 | 63 | 1 / 0 | 30.0% / 45.5% | 0.15 → 0.17 | 0 / 0 |

## Renewing the GPU pause while the CPU produces fresh harder boards

| Game | Paired seeds | Stock A / B yield | Candidate yield | Yield above / below both | Median paired change / stock gap | Mean seconds to four, stock → candidate | Faster / slower than both |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 796 / 729 | 4086 | 3 / 0 | 423.8% / 10.4% | 0.26 → 0.28 | 1 / 2 |
| icecrates | 3 | 10852 / 10780 | 12399 | 3 / 0 | 17.0% / 1.2% | 0.43 → 0.43 | 1 / 1 |
| notsnake | 3 | 194 / 158 | 139 | 0 / 2 | -20.9% / 18.6% | 0.16 → 0.18 | 0 / 2 |
| dungeon janitor | 3 | 113 / 102 | 94 | 0 / 1 | -12.9% / 14.3% | 0.27 → 0.30 | 0 / 1 |

A one-second CPU-dominant window can start a pause. Each additional second requires eight harder CPU boards absent from the previous window. CUDA resumes on a quiet window or after ten seconds. The GPU gets a timed wake even when neither producer delivers a candidate.

| Game | Seeds | Pauses started | One-second renewals | Early GPU resumes | Full ten-second pauses |
|---|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 6 | 42 | 0 | 3 |
| icecrates | 3 | 5 | 37 | 0 | 3 |
| notsnake | 3 | 4 | 3 | 3 | 0 |
| dungeon janitor | 3 | 0 | 0 | 0 | 0 |

## Keeping GPU work active on levels with expensive CPU assessments

On the earlier eight-seed holdout, native workers completed 702–756 requests per second on the first Sokoban Basic level, 11–22 on NotSnake and 19–28 on Dungeon Janitor under stock CUDA. That motivated an exploratory threshold of 64 native requests per second summed across the workers on the same level. These fresh seeds compare the otherwise identical renewable pause with and without that threshold. The threshold applies when starting and renewing a pause.

| Game | Paired seeds | Stock A / B yield | Candidate yield | Yield above / below both | Median paired change / stock gap | Mean seconds to four, stock → candidate | Faster / slower than both |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 612 / 603 | 2479 | 3 / 0 | 304.4% / 32.0% | 0.22 → 0.24 | 0 / 2 |
| icecrates | 3 | 7633 / 7619 | 9199 | 3 / 0 | 20.5% / 0.2% | 0.45 → 0.46 | 0 / 2 |
| notsnake | 3 | 147 / 121 | 139 | 1 / 1 | -11.8% / 33.0% | 0.12 → 0.13 | 0 / 1 |
| dungeon janitor | 3 | 109 / 82 | 90 | 1 / 1 | -18.1% / 23.0% | 0.22 → 0.31 | 0 / 2 |

| Game | Seeds | Windows reaching 64 native requests/s | Productive CPU windows below 64/s | Pauses started | Renewals |
|---|---:|---:|---:|---:|---:|
| Sokoban Basic | 3 | 36 | 0 | 6 | 27 |
| IceCrates | 3 | 33 | 0 | 3 | 27 |
| NotSnake | 3 | 5 | 1 | 2 | 2 |
| Dungeon Janitor | 3 | 0 | 0 | 0 | 0 |

## Released CPU-only · eight producers against seven

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 1 | 240 → 280 | 1/1 | 194 → 222 | 0.21 → 0.19 | 1/1 → 1/1 | 1/1 |
| dungeon janitor | 1 | 7 → 7 | 0/1 | 2 → 2 | 1.65 → 1.69 | 1/1 → 1/1 | 0/1 |

## CPU worker-count repeat · eight against seven without CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 1024 → 982 | 0/2 | 832 → 781 | 0.06 → 0.06 | 2/2 → 2/2 | 2/2 |
| dungeon janitor | 2 | 10 → 15 | 1/2 | 3 → 5 | 6.26 → 2.87 | 1/2 → 2/2 | 2/2 |

## CPU worker counts with 32 GPU streams · eight against seven

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 317 → 298 | 1/2 | 230 → 218 | 0.10 → 0.09 | 2/2 → 2/2 | 2/2 |
| dungeon janitor | 2 | 19 → 19 | 1/2 | 8 → 9 | 0.12 → 0.11 | 2/2 → 2/2 | 1/2 |

## CPU worker counts with 512 GPU streams · eight against seven

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 253 → 384 | 2/2 | 179 → 289 | 0.17 → 0.15 | 2/2 → 2/2 | 2/2 |
| dungeon janitor | 2 | 48 → 74 | 2/2 | 33 → 50 | 0.23 → 0.25 | 2/2 → 2/2 | 1/2 |

## Released CPU-only against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 1240 → 3506 | 2/2 | 562 → 2182 | 0.23 → 0.15 | 2/2 → 2/2 | 2/2 |
| icecrates | 2 | 10053 → 13033 | 2/2 | 9472 → 11950 | 0.42 → 0.08 | 2/2 → 2/2 | 2/2 |
| atlas shrank | 2 | 9845 → 10022 | 1/2 | 9387 → 9657 | 1.51 → 1.40 | 2/2 → 2/2 | 2/2 |
| lunar_lockout | 2 | 1792 → 1820 | 1/2 | 1282 → 1419 | 0.33 → 0.31 | 2/2 → 2/2 | 1/2 |
| notsnake | 2 | 129 → 149 | 1/2 | 84 → 108 | 0.14 → 0.07 | 2/2 → 2/2 | 2/2 |
| dungeon janitor | 2 | 99 → 16 | 0/2 | 76 → 6 | 0.31 → 2.48 | 2/2 → 2/2 | 0/2 |

## Independent GPU seeds against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 998 → 1038 | 2/2 | 463 → 450 | 0.25 → 0.33 | 2/2 → 2/2 | 1/2 |
| icecrates | 2 | 5840 → 6435 | 2/2 | 5493 → 6048 | 0.37 → 0.41 | 2/2 → 2/2 | 0/2 |
| atlas shrank | 2 | 4293 → 3637 | 0/2 | 4025 → 3363 | 2.20 → 2.53 | 2/2 → 2/2 | 0/2 |
| lunar_lockout | 2 | 954 → 1011 | 1/2 | 686 → 727 | 0.50 → 0.55 | 2/2 → 2/2 | 1/2 |
| notsnake | 2 | 44 → 54 | 2/2 | 24 → 28 | 0.13 → 0.13 | 2/2 → 2/2 | 1/2 |
| dungeon janitor | 2 | 65 → 89 | 2/2 | 50 → 66 | 0.10 → 0.20 | 2/2 → 2/2 | 0/2 |

## Staggered Auto presets against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 998 → 853 | 0/2 | 463 → 377 | 0.25 → 0.31 | 2/2 → 2/2 | 0/2 |
| icecrates | 2 | 5840 → 6872 | 2/2 | 5493 → 6376 | 0.37 → 0.25 | 2/2 → 2/2 | 2/2 |
| atlas shrank | 2 | 4293 → 3073 | 0/2 | 4025 → 2013 | 2.20 → 2.27 | 2/2 → 2/2 | 1/2 |
| lunar_lockout | 2 | 954 → 957 | 1/2 | 686 → 692 | 0.50 → 0.58 | 2/2 → 2/2 | 1/2 |
| notsnake | 2 | 44 → 63 | 2/2 | 24 → 39 | 0.13 → 0.08 | 2/2 → 2/2 | 2/2 |
| dungeon janitor | 2 | 65 → 95 | 2/2 | 50 → 64 | 0.10 → 0.11 | 2/2 → 2/2 | 1/2 |

## Independent seeds and staggered presets against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 998 → 831 | 0/2 | 463 → 355 | 0.25 → 0.27 | 2/2 → 2/2 | 0/2 |
| icecrates | 2 | 5840 → 6958 | 2/2 | 5493 → 6493 | 0.37 → 0.25 | 2/2 → 2/2 | 2/2 |
| atlas shrank | 2 | 4293 → 5214 | 1/2 | 4025 → 4584 | 2.20 → 2.55 | 2/2 → 2/2 | 1/2 |
| lunar_lockout | 2 | 954 → 1017 | 1/2 | 686 → 731 | 0.50 → 0.52 | 2/2 → 2/2 | 1/2 |
| notsnake | 2 | 44 → 52 | 2/2 | 24 → 29 | 0.13 → 0.09 | 2/2 → 2/2 | 2/2 |
| dungeon janitor | 2 | 65 → 94 | 2/2 | 50 → 74 | 0.10 → 0.11 | 2/2 → 2/2 | 1/2 |

## GPU pacing against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 326 → 299 | 1/2 | 229 → 217 | 0.32 → 0.33 | 2/2 → 2/2 | 1/2 |
| dungeon janitor | 2 | 63 → 51 | 0/2 | 46 → 27 | 0.13 → 0.12 | 2/2 → 2/2 | 2/2 |

## Eight CPU producers with CUDA against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 326 → 332 | 1/2 | 229 → 238 | 0.32 → 0.24 | 2/2 → 2/2 | 2/2 |
| dungeon janitor | 2 | 63 → 65 | 1/2 | 46 → 43 | 0.13 → 0.11 | 2/2 → 2/2 | 2/2 |

## Independent GPU seeds on new seeds with the same base

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 326 → 344 | 2/2 | 229 → 269 | 0.32 → 0.38 | 2/2 → 2/2 | 0/2 |
| dungeon janitor | 2 | 63 → 75 | 1/2 | 46 → 55 | 0.13 → 0.17 | 2/2 → 2/2 | 1/2 |

## Buffered native transport against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 419 → 389 | 1/2 | 295 → 279 | 0.32 → 0.27 | 2/2 → 2/2 | 2/2 |
| dungeon janitor | 2 | 68 → 58 | 1/2 | 44 → 40 | 0.32 → 0.17 | 2/2 → 2/2 | 2/2 |

## Buffered against rebuilt unmodified helper with CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 428 → 389 | 0/2 | 324 → 279 | 0.29 → 0.27 | 2/2 → 2/2 | 1/2 |
| dungeon janitor | 2 | 68 → 58 | 0/2 | 49 → 40 | 0.27 → 0.17 | 2/2 → 2/2 | 2/2 |

## Buffered native transport against released CPU-only

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 1916 → 2113 | 2/2 | 1670 → 1852 | 0.12 → 0.12 | 2/2 → 2/2 | 0/2 |
| dungeon janitor | 2 | 16 → 18 | 1/2 | 5 → 7 | 4.56 → 1.89 | 2/2 → 2/2 | 2/2 |

## Single-cell mask matching against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 294 → 247 | 1/2 | 204 → 173 | 0.32 → 0.36 | 2/2 → 2/2 | 1/2 |
| dungeon janitor | 2 | 43 → 54 | 2/2 | 31 → 40 | 0.22 → 0.21 | 2/2 → 2/2 | 1/2 |

## Single-cell mask matching against released CPU-only

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 1813 → 1812 | 1/2 | 1572 → 1590 | 0.11 → 0.10 | 2/2 → 2/2 | 2/2 |
| dungeon janitor | 2 | 18 → 17 | 0/2 | 8 → 7 | 0.86 → 0.86 | 2/2 → 2/2 | 1/2 |

## GPU pacing shared across one level’s workers

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 294 → 514 | 2/2 | 204 → 384 | 0.32 → 0.31 | 2/2 → 2/2 | 2/2 |
| dungeon janitor | 2 | 43 → 80 | 2/2 | 31 → 57 | 0.22 → 0.31 | 2/2 → 2/2 | 0/2 |

## Native proof reuse against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 390 → 203 | 0/2 | 302 → 153 | 0.34 → 0.37 | 2/2 → 2/2 | 0/2 |
| dungeon janitor | 2 | 86 → 65 | 0/2 | 62 → 48 | 0.24 → 0.25 | 2/2 → 2/2 | 1/2 |

## Native proof reuse against released CPU-only

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 1873 → 1781 | 0/2 | 1624 → 1560 | 0.18 → 0.17 | 2/2 → 2/2 | 1/2 |
| dungeon janitor | 2 | 15 → 15 | 0/2 | 4 → 4 | 2.47 → 2.09 | 2/2 → 2/2 | 1/2 |

## One-word pattern scanning against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 390 → 497 | 2/2 | 302 → 393 | 0.34 → 0.31 | 2/2 → 2/2 | 1/2 |
| dungeon janitor | 2 | 86 → 63 | 0/2 | 62 → 46 | 0.24 → 0.18 | 2/2 → 2/2 | 2/2 |

## One-word pattern scanning against released CPU-only

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 1873 → 1934 | 2/2 | 1624 → 1660 | 0.18 → 0.17 | 2/2 → 2/2 | 2/2 |
| dungeon janitor | 2 | 15 → 16 | 1/2 | 4 → 4 | 2.47 → 2.28 | 2/2 → 2/2 | 2/2 |

## Ten-second GPU pauses against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 361 → 2363 | 2/2 | 274 → 2143 | 0.23 → 0.20 | 2/2 → 2/2 | 1/2 |
| dungeon janitor | 2 | 76 → 67 | 0/2 | 56 → 46 | 0.38 → 0.36 | 2/2 → 2/2 | 1/2 |

## Reuse of completed four-lane scores against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 646 → 528 | 0/3 | 473 → 395 | 0.24 → 0.24 | 3/3 → 3/3 | 1/3 |
| dungeon janitor | 3 | 94 → 114 | 3/3 | 60 → 89 | 0.17 → 0.18 | 3/3 → 3/3 | 1/3 |

## GPU startup ramp against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 462 → 376 | 2/3 | 349 → 263 | 0.24 → 0.15 | 3/3 → 3/3 | 3/3 |
| dungeon janitor | 3 | 114 → 100 | 1/3 | 80 → 65 | 0.27 → 0.21 | 3/3 → 3/3 | 2/3 |

## GPU startup ramp with later pacing against later pacing alone

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 2493 → 1714 | 0/3 | 2148 → 1443 | 0.26 → 0.15 | 3/3 → 3/3 | 3/3 |
| dungeon janitor | 3 | 93 → 99 | 1/3 | 64 → 64 | 0.26 → 0.21 | 3/3 → 3/3 | 3/3 |

## Two CPU-dominant windows against a single window

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 5186 → 4852 | 0/3 | 4730 → 4389 | 0.28 → 0.29 | 3/3 → 3/3 | 2/3 |
| notsnake | 3 | 148 → 170 | 1/3 | 90 → 114 | 0.15 → 0.15 | 3/3 → 3/3 | 2/3 |
| dungeon janitor | 3 | 111 → 104 | 1/3 | 81 → 77 | 0.44 → 0.38 | 3/3 → 3/3 | 3/3 |

## Two CPU-dominant windows against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 821 → 4852 | 3/3 | 640 → 4389 | 0.27 → 0.29 | 3/3 → 3/3 | 0/3 |
| notsnake | 3 | 181 → 170 | 1/3 | 117 → 114 | 0.14 → 0.15 | 3/3 → 3/3 | 1/3 |
| dungeon janitor | 3 | 101 → 104 | 2/3 | 65 → 77 | 0.38 → 0.38 | 3/3 → 3/3 | 1/3 |

## Renewable pauses against sustained two-window confirmation

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 3626 → 4086 | 3/3 | 3215 → 3639 | 0.29 → 0.28 | 3/3 → 3/3 | 3/3 |
| icecrates | 3 | 12090 → 12399 | 3/3 | 11146 → 11434 | 0.43 → 0.43 | 3/3 → 3/3 | 2/3 |
| notsnake | 3 | 141 → 139 | 1/3 | 96 → 89 | 0.18 → 0.18 | 3/3 → 3/3 | 2/3 |
| dungeon janitor | 3 | 123 → 94 | 1/3 | 88 → 68 | 0.24 → 0.30 | 3/3 → 3/3 | 0/3 |

## Renewable pauses against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 796 → 4086 | 3/3 | 605 → 3639 | 0.26 → 0.28 | 3/3 → 3/3 | 1/3 |
| icecrates | 3 | 10852 → 12399 | 3/3 | 10004 → 11434 | 0.44 → 0.43 | 3/3 → 3/3 | 1/3 |
| notsnake | 3 | 194 → 139 | 0/3 | 130 → 89 | 0.17 → 0.18 | 3/3 → 3/3 | 1/3 |
| dungeon janitor | 3 | 113 → 94 | 0/3 | 85 → 68 | 0.25 → 0.30 | 3/3 → 3/3 | 1/3 |

## Native-rate gate against the same pause without a rate gate

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 2340 → 2479 | 2/3 | 2006 → 2149 | 0.24 → 0.24 | 3/3 → 3/3 | 1/3 |
| icecrates | 3 | 9242 → 9199 | 0/3 | 8571 → 8482 | 0.46 → 0.46 | 3/3 → 3/3 | 1/3 |
| notsnake | 3 | 142 → 139 | 2/3 | 89 → 88 | 0.13 → 0.13 | 3/3 → 3/3 | 1/3 |
| dungeon janitor | 3 | 113 → 90 | 1/3 | 81 → 59 | 0.30 → 0.31 | 3/3 → 3/3 | 1/3 |

## Native-rate gate against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 612 → 2479 | 3/3 | 464 → 2149 | 0.23 → 0.24 | 3/3 → 3/3 | 1/3 |
| icecrates | 3 | 7633 → 9199 | 3/3 | 7030 → 8482 | 0.44 → 0.46 | 3/3 → 3/3 | 1/3 |
| notsnake | 3 | 147 → 139 | 1/3 | 93 → 88 | 0.12 → 0.13 | 3/3 → 3/3 | 0/3 |
| dungeon janitor | 3 | 109 → 90 | 1/3 | 75 → 59 | 0.22 → 0.31 | 3/3 → 3/3 | 0/3 |

## Reuse of starting-board matches against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 575 → 624 | 2/3 | 415 → 465 | 0.27 → 0.25 | 3/3 → 3/3 | 2/3 |
| notsnake | 3 | 86 → 77 | 0/3 | 49 → 44 | 0.15 → 0.15 | 3/3 → 3/3 | 1/3 |
| dungeon janitor | 3 | 78 → 87 | 1/3 | 51 → 61 | 0.16 → 0.19 | 3/3 → 3/3 | 1/3 |

## Reuse of starting-board matches against released CPU-only

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 3 | 2886 → 2803 | 1/3 | 2507 → 2455 | 0.10 → 0.10 | 3/3 → 3/3 | 2/3 |
| notsnake | 3 | 70 → 69 | 1/3 | 44 → 44 | 0.07 → 0.07 | 3/3 → 3/3 | 2/3 |
| dungeon janitor | 3 | 22 → 22 | 0/3 | 7 → 7 | 1.19 → 1.17 | 3/3 → 3/3 | 3/3 |

## Single-object predicate against released CUDA

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 396 → 398 | 1/2 | 291 → 296 | 0.26 → 0.25 | 2/2 → 2/2 | 1/2 |
| icecrates | 2 | 4353 → 4400 | 2/2 | 4021 → 4036 | 0.46 → 0.44 | 2/2 → 2/2 | 1/2 |
| notsnake | 2 | 49 → 80 | 2/2 | 27 → 48 | 0.14 → 0.11 | 2/2 → 2/2 | 2/2 |
| dungeon janitor | 2 | 61 → 63 | 1/2 | 39 → 46 | 0.18 → 0.17 | 2/2 → 2/2 | 2/2 |

## Single-object predicate against one-word pattern scanning

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 2 | 378 → 398 | 2/2 | 287 → 296 | 0.25 → 0.25 | 2/2 → 2/2 | 0/2 |
| icecrates | 2 | 4608 → 4400 | 0/2 | 4235 → 4036 | 0.32 → 0.44 | 2/2 → 2/2 | 0/2 |
| notsnake | 2 | 53 → 80 | 2/2 | 32 → 48 | 0.11 → 0.11 | 2/2 → 2/2 | 1/2 |
| dungeon janitor | 2 | 47 → 63 | 2/2 | 33 → 46 | 0.13 → 0.17 | 2/2 → 2/2 | 0/2 |

## Matched holdout · repeated identical release against itself

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 8 | 5774 → 5985 | 4/8 | 2811 → 2818 | 0.25 → 0.23 | 8/8 → 8/8 | 7/8 |
| icecrates | 8 | 26555 → 23982 | 2/8 | 24750 → 22339 | 1.48 → 1.71 | 8/8 → 8/8 | 1/8 |
| atlas shrank | 8 | 21196 → 15695 | 3/8 | 20155 → 14347 | 4.26 → 4.29 | 8/8 → 8/8 | 3/8 |
| lunar_lockout | 8 | 6185 → 6536 | 5/8 | 4547 → 4824 | 0.56 → 0.55 | 8/8 → 8/8 | 3/8 |
| notsnake | 8 | 626 → 556 | 3/8 | 438 → 378 | 0.16 → 0.17 | 8/8 → 8/8 | 4/8 |
| dungeon janitor | 8 | 378 → 334 | 2/8 | 267 → 240 | 0.27 → 0.22 | 8/8 → 8/8 | 5/8 |

## Matched holdout · CUDA against CPU-only with eight native producers in both runs

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 8 | 18307 → 5833 | 0/8 | 11053 → 2703 | 0.15 → 0.22 | 8/8 → 8/8 | 2/8 |
| icecrates | 8 | 34396 → 25460 | 0/8 | 31577 → 23731 | 1.14 → 1.40 | 8/8 → 8/8 | 1/8 |
| atlas shrank | 8 | 31010 → 20445 | 2/8 | 30095 → 19356 | 3.78 → 4.53 | 8/8 → 8/8 | 0/8 |
| lunar_lockout | 8 | 6854 → 6865 | 3/8 | 5417 → 5080 | 0.41 → 0.50 | 8/8 → 8/8 | 1/8 |
| notsnake | 8 | 526 → 741 | 6/8 | 370 → 521 | 0.08 → 0.14 | 8/8 → 8/8 | 0/8 |
| dungeon janitor | 8 | 59 → 452 | 8/8 | 19 → 326 | 1.17 → 0.24 | 8/8 → 8/8 | 7/8 |

## Matched holdout · one-word pattern scanning against released CPU-only

| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 8 | 18307 → 18061 | 1/8 | 11053 → 10860 | 0.15 → 0.15 | 8/8 → 8/8 | 4/8 |
| icecrates | 8 | 34396 → 33351 | 6/8 | 31577 → 30301 | 1.14 → 0.94 | 8/8 → 8/8 | 6/8 |
| atlas shrank | 8 | 31010 → 22909 | 4/8 | 30095 → 20876 | 3.78 → 4.02 | 8/8 → 8/8 | 4/8 |
| lunar_lockout | 8 | 6854 → 6989 | 6/8 | 5417 → 5529 | 0.41 → 0.42 | 8/8 → 8/8 | 4/8 |
| notsnake | 8 | 526 → 412 | 3/8 | 370 → 282 | 0.08 → 0.08 | 8/8 → 8/8 | 5/8 |
| dungeon janitor | 8 | 59 → 56 | 0/8 | 19 → 16 | 1.17 → 1.30 | 8/8 → 8/8 | 3/8 |

## Six-game holdout · ten-second GPU pauses with a fresh observation between pauses

Both stock runs use identical released code. Each assignment matches all eight renderer seeds, authored base, difficulty threshold and time budget. The above/below counts show how often the candidate lies beyond both stock observations. Paired percentage change uses the mean stock yield on each seed. The stock gap is the absolute difference between the two stock runs divided by their mean. Both medians omit seeds with zero stock yield.

| Game | Paired seeds | Stock A / B yield | Candidate yield | Yield above / below both | Median paired change / stock gap | Mean seconds to four, stock → candidate | Faster / slower than both |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 8 | 5774 / 5985 | 10956 | 4 / 2 | 179.0% / 5.6% | 0.24 → 0.24 | 2 / 1 |
| icecrates | 8 | 26555 / 23982 | 28223 | 6 / 1 | 15.7% / 5.3% | 1.60 → 1.46 | 1 / 4 |
| atlas shrank | 8 | 21196 / 15695 | 23837 | 2 / 0 | -0.8% / 24.5% | 4.27 → 4.40 | 0 / 1 |
| lunar_lockout | 8 | 6185 / 6536 | 6474 | 5 / 1 | 7.3% / 2.3% | 0.55 → 0.56 | 1 / 3 |
| notsnake | 8 | 626 / 556 | 477 | 0 / 5 | -21.1% / 26.1% | 0.17 → 0.17 | 4 / 2 |
| dungeon janitor | 8 | 378 / 334 | 329 | 3 / 4 | -9.2% / 18.9% | 0.24 → 0.24 | 2 / 5 |

## Six-game holdout · isolated independent seeds

Both stock runs use identical released code. Each assignment matches all eight renderer seeds, authored base, difficulty threshold and time budget. The above/below counts show how often the candidate lies beyond both stock observations. Paired percentage change uses the mean stock yield on each seed. The stock gap is the absolute difference between the two stock runs divided by their mean. Both medians omit seeds with zero stock yield.

| Game | Paired seeds | Stock A / B yield | Candidate yield | Yield above / below both | Median paired change / stock gap | Mean seconds to four, stock → candidate | Faster / slower than both |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 8 | 5774 / 5985 | 6444 | 5 / 2 | 6.9% / 5.6% | 0.24 → 0.22 | 2 / 2 |
| icecrates | 8 | 26555 / 23982 | 26692 | 6 / 0 | 13.7% / 5.3% | 1.60 → 1.47 | 2 / 2 |
| atlas shrank | 8 | 21196 / 15695 | 21725 | 3 / 1 | 1.5% / 24.5% | 4.27 → 4.32 | 2 / 4 |
| lunar_lockout | 8 | 6185 / 6536 | 6531 | 4 / 2 | 2.5% / 2.3% | 0.55 → 0.58 | 2 / 4 |
| notsnake | 8 | 626 / 556 | 625 | 4 / 1 | 4.8% / 26.1% | 0.17 → 0.16 | 5 / 2 |
| dungeon janitor | 8 | 378 / 334 | 411 | 4 / 1 | 19.9% / 18.9% | 0.24 → 0.16 | 4 / 2 |

## Six-game holdout · eighth native producer with CUDA

Both stock runs use identical released code. Each assignment matches all eight renderer seeds, authored base, difficulty threshold and time budget. The above/below counts show how often the candidate lies beyond both stock observations. Paired percentage change uses the mean stock yield on each seed. The stock gap is the absolute difference between the two stock runs divided by their mean. Both medians omit seeds with zero stock yield.

| Game | Paired seeds | Stock A / B yield | Candidate yield | Yield above / below both | Median paired change / stock gap | Mean seconds to four, stock → candidate | Faster / slower than both |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 8 | 5774 / 5985 | 5833 | 3 / 3 | -0.7% / 5.6% | 0.24 → 0.22 | 4 / 1 |
| icecrates | 8 | 26555 / 23982 | 25460 | 4 / 1 | 9.5% / 5.3% | 1.60 → 1.40 | 3 / 2 |
| atlas shrank | 8 | 21196 / 15695 | 20445 | 3 / 2 | 2.0% / 24.5% | 4.27 → 4.53 | 1 / 5 |
| lunar_lockout | 8 | 6185 / 6536 | 6865 | 7 / 0 | 8.0% / 2.3% | 0.55 → 0.50 | 4 / 2 |
| notsnake | 8 | 626 / 556 | 741 | 6 / 0 | 24.0% / 26.1% | 0.17 → 0.14 | 4 / 2 |
| dungeon janitor | 8 | 378 / 334 | 452 | 4 / 1 | 11.4% / 18.9% | 0.24 → 0.24 | 3 / 2 |

## Six-game holdout · CPU-only against CUDA

Both stock runs use identical released code. Each assignment matches all eight renderer seeds, authored base, difficulty threshold and time budget. The above/below counts show how often the candidate lies beyond both stock observations. Paired percentage change uses the mean stock yield on each seed. The stock gap is the absolute difference between the two stock runs divided by their mean. Both medians omit seeds with zero stock yield.

| Game | Paired seeds | Stock A / B yield | Candidate yield | Yield above / below both | Median paired change / stock gap | Mean seconds to four, stock → candidate | Faster / slower than both |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 8 | 5774 / 5985 | 18307 | 8 / 0 | 321.4% / 5.6% | 0.24 → 0.15 | 6 / 1 |
| icecrates | 8 | 26555 / 23982 | 34396 | 8 / 0 | 28.9% / 5.3% | 1.60 → 1.14 | 7 / 0 |
| atlas shrank | 8 | 21196 / 15695 | 31010 | 5 / 0 | 13.2% / 24.5% | 4.27 → 3.78 | 6 / 0 |
| lunar_lockout | 8 | 6185 / 6536 | 6854 | 5 / 2 | 25.9% / 2.3% | 0.55 → 0.41 | 7 / 1 |
| notsnake | 8 | 626 / 556 | 526 | 2 / 5 | -23.1% / 26.1% | 0.17 → 0.08 | 8 / 0 |
| dungeon janitor | 8 | 378 / 334 | 59 | 0 / 8 | -82.9% / 18.9% | 0.24 → 1.17 | 1 / 7 |

## Six-game holdout · one-word pattern scanning with CUDA

Both stock runs use identical released code. Each assignment matches all eight renderer seeds, authored base, difficulty threshold and time budget. The above/below counts show how often the candidate lies beyond both stock observations. Paired percentage change uses the mean stock yield on each seed. The stock gap is the absolute difference between the two stock runs divided by their mean. Both medians omit seeds with zero stock yield.

| Game | Paired seeds | Stock A / B yield | Candidate yield | Yield above / below both | Median paired change / stock gap | Mean seconds to four, stock → candidate | Faster / slower than both |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 8 | 5774 / 5985 | 8283 | 8 / 0 | 20.7% / 5.6% | 0.24 → 0.23 | 3 / 3 |
| icecrates | 8 | 26555 / 23982 | 26364 | 5 / 0 | 6.3% / 5.3% | 1.60 → 1.27 | 7 / 0 |
| atlas shrank | 8 | 21196 / 15695 | 21854 | 3 / 3 | -4.5% / 24.5% | 4.27 → 4.49 | 3 / 2 |
| lunar_lockout | 8 | 6185 / 6536 | 6780 | 6 / 1 | 6.2% / 2.3% | 0.55 → 0.56 | 2 / 3 |
| notsnake | 8 | 626 / 556 | 580 | 3 / 3 | -1.7% / 26.1% | 0.17 → 0.15 | 4 / 0 |
| dungeon janitor | 8 | 378 / 334 | 334 | 2 / 4 | -12.0% / 18.9% | 0.24 → 0.22 | 3 / 0 |

## Six-game holdout · one-word pattern scanning, CPU-only against released CUDA

Both stock runs use identical released code. Each assignment matches all eight renderer seeds, authored base, difficulty threshold and time budget. The above/below counts show how often the candidate lies beyond both stock observations. Paired percentage change uses the mean stock yield on each seed. The stock gap is the absolute difference between the two stock runs divided by their mean. Both medians omit seeds with zero stock yield.

| Game | Paired seeds | Stock A / B yield | Candidate yield | Yield above / below both | Median paired change / stock gap | Mean seconds to four, stock → candidate | Faster / slower than both |
|---|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic | 8 | 5774 / 5985 | 18061 | 8 / 0 | 306.5% / 5.6% | 0.24 → 0.15 | 6 / 2 |
| icecrates | 8 | 26555 / 23982 | 33351 | 8 / 0 | 33.0% / 5.3% | 1.60 → 0.94 | 8 / 0 |
| atlas shrank | 8 | 21196 / 15695 | 22909 | 7 / 0 | 22.7% / 24.5% | 4.27 → 4.02 | 4 / 1 |
| lunar_lockout | 8 | 6185 / 6536 | 6989 | 5 / 2 | 28.4% / 2.3% | 0.55 → 0.42 | 7 / 1 |
| notsnake | 8 | 626 / 556 | 412 | 1 / 6 | -24.6% / 26.1% | 0.17 → 0.08 | 8 / 0 |
| dungeon janitor | 8 | 378 / 334 | 56 | 0 / 8 | -82.9% / 18.9% | 0.24 → 1.30 | 1 / 7 |

## Suggestions shown by packaged MIS95

Each 10-second run launches the Windows executable with a fresh workspace profile, selects the authored level, and presses its actual Generate button. A DOM observer records the first appearance of each solved suggestion. The native window is hidden after loading. Timings end at the card’s DOM update. The observer retains the displayed path for independent original-engine replay after MIS95 closes.

| Game | Round | Configuration | Distinct displayed | Harder displayed | Seconds to four different harder cards | Replayed |
|---|---:|---|---:|---:|---:|---:|
| sokoban_basic | 1 | cpu8 | 46 | 43 | 0.36 | 46 |
| sokoban_basic | 1 | released8 | 37 | 32 | 0.69 | 37 |
| sokoban_basic | 1 | seedControl8 | 27 | 22 | 0.61 | 27 |
| sokoban_basic | 2 | cpu8 | 39 | 39 | 0.37 | 39 |
| sokoban_basic | 2 | released8 | 37 | 34 | 0.41 | 37 |
| sokoban_basic | 2 | seedControl8 | 47 | 43 | 0.42 | 47 |
| dungeon janitor | 1 | cpu8 | 22 | 8 | 1.70 | 22 |
| dungeon janitor | 1 | released8 | 30 | 24 | 0.49 | 30 |
| dungeon janitor | 1 | seedControl8 | 32 | 26 | 0.71 | 32 |
| dungeon janitor | 2 | cpu8 | 25 | 7 | 3.68 | 25 |
| dungeon janitor | 2 | released8 | 29 | 22 | 0.96 | 29 |
| dungeon janitor | 2 | seedControl8 | 24 | 21 | 0.55 | 24 |

## Where the released GPU configuration spends time

First 12-second run per authored game. The queue number averages completed queue waits at scorer admission. Validation share uses accumulated native-scorer execution and validation time across workers. The last two columns credit the first producer of each distinct harder board.

| Game | Mean wait before scoring | Scorer time in validation | CPU first | GPU first |
|---|---:|---:|---:|---:|
| sokoban_basic | 1413 ms | 43% | 199 | 1 |
| icecrates | 937 ms | 16% | 2136 | 317 |
| atlas shrank | 1795 ms | 9% | 4148 | 133 |
| lunar_lockout | 1050 ms | 6% | 418 | 275 |
| notsnake | 0 ms | 29% | 18 | 3 |
| dungeon janitor | 793 ms | 25% | 3 | 29 |

## Repeated solver work

These dedicated six-second observations executed every request. A validation repeat means that the exact original grid and action sequence had already passed in the same game and were still retained by the bounded observer. A repeated assessment also requires matching options, a completed refined score, and a different worker owner. The CPU profile column comes from a separate run of the released coordinator with one-millisecond sampling.

| Game | Cross-owner assessment repeats | Repeated native producer validations | Repeated GPU scorer validations | Coordinator samples in applyRandomMatch |
|---|---:|---:|---:|---:|
| sokoban_basic | 351/1961 | 465/776 | 1179/1579 | 30.8% |
| icecrates | 153/3222 | 1430/4302 | 2103/2752 | 18.7% |
| atlas shrank | 240/1827 | 38/2595 | 815/1322 | 17.0% |
| lunar_lockout | 121/1760 | 223/907 | 690/1478 | 10.0% |
| notsnake | 0/7 | 137/174 | 0/7 | 48.7% |
| dungeon janitor | 874/1977 | 98/117 | 1604/1691 | 23.3% |

Across 6 released coordinator profiles, V8 attributed 5,769 source-line ticks to applyRandomMatch and its inlined work. Of those, 2,340 fell on the object-bit lookup, 1,486 on the term and cell tests, and 1,617 on pattern geometry and tile enumeration. These are sample counts. The single-object trial changes only the test for a term that contains exactly one object ID.

## Transform equivalence · Single-cell mask matching

9,220 pattern comparisons matched in tile order. Across 3,168 generated authored-game cases, the resulting board and the next random draw matched the release. The timings below sum four batches per preset, each covering the same 96 seeds with empty, partial and full frozen masks.

| Game | Transform cases | Released milliseconds | Preview milliseconds |
|---|---:|---:|---:|
| sokoban_basic | 480 | 151 | 159 |
| icecrates | 960 | 568 | 387 |
| atlas shrank | 672 | 608 | 438 |
| lunar_lockout | 384 | 142 | 142 |
| notsnake | 288 | 20 | 20 |
| dungeon janitor | 384 | 42 | 42 |

## Transform equivalence · One-word pattern scanning

9,364 pattern comparisons matched in tile order. Across 3,168 generated authored-game cases, the resulting board and the next random draw matched the release. The timings below sum four batches per preset, each covering the same 96 seeds with empty, partial and full frozen masks.

| Game | Transform cases | Released milliseconds | Preview milliseconds |
|---|---:|---:|---:|
| sokoban_basic | 480 | 157 | 91 |
| icecrates | 960 | 540 | 230 |
| atlas shrank | 672 | 587 | 218 |
| lunar_lockout | 384 | 140 | 79 |
| notsnake | 288 | 21 | 14 |
| dungeon janitor | 384 | 46 | 34 |

## Transform equivalence · Starting-board pattern matches

9,364 pattern comparisons matched in tile order. Across 3,168 generated authored-game cases, the resulting board and the next random draw matched the release. The timings below sum four batches per preset, each covering the same 96 seeds with empty, partial and full frozen masks.

| Game | Transform cases | Released milliseconds | Preview milliseconds |
|---|---:|---:|---:|
| sokoban_basic | 480 | 146 | 143 |
| icecrates | 960 | 529 | 790 |
| atlas shrank | 672 | 594 | 530 |
| lunar_lockout | 384 | 143 | 117 |
| notsnake | 288 | 20 | 19 |
| dungeon janitor | 384 | 42 | 48 |

## Transform equivalence · Single-object term test

9,364 pattern comparisons matched in tile order. Across 3,168 generated authored-game cases, the resulting board and the next random draw matched the release. The timings below sum four batches per preset, each covering the same 96 seeds with empty, partial and full frozen masks.

| Game | Transform cases | Released milliseconds | Preview milliseconds |
|---|---:|---:|---:|
| sokoban_basic | 480 | 145 | 131 |
| icecrates | 960 | 543 | 436 |
| atlas shrank | 672 | 576 | 471 |
| lunar_lockout | 384 | 141 | 127 |
| notsnake | 288 | 21 | 18 |
| dungeon janitor | 384 | 42 | 39 |

The ten-second pause preview also stopped with 10.00 seconds left in an active pause. The prior revision ceased emitting candidates. Restart created fresh pacing state and admitted new GPU requests.

## Run a study preview

These Windows previews use separate workspace profiles. From the checkout, run the launcher with an explicit mode. The patches target the standalone MIS95 product source.

| Trial | Launcher mode | Source patch |
|---|---|---|
| Ten-second GPU pause | `GpuProbe` | [mis95-gpu-probe.patch](../../gpu/experiments/mis95-overnight-dec03/mis95-gpu-probe.patch) |
| Eight native producers with CUDA | `EightProducers` | [mis95-eight-producers.patch](../../gpu/experiments/mis95-overnight-dec03/mis95-eight-producers.patch) |
| Quarter-second startup limit and ten-second GPU pause | `StartupGpuProbe` | [mis95-probe-ramp.patch](../../gpu/experiments/mis95-overnight-dec03/mis95-probe-ramp.patch) |
| Eight CPU producers and independent GPU seeds | `EightIndependent` | [mis95-eight-independent.patch](../../gpu/experiments/mis95-overnight-dec03/mis95-eight-independent.patch) |
| One-word matcher, eight CPU producers and independent GPU seeds | `WordEightIndependent` | [mis95-word-eight-independent.patch](../../gpu/experiments/mis95-overnight-dec03/mis95-word-eight-independent.patch) |
| General bitmask matcher | `WordScan` | [mis95-word-scan.patch](../../gpu/experiments/mis95-overnight-dec03/mis95-word-scan.patch) |
| Independent GPU seeds | `IndependentSeeds` | [mis95-independent-gpu-seeds.patch](../../gpu/experiments/mis95-overnight-dec03/mis95-independent-gpu-seeds.patch) |

The same launcher accepts `ReleasedCpu` and `ReleasedCuda` to open the shipped executable with the measured CPU-only or CPU+GPU setting in a private profile.

```powershell
./gpu/experiments/mis95-overnight-dec03/launch-trial.ps1 -Mode GpuProbe
```

## Native helper transport

The buffered and unmodified rebuilt helpers matched the released helper’s search status, expansions, scores and paths on the authored fixtures. All returned solutions passed independent original-engine replay. The tables show median wall milliseconds for 64 sequential validations of the same original board and path over three rotated trials.

| Game | Release | Rebuilt control | Buffered |
|---|---:|---:|---:|
| sokoban_basic | 10.58 | 9.43 | 8.29 |
| icecrates | 12.60 | 12.24 | 10.46 |
| atlas shrank | 22.42 | 21.43 | 16.34 |
| lunar_lockout | 9.34 | 8.52 | 6.12 |
| notsnake | 13.51 | 12.36 | 10.48 |
| dungeon janitor | 7.25 | 7.50 | 5.36 |

## Stop, restart and CPU fallback

Each listed preview completed two Generate cycles with CUDA available and two with the CUDA executable unavailable. Checks require a solved, originally validated candidate in each cycle, release of all assignments on Stop, a new revision after restart, and CPU-only emissions with CUDA unavailable.

- mis95-base-anchors · 4 checked cycles
- mis95-base-share · 4 checked cycles
- mis95-completed-assessments · 4 checked cycles
- mis95-confirmed-pause · 4 checked cycles
- mis95-eight-independent · 4 checked cycles
- mis95-eight-producers · 4 checked cycles
- mis95-first-cards-combined · 4 checked cycles
- mis95-first-cards · 4 checked cycles
- mis95-gpu-probe · 4 checked cycles
- mis95-gpu-share · 4 checked cycles
- mis95-presets-seed-control · 4 checked cycles
- mis95-probe-ramp · 4 checked cycles
- mis95-rate-pause · 4 checked cycles
- mis95-renewable-pause · 4 checked cycles
- mis95-single-cell-masks · 4 checked cycles
- mis95-single-object · 4 checked cycles
- mis95-startup-ramp · 4 checked cycles
- mis95-verified-paths · 4 checked cycles
- mis95-word-eight-independent · 4 checked cycles
- mis95-word-eight · 4 checked cycles
- mis95-word-independent · 4 checked cycles
- mis95-word-scan · 4 checked cycles

## Windows release identity

The latest read-only audit at 4 Dec 2026, 18:31 Berlin hashed 507 shipped files. The backend asset manifest covers 142 files at revision `5a94bde1a5127a3a45306ea28598eba2874d446d`.

Manifest discrepancies: 0. Differences from the first observed release snapshot: 0. [Full hashes and preview comparisons](windows-release-audit-20261204T173118161166Z.json).

| Preview | Files different from release | Exact expected paths |
|---|---:|---|
| mis95-presets-seed-control | 1 | yes |
| mis95-eight-producers | 1 | yes |
| mis95-gpu-probe | 3 | yes |
| mis95-word-scan | 3 | yes |
| mis95-base-anchors | 3 | yes |
| mis95-single-object | 3 | yes |
| mis95-completed-assessments | 2 | yes |
| mis95-startup-ramp | 1 | yes |
| mis95-probe-ramp | 3 | yes |
| mis95-confirmed-pause | 3 | yes |
| mis95-renewable-pause | 3 | yes |
| mis95-rate-pause | 4 | yes |
| mis95-eight-independent | 2 | yes |
| mis95-word-independent | 4 | yes |
| mis95-word-eight | 4 | yes |
| mis95-word-eight-independent | 5 | yes |
| mis95-first-cards | 3 | yes |
| mis95-first-cards-combined | 7 | yes |

The embedded asset manifest was also checked in each preview. The audit found 0 preview asset discrepancies. 18 previews had earlier hashes available for comparison, with 0 changed paths since their first audit.

## Reproduce a comparison on this desktop

From the Windows checkout, the commands below inspect the current supervisor and reproduce the five-arm preset cohort with identical seeds in a separate result directory. Use a new replication label for another independent timing. A busy supervisor keeps the same GPU reservation. The deadline must include enough time for the requested cohort.

```powershell
$study = './gpu/experiments/mis95-overnight-dec03'
Get-Content tmp/mis95-overnight-dec03/night-supervisor.json -ErrorAction SilentlyContinue
node -p "require('./gpu/experiments/mis95-overnight-dec03/paths.cjs').verifyBenchmarkHost()"
$until = [DateTimeOffset]::Now.AddHours(1).ToString("o")
node "$study/run-night.cjs" $until --repeat-editor presets verification1
node "$study/compare-generate.cjs" presets seedControl8 released8 verification1
```

The replication writes to `tmp/mis95-overnight-dec03/replications/verification1/editor-presets`. Omit the label from the comparison command to read the primary study receipts. Other phases include `dispatchFactorial`, `probeScreen`, `scoreScreen` and `allocationHoldout`. Allow at least four hours for the 384-cell allocation holdout.

For a fresh measurement of the actual Generate button, the following commands reuse the original eight seeds per game, select three configurations and write into a separate profile and results directory. Each 15-second cell starts after the authored level loads.

```powershell
$until = [DateTimeOffset]::Now.AddHours(3).ToString("o")
node "$study/run-night.cjs" $until --repeat-display uiVerification1 --holdout released8 cpu8 probe8
node "$study/windows-report.cjs" --display uiVerification1
```

For an independent seed set, use `--fresh-display confirmation1 observation1 --holdout released8 cpu8 probe8` with the same supervisor and deadline. The first name determines the seeds. The second names the result directory. Change only the second name to repeat those exact fresh seeds.

## Windows supervisor receipts

- [night-run-1796362350254.json](night-run-1796362350254.json) · PID 2300 · 4 Dec 2026, 06:32 · finished 4 Dec 2026, 07:08
- [night-run-1796364523035.json](night-run-1796364523035.json) · PID 5200 · 4 Dec 2026, 07:08 · finished 4 Dec 2026, 07:14
- [night-run-1796364980130.json](night-run-1796364980130.json) · PID 42832 · 4 Dec 2026, 07:16 · finished 4 Dec 2026, 07:16 · failed phase native-transport-build
- [night-run-1796365079832.json](night-run-1796365079832.json) · PID 25908 · 4 Dec 2026, 07:17 · finished 4 Dec 2026, 07:18
- [night-run-1796365127651.json](night-run-1796365127651.json) · PID 44116 · 4 Dec 2026, 07:18 · finished 4 Dec 2026, 07:23
- [night-run-1796365417718.json](night-run-1796365417718.json) · PID 28068 · 4 Dec 2026, 07:23 · finished 4 Dec 2026, 07:25
- [night-run-1796365615163.json](night-run-1796365615163.json) · PID 45776 · 4 Dec 2026, 07:26 · finished 4 Dec 2026, 07:31
- [night-run-1796365946925.json](night-run-1796365946925.json) · PID 37536 · 4 Dec 2026, 07:32 · finished 4 Dec 2026, 07:37
- [night-run-1796366329378.json](night-run-1796366329378.json) · PID 45308 · 4 Dec 2026, 07:38 · finished 4 Dec 2026, 07:44
- [night-run-1796366702746.json](night-run-1796366702746.json) · PID 40112 · 4 Dec 2026, 07:45 · finished 4 Dec 2026, 07:46
- [night-run-1796366824160.json](night-run-1796366824160.json) · PID 26028 · 4 Dec 2026, 07:47 · finished 4 Dec 2026, 10:51
- [night-run-1796377962554.json](night-run-1796377962554.json) · PID 41192 · 4 Dec 2026, 10:52 · finished 4 Dec 2026, 11:40
- [night-run-1796380911136.json](night-run-1796380911136.json) · PID 29184 · 4 Dec 2026, 11:41 · finished 4 Dec 2026, 11:43
- [night-run-1796380998646.json](night-run-1796380998646.json) · PID 10916 · 4 Dec 2026, 11:43 · finished 4 Dec 2026, 12:09
- [night-run-1796382664876.json](night-run-1796382664876.json) · PID 28304 · 4 Dec 2026, 12:11 · finished 4 Dec 2026, 12:47
- [night-run-1796384851412.json](night-run-1796384851412.json) · PID 38940 · 4 Dec 2026, 12:47 · finished 4 Dec 2026, 12:56 · failed phase packaged-generate
- [night-run-1796385496316.json](night-run-1796385496316.json) · PID 40572 · 4 Dec 2026, 12:58 · finished 4 Dec 2026, 12:58 · failed phase packaged-generate
- [night-run-1796385619854.json](night-run-1796385619854.json) · PID 38068 · 4 Dec 2026, 13:00 · finished 4 Dec 2026, 13:00 · failed phase packaged-generate
- [night-run-1796385723741.json](night-run-1796385723741.json) · PID 27448 · 4 Dec 2026, 13:02 · finished 4 Dec 2026, 14:48
- [night-run-1796392168101.json](night-run-1796392168101.json) · PID 43872 · 4 Dec 2026, 14:49 · finished 4 Dec 2026, 15:06
- [night-run-1796393227627.json](night-run-1796393227627.json) · PID 40712 · 4 Dec 2026, 15:07 · finished 4 Dec 2026, 15:22
- [night-run-1796394148003.json](night-run-1796394148003.json) · PID 37744 · 4 Dec 2026, 15:22 · finished 4 Dec 2026, 15:35 · stopped · The expression evaluated to a falsy value: assert(['pilot','holdout','steady'].includes(mode)) 
- [night-run-1796394995962.json](night-run-1796394995962.json) · PID 14164 · 4 Dec 2026, 15:36 · finished 4 Dec 2026, 15:36
- [night-run-1796395019760.json](night-run-1796395019760.json) · PID 30936 · 4 Dec 2026, 15:36 · finished 4 Dec 2026, 15:37
- [night-run-1796395129679.json](night-run-1796395129679.json) · PID 40596 · 4 Dec 2026, 15:38 · finished 4 Dec 2026, 15:39
- [night-run-1796395203486.json](night-run-1796395203486.json) · PID 25888 · 4 Dec 2026, 15:40 · finished 4 Dec 2026, 17:06
- [night-run-1796400444296.json](night-run-1796400444296.json) · PID 26204 · 4 Dec 2026, 17:07 · finished 4 Dec 2026, 17:07 · stopped · EPERM: operation not permitted, rename 'C:\Users\Anwender\Documents\puzzlescript-labs\tmp\mis95-overnight-dec03\night-run-1796400444296.json.tmp' -> 'C:\Users\Anwender\Documents\puzzlescript-labs\tmp\mis95-overnight-dec03\night-run-1796400444296.json'
- [night-run-1796400530184.json](night-run-1796400530184.json) · PID 25236 · 4 Dec 2026, 17:08 · finished 4 Dec 2026, 17:08
- [night-run-1796400552071.json](night-run-1796400552071.json) · PID 18072 · 4 Dec 2026, 17:09 · finished 4 Dec 2026, 17:10 · failed phase packaged-generate
- [night-run-1796400684675.json](night-run-1796400684675.json) · PID 38200 · 4 Dec 2026, 17:11 · finished 4 Dec 2026, 18:25
- [night-run-1796405153542.json](night-run-1796405153542.json) · PID 43044 · 4 Dec 2026, 18:25 · finished 4 Dec 2026, 18:30
