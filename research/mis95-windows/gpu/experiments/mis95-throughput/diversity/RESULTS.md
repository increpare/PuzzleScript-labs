# Solution diversity across the gallery and PedroPSI

**Use two-way cross-replay on a shortlist. Keep diversity feedback experimental.** Transferable solutions are common across both collections. In the new 15-game sample, steering the generator with these signals increased the mean wait for four verified challenges from 735 to 900 ms. The control won 9 comparisons, feedback won 4 and both timed out on 2.

## How much do the original four suggestions repeat?

I took the first visually separated quartet from the original five-second Search receipts, one start for every comparable game. In each quartet the released engine played every saved solution against every board. All 336 solutions won their own boards. There were 1,008 directed checks against other boards.

| Archived starts | Reached four | At least one solution transferred | Four different input strings | Transfer despite four different strings |
| --- | ---: | ---: | ---: | ---: |
| Gallery, 65 | 63 | 54 | 28 | 19 |
| PedroPSI, 23 | 21 | 17 | 8 | 4 |
| Combined, 88 | 84 | **71** | 36 | **23** |

Of 504 board pairs, 130 shared an input string. Another 141 had different strings but at least one solution transferred. In 126 of those 141 cases it worked in only one direction. Checking both directions matters. Across the 84 quartets, the largest mutually nontransferable subset had size one in 27, two in 25, three in 19 and four in 13.

These are the earlier unrestricted first four. They answer how often visually different candidates share a solution. A larger pool can supply replacements. This replay check does not measure new generation latency. The four missing quartets were Tidy the Cafe!, Unconventional Guns, Gloves and Boots, and Ball smashs blocks.

[The portable selector](portable.cjs) skips identical inputs, then tests only pairs needed for the highest-ranked viable subset. Simulating it against the complete replay matrices gave exactly the same choices as exhaustive selection on all 84 quartets, using 530 of 1,008 directed checks. It also matched on twelve earlier eight-board samples, using 175 of 672 checks. Those eight-board samples are the first eight refined faithful arrivals in the development trials, rather than a live top-eight ranking. Replay counts do not measure elapsed time. Use this as an optional ranking preference, with remaining candidates available if fewer than four qualify.

## New paired CPU and GPU trials

Both arms run the same strict selector on solved, fully refined, harder boards. A quartet needs pairwise tile separation, distinct paths, distinct object interactions and two-way rejection of the saved solutions. The feedback arm also uses successful paths and interactions when choosing parents and edits. The direct comparison tests this extra feedback. It does not isolate the cost of the selector itself.

| Games | Four by 2.5 seconds, control → feedback | Capped mean ms | Capped median ms | Unrestricted harder boards | Fully refined harder boards |
| --- | ---: | ---: | ---: | ---: | ---: |
| 9 gallery | 9 → 8 | 643 → 922 | 345 → 370 | 7,127 → 7,418 | 3,473 → 3,455 |
| 6 PedroPSI | 4 → 4 | 874 → 867 | 80 → 60 | 11,623 → 10,971 | 3,220 → 3,278 |
| 15 total | **13 → 12** | **735 → 900** | **193 → 217** | 18,750 → 18,389 | 6,693 → 6,733 |

One matched seed per title, with alternating order. Timeouts contribute 2,500 ms to both capped statistics. None of these 15 titles were used in diversity development. They come from three starting-effort bands in each collection. The times below include live replay and selection. Parentheses give the size of the best verified set when a run timed out.

| Title | Control ms | Feedback ms | Unrestricted count | Refined count |
| --- | ---: | ---: | ---: | ---: |
| Coin Counter | 969 | 2,307 | 472 → 785 | 270 → 490 |
| Take Heart Lass | 96 | 106 | 1,887 → 1,878 | 687 → 574 |
| 🍡 -ooo- 🍡 | 165 | 166 | 539 → 554 | 413 → 391 |
| MC Escher's Equestrian Armageddon | 122 | 186 | 3,053 → 2,937 | 1,203 → 1,088 |
| 2D Whale World | 193 | 217 | 274 → 267 | 212 → 206 |
| Memories Of Castlemouse | 2,341 | timeout (3) | 448 → 459 | 290 → 259 |
| Heroes of Sokoban III: The Bard and The Druid | 345 | 370 | 109 → 129 | 101 → 125 |
| Lightdown | 606 | 550 | 139 → 176 | 128 → 146 |
| Clearing Space | 948 | 1,894 | 206 → 233 | 169 → 176 |
| GDD301 Demo Game | 40 | 38 | 4,865 → 5,148 | 1,203 → 1,259 |
| 2020 | 107 | 73 | 1,848 → 1,702 | 647 → 589 |
| It Takes Two Coats | 53 | 43 | 513 → 539 | 420 → 434 |
| 3x3 RBG tilt mazes | timeout (0) | timeout (0) | 43 → 40 | 36 → 40 |
| Gem Socketeer | timeout (1) | timeout (2) | 14 → 14 | 14 → 14 |
| Attaching Targets | 45 | 47 | 4,340 → 3,528 | 900 → 942 |

Coin Counter supplied 47 → 94 distinct refined input strings. Cross-replay rejected 2 of 13 tested pairs in control and 59 of 112 with feedback. Clearing Space added only seven refined boards while taking almost twice as long to get four verified challenges. Castlemouse exceeded the live archive's capacity in both runs. Overall 200 control and 318 feedback offers were skipped at the queue or archive limit. These counts include repeated offers. A timeout is inconclusive.

3x3 RBG tilt mazes produced solved boards but no usable interaction traces. Its balls are controlled as players. The current measure deliberately ignores player movement, a blind spot for games where relative movement among several players is itself the puzzle. A practical fallback is cross-replay alone, labelled as such. Gem Socketeer yielded only two distinct refined solution strings in control and four with feedback, with 19 of 25 tested feedback pairs failing cross-replay.

The 30 wider cells independently passed 56,350 original-engine solution replays. The released engine also confirmed every selected cross-replay matrix. No GPU errors were recorded. This sample is too small to estimate a reliable universal speedup or to distinguish very small per-game differences from timing noise.

## Development checks

A first four-window probe exposed a bookkeeping object that followed the player. The revised trace ignores positional changes for non-movers, captures validated frames in a single pass, and allows matching complete goal footprints to move as a unit. The subsequent three-title study used a five-second window per arm. The earlier composite-focused improvements did not generalize to the wider sample.

| Development title | Strict successes, control → feedback | Capped mean ms | Fully refined faithful boards |
| --- | ---: | ---: | ---: |
| The sponge what lights up the seafloor, 4 seeds | 1 → 4 | 4,595 → 2,179 | 52 → 71 |
| Microban, 1 seed | 1 → 1 | 133 → 131 | 1,533 → 1,543 |
| Elephant, 1 seed before extra layout check | 1 → 1 | 260 → 207 | 300 → 329 |

Three of the four Elephant feedback selections and one control selection overlapped a wall on a different layer. All passed the original game and shape checks. None of eight authored starts had that overlap. The new placement preference excludes it from both finalists and replay feedback. In the separate recheck, control found four in 451 ms and feedback in 724 ms. Both sets were clear. The matching counts were 277 of 358 fully refined boards in control and 183 of 296 with feedback. This preference applies to the starting layout only.

## Evidence and reproduction

Windows 11 Pro 10.0.26300, DESKTOP-JGRH0EH, AMD Ryzen 7 7800X3D, NVIDIA GeForce RTX 4080 SUPER, driver 617.42, Node 22.12.0. Measurements on 20 December 2026 local time used one local supervisor, seven warmed CPU workers and GPU assistance. The timer starts at Generate. Independent verification runs after timing. No default, launcher, web app or solver legality changes.

- [Method and limitations](METHOD.md) and [portable shortlist selection](portable.cjs)
- [Wide results](wide-evidence.json), [saved first-four and first-eight matrices](shelf-evidence.json), [development results](evidence.json)
- Local receipts for [wide trials](../../../../tmp/mis95-throughput/gallery/auto-search-diversity-wide), [archived replays](../../../../tmp/mis95-throughput/gallery/auto-search-diversity-shelf), [development](../../../../tmp/mis95-throughput/gallery/auto-search-diversity-paired) and [first probe](../../../../tmp/mis95-throughput/gallery/auto-search-diversity-probe)
- Offline commands from this directory are `node --test test.cjs ../hybrid/test.cjs`, `node wide-report.cjs`, `node shelf-report.cjs` and `node report.cjs`. For supervised runs on the prescribed desktop only, check the host, workers, ownership and last receipt first. The separate entry points are `node wide.cjs --paired`, `node replay-shelf.cjs --archive` and `node live.cjs --paired`. Each resumes matching receipts. Run only one at a time.
