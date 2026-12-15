# PuzzleScript+MIS generator benchmark set (27 September 2026)

A frozen set of levels for measuring the web level generator
(`src/js/mis/mis_generator.js`), a baseline run of every generator on it, and
a profile of where the benchmark's time goes. Tool:
`src/tests/mis_generator_seed_survey_node.js`.

## How the set was built

1. **Seeds** (`src/tests/mis_generator_seeds.json`): every level in
   `src/tests/solver_tests` that the native solver (WebAssembly, one job)
   solves in under 500 ms. That gives 716 levels from 116 games. Games with
   random rules, or whose native and JS object tables differ, are skipped.
2. **Survey**: every generator the app derives for the game (move, walls-N,
   pair, backward, no, mix) ran on every seed for 3 s. That's 3,710 runs,
   with random seed 7.
3. **Rejudge the slow levels.** A fixed 3 s was unfair to slow games. Runs
   that judged fewer than 10 candidates found a harder level on 68% of
   levels, against 91–99% for faster runs. So every level the survey found
   unproductive, or where a run hung, was rerun with a **candidate budget**:
   run until 30 candidates are judged, for at least 3 s and at most 30 s
   (`survey --rejudge survey.json`). That was 96 levels. **57 of them found
   harder levels once they had enough time.**
4. **Cull** (`src/tests/mis_generator_bench_seeds.json`, `cull --cap 4 --pick spread`):
   - 88 levels with solver effort ≤ 10 were dropped (too trivial to improve on).
   - 20 levels with a hung run were dropped. That's a native turn that can't
     be interrupted, which costs the full deadline and measures nothing.
     That was *paint everything everywhere* 14, *castlemouse* 3, and one each from *constellationz*, *der hydra krypta* and *match three billiards*.
   - 27 levels where no generator found a harder level were dropped.
   - Each game keeps at most **4** levels, **spread over its difficulty**: the
     easiest, the hardest, and evenly spaced levels between, by seed solver
     effort. Choosing the most productive levels instead would favour levels
     that got lucky in one run, and ones where generators already succeed.
     That leaves less room to measure improvements. 262 levels were dropped
     by the cap.

Result: **319 levels from 103 games**. 60 games are at the cap, and the top 10
games hold 13% of the levels. Seed effort ranges from 11 to 23,540 (median
450). The median board has 72 cells.

## Baseline run

Every generator on every benchmark level with the candidate budget. It used a
fresh random seed (11), not the one used for selection. Compact results with
per-phase times are in `2026-09-27-mis-generator-bench.json`.

- **62% of runs** found a harder level. That's 1,722 runs in 113 min on 4
  threads, 3 of which hung.
- **299 of 319 levels (94%)** had at least one productive generator. Only
  *big dog and little dog* and *pipe puffer* had no productive level.

| Generator | Runs | Found harder | Median lift when found | Median solvable % | Mean s/run |
| --- | ---: | ---: | ---: | ---: | ---: |
| move | 318 | 75% | 1.32 | 51% | 15.6 |
| walls | 743 | 67% | 1.36 | 60% | 14.6 |
| mix | 298 | 57% | 1.56 | 13% | 14.1 |
| no | 75 | 53% | 1.67 | 40% | 17.4 |
| pair | 165 | 52% | 1.46 | 23% | 16.0 |
| backward | 120 | 31% | 1.09 | 92% | 15.7 |

Compare generators by the per-run columns. With a candidate budget, slow
games run longer, so harder-levels-per-minute is not comparable with the
fixed-3-s survey.

## Profile: where the benchmark's time goes

| | |
| --- | --- |
| Total | 452 thread-minutes (113 min on 4 threads) |
| Median run | 7.6 s |
| Runs stopped at 3 s (30 candidates judged by then) | 37% |
| Runs hitting 30 s before 30 candidates | 31% of runs, **64% of the time** |
| Hung runs | 3 (*a distant sunset* 2, *match three billiards* 1): 1% |
| Top 10 games by time | 28% (*castlecloset*, *manic_ammo*, *chaos wizard*, *cooperacing*, *castlemouse*, …) |
| Seed baseline assessment | 4% |

Generator phases, as a share of generator time:

| Phase | All runs | Runs hitting 30 s |
| --- | ---: | ---: |
| Primary solve that timed out | 33% | 41% |
| Difficulty lanes (refine) | 28% | 26% |
| Shortest-length proof (BFS) | 20% | 18% |
| Primary solve proving unsolvable | 12% | 8% |
| Transform | 6% | 7% |
| Primary solve that solved | 1% | 0% |

The slow runs are dominated by **timeouts at the generator's solver budget
cap**. The per-candidate budget starts at 200 ms, doubles on each timeout until
something solves, and follows 7× the admitted candidates' solve time, up to 5 s
(`maxBudgetMs`). In 371 of the 539 runs that hit 30 s, it ended at the 5 s cap.
Only 15% of those runs' candidates time out, but they take 41% of the time.

The default run length is now 15 s: the recorded run times put a full run at
~64 min (10 s: ~48 min).

## Are the timeouts wasted? (No)

A per-candidate trace (`survey --trace`) shows each candidate's budget, primary
solve time, outcome and effort. It covered the 181 benchmark levels whose runs
hit the time limit, with the *move* and *mix* generators at 15 s (347 runs,
9,178 solved candidates, 873 harder than the seed):

- Timeouts take **72%** of primary solve time.
- Retries of parked timeouts take 53%. A parked board is retried whenever the
  budget grows, typically at 1.5–2× the budget it timed out at. The retries
  solved 94 candidates, 61 of them harder than the seed (7% of all harder
  finds).
- Timed-out solves overrun their budget by ~10% (a turn can't be interrupted).
- Harder-than-seed candidates usually solve fast. Their solve time ÷ the
  seed's is 1.3× at the median and 7.9× at p90. But 4% take over 20×, and they
  are disproportionately the hardest.

Two fixes, measured on the same levels and seed against two runs of the
current generator:

| vs current generator | Time | Harder levels found | Top-8 mean effort | Best level | Runs with better / worse top-8 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Current, repeated (noise floor) | 0% | ±2% | ×0.95–1.05 | ×0.95–1.05 | 63 / 64 |
| Budget from the seed: start 7×, cap 20× (≥ 1 s) | −5% | +5–7% | **×0.88–0.92** | ×0.91–0.96 | **74 / 112, 79 / 109** |
| Retry parked timeouts only at 2× their budget | −2–3% | +10–12% | ×0.92–0.95 | ×0.97–1.00 | 89 / 90, 87 / 88 |

On these slow levels the slow solves are where the best levels come from,
so capping them makes the levels found less hard. Retrying less often finds
more harder levels but not better ones. That test covered only slow levels,
though. Over all kinds of level, the benchmark score below found the
seed-relative budget **+9.5% better**, because it fills more of the shortlist,
and it is now the default (`seedPrimaryMs`; off with `seedBudget: false`, or
survey `--no-seed-budget`). Retrying less often stays an option
(`retryGrowth`, survey `--retry-growth R`).

## Benchmark score: is generation getting better?

`src/tests/mis_generator_bench_node.js` (or `make mis_generator_bench`) answers
one question with one number: does a change make the generator better, by any
route? That covers faster solving, better choices of what to try, or dropping
dead ends sooner.

- **Fixed time per level.** `calibrate` froze each level's time into the
  manifest (`benchSeconds`): the time the current generator needed to judge 30
  candidates in the 30 s baseline, clamped to 3–15 s. The median is 9.5 s.
  Every version gets the same time, so a faster engine or a smarter loop has
  the same time to do more with. (The candidate budget used for culling would
  hide a speedup on the third of runs that stop at 30 candidates.)
- **Score.** For each run, *lift* = shortlist value ÷ seed effort. The
  shortlist value is the mean effort over its 8 slots, with an empty slot
  counting as 0, and lift is floored at 1/16. The score is the geometric mean
  of lift, averaged per game first. It rewards what the designer sees: a full
  shortlist of hard levels. Harder-levels-per-run and candidates/s are
  reported beside it to show why the score moved.
- **Side by side.** Variants run at the same time on the same machine,
  interleaved, each on jobs ÷ variants threads. A variant can be another
  checkout (`"src"`: e.g. a worktree of the commit to compare against),
  generator options (`"gen"`), or an artificial slowdown. Each is compared with
  the first variant run by run (same level, generator, repeat and random seed).
  The change comes with a 95% confidence interval from resampling games.
- **Sizes.** The full set is 319 levels, 263 thread-minutes per variant: an A/B
  takes ~2.2 h on 4 cores. `--quick` is one level per game (103 levels, 90
  thread-minutes per variant). With per-run overheads, a quick 4-variant run
  took 1 h 50 min on 4 cores.
- **Deterministic mode (`--work`).** Budgets count solver states (50 per ms of
  the level's time) instead of time, and the solver makes no timing-based
  decisions, so identical code gives identical results. It measures the loop's
  choices with no timing noise; engine speed shows only in the timed mode.
  This needed a states cap for the primary solve and a `deterministic` solve
  option. The portfolio solver switches to weighted A* when its measured step
  time exceeds 0.05 ms per generated state. That is a clock-based decision,
  so without the flag the same level can be searched differently under load,
  or on wasm vs x86. The flag turns the switch off.

### Validation (quick set, timed, 4 variants side by side)

| Variant vs current | Score | 95% CI | Verdict | Runs better / worse | Candidates/s |
| --- | ---: | --- | --- | ---: | ---: |
| Same code again (A/A) | +1.0% | −2.9% … +5.8% | no significant change | 106 / 113 | −6% |
| Solver 1.5× slower | **−20.0%** | −24.5% … −15.5% | WORSE | 55 / 276 | −39% |
| Seed-relative budget | **+9.5%** | +2.5% … +17.1% | BETTER | 155 / 133 | −8% |

- The A/A comparison is null, and a slower engine is clearly detected. In work
  mode, identical code gave identical runs, and the 1.5× slowdown scored
  exactly the same, as it should (`mis_core_node.js` checks reproducibility).
- The seed-relative budget scores better overall. The same runs split by how
  fast the seed solves:

  | Seed solve time | Score | Mean effort of levels found |
  | --- | ---: | ---: |
  | < 30 ms (293 runs) | +8.5% | +0.4% |
  | 30–150 ms (143) | +10.3% | +3.8% |
  | ≥ 150 ms (151) | +3.2% | −6.9% |

  Capping the per-candidate budget near the seed's own solve time stops it
  growing to 5 s. More candidates get judged in the same time, which fills
  more of the shortlist. Only on the slowest levels are the levels it finds
  less hard. The earlier A/B used only those levels and the mean effort of
  levels found, hence its opposite verdict. **It is now the default.**
  Confirmed with `make mis_generator_bench MIS_BENCH_REF=8016cf0` (quick set,
  the commit before the switch vs after): **+10.3% [+3.6%, +18.2%], better**;
  runs better / worse 146 / 120; candidates/s −5%. The
  generator uses it whenever the caller passes the seed's solve time
  (`seedPrimaryMs`); the app's workers, the survey and the benchmark all do.
  `seedBudget: false` turns it off. An older generator ignores
  `seedPrimaryMs`, so benchmarking an older commit keeps that commit's own
  behaviour.

Results: `2026-09-27-mis-generator-bench-validation.json`.

## Lazy proofs and parents from the best finds (28 September)

Quick set, timed, 4 variants side by side, run from commit a03cf88
(`2026-09-28-mis-generator-lazy-elite.json`):

| Variant vs eager (old behaviour) | Score | 95% CI | Candidates/s | Drift (tiles) |
| --- | ---: | --- | ---: | ---: |
| eager: BFS shortest-length proof for every admitted candidate | – | – | – | 3.4 |
| **lazy**: no proofs in the generator (now the default) | **+14.7%** | +7.9% … +22.1% | +16% | 3.5 |
| elite30: lazy + mutate from the best finds, seed 30% | +17.4% | +7.5% … +27.0% | +23% | 4.9 |
| elite70: lazy + mutate from the best finds, seed 70% | +20.6% | +11.8% … +30.6% | +23% | 4.0 |

- **Lazy proofs:** the proofs only set the move count on the cards, so
  skipping them is pure throughput. The app now proves the cards on screen,
  one at a time on its otherwise idle background worker. Cards show ≈ for a
  few seconds, then the exact count.
- **Parents from the best finds** (`parents: 'elite'`, `seedShare`) vs lazy
  alone: +2.4% [−4.2%, +9.2%] and +5.1% [−3.0%, +14.8%], no significant change.
  It helps on fast levels (3 s runs: +14% / +12%), where many rounds let
  difficulty build up. It hurts slightly on the slowest ones (15 s: −5% / −3%).
  The best level found is 3–7% less hard, and the shortlist drifts further
  from the seed. Benchmark runs last 3–15 s, while a designer generates for
  minutes, so it got a longer-horizon test (below).
- **At 4× the time** (`--time-scale 4`, move and walls transforms, 12–60 s
  runs; `2026-09-28-mis-generator-elite-4x.json`), elite70 vs lazy:
  **+13.1% [+6.2%, +21.2%], better**. Runs better / worse: 173 / 56. By speed:
  +18% on fast levels, +15% on middle ones, +5% on the slowest. The best
  level found is 9% harder. Drift is 4.3 vs 3.3 tiles. **It is now the default**
  (`parents: 'elite'`, `seedShare` 0.7; `parents: 'seed'` for the old
  behaviour).
- Not built: rejecting hopeless candidates before solving. Unsolvable proofs
  are ~12% of generation time (they're cheap: ~120 states each), so the gain
  is capped low. A safe filter also needs per-game analysis of which objects
  rules can create or destroy.

## Engine speed (28 September)

Replay workload: `node src/tests/mis_generator_bench_node.js corpus` records
the candidates the generator assesses on every quick-set level (work clock,
so the corpus is the same every time). The x86 driver
(`native/wasm/mis_wasm_bench_native.cpp --passes N`) and the wasm replay
(`… replay corpus.txt`) run them through the generator's assessment call in
deterministic mode and checksum every result. Raw corpus time is dominated by
a few pathological games. *match three billiards* alone is 31% of it, at up to
~8 ms per state, because its balls roll through repeated rule passes. So the
profile uses a balanced subset: ~36 ms of work per game, 317 boards from
93 games.

Callgrind on the balanced subset, instructions 38.84G → **34.23G (−11.9%)**,
result checksum unchanged:

| Change | Instructions |
| --- | ---: |
| Visited table sized from the search's state cap (it was zeroing ~1 MB for 16k states on every search) | −3.3% (with the next row) |
| Locality-survey hook: inline flag check instead of a call per mask access | (above) |
| No per-match tuple allocation for rules without property/aggregate bindings | −4.8% |
| Turn-start snapshot reused per thread instead of a fresh copy of the game state every turn | −1.7% |
| `restoreSnapshot` restores turn-start boards incrementally instead of rebuilding every mask | −2.5% |

- **Wasm:** replay 4.70 s → 3.94 s (−16%), same checksum.
- **Engine tests:** the native simulation corpus passes 470/470.
- **Generator benchmark** (`make mis_generator_bench MIS_BENCH_REF=e6c7bfd`,
  quick set): **+7.9% [+2.2%, +13.5%], better**; candidates/s +10%.

Remaining profile, by share of instructions:

| Area | Share |
| --- | ---: |
| Rule matching (`collectRowMatchesInto`, row preconditions, `rowStillMatchesAt`) | ~21% |
| `rebuildMasks` | 10% |
| `executeTurn` itself, mostly copying the game state for the turn-start snapshot | 10% |
| Movement-state clearing (memset) | 3.5% |
| Remaining allocation | ~5% |

## Interruptible turns (29 September)

A single turn couldn't be interrupted, so a solve could overrun its time limit
by minutes. On a generated *cute train* board, BFS with a 2 s limit was still
running after 60 s. Generator runs hung on some games. Now the rule engine polls
a per-thread stop check between rule groups (`setTurnInterrupt`), and the
solver's searches install their deadline/cancel check. A turn is abandoned
once the search has to stop anyway.

- **The cute train board:** every strategy stops at ~2007 ms (x86 and wasm).
- **Generator survey on the games that hung before** (15 s runs, hung = past
  45 s): 0 hung out of 254 runs. Before: paint everything everywhere 44,
  castlemouse 5, constellationz 3, der hydra krypta 2, match three billiards 2,
  a distant sunset 2. The longest run was 20 s.
- **Unchanged:** replay checksums (x86 and wasm) and the native simulation
  corpus (470/470).

## Auto mode: the generator picks the transform (29 September)

Games have several derived transforms (move, walls, pair, backward, no, mix),
and which one works depends on the level. In Auto mode, now the app's default
when a game has more than one, the step-size bandit becomes two-level. It picks
the transform by harder-than-base finds per second of work, then that
transform's step size.

The quick set, one Auto run per level with the time a single transform
gets, compared with each transform run separately
(`2026-09-29-mis-generator-auto.json`, commit c59bb9a):

| Auto vs | Score | 95% CI |
| --- | ---: | --- |
| the average single transform (picking at random) | **+73.1%** | +47.7% … +105.0% |
| the first preset, *Shuffle movers* (the old default) | +19.7% | −0.7% … +46.1% |
| the best transform per level in hindsight (an oracle, biased up by taking a max over ~6 noisy runs) | −38.4% | −47.3% … −28.7% |

- **Favoured transforms:** on 36 levels Auto spent most of its time on walls,
  on 23 move, on 13 each mix and backward.
- **Drift:** its shortlist drifts slightly further from the seed (5.0 vs 4.1
  tiles).

## Auto over the analysed presets (12 December)

The app now derives its preset buttons from the workers' static analysis
(docs/mis95.md, Transform presets): many more of them, 15 to 99 per game
here against 1 to 11 text-derived ones. `make mis_presets_bench` runs Auto
over each list on the same levels with the same frozen time. The full set,
319 levels, 103 games, timed, 8 threads per variant
(`2026-12-12-mis-presets-bench.json`, on c6535ecb plus the bench
changes):

| Auto over the analysed presets vs the text-derived ones | Score | 95% CI |
| --- | ---: | --- |
| paired by level | **+40.9%** | +17.4% … +70.0% |

- **Per run:** 145 better, 99 worse of 275 pairs. Candidates judged per second
  fall by 39%, and the shortlist drifts less from the seed (2.9 vs 5.5 tiles).
- **Warm-up:** Auto gives every transform 150 ms, in list order, before it
  starts favouring any. With 54 to 99 transforms that is longer than the
  level's 3 to 15 s. Games where warm-up outlasts the run gain +26% on
  average, the rest +49%. The worst games (Sacrament of the River God −84%,
  Hole-Stuffer −82%, push −74% with 99 transforms) are mostly short runs with
  many transforms.
- **What earned the reward**, as a share of each run's shortlist gain, on the
  152 runs whose warm-up took at most half the run (on the rest, transforms
  late in the list never got their turn):

| Family | Transforms per run | Share | Per transform |
| --- | ---: | ---: | ---: |
| Shuffle *X* (one kind) | 2.9 | 17.0% | 5.9% |
| Move the Player | 1.0 | 15.2% | 15.2% |
| Add *X* | 3.2 | 11.8% | 3.7% |
| Remove *X* | 3.2 | 11.7% | 3.6% |
| Shuffle movers | 1.0 | 11.6% | 11.6% |
| Add/remove wall groups | 1.8 | 8.2% | 4.6% |
| Add/remove a mover | 1.5 | 5.9% | 4.0% |
| Move a *X* (a mover) | 1.5 | 5.3% | 3.6% |
| Move a goal, the mix, Change a *P* | 1.0–1.1 each | 1.7–2.1% each | 1.5–2.0% |
| `no X` add/remove (3 buttons) | 0.2 each | 2.2% together | |
| Swap a pair, Swap two *P*s, Backward design | 0.3–1.1 each | 0.1–0.3% each | 0.2–0.6% |

Swapping and backward design earn almost nothing once single-kind moves,
adds and removes are on offer; they are the first candidates to leave Auto
(they can stay as buttons). The warm-up is the other lever: a run that
spends its whole time warming up never reaches the bandit.

## Which presets earn a button (12 December)

The analysed presets are 19 families of button (Shuffle movers, Add *X*, …).
`src/tests/mis_preset_candidates_node.js` scores every family on its own, and
37 candidate families beside them (`src/tests/mis_preset_candidates.js`):
smaller doses and one-at-a-time versions of the app's, moves of fixtures and
goals that keep their count, and presets from what the rules do between objects
(who pushes whom, what a rule turns into what, what it reads side by side or
uses up together).

- **Solo runs.** Each preset alone on each quick-set level (103 levels, 103
  games) for the level's frozen time. At most two presets per family and
  level, the ones that made the most different boards, and only presets that
  can change the level (86% of the app's can; a level has 24 at the median,
  121 at most). Two random seeds: 3,961 runs (seed 11) and 4,697 runs (seed
  12, with 11 more families).
- **Score.** As above: geometric mean lift, per game first.
- **Fresh score.** The same, counting only boards the level's own solution
  does not solve. Removing walls raises effort while the old solution still
  works (docs/2026-12-06-mis95-generation-search-survey.md, Result 5). "Old
  solution" below is the share of a shortlist that the level's own solution
  still solves. Measured on seed 12.

| Family | What one sample does | New | Games | Score, seed 11 / 12 | Fresh | Old solution |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| A little of everything | player to a free cell (0–1), slides (0–2), one fixture added or removed per group (0–1, three groups) | new | 103 | **1.80 / 1.62** | 1.22 | 33% |
| Add/remove a few *X* (fixture) | 2–4, half adds | new | 98 | – / 1.51 | 0.54 | 60% |
| A little of everything, and more | the same plus a mover added (0–1) and a goal moved (0–1) | new | 102 | – / 1.45 | 1.15 | 27% |
| Nudge movers | 1–3 one-step slides | new | 102 | **1.37 / 1.53** | **1.23** | 24% |
| Move the Player and nudge a mover | player to a free cell, 1–2 slides | new | 80 | – / 1.28 | 1.18 | 12% |
| Add/remove *X* (fixture) | 8, biased to adding | | 98 | 1.23 / 1.22 | 0.62 | 43% |
| Shuffle movers a little | 4–6 slides | new | 102 | – / 1.21 | 1.02 | 20% |
| Push from here | the player walks 3–8 steps, pushing what the rules let it push | new | 52 | 1.14 / 1.24 | 1.11 | 15% |
| Pull from here | the same backward: it pulls | new | 51 | 1.08 / 1.14 | 0.97 | 15% |
| Move a *X* (fixture) | 1–2 to a free cell | new | 92 | 1.12 / 1.02 | 0.52 | 49% |
| Erode *X* | remove 1–3 fixtures that border open space | new | 94 | 1.01 / 1.03 | 0.18 | 77% |
| Shuffle movers | 12 slides | | 102 | 0.96 / 1.03 | 0.92 | 11% |
| Move the Player | to a free cell | | 102 | 1.00 / 0.99 | 0.78 | 19% |
| Remove *X* (fixture) | 2–6 | | 94 | 0.99 / 0.99 | 0.17 | 75% |
| Add/remove, Add *X* (mover) | 4 / 1–3 | | 81 | 0.80 / 0.83, 0.82 / 0.81 | 0.55, 0.48 | 35%, 39% |
| Add *X* (fixture) | 2–6 | | 96 | 0.75 / 0.75 | 0.30 | 55% |
| One step | 1 slide | new | 102 | 0.74 / 0.78 | 0.46 | 41% |
| Shuffle *X*, Move a *X* (one mover kind) | 8 slides / 1 to a free cell | | 85, 79 | 0.72 / 0.67, 0.69 / 0.71 | 0.54, 0.50 | 21%, 33% |
| Move a goal | 1 to a free cell | | 82 | 0.70 / 0.69 | 0.49 | 26% |
| Change a *P* | 1–2 | | 67 | 0.54 / 0.53 | 0.18 | 63% |
| Swap a pair, Backward design | | | 48, 31 | 0.42 / 0.44, 0.38 / 0.41 | 0.37, 0.40 | 20%, 17% |
| Add a pair (`all A on B`) | one *A* and one *B* | new | 47 | 0.48 / 0.38 | 0.31 | 18% |
| A bit of everything | every main preset at half dose | | 103 | **0.30 / 0.33** | 0.33 | 8% |
| Swap two *P*s | | | 60 | 0.27 / 0.27 | 0.15 | 46% |
| Remove *X* (mover) | 1–3 | | 80 | 0.12 / 0.13 | 0.09 | 63% |

The two seeds agree to about ±0.1. All 56 families, with how often each found
something harder, its solvable share, candidates per second and how soon it
ran out of boards: `report` on the two result files.

- **Small mixed steps win.** *A little of everything* is the best family on
  both seeds, in push games and others, on small and large boards. Its
  shortlist beats the level's own effort in 81–87% of games, and 92–93% of
  its runs found something harder. The app's *A bit of everything* is near the
  bottom: 8% of its candidates are solvable, and its shortlist is 13 tiles
  from the level.
- **Dose.** Slides: 1 scores 0.76, 1–3 1.45, 4–6 1.21, the app's 12 1.00.
  Fixtures added or removed: 2–4 scores 1.51, the app's 8 1.22. One at a time
  is too little: such a preset has few boards to make, runs out of new ones
  in 53–92% of runs (typically a quarter of the way in), and scores no
  better than the app's 2–6.
- **Fixture presets mostly decorate.** Remove, Erode and one-at-a-time
  removal score 0.8–1.0, but the level's own solution still solves 75–86%
  of what they shortlist, and their fresh scores are 0.11–0.19. Presets that
  move the player and movers make new puzzles: fresh 0.8–1.2, old solution
  11–24%.
- **Presets from the rules.** The rules hand the player's movement to a
  neighbour in 52 games. Walking the player from the level as it is, pushing
  or pulling, works there (1.19 and 1.11; 98% of pulled boards are solvable),
  but adds nothing in Auto beside *Nudge movers* (0.2% and 0% of the reward
  in a 20-family list, `…-auto-lists.json`).
  The others are not worth a button: a change a rule makes (0.31–0.35), a
  mover put beside what a rule reads beside it (0.76), the player put beside
  something it pushes (0.56), movers and fixtures traded or turned into each
  other (0.13–0.85).
- **Add a pair** scores low alone (17–22% solvable, 1.7 candidates a second)
  but makes the hardest boards. Pool every family's finds on a level and take
  the 8 hardest: without Add a pair that pool is 4.5–6.9% lower on its 47
  levels, the most of any family.

### Auto over shorter lists

Auto on the full set, 319 levels and two seeds, the lists side by side
(`2026-12-12-mis-preset-candidates-auto.json`):

| Auto list | Presets | Score | vs the app's list | Fresh, vs the app's list |
| --- | ---: | ---: | --- | --- |
| The app's analysed presets | 23 | 1.35 | – | – |
| Nine of the app's, one per family, best first | 9 | 1.57 | **+16.2%** [+8.8%, +24.4%] | +1.6% [−7.1%, +10.3%] |
| Nine with the new ones, one per family | 9 | 1.69 | **+25.4%** [+14.1%, +37.4%] | **+25.0%** [+12.3%, +37.7%] |
| The same, each preset covering every kind | 9 | 1.64 | **+21.7%** [+10.7%, +32.6%] | **+26.8%** [+14.3%, +39.9%] |
| *A little of everything* alone | 1 | 1.51 | +11.8% [+0.3%, +23.3%] | +23.1% [+8.7%, +39.0%] |

- **The lists.** Nine of the app's: Shuffle movers, Move the Player,
  Add/remove, Remove and Add *X* (fixture), Add and Add/remove *X* (mover),
  Move a goal, A bit of everything. With the new ones: A little of everything,
  Nudge movers, Move the Player, A little of everything and more, Move the
  Player and nudge a mover, Remove and Add/remove *X* (fixture), Add *X*
  (mover), Move a goal. "One per family" takes the kind that made the most
  different boards on the level. "Covering every kind" needs no such choice:
  Remove fixtures, Add/remove fixtures, Add movers and Move a goal each take
  all kinds at once.
- **Auto is its first presets.** Over the app's list, 43% of presets never
  get a turn: warm-up gives each 150 ms in list order. Shuffle *X*, early in
  the list, takes 22% of the time. Over nine presets 4–5% get no turn.
- **Length does most of it, the new presets the rest.** Nine of the app's
  own already score 16% higher. With the new presets in the list the score
  is another 7.9% [+0.8%, +15.3%] higher and the fresh score 23%
  [+11.8%, +35.2%] higher.
- **Per game** (nine covering every kind against the app's list): 43 games
  score over 1.25×, 10 under 0.8× (*make way*, *constellationz*,
  *alternatey*).
- **Not enough on their own** (quick set, `…-auto-lists.json`): dropping
  only the presets that cannot change the level (+0.7% [−7.5%, +9.9%]), or
  adding every candidate to the app's list (51 presets at the median: −5.6%
  [−14.2%, +4.6%]).

At 4× the time (12–60 s runs; quick set, one seed) warm-up matters less:

| Auto list, 4× time | Presets | vs the app's list | Fresh |
| --- | ---: | --- | --- |
| Nine of the app's | 9 | +8.8% [−2.2%, +20.7%] | +17.3% [+2.3%, +34.6%] |
| Nine with the new ones, covering every kind | 9 | +13.4% [0.0%, +28.1%] | +19.0% [+0.8%, +38.2%] |
| The app's list with the four new presets and Move the Player first | 28 | +10.6% [+0.9%, +21.9%] | +22.3% [+8.9%, +38.2%] |
| The app's list and the four new, best families first | 28 | +9.0% [−0.6%, +19.9%] | +18.0% [+5.2%, +32.5%] |

A short list stops being clearly better, and the new presets still help. (At
the normal time the best-first list of 28 scores +15.1% [+1.3%, +29.0%]. It
scores +26.9% [+15.0%, +40.9%] at 21 presets, without those that cannot
change the level and without Remove *X* (mover), the `no X` removal, Swap a
pair, Swap two *P*s, Backward design and A bit of everything. Files:
`…-auto-ordered.json`, `…-auto-ordered-4x.json`, `…-auto-4x.json`.)

Not built yet. What the numbers support:

1. Add *A little of everything* (and its *and more* variant), *Nudge movers*
   and *Move the Player and nudge a mover* as buttons, first in the list.
   *A bit of everything* can go.
2. Auto over about nine presets that each cover every kind, in the order
   above, instead of every preset.
3. *Push from here* and *Pull from here* as buttons for games whose rules
   push, outside Auto.
4. Lower the fixture Add/remove dose from 8 to 2–4 if the old solution
   surviving more often (60% against 43%) is acceptable.

The runs take the levels' frozen times on 16 threads of one machine; the same
Auto list scored 1.48–1.63 on the quick set across four runs, so differences
under about 10% between runs, as opposed to within one, are noise. Families
were screened on the quick set's levels, and the full set adds 216 other
levels of the same games, not other games.

## Reproducing

```sh
S=src/tests/mis_generator_seed_survey_node.js
node $S seeds                                               # step 1
node $S survey --seconds 3 --out survey.json                # step 2 (fixed 3 s)
node $S survey --rejudge survey.json --out rejudged.json    # step 3 (candidate budget)
node $S cull rejudged.json                                  # step 4 (cap 4, spread)
node $S survey --seeds src/tests/mis_generator_bench_seeds.json --seed 11 --out bench.json
node $S report bench.json
node $S survey --seeds slow_seeds.json --generator '^(move|mix)' --trace --seed 11 --out trace.json   # candidate trace
B=src/tests/mis_generator_bench_node.js
node $B calibrate bench30s.json                                   # freeze benchSeconds (from a candidate-budget survey)
node $B run --quick --variant current --variant 'slow15={"slowdown":1.5}' --out validate.json
make mis_generator_bench MIS_BENCH_REF=<commit>                  # this checkout vs <commit>, quick set
make mis_generator_bench MIS_BENCH_REF=<commit> MIS_BENCH_ARGS="--quick --work"
make mis_presets_bench MIS_BENCH_ARGS=                          # Auto: analysed vs text-derived presets, full set
node $S survey --seeds src/tests/mis_generator_bench_seeds.json --presets analysed --seed 11 --out bench_analysed.json
P=src/tests/mis_preset_candidates_node.js
node $P plan --out plan.json                                      # candidate presets per quick-set level (--full: all 319)
node $P solo --plan plan.json --seed 12 --out solo.json           # every family alone, ~45 min on 16 threads
node $P report solo.json                                          # family tables
node $P auto --plan plan_full.json --repeats 2 --list 'app={"new":false}' --list 'light-only={"families":"^light-mix$"}' --out auto.json
node $P lists auto.json                                           # lists side by side (the list specs are in each result file)
```
