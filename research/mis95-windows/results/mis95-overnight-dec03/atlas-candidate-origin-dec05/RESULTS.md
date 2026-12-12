# Where the fourth harder Atlas board spends its time

**Keep the combined preview’s current candidate selection for Atlas level 6.** The smaller-edit policy incurred additional 15-second misses on held-out seeds. Following a productive preset won three of six further pairs and recovered almost five seconds on one seed, with a small loss in total yield. The clearest measured opportunity is the worker time spent assessing boards that cannot beat the authored difficulty.

DESKTOP-JGRH0EH, Windows 11 Pro, AMD Ryzen 7 7800X3D 8-Core Processor, NVIDIA GeForce RTX 4080 SUPER, driver 617.42. Warm FirstCardsCombined backend, eight native CPU producers plus CUDA in every run.

## Before the fourth board entered the solver

Two fresh 30-second traces recorded every CPU candidate assessment and its originating transform. Board hashes, owner seeds, effort and completion times identified the four eventual winners on each seed. Concurrent searches can give different boards on another run of the same seed.

| Seed | Preset for each of the four boards in arrival order | Changed tiles | Fourth sampled, s | Sample to request, ms | Fourth assessed, s | Fourth emitted, s |
|---:|---|---|---:|---:|---:|---:|
| 1770595547 | walls-26, walls-26, walls-26, walls-23 | 4, 2, 4, 2 | 9.43 | 0.050 | 4.16 | 13.59 |
| 123735290 | walls-23, walls-23, walls-23, walls-23 | 2, 6, 8, 2 | 5.85 | 0.045 | 3.99 | 9.84 |

Elapsed worker-seconds across the eight CPU producers, from generator start until the fourth board entered assessment. Active work was still in progress at that instant. An unsolvable result is a search conclusion. A timeout is inconclusive. The final column includes setup, transforms, scheduling and other time outside the measured requests.

| Seed | Available | Authored baseline | Proved unsolvable | Solved at or below base | Harder solved | Timed out | Still active | Other |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1770595547 | 75.45 | 4.70 | 12.72 | 30.47 | 2.87 | 12.44 | 11.76 | 0.48 |
| 123735290 | 46.81 | 4.44 | 12.60 | 9.07 | 0.00 | 3.57 | 16.73 | 0.42 |

By the time the fourth request started, 103 candidate assessments had finished across both traces. 1 had returned a harder score. In 13 fully scored cases, the primary search alone already bounded the final difficulty at or below the authored effort. These requests accumulated 11.99 worker-seconds of native round-trip time beyond their reported primary search, including refinement and transport. Concurrent worker time does not translate directly into elapsed time. The experiments below preserve the existing score calculation.


Every CPU producer began with the same move preset in both traces. All eight quartet members were first-attempt draws from two of the seven existing presets. The table covers completed CPU candidate assessments over both full 30-second traces. It deduplicates solved grids by identity within each preset across the two runs.

| Atlas preset | ID | Completed requests | Worker-seconds | Distinct solved | Distinct harder |
|---|---|---:|---:|---:|---:|
| Shuffle movers | move | 78 | 66.30 | 12 | 1 |
| Add/remove Door | walls-22 | 44 | 50.37 | 9 | 1 |
| Add/remove Shadowcrate | walls-23 | 34 | 113.87 | 13 | 8 |
| Add/remove ShadowDoor | walls-24 | 40 | 35.68 | 10 | 1 |
| Add/remove H_drop | walls-26 | 388 | 88.64 | 23 | 19 |
| Add/remove H_grav | walls-27 | 15 | 39.78 | 15 | 0 |
| A bit of everything | mix | 96 | 50.40 | 3 | 1 |

The two experiments use the same policy on every game. Neither branches on a preset ID.

## Two candidate-selection experiments

Spread gives each CPU owner a different starting offset in the existing preset list. On Atlas, eight producers start across seven presets. The smaller-edit policy keeps four CPU producers ordinary. For each transform on the other four it draws twice with the same authored transform, parent and frozen mask, and chooses the nonzero edit changing fewer tiles. A tie keeps the first draw. Both experiments retain the native search limits, scoring, original-engine validation and full GPU pipeline. The selected draws and the amount of work completed within the wall-clock budget can differ.

All three arms ran in rotated order on four Atlas level 6 seeds for 15 seconds. The first two seeds reproduce the investigation, and the next two are fresh. The smaller sum of times to four, charging misses 15 seconds, selected the policy for independent testing. Higher total yield breaks a tie.

| Seed | Control s | Spread s | Smaller edits s | Control yield | Spread yield | Smaller edits yield |
|---:|---:|---:|---:|---:|---:|---:|
| 1770595547 | 13.62 | 13.45 | 11.94 | 5 | 5 | 5 |
| 123735290 | 13.78 | 10.07 | miss | 4 | 7 | 2 |
| 256285557 | 9.66 | 9.94 | 9.36 | 8 | 5 | 9 |
| 3199577302 | 9.86 | 12.87 | 8.19 | 7 | 4 | 7 |

The selected policy was **smaller edits**.

## Independent confirmation

The chosen policy was fixed before these 18 new assignments. The two arms alternated order. A quartet means four solved grids above the calibrated effort that differ pairwise by at least two tiles or 2% of tiles rounded up, whichever is greater. Yield counts every distinct qualifying grid emitted by 15 seconds. Times are capped means. The last column is the median paired change in seconds, with a negative value favoring the experiment.

| Game and starting levels | Control s | Misses | Yield | Selected s | Misses | Yield | Selected faster | Median change s |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Atlas Shrank, level 6 | 10.51 | 0 | 6.0 | 11.68 | 3 | 5.3 | 3/6 | 0.85 |
| Atlas Shrank, 1 and 4 | 1.34 | 0 | 3056.0 | 1.13 | 0 | 4300.5 | 1/2 | -0.21 |
| Sokoban Basic, 0 | 0.28 | 0 | 258.5 | 0.18 | 0 | 353.5 | 2/2 | -0.10 |
| Dungeon Janitor, 2 | 0.27 | 0 | 42.0 | 0.22 | 0 | 46.5 | 2/2 | -0.05 |
| IceCrates, 1 and 7 | 2.24 | 0 | 1697.5 | 2.47 | 0 | 1673.0 | 0/2 | 0.24 |
| Lunar Lockout, 1 and 5 | 0.43 | 0 | 531.5 | 0.33 | 0 | 539.0 | 2/2 | -0.09 |
| NotSnake, 0 | 0.09 | 0 | 32.5 | 0.08 | 0 | 35.5 | 1/2 | -0.00 |

| Game | Index | Seed | Control s | Selected s | Change, capped s | Control yield | Selected yield |
|---|---:|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | 0 | 909086380 | 0.25 | 0.17 | -0.08 | 275 | 370 |
| Sokoban Basic | 0 | 1293103144 | 0.31 | 0.19 | -0.12 | 242 | 337 |
| IceCrates | 1 | 3288586187 | 0.26 | 0.32 | 0.06 | 3378 | 3336 |
| IceCrates | 7 | 1845181821 | 4.21 | 4.62 | 0.41 | 17 | 10 |
| Atlas Shrank | 6 | 886071950 | 10.56 | 7.98 | -2.58 | 5 | 7 |
| Atlas Shrank | 6 | 820692370 | 6.78 | miss | 8.22 | 6 | 3 |
| Atlas Shrank | 6 | 4269624250 | 11.45 | 9.08 | -2.37 | 5 | 8 |
| Atlas Shrank | 6 | 1579948520 | 10.94 | miss | 4.06 | 8 | 3 |
| Atlas Shrank | 6 | 2380183443 | 10.73 | miss | 4.27 | 5 | 3 |
| Atlas Shrank | 6 | 164178546 | 12.61 | 8.01 | -4.60 | 7 | 8 |
| Atlas Shrank | 1 | 624523324 | 0.14 | 0.21 | 0.07 | 6076 | 8558 |
| Atlas Shrank | 4 | 2243432626 | 2.54 | 2.05 | -0.48 | 36 | 43 |
| Lunar Lockout | 1 | 330023229 | 0.23 | 0.21 | -0.01 | 986 | 1005 |
| Lunar Lockout | 5 | 3124484329 | 0.63 | 0.45 | -0.17 | 77 | 73 |
| NotSnake | 0 | 3856716913 | 0.08 | 0.09 | 0.00 | 38 | 45 |
| NotSnake | 0 | 3004461854 | 0.09 | 0.08 | -0.01 | 27 | 26 |
| Dungeon Janitor | 2 | 176956443 | 0.21 | 0.17 | -0.04 | 44 | 43 |
| Dungeon Janitor | 2 | 3786286669 | 0.33 | 0.27 | -0.06 | 40 | 50 |

## Following early evidence

Four CPU producers keep their usual preset choice. Four can switch their next fresh draw to the preset that has produced the most pairwise distinct, validated above-base boards in this run. Ties keep the earlier leader. Retried boards keep their original grid. The policy stops steering once four mutually distinct boards have been credited. GPU boards can fill a slot. Only CPU observations earn preset credit. Both arms use the packaged transform, solver budgets and difficulty lanes.

A third, independent six-seed matched comparison on Atlas level 6 tested this policy after the smaller-edit experiment. The rule for a transfer test required at least four timing wins, a lower capped mean, at least as many harder boards overall, and at most as many misses. This policy did not meet those conditions.

| Game and starting levels | Control s | Misses | Yield | Feedback s | Misses | Yield | Feedback faster | Median change s |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Atlas Shrank, level 6 | 12.81 | 1 | 6.0 | 11.83 | 1 | 5.7 | 3/6 | -0.25 |

| Game | Index | Seed | Control s | Feedback s | Control yield | Feedback yield | First credit, s | Redirected draw opportunities |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Atlas Shrank | 6 | 2970233603 | 10.64 | 9.77 | 9 | 9 | 3.63 | 16 |
| Atlas Shrank | 6 | 2920118558 | 13.40 | 12.91 | 5 | 4 | 7.08 | 8 |
| Atlas Shrank | 6 | 984210792 | 11.99 | 12.21 | 7 | 7 | 7.63 | 4 |
| Atlas Shrank | 6 | 540733140 | miss | miss | 4 | 2 | 10.51 | 69 |
| Atlas Shrank | 6 | 3052715238 | 13.71 | 13.85 | 4 | 5 | 7.39 | 3 |
| Atlas Shrank | 6 | 2786311032 | 12.13 | 7.22 | 7 | 7 | 3.21 | 13 |

## Validation

62 runs and 68,690 independent uncached board-and-solution replays in the shipped engine, counting distinct pairs within each run. All replays passed. The native jobs drained before each worker pool closed. The timing starts at the packaged generation command and excludes warm-up, rendering and the final independent replay. All trials ran under the local exclusive Windows supervisor. The diagnostic and comparison batches ran sequentially.
