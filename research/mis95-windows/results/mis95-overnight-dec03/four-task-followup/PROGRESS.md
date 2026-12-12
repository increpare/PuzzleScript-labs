# Standalone MIS95 follow-up

## December 5 generator results

The refinement experiment tested postponing lower-scoring boards on eight fresh hard Atlas seeds and twelve further matched assignments across six games. On the eleven recovered grids the stricter gate cut serial assessment time by 72.5%. On hard Atlas the mean stayed at 12.22 seconds and 15-second misses fell from two to one. The prototype repeated primary search when completing a deferred board. [Refinement timings and per-seed results](../refinement-bound-dec05/RESULTS.md)

The subsequent Atlas investigation traced each CPU candidate back to the transform that sampled it. It screened two selection changes, tested smaller edits across six games, and tested sharing early preset successes on a separate six hard seeds. The current combined preview stays the baseline. [Atlas candidate investigation and per-seed results](../atlas-candidate-origin-dec05/RESULTS.md)

The requested backend comparison and Atlas assessment trace completed on the verified Windows desktop. The 68 supervised runs covered the pilot, a fresh six-game confirmation, and two traced Atlas seeds with matched uninstrumented controls. The shipped engine replayed 120,285 board-and-solution pairs, counting each pair once per run, with zero failures. The measured endpoint is the first four structurally distinct harder boards emitted. The earlier sections below document the separate desktop display investigation. [Generator results and per-seed timings](../abstract-generator-dec05/RESULTS.md)

Medium-term goal in this chat is completion of the four investigations below. Evidence is local to the original Windows study. The host checks returned Windows 11 Pro build 26200, DESKTOP-JGRH0EH, AMD Ryzen 7 7800X3D, NVIDIA GeForce RTX 4080 SUPER, driver 617.42. New preview comparisons use early card refresh.

## 1. Restore packaged Generate — blocked at Windows startup

The release and combined preview exited with the same 0x80000003 breakpoint under identical launch settings and separate profiles. The preview reached Electron's Windows sandbox initialization. The function that calls CreateWindowStationW returned 12 on its null-handle path. This happens before the app opens its level or starts a backend. The local execution policy rejected the request for a normal desktop launch. The new ordinary supervised retry ended with exit code 1, zero click receipts and the owner lock released. See launch-comparison.json, startup-debug.log and ../night-run-1796428978119.json.

Once desktop launch access is available in this chat, recheck hardware, supervisor ownership and the latest receipt. Task 1 requires at least one successful click with four distinct harder boards fully in view, Stop, and a valid original-engine replay. The first paired click that satisfies these conditions counts.

## 2. Compare the combined preview with CUDA on and off — prepared

The supervised --paired-pane mode uses four fresh seeds per game, the same source, starting level and seed within each pair, the same preview executable, alternated arm order, and a 15-second observation. Sokoban Basic and Dungeon Janitor give 16 clicks. The primary endpoint is time to four distinct harder boards fully inside the pane together. Charge misses 15 seconds and report them individually. Also report distinct harder boards visible by 15 seconds, validation, and each seed's paired difference. Compare the effect with the existing stock-repeat variability, taking account of its ranked-list endpoint.

Use --fresh-display followupDec05 followupPairDec05 --paired-pane firstCardsMix8 firstCardsMixCpu8 on the existing run-night supervisor with a ten-minute cutoff. Reuse this label for interrupted runs. If the opposite game preferences repeat across seeds without an offsetting loss in visible choices, take the comparison to all six games using --paired-six, a separate seed series and results directory. A mixed pilot calls for reporting the uncertainty before promotion. Zero fresh clicks have completed.

## 3. Price learning from repeated clicks — completed on saved released-build trials

The replay covers 96 paired assignments on 15 boards over two seed cohorts. It orders each board's clicks by receipt time, starts with CUDA, tries CPU on its second click, and subsequently takes the backend with the lower mean of the times it actually observed. A tie keeps the current mode. Each fixed baseline starts in its configured mode. Time is to four distinct harder cards ranked together, capped at 15 seconds. Only the chosen outcome updates the learner.

| Policy | Total wait across 96 clicks | Clicks missing four |
|---|---:|---:|
| Always CUDA | 184.25 s | 3 |
| Always CPU | 190.70 s | 2 |
| Learn, with zero switching overhead | 161.95 s | 1 |
| Learn, with modeled relaunch overhead | 204.70 s | 1 |

The 23 mode changes could cost up to 22.30 s collectively (about 970 ms each on average) before exhausting the advantage over fixed CUDA. The relaunch model charges each switch the same game's median departing close time plus median incoming launch-to-level-ready time from the sustained released-build trials. It adds 42.75 s. These are separately observed components, not direct measurements of a hot switch. No tested click depth from 1 through 16 beat both fixed policies under this cost model when aggregating boards eligible at that depth. All 15 boards contributed through click four, and two through click sixteen. A mode change cheap enough to justify learning would need direct measurement. sequential-choice.json contains every choice, counterfactual, charge and prefix; followup-analysis.cjs regenerates it.

## 4. Trace the Atlas Shrank wait — display timing established, upstream timing pending

Level 6, combined preview, original search. All eight boards below were matched by grid identity between the ranked choices and the first visible quartet.

| Seed | First appearance of the four eventual choices, seconds | All four fully visible | Ranking to full visibility |
|---|---|---:|---:|
| 1770595547 | 8.902, 14.526, 14.526, 14.874 | 14.876 s | 2.4 ms |
| 123735290 | 7.055, 8.145, 10.033, 12.323 | 12.325 s | 2.4 ms |

Seven of the eight boards also matched successful sampled native assessments, with 4,305 to 6,509 expansions each. These receipts lack assessment entry/return and candidate emission timestamps. Only the interval from ranked appearance to full visibility is resolved. atlas-witnesses.json records the joins.

The new --atlas-trace study mode reuses the original board and the two exact seeds. In the packaged preview it records successful native assessment intervals, GPU discovery when applicable, candidate emission, first ranked appearance as harder, and the visible quartet. Match by grid identity, consider repeated assessments and roles separately, and allow for millisecond clock precision between processes. Concurrent search can produce different boards on the same seed. Compare the traced cohorts with the saved ones and report misses. The trace hook, visibility checks, host guards and candidate-search tests passed (10 tests). Live validation awaits task 1. Use --repeat-display atlasStagesDec05 --atlas-trace firstCardsMix8 through the same supervisor with its own ten-minute cutoff after the previous run exits.
# Native refinement continuation

The supervised Windows generator comparison finished on December 5. On the six hard Atlas seeds, the mean time to four harder choices was 11.98 s for the current generator and 12.40 s when resuming deferred boards. The continuation passed the fixed-grid equivalence checks and raised total 15-second yield. The experiment remains private. [Results and per-game comparisons](../refinement-resume-dec05/RESULTS.md)

