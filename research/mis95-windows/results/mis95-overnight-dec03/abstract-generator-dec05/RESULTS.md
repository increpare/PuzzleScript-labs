# MIS95 generator measurements on the Windows desktop

Across 24 independent matched assignments, enabling CUDA changed the mean time to four harder boards from **1.626 s to 1.161 s**. CPU alone reached four sooner on 16 assignments. Both configurations reached four within 15 seconds on 24 of the 24 assignments.

Windows 11 Pro on DESKTOP-JGRH0EH with AMD Ryzen 7 7800X3D 8-Core Processor, NVIDIA GeForce RTX 4080 SUPER, driver 617.42.

The timer starts immediately before the packaged generator receives the start command, with the authored game compiled, its base effort supplied and its workers warmed. It ends for the primary metric when the generator has emitted four mutually distinct solved grids, each harder than the authored level. Each pair differs on at least two tiles or 2% of tiles rounded up, whichever is larger. Each unique grid counts toward yield once, at its first qualifying score. All pairs used the same preview build, starting grid, transforms, eight owner seeds and eight native CPU producers. CUDA adds discovery and its scoring workers. CPU and hybrid ran sequentially in alternating order. Times exclude process launch, warm-up, rendering and the final independent replay. Each miss in a 15-second paired trial contributes 15 seconds to its mean.

## Four-seed comparison

| Game | CPU seconds | CPU misses | CPU harder at 15 s | CUDA seconds | CUDA misses | CUDA harder at 15 s | CUDA faster | Hybrid harder first found by CPU | By GPU |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | 0.106 | 0 | 842.8 | 0.221 | 0 | 244.0 | 0/4 | 968 | 8 |
| Dungeon Janitor | 1.661 | 0 | 7.5 | 0.173 | 0 | 40.5 | 4/4 | 11 | 151 |

Times and yields are four-seed means. The last two columns count first qualifying emissions of distinct grids across all four hybrid runs. A grid can be found by both producers.

| Game | Level index | Seed | CPU s | CUDA s | CUDA minus CPU ms | CPU yield | CUDA yield | Yield difference |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | 0 | 287511141 | 0.135 | 0.318 | 183 | 801 | 188 | -613 |
| Sokoban Basic | 0 | 1300798380 | 0.081 | 0.205 | 124 | 919 | 225 | -694 |
| Sokoban Basic | 0 | 768424857 | 0.158 | 0.257 | 99 | 769 | 307 | -462 |
| Sokoban Basic | 0 | 2344044567 | 0.049 | 0.102 | 53 | 882 | 256 | -626 |
| Dungeon Janitor | 2 | 3627020805 | 2.691 | 0.268 | -2423 | 8 | 44 | 36 |
| Dungeon Janitor | 2 | 1560155233 | 2.250 | 0.121 | -2129 | 7 | 33 | 26 |
| Dungeon Janitor | 2 | 3301747926 | 0.854 | 0.117 | -737 | 8 | 49 | 41 |
| Dungeon Janitor | 2 | 420749322 | 0.851 | 0.188 | -663 | 7 | 36 | 29 |

In the matched 15-second pilot the mean number of native CPU assessment requests per run was Sokoban Basic 38,254 with CPU alone and 14,681 with CUDA, and Dungeon Janitor 576 with CPU alone and 576 with CUDA. The drop in Sokoban CPU work coincided with few new GPU discoveries. Dungeon Janitor kept nearly the same CPU request count and gained distinct boards from the GPU. These are counts of the live portfolio. They include changes to the work the generator discovers.

The extension required the expected mode to be faster on at least three of four seeds in each game, faster on average, with equal or higher total yield and equal or fewer misses. The pilot passed this rule.

## Independent six-game comparison

| Game | CPU seconds | CPU misses | CPU harder at 15 s | CUDA seconds | CUDA misses | CUDA harder at 15 s | CUDA faster | Hybrid harder first found by CPU | By GPU |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | 0.165 | 0 | 869.3 | 0.239 | 0 | 516.5 | 1/4 | 1300 | 766 |
| IceCrates | 0.943 | 0 | 2089.8 | 1.182 | 0 | 2315.5 | 0/4 | 7217 | 2045 |
| Atlas Shrank | 4.465 | 0 | 950.3 | 4.076 | 0 | 1439.5 | 1/4 | 5421 | 337 |
| Lunar Lockout | 1.208 | 0 | 468.3 | 1.133 | 0 | 604.0 | 2/4 | 1641 | 775 |
| NotSnake | 0.069 | 0 | 31.5 | 0.134 | 0 | 39.0 | 0/4 | 139 | 17 |
| Dungeon Janitor | 2.906 | 0 | 8.0 | 0.199 | 0 | 35.8 | 4/4 | 6 | 137 |

Times and yields are four-seed means. The last two columns count first qualifying emissions of distinct grids across all four hybrid runs. A grid can be found by both producers.

| Game | Level index | Seed | CPU s | CUDA s | CUDA minus CPU ms | CPU yield | CUDA yield | Yield difference |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Sokoban Basic | 0 | 445627893 | 0.104 | 0.276 | 172 | 797 | 359 | -438 |
| Sokoban Basic | 1 | 3868047454 | 0.220 | 0.271 | 52 | 1005 | 713 | -292 |
| Sokoban Basic | 0 | 2586586951 | 0.083 | 0.174 | 92 | 869 | 326 | -543 |
| Sokoban Basic | 1 | 330832040 | 0.254 | 0.235 | -20 | 806 | 668 | -138 |
| IceCrates | 1 | 4063752718 | 0.150 | 0.366 | 216 | 3144 | 3482 | 338 |
| IceCrates | 3 | 840119703 | 0.071 | 0.178 | 107 | 4594 | 5053 | 459 |
| IceCrates | 5 | 3812098029 | 0.297 | 0.520 | 223 | 604 | 714 | 110 |
| IceCrates | 7 | 297315038 | 3.255 | 3.666 | 411 | 17 | 13 | -4 |
| Atlas Shrank | 1 | 1040855179 | 0.044 | 0.172 | 129 | 3734 | 5687 | 1953 |
| Atlas Shrank | 4 | 914901500 | 3.116 | 3.648 | 532 | 44 | 38 | -6 |
| Atlas Shrank | 5 | 2420984057 | 2.213 | 2.587 | 374 | 19 | 28 | 9 |
| Atlas Shrank | 6 | 4006104811 | 12.487 | 9.895 | -2591 | 4 | 5 | 1 |
| Lunar Lockout | 1 | 2557446171 | 0.167 | 0.265 | 98 | 792 | 1109 | 317 |
| Lunar Lockout | 3 | 3956070022 | 0.486 | 0.537 | 51 | 352 | 318 | -34 |
| Lunar Lockout | 5 | 1486617424 | 3.811 | 3.442 | -370 | 85 | 78 | -7 |
| Lunar Lockout | 1 | 1747026193 | 0.369 | 0.289 | -79 | 644 | 911 | 267 |
| NotSnake | 0 | 602827515 | 0.050 | 0.104 | 54 | 36 | 46 | 10 |
| NotSnake | 0 | 1194467271 | 0.047 | 0.112 | 65 | 34 | 23 | -11 |
| NotSnake | 0 | 1311263506 | 0.087 | 0.151 | 65 | 24 | 47 | 23 |
| NotSnake | 0 | 3471907238 | 0.092 | 0.170 | 77 | 32 | 40 | 8 |
| Dungeon Janitor | 2 | 2723540961 | 0.861 | 0.139 | -722 | 8 | 48 | 40 |
| Dungeon Janitor | 2 | 1177415046 | 2.099 | 0.245 | -1854 | 8 | 25 | 17 |
| Dungeon Janitor | 2 | 535973047 | 3.941 | 0.186 | -3755 | 7 | 43 | 36 |
| Dungeon Janitor | 2 | 3285744200 | 4.726 | 0.227 | -4498 | 9 | 27 | 18 |

## Atlas Shrank, level index 6

Each run used the combined hybrid and lasted 30 seconds. Only the traced runs recorded individual request intervals.

| Seed | Run | Four, s | Miss by 15 s | Harder at 15 s | Harder at 30 s |
|---:|---|---:|---:|---:|---:|
| 1770595547 | control | 12.731 | 0 | 7 | 17 |
| 1770595547 | traced | 11.460 | 0 | 7 | 18 |
| 123735290 | control | 18.901 | 1 | 3 | 14 |
| 123735290 | traced | 20.951 | 1 | 3 | 10 |

The following times follow each member of the first qualifying quartet of each traced run. The request belongs to the emitting producer and is matched by result object, including across the emission copy. Native time includes transport to the solver. GPU requests also include discovery and admission. Repeats count completed, successful top-level assessment requests on the grid through first emission, across owners, including the winning request.

| Seed | Effort | Producer | Request entered, s | Request duration, ms | Native, ms | Native validation, ms | Return to emit, ms | Emit, s | Successful assessments |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 1770595547 | 5205 | cpu | 1.156 | 3459.1 | 3455.3 | 3.8 | 0.1 | 4.615 | 1 |
| 1770595547 | 3851 | cpu | 3.717 | 3123.8 | 3120.8 | 2.9 | 0.1 | 6.841 | 1 |
| 1770595547 | 3947 | cpu | 5.341 | 3178.2 | 3175.5 | 2.6 | 0.1 | 8.519 | 1 |
| 1770595547 | 3875 | cpu | 8.411 | 3049.2 | 3045.5 | 3.7 | 0.1 | 11.460 | 1 |
| 123735290 | 4940 | cpu | 5.631 | 4790.5 | 4787.4 | 3.0 | 0.1 | 10.422 | 1 |
| 123735290 | 4141 | cpu | 9.008 | 2839.7 | 2835.9 | 3.8 | 0.1 | 11.848 | 1 |
| 123735290 | 5110 | cpu | 10.422 | 3985.7 | 3981.3 | 4.3 | 0.1 | 14.408 | 1 |
| 123735290 | 4050 | cpu | 18.302 | 2648.7 | 2646.0 | 2.6 | 0.1 | 20.951 | 1 |

Seed 1770595547 entered the winning fourth board’s CPU assessment 8.411 s after start. The request took 3.049 s. The generator emitted the assessed board 0.13 ms later.

Seed 123735290 entered the winning fourth board’s CPU assessment 18.302 s after start. The request took 2.649 s. The generator emitted the assessed board 0.08 ms later.

GPU candidate requests completed during the first 15 seconds of the traces. Counts include shared and repeated requests. An unresolved bounded search can still have a solution.

| Seed | Unresolved | Solved at or below authored effort | Solved above authored effort |
|---:|---:|---:|---:|
| 1770595547 | 2723 | 33 | 0 |
| 123735290 | 2687 | 25 | 0 |

Historical visible quartet grids looked up by exact identity over the new traced runs. Each count is out of four.

| Seed | Successful recorded work | Emitted | Emitted harder | In fresh quartet |
|---:|---:|---:|---:|---:|
| 1770595547 | 3 | 3 | 3 | 1 |
| 123735290 | 1 | 1 | 1 | 1 |

## Repeatability and validation

For scale, the eight historical pairs of identical stock CUDA runs used the ranked-card endpoint. Their median absolute paired timing differences were 14.7 ms on Sokoban Basic (range 1.4–46.8 ms) and 86.4 ms on Dungeon Janitor (range 14.4–176.7 ms). Those measurements used a different build and endpoint and provide only a rough scale.

68 completed runs. The released original engine independently replayed 120,285 distinct board-and-path pairs counted within runs. Validation cache hits and invalid replays were both zero. The actual Stop request ranged from -1.7 to +12.7 ms relative to the nominal deadline. Timestamps beyond the deadline were filtered out before counting. Every run drained active generator jobs and closed its workers before the next run. Individual JSON receipts contain the seeds, inputs, quartet grids and paths, worker counts, hardware, CUDA counters, and supervisor receipt.
