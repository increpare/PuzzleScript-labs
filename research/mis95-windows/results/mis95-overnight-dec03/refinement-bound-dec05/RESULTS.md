# Deferring refinement during MIS95 generation

On eight fresh Atlas Shrank level 6 seeds, the mean time to four distinct harder boards changed from **12.22 s to 12.22 s**. The mean paired change was -0.82 ms (deferred minus control). The prototype was faster on 5 of eight seeds. It met the criteria for a six-game transfer test.

Windows 11 Pro on DESKTOP-JGRH0EH with AMD Ryzen 7 7800X3D 8-Core Processor, NVIDIA GeForce RTX 4080 SUPER, driver 617.42. Warm FirstCardsCombined generator, eight native CPU producers and CUDA in both arms.

## Exact-board timing

The trace contained 13 fully refined assessments whose primary expansion count was at or below the authored effort. Stored grid identities recovered 11 distinct inputs. The packaged native solver assessed each with identical deterministic work limits twice per mode, counterbalancing the order. The ordinary gate was zero and the stricter gate was 3,844, one above the authored effort. Original-engine replay checked the returned paths.

Summing the mean request time per grid gave 10.38 s for ordinary scoring and 2.86 s for the gated requests, a 72.5% difference in this serial measurement. The gated request returns a validated solution and an upper bound. Reporting a final score for a deferred grid still requires its usual assessment.

| Grid ID prefix | Primary expansions | Full effort | Full ms | Gated ms |
|---|---:|---:|---:|---:|
| c06af3b25868 | 2845 | 1171 | 1113.3 | 340.4 |
| 1332a900b52e | 1087 | 585 | 458.1 | 135.3 |
| 08b10657e47a | 2288 | 1656 | 1082.5 | 301.7 |
| 5ec81ecde58e | 2993 | 1973 | 1249.2 | 368.0 |
| 9df33e94f39c | 2145 | 2145 | 1004.3 | 254.3 |
| 404470384d0a | 1899 | 1319 | 847.9 | 240.1 |
| d504510e87b0 | 2524 | 2232 | 1220.2 | 322.8 |
| 03021a5a4973 | 1600 | 1600 | 774.1 | 201.7 |
| 903189f73cc2 | 1818 | 1763 | 953.1 | 242.7 |
| f25ed6518891 | 1685 | 1156 | 685.2 | 189.9 |
| ed5eba2ba793 | 2190 | 2190 | 993.6 | 258.3 |

## Live generator comparison

While the quartet is missing, the prototype raises the native refinement gate only for CPU candidate assessments. It permits up to two deferred grids per producer. At a subsequent step a producer can resume the oldest after four seconds or when four qualifying boards have arrived, alternating resumed and fresh work. The native worker re-runs the primary search with the original options to finish a deferred board. Only ordinary results enter the shortlist. Stopping cancels in-flight work and discards any easier grids still in the queue.

Paired trials used the same starting grid, transforms, owner seeds, search limits, and 15-second window. Run order alternated. Timing starts at the generation command after warm-up. Four solved grids must exceed the authored score and differ pairwise by at least two tiles or 2% of tiles rounded up, whichever is larger. A miss contributes 15 seconds to the mean. Yield counts distinct harder grids emitted within 15 seconds. The transfer criterion required five of eight timing wins, a lower capped mean, at most as many misses, and equal or higher total yield.

| Game and starting levels | Control s | Misses | Yield | Deferred s | Misses | Yield | Deferred faster | Median paired change s |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Atlas Shrank, level 6 | 12.22 | 2 | 4.9 | 12.22 | 1 | 5.0 | 5/8 | -0.37 |
| atlas shrank 1, 4 | 1.80 | 0 | 2929.5 | 1.85 | 0 | 2297.5 | 0/2 | 0.05 |
| sokoban_basic 0 | 0.30 | 0 | 350.0 | 0.26 | 0 | 317.0 | 1/2 | -0.03 |
| dungeon janitor 2 | 0.20 | 0 | 41.0 | 0.21 | 0 | 48.0 | 1/2 | 0.01 |
| icecrates 1, 7 | 2.87 | 0 | 1738.5 | 2.68 | 0 | 1747.0 | 1/2 | -0.20 |
| lunar_lockout 1, 5 | 0.41 | 0 | 496.5 | 0.68 | 0 | 541.0 | 1/2 | 0.27 |
| notsnake 0 | 0.09 | 0 | 33.0 | 0.09 | 0 | 33.5 | 0/2 | 0.00 |

| Game | Index | Seed | Control s | Deferred s | Control yield | Deferred yield | Grids postponed | Rescore attempts | Pending at Stop |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| atlas shrank | 6 | 954106418 | 10.08 | 10.42 | 6 | 5 | 3 | 3 | 0 |
| atlas shrank | 6 | 3878591761 | miss | 14.33 | 3 | 4 | 11 | 9 | 2 |
| atlas shrank | 6 | 3861306361 | 12.76 | miss | 4 | 3 | 8 | 6 | 2 |
| atlas shrank | 6 | 4225571190 | 10.72 | 10.65 | 7 | 7 | 4 | 3 | 1 |
| atlas shrank | 6 | 4281900470 | 9.61 | 8.72 | 6 | 6 | 5 | 5 | 0 |
| atlas shrank | 6 | 2158090466 | 14.04 | 13.24 | 4 | 4 | 4 | 4 | 0 |
| atlas shrank | 6 | 3393415728 | miss | 13.61 | 4 | 6 | 5 | 3 | 2 |
| atlas shrank | 6 | 258712374 | 10.53 | 11.77 | 5 | 5 | 7 | 7 | 0 |
| sokoban_basic | 0 | 3219073648 | 0.33 | 0.25 | 378 | 337 | 16 | 16 | 0 |
| sokoban_basic | 0 | 1563322937 | 0.26 | 0.27 | 322 | 297 | 16 | 16 | 0 |
| icecrates | 1 | 1711830115 | 0.34 | 0.38 | 3462 | 3481 | 16 | 16 | 0 |
| icecrates | 7 | 2772347780 | 5.41 | 4.98 | 15 | 13 | 14 | 14 | 0 |
| atlas shrank | 1 | 262870672 | 0.14 | 0.15 | 5824 | 4568 | 1 | 1 | 0 |
| atlas shrank | 4 | 2827908358 | 3.46 | 3.54 | 35 | 27 | 7 | 7 | 0 |
| lunar_lockout | 1 | 3913945041 | 0.12 | 0.11 | 923 | 1008 | 3 | 3 | 0 |
| lunar_lockout | 5 | 4247026587 | 0.71 | 1.25 | 70 | 74 | 9 | 9 | 0 |
| notsnake | 0 | 1754173978 | 0.09 | 0.09 | 26 | 35 | 2 | 2 | 0 |
| notsnake | 0 | 2979736848 | 0.09 | 0.10 | 40 | 32 | 0 | 0 | 0 |
| dungeon janitor | 2 | 3621584166 | 0.16 | 0.18 | 34 | 48 | 6 | 6 | 0 |
| dungeon janitor | 2 | 455497327 | 0.25 | 0.24 | 48 | 48 | 3 | 3 | 0 |

Across the eight hard-level treatment runs, workers postponed 47 assessments and began 40 rescoring attempts. 4 attempts were interrupted or inconclusive and 7 lower-priority grids were still queued at Stop. Successful rescoring attempts spent 11.31 worker-seconds repeating primary search. 0 returned a harder score when rescored.

The fixed boundary check covered 12 configurations on three grids, including equality and both adjacent thresholds. All cases in which the primary exceeded the authored threshold preserved the control’s difficulty lanes and score. The shipped engine performed 64,592 uncached board-and-path replays from 40 timed runs, plus 59 correctness and fixed-grid replays. Every replay passed.

The native scorer already separates the primary result from the greedy, weighted A* and BFS passes. A continuation could retain the validated primary solution, expansion count and score with the board and compiled revision, then run only the outstanding passes using their original limits. The present measurements cover rescoring through the packaged assess operation. A continuation would require its own equivalence and timing comparison.
