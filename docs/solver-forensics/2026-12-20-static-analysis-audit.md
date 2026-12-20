# PuzzleScript static analysis and code tags

20 December 2026 · [Revision 63fe5543](https://github.com/increpare/PuzzleScript-labs/tree/63fe5543b57ea09227f164fb47999133dab6d4cd) · [17 small programs and observed results](2026-12-20-static-analysis-audit.json)

**Follow-up.** The solver fixes after this audit restore the expected BFS lengths for all nine solvable search examples in the JS CLI and both MIS95 backends. The impossible example remains unsolvable. Inferred Action removal is suspended. The [soundness notes](../../src/tests/STATIC_ANALYSIS_SOUNDNESS.md#solver-input-and-state-reductions) describe the new safeguards.

The second pass repaired the movement, overlap, cleanup and layer proofs in findings 6–10. The Node and MIS95 reports now share validation through rule lowering. Reports preserve titles and serialize movement origins as an array.

I measured the [new level labels](../../src/tests/STATIC_ANALYSIS_SOUNDNESS.md#authored-level-invariants) on the same 184 games and 1,346 playable levels. The object counts below exclude background members and game-wide singletons.

| Result after the fixes | Coverage |
| --- | --- |
| At least one additional level-specific singleton | 367 levels in 67 games |
| Positive minimum on every playable start | 424 object/game pairs in 125 games |
| At least one blocked compiled variant | 581 levels in 85 games |
| At least one fully blocked rule line | 575 levels in 84 games |
| A constant win clause | 153 levels in 34 games |
| An ALL clause with no possible subject | 78 levels in 15 games |

The [conservation passes](../../src/tests/STATIC_ANALYSIS_SOUNDNESS.md#conservation-of-resources-and-regional-counts)
found additional proofs in 47 of the same 184 games. The counts below overlap by game.

| Conservation result | Facts | Games |
| --- | ---: | ---: |
| Weighted total | 5 | 2 |
| Constant remainder | 33 | 11 |
| Count per row | 1 | 1 |
| Count per column | 1 | 1 |
| Count per connected region, per authored board and object | 397 | 40 |

In [The sponge what lights up the seafloor](../../src/tests/solver_tests/The%20sponge%20what%20lights%20up%20the%20seafloor.txt#L482),
two thin sponges can compress into one thick sponge. The analyser proves that
`2·sponge_thick + sponge_thin` stays constant and `sponge_thin` keeps its
parity. In [All Green and Blue on Yellow](../../src/tests/solver_tests/All%20Green%20and%20Blue%20on%20Yellow.txt#L107),
the push directions establish that each row keeps its `CrateV` count and
each column keeps its `CrateH` count.

The [authored layout pass](../../src/js/static_analysis_composites.js) found
40 candidate pieces across 30 of those games. Eighteen span multiple cells
in 14 games. The other 22 combine objects on different layers of the same
tile. With weighted and modular expressions included, 39 games supply at
least one hint for Auto. Which hints apply depends on the edited board.
These counts measure coverage, not the accuracy of the inferred pieces.

The original observations, JSON evidence, proposed labels and source line numbers below refer to revision `63fe5543`.

**The most important bug was a false “unsolvable” result in MIS95.** With optimization enabled, both the JavaScript and WebAssembly backends lost solutions on the same four small programs. The failures cover three distinct causes. Both backends also returned a three-input solution where one input suffices. Every affected program is deterministic and needs neither undo nor restart. Replaying only the solutions the optimizer finds cannot catch these failures.

I would keep explicit `noaction`, suspend inferred Action removal, and block rule deletion and state projection when their proofs depend on the gaps below. While fixing the proofs, rerun negative results on the original rules before treating a level as impossible. For shortest-path claims, also compare optimal distances.

## What changes a solver result?

These are targeted counterexamples. The table gives baseline breadth-first search in the JavaScript CLI and a separate comparison of the checked-in MIS95 JavaScript and WebAssembly builds. CLI switches are opt-in. The [MIS worker](../../src/js/mis/mis_worker.js#L73) prepares optimizations unless disabled. I exercised its underlying modules in Node, without a browser or desktop UI.

| Program in the evidence file | Original JS BFS | Change in the JS CLI | Optimized MIS95 (both backends) |
| --- | --- | --- | --- |
| `action` | Action | `--solver-opt action` exhausts | Unsolvable |
| `partial`, same rules with two win clauses | Action | `--solver-opt action` exhausts | Unsolvable |
| `aggregate` | Action | `--solver-opt action` or `all` exhausts | Unsolvable |
| `again` | Right, Action | `--solver-opt win-relevance` or `--solver-hash-projection` exhausts | Unsolvable |
| `players` | Action | `--solver-opt action` needs three inputs | Three inputs |
| `switch` | Action, Right, Right | `--solver-hash-projection` exhausts | Solved in three |
| `property` | Action, Right | `--solver-static-hash` exhausts | Solved in two |

The backends can choose different equally short directions. For `again`, any direction works as the first input. The [MIS optimizer](../../src/js/mis/mis_optimizer_entry.js#L218) checks only solved results. No replay ran in any false-negative case. Its original-game replay accepted the longer `players` solution.

### 1. Action equivalence loses ordering and player identity

In `action`, start with `PG` and win with `Some Player on Goal`. Player and Goal use different layers.

```text
[ right Player ] -> cancel
[ action Player ] -> [ right Player ]
```

Right queues cancellation before the conversion rule. Action passes the cancellation test and then becomes Right. It is the only winning input. The analyser proves `action_effects_covered_by_directional_inputs`. [Direction coverage](../../src/js/static_analysis.js#L1113) collects reachable movements and [checks for consumed movements](../../src/js/static_analysis.js#L1162). A command can observe a movement without consuming it. The [optimizer](../../src/tests/solver_static_opt.js#L1113) then inserts `noaction`.

`players` shows why even a command-free proof needs a **single common direction**. Marked players go right and unmarked players go left on Action. Each rule individually assigns a legal direction. No ordinary input moves both players towards their respective goals in one turn.

`transient` breaks the [other shortcut](../../src/js/static_analysis.js#L1226). Orthogonal inputs cancel. A rule writes Flag and queues `win`, then a late rule erases Flag. Only Action wins. The analyser ignores the semantic command because all changed counts belong to temporary objects. The runtime probe rejects this at the initial board. The proof relies on absence from the authored start boards. The arbitrary-board MIS analysis avoided this particular failure.

**Suggested fix.** Split `action_identity` from `action_equivalent_to_direction(d)`. Require equality of complete successor states including terminal outcome, queued effects, follow-up turns and RNG. Start with a narrow syntactic proof such as unconditional conversion of every player before any possible observer, with no competing group or loop entry. Keep commands and rigid effects as blockers even if the final object counts agree.

### 2. A full target mask can be an AND condition

`aggregate` has just Background, Player and Flag on separate layers. `Whole = Background and Player and Flag`. The only rule is `[ action Player ] -> [ action Player Flag ]`. The win condition `Some Player on Whole` becomes true only after Action.

[buildWinconditions](../../src/js/static_analysis.js#L137) infers an omitted target by counting mask members. It drops the explicit target, sets `plain`, omits the win edge, marks Flag cosmetic and proves `no_reachable_action_effects`. The [compiler](../../src/js/compiler.js#L4801) retains aggregate flags at indices 4 and 5, and the [engine](../../src/js/engine.js#L4131) uses them. [Native win reads](../../native/src/solver/static_analysis.cpp#L875) also discard a full mask.

**Suggested fix.** Preserve an explicit `has_on_clause` bit and `any` / `all` matching modes independently for each operand. At minimum, never elide an aggregate target. Check an explicit full OR, a full AND and a missing target separately. Across these examples, each of the three inferred Action proof reasons has a counterexample. Explicit `noaction` is a separate metadata case.

### 3. AGAIN observes the entire board

In `again`, a single cell starts with Player and Flag. The only win comes from the last rule.

```text
[ Flag ] -> [ ]
[ action Player ] [ ] -> [ action Player ] [ Flag ]
[ action Player ] -> again
[ stationary Player ] -> win
```

Action immediately restores the original Flag, so the board is unchanged. A blocked direction first removes Flag. Now Action changes the board and the automatic turn wins. The [engine compares the full board](../../src/js/engine.js#L3991) and [requires a change for AGAIN](../../src/js/engine.js#L4051).

[Win relevance](../../src/js/static_analysis.js#L3960) proves the deletion irrelevant. [Hash projection](../../src/js/static_analysis.js#L1723) independently offers Flag with no blockers. Removing the deletion or identifying the two boards destroys the solution. Native hash projection also fails. The [cosmetic rule pass](../../src/tests/solver_static_opt.js#L788) already has an AGAIN guard, but these paths bypass it.

**Suggested fix.** Model the engine's changed-board test as a dependency of AGAIN. Until then, block these reductions in games with AGAIN unless the transformation independently preserves that test. Apply the same restriction to [native projection](../../native/src/solver/static_analysis.cpp#L1964). A rule that changes only an otherwise invisible bit can still schedule gameplay.

### 4. A switch that opens a route is marked cosmetic

`switch` starts at `P#G`, with Player and Wall on one layer. Switch and Goal each have their own layer.

```text
[ Switch ] [ Wall ] -> [ ] [ ]
[ action Player ] -> [ action Player Switch ]
```

Action sets the switch. On the next turn the first rule clears the wall before movement. Both rules and Switch are tagged cosmetic, although Wall is non-cosmetic. Hashing away Switch merges the Action successor with the root. BFS visits one state instead of five.

[Rule classification](../../src/js/static_analysis.js#L2607) starts from direct reads. [Object classification](../../src/js/static_analysis.js#L2520) subsequently protects collision siblings, without feeding Wall back into the rule analysis. The separate [win-relevance roots](../../src/js/static_analysis.js#L3930) already account for mover layers. Native projection kept Switch.

**Suggested fix.** Close rule and object relevance together, including implicit reads by movement resolution. Preserve the distinction between an object omitted from a visited key, a removable rewrite and a display-only effect. Require a positive proof for each use. The [JS consumer](../../src/tests/run_solver_tests_js.js#L932) currently accepts a candidate with an empty blocker list.

### 5. An OR property does not occupy every layer it mentions

`property` uses layers `Player, Wall, A` and `B`, with `T = A or B` and `X = B and Wall`. Start at `PX` and win with `Some Player on B`.

```text
right [ action Player | T ] -> [ T | Player ]
right [ B no Wall | Player ] -> [ Player | B ]
```

The first rule binds B, overwrites Wall with Player and moves B to the left. The second restores Player and B. Only Wall differs. The analyser omits Wall from `objects_erased` and reports `static`, `may_be_destroyed=false`, `never_decreases` and `exactly_one`. The runtime count after Action is zero. [Static hashing](../../src/tests/run_solver_tests_js.js#L905) drops that difference.

[JS](../../src/js/static_analysis.js#L2928) and [C++](../../native/src/solver/static_analysis.cpp#L175) both use possible membership on a layer as evidence that its slot is taken. This affects [count deltas](../../src/js/static_analysis.js#L1939) and [write sets](../../src/js/static_analysis.js#L3043). Both implementations report Wall static.

**Suggested fix.** For each positive term, exclude a sibling only when every viable alternative forces an incompatible occupant on that same layer. Preserve the disjunction through negation and binding. [lhsCellExcludesObject](../../src/js/static_analysis.js#L1855) already illustrates the conservative test. Extend the [existing mixed-property fixture](../../src/tests/static_analysis_testdata/object_tags/static-mixed-property-same-layer-outsider-preserved.txt) with a stacked target and outsider. Its original board separates them.

## Other incorrect certificates

### 6. An exhaustive application can undo an earlier assignment

`overlap` uses `PP.P..` and one rule.

```text
right [ Player | | no Marker ] -> [ Player Marker | no Flag | Flag ]
```

The [setup analysis](../../src/js/static_analysis_setup.js#L169) certifies `idempotent_effect`. The engine's `tryApply` gives the following zero-based positions.

| Invocation | Matches at entry | Flag cells at exit |
| --- | --- | --- |
| First | 0, 1, 3 | 3, 5 |
| Second | 0, 3 | 2, 3, 5 |

Match 0 writes Flag at 2. Match 1 clears it. Match 3 marks cell 3, invalidating match 1. Next time match 0 can write the same bit again, and it sticks. This needs **no new match**. The rule already has `may_invalidate_other_matches=true`.

**Suggested fix.** Reject overlapping writes with incompatible assignments, or prove that no surviving tuple can redo a cancelled write. Reuse the [compiler's fixed replacement check](../../src/js/compiler.js#L3871) and exercise the [second-invocation oracle](../../src/tests/lib/static_analysis_intra_turn_oracle.js#L218). This disproves the [documented local guarantee](../../src/tests/STATIC_ANALYSIS_SOUNDNESS.md#setup-rule-certificates). I found no engine shortcut that currently retires this rule based on that tag.

### 7. Movement sets lose edges in the dependency graph

| Program | Writer | Reader |
| --- | --- | --- |
| `horizontal` | `[ Player ] -> [ right Player ]` | `[ horizontal Player ] -> [ Player Flag ]` |
| `moving` | `[ Player ] -> [ action Player ]` | `[ moving Player ] -> [ Player Flag ]` |

On one cell the second rule's `findMatches` changes from `[]` to `[[0]]` immediately after the first rule runs. Both reports have a proved `program_flow` with **zero** wake edges. In `moving` the reader also has `reads_action=false` and the game has `has_action_rules=false`.

[Expansion](../../src/js/static_analysis.js#L2789), [wake tests](../../src/js/static_analysis.js#L3560) and [Action tagging](../../src/js/static_analysis.js#L351) use different string comparisons. [The language](../../src/js/languageConstants.js#L30) includes Action in `moving` and excludes it from `orthogonal`. Use the same movement bit sets for all three operations. Handle stationary as a zero test and erasing a movement as a possible wake. Check every aggregate against each concrete bit and zero. These examples test the reported graph. They do not establish a failure in the engine's separate execution masks.

### 8. A random clear need not clear

Both examples first write Flag on every Player. Both certify `temporary=true`, meaning Flag cannot survive a stable turn. Both fail that assertion on the first Right input.

* `random_group` starts with `PP`. A `late random [ Player ] -> [ Player ]` group continues with `+ late [ Flag ] -> [ ]`. Seed 9 leaves one Flag. [Group selection](../../src/js/engine.js#L3078) chooses a tuple, so the continuation has no guarantee of running for each Flag.
* `random_rhs` starts with `P`. The late rule `late [ Flag ] -> [ random Toggle ]` can choose Flag again because `Toggle = Flag or Other`. Seed 1 does so.

[The clearer test](../../src/js/static_analysis.js#L2437) inspects the individual rule's random flag and only checks ordinary positive RHS terms for reintroduction. Require an exhaustive group and absence of the object from **all** possible RHS outcomes, including implicit carries. Test deterministic control cases along with both random cases.

### 9. Two same-layer members can survive an accepted replacement

`stacked` is a warning case. Compilation succeeds with `A, B, C` on one layer, `T = A or B or C`, `U = B or C` and `[ A no U ] -> [ A random U ]`. Start at `PA.` and press Action with seed 9. The engine leaves A and C in the same cell. The sum for T is two. The analyser certifies `never_increases`, `at_most_one` and `exactly_one`.

[The count analysis](../../src/js/static_analysis.js#L2313) collapses multiple writes that agree about membership into one slot. [The engine](../../src/js/engine.js#L2329) can combine a concrete bit with the random choice. Resolve the intended compiler behavior separately. Until then, withhold any proof that requires exclusive occupancy of an affected layer, including dependent property counts.

### 10. Two rows can overwrite the same cell within one tuple

Two [existing replay cases](../../src/tests/resources/testdata.js#L2350) already expose this. With A, B and C on one layer, `right [ A ] [ A ] -> [ B ] [ C ]` may bind both rows to a single A. The cell goes A → B → C. The report says `objects_written=[B,C]`, `objects_erased=[A]` and `B.may_be_destroyed=false`. The [documented contract](../../src/tests/STATIC_ANALYSIS_SOUNDNESS.md#L95) includes intermediate cell writes, even when the object never reaches a turn boundary.

[The second write](../../src/js/static_analysis.js#L3041) tests possible siblings against the original A. Include effects of overlapping earlier writes when building creation and destruction sets. [The count code](../../src/js/static_analysis.js#L1790) already finds pairs that can coincide. Intersect earlier sets with later clears and vice versa, retaining a separate calculation for the tuple's net count.

## What the editor and report tell the author

* **Proofs for erroneous source.** In `invalid`, Player and Goal share a layer and `[ Player ] -> [ Player Goal ]` writes both. The [Node validation gate](../../src/tests/ps_static_analysis.js#L48) rejects this. `misCompile` returns `ok=true, hasErrors=true`, which [can still set compiledText](../../src/js/mis/mis_app.js#L255). The [analysis worker entry](../../src/js/mis/mis_analysis_entry.js#L10) uses semantic compilation alone and returns ten proved facts. Apply the full validation gate to the exact source revision shown, or mark the analysis unavailable. The optimizer separately checks errors.
* **Win syntax versus solvability.** In `impossible` there is a `Some Flag` condition, no Flag and no creator. [`can_win`](../../src/js/static_analysis.js#L490) is true and the [tooltip](../../src/js/static_analysis_badges.js#L64) says “Some level can be won”. Rename it `has_win_trigger`. Its absence is useful evidence of impossibility. Its presence says nothing about reachability.
* **AGAIN versus RESTART.** [`tick_restart_possible`](../../src/js/static_analysis.js#L3907) is computed from `again_rules`. Its [tooltip](../../src/js/static_analysis_badges.js#L86) describes restarting the level. Prefer `may_request_again` and a separate `may_restart_level` based on restart commands.
* **Lost report fields.** [`buildPsTagged`](../../src/js/static_analysis.js#L554) reads `state.metadata.title` even when metadata is a key/value array. All 184 solver sources had a title line and none had a populated `ps_tagged.game.title`. `objects_originating_movement` is a Set, so plain JSON serialization emits `{}` even for `action`, which includes Player in the set. Normalize metadata and export a sorted array. Test an in-memory to JSON round trip.

## Why the checks can pass

1. **Replay can bypass the optimization.** [The parity check](../../src/tests/run_solver_tests_js.js#L5186) replays a solved baseline path and continues without comparing search outcomes. [Replay](../../src/tests/run_solver_tests_js.js#L3601) looks up inputs in `ACTIONS_WITH_ACTION`, even when the optimized search cannot choose Action. It never consults the projected visited set. The [baseline is compiled with baselineOpts but solved with opts](../../src/tests/run_solver_tests_js.js#L5316) as well. On `action`, `--solver-opt action --solver-opt-parity` exits 0 with `exhausted`. On `switch` and `again`, `--solver-hash-projection-parity` does the same. Compare completed search statuses **in both directions**, require equal lengths for optimal BFS, and treat time or node limits as inconclusive. Pass the original settings all the way through. Also replay every reported solution on the original engine with legal inputs.
2. **One satisfied clause hides the Action probe.** [`currentBoundaryIsTerminalWin`](../../src/tests/run_static_analysis_runtime_contracts_node.js#L1249) uses `some(Boolean)`, although the engine requires all win conditions. Adding `Some Player` above `Some Player on Goal` turns `action` into `partial`. The same incorrect proof now passes with zero Action and zero tick probes. Both [initial](../../src/tests/run_static_analysis_runtime_contracts_node.js#L2151) and [later](../../src/tests/run_static_analysis_runtime_contracts_node.js#L2355) checks are affected. Require a nonempty conjunction and account separately for command wins, startup and message state. Count skipped eligible checks.
3. **The JS baseline can miss a genuine win.** In `command`, a single cell, `[ action Player ] -> win` and no win conditions suffice. `processInput(4)` returns false for board change and enters the title screen. [The CLI](../../src/tests/run_solver_tests_js.js#L3567) requires `changed && …` to detect a win. It exhausts even with no static options. The same happens in `transient`. MIS and the native solver solve both in one Action. Check terminal outcomes independently of board mutation, before discarding no-op successors. This is a separate solver bug.
4. **An imported hint can make native search less conservative.** The [hint reader](../../native/src/solver/main.cpp#L672) accepts a proved `action_unnecessary`. [The merge](../../native/src/solver/main.cpp#L5092) ORs it with native inference. [The input list](../../native/src/solver/main.cpp#L841) then drops Action. Passing a full JS report via `--static-analysis-hints` changed native `action`, `aggregate` and `transient` from solved to exhausted, and `players` from one step to three. Without imported hints those four were fine. Require matching scope and proof version, then independently check the preconditions of any destructive reduction. The native `again` failure with `--solver-hash-projection` needs no imported hints.
5. **Two implementations can agree on a bad claim.** The [native parity runner](../../src/tests/run_native_static_analysis_parity_node.js#L113) mainly compares static-object names. Projection equality is conditional on a specific fixture path. Both implementations agree about the disappearing Wall in `property`. [Dynamic coverage](../../src/tests/static_analysis_dynamic_coverage.js#L50) explicitly leaves `program_flow` and `win_relevance` unchecked. Add independent engine checks for those families.

### A stronger regression oracle

For tiny deterministic programs, enumerate the reachable graph with full engine states and all legal inputs, including blocked directions. Keep terminal results and automatic-turn traces. For each pair of states sharing a proposed visited key, compare terminal outcomes and the keys of corresponding successors. For an eliminated input, require a retained input or the identity transition to reach an equivalent outcome **from the same state**. For deleted rules, compare original and transformed transitions. Emit the shortest input prefix reaching a discrepancy. Random seeds give counterexamples, but proving a random rule safe requires covering every outcome or withholding the claim.

For a wake graph, capture matches before and after each isolated writer. Every newly enabled reader needs an edge or a documented scheduling exemption. For an idempotence claim, run the same exhaustive invocation twice with intact movement masks. Include overlapping tuples where a later write removes a match. Keep the visible board, tentative movement, commands and stable turn boundaries distinct in the oracle.

## New invariants and labels worth adding

I scanned all 184 files in [the solver corpus](../../src/tests/solver_tests), covering 1,346 non-message levels and 15,510 tagged rule entries before runtime deduplication. The counts below measure opportunities with today's tags. They are estimates of label coverage. Recompute them after fixing the upstream proofs. Count each level once per row.

| Proposed label | Conservative test and use | Potential coverage |
| --- | --- | --- |
| `level.quantity.exactly_one`, `min_count`, `max_count` | Start with the level's actual count. A nondecreasing object retains that lower bound, a nonincreasing one that upper bound. Equal bounds certify uniqueness when both are 1. Surface the object and its witnesses. | 367 levels in 67 games have a conserved non-background singleton missing a game-wide singleton proof. |
| `quantity.at_least_one` | Nondecreasing and positive on every playable start, excluding the existing exactly-one cases. Enables “this type cannot disappear” explanations even with multiple instances. | 424 non-background game/object pairs in 125 games. |
| `unmatchable_on_level` | At least one required concrete object is outside the level's creation closure. For OR, all viable alternatives must be missing. Name the missing requirement. Mark a whole source line only when every compiled variant is blocked. | 574 levels in 84 games have such a solver-active variant by `objects_required` and `unreachable_objects`. |
| `constant_win_truth`, `vacuous_all` | Evaluate a clause on the start board if every operand is static or unreachable. Show the truth value and any empty subject set. Handle conjunction, aggregate matching and explicit `win` commands separately. | 136 levels in 33 games have at least one candidate clause. |

For example, [Hungry Kraken](../../src/tests/solver_tests/hungry%20kraken.txt#L638) requires `Some Body`. The board at zero-based source level index 3 has no Body and the closure finds no way to create one. There is no `win` command. This looks like end art, so “this clause is always false here” is a better default than an error. Recalculate level facts for an edited or generated board. Never transfer an authored-level proof to an arbitrary-board search.

### Labels that would make the failures easier to explain

| Priority | Proposal | What must be established |
| --- | --- | --- |
| First | `observes_board_change`, `may_schedule_again`, `may_win_without_board_change` | Separate the presence of a command, whether it can be queued, and whether it takes effect. Show which writes a whole-board comparison can observe. |
| First | `reads_action_bit`, `action_identity`, `action_equivalent_to_direction` | Expand movement sets. Reserve equivalence for a proof covering every player, observer, command and follow-up. Include the common direction or the reason the proof failed. |
| First | `must_occupy_layer`, `may_overwrite`, `layer_exclusivity_proved` | Intersect required layers across viable alternatives, union possible writes, and establish that all writes preserve exclusivity. This gives a precise explanation of the missing Wall and the stacked random spawn. |
| First | `overlap_write_conflict`, `exhaustive_clear` | Show conflicting offsets and object bits. Require compatible surviving assignments for idempotence and guaranteed execution plus erasure for temporary objects. |
| Next | `row_count_preserved`, `column_count_preserved`, `component_count_preserved` | Prove conservation within each region, covering explicit movement, inherited movement, input and direct replacement. Define components only by proved permanent barriers. Cross-wall rewrites or unknown transports block a proof. |
| Next | `weighted_count`, `count_modulo` | Extend [unit swap components](../../src/js/static_analysis.js#L1436) to small integer weights and parity. One Crystal splitting into two Shards suggests `2 × Crystal + Shard`. Check the weighted delta for every alternative, implicit overwrite and overlapping application. Reject unknown deltas. |

The last two extend the [earlier proposals](2026-07-03-static-analyzer-extension-proposals.md) and could explain why a target is unreachable even when the global object count looks right. The first four should also supply **blockers** to existing proofs.

**Scale of the risk.** 77 games use AGAIN. Of those, 38 offer a nonempty hash projection with no reported blockers, and 25 have no reported randomness and at least one win-irrelevant rule. 55 games have a left-hand OR spanning layers. 20 contain `moving` reads with `has_action_rules=false`. Of 78 positive Action-removal facts, 45 come from explicit `noaction`, 31 from `no_reachable_action_effects` and two from the input-independent proof. None uses the directional proof. These intersections identify where to review first. The solver regressions above were reproduced on the small programs, with no claim that 38 corpus games lose solutions.

**Presentation.** Give each label a scope (authored level, arbitrary board, tentative rewrite or stable forward turn), a status (proved, disproved by witness or unknown), and a short reason linked to source lines. Keep “proof rejected” separate from “property false”. Reserve solver-facing badges for positive proofs of the precise transformation in question.

## Verification record

Node v25.8.1, the committed MIS95 bundles, and a fresh native `puzzlescript_solver` with `PS_MASK_WORD_BITS=64` and LTO off. I ran the MIS modules in Node with the worker's engine order and shims, checking both the original and prepared models with BFS. The WebAssembly check used [the worker's attach and passthrough decisions](../../src/js/mis/mis_worker.js#L81). No browser interaction, packaged application or UI layout was tested. The native CLI is a separate build.

| Check | Result on the audited revision |
| --- | --- |
| `make static_analysis_tests` | Stops at [the avatar lookup](../../src/tests/ps_static_analysis_node.js#L177). Running subsequent commands individually gives 14 of 20 passing overall. The other failures are the rule-group and intra-turn unit scripts, fixture runner, runtime-contract unit script and full runtime replays. |
| Names and validation | `Avatar` is the display spelling and `avatar` the canonical key. [The second assertion](../../src/tests/run_static_analysis_runtime_contracts_node_test.js#L1017) similarly expects `player` in place of `Player`. The fixture runner stops at [an invalid randomdir on the LHS](../../src/tests/static_analysis_testdata/certified_wake_masks/wake-mask-movement.txt#L38). Isolating each fixture gave 320 of 321 passing. |
| Ordinary runtime contracts | 731 replays, 28 failures. 23 rejected inputs, many deliberately testing invalid rules or recovery, and five changed diagnostic expectations. Four involve encoded quotes left by [the HTML stripper](../../src/tests/run_static_analysis_runtime_contracts_node.js#L121). Recheck the separate `cyber-lasso` expectation. Ten additional replays explicitly allow unavailable analysis. |
| Same runner with `--intra-turn` | 53 failures including the same 28, plus 22 uninitialized sound records, the two real same-cell failures in finding 10 and one speculative AGAIN false alarm in Bouncers. The run is bounded and skips some probes, tuples and unmapped groups. |
| Direct rule probes | Rule-group, intra-turn, setup and synthetic scripts can run replacements without [turn initialization](../../src/js/engine.js#L3708). With `level.sounds` and `level.randomGen` initialized in a temporary in-memory harness, 11 group checks, 18 intra-turn checks, 34,560 setup boards and 6,875 synthetic boards passed. All 22 failing sound cases above also passed on focused rerun with initialized copies of the level. The unmodified suite still fails. |
| Other checks | Badge and MIS transform analysis tests passed. Cross-family consistency passed all 184 solver games. JS/native static-object parity passed on 184 games and 320 fixtures, subject to the limited comparison above. |

**Bouncers.** [The existing replay](../../src/tests/resources/testdata.js#L329) reports that WinBall reversed before commitment. The fifth [AGAIN preparation](../../src/js/engine.js#L3637) placed it at cell 31 on a scratch board. [The oracle](../../src/tests/lib/static_analysis_intra_turn_oracle.js#L293) checked that effect against the current board one turn early. A focused rerun passed when preview observations were suspended and the adopted tick was executed afresh. Buffer lifetime observations with a cached turn, commit on [adoption](../../src/js/engine.js#L3623) and drop on invalidation. Ignoring the preview alone would lose the observations when the cache is used.

### Reproduce the CLI comparisons

From the repository root, this prints the current result for each JS search in the [evidence file](2026-12-20-static-analysis-audit.json). A repaired parity check may exit nonzero on the first discrepancy.

```sh
node <<'JS'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { cases } = require('./docs/solver-forensics/2026-12-20-static-analysis-audit.json')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-audit-'))
try {
  for (const [id, test] of Object.entries(cases)) {
    if (!test.js_bfs) continue
    fs.writeFileSync(path.join(dir, id + '.txt'), test.source)
    for (const run of test.js_bfs) {
      const args = ['src/tests/run_solver_tests_js.js', dir, '--game', id + '.txt',
        '--strategy', 'bfs', '--timeout-ms', '1000', '--no-solutions',
        '--json', '--quiet', ...run.flags]
      const [row] = JSON.parse(execFileSync(process.execPath, args)).results
      console.log(id, run.flags.join(' ') || 'baseline', row.status, row.solution)
    }
  }
} finally {
  fs.rmSync(dir, { recursive: true })
}
JS
```

To reproduce the two existing same-cell failures, run `node src/tests/run_static_analysis_runtime_contracts_node.js --intra-turn --filter multirow-same-cell`. The evidence file also records the original inputs, seeds, flags, engine observations and both MIS outcomes. Its native `<report>` placeholder means a file containing the complete JSON result of `require('./src/tests/ps_static_analysis').analyzeSource(source)` for that case.

### Reproduce MIS95 on both backends

This runs the checked-in worker's `init` and `prove` handlers in Node for the ten search cases. It supplies local script loading and message delivery. Each row gives the program, backend, optimization flag, result and input list. `native` means the bundled WebAssembly module. Inputs 0 through 4 are Up, Left, Down, Right and Action. On the audited revision, both backends returned `solved [4]` for `action` with optimization off and `unsolvable null` with it on. After the fix both return `solved [4]` in either mode.

```sh
node <<'JS'
const fs = require('node:fs')
const vm = require('node:vm')
const { cases } = require('./docs/solver-forensics/2026-12-20-static-analysis-audit.json')
const dir = './src/js/mis/'
const ctx = vm.createContext({ console, performance, TextDecoder, TextEncoder })
ctx.self = ctx
ctx.importScripts = (...files) => {
  for (const f of files) {
    if (f === 'wasm/mis_native.js') ctx.createMisNative = () => require(dir + f)()
    else vm.runInContext(fs.readFileSync(dir + f, 'utf8'), ctx, { filename: f })
  }
}
ctx.importScripts('mis_worker.js')
function send(data) {
  return new Promise(resolve => {
    ctx.postMessage = resolve
    ctx.onmessage({ data })
  })
}
async function run() {
  for (const [id, t] of Object.entries(cases)) {
    if (!t.mis.baseline) continue
    for (const backend of ['js', 'native']) {
      for (const optimize of [false, true]) {
        const ready = await send({ type: 'init', source: t.source, backend, optimize })
        if (!ready.ok || ready.backend !== backend) throw Error(JSON.stringify(ready))
        const board = vm.runInContext('model.levels.find(l => l.board).board', ctx)
        const { result } = await send({ type: 'prove', board, opts: { timeMs: 1000 } })
        console.log(id, backend, optimize, result.status, result.solution)
      }
    }
  }
}
run().catch(e => { console.error(e); process.exitCode = 1 })
JS
```

## Recommended order of work

1. **Protect solver answers.** Disable the affected reductions or require a verified fallback. Make the small counterexamples fail parity for the right reason, including the longer BFS path. Fix command-only terminal detection.
2. **Restore trust in the tests.** Fix casing, invalid fixtures, diagnostic comparison, shadow initialization, speculative guard handling and the terminal predicate. Keep recovered invalid input tests separate from successful-analysis contracts.
3. **Repair the shared proofs.** Prioritize movement and command dependencies, AND targets, board-change reads, collision occupancy and ordered overlap. Apply equivalent corrections to C++ where relevant. Regenerate MIS bundles and rerun the same programs on both backends.
4. **Expose the level-specific labels.** Start with bounds, blocked variants and constant clauses. Show the proof or counterexample beside each claim. Enable further search reductions only after validating their effects on the reachable graph.
