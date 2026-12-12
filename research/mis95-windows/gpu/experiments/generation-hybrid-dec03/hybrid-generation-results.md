# PuzzleScript level generation experiments

AMD Ryzen 7 7800X3D and NVIDIA GeForce RTX 4080 SUPER, 3 December 2026.

The hybrid with cached native turns and compact GPU nodes produced 913 distinct difficulty-qualified boards in the median six-game round and 839 in the repeat. Cached C++ produced 312. That gives 2.69–2.93× the qualifying output at the same time budget. The initial hybrid reached four qualifying boards on 57 bases and C++ on 14.

Increasing pool width using the compact allocation raised coverage from 472 to 504 bases in the paired repeat. Qualifying yield fell from 839 to 786. Castle Mouse benefited most from the wider pool.

The largest repeatable fixed-work native gain came from sharing successors between score lanes. It accelerated the six-family workload 1.78×. On Castle Mouse the GPU-specific gain came from spending the freed key space on concurrent searches. In the interactive rerun, loaning producer slots as part of the combined hybrid gave 1,148 qualifying boards against 252 with all nine native producers active. Single-base Cucumber Surprise favored the native producers.

## Five seconds of bulk generation

Each column is the median of three complete rounds. Each round gives each of six games five seconds on 129 base boards. A qualifying board is distinct within its base, independently replayable, and has MIS effort at or above the frozen threshold for that base. A miss contributes five seconds to the restricted mean time to the fourth qualifying board. The 774 assignments include every miss.

| Configuration | Bases with any output | Distinct boards | Qualifying boards | Bases with one qualifying | Bases with four qualifying | Mean time to fourth, capped |
|---|---:|---:|---:|---:|---:|---:|
| C++ (9 workers) | 312 | 1,157 | 247 | 160 | 7 | 4.987 s |
| C++ (9 workers), shared turns | 328 | 1,431 | 312 | 187 | 14 | 4.977 s |
| Existing hybrid | 471 | 2,684 | 699 | 260 | 45 | 4.876 s |
| Hybrid, shared native turns | 471 | 3,476 | 858 | 283 | 55 | 4.834 s |
| Hybrid, compact GPU nodes | 466 | 2,604 | 686 | 256 | 40 | 4.870 s |
| Hybrid, both changes | 474 | 3,613 | 913 | 282 | 57 | 4.843 s |

The improved C++ control is the fair comparison for further GPU work. Matched difficulty uses the geometric mean of the best-effort ratios on the same base and trial, restricted to base/trials where both configurations found an output.

| Configuration | Reference | Matched base/trials | Best effort ratio |
|---|---|---:|---:|
| Existing hybrid | C++ (9 workers) | 871 | 1.137× |
| Hybrid, both changes | C++ (9 workers), shared turns | 916 | 1.221× |
| Hybrid, both changes | Existing hybrid | 1,368 | 1.102× |
| C++ (9 workers), shared turns | C++ (9 workers) | 923 | 1.098× |

### Qualifying boards by game

Each cell is a median across three trials. Family medians need not sum to the median of the complete rounds.

| Game | C++ | Cached C++ | Existing hybrid | Hybrid cache | Compact only | Both |
|---|---:|---:|---:|---:|---:|---:|
| cakemonsters.txt | 2 | 2 | 94 | 127 | 92 | 131 |
| Pushy-V Pully-H.txt | 15 | 13 | 258 | 280 | 249 | 315 |
| castlemouse.txt | 75 | 92 | 91 | 97 | 88 | 96 |
| Bicycle-Kick Football.txt | 31 | 38 | 41 | 50 | 40 | 52 |
| smother.txt | 50 | 66 | 92 | 137 | 92 | 147 |
| Cucumber Surprise.txt | 75 | 102 | 122 | 150 | 121 | 158 |

## Identical fixed work

The native test compares all scoring lanes on 24 fixed boards per game. The GPU test compares 24 simultaneously submitted, bounded ordered BFS searches per game against independent native BFS. Times are median wall milliseconds across three repeats. Every fixed comparison includes status, applicable paths and expansion counts. Native comparisons also include effort and individual lane counts.

| Game | Native full (ms) | Native cached (ms) | Native speedup | GPU full (ms) | GPU compact (ms) | Key bytes, full → compact |
|---|---:|---:|---:|---:|---:|---:|
| cakemonsters.txt | 940.6 | 664.0 | 1.42× | 60.1 | 59.5 | 864 → 224 |
| Pushy-V Pully-H.txt | 213.5 | 213.1 | 1.00× | 38.8 | 38.4 | 960 → 256 |
| castlemouse.txt | 1999.8 | 953.1 | 2.10× | 1388.6 | 1398.3 | 5,280 → 1,696 |
| Bicycle-Kick Football.txt | 924.1 | 448.1 | 2.06× | 746.2 | 751.7 | 1,368 → 248 |
| smother.txt | 667.0 | 378.0 | 1.76× | 116.3 | 116.0 | 1,212 → 340 |
| Cucumber Surprise.txt | 46.1 | 36.5 | 1.26× | 15.3 | 16.0 | 1,152 → 320 |

## Interactive generation

Each warm arm ran three trials on one and two simultaneous bases in Cake Monsters and Cucumber Surprise. This gives 18 base/trials per arm. The CPU-saturation comparison reran the combined hybrid alongside nine active C++ producer streams. The default CPU scheduler starts one producer per assigned base. All CPU variants here use the turn cache.

| Configuration | Qualifying boards | Hit one | Hit four | Restricted first | Restricted fourth |
|---|---:|---:|---:|---:|---:|
| Cached native, default scheduler | 94 | 9/18 | 8/18 | 2.958 s | 4.138 s |
| Existing hybrid | 284 | 13/18 | 11/18 | 2.001 s | 2.683 s |
| Hybrid, loan idle workers | 1,002 | 15/18 | 13/18 | 1.587 s | 2.581 s |
| Hybrid, shared parents | 377 | 13/18 | 11/18 | 2.046 s | 2.562 s |
| Hybrid, cache + compact nodes + loans | 1,124 | 15/18 | 14/18 | 1.512 s | 2.571 s |

### Same nine active CPU workers

| Configuration | Qualifying boards | Hit one | Hit four | Restricted first | Restricted fourth |
|---|---:|---:|---:|---:|---:|
| Cached native, all nine producer streams | 252 | 12/18 | 12/18 | 2.254 s | 2.959 s |
| Hybrid, cache + compact nodes + loans | 1,148 | 16/18 | 13/18 | 1.467 s | 2.526 s |

### One and two bases in each game

The counts below sum the qualifying boards for three trials, including both bases in the two-base rows.

| Game | Bases | Existing hybrid | Worker loans alone | Shared parents alone | Combined | Saturated CPU (rerun) | Combined (rerun) |
|---|---:|---:|---:|---:|---:|---:|---:|
| cakemonsters.txt | 1 | 80 | 532 | 129 | 547 | 87 | 569 |
| cakemonsters.txt | 2 | 152 | 385 | 155 | 453 | 77 | 453 |
| Cucumber Surprise.txt | 1 | 4 | 16 | 11 | 16 | 45 | 10 |
| Cucumber Surprise.txt | 2 | 48 | 69 | 82 | 108 | 43 | 116 |

### Process-cold five-second editor runs

Two trials per game, one base at a time. The deadline includes session creation, compilation and the first assignment. Files were already present in the operating system cache.

| Configuration | Qualifying boards | Hit one | Hit four | Restricted first | Restricted fourth |
|---|---:|---:|---:|---:|---:|
| Cached native, default scheduler | 20 | 3/4 | 2/4 | 2.453 s | 4.595 s |
| Hybrid, cache + compact nodes + loans | 299 | 4/4 | 4/4 | 1.463 s | 3.100 s |

## GPU scheduling follow-up

Three paired trials per game. The control in this table enables native turn sharing and compact nodes. The storage-credit arm lets the pool planner spend the freed key space. The grouped arm also schedules independent CUDA blocks by input action. The full-native-scoring arm keeps guided GPU discovery and runs every difficulty lane through one cached C++ assessment.

| Game | Variant | Covered bases | Distinct boards | Qualifying boards | Hit four |
|---|---|---:|---:|---:|---:|
| cakemonsters.txt | Hybrid, both changes | 34 | 413 | 123 | 9 |
| cakemonsters.txt | Compact nodes with storage credited | 36 | 399 | 111 | 8 |
| cakemonsters.txt | Storage credited, grouped actions | 37 | 425 | 119 | 8 |
| cakemonsters.txt | GPU discovery, full cached native scoring | 36 | 311 | 90 | 9 |
| castlemouse.txt | Hybrid, both changes | 102 | 250 | 94 | 3 |
| castlemouse.txt | Compact nodes with storage credited | 120 | 388 | 142 | 11 |
| castlemouse.txt | Storage credited, grouped actions | 121 | 386 | 141 | 9 |
| castlemouse.txt | GPU discovery, full cached native scoring | 104 | 271 | 105 | 5 |

| Fixed BFS with storage credited | Original block order | Grouped by action |
|---|---:|---:|
| cakemonsters.txt | 59.3 ms | 58.7 ms |
| castlemouse.txt | 1408.7 ms | 1406.8 ms |

### Crediting storage across all six games

The two-game placement test and the four-game confirmation use the same rebuilt executable and matched seeds. The CPU and existing hybrid references come from the original six-game ablation.

| Configuration | Coverage | Distinct boards | Qualified | Hit one | Hit four | Restricted fourth |
|---|---:|---:|---:|---:|---:|---:|
| C++ (9 workers), shared turns | 328 | 1,431 | 312 | 187 | 14 | 4.977 s |
| Existing hybrid | 471 | 2,684 | 699 | 260 | 45 | 4.876 s |
| Hybrid, both changes | 472 | 3,349 | 839 | 280 | 52 | 4.846 s |
| Compact nodes with storage credited | 504 | 3,189 | 786 | 300 | 54 | 4.842 s |

| Game | CPU qualified | Compact control qualified | Credit qualified | CPU hit four | Compact control hit four | Credit hit four |
|---|---:|---:|---:|---:|---:|---:|
| cakemonsters.txt | 2 | 123 | 111 | 0 | 9 | 8 |
| Pushy-V Pully-H.txt | 13 | 271 | 215 | 0 | 21 | 20 |
| castlemouse.txt | 92 | 94 | 142 | 4 | 3 | 11 |
| Bicycle-Kick Football.txt | 38 | 52 | 57 | 0 | 2 | 1 |
| smother.txt | 66 | 141 | 139 | 1 | 7 | 6 |
| Cucumber Surprise.txt | 102 | 167 | 141 | 7 | 13 | 11 |

The Castle Mouse receipts show 8 discovery slots before storage credit and 32 afterwards. Both runs reserve 4,096 nodes per slot. The pool-shape counts are included with the measurements.

## Verification

Independent original-engine replay checked 163,857 winning claims across the bulk and follow-up cohorts, covering 32,392 paths after deduplication within each family/cohort. The separate scoring audit checked 24,949 board/cap attempts against the native BFS reference. These counts can include the same board in different cohorts.

An additional 225 capped assessments compared the changed helper directly to the shipped executable. The live reassignment test expanded one assignment to seven, then replaced the revision and cleared the session. It observed 0 stale candidate events and independently replayed 277 distinct board/path pairs.

The results cover the six authored games and the specified hardware. The runtime guards and fixed-work tests cover the eligible deterministic paths exercised by these fixtures. GPU measurements report resident key sizes and elapsed wall time. All variants ran as isolated experimental builds.

The reproduction commands, frozen thresholds, per-trial measurements and source variants are in this experiment directory.
