# Resuming native MIS95 difficulty assessment

Warm generator dispatch on DESKTOP-JGRH0EH running Windows 11 Pro, AMD Ryzen 7 7800X3D 8-Core Processor, NVIDIA GeForce RTX 4080 SUPER, driver 617.42. All timed runs used eight CPU producers and CUDA.

## Native equivalence

Across 11 recovered Atlas Shrank grids, one worker solved the primary and a second worker completed the original supplemental scoring code. The resulting scores, individual lanes, primary expansion counts and paths equalled independent full assessments from the packaged native worker. A separate deferred-BFS comparison also matched. The released game engine replayed 35 fixed-board proofs. All passed.

The worker rejected five mismatches before scoring (different board, different primary budget, changed expanded, changed moves, different compiled original).

The timings below sum one serial observation per grid on each path.

| Full packaged score | Capture primary | Resume remaining work | Capture plus resume |
|---:|---:|---:|---:|
| 10.36 s | 2.85 s | 7.58 s | 10.43 s |

## Atlas Shrank, level index 6

Six fresh seeds covered all six execution orders of the three configurations. Control used the packaged worker with ordinary scoring. Restart and resume used the private worker, the same early difficulty bound, the same queue of two boards per producer and the same four-second eligibility rule. Restart called ordinary assessment again. Resume ran only the remaining lanes with their original budgets. All three kept the ordinary gate and scoring policy for candidates outside the deferred queue.

| Configuration | Mean time to four (s) | Misses / 6 | Harder boards by 15 s, total | Faster / tied vs control |
|---|---:|---:|---:|---:|
| Current | 11.98 | 1 | 29 | — |
| Defer and restart | 10.94 | 0 | 33 | 5 / 0 |
| Defer and resume | 12.40 | 1 | 33 | 3 / 0 |

| Seed | Current (s) | Restart (s) | Resume (s) | Yield, current / restart / resume | Resumes completed |
|---:|---:|---:|---:|---:|---:|
| 2972754593 | 9.18 | 8.74 | 8.31 | 9 / 9 / 10 | 3 |
| 3691329282 | miss | 10.97 | 13.29 | 3 / 4 / 4 | 2 |
| 3710294803 | 14.13 | 13.77 | miss | 4 / 4 / 3 | 3 |
| 2241958780 | 13.22 | 13.86 | 13.37 | 4 / 6 / 6 | 2 |
| 4253182108 | 9.12 | 8.01 | 14.37 | 5 / 4 / 4 | 4 |
| 962090045 | 11.26 | 10.29 | 10.06 | 4 / 6 / 6 | 4 |

Among seeds where both arms reached four, the largest slowdown was on seed 4253182108. The third and fourth members of its first qualifying quartet arrived at 8.93 s and 9.12 s under current scoring, and 8.28 s and 14.37 s under resume. These are candidate arrival times.

On the hard seeds, restart spent 6.34 worker-seconds repeating successful primary searches. Resume finished 18 continuations carrying 4.86 worker-seconds of already completed primary search. At Stop, 3 attempted continuations were interrupted and 3 remained queued. Worker time is summed across producers. The original upper bound excludes these boards from the harder shortlist.

## Held-out transfer

Each row contains two fresh matched seeds. Counts include both seeds. The run order alternated within game.

| Game and level indices | Current mean (s) | Resume mean (s) | Misses, current / resume | 15 s yield, current / resume | Resume wins / ties |
|---|---:|---:|---:|---:|---:|
| sokoban_basic (0, 0) | 0.23 | 0.22 | 0 / 0 | 570 / 634 | 1 / 0 |
| icecrates (1, 7) | 1.40 | 1.97 | 0 / 0 | 3389 / 3443 | 1 / 0 |
| atlas shrank (1, 4) | 1.75 | 2.09 | 0 / 0 | 4785 / 7378 | 0 / 0 |
| lunar_lockout (1, 5) | 0.40 | 0.43 | 0 / 0 | 1173 / 1202 | 0 / 0 |
| notsnake (0, 0) | 0.10 | 0.09 | 0 / 0 | 78 / 112 | 1 / 0 |
| dungeon janitor (2, 2) | 0.14 | 0.14 | 0 / 0 | 66 / 80 | 1 / 0 |
| All 12 pairs | 0.67 | 0.82 | 0 / 0 | 10061 / 12849 | 4 / 0 |

## Decision

Keep the current generator as the default. The private continuation preserved exact scoring on the fixed boards and eliminated repeat primary searches on completed backfills. Time to four increased on average in both the hard Atlas and transfer samples. The transfer yield gain was concentrated on the easier Atlas levels. Two seeds per game provide limited evidence for a game-specific policy.

Timing begins at warm generator dispatch. Four boards must all exceed the authored effort and differ pairwise by at least two tiles or 2% of tiles rounded up, whichever is larger. Misses contribute 15 seconds to the means. Yield counts distinct harder grids observed by 15 seconds. These timings omit desktop app startup and painting. Real-time budgets and concurrent workers can change completion order across matched seeds.

All 42 timed runs passed their Stop and drain checks. The released game engine independently replayed 64622 unique board-and-path outputs across those runs with zero invalid paths and zero cache hits. Each JSON receipt retains board witnesses, budgets, producer seeds and hardware. Binary and native source digests are recorded in build.json.

The private worker SHA-256 was cb90b45ad9f471821ce13546270854596f3249b17b7cdb7f2528cbbaba931d2d.
