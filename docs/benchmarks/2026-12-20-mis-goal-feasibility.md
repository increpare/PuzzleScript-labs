# Goal feasibility in MIS95 generation

These are local measurements on Apple silicon with Node 25.8.1. The
experiments answer two different questions. Can the original solver confirm
each rejection? Does enabling the checks and Auto guidance help find
different, harder puzzles sooner?

## Rejection audit

Run from the repository root with current worker bundles.

```sh
node scripts/build-mis-optimizer.mjs
node src/tests/mis_feasibility_bench_node.js --seed 41 --samples 2 --max-expanded 65536
```

The sample includes all 59 playable starts in ten games. Draw twice per
usable Auto preset with an independent random stream for each game, level
and preset. Deduplicate against the start and earlier edits of that level.
The 4,998 draws produced 3,426 distinct edits.

| Game | Starts | Distinct edits | Checked | Rejected |
| --- | ---: | ---: | ---: | ---: |
| Basic Sokoban | 2 | 55 | 57 | 9 |
| Horizontal Sokoban | 2 | 57 | 59 | 40 |
| Sticky Sokoban | 2 | 57 | 59 | 8 |
| Octat | 8 | 161 | 169 | 0 |
| All Green and Blue on Yellow | 5 | 172 | 177 | 74 |
| Sokoban Match 3 | 2 | 60 | 62 | 0 |
| Four games without applicable proofs | 38 | 2,864 | 0 | 0 |
| Total | 59 | 3,426 | 583 | 131 |

The four bypasses were Heroes of Sokoban, sokobansokobansokoban,
Coincounter and autohurdler. They include games with an alternative way to
win, random mechanics, or insufficient count bounds.

Of the 131 rejections, 102 involved reachable placements and 29 involved
counts. One was the second authored level of Horizontal Sokoban. Its four
targets are in rows with no crates. The other 130 were generated edits.
Original-game breadth-first search exhausted all 131 state spaces with
zero timeouts, errors or solutions. The checks took 32 ms in total. Running
the original BFS on those rejected boards took 17.1 s. The live generator
uses a different search budget, so this comparison cannot predict wall time
saved during generation.

No weighted or modular rejection occurred in that sample. The separate
`mis_feasibility_weighted_node.js` fixtures check five such rejections and
eleven positive cases against original-game BFS, including split, merge,
even and odd residues, and terms that can share a tile.

## Time to four different solutions

Use the first playable level, one worker and the checked-in WebAssembly
solver. The baseline disables the goal plan while retaining existing
structure guidance. The treatment adds the checks and guided placements.
Alternate which version runs first. The clock starts after compiling and
scoring the seed. It includes creating the generation jobs, scoring boards
and replaying solutions. Each job keeps the usual eight suggestions.

Count a distinct board only when its fully assessed effort beats the seed
and it preserves all applicable structure hints. Try up to 48 such boards,
testing every saved solution against its own board and each other board
under the original rules. A qualifying group has four successful own
replays and twelve failed cross-replays. The search considers every
compatible group in this archive. It measures generator output before any
UI ranking. Other valid solutions could still transfer between boards.

```sh
for seed in 41 42 43 44 45 46 47 48 49 50; do
  order=
  if [ $((seed % 2)) = 0 ]; then order=--reverse; fi
  node src/tests/mis_feasibility_quartet_node.js --ms 1500 --seed "$seed" $order
done
node src/tests/mis_feasibility_quartet_node.js --game Sponge --ms 15000 --seed 41
```

| Level | Budget per run | Baseline completed | With goal plan completed | Median time when both always completed |
| --- | ---: | ---: | ---: | --- |
| Horizontal Sokoban | 1.5 s | 10/10 | 10/10 | 169 ms → 38 ms |
| Basic Sokoban | 1.5 s | 0/10 | 5/10 | — |
| The sponge what lights up the seafloor | 15 s | 0/1 | 0/1 | — |

Basic Sokoban had no pre-dispatch rejections during these runs. The added
Auto sampling changed which boards were tried. Sponge reached two mutually
compatible boards in both runs. Its conserved sponge quantities constrain
the design of a starting board, while the actual win condition asks for
crates on targets. These timings cover three levels and a single backend.

## Whole-piece sampling on Sponge

The first level has one player, three crates, and three 2×2 goals. Two
crates already cover goals. Previously, each source had a valid adjacent
shift. Returning the first valid neighbor meant the sampler never tried
longer translations. In 1,000 draws from seed 41 it found just ten layouts.
The two harder suggestions admitted in the original timed trial already
had mutually non-transferable solutions.

The revised guided job considers a bounded set of translations without
replacement. It also recognizes goals that tile with the same footprint
as the moving body on every authored board. It can transfer an occupied
goal to an unmarked body. That changes which piece has to reach the
remaining empty goal. After the batch, guided Auto tries ordinary presets
subject to the same structure checks. The independent ordinary job runs
throughout.

### Paired runs with goal checks enabled throughout

Save the earlier optimizer bundle before rebuilding. Pass only a trusted
local file to `--baseline-bundle`, which loads JavaScript in the worker.
Both versions use their own sampler. The current structure policy judges
both outputs, including the target footprints. The original-game replay
criterion and 48-board archive are unchanged.

```sh
for seed in 41 42 43 44 45; do
  order=
  if [ $((seed % 2)) = 0 ]; then order=--reverse; fi
  node src/tests/mis_feasibility_quartet_node.js --game Sponge --ms 15000 \
    --seed "$seed" --baseline-bundle "$PREVIOUS" $order
done
```

| Seed | Previous eligible boards | Revised eligible boards | Previous largest group | Revised largest group |
| --- | ---: | ---: | ---: | ---: |
| 41 | 0 | 3 | 0 | 3 |
| 42 | 0 | 2 | 0 | 2 |
| 43 | 0 | 3 | 0 | 3 |
| 44 | 2 | 3 | 2 | 2 |
| 45 | 1 | 3 | 1 | 2 |

All ten seed assessments scored 503. Each eligible board beat that score,
retained the active shapes and quantities, and passed original-game
replay. Counts are per trial. A board can appear in more than one trial.
Neither version completed a group of four within the wall-clock budget.
The machine was heavily loaded during these runs. The 2.5-second control
on Horizontal Sokoban completed with both versions. On Elephant the
deadline passed before the guided job could contribute in either version.

### Repeat after machine load fell

Repeat the same five pairs, reversing the run order within each pair. The
original cap of 15 seconds per arm still applies. The revised sampler and
the baseline bundle were unchanged between the two rounds. A dash means
no group of four was found before the deadline. The different results
under contention make the fixed-work comparison below important.

| Seed | Previous largest group | Revised largest group | Previous time to four | Revised time to four |
| --- | ---: | ---: | ---: | ---: |
| 41 | 2 | 4 | — | 3.68 s |
| 42 | 3 | 4 | — | 6.82 s |
| 43 | 2 | 4 | — | 6.69 s |
| 44 | 4 | 4 | 14.33 s | 9.19 s |
| 45 | 3 | 4 | — | 5.79 s |

### Fixed placement and state budgets

This isolates the guided whole-piece sampler. Both versions use the first
playable Sponge level, seed 41 with the guided stream offset, and a
deterministic WebAssembly primary search capped at 2,500 expanded states.
Each distinct eligible placement receives full difficulty assessment.
The script checks every solution on its own board and performs all directed
cross-replays between harder boards. The baseline uses the sampler from
immediately before goal footprints and translation batches.

```sh
node src/tests/mis_feasibility_quartet_node.js --game Sponge --seed 41 \
  --baseline-bundle "$PREVIOUS" --placements 12
node src/tests/mis_feasibility_quartet_node.js --game Sponge --seed 41 \
  --baseline-bundle "$PREVIOUS" --placements 17 --fixed-player
```

| Draws and eligibility | Version | Distinct drawn | Eligible | Solved | Harder | Largest group | First draw with four |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 12, any player start | Previous | 7 | 7 | 4 | 2 | 2 | — |
| 12, any player start | Revised | 12 | 12 | 12 | 8 | 4 | 5 |
| 17, original player start | Previous | 8 | 6 | 3 | 1 | 1 | — |
| 17, original player start | Revised | 17 | 8 | 8 | 6 | 4 | 17 |

Both previous runs included two cutoffs and one confirmed unsolvable board.
Two of the four boards in the first revised group differed only by the
player's starting position. As a stricter follow-up, exclude any proposal
that moves a player part before assessment. This is a measurement filter.
Auto still offers changes to the player start.

The second group contains draws 1, 6, 10 and 17. These shift one complete
goal to another crate, move a crate down, move a crate up and right, and
shift one complete goal up, respectively. Their effort scores were 644,
1,939, 786 and 664 against the seed's 503. Each saved solution won only its
own level after export and recompilation. This is a single-level sampling
experiment. The wall-clock comparisons above still apply.

The earlier local bundle had SHA256
`48472a16c378a0a5d931cb32a25e2947f6b445579dc4b203aaa91404f88a7585`.

### Placement coverage on other starts

As a sampling check, draw 64 translations per playable start with
`policy.move` and a fresh RNG seeded with 41. Every returned board passed
the structure policy and the seed boards stayed unchanged. Across ten
Sponge starts this produced 37–64 distinct edits per start. The first
level had 51. The six starts in Big Dog and Little Dog had 45–64. In
Elephant the results were 11, 9, 9, 8, 4, 0, 14 and 0. No solver ran
in this check. Large pieces can still have very few valid placements.

## Tight rooms in Elephant

The elephant spans all five columns of the interior in levels 6 and 8.
Checking every other in-bounds origin against the authored shape and
overlaps gives **zero** clear translations on both levels. On level 6,
an upward shift covers a water tile and a downward shift covers water
and a log. On level 8, a log blocks the upward shift and an internal wall
blocks the downward shift. These constraints concern starting layouts.
The game's movement rules allow some overlaps during play.

Use the optimizer bundle from immediately after the Sponge work as
`PREVIOUS` (SHA-256 `d8beb3c42faf8aedfb9b973d62dcbd52de990a23dbf060c0e295ca5856180427`).
The room sampler keeps the full elephant intact. It can change the
surroundings independently or clear space while translating the player.
None of the changes add a solver pruning condition.

```sh
for level in 6 8; do
  for seed in 41 42 43; do
    order=
    if [ $(((seed + level / 2) % 2)) = 0 ]; then order=--reverse; fi
    node src/tests/mis_feasibility_quartet_node.js --baseline-bundle "$PREVIOUS" \
      --game elephant --level "$level" --ms 15000 --seed "$seed" $order
  done
  node src/tests/mis_feasibility_quartet_node.js --baseline-bundle "$PREVIOUS" \
    --game elephant --level "$level" --placements 32 --max-expanded 12000 --seed 41
done
```

### Single-worker Auto

These are paired WebAssembly runs on the Mac. The two jobs alternate.
The previous version did not find four qualifying boards in any of
the six 15-second runs. The table shows its largest group and the
revised version's time to four. These timings depend on machine load.

| Level | Seed | Previous group | Revised time to four |
| --- | ---: | ---: | ---: |
| 6 | 41 | 1 | 11.05 s |
| 6 | 42 | 3 | 12.68 s |
| 6 | 43 | 1 | 13.58 s |
| 8 | 41 | 1 | 10.62 s |
| 8 | 42 | 1 | 9.86 s |
| 8 | 43 | 0 | 10.70 s |

### Fixed work and solution overlap

The previous whole-piece sampler produced no distinct edits on either
level in 32 draws. With the new sampler, every drawn board preserved the
shape. The 12,000-state primary cap leaves enough room to solve both seeds.

| Level | Seed effort | Distinct | Solved | Higher effort | First group of four |
| --- | ---: | ---: | ---: | ---: | ---: |
| 6 | 841 | 32 | 18 | 7 | Draw 22 |
| 8 | 3,440 | 32 | 16 | 5 | Draw 13 |

As controls, 12 draws on the first level of Sponge gave 12 solves and
eight improvements in each version. Big Dog and Little Dog level 1 gave
eight solves and no improvements in either version. Levels 4 and 6 of
that game hit the seed cap in both versions, so provide no comparison.

The benchmark now replays each group through the first win after both
arms finish. `seedVisits` gives the first input count at which a path
visits the original starting board, or null. `sharedTransitions` counts
the identical ending of each pair of board paths. A common final board
alone counts as zero. `longestMatchingChanges` counts consecutive moves
with identical object additions and removals at the same locations, even
when stationary scenery differs. An unchanged board breaks such a run.
These diagnostics do not affect selection or timing.

Level 6 had no shared ending in its first four, but one pair repeated
36 consecutive board changes. On level 8, three of the four boards
(draws 4, 8 and 13) had solutions sharing at least 57 final transitions.
The fourth board moved an interior wall. Exhaustive search from the
three similar boards and the original start reached 5,636 distinct
boards under the original JavaScript rules. Reverse breadth-first search
from the four winning states found the following shortest paths.

| Draw | Minimum inputs | Inputs to original start on every shortest path | Minimum avoiding the original start |
| --- | ---: | ---: | ---: |
| 4 | 61 | 20 | 63 |
| 8 | 68 | 27 | 72 |
| 13 | 60 | 19 | 66 |

All three must solve the original 41-move puzzle as part of any shortest
solution. The 12 failed cross-replays therefore overstate the variety.
The full first batch on level 8 gave 62 distinct edits, 30 solves and
nine improvements. Eight of the nine sampled shortest paths visited the
original start. Only the wall edit avoided it.

### A second edit on level 6

The first batch on level 6 gave 86 distinct edits, 51 solves and nine
improvements. A separate offline experiment tried a further change to
promising layouts. Select four different water layouts that beat the
original 48 inputs and 841 effort, and require both the portfolio and
shortest solutions to fail on all other boards. Prefer a shorter longest
run of matching changes between any pair of shortest paths.

The following four can be reproduced by sampling the first draw from
the seed, then the second draw from that parent. Start each stream at
`(41 + 0x80000000) >>> 0` and use the guided program alone.

| First draw | Second draw | Effort | Minimum inputs |
| ---: | ---: | ---: | ---: |
| 32 | 8 | 2,074 | 49 |
| 4 | 56 | 1,513 | 51 |
| 28 | 25 | 976 | 52 |
| 28 | 15 | 4,155 | 64 |

After export and recompilation, original JavaScript breadth-first search
confirmed all four minima and the seed's minimum. Both sets of recorded
solutions passed all own replays and failed all directed cross-replays.
At most 17 consecutive changes match between the recorded shortest paths.
This additional selection and verification took place outside the timed
runs. Solver effort and minimum length cannot establish human difficulty.

## Ranking saved solutions

The previous desktop prototype compared eight unpinned boards by
cross-replaying their saved solutions. The new **Different solutions**
option also compares each route to the original level and checks how
much of the shorter route repeats. Comparing actual tile changes
detects common moves even when a difference in fixed scenery prevents
the boards from ever being identical.

The overlap threshold is a heuristic. A sequence must contain at least
four consecutive board changes and cover at least 75% of the shorter
route's changes. Ignore unchanged frames and stop at the first win.
An exact visit to the settled original start counts separately at any
step before winning, even before the first input. Original-engine replay also checks
for solutions that transfer in either direction between a candidate
and the original, and between the selected candidates.

### Results on the same recorded inputs

Rank the solved boards from the preceding experiments by decreasing
effort, breaking ties by draw number. Compare the earlier selector to
the new selector on the same eight finalists, then widen to 24.
The two Sponge samples overlap. Use them as separate checks.
The table gives the size of the best qualifying group up to four.
A single qualifying board does not earn a group label in the UI.

| Sample | Solved boards | Previous, first 8 | Revised, first 8 | Revised, first 24 | Revised, higher effort only |
| --- | ---: | ---: | ---: | ---: | ---: |
| Elephant 6 | 51 | 4 | 3 | 4 | 3 |
| Elephant 8 | 30 | 4 | 1 | 4 | 1 |
| Sponge 1 | 12 | 4 | 2 | 2 | 2 |
| Sponge 1, fixed player | 8 | 4 | 3 | 3 | 3 |

On Elephant 8, three of the previous picks visited the original start.
The new four had zero visits and zero common final board transitions.
The fourth qualifying board ranked 17th by effort. Including it reduced
the group's mean effort from 3,476 in the earlier prototype to 1,868
in the revised comparison. The starting level scored 3,440. Users who
want the highest solver effort can keep the default **Hardest** order.

The earlier Sponge groups each had two routes with 33 shared final
transitions. No revised pair had a shared ending on these samples.
Each revised pair failed both directed cross-replays. An independent
longest-common-substring check confirmed the change threshold on each
pair. Other solutions could follow different routes.

On this Mac, medians of three fresh rankings of the four solved pools
ranged from 100 to 364 ms. Immediate repeats with cached replays took
under 0.4 ms. These measurements exclude compilation, solving, worker
startup and the independent checks. The browser runs the comparison
in a dedicated worker.

### After shortest-path proofs

The first comparison used stored solver routes. In a separate check
on Elephant 8, replace the original solution with a shortest JavaScript
solution and prove the visible eight suggestions one by one, re-ranking
after every proof. Draws 1, 3, 39 and 48 remain after the order settles.
Their shortest lengths are 42, 21, 32 and 22 inputs. All four boards
survived export and recompilation. Each route won only its own board,
failed on the original level and avoided its starting position.

`mis_feasibility_quartet_node.js` now includes `differentSolutions` for
the harder finalists found by the time the original search stops.
The additional replays run after both arms finish. The fixed-work
Elephant 8 command above, with 16 draws, checks four harder finalists,
detects the three visits and retains draw 1. This narrower comparison
excludes lower-scoring alternatives that the UI can still offer.

## Feeding solution comparisons back into Auto

Compare the same whole-piece sampler with and without feedback. The
deterministic WebAssembly runs below use the same starting board, RNG
seed, proposed edit stream, number of draws delivered to the generator
and primary expansion cap. Only the order of delivery can change. A
deferred edit can fall outside the fixed budget. The sampler still
checks locks, intact shapes and goal feasibility.

After each solve, both arms replay the saved routes under the original
JavaScript rules. The treatment sends the comparison back before the next
draw. The control ignores it. The comparison includes easier boards, just
like **Different solutions**. All samples below fit into one batch of 24
solved boards. The app batches asynchronously, also draws from ordinary
Auto and can replace solutions with shortest-path proofs. These fixed-draw
results isolate the policy. They do not measure elapsed time in the app.

An edit is grouped by the union of the object bits that differ from the
starting board, across all tiles. A repeat can be a visit to the original
start, a conflict with the original solution or a conflict with an earlier
candidate seen during selection. The last category includes shared
winning prefixes and witnessed overlap or transfer. A selected representative
counts in favour of its edit group. A difference of two votes against a
group triggers deferral. In an initial trial, one vote moved a useful
Elephant 6 edit outside the 32-draw budget for seed 41, reducing the group
of higher-effort solutions from three to two. The two-vote margin kept it.

```sh
for seed in 41 42 43; do
  for level in 6 8; do
    node src/tests/mis_feasibility_quartet_node.js --solution-feedback \
      --game elephant --level "$level" --placements 32 --max-expanded 12000 --seed "$seed"
  done
  node src/tests/mis_feasibility_quartet_node.js --solution-feedback \
    --game Sponge --placements 12 --max-expanded 2500 --seed "$seed"
done
node src/tests/mis_feasibility_quartet_node.js --solution-feedback \
  --game 'big dog' --placements 12 --max-expanded 2500 --seed 41
```

Each pair shows control → feedback. “First four” is the first draw with
four compatible saved routes under the stronger comparison above. A dash
means the budget expired first. The last column runs the same comparison
on the strictly higher-effort subset alone, after generation.

| Level | Seed | Solves | Visits to original start | First four | Final group | Higher-effort group |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Elephant 6 | 41 | 18 → 18 | 0 → 0 | 20 → 20 | 4 → 4 | 3 → 3 |
| Elephant 6 | 42 | 16 → 16 | 0 → 0 | 25 → 25 | 4 → 4 | 3 → 3 |
| Elephant 6 | 43 | 17 → 17 | 0 → 0 | 16 → 16 | 4 → 4 | 3 → 3 |
| Elephant 8 | 41 | 16 → 18 | 4 → 3 | 32 → 26 | 4 → 4 | 1 → 1 |
| Elephant 8 | 42 | 16 → 18 | 5 → 3 | — → 26 | 3 → 4 | 1 → 1 |
| Elephant 8 | 43 | 15 → 17 | 4 → 3 | — → 28 | 3 → 4 | 1 → 1 |
| Sponge 1 | 41 | 12 → 12 | 1 → 1 | — → — | 2 → 3 | 2 → 3 |
| Sponge 1 | 42 | 12 → 12 | 1 → 1 | — → — | 2 → 3 | 2 → 3 |
| Sponge 1 | 43 | 12 → 11 | 1 → 1 | — → — | 2 → 3 | 2 → 2 |
| Big Dog and Little Dog 1 | 41 | 8 → 8 | 0 → 0 | — → — | 1 → 1 | 0 → 0 |

On Elephant 8, seed 41, both arms reached four. The reported primary
expansion count through that draw fell from 79,308 to 67,411. This excludes
the seed, refinement and comparison costs. Across the three seeds, the
number of higher-effort solves fell from 16 to 12. Each arm still had only
one qualifying higher-effort route per seed. The extra variety came from
allowing easier alternatives. On Sponge the higher-effort group improved
in two runs. None of these runs found four distinct higher-effort routes.

Use `firstDistinctFour`, `primaryStatesToFour` and `shelf` for the
feedback comparison. The older `firstQuartetDraw` and `best` fields
still measure mutual transfer alone on higher-effort boards. The
`differentSolutions` field applies the stronger checks to that subset.
