# Faster Auto presets for the MIS95 level generator

20 December 2026 · DESKTOP-JGRH0EH · Windows 11 Pro 10.0.26300 · Ryzen 7 7800X3D · NVIDIA GeForce RTX 4080 SUPER · driver 617.42 · Node 22.12.0

[Methods](METHODS.md) · [Frozen builds](freeze.json) · [Gallery results](evidence/gallery.csv) · [PedroPSI results](evidence/holdout.csv) · [Eligibility and setup errors](evidence/eligibility.csv) · [Per-preset counters](evidence/per-preset.csv) · [Summary](evidence/summary.json) · [Run receipts](evidence/runs.json)

The fresh comparison starts with the [previous rule optimization preview](../rules/RESULTS.md). Both builds use the same seven CPU workers, GPU configuration, game sources, starting boards, seeds and five-second Generate windows. They alternate which build goes first. These times exclude opening the game, deriving static facts and warming the GPU.

Wait ends when the generator finds four solved boards that beat the starting solver effort and differ from one another on at least two tiles or 2% of the board rounded up, whichever is larger. Each miss costs five seconds. Output counts distinct harder boards across each set of games, including boards too similar to count toward the four. The stricter column requires completed refinement with no deferred breadth-first search.

| Paired games | Mean wait | Median wait | Misses | Harder boards | Fully refined |
|---|---:|---:|---:|---:|---:|
| Gallery, 65 | 725 → 475 ms | 130 → 136 ms | 4 → 2 | 45,769 → 143,289 | 18,009 → 39,636 |
| PedroPSI, 44 | 426 → 221 ms | 59 → 63 ms | 3 → 1 | 61,380 → 172,010 | 24,603 → 44,114 |

**The gain that transferred best was output.** In five seconds, 59 of 65 gallery games and 41 of 44 PedroPSI games produced more harder boards. With completed refinement required, 53 and 38 improved. The effect appears early. In the first second, output rose from 7,830 to 22,473 in the gallery and from 10,998 to 29,693 on PedroPSI. Even after removing the five largest output gains from each collection, the remaining games produced 2.76× and 2.39× as many harder boards.

| After vs. before | Ratio of mean waits¹ | Median paired speedup | Output ratio | Fully refined output ratio |
|---|---:|---:|---:|---:|
| Gallery | 1.53× [1.05, 2.36] | 1.07× | 3.13× [2.43, 4.30] | 2.20× [1.74, 2.89] |
| PedroPSI | 1.93× [1.02, 4.54] | 0.97× | 2.80× [2.29, 3.55] | 1.79× [1.50, 2.19] |

¹ Time ratios divide prior wait by new wait. Output ratios divide new counts by prior counts. Brackets give 95% intervals from 20,000 paired game resamples. These describe variation across games given one seed and this machine. Concurrent scheduling can vary. The prior preview averaged 615 ms in the earlier study and 725 ms in this fresh run.

**Expect a shorter wait mainly on slow starts.** The gallery saw 35 faster, 28 slower and two tied. Among the 61 that succeeded both ways, mean wait fell from 445 to 283 ms. PedroPSI saw 19 faster, 24 slower and one tie. The median slowdown among those 24 was 13 ms, with a maximum of 45 ms. Among the 41 successes on both builds, mean wait fell from 92 to 79 ms. Two recovered timeouts explain 94% of the total PedroPSI time saved. Both occurred where the old version ran first. Output improved in both run orders, by 3.00× when the old build ran first and 2.61× when the new build ran first.

**Progress toward 10×.** Comparing with the earlier study's archived stock results on these same 65 starts gives 1,624 → 475 ms (3.42×) and 11,784 → 143,289 harder boards (12.16×). That comparison spans separate measurement sessions and includes all earlier optimizations. The target of 162 ms mean wait remains open. The two remaining five-second misses alone contribute 154 ms to the mean.

## What held up on PedroPSI

The [split](holdout.json) took 72 of 666 screened candidates from 955 local entries. The old static coverage survey saw the sources. No generation outcomes from this collection informed the choice of presets. The builds and schedule code were frozen before screening playable starts. Of the 72 games, 19 lacked a qualifying starting solve. Both builds failed the same GPU setup requirements in seven games, static preset derivation timed out in **Slime Squisher**, and both failed independent replay in **Find Girlfriend!**. That leaves 44 fully measured pairs. The results describe these compatible games, with all exclusions visible in the [eligibility ledger](evidence/eligibility.csv).

* In **Do You Want to Build a Snowman?** the old selector never tried the existing removal program numbered 12. The new selector used it 3,410 times on CPU and 494 on GPU. It earned the most credit on both. The game went from zero harder boards to 2,630 with four in 110 ms. **Elimination** improved from one board to 14 with four in 1,402 ms. **Light Knight** found no harder boards in either run.
* Per-game output increased much more consistently than peak difficulty. Peak effort rose in 22 games and fell in 18, with four ties. The median normalized top-eight score fell from 10.33 to 7.45. Both builds reached at least 10× base effort in 27 games.
* The filters exclude known gallery gists, duplicate source, titles, rule text and classified families, but related games can remain. **Heroes of Sokoban and Other Tales: The Rogue** shares a series with gallery entries. It produced 215 → 202 harder boards. A post-hoc check of the 34 pairs with an author header distinct from gallery credits gives 2.65× output, 1.82× fully refined output and 389 → 265 ms mean wait. Median paired speedup was 0.98×. This supports transfer of output, with similar limits on typical latency.

## What changed in Auto

The [probe](evidence/probe.csv) sampled 32 draws per menu entry from each gallery start. In the previous build **665 of 2,608 entries never changed the board**. Of these, 271 were removals, 145 were moves, 110 were teleports and 85 were swaps. Many objects that appear in a game never appear on this particular level. Randomly drawing from the whole menu spent time asking for edits that could not happen.

1. [Check patterns on the current board](selection.inc) and try promising matches first. Auto drops entries without any possible first match when alternatives exist. The manual buttons stay available. After filtering and adding new transforms, 2 of 2,216 entries failed to edit the board in the probe. Every earlier program that produced an edit in the sample survived.
2. [Add editable combinations](combined.inc) that move a player with another piece, add a detour, vary obstacles, walk and pull, shuffle and relocate, or cross terrain where an authored level shows the same actor standing. The unchanged interpreter enforces locks and layers. Unedited saved Auto blocks remain recognizable and custom edits stay manual.
3. [Share selection feedback](policy.inc) among workers for the same level, separately for CPU and GPU discovery. Prefer programs that find harder boards per unit of work, give extra weight to distance and shortlist improvements, charge duplicates a minimum cost and keep revisiting alternatives. History is local to the live cohort. There are no game identifiers or learned corpus weights in the implementation.

### Which pass helped

The [pilot](evidence/pilot.csv) covered the four previous misses plus eight other gallery games, using a separate seed and 2.2 seconds per arm. Passes are cumulative.

| Build | Mean wait | Misses | Harder boards | Fully refined |
|---|---:|---:|---:|---:|
| Previous rules preview | 981 ms | 5 | 2,538 | 1,613 |
| Filter and order | 657 ms | 3 | 2,005 | 1,526 |
| Also add combined edits | 683 ms | 3 | 2,611 | 1,865 |
| Also share feedback | 661 ms | 3 | 9,955 | 4,768 |

Filtering alone cut waiting in this pilot but reduced output. The largest increase came when the workers shared selection feedback. I froze the third pass because it retained the coverage gain and produced the most refined boards. Across the 53 gallery games outside the pilot, mean wait fell from 446 to 307 ms, 48 produced more harder boards and five produced fewer. Their combined output grew 2.93×.

### Where edits paid off

The [family probes](evidence/families.csv) and [live counters](evidence/allocation.csv) answer different questions. A probe gives each program a small fixed sample. Live credit tracks what the generator rewarded during a run, including some boards below the starting difficulty. Reward cannot establish how many extra solutions a specific preset caused.

| New transform | Harder / sampled unique edits assessed | Gallery games with any credit / tried |
|---|---:|---:|
| Walk and pull | 34 / 148 | 24 / 26 |
| Add a detour | 68 / 336 | 53 / 56 |
| Vary the layout | 51 / 354 | 55 / 59 |
| Move two pieces | 43 / 366 | 51 / 61 |
| Shuffle and relocate | 43 / 366 | 53 / 61 |
| Move across terrain | 2 / 48 | 6 / 8 |

Walk and pull and Add a detour had the highest sampled hit rates among the additions. Vary the layout earned the most live credit of the six. Move across terrain had a narrow use case and low hit rate. The new programs together used 16% of recorded worker time and received some credit in 62 games. The earlier Add family still earned credit in 61. The existing broad Mix program always edited the board in the probe but only 20 of 260 assessed edits were harder. Changing many tiles alone did little to predict usefulness.

Despite making fewer total selections (702,841 versus 3,017,418), the new selector tried 2,156 of 2,216 menu entries during the timed runs. Previously only 1,336 of 2,608 received a single try or more. At least one worker tried every entry in 62 games, up from 19. CPU assessments rose from 201,184 to 255,709 while GPU attempts fell from 158,991 to 120,506. First discoveries of harder boards rose from 33,420 to 117,013 on CPU and from 12,349 to 26,276 on GPU. The CPU and GPU still used the same worker binaries and search budgets.

## Gallery wins and regressions

* **Coin Counter** had six harder boards but no qualifying group of four. It now finds four in 311 ms, reaches 1,217 harder boards and fully refines 550. Vary the layout earned the most credit on both CPU and GPU. **Tidy the Cafe!** just crossed the threshold, from three boards to four in 3,325 ms.
* **Heroes of Sokoban III** went from 2,898 to 381 ms and from 8 to 461 boards, though peak effort fell from 12,910 to 7,618. **The sponge what lights up the seafloor** regressed most on wait, from 459 to 3,464 ms. Its output fell from 19 to 10, though peak effort rose from 2,373 to 3,470.
* **Vines** found four harder boards after the change, but they were too similar. The 11 × 38 board requires nine differing tiles per pair. Only 64 of 1,178 unique edits in the new probe even differed that much from the base. This suggests a diversity problem even before comparing edits to each other. A larger-board strategy needs to spread edits without destroying solvability.
* **Unconventional Guns** uses a 12 × 12 interstitial as its frozen starting board. It contains 31 objects in the Lines property and no player. A late rule wins whenever any Lines object remains. All 126 assessed probe edits solved and none beat base effort one. The live preview replayed 3,050 board-and-solution pairs without finding a harder board. An authored-level picker could flag such interstitials before generation. The original level and its miss remain in the comparison.

A higher output count can hide a loss of very hard boards. The peak fully refined effort improved in 38 games and fell in 18, with nine ties. At least one refined board reached twice the original effort in 63 games, up from 54. At 10× effort the count rose from 29 to 35, but at 20× it fell from 24 to 20. The median top-eight score relative to base effort rose from 5.25 to 6.37. The mean fell from 47.49 to 28.00, largely because **Mini Nomerads** started at effort two and its peak fell from 6,301 to 1,730. Counts describe solver effort. They do not measure human enjoyment or guarantee distinct solution strategies.

## Validation and the parallel static analysis audit

The 109 retained pairs passed **887,694** uncached original JavaScript engine replays (428,700 gallery, 458,994 PedroPSI), including easy boards. The [compact measurements](evidence/live.jsonl) include board IDs for each qualifying group of four. The local raw receipts retain board contents. Both builds used identical optimizer, analyzer and transform-analysis bundles, verified by digest in the [summary](evidence/summary.json).

**One additional game failed replay in both builds.** A separate [diagnostic](evidence/diagnosis.json) on Find Girlfriend! reproduced the issue. The previous build had 475 rejected solutions among 12,463 and the new build had 221 among 16,650. None of those rejections beat the base effort. These counts come from diagnostic repeats. The timed arms stopped on their first rejection. Both remain excluded in full.

The first rejected examples had the player beside the goal character and facing stairs. Moving into the stairs queues a message while the adjacency rule also requests a win. Native original-game validation accepts the move. The released JavaScript engine processes the message, enters text mode and skips the win check. A fresh JavaScript replay rejected the same one-step input and accepted Action instead. This is a reproducible engine disagreement even on the previous build. The preset work leaves it unresolved.

The [concurrent audit](codex://threads/01a290f3-4267-7372-a5bf-75376b25bb2e) also reported false negatives involving inferred Action suppression and AGAIN. Independent replay can catch invalid wins but cannot detect missed paths, establish optimality or certify difficulty rankings. A post-hoc check restricted to games with an explicit `noaction` header still showed increased output (4.68× across 17 gallery games and 2.43× across 11 PedroPSI games). Mean waits were worse in both subsets, 652 → 709 ms and 62 → 68 ms. These subsets do not rule out other analyzer errors. The next comparison after the analyzer fixes should keep a common solver on both sides and use a new holdout for future tuning.

## Using the local preview

Run `./gpu/mis/launch.ps1` for the [Auto preview](../../../../build/mis95-auto/win-unpacked/mis95.exe) or use `-Rules` for the previous build. The installed application and sibling product tree are unchanged. The [desktop test](evidence/smoke.json) verified selection of an editable new preset, switching back to Auto, CPU and GPU activity, replay of eight displayed solutions and clean shutdown. The first test left a hidden save prompt after toggling presets. The repeat saved the disposable input before closing.
