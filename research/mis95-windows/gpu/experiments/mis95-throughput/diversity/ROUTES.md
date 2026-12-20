# Different solutions under stronger replay checks

The updated ranking found four qualifying suggestions for **42 of 83** games. The previous ranking marked four for 51 games, but only **9 of those groups** met the stronger standard. The previous and new rankings received the same effort-ordered candidate pools. This measures selection from saved CPU+GPU output. It does not measure live time to four.

| Games with four suggestions | Gallery (62) | PedroPSI (21) | Total (83) |
| --- | ---: | ---: | ---: |
| Previously marked, under the old rules | 43 | 8 | 51 |
| Previous picks passing all available new checks | 6 | 3 | 9 |
| Reselect with stronger checks from up to 8 | 19 | 5 | 24 |
| Reselect from up to 16 | 32 | 7 | 39 |
| Reselect from up to 24 | 35 | 7 | 42 |

Raking Sokoban, Some lines were meant to be crossed and Kettle needed candidates beyond the first 16. The PedroPSI archive has at most 16 candidates per game, so it only tests the first expansion. Among the 82 games with a verified solution for the starting board, 41 produced four passing picks, up from 9. On Deadly Cat Maze the original search hit its cap. Testing the available direction still caught nine solutions that won the original. This was the one correctness issue discovered using PedroPSI, so it is a cross-check with a disclosed fix.

## What counts

All candidates beat the original's recorded MIS effort. An effort increase does not imply a harder human puzzle. These archives predate the current structure labels, so this study makes no claim about preserving authored shapes. In the UI, intact structures and high effort get priority, and unmarked boards remain available in the eight visible slots.

The original rules validate each saved solution up to the first win. Level-start rules and automatic AGAIN turns settle before observations. A candidate is demoted if its route reaches the settled original start before winning, if its saved solution also wins the original, or if a verified original solution also wins it. The original board is available for comparison even while the original solver is busy.

Between selected boards, require at least two tiles or 2% of the grid rounded up, whichever is larger, and no solution transfer in either direction. A verified winning input prefix rules out a pair immediately. Compare each route with the original solution when available and with other selected routes. Exclude a shared contiguous sequence of changes covering at least 75% of the shorter route and at least four changes. One token describes all object additions and removals at their grid locations on one settled turn. Ignore turns with no changes. Moving unrelated scenery cannot disguise the same sequence of edits. This heuristic may still miss a translated puzzle or alternate solutions. It cannot prove a mechanic is required.

| Overlapping reasons | Gallery, 1,071 boards | PedroPSI, 253 boards |
| --- | ---: | ---: |
| Candidate solution wins original | 572 | 164 |
| Original solution wins candidate | 363 | 101 |
| Long shared run with original | 204 | 45 |
| Route reaches original start | 16 | 6 |

In 15 games at least two previous picks shared a long sequence of changes. In 16 games no board qualified even after widening. For example, every saved solution for Manic Ammo, Mad Queens, Spacekoban and Gem Socketeer also won its original. These are limits of the sample.

## Cost on the Windows study PC

Windows 11 Pro 10.0.26300, DESKTOP-JGRH0EH, AMD Ryzen 7 7800X3D, NVIDIA GeForce RTX 4080 SUPER, driver 617.42, Node 22.12.0. The selector runs JavaScript on a separate worker in the workbench, independent of the desktop solver. Times below measure the selector function on the compiled game, outside the UI. They exclude loading, solving the original, compilation, worker messaging and audit time.

| Paired comparison | Median gallery ms | Median PedroPSI ms | Combined median ms | Worst ms | Validation calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previous selector, 8 | 22.73 | 5.54 | 19.39 | 644 | 1,840 |
| Stronger selector, 24 | 44.77 | 8.53 | 33.55 | 1,596 | 3,748 |
| Stronger selector, 24 with winning prefixes and original board first | 40.97 | 6.77 | 31.86 | 1,600 | 3,295 |

One cold selection per game per version with order rotated, followed by one immediate identical request. The final pass reorganized the replay cache by board and checked for winning prefixes before replaying. It also tried candidate solutions on the original first, allowing reuse when multiple candidates have the same inputs. That saved 453 calls and 6.4% of total selector time versus the initial stronger version. Both stronger versions produced identical selected indices, fallback orders and labels in every comparison. The worst case was ParaLands. The immediate repeat needed no replays and had a 0.091 ms median. Timings are descriptive, with no claim of statistical significance.

## Data and checks

Each archived Search comparison supplies the first separated quartet when available, from two runs each of Search and its control. For gallery games the earlier preset trial supplies two more quartets when available. Keep the first witness for each exact grid, verify the game and starting board digests, then sort by decreasing effort. The archive contains 88 starts. Three had no saved boards and two used random rules, leaving 1,324 deterministic boards on 83 starts. The original solver used up to 10,000 expansions each for breadth-first and then weighted A* if needed. No candidate was regenerated.

The [replay audit](route-shelf.cjs) checked all 21,494 directed candidate cross-replays. It independently reconstructed changes from full boards, used dynamic programming to find common segments and enumerated subsets up to four. It agreed with every selection at 8, 16 and 24. A paired run reused the same game sources, candidate grids and seed witnesses. The [report checker](route-report.cjs) verifies the two receipt sets and the shared selector digest. [Per-game evidence](route-evidence.json) includes zero-based picks, checks, reasons and timings.

The [reference directory](reference) holds the two selector versions and the audit and paired receipts. Run `node route-report.cjs` from this directory to verify the evidence offline. Add `--check-source` to check the workbench selector against the measured revision. On the study PC the originals are under `tmp/mis95-throughput/route-ranking`, `tmp/mis95-throughput/gallery/auto-search-route-shelf/bc8363a41365` and `tmp/mis95-throughput/gallery/auto-search-route-paired/1b5fde85a8e6`. The audit and paired runs used one Windows supervisor with a seven-minute cutoff and per-game receipts.

The Windows preview ran with the existing Electron shell and native helpers plus the updated web assets. Chrome, Electron, the packaged smoke check, and `make mis_app_tests mis_tests` passed. A live test with CUDA ready received 82 suggestions and marked three of the top 24. Only the diagonal of the three-by-three replay matrix won. No install or distribution build was made.
