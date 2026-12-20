# Puzzle Pocket optimizations in the desktop engines

Compared with `f41a22ab` on Windows using MSVC 19.44 Release and Node
22.12.0. All measurements used the regular game engines, solver runners
or JS test fixtures. The existing MIS95 desktop distribution, its pinned
native binaries and the standalone CPU/GPU generation study are unchanged.

## Native results

| Workload | Original | Experiment |
|---|---:|---:|
| 178 games, 11,286 calls to turn | 569.01 ms | 488.82 ms |
| River Puzzle portion of that run | 68.59 ms | 12.87 ms |
| Other 177 games combined | 500.41 ms | 475.95 ms |
| Nine BFS solves | 598.5 ms | 571.5 ms |
| Synthetic random group with 4,096 choices, per turn | 1,227.78 µs | 3.69 µs |

For each game in `src/tests/good_games` the interpreter ran the first
playable level with seeds `compare-0` and `compare-1`. Each replay took 32
inputs or stopped at a win or transition. The repeating sequence was up,
left, down, right, action, right, down, tick. The second seed began three
inputs later and ran without audio. Both runs used Yield and disabled
playable undo. Only the turn call was timed. The table sums the per-game
medians from six alternating pairs. The median individual game took 3.2%
less time. A few games got slower, including Tiny Treasure Hunt at 38.71
to 39.50 ms.

Every recorded board word, turn flag, current level, pending AGAIN flag,
audio seed and RNG state matched the original interpreter. The fast path
for a two-choice random fill performs the first pass normally, then reuses
the ordered matches while preserving every draw, the first unchanged pass
and the 200-pass limit. Runtime counters and debugging use the general
path. Random groups use one weighted draw and decode its row indices
directly. The 8×8 stress case runs `random [ ] [ ] -> [ random Color ] [ ]`
with two choices of Color. It exaggerates the cost of building the full
Cartesian product. It is not representative of typical games.

### Native solver

The solver now checks the temporary interpreted child against the visited
table before copying it into a node. Full RNG keys still include every byte.
The interpreter skips the failed-movement scan when neither rigid rollback
nor failure sounds need it. Generated compact turns keep the rescan for
movement intersection masks.

Eight alternating pairs per case used BFS, one worker, a timeout of 8,000
ms, default storage and standard exact state keys. Times below are medians
of the solver's `elapsed_ms` in the 64-bit mask build. The sample was chosen
from levels the baseline could finish. It tests equal work and gives no
estimate of extra solves at a time limit.

| Game | Level index | Original ms | Experiment ms |
|---|---:|---:|---:|
| 15 push pull levels | 3 | 145 | 134 |
| atlas shrank | 5 | 113 | 111.5 |
| heroes_of_sokoban | 13 | 102 | 95.5 |
| mazezam | 43 | 97.5 | 93 |
| push pull | 3 | 26.5 | 24.5 |
| whaleworld | 3 | 16 | 16 |
| Crates move when you move | 7 | 10 | 9 |
| icecrates | 9 | 27.5 | 27 |
| alternatey | 2 | 61 | 61 |

Both builds generated 104,318 successors and rejected 72,554 duplicates.
The original interpreter replayed all nine solutions. Another 256 smoke
cases matched in status, solution, frontier size and search counts across
BFS, weighted A*, greedy and portfolio with compact/full node storage and
exact/hash keys.

## JavaScript and generation

- With the same 4,096-choice stress case, JS turns fell from 39.72 to
  5.17 µs. River Puzzle fell from 956 to 828 µs. Garten der Medusen and
  The Legend of Zokoban changed by about 2%. These are medians of five
  pairs of warmed Node runs. Fixed-input traces matched across 178 titles.
- Opt in with `--solver-private-random` to omit a proven isolated random
  animation during search. The solver restores the original rules and
  replays each win. Only River Puzzle qualified in 184 solver games.
  Two ordinary BFS searches timed out after 2.5 seconds. The two
  accelerated runs took 597.18 and 597.52 ms including replay. Both found
  a 33-input solution in 10,780 expansions. The timeout prevents a full
  baseline comparison of shortest solution length.
- In the shared JS transform matcher, simple one-word patterns use
  precomputed masks. Repeated choices track sparse positive anchor cells
  in scan order and recheck all conditions on the live board. Compared
  with the original on 1,011 parsed presets from 178 games, all 6,066
  boards and next draws agreed. Seeds 53–58 used empty, partial and full
  frozen masks twice. Candidate positions examined fell from 159,258,061
  to 90,755,205. This is a work count. End-to-end generation throughput and
  harder-level yield remain unmeasured.
- The software canvas fixture matched all 1,657 frames from the 99 Pocket
  titles. Across 1,318 changed frames it counted 322,539 sprite draws
  before and 12,075 after. Browser frame time remains unmeasured.
- JS synthesis of the 217 distinct effects in a Node Web Audio mock fell
  from 342 to 315 ms and 349 to 329 ms across two alternating tests.
  PCM, noise draw count and cache ordering matched. Idle prewarming stayed
  out because whole effects could take 43 ms and the resumable prototypes
  slowed demand synthesis.

## Verification

Run the following from the repository root with the usual Release build.

```powershell
node src/tests/run_tests_node.js
node src/tests/mis_core_node.js
node src/tests/mis_transform_analysis_node.js
node src/tests/run_solver_tests_js.js src/tests/solver_tests --game riverpuzzle.txt --strategy bfs --timeout-ms 2500 --solver-private-random --no-solutions
build/native/Release/puzzlescript_cpp.exe test simulation-corpus src/tests/resources/testdata.js
ctest --test-dir build -C Release -R '^(interpreter_random_matches|interpreter_codegen|interpreter_replacements|solver_compiled_profile_replay|puzzlescript_solver_smoke|puzzlescript_solver_determinism_smoke|puzzlescript_solver_js_parity_smoke)$'
```

All 1,110 JS tests and their auxiliary checks passed. Both native mask
widths passed all 731 simulations and the selected interpreter, solver and
compiled profile checks. The large-board AGAIN workload produced matching
checksums in all 16 cases across the interpreter and compact backend.

Three additional checks failed on both the original and modified 64-bit
builds. `solver_generated_replay` expects four successors after a bounded
expansion. `cached_again_tests` reports a reevaluated Yield continuation.
`compact_turn_codegen_dirty_shape_node.js` expects a generated movement
write constant that was absent in both outputs. Their assertions remain
unchanged.
