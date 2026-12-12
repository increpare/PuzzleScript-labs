# Standalone MIS95 level generation

Measurement checkpoint · 5 December 2026 at 18:51 Berlin · RTX 4080 SUPER and Ryzen 7 7800X3D

The interactive comparisons count distinct boards per base that meet a frozen MIS difficulty threshold. Each published solution is replayed with the original game after the timing window. The tests use the desktop application’s packaged generation backend. Interactive rendering and subjective puzzle quality are outside these timings.

A comparison enters the tables only after every configuration has finished on the same game, base assignments, seed and clock budget. Each missing fourth board contributes the full budget to the mean waiting time. The difficulty column is the geometric mean of one plus the highest MIS effort per base assignment, minus one. A base with no output contributes zero effort.

The worker-allocation, routing and shared-parent sections below the Generate-button tests use one desktop backend owner, adaptive transforms and explicitly enabled elite parents. The ordinary editor in a new project selects Auto when several presets are available and applies each sampled transform to the starting level. Its default pool on this PC has eight owners.

The pilot, confirmation and fresh-seed comparisons use the earlier independent-seed preview, which includes additional experimental source changes. The Auto preset comparison includes a release copy with only the GPU seed expression changed. Use that comparison to attribute gains to the seed change.


## Generate-button pilot

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

2 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 1944 | 1772 | 2/2 | 0.30 s | 2/2 | 0.30 s |
| Independent GPU seeds | 2339 | 2142 | 2/2 | 0.30 s | 2/2 | 0.30 s |
| Direct board projection | 1851 | 1677 | 2/2 | 0.31 s | 2/2 | 0.31 s |
| Four-producer build, eight editor workers | 2031 | 1855 | 2/2 | 0.31 s | 2/2 | 0.31 s |
| Four-producer build, one editor worker | 2192 | 2034 | 2/2 | 0.35 s | 2/2 | 0.35 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | Independent GPU seeds | Direct board projection | Four-producer build, eight editor workers | Four-producer build, one editor worker |
|---|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 97 / 0.21 s | 150 / 0.20 s | 68 / 0.21 s | 157 / 0.22 s | 29 / 0.38 s |
| icecrates 1 | 1847 / 0.40 s | 2189 / 0.41 s | 1783 / 0.42 s | 1874 / 0.41 s | 2163 / 0.31 s |

The original engine replayed 30,746 distinct board/solution pairs summed across these matched runs.

### Repeated mutation

2 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Private parents, eight workers | 2314 | 2088 | 2/2 | 0.25 s | 2/2 | 0.25 s |
| Shared parents, eight workers | 2603 | 2367 | 2/2 | 0.28 s | 2/2 | 0.28 s |
| Shared parents, one worker | 2354 | 2151 | 2/2 | 0.32 s | 2/2 | 0.32 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Private parents, eight workers | Shared parents, eight workers | Shared parents, one worker |
|---|---:|---:|---:|
| sokoban_basic 1 | 344 / 0.15 s | 314 / 0.18 s | 161 / 0.30 s |
| icecrates 1 | 1970 / 0.35 s | 2289 / 0.37 s | 2193 / 0.33 s |

The original engine replayed 26,461 distinct board/solution pairs summed across these matched runs.

## Generate-button confirmation

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

12 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Released CPU only | 27001 | 23855 | 12/12 | 0.56 s | 12/12 | 0.56 s |
| Release | 18955 | 16570 | 12/12 | 0.69 s | 12/12 | 0.69 s |
| Independent GPU seeds | 21488 | 18890 | 12/12 | 0.64 s | 12/12 | 0.64 s |
| Direct board projection | 19216 | 17032 | 12/12 | 0.62 s | 12/12 | 0.62 s |
| Four-producer build, eight editor workers | 22277 | 19793 | 12/12 | 0.66 s | 12/12 | 0.66 s |
| Four-producer build, one editor worker | 22654 | 18791 | 12/12 | 0.56 s | 12/12 | 0.56 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Released CPU only | Release | Independent GPU seeds | Direct board projection | Four-producer build, eight editor workers | Four-producer build, one editor worker |
|---|---:|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 1882 / 0.05 s | 286 / 0.17 s | 290 / 0.13 s | 288 / 0.13 s | 306 / 0.16 s | 28 / 0.48 s |
| sokoban_basic 2 | 1338 / 0.20 s | 888 / 0.18 s | 998 / 0.26 s | 1109 / 0.18 s | 867 / 0.17 s | 1597 / 0.17 s |
| icecrates 1 | 4910 / 0.16 s | 3880 / 0.45 s | 4395 / 0.40 s | 3931 / 0.47 s | 4154 / 0.45 s | 4296 / 0.32 s |
| icecrates 2 | 8101 / 0.07 s | 6063 / 0.38 s | 7231 / 0.35 s | 5747 / 0.35 s | 7905 / 0.33 s | 8949 / 0.32 s |
| atlas shrank 1 | 8704 / 0.04 s | 5791 / 0.25 s | 6437 / 0.26 s | 6112 / 0.28 s | 6774 / 0.29 s | 6102 / 0.23 s |
| atlas shrank 2 | 49 / 3.61 s | 24 / 5.13 s | 51 / 4.56 s | 60 / 4.28 s | 33 / 4.92 s | 40 / 3.37 s |
| lunar_lockout 1 | 1222 / 0.21 s | 1248 / 0.32 s | 1310 / 0.38 s | 1293 / 0.28 s | 1454 / 0.22 s | 995 / 0.32 s |
| lunar_lockout 2 | 670 / 0.45 s | 555 / 0.65 s | 542 / 0.70 s | 527 / 0.77 s | 552 / 0.61 s | 362 / 0.81 s |
| notsnake 1 | 70 / 0.08 s | 56 / 0.18 s | 82 / 0.17 s | 33 / 0.12 s | 59 / 0.18 s | 94 / 0.17 s |
| notsnake 2 | 39 / 0.12 s | 54 / 0.20 s | 57 / 0.21 s | 40 / 0.19 s | 61 / 0.21 s | 43 / 0.19 s |
| dungeon janitor 1 | 7 / 1.70 s | 61 / 0.29 s | 50 / 0.22 s | 39 / 0.31 s | 52 / 0.25 s | 67 / 0.18 s |
| dungeon janitor 2 | 9 / 0.04 s | 49 / 0.08 s | 45 / 0.09 s | 37 / 0.08 s | 60 / 0.09 s | 81 / 0.21 s |

The original engine replayed 281,893 distinct board/solution pairs summed across these matched runs.

### Repeated mutation

12 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Private parents, eight workers | 16275 | 14111 | 12/12 | 0.59 s | 12/12 | 0.59 s |
| Shared parents, eight workers | 19846 | 15821 | 12/12 | 0.58 s | 12/12 | 0.58 s |
| Shared parents, one worker | 20457 | 17862 | 12/12 | 0.56 s | 12/12 | 0.56 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Private parents, eight workers | Shared parents, eight workers | Shared parents, one worker |
|---|---:|---:|---:|
| sokoban_basic 1 | 926 / 0.17 s | 1054 / 0.20 s | 830 / 0.31 s |
| sokoban_basic 2 | 2122 / 0.18 s | 2268 / 0.18 s | 3519 / 0.19 s |
| icecrates 1 | 4289 / 0.56 s | 5135 / 0.48 s | 5129 / 0.27 s |
| icecrates 2 | 3348 / 0.36 s | 3956 / 0.39 s | 4255 / 0.32 s |
| atlas shrank 1 | 3222 / 0.27 s | 4720 / 0.27 s | 3946 / 0.24 s |
| atlas shrank 2 | 29 / 3.74 s | 30 / 3.79 s | 42 / 3.36 s |
| lunar_lockout 1 | 1225 / 0.17 s | 1242 / 0.18 s | 1449 / 0.23 s |
| lunar_lockout 2 | 617 / 0.59 s | 636 / 0.60 s | 501 / 0.92 s |
| notsnake 1 | 132 / 0.19 s | 126 / 0.15 s | 84 / 0.32 s |
| notsnake 2 | 194 / 0.20 s | 176 / 0.20 s | 108 / 0.18 s |
| dungeon janitor 1 | 91 / 0.19 s | 250 / 0.25 s | 291 / 0.19 s |
| dungeon janitor 2 | 80 / 0.43 s | 253 / 0.31 s | 303 / 0.16 s |

The original engine replayed 175,888 distinct board/solution pairs summed across these matched runs.

## Generate-button GPU concurrency screen

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### GPU streams and native producers

2 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 56 | 43 | 2/2 | 0.36 s | 2/2 | 0.36 s |
| Release with 32 GPU streams | 122 | 94 | 2/2 | 0.23 s | 2/2 | 0.23 s |
| Seven native workers, CPU only | 247 | 196 | 2/2 | 0.93 s | 2/2 | 0.93 s |
| Released CPU only | 287 | 224 | 2/2 | 0.94 s | 2/2 | 0.94 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | Release with 32 GPU streams | Seven native workers, CPU only | Released CPU only |
|---|---:|---:|---:|---:|
| sokoban_basic 1 | 29 / 0.48 s | 111 / 0.27 s | 240 / 0.21 s | 280 / 0.19 s |
| dungeon janitor 1 | 27 / 0.25 s | 11 / 0.19 s | 7 / 1.65 s | 7 / 1.69 s |

The original engine replayed 2,913 distinct board/solution pairs summed across these matched runs.

## Generate-button GPU concurrency repeat

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### GPU streams and native producers

2 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 135 | 97 | 2/2 | 0.36 s | 2/2 | 0.36 s |
| Release with 32 GPU streams | 96 | 64 | 2/2 | 0.26 s | 2/2 | 0.26 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | Release with 32 GPU streams |
|---|---:|---:|
| sokoban_basic 1 | 100 / 0.29 s | 87 / 0.26 s |
| dungeon janitor 1 | 35 / 0.43 s | 9 / 0.25 s |

The original engine replayed 1,469 distinct board/solution pairs summed across these matched runs.

## Generate-button seven and eight producers with zero, 32 or 512 GPU streams

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### GPU streams and native producers

4 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Seven native workers, CPU only | 1034 | 835 | 3/4 | 3.16 s | 3/4 | 3.16 s |
| Released CPU only | 997 | 786 | 4/4 | 1.46 s | 4/4 | 1.46 s |
| Release with 32 GPU streams | 336 | 238 | 4/4 | 0.11 s | 4/4 | 0.11 s |
| Eight native producers and 32 GPU streams | 317 | 227 | 4/4 | 0.10 s | 4/4 | 0.10 s |
| Release | 301 | 212 | 4/4 | 0.20 s | 4/4 | 0.20 s |
| Release with eight native producers and CUDA | 458 | 339 | 4/4 | 0.20 s | 4/4 | 0.20 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Seven native workers, CPU only | Released CPU only | Release with 32 GPU streams | Eight native producers and 32 GPU streams | Release | Release with eight native producers and CUDA |
|---|---:|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 516 / 0.05 s | 497 / 0.05 s | 174 / 0.09 s | 137 / 0.08 s | 147 / 0.15 s | 210 / 0.13 s |
| sokoban_basic 2 | 508 / 0.08 s | 485 / 0.07 s | 143 / 0.12 s | 161 / 0.11 s | 106 / 0.20 s | 174 / 0.17 s |
| dungeon janitor 1 | 3 / 8.00 s (miss) | 8 / 3.28 s | 11 / 0.14 s | 9 / 0.11 s | 23 / 0.23 s | 46 / 0.28 s |
| dungeon janitor 2 | 7 / 4.53 s | 7 / 2.46 s | 8 / 0.10 s | 10 / 0.11 s | 25 / 0.23 s | 28 / 0.22 s |

The original engine replayed 13,352 distinct board/solution pairs summed across these matched runs.

## Generate-button adaptive GPU pacing screen

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

4 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 389 | 275 | 4/4 | 0.22 s | 4/4 | 0.22 s |
| GPU pacing by harder-board yield | 350 | 244 | 4/4 | 0.22 s | 4/4 | 0.22 s |
| Released CPU only | 1413 | 1191 | 4/4 | 0.90 s | 4/4 | 0.90 s |
| Release with eight native producers and CUDA | 397 | 281 | 4/4 | 0.18 s | 4/4 | 0.18 s |
| Independent seeds | 419 | 324 | 4/4 | 0.27 s | 4/4 | 0.27 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | GPU pacing by harder-board yield | Released CPU only | Release with eight native producers and CUDA | Independent seeds |
|---|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 193 / 0.30 s | 142 / 0.35 s | 646 / 0.17 s | 147 / 0.25 s | 198 / 0.35 s |
| sokoban_basic 2 | 133 / 0.33 s | 157 / 0.32 s | 752 / 0.11 s | 185 / 0.24 s | 146 / 0.41 s |
| dungeon janitor 1 | 35 / 0.16 s | 27 / 0.15 s | 8 / 1.87 s | 33 / 0.13 s | 31 / 0.24 s |
| dungeon janitor 2 | 28 / 0.10 s | 24 / 0.08 s | 7 / 1.46 s | 32 / 0.09 s | 44 / 0.09 s |

The original engine replayed 13,990 distinct board/solution pairs summed across these matched runs.

## Generate-button native request transport screen

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

4 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 487 | 339 | 4/4 | 0.32 s | 4/4 | 0.32 s |
| Unmodified rebuilt native helper with CUDA | 496 | 373 | 4/4 | 0.28 s | 4/4 | 0.28 s |
| Buffered native helper with CUDA | 447 | 319 | 4/4 | 0.22 s | 4/4 | 0.22 s |
| Released CPU only | 1932 | 1675 | 4/4 | 2.34 s | 4/4 | 2.34 s |
| Buffered native helper on CPU only | 2131 | 1859 | 4/4 | 1.01 s | 4/4 | 1.01 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | Unmodified rebuilt native helper with CUDA | Buffered native helper with CUDA | Released CPU only | Buffered native helper on CPU only |
|---|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 162 / 0.34 s | 198 / 0.28 s | 167 / 0.29 s | 947 / 0.14 s | 1019 / 0.14 s |
| sokoban_basic 2 | 257 / 0.31 s | 230 / 0.29 s | 222 / 0.24 s | 969 / 0.09 s | 1094 / 0.10 s |
| dungeon janitor 1 | 35 / 0.35 s | 29 / 0.30 s | 24 / 0.15 s | 7 / 2.93 s | 9 / 1.49 s |
| dungeon janitor 2 | 33 / 0.29 s | 39 / 0.24 s | 34 / 0.19 s | 9 / 6.20 s | 9 / 2.29 s |

The original engine replayed 18,462 distinct board/solution pairs summed across these matched runs.

## Generate-button pattern matching and per-level GPU pacing

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

4 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 337 | 235 | 4/4 | 0.27 s | 4/4 | 0.27 s |
| Single-cell mask matching with CUDA | 301 | 213 | 4/4 | 0.29 s | 4/4 | 0.29 s |
| GPU pacing by starting level | 594 | 441 | 4/4 | 0.31 s | 4/4 | 0.31 s |
| Released CPU only | 1831 | 1580 | 4/4 | 0.49 s | 4/4 | 0.49 s |
| Single-cell mask matching on CPU only | 1829 | 1597 | 4/4 | 0.48 s | 4/4 | 0.48 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | Single-cell mask matching with CUDA | GPU pacing by starting level | Released CPU only | Single-cell mask matching on CPU only |
|---|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 178 / 0.33 s | 106 / 0.33 s | 225 / 0.31 s | 907 / 0.10 s | 913 / 0.09 s |
| sokoban_basic 2 | 116 / 0.31 s | 141 / 0.39 s | 289 / 0.31 s | 906 / 0.13 s | 899 / 0.11 s |
| dungeon janitor 1 | 18 / 0.20 s | 28 / 0.19 s | 45 / 0.30 s | 11 / 0.86 s | 10 / 0.85 s |
| dungeon janitor 2 | 25 / 0.23 s | 26 / 0.24 s | 35 / 0.31 s | 7 / 0.86 s | 7 / 0.86 s |

The original engine replayed 16,440 distinct board/solution pairs summed across these matched runs.

## Generate-button native validation reuse

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

4 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 476 | 364 | 4/4 | 0.29 s | 4/4 | 0.29 s |
| Native proof reuse with CUDA | 268 | 201 | 4/4 | 0.31 s | 4/4 | 0.31 s |
| One-word pattern scanning with CUDA | 560 | 439 | 4/4 | 0.24 s | 4/4 | 0.24 s |
| Released CPU only | 1888 | 1628 | 4/4 | 1.33 s | 4/4 | 1.33 s |
| Native proof reuse on CPU only | 1796 | 1564 | 4/4 | 1.13 s | 4/4 | 1.13 s |
| One-word pattern scanning on CPU only | 1950 | 1664 | 4/4 | 1.23 s | 4/4 | 1.23 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | Native proof reuse with CUDA | One-word pattern scanning with CUDA | Released CPU only | Native proof reuse on CPU only | One-word pattern scanning on CPU only |
|---|---:|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 203 / 0.39 s | 115 / 0.39 s | 253 / 0.30 s | 919 / 0.13 s | 853 / 0.14 s | 959 / 0.13 s |
| sokoban_basic 2 | 187 / 0.30 s | 88 / 0.34 s | 244 / 0.32 s | 954 / 0.22 s | 928 / 0.19 s | 975 / 0.20 s |
| dungeon janitor 1 | 48 / 0.23 s | 37 / 0.15 s | 32 / 0.19 s | 8 / 1.07 s | 8 / 1.08 s | 9 / 1.07 s |
| dungeon janitor 2 | 38 / 0.24 s | 28 / 0.35 s | 31 / 0.18 s | 7 / 3.88 s | 7 / 3.10 s | 7 / 3.50 s |

The original engine replayed 22,103 distinct board/solution pairs summed across these matched runs.

## Generate-button GPU pause and recheck screen

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

4 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 437 | 330 | 4/4 | 0.31 s | 4/4 | 0.31 s |
| Identical release repeat | 544 | 389 | 4/4 | 0.25 s | 4/4 | 0.25 s |
| Released CPU only | 2540 | 2255 | 4/4 | 0.72 s | 4/4 | 0.72 s |
| GPU pacing by starting level | 768 | 600 | 4/4 | 0.27 s | 4/4 | 0.27 s |
| Ten-second GPU pauses after CPU-dominant yield | 2430 | 2189 | 4/4 | 0.28 s | 4/4 | 0.28 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | Identical release repeat | Released CPU only | GPU pacing by starting level | Ten-second GPU pauses after CPU-dominant yield |
|---|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 209 / 0.29 s | 285 / 0.24 s | 1250 / 0.08 s | 370 / 0.22 s | 1150 / 0.23 s |
| sokoban_basic 2 | 152 / 0.17 s | 207 / 0.17 s | 1276 / 0.07 s | 339 / 0.17 s | 1213 / 0.18 s |
| dungeon janitor 1 | 42 / 0.40 s | 28 / 0.38 s | 7 / 1.68 s | 26 / 0.40 s | 35 / 0.45 s |
| dungeon janitor 2 | 34 / 0.36 s | 24 / 0.20 s | 7 / 1.04 s | 33 / 0.27 s | 32 / 0.28 s |

The original engine replayed 21,036 distinct board/solution pairs summed across these matched runs.

## Generate-button sharing completed four-lane scores

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

6 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 740 | 533 | 6/6 | 0.20 s | 6/6 | 0.20 s |
| Reuse validated four-lane scores from another replica | 642 | 484 | 6/6 | 0.21 s | 6/6 | 0.21 s |
| Identical release repeat | 685 | 508 | 6/6 | 0.21 s | 6/6 | 0.21 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | Reuse validated four-lane scores from another replica | Identical release repeat |
|---|---:|---:|---:|
| sokoban_basic 1 | 236 / 0.23 s | 201 / 0.20 s | 233 / 0.19 s |
| sokoban_basic 2 | 189 / 0.26 s | 140 / 0.27 s | 138 / 0.26 s |
| sokoban_basic 3 | 221 / 0.22 s | 187 / 0.25 s | 193 / 0.23 s |
| dungeon janitor 1 | 32 / 0.10 s | 47 / 0.12 s | 41 / 0.18 s |
| dungeon janitor 2 | 32 / 0.14 s | 36 / 0.18 s | 41 / 0.15 s |
| dungeon janitor 3 | 30 / 0.26 s | 31 / 0.26 s | 39 / 0.24 s |

The original engine replayed 13,102 distinct board/solution pairs summed across these matched runs.

## Generate-button limiting GPU admission for the first quarter-second

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

6 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 576 | 429 | 6/6 | 0.26 s | 6/6 | 0.26 s |
| 32 GPU admissions for the first 250 ms | 476 | 328 | 6/6 | 0.18 s | 6/6 | 0.18 s |
| Ten-second GPU pauses after CPU-dominant yield | 2586 | 2212 | 6/6 | 0.26 s | 6/6 | 0.26 s |
| Quarter-second GPU ramp and later CPU-yield pacing | 1813 | 1507 | 6/6 | 0.18 s | 6/6 | 0.18 s |
| Released CPU only | 2927 | 2550 | 6/6 | 1.56 s | 6/6 | 1.56 s |
| Identical release repeat | 734 | 534 | 6/6 | 0.26 s | 6/6 | 0.26 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | 32 GPU admissions for the first 250 ms | Ten-second GPU pauses after CPU-dominant yield | Quarter-second GPU ramp and later CPU-yield pacing | Released CPU only | Identical release repeat |
|---|---:|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 220 / 0.34 s | 130 / 0.17 s | 864 / 0.28 s | 370 / 0.17 s | 1064 / 0.11 s | 188 / 0.27 s |
| sokoban_basic 2 | 128 / 0.21 s | 129 / 0.14 s | 795 / 0.30 s | 562 / 0.15 s | 954 / 0.11 s | 167 / 0.25 s |
| sokoban_basic 3 | 114 / 0.17 s | 117 / 0.12 s | 834 / 0.21 s | 782 / 0.13 s | 887 / 0.08 s | 267 / 0.24 s |
| dungeon janitor 1 | 28 / 0.14 s | 35 / 0.08 s | 36 / 0.15 s | 36 / 0.09 s | 8 / 1.07 s | 40 / 0.15 s |
| dungeon janitor 2 | 44 / 0.50 s | 31 / 0.50 s | 27 / 0.49 s | 21 / 0.48 s | 7 / 5.54 s | 31 / 0.48 s |
| dungeon janitor 3 | 42 / 0.18 s | 34 / 0.06 s | 30 / 0.15 s | 42 / 0.07 s | 7 / 2.45 s | 41 / 0.14 s |

The original engine replayed 30,723 distinct board/solution pairs summed across these matched runs.

## Generate-button requiring two CPU-dominant windows before pausing

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

9 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 1103 | 822 | 9/9 | 0.26 s | 9/9 | 0.26 s |
| GPU pauses after two consecutive CPU-dominant windows | 5126 | 4580 | 9/9 | 0.27 s | 9/9 | 0.27 s |
| Identical release repeat | 1120 | 818 | 9/9 | 0.28 s | 9/9 | 0.28 s |
| Ten-second GPU pauses after CPU-dominant yield | 5445 | 4901 | 9/9 | 0.29 s | 9/9 | 0.29 s |
| Released CPU only | 5760 | 5227 | 9/9 | 1.01 s | 9/9 | 1.01 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | GPU pauses after two consecutive CPU-dominant windows | Identical release repeat | Ten-second GPU pauses after CPU-dominant yield | Released CPU only |
|---|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 242 / 0.30 s | 1507 / 0.32 s | 288 / 0.29 s | 1551 / 0.25 s | 1880 / 0.10 s |
| sokoban_basic 2 | 316 / 0.21 s | 1693 / 0.23 s | 261 / 0.23 s | 1854 / 0.25 s | 1794 / 0.10 s |
| sokoban_basic 3 | 263 / 0.30 s | 1652 / 0.33 s | 254 / 0.30 s | 1781 / 0.34 s | 1890 / 0.11 s |
| notsnake 1 | 60 / 0.16 s | 33 / 0.17 s | 68 / 0.15 s | 36 / 0.17 s | 23 / 0.07 s |
| notsnake 2 | 55 / 0.16 s | 46 / 0.17 s | 37 / 0.21 s | 48 / 0.18 s | 50 / 0.05 s |
| notsnake 3 | 66 / 0.10 s | 91 / 0.10 s | 105 / 0.09 s | 64 / 0.11 s | 102 / 0.05 s |
| dungeon janitor 1 | 40 / 0.40 s | 41 / 0.42 s | 30 / 0.39 s | 43 / 0.44 s | 7 / 1.05 s |
| dungeon janitor 2 | 22 / 0.45 s | 29 / 0.49 s | 32 / 0.52 s | 37 / 0.49 s | 7 / 5.31 s |
| dungeon janitor 3 | 39 / 0.27 s | 34 / 0.23 s | 45 / 0.38 s | 31 / 0.38 s | 7 / 2.28 s |

The original engine replayed 50,023 distinct board/solution pairs summed across these matched runs.

## Generate-button exact starting-board pattern matches

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

9 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 739 | 515 | 9/9 | 0.19 s | 9/9 | 0.19 s |
| Identical release repeat | 637 | 458 | 9/9 | 0.20 s | 9/9 | 0.20 s |
| Reuse of starting-board pattern matches with CUDA | 788 | 570 | 9/9 | 0.20 s | 9/9 | 0.20 s |
| Released CPU only | 2978 | 2558 | 9/9 | 0.45 s | 9/9 | 0.45 s |
| Reuse of starting-board pattern matches on CPU only | 2894 | 2506 | 9/9 | 0.45 s | 9/9 | 0.45 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | Identical release repeat | Reuse of starting-board pattern matches with CUDA | Released CPU only | Reuse of starting-board pattern matches on CPU only |
|---|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 220 / 0.37 s | 92 / 0.29 s | 160 / 0.31 s | 951 / 0.13 s | 879 / 0.11 s |
| sokoban_basic 2 | 168 / 0.25 s | 228 / 0.33 s | 231 / 0.31 s | 1032 / 0.11 s | 1008 / 0.13 s |
| sokoban_basic 3 | 187 / 0.18 s | 157 / 0.17 s | 233 / 0.14 s | 903 / 0.06 s | 916 / 0.06 s |
| notsnake 1 | 35 / 0.10 s | 25 / 0.11 s | 32 / 0.12 s | 29 / 0.07 s | 23 / 0.07 s |
| notsnake 2 | 25 / 0.18 s | 19 / 0.19 s | 21 / 0.19 s | 19 / 0.06 s | 25 / 0.05 s |
| notsnake 3 | 26 / 0.17 s | 20 / 0.15 s | 24 / 0.12 s | 22 / 0.08 s | 21 / 0.08 s |
| dungeon janitor 1 | 22 / 0.17 s | 30 / 0.15 s | 31 / 0.16 s | 8 / 1.06 s | 8 / 1.06 s |
| dungeon janitor 2 | 30 / 0.07 s | 41 / 0.08 s | 30 / 0.09 s | 7 / 0.04 s | 7 / 0.03 s |
| dungeon janitor 3 | 26 / 0.22 s | 25 / 0.34 s | 26 / 0.32 s | 7 / 2.48 s | 7 / 2.43 s |

The original engine replayed 27,449 distinct board/solution pairs summed across these matched runs.

## Generate-button six-game ordinary Generate holdout

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

48 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 60714 | 52968 | 48/48 | 1.16 s | 48/48 | 1.16 s |
| Identical release repeat | 53088 | 44946 | 48/48 | 1.19 s | 48/48 | 1.19 s |
| Released CPU only | 91152 | 78531 | 48/48 | 1.12 s | 48/48 | 1.12 s |
| Eight native producers with CUDA | 59796 | 51717 | 48/48 | 1.17 s | 48/48 | 1.17 s |
| Independent seeds | 62428 | 53649 | 48/48 | 1.14 s | 48/48 | 1.15 s |
| Ten-second GPU pauses after CPU-dominant yield | 70296 | 62659 | 48/48 | 1.17 s | 48/48 | 1.18 s |
| One-word pattern scanning with CUDA | 64195 | 53491 | 48/48 | 1.15 s | 48/48 | 1.15 s |
| One-word pattern scanning on CPU only | 81778 | 67864 | 48/48 | 1.15 s | 48/48 | 1.15 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | Identical release repeat | Released CPU only | Eight native producers with CUDA | Independent seeds | Ten-second GPU pauses after CPU-dominant yield | One-word pattern scanning with CUDA | One-word pattern scanning on CPU only |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 315 / 0.30 s | 337 / 0.27 s | 2416 / 0.10 s | 338 / 0.27 s | 386 / 0.28 s | 1650 / 0.27 s | 413 / 0.22 s | 2302 / 0.10 s |
| sokoban_basic 2 | 1045 / 0.32 s | 1379 / 0.31 s | 2555 / 0.20 s | 1187 / 0.27 s | 1268 / 0.17 s | 1053 / 0.31 s | 2027 / 0.30 s | 2465 / 0.20 s |
| sokoban_basic 3 | 307 / 0.16 s | 330 / 0.12 s | 2391 / 0.06 s | 145 / 0.16 s | 293 / 0.15 s | 1442 / 0.15 s | 350 / 0.18 s | 2365 / 0.05 s |
| sokoban_basic 4 | 1132 / 0.35 s | 997 / 0.34 s | 2062 / 0.25 s | 1071 / 0.30 s | 1162 / 0.16 s | 1121 / 0.35 s | 1222 / 0.35 s | 1819 / 0.24 s |
| sokoban_basic 5 | 358 / 0.16 s | 347 / 0.22 s | 2400 / 0.06 s | 497 / 0.17 s | 361 / 0.21 s | 1755 / 0.18 s | 548 / 0.17 s | 2362 / 0.07 s |
| sokoban_basic 6 | 1023 / 0.16 s | 978 / 0.14 s | 1745 / 0.22 s | 1124 / 0.18 s | 1317 / 0.22 s | 864 / 0.17 s | 1983 / 0.16 s | 2188 / 0.20 s |
| sokoban_basic 7 | 362 / 0.41 s | 346 / 0.31 s | 2237 / 0.12 s | 258 / 0.27 s | 269 / 0.36 s | 1916 / 0.32 s | 382 / 0.34 s | 2104 / 0.12 s |
| sokoban_basic 8 | 1232 / 0.18 s | 1271 / 0.16 s | 2501 / 0.17 s | 1213 / 0.16 s | 1388 / 0.18 s | 1155 / 0.16 s | 1358 / 0.15 s | 2456 / 0.21 s |
| icecrates 1 | 4661 / 0.45 s | 4704 / 0.46 s | 5813 / 0.19 s | 4310 / 0.50 s | 5184 / 0.57 s | 5304 / 0.55 s | 5122 / 0.39 s | 6008 / 0.14 s |
| icecrates 2 | 7260 / 0.33 s | 5018 / 0.38 s | 10034 / 0.06 s | 5379 / 0.35 s | 5364 / 0.35 s | 7249 / 0.35 s | 5960 / 0.20 s | 8093 / 0.07 s |
| icecrates 3 | 1034 / 0.61 s | 1062 / 0.63 s | 1406 / 0.30 s | 1184 / 0.55 s | 1375 / 0.60 s | 886 / 0.65 s | 1163 / 0.47 s | 1290 / 0.28 s |
| icecrates 4 | 27 / 4.66 s | 21 / 6.96 s | 37 / 5.14 s | 34 / 4.84 s | 35 / 4.70 s | 35 / 4.68 s | 39 / 3.96 s | 39 / 3.87 s |
| icecrates 5 | 4610 / 0.46 s | 4491 / 0.46 s | 5878 / 0.12 s | 5003 / 0.42 s | 4936 / 0.41 s | 5560 / 0.44 s | 4907 / 0.34 s | 6101 / 0.13 s |
| icecrates 6 | 7775 / 0.34 s | 7598 / 0.35 s | 9890 / 0.08 s | 8379 / 0.36 s | 8469 / 0.35 s | 7963 / 0.37 s | 8049 / 0.19 s | 10408 / 0.05 s |
| icecrates 7 | 1159 / 0.64 s | 1070 / 0.69 s | 1308 / 0.38 s | 1145 / 0.64 s | 1301 / 0.79 s | 1193 / 0.69 s | 1106 / 0.49 s | 1370 / 0.34 s |
| icecrates 8 | 29 / 4.38 s | 18 / 3.78 s | 30 / 2.82 s | 26 / 3.55 s | 28 / 4.01 s | 33 / 3.94 s | 18 / 4.11 s | 42 / 2.67 s |
| atlas shrank 1 | 10829 / 0.28 s | 7220 / 0.32 s | 19440 / 0.06 s | 8883 / 0.30 s | 9300 / 0.35 s | 15009 / 0.31 s | 8906 / 0.17 s | 11163 / 0.07 s |
| atlas shrank 2 | 71 / 3.26 s | 65 / 4.10 s | 72 / 2.89 s | 75 / 4.24 s | 89 / 4.53 s | 71 / 3.50 s | 91 / 3.49 s | 90 / 3.58 s |
| atlas shrank 3 | 49 / 4.13 s | 71 / 4.49 s | 60 / 3.13 s | 35 / 4.06 s | 25 / 3.98 s | 59 / 4.18 s | 44 / 5.60 s | 73 / 4.50 s |
| atlas shrank 4 | 13 / 11.48 s | 13 / 9.92 s | 15 / 10.76 s | 15 / 11.66 s | 13 / 11.19 s | 13 / 11.32 s | 12 / 11.62 s | 15 / 10.70 s |
| atlas shrank 5 | 10118 / 0.26 s | 8194 / 0.26 s | 11283 / 0.07 s | 11322 / 0.27 s | 12165 / 0.29 s | 8561 / 0.27 s | 12673 / 0.16 s | 11421 / 0.04 s |
| atlas shrank 6 | 55 / 3.98 s | 50 / 3.63 s | 68 / 3.23 s | 47 / 4.06 s | 65 / 2.57 s | 61 / 3.97 s | 48 / 3.48 s | 67 / 3.18 s |
| atlas shrank 7 | 46 / 1.97 s | 61 / 3.05 s | 52 / 2.28 s | 49 / 3.08 s | 53 / 2.75 s | 48 / 2.94 s | 65 / 2.75 s | 63 / 2.27 s |
| atlas shrank 8 | 15 / 8.73 s | 21 / 8.53 s | 20 / 7.79 s | 19 / 8.57 s | 15 / 8.90 s | 15 / 8.71 s | 15 / 8.64 s | 17 / 7.85 s |
| lunar_lockout 1 | 1421 / 0.32 s | 1455 / 0.28 s | 1393 / 0.57 s | 1602 / 0.34 s | 1495 / 0.36 s | 1459 / 0.37 s | 1448 / 0.32 s | 1384 / 0.58 s |
| lunar_lockout 2 | 616 / 0.42 s | 649 / 0.44 s | 836 / 0.31 s | 716 / 0.38 s | 547 / 0.46 s | 649 / 0.46 s | 672 / 0.43 s | 827 / 0.32 s |
| lunar_lockout 3 | 92 / 1.00 s | 94 / 1.01 s | 121 / 0.61 s | 96 / 0.76 s | 92 / 0.99 s | 113 / 0.94 s | 102 / 0.91 s | 166 / 0.69 s |
| lunar_lockout 4 | 1086 / 0.31 s | 1410 / 0.33 s | 1276 / 0.16 s | 1362 / 0.27 s | 1395 / 0.28 s | 1134 / 0.32 s | 1531 / 0.27 s | 1284 / 0.17 s |
| lunar_lockout 5 | 536 / 0.93 s | 547 / 1.08 s | 779 / 0.72 s | 594 / 0.99 s | 592 / 1.17 s | 606 / 1.08 s | 505 / 1.13 s | 806 / 0.72 s |
| lunar_lockout 6 | 102 / 0.82 s | 102 / 0.61 s | 143 / 0.55 s | 109 / 0.61 s | 103 / 0.69 s | 133 / 0.70 s | 133 / 0.69 s | 177 / 0.54 s |
| lunar_lockout 7 | 1631 / 0.18 s | 1612 / 0.18 s | 1473 / 0.11 s | 1668 / 0.19 s | 1589 / 0.23 s | 1608 / 0.18 s | 1663 / 0.23 s | 1483 / 0.09 s |
| lunar_lockout 8 | 701 / 0.47 s | 667 / 0.44 s | 833 / 0.23 s | 718 / 0.41 s | 718 / 0.46 s | 772 / 0.45 s | 726 / 0.51 s | 862 / 0.22 s |
| notsnake 1 | 64 / 0.13 s | 87 / 0.13 s | 90 / 0.09 s | 88 / 0.15 s | 68 / 0.17 s | 35 / 0.13 s | 65 / 0.13 s | 19 / 0.08 s |
| notsnake 2 | 65 / 0.13 s | 81 / 0.20 s | 56 / 0.08 s | 106 / 0.13 s | 85 / 0.10 s | 40 / 0.19 s | 119 / 0.16 s | 53 / 0.08 s |
| notsnake 3 | 94 / 0.16 s | 71 / 0.12 s | 60 / 0.07 s | 111 / 0.13 s | 72 / 0.11 s | 79 / 0.11 s | 64 / 0.16 s | 54 / 0.05 s |
| notsnake 4 | 38 / 0.16 s | 49 / 0.15 s | 60 / 0.05 s | 54 / 0.14 s | 57 / 0.13 s | 34 / 0.16 s | 51 / 0.11 s | 67 / 0.06 s |
| notsnake 5 | 117 / 0.19 s | 75 / 0.19 s | 114 / 0.08 s | 119 / 0.12 s | 128 / 0.19 s | 112 / 0.18 s | 106 / 0.17 s | 75 / 0.09 s |
| notsnake 6 | 95 / 0.20 s | 73 / 0.20 s | 55 / 0.09 s | 75 / 0.13 s | 72 / 0.23 s | 75 / 0.24 s | 38 / 0.19 s | 68 / 0.11 s |
| notsnake 7 | 75 / 0.13 s | 60 / 0.12 s | 52 / 0.05 s | 60 / 0.13 s | 76 / 0.11 s | 47 / 0.11 s | 56 / 0.10 s | 17 / 0.05 s |
| notsnake 8 | 78 / 0.22 s | 60 / 0.25 s | 39 / 0.11 s | 128 / 0.23 s | 67 / 0.24 s | 55 / 0.25 s | 81 / 0.23 s | 59 / 0.11 s |
| dungeon janitor 1 | 45 / 0.14 s | 31 / 0.10 s | 7 / 0.06 s | 43 / 0.11 s | 45 / 0.15 s | 30 / 0.16 s | 35 / 0.13 s | 7 / 0.08 s |
| dungeon janitor 2 | 33 / 0.24 s | 40 / 0.28 s | 8 / 1.71 s | 77 / 0.10 s | 60 / 0.10 s | 31 / 0.29 s | 43 / 0.14 s | 7 / 1.69 s |
| dungeon janitor 3 | 52 / 0.30 s | 37 / 0.38 s | 7 / 1.44 s | 35 / 0.38 s | 54 / 0.16 s | 42 / 0.34 s | 36 / 0.36 s | 7 / 1.44 s |
| dungeon janitor 4 | 62 / 0.51 s | 55 / 0.34 s | 8 / 1.05 s | 55 / 0.39 s | 59 / 0.18 s | 51 / 0.34 s | 40 / 0.31 s | 7 / 1.07 s |
| dungeon janitor 5 | 41 / 0.08 s | 34 / 0.09 s | 7 / 0.84 s | 38 / 0.08 s | 41 / 0.11 s | 43 / 0.09 s | 57 / 0.08 s | 7 / 0.84 s |
| dungeon janitor 6 | 38 / 0.43 s | 35 / 0.24 s | 7 / 1.49 s | 40 / 0.24 s | 56 / 0.33 s | 42 / 0.23 s | 36 / 0.34 s | 7 / 2.54 s |
| dungeon janitor 7 | 64 / 0.26 s | 52 / 0.19 s | 8 / 1.46 s | 95 / 0.39 s | 38 / 0.12 s | 34 / 0.27 s | 48 / 0.24 s | 7 / 1.46 s |
| dungeon janitor 8 | 43 / 0.19 s | 50 / 0.13 s | 7 / 1.31 s | 69 / 0.22 s | 58 / 0.16 s | 56 / 0.22 s | 39 / 0.17 s | 7 / 1.27 s |

The original engine replayed 1,348,007 distinct board/solution pairs summed across these matched runs.

## Generate-button fresh-seed comparison with the earlier preview

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

12 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Released CPU only | 28546 | 25322 | 12/12 | 0.75 s | 12/12 | 0.75 s |
| Release | 23158 | 20863 | 12/12 | 0.49 s | 12/12 | 0.49 s |
| Independent GPU seeds | 25169 | 22541 | 12/12 | 0.49 s | 12/12 | 0.49 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Released CPU only | Release | Independent GPU seeds |
|---|---:|---:|---:|
| sokoban_basic 1 | 1878 / 0.09 s | 307 / 0.21 s | 288 / 0.21 s |
| sokoban_basic 2 | 1628 / 0.21 s | 933 / 0.26 s | 1041 / 0.24 s |
| icecrates 1 | 5119 / 0.11 s | 3985 / 0.51 s | 4431 / 0.40 s |
| icecrates 2 | 7914 / 0.06 s | 6068 / 0.33 s | 7056 / 0.34 s |
| atlas shrank 1 | 9984 / 0.07 s | 9805 / 0.27 s | 10305 / 0.31 s |
| atlas shrank 2 | 38 / 2.73 s | 40 / 2.74 s | 40 / 3.05 s |
| lunar_lockout 1 | 1166 / 0.36 s | 1220 / 0.33 s | 1226 / 0.28 s |
| lunar_lockout 2 | 654 / 0.25 s | 572 / 0.33 s | 588 / 0.30 s |
| notsnake 1 | 111 / 0.09 s | 76 / 0.18 s | 64 / 0.19 s |
| notsnake 2 | 38 / 0.06 s | 53 / 0.11 s | 34 / 0.11 s |
| dungeon janitor 1 | 8 / 2.30 s | 49 / 0.42 s | 41 / 0.23 s |
| dungeon janitor 2 | 8 / 2.66 s | 50 / 0.20 s | 55 / 0.23 s |

The original engine replayed 150,886 distinct board/solution pairs summed across these matched runs.

## Generate-button Auto preset and isolated independent-seed comparison

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Initial transform selection

12 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Released CPU only | 16074 | 13737 | 12/12 | 0.75 s | 12/12 | 0.75 s |
| Release | 12194 | 10741 | 12/12 | 0.59 s | 12/12 | 0.59 s |
| Independent seeds | 12264 | 10682 | 12/12 | 0.69 s | 12/12 | 0.69 s |
| Staggered Auto presets | 11913 | 9561 | 12/12 | 0.60 s | 12/12 | 0.60 s |
| Independent seeds and staggered Auto presets | 14166 | 12266 | 12/12 | 0.63 s | 12/12 | 0.63 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Released CPU only | Release | Independent seeds | Staggered Auto presets | Independent seeds and staggered Auto presets |
|---|---:|---:|---:|---:|---:|
| sokoban_basic 1 | 940 / 0.11 s | 200 / 0.36 s | 216 / 0.35 s | 67 / 0.45 s | 47 / 0.37 s |
| sokoban_basic 2 | 1231 / 0.17 s | 798 / 0.15 s | 822 / 0.31 s | 786 / 0.17 s | 784 / 0.18 s |
| icecrates 1 | 3335 / 0.10 s | 2453 / 0.38 s | 2924 / 0.42 s | 2751 / 0.28 s | 2971 / 0.28 s |
| icecrates 2 | 4407 / 0.08 s | 3387 / 0.36 s | 3511 / 0.40 s | 4121 / 0.21 s | 3987 / 0.21 s |
| atlas shrank 1 | 4946 / 0.06 s | 4281 / 0.26 s | 3626 / 0.26 s | 3061 / 0.20 s | 5204 / 0.20 s |
| atlas shrank 2 | 17 / 3.96 s | 12 / 4.13 s | 11 / 4.79 s | 12 / 4.34 s | 10 / 4.90 s |
| lunar_lockout 1 | 829 / 0.30 s | 693 / 0.43 s | 750 / 0.41 s | 746 / 0.40 s | 757 / 0.40 s |
| lunar_lockout 2 | 314 / 0.63 s | 261 / 0.58 s | 261 / 0.70 s | 211 / 0.76 s | 260 / 0.64 s |
| notsnake 1 | 21 / 0.06 s | 21 / 0.11 s | 25 / 0.12 s | 34 / 0.05 s | 25 / 0.09 s |
| notsnake 2 | 20 / 0.08 s | 23 / 0.15 s | 29 / 0.15 s | 29 / 0.11 s | 27 / 0.10 s |
| dungeon janitor 1 | 7 / 2.44 s | 32 / 0.13 s | 49 / 0.25 s | 46 / 0.13 s | 53 / 0.10 s |
| dungeon janitor 2 | 7 / 1.05 s | 33 / 0.08 s | 40 / 0.16 s | 49 / 0.10 s | 41 / 0.12 s |

The original engine replayed 152,783 distinct board/solution pairs summed across these matched runs.

## Generate-button completed GPU witness comparison

These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.

### Starting-board mutation

12 comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.

| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |
|---|---:|---:|---:|---:|---:|---:|
| Release | 15196 | 13025 | 12/12 | 0.58 s | 12/12 | 0.58 s |
| Independent GPU seeds | 15869 | 13594 | 12/12 | 0.57 s | 12/12 | 0.57 s |
| Completed witness reuse | 14298 | 12567 | 12/12 | 0.55 s | 12/12 | 0.55 s |
| Independent seeds and witness reuse | 14771 | 13009 | 12/12 | 0.61 s | 12/12 | 0.61 s |

Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.

| Game and round | Release | Independent GPU seeds | Completed witness reuse | Independent seeds and witness reuse |
|---|---:|---:|---:|---:|
| sokoban_basic 1 | 235 / 0.28 s | 199 / 0.28 s | 164 / 0.30 s | 214 / 0.32 s |
| sokoban_basic 2 | 1429 / 0.20 s | 1309 / 0.20 s | 830 / 0.18 s | 821 / 0.20 s |
| icecrates 1 | 3003 / 0.48 s | 3590 / 0.48 s | 3152 / 0.45 s | 3585 / 0.47 s |
| icecrates 2 | 4478 / 0.40 s | 4755 / 0.42 s | 4610 / 0.34 s | 4227 / 0.45 s |
| atlas shrank 1 | 4549 / 0.27 s | 4373 / 0.27 s | 4037 / 0.27 s | 4450 / 0.29 s |
| atlas shrank 2 | 40 / 3.78 s | 49 / 3.69 s | 33 / 3.78 s | 39 / 4.17 s |
| lunar_lockout 1 | 932 / 0.19 s | 1036 / 0.17 s | 963 / 0.16 s | 901 / 0.20 s |
| lunar_lockout 2 | 414 / 0.60 s | 423 / 0.65 s | 385 / 0.38 s | 392 / 0.57 s |
| notsnake 1 | 26 / 0.13 s | 39 / 0.11 s | 30 / 0.11 s | 43 / 0.12 s |
| notsnake 2 | 32 / 0.10 s | 22 / 0.11 s | 32 / 0.16 s | 25 / 0.14 s |
| dungeon janitor 1 | 29 / 0.20 s | 32 / 0.22 s | 30 / 0.23 s | 39 / 0.24 s |
| dungeon janitor 2 | 29 / 0.38 s | 42 / 0.26 s | 32 / 0.20 s | 35 / 0.15 s |

The original engine replayed 142,627 distinct board/solution pairs summed across these matched runs.

## What changed

- The released renderer-worker and GPU-stream seed calculations both advance by 7,919. For one base with eight workers, 512 steady-state GPU contexts receive 71 distinct seeds. The independent-seed patch uses separate strides and preserves all 512 distinct seeds across 32-bit wraparound. It is tested separately with the shipped native and CUDA helpers.
- GPU discovery streams can take mutation parents from the same base’s shared collection. One policy keeps the highest-scoring boards. The other keeps a high scorer in each bin of edit distance and solution length. Both preserve the requested seed-parent probability and frozen cells. Each descendant receives its own MIS assessment.
- Direct board projection composes the two compiler object maps once and prepares the CUDA upload beside the request. The small-search option runs a bounded breadth-first search in the native scoring request while its previous turns remain cached.
- The greedy-scoring experiment moves an exact MIS scoring lane to CUDA. Its reference tests cover action order, expansion counts and paths. The live comparison below measures whether the extra device work pays for itself.

## Fixed-work checks

GPU input arrays agreed with the original worker on 171 boards across twelve games. The native small-search policy agreed with the reference on 144 scoring fixtures and replayed all 144 winning paths. At a cutoff of 64, 63 searches finished on the CPU and 81 were deferred.

| Requests in flight | Boards per trial | Worker projection | Direct projection | Preparation speedup |
|---:|---:|---:|---:|---:|
| 1 | 1728 | 72.49 ms | 3.04 ms | 23.9× |
| 24 | 1728 | 36.89 ms | 2.55 ms | 14.5× |

Projection timings are medians across five order-rotated repetitions of the same six-game workload. They cover only conversion to upload words.

## Reusing turns between candidate boards

Replaying the recorded native search graphs in forward and reverse board order exposed how often a later candidate requested an identical state and action. The 24 roots in each game share a rule set. These are potential avoided turns, measured before lookup and storage costs.

| Game | Requested transitions | Repeats with room for 4,096 entries | Repeats with room for 32,768 entries |
|---|---:|---:|---:|
| Cake Monsters | 44,712 | 4,470 | 7,032 |
| Pushy-V Pully-H | 25,347 | 2,725 | 5,574 |
| Castle Mouse | 19,410 | 0 | 0 |
| Bicycle-Kick Football | 11,865 | 440 | 510 |
| Smother | 16,778 | 0 | 0 |
| Cucumber Surprise | 1,652 | 318 | 318 |

## Shared mutation parents, six-game screen

Complete. 24 matched groups. 96 verified runs written.

| Configuration | Qualifying boards | Bases reaching four | Mean time to fourth | Best effort | Replayed paths |
|---|---:|---:|---:|---:|---:|
| Nine native producers | 13,056 | 30/36 | 3.237 s | 546.2 | 34,709 |
| Four native producers + cooperative GPU | 14,591 | 33/36 | 2.489 s | 1083.6 | 52,571 |
| Shared highest-effort parents | 21,748 | 36/36 | 1.779 s | 1509.5 | 60,421 |
| Shared parents by edits and solution length | 19,535 | 35/36 | 1.788 s | 1609.7 | 65,046 |

Four structurally different boards must each meet the difficulty threshold and differ from every earlier selection in at least two tiles or 2% of the grid, whichever is larger. Each base is followed in emission order. Misses contribute the full time budget.

| Configuration | Bases with four different options | Mean time to fourth different option |
|---|---:|---:|
| Nine native producers | 30/36 | 3.390 s |
| Four native producers + cooperative GPU | 33/36 | 2.646 s |
| Shared highest-effort parents | 36/36 | 1.827 s |
| Shared parents by edits and solution length | 35/36 | 1.826 s |

Qualifying boards by game.

| Game | Nine native producers | Four native producers + cooperative GPU | Shared highest-effort parents | Shared parents by edits and solution length |
|---|---:|---:|---:|---:|
| Cake Monsters | 99 | 1,038 | 3,095 | 2,564 |
| Pushy-V Pully-H | 712 | 3,678 | 5,317 | 4,262 |
| Castle Mouse | 2,758 | 1,569 | 1,703 | 1,652 |
| Bicycle-Kick Football | 336 | 219 | 706 | 518 |
| Smother | 3,496 | 5,033 | 5,255 | 4,968 |
| Cucumber Surprise | 5,655 | 3,054 | 5,672 | 5,571 |

## Board preparation and small-search routing

In progress. 6 matched groups. 46 verified runs written.

| Configuration | Qualifying boards | Bases reaching four | Mean time to fourth | Best effort | Replayed paths |
|---|---:|---:|---:|---:|---:|
| Nine native producers | 1,402 | 10/12 | 3.006 s | 874.4 | 5,003 |
| Four native producers + cooperative GPU | 2,379 | 10/12 | 2.899 s | 718.5 | 10,821 |
| Direct board projection | 2,594 | 11/12 | 2.947 s | 560.2 | 10,744 |
| Native BFS up to 32 expansions | 2,222 | 10/12 | 2.835 s | 480.5 | 10,734 |
| Native BFS up to 128 expansions | 2,332 | 10/12 | 3.007 s | 466.3 | 11,127 |
| Direct projection + native BFS up to 32 | 2,183 | 11/12 | 2.905 s | 860.2 | 10,686 |
| Direct projection + native BFS up to 128 | 2,393 | 10/12 | 3.175 s | 915.4 | 10,966 |

Qualifying boards by game.

| Game | Nine native producers | Four native producers + cooperative GPU | Direct board projection | Native BFS up to 32 expansions | Native BFS up to 128 expansions | Direct projection + native BFS up to 32 | Direct projection + native BFS up to 128 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Cake Monsters | 41 | 359 | 333 | 358 | 339 | 313 | 332 |
| Pushy-V Pully-H | 12 | 1,031 | 1,235 | 906 | 1,062 | 865 | 1,115 |
| Castle Mouse | 364 | 70 | 80 | 69 | 82 | 76 | 53 |
| Bicycle-Kick Football | 200 | 135 | 122 | 126 | 118 | 98 | 111 |
| Smother | 649 | 614 | 635 | 646 | 642 | 713 | 666 |
| Cucumber Surprise | 136 | 170 | 189 | 117 | 89 | 118 | 116 |

## GPU greedy scoring, six-game pilot

Complete. 6 matched groups. 18 verified runs written.

| Configuration | Qualifying boards | Bases reaching four | Mean time to fourth | Best effort | Replayed paths |
|---|---:|---:|---:|---:|---:|
| Four native producers + cooperative GPU | 5,898 | 12/12 | 1.557 s | 1821.8 | 14,691 |
| Always offload greedy scoring | 5,063 | 12/12 | 1.570 s | 1688.4 | 12,925 |
| Offload greedy under pressure | 5,758 | 12/12 | 1.592 s | 1735.2 | 14,713 |

Qualifying boards by game.

| Game | Four native producers + cooperative GPU | Always offload greedy scoring | Offload greedy under pressure |
|---|---:|---:|---:|
| Cake Monsters | 1,126 | 622 | 1,115 |
| Pushy-V Pully-H | 616 | 752 | 654 |
| Castle Mouse | 2,855 | 2,437 | 2,809 |
| Bicycle-Kick Football | 60 | 55 | 55 |
| Smother | 632 | 598 | 584 |
| Cucumber Surprise | 609 | 599 | 541 |

## Worker allocation on fresh bases

In progress. 6 matched groups. 18 verified runs written.

| Configuration | Qualifying boards | Bases reaching four | Mean time to fourth | Best effort | Replayed paths |
|---|---:|---:|---:|---:|---:|
| Nine native producers | 12,904 | 9/9 | 2.094 s | 1514.4 | 20,530 |
| Earlier hybrid | 6,701 | 9/9 | 1.396 s | 1360.0 | 28,095 |
| Per-game selection from screen | 11,737 | 9/9 | 1.377 s | 1837.7 | 30,946 |

Qualifying boards by game.

| Game | Nine native producers | Earlier hybrid | Per-game selection from screen |
|---|---:|---:|---:|
| Cake Monsters | 1,010 | 2,109 | 2,329 |
| Castle Mouse | 11,402 | 4,068 | 8,815 |
| Cucumber Surprise | 492 | 524 | 593 |

## Earlier six-game scheduling screen

Complete. 36 matched groups. 180 verified runs written.

| Configuration | Qualifying boards | Bases reaching four | Mean time to fourth | Best effort | Replayed paths |
|---|---:|---:|---:|---:|---:|
| Nine native producers | 19,028 | 47/54 | 2.054 s | 799.1 | 40,748 |
| Earlier hybrid | 18,388 | 49/54 | 2.362 s | 1029.0 | 59,943 |
| Cooperative GPU transfers | 19,797 | 49/54 | 2.167 s | 1122.2 | 65,391 |
| Four native producers + cooperative GPU | 22,329 | 51/54 | 2.004 s | 998.8 | 65,336 |
| Wider GPU pool | 20,935 | 50/54 | 2.203 s | 1370.2 | 65,400 |

Qualifying boards by game.

| Game | Nine native producers | Earlier hybrid | Cooperative GPU transfers | Four native producers + cooperative GPU | Wider GPU pool |
|---|---:|---:|---:|---:|---:|
| Cake Monsters | 685 | 2,963 | 3,464 | 3,066 | 3,213 |
| Pushy-V Pully-H | 1,081 | 8,618 | 9,068 | 6,403 | 8,855 |
| Castle Mouse | 9,206 | 2,748 | 2,808 | 6,601 | 5,106 |
| Bicycle-Kick Football | 913 | 305 | 342 | 383 | 403 |
| Smother | 5,236 | 2,701 | 3,081 | 4,223 | 2,292 |
| Cucumber Surprise | 1,907 | 1,053 | 1,034 | 1,653 | 1,066 |

## Four-second packaged-backend preflight

Complete. 2 matched groups. 6 verified runs written.

| Configuration | Qualifying boards | Bases reaching four | Mean time to fourth | Best effort | Replayed paths |
|---|---:|---:|---:|---:|---:|
| Released standalone CPU+GPU | 83 | 2/2 | 0.884 s | 3148.9 | 1,337 |
| Direct projection + native BFS up to 32 | 253 | 2/2 | 0.664 s | 6324.4 | 3,107 |
| Four native producers + cooperative GPU | 222 | 2/2 | 0.702 s | 5284.6 | 2,626 |

Qualifying boards by game.

| Game | Released standalone CPU+GPU | Direct projection + native BFS up to 32 | Four native producers + cooperative GPU |
|---|---:|---:|---:|
| Pushy-V Pully-H | 49 | 97 | 89 |
| Cucumber Surprise | 34 | 156 | 133 |

## Reproducing the comparisons

To try ordinary Generate with independent GPU seeds, launch the preview below. Use StaggeredPresets to spread the first Auto transforms across GPU streams or SeedsAndPresets to combine the two changes. These modes use the released native and CUDA helpers.

```powershell
./gpu/experiments/mis95-overnight-dec03/launch-trial.ps1 -Mode IndependentSeeds
```

Launch the standalone preview with the command below, select the native backend and press Generate. This launch explicitly enables repeated mutation. Use -Mode Private for repeated mutation with private parents, or -Mode SeedOnly for the ordinary starting-board transform. Each policy has a separate preview profile. Append a game filename with the -Game option.

```powershell
./gpu/experiments/mis95-overnight-dec03/launch-trial.ps1 -Mode SharedBest
```

The Windows project contains the experimental package builders, frozen inputs and replay receipts. From its root, the following commands regenerate this report and inspect the active run.

```powershell
node gpu/experiments/mis95-overnight-dec03/study-report.cjs
Get-Content tmp/mis95-overnight-dec03/night-supervisor.json
```

The packaged variants live in build/mis95-parents, build/mis95-routing and build/mis95-online. The runner records the selected configuration and emits a compressed stream of boards and solutions for each verified cell. The six search fixtures and the six additional authored games cover this machine and the sampled seeds.
