# Opt-in desktop hybrid pilot

The hybrid produced four structurally faithful harder boards in both Sponge trials. Search did so in one. Across the two five-second windows the hybrid increased the faithful count from **7 to 27** while the unrestricted count fell from **91 to 40**. Seven of the hybrid's eight first faithful examples shared exactly the same 38-input solution. I would keep this experimental and check diversity of play before making any default change.

## Matched trials

Each row is one five-second Generate window. Times are milliseconds from Generate to the first set of four qualifying boards. A timeout means fewer than four mutually separated qualifying boards by 5,000 ms. Counts include all distinct harder boards in that window. Peak is the largest observed MIS effort. The two peak columns follow the same filters as the two count columns.

| Start | Arm | Four unrestricted | Four faithful | Unrestricted count | Faithful count | Unrestricted peak | Faithful peak |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Sponge A | Search | 732 | timeout | 40 | 0 | 6,434 | — |
| Sponge A | Hybrid | 2,169 | 3,267 | 16 | 10 | 1,611 | 1,611 |
| Sponge B | Search | 575 | 2,098 | 51 | 7 | 7,432 | 852 |
| Sponge B | Hybrid | 786 | 983 | 24 | 17 | 1,673 | 1,673 |
| Elephant | Search | 113 | 113 | 391 | 162 | 8,506 | 8,506 |
| Elephant | Hybrid | 144 | 189 | 521 | 380 | 25,643 | 25,643 |
| Microban | Search | 50 | 50 | 3,261 | 1,931 | 27,206 | 2,135 |
| Microban | Hybrid | 49 | 49 | 3,520 | 3,501 | 4,548 | 4,548 |

- **Unrestricted** counts every distinct original-engine-validated board arriving from either CPU or GPU with MIS effort strictly above that of the seed. It includes both hybrid lanes, including candidates that fail structural checks. Deduplication is by grid within a run. Counts summed across seeds may include the same board twice.
- **Faithful** applies an additional independent check to those same arrivals in both arms. Every specified object must belong to a complete translated copy, with exactly the seed's number of copies and no extra fragments. Weighted sums must match the seed, modulo the supplied modulus if present. These are generation preferences. They do not prove solvability or mechanic use.
- **Four** requires every pair to differ on at least the larger of two tiles and 2% of the board rounded up. These times measure candidate availability. The desktop UI did not filter or reorder cards in this test. Only two boards from each hybrid Sponge unrestricted quartet passed the structural test.
- **Refinement** is recorded separately. All Sponge counts and times above were fully refined. Fully refined faithful counts were 115 → 234 on Elephant and 344 → 1,435 on Microban. Raw counts above include deferred refinement when present. All 15,577 distinct board and solution pairs counted within their respective runs passed independent released-engine replay. There were zero GPU errors. All 4,577 guided solved arrivals passed the independent structural audit, including easier results and repeats.

## What changed in the earliest faithful quartets

- **The sponge what lights up the seafloor**, level index 1, seed effort 503. The check covered the 2×2 player with a thin overlay on each quadrant, all three 2×2 crates, and the seed's mass of four. Search A missed four. Of its 40 harder boards, 18 failed the player check, 33 failed the crate check and 18 failed mass, with overlap. Search B's faithful quartet comprised four wall removals with three different solution strings. Hybrid A changed only walls on all four. Hybrid B moved the complete player with all four overlays once and edited walls on the other three. All seven wall edits had identical solution strings. The translated player took 39 inputs. The guided mutation counters recorded 211 proposed translations and four harder translation results across both windows. The gain cannot be attributed to translations alone.
- **Put the logs in the water, elephant!**, index 4, effort 129. The check covered the entire irregular 15-cell player, including repeated object IDs. Search added a log once and edited walls three times. Hybrid edited walls four times. The solution strings were distinct in three Search and two hybrid examples. The hybrid improved yield and peak, with a slower first faithful quartet.
- **Microban**, index 1, effort 280. This count-only control preserved the seed's two crates. Search made three wall edits and one player and crate move. Hybrid made two wall-only edits, one target, player and wall edit, and one player and wall edit. The hybrid had four distinct input strings against two in Search. No group translation was available.

Exact input strings are a cheap screen for repeated play. They do not establish that a mechanic was necessary. The next comparison should keep the existing metrics and count how many faithful options have different validated paths or different mechanic events. Compute these on already solved finalists outside the search loop first.

## Implementation and evidence

[The plan](plan.json) fixes the cases. [The evidence](evidence.json) records the board and script hashes, specs, seeds, clock, lane counters, witnesses, replay counts and build identities. [Full local receipts](../../../../tmp/mis95-throughput/gallery/auto-search-hybrid-paired) include the boards, solution strings and supervisor log. [The report](report.cjs) reads these receipts offline. Pass `--details` to print per-quartet object changes and solution hashes.

The trial used the frozen Search build as control. The hybrid used four ordinary Auto jobs and four guided Search jobs, with one full-budget job per lane plus matched scouts. They share baseline work and per-role duplicate windows. Guided rewards and parents are isolated. One extra guided arm translates a whole group after checking board bounds, frozen tiles and occupied collision layers. Ordinary guided proposals must also preserve the chosen structure. Original game rules, solver, scoring, refinement and validation remain unchanged. The trial bundles these changes, so it cannot isolate each one's effect.

The timed fixtures used local authored boards and supplied count terms. The subsequent Mac exports matched all coordinates and object sets after sorting, including overlays. The extra thin parity condition is implied by preserving twice the thick count plus the thin count. All ten Sponge and eight Elephant authored starts tiled exactly, and the Mac exports reproduced the saved quartets' classifications. No rerun was needed. Microban's crate count was an experimental design choice.

Run on 20 December 2026 local time, Windows 11 Pro 10.0.26300, DESKTOP-JGRH0EH, AMD Ryzen 7 7800X3D, NVIDIA GeForce RTX 4080 SUPER, driver 617.42, Node 22.12.0. Seven CPU workers and GPU assistance were warmed for each cell. The order was Search then Hybrid for Sponge A and Microban, reversed for Elephant and Sponge B. Seeds were 834327034 and 2882744135 for Sponge, 2472575568 for Elephant and 3088601353 for Microban. This small pilot is sensitive to scheduling noise and cannot estimate a gallery-wide speedup.

Only this experiment and its temporary stage were added. There is no launcher or default change. On the specified desktop, after checking the host, ownership files, workers and latest receipt, `node live.cjs --paired` from this folder runs or resumes the fixed plan under the existing six-minute supervisor. It reuses matching completed receipts. An optional directory argument selects a separate import run with per-index JSON files. `node --test test.cjs` runs the offline checks.
