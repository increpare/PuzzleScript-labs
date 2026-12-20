# Static Analysis Soundness Notes

Durable record of the soundness scope and known limitations of the JS static
analyzer (`src/tests/ps_static_analysis.js`, front-ended by
`compileSemanticSource` in `src/canonicalize.js`). This is the canonical place
for these decisions — there is no repo-root `TODO.md` (an old, unrelated solver
`TODO.md` was deleted in commit `07d73fb3`; do not cite it).

## Solver input and state reductions

The [December audit](../../docs/solver-forensics/2026-12-20-static-analysis-audit.md)
records counterexamples and the original results. Only authored `noaction`
metadata proves `action_unnecessary`. The heuristic result remains available
as a candidate with diagnostic hypotheses. A true candidate value never
authorizes pruning. Game-facing canonicalization and both solver backends
ignore inferred Action removal, including old reports that called it proved.
The legacy `--solver-opt action` selector is accepted and gated.
`--force-noaction` remains an explicit comparison tool.

The solver must preserve the board-change test that schedules AGAIN. All
object writes in an AGAIN game seed win relevance, and solver hash projection
is blocked. Movement also reads occupancy on the entire moving layer.
Win conditions with a full aggregate target read every member, and an OR
spanning layers cannot by itself rule out an overwrite on any one layer.

Use `--solver-opt-parity` or `--solver-hash-projection-parity` to compare
against the original game. Completed searches must agree on solvability and
BFS length. Timeouts are inconclusive. Cross-replay checks legal inputs and
terminal outcomes, including command wins without board changes.

## Authored level invariants

`level_invariants` returns one proved fact per playable authored board.
Message entries retain their original indices and have no facts. Requesting
this family alone computes its prerequisites internally. `arbitraryBoards`
omits both this family’s entries and the per-level creation closure. Recompute
after a level edit. The solver must never reuse these bounds on injected boards.

* Each `value.quantity` row records the name and initial count of an object
  or OR property. A count that never decreases gives `min_count`. A count
  that never increases gives `max_count`. Missing endpoints are unknown.
  The trivial lower bound zero alone is omitted. When both bounds are one,
  the name appears in `level.tags.quantity.exactly_one`. Across all playable
  starts, a positive minimum proves `quantity.at_least_one`.
* Each `value.unmatchable_on_level` entry names a compiled rule, its source
  line and one requirement whose alternatives are all unreachable according
  to the positive creation closure. All variants must be blocked before a
  line appears in `unmatchable_source_lines`. The complement may still fail
  for spatial, movement or negative requirements.
* `value.constant_win_truth` evaluates each eligible clause on the start
  board using the compiled AND or OR masks on both sides. All operands must
  be static or unreachable, except that an empty fixed subject makes the
  target irrelevant. `vacuous_all` identifies that case for ALL. These labels
  make no claim about a conjunction of clauses, explicit WIN, or solvability.

The runtime contract runner checks bounds and clause truth against playable
boards at initial and post-input boundaries. Intra-turn probes check mapped
rule invocations for unexpected matches, multiple occupants after a cell
replacement and survivors after cleanup. Counts of observations are evidence
for those executions only. See `static_analysis_level_invariants_node.js` for
message offsets, OR variants, transitive creation, AND masks and arbitrary boards.

## Conservation of resources and regional counts

The three conservation families emit proved facts only. A missing fact leaves
the question open. Each fact gives the objects, a proof and rule IDs for the
relevant transformations. The `value.levels` entries use zero-based source
level indices, skipping messages. On arbitrary boards there are no initial
values or component partitions. These are diagnostics. They do not change
solver pruning, hashes or moves.

To inspect an example with its evidence and authored totals, run

```sh
node src/tests/run_ps_static_analysis.js \
  "src/tests/solver_tests/The sponge what lights up the seafloor.txt" \
  --family weighted_count_invariants --no-ps-tagged
```

### Weighted totals and residues

For each term multiply the count of `object` by `coefficient` and add the
products. `weighted_count_invariants` reports a constant sum (`weighted_count`).
`modular_count_invariants` reports a constant remainder after division by
`modulus` (`count_modulo`). Each authored level records its own `value`.
The original `linear_count_invariants` family still handles unit swaps.

For example, with Crystal and Shard on the same layer, the rule
`right [ Crystal | no Crystal no Shard ] -> [ Shard | Shard ]`
has changes of −1 and +2. It preserves both `2·Crystal + Shard` and the
parity of Shard. Removing only the destination's `no Crystal` guard loses
the first proof. The second survives. A rule consuming Shards in threes
instead leaves just `2·Crystal + Shard` modulo 3 conserved across both rules.

* `static_analysis_deltas.js` models a matched tuple using the old occupant
  and final write on each exclusive layer in each cell. Different rows may
  coincide. An uncertain overlapping write, an unsupported capture or an
  unproved layer disqualifies affected coordinates. An unknown prior occupant
  can invalidate one count while leaving another usable.
* For independent property choices and random draws, check a reference
  outcome and change one choice at a time. Any simultaneous change is the
  sum of those differences from the reference. This avoids enumerating a
  Cartesian product. Correlated choices may leave fewer proofs.
* `static_analysis_conservation.js` proposes positive integer sums by
  cancelling opposite changes and finds parity sums by eliminating odd
  changes in pairs. Discovery is bounded to eight objects, primitive weights
  up to 16 and 4,096 pair attempts per pass. It can miss valid relations,
  including ones requiring negative weights or a different elimination order.
  Singles and proposed sums are checked against **every** relevant outcome.
  The GCD of absolute changes is zero for exact conservation, one when no
  modulus works, and otherwise gives the greatest proved modulus. Ordinary
  cardinal movement preserves these totals on exclusive layers.

### Rows, columns and connected components

`regional_count_invariants` requires a globally conserved object and proved
exclusive occupancy. `row_count_preserved` gives counts from top to bottom,
`column_count_preserved` from left to right. Ignore static objects. Include
player input, explicit movement, direct shifts and inherited directions.
An RHS `no Player` can leave movement on an empty slot. Another mover can
enter that slot and move again on a different axis in the same resolution.

`component_count_preserved` applies to one board. Remove cells occupied by
proved permanent same-layer barriers, then flood four-way neighbors.
`component_by_cell[x * height + y]` is −1 on a barrier and otherwise the
zero-based index into that board's `counts`. Regions are numbered by the
first cell encountered in column order. There must be at least two regions.
Direct replacements must balance within every contiguous run of changed
cells. A jump across a gap may still preserve rows or columns.

The runtime runner recomputes the totals, residues and vectors at the start
and after inputs, including restores. It independently checks barrier
occupancy and connectivity. Focused examples and counterexamples live in
`static_analysis_{deltas,conservation,regions}_node.js`.

### Rejecting generated boards

The MIS95 generator uses the original compiled win masks, including both
aggregate flags. A rejection proves a necessary condition false. An accepted
board still needs search. Any rule that can win directly, including a late
rule, disables goal proofs for the whole game. Random games also bypass them.

* `generationBounds` accepts a live analysis made with `arbitraryBoards`.
  Authored counts and connected components have no authority over edits.
  The generator checks the candidate's representation, including layer
  occupancy and background, and recomputes counts and positions. The
  transport analysis considers inactive replacements, implicit clears,
  overlapping writes, player input and inherited movement. Uncertain
  transfers lose their bounds. Permanent obstacles must share the moving
  object's collision layer.
* For `all A on B`, compare a lower bound on occupied A tiles with an
  upper bound on occupied B tiles. An empty A succeeds. With a fixed A,
  match every distinct A tile to a conserved B instance. With a fixed B
  and moving A, require a distinct B tile per A instance only if A occupies
  one exclusive layer. A union across layers can share a tile. A fixed
  aggregate uses the intersection of its members' positions.
* A matching edge means a placement might be possible. It ignores pushing
  geometry, the order of moves and competition for floor space. A mobile
  object constrained to a row or column cannot detour off that axis. For
  jumps, check only the axis and destination obstacles. Group units and
  destinations with identical choices. A failed augmenting search proves
  that a set of required tiles has fewer reachable places than its size.
  Exceeding the graph or work limits abandons the proof.
* For an exact positive sum `S` that covers every alternative on a side,
  each occupied tile costs at least the smallest coefficient among those
  alternatives. This gives an upper bound. If every term of the sum
  belongs to that side, each tile can hold at most the sum of the largest
  coefficients per collision layer. This gives a lower bound. A nonzero
  residue also gives a lower bound because the weights are positive.
  Residues alone never provide an upper bound. These formulas apply to
  unions, excluding multi-object AND masks.

`make mis_tests` exercises the worker, the desktop dispatch paths, weighted
and modular examples with original-game BFS, and 2,000 comparisons against
an independent exhaustive assignment oracle. See the [benchmark protocol](../../docs/benchmarks/2026-12-20-mis-goal-feasibility.md)
for corpus sampling and cross-replay checks.

## Multi-cell pieces in authored levels

`authored_composites` is a candidate family. A shared legend property,
coordinated movement of adjacent parts, or a glyph combining different
layers provides the initial link. Require at least two distinct placements
and exact coverage by translations across the playable starts. Parts can
repeat within a footprint, and copies can touch. Every occurrence must be
accounted for. Drop ambiguous overlapping descriptions that cannot be
merged. The resulting `authored_composite` records offsets, object names
per cell and multiplicities per level. A candidate carries no guarantee
about reachable states and adds no solver precondition.

Run the following to export shapes and proved count expressions for a generator.

```sh
node src/tests/run_ps_static_analysis.js \
  "src/tests/solver_tests/The sponge what lights up the seafloor.txt" --generation-structure
```

The export omits authored totals. MIS rechecks each shape and evaluates the
expressions on the edited seed. Its arbitrary-board solver report omits
layout candidates. The preset builder uses a separate pass over real
starting boards. See `static_analysis_composites_node.js`,
`mis_structures_node.js` and `mis_guided_node.js` for inference, exact
tiling and cross-backend checks.

The worker can supply another layout hint in `structure.goals`. The shape
export alone has no compiled win masks. With those masks, MIS checks
`all Marker on Body` for one fixed marker and an OR of the moving parts
of one multi-cell body on a single layer. Each cell has one part. The
marker must occupy a different layer. Across every authored start the
marker tiles must decompose into the same number of translated footprints
as the bodies. At least two starts must contain examples. An edited seed
must pass the tiling and multiplicity checks again.

Within one shape, two copies may touch but must never share a tile, even
when the colliding parts occupy different layers. Two objects at the same
offset of a single copy may travel together. The marker footprint and body
are independent shapes, so a change can leave them partially overlapping.
This only affects guided sampling and the structure indicator. The goal
checker never relies on a body remaining rigid during play. See
`mis_goal_shapes_node.js` for positive and negative examples.

The optional `structure.room` hint uses one compiled ALL/ON relation
between a static marker and a moving object, in either order. Both masks
must identify single non-player objects on different, non-background
layers. The mover can be created or destroyed. In Elephant, picking up a
log replaces it with a carried log, so the room hint applies even though
the goal checker has no count bound for that relation.

Room edits require one complete player assembly on separate tiles,
plain floor and both loose roles in its component. They relocate
individual bits after vacating all sources. Static obstacles on the
mover's layer can slide only between isolated interior positions.
This notion of a room describes permissible starting edits. The solver
can still visit overlaps or regions absent from those edits. An infeasible
room proposal is skipped because the general regional repair could
move a target across a decorative boundary. See `mis_structures_node.js`
for a regression with a horizontal mover and three words per tile.

## Movement, random replacements and collision layers

Movement reads use the same five-bit sets for Action tags, dependency edges
and wake masks. `moving` includes Action and `orthogonal` excludes it. A
`stationary` test reads the absence of all five bits, so erasure can wake it.

`exhaustive_clear_analysis` lists the objects unconditionally removed by a
late rule and any blockers. A random group, including its continuations,
selects one match. A random RHS can put an erased object back. Both cases
block the affected cleanup proof. The separate `temporary` proof also checks
initial absence and the ordering of creators and clearers.

`layer_exclusivity_proved` requires one or zero occupants per layer in each
authored cell and preservation by replacements. For arbitrary-board analysis
the input must be a legal board. Concrete writes can combine with a random
draw and place multiple members in the same cell. The analyser records the
layer's blockers and evidence and withholds dependent counts, static and
projection claims. Within one tuple a later row may overwrite an earlier
row’s intermediate write, even when the object never reaches a turn boundary.

## Setup rule certificates

Rule tags `self_disabling`, `persistent_guard`, `idempotent_effect`, and
`setup_only` distinguish a local rewrite from a whole-program lifetime claim.
They are derived independently of fact-family filtering. Each `rule_setup`
fact has those four boolean tags and `overlap_write_conflict`. Its status refers specifically to
`setup_only`. A rejected setup fact can still certify local self-disabling or
idempotence through those boolean tags.

The first proof supports concrete-object, fixed-width single-row patterns.
Synonyms and compiler-expanded concrete alternatives work after normalization;
unresolved object sets, multiple independent pattern rows, ellipses and movement
gates remain unproved. RHS `stationary` assignments are allowed: the compiler
inserts them for unguarded object creation. Positive RHS movement is excluded.
Commands, random selection and rigid groups block idempotence and setup proofs.

`self_disabling` means that a successful replacement falsifies at least one
read at exactly the same pattern cell. `persistent_guard` means at least one
effect is irreversible during committed forward play. For unguarded writes it
can describe a lasting effect even though the rule still matches. Permanence
uses **all** rule writers and erasers, including cosmetic and late rules, plus
movement origins and player input. Preserved object count is not permanence:
relocation can reopen a setup opportunity.
Movement is tracked conservatively by collision layer, since a replacement can
inherit its predecessor's cardinal movement without an explicit RHS write.

`idempotent_effect` concerns an exhaustive invocation in isolation. The
proof excludes both new matches and conflicting assignments at overlapping
cells. A later tuple can undo an earlier assignment, then lose its match.
The next invocation can redo the original assignment. The
`overlap_write_conflicts` witnesses give zero-based row and cell offsets.
External rules, movement resolution and group repetition are outside this claim.

`setup_only` is conditional: a permanent disabling witness, or permanent
idempotent effects, must combine with eligibility that becomes invariant after
already-proved setup dependencies settle. The least fixed point leaves cyclic
dependencies unproved. Fact values contain `guards` (zero-based row and cell,
object name, established `present` boolean, and `persistent` boolean),
`setup_dependencies` (rule ids), `retirement` (`after_setup_quiescence` when
proved, otherwise null), and `scope`
(`forward_play_between_state_restorations`). Blockers and evidence identify
unproved conditions and interfering rule ids. These are analyzer facts only;
no engine or solver consumer currently retires rules using them.

The idempotent retirement route also checks transient movement effects. A
seemingly redundant `stationary` write can keep clearing another rule's `action`
state every turn and suppress an action-sensitive consumer. Every RHS
stationary layer, including compiler-injected writes, must therefore be unable
to receive positive movement or action. This additional check is unnecessary
when permanent disablers make the entire pattern impossible after setup.

Quiescence must actually be reached and committed. Without
`run_rules_on_level_start`, setup can start on the first input; a dependency
chain in reverse source order can require several turns. Random selection,
rigid rollback and the engine's bounded loop iteration are not an initialization
guarantee. Undo, restart, level load and snapshot restoration require any future
consumer to reconsider retirement from the restored board. A global mutable
"this rule already ran" flag would be unsound for solver branches too.

The analyzer is designed to **never over-claim**: a `proved` fact / a positive
certificate is meant to hold throughout its documented scope. Possibility tags
such as `may_enable_other_matches` instead certify absence when **false**.
The runtime-contract suite (`run_static_analysis_runtime_contracts_node.js`)
runs the real engine over recorded traces and checks a subset of the claims.
Passing these finite traces is evidence against counterexamples, not proof for
every playthrough.

### Dynamic coverage audit (2026-10-25)

The general replay oracle currently checks static objects/layers, inert layers,
quantity bounds, linear, weighted, modular and regional count invariants,
temporary and unreachable objects,
per-level object universes, selected cosmetic/rule-suppression/merge projections,
action and tick no-ops, no-again/no-random claims, winflow cache validity, and
certified wake-mask coverage. Most invariant checks run at stable turn
boundaries; some checks compare counterfactual replays or inspect compiled masks.
They do not all observe intermediate rule-group states.

The optional intra-turn oracle (`lib/static_analysis_intra_turn_oracle.js`)
adds general playthrough checks for the former gaps:

- Rule-group splitting compares whole-group and component fixed points,
  including movement, commands, RNG, sound masks and convergence. Single-pass
  checks require a second pass to make no changes, even transiently. Clean-group
  skip checks require a previously verified fixed point and compare object and
  movement changes against the claimed wake mask.
- Match-interaction checks enumerate tuples before and after a replacement,
  excluding the tuple just applied. Self-disabling checks that tuple itself.
  Idempotence checks a second isolated exhaustive invocation.
- Negative object creation/destruction claims observe individual cell
  replacements, including effects cancelled by another row of the same tuple.
- Persistent guards are checked at committed engine-turn boundaries, including
  every AGAIN step. Setup retirement begins only after observed quiescence and
  settled dependencies; subsequent effects are violations. Restorations reset
  lifetime state. Rigid games currently skip these lifetime checks because
  speculative rollback needs its own transaction-aware observer.

The reference path uses real lowered match/replacement primitives, always
rechecks tuples, and bypasses group wake pruning, input specialization and the
singleton rescan shortcut. It also compares optimized rule invocations with
the reference. It is an independent scheduling oracle, not a second language
interpreter. Shadow probes restore board arrays, movement, RNG, commands,
messages, sound masks and captured bindings. Counterfactual action/tick and
projection replays are excluded from lifetime observations.

These checks are bounded: defaults are 128 tuples per enumeration and 2,000
probes per recorded replay (1,000 per gallery trace). Random-group direct
applications and groups that cannot be mapped exactly after compiler duplicate
removal are reported as skips. A mismatched group does not disable other groups
in the same phase. Match-free invocations do not consume probe budget. A passing
trace with budget skips is not complete coverage of that trace.

`static_analysis_dynamic_coverage.js` inventories every emitted tag path and fact
family. Its registry distinguishes runtime checks, partial checks, descriptive
classifications and unchecked claims; unknown names stay unchecked. It reports
certificate counts separately from observed checks and failures, including
partial counts from failing traces. Counters shared by tag paths/fact families
are aggregate evidence, not proof that every subject instance was exercised.
`program_flow` and `win_relevance` still lack general independent runtime
oracles. Descriptive syntax/role tags are not advertised as runtime invariants.

`make static_analysis_synthetic_audit` checks all 625 ordered pairs of 25 rule
templates on 11 authored small boards (6,875 cases, seed 19, 32 probes/64 tuples
per case). It includes overlapping rows, movement conflicts, properties,
random RHS writes and observable commands. It prints both checks and skips;
one group invocation per board does not replace longer lifetime replays.

For example, `static_analysis_setup_node.js` enumerates 34,560 small boards for
ten rule forms and checks selected setup-retirement replays. This is useful
adversarial coverage, not a check of every tagged rule in the gallery. Fixture
assertions that a tag has an expected value are also distinct from independent
engine checks of the property it claims.

Corpus scope must be reported separately from claim coverage:

- The recorded replay suite currently contains 473 cases, each with its own
  specified level and input trace; it does not enumerate every gallery level.
  Add `--intra-turn` to enable the new within-turn probes and print their counts.
- `fuzz_static_contracts.js` uses the same subset of runtime checks. Its defaults
  are the first two playable levels per game, two seeded traces per level, and
  at most 40 inputs per trace.
- `fuzz_corpus_batch.js` defaults to one playable level, one trace, and at most
  30 inputs. Repeating an unchanged configuration repeats deterministic seeds.
- The corpus consistency/canonical-parity audit is analyze-only. The gallery
  setup coverage scan counts certificates without running playthroughs.
- `run_static_analysis_gallery_audit.js` verifies a cached source manifest and
  exercises **all** playable levels. Defaults are two seeds per level in each
  of forward-only and mixed undo/restart modes, with at most 80 inputs per trace.
  Message levels are excluded. Explicitly seeded deterministic traces also
  receive alternate-seed no-random checks.

Run a gallery audit with:

```
make static_analysis_gallery_audit STATIC_ANALYSIS_GALLERY_AUDIT_ARGS='--manifest /path/to/gallery/manifest.json --out build/gallery-audit'
```

The runner writes `summary.json`, per-game results/logs, source hashes and failing
inputs/seeds, plus copies of failing sources. `--seed`, `--game` and `--level`
support new runs or focused reproductions. `--resume` requires unchanged source
manifest, options, executed JS dependencies, Node version and relevant runtime
environment. Workers verify the harness digest at start and finish.

A parent watchdog interrupts an individual trace after 30 seconds and resumes
the remaining traces/levels in a fresh worker. A separate ten-minute per-game
deadline bounds repeated interruptions. Both limits are configurable. Timed-out
traces and analysis-unavailable games remain explicit incomplete coverage;
neither is silently converted into a pass. User-facing preview servers are not
involved.

Cosmetic and merge projection replays additionally exclude traces containing
undo and games without a no-random certificate, as detailed below. Analysis
failures and other skips must remain visible in run totals. Neither a broad
source inventory nor a passing run implies that every certificate was exercised.

## 1. Cosmetic claims are solver-scoped (unsound under undo)

**Tags:** object `cosmetic`, rule `cosmetic` (and the projection / rule-suppression
optimizations that consume them).

**The decision:** cosmetic projection (dropping a cosmetic object from the board)
and cosmetic-rule suppression (deleting a rule whose only effects are cosmetic)
are sound for **forward solver search only**. They are **not sound under `undo`**.

**Why undo breaks it:** the engine pushes an undo state whenever `level.objects`
changed during a turn. A turn whose *only* effect is a cosmetic change still
pushes an undo state. Suppressing that rule (or projecting that object) therefore
changes the **depth of the undo stack**. A later `undo` then restores a
*different* turn than it would have in the unoptimized game, and that divergence
can surface in non-cosmetic state. So any consumer that can issue `undo` — or
otherwise observe undo-stack depth / turn-history length — must not rely on these
tags. Solver search never issues undo, so the tags are sound for it.

**How this is enforced in the oracle:**
`run_static_analysis_runtime_contracts_node.js` gates all cosmetic/merge
projection replays on
`checkSolverProjectionReplays = !hasUndoInput && noRandomProved`.
Undo-bearing traces skip cosmetic-object projection, cosmetic-rule
suppression, cosmetic-rule optimizer, and merge projection parity checks.
`static_analysis_adversarial_node.js` (the `cosmetic_undo_solver_scope` fixture)
asserts that an undo-bearing trace produces `cosmeticRuleProjectionChecks === 0`,
locking the scope in.

**Where the scope is disclosed to consumers:** the `cosmetic` object and rule
specs in `static_analysis_claim_descriptions.json` carry an explicit `SCOPE:`
clause and a structured `scope` field.

## 2. Random games are intentionally excluded from cosmetic/merge verification

The `noRandomProved` half of the gate above means a game that uses randomness
(`random` rules, `randomDir` RHS movement, `random` object writes) receives
**zero runtime verification** of its cosmetic-object, cosmetic-rule, and merge
projection claims.

This is **intentional and not closable**, even though a seed is recorded:

- A cosmetic/merge optimization is allowed to *change which random draws happen*
  (e.g. by removing a rule application that would have consumed the RNG). Once
  the draw sequence diverges, the end state diverges too. Replaying with a fixed
  seed and demanding end-state equality would therefore fail for a *correct*
  optimization — we would be testing seed-stability, not cosmetic-ness.
- The whole point of "cosmetic" is that the difference does not matter to the
  solver. On a random game we explicitly do **not** want to care whether an
  optimization changes the post-optimization random state.

So the analyzer still *emits* cosmetic tags for random games (they remain valid
solver hints), but the runtime suite does not attempt parity replays for them.
The tag specs disclose this exclusion.

## 3. The analyzer rejects games the real engine rejects

`compileSemanticSource` runs the semantic compile pipeline (`compileSemantic`),
which stops after `rulesToArray` and historically did **not** run `rulesToMask`.
`rulesToMask` is where the real engine performs several rule-level validations
(same-cell "can't overlap" check, RANDOM-on-LHS, ellipsis pairing/placement,
unlayered objects, etc.). Skipping it meant the analyzer would happily produce
`status: ok` facts for games the real engine rejects at compile time — vacuous
claims about a program that can never run.

The Node wrapper and the MIS95 analysis worker share
`psCompileValidateState` in `src/js/semantic_compile.js`. It validates the
same source on a throwaway state, and `analyzeSource` returns
`status: 'compile_error'` whenever it reports errors (`errorCount > 0`).
The validator runs every `loadFile` pass that can shape the
rule/object/win-condition model the analyzer reasons about — `rulesToMask`
(same-cell "can't overlap", RANDOM-on-LHS, ellipsis pairing/placement,
unlayered objects), `collapseRules` (the "can never overlap, rule can never
match" LHS check), `generateRigidGroupList`, `processWinConditions`, and
`checkObjectsAreLayered` — in `loadFile` order, on its own re-parsed state
(`rulesToMask` is destructive: it overwrites rule cells with `CellPattern`
objects, so it cannot run on the state used for analysis).

The gate deliberately **stops at `checkObjectsAreLayered`**. `loadFile`'s
remaining tail — `twiddleMetaData`, `generateLoopPoints`, `generateSoundData`,
`formatHomePage`, and `addSpecializedFunctions` — is **not** run. Those passes
only diagnose presentation, audio, and metadata (level dimensions, loop-bracket
pairing, sound declarations, homepage colors) or emit pure codegen; none of it
feeds the analyzer's model. Crucially, the real engine still **plays** a game
whose only errors come from them: such a game keeps `errorCount` within
`MAX_ERRORS` and `loadFile` returns a non-null state, so `compile()` reaches
`setGameState`. Rejecting on those diagnostics would therefore refuse games the
engine accepts and the analyzer can soundly analyze. So the gate's accept set is
scoped to the model-relevant passes — it is **not** "the engine emits zero
diagnostics" (the engine itself plays many games with non-fatal warnings/errors).

Verified across the bundled corpora (static_analysis_testdata + solver_tests +
demo, plus the runtime-contract corpus): no valid game is rejected (no false
positives) and no engine-invalid game was hiding in the corpus. The only test
games this gate newly rejected were two inline fixtures that had relied on the
missing validation (a same-cell overlap spawn in `ps_static_analysis_node.js`
and a same-layer `[ action Player Flag ]` match in
`static_analysis_adversarial_node.js`); both were corrected to engine-valid
sources.

This closes the gap described in the labs `rulesToMask` overlap audit (commit
`d0b19420`).

## 4. Match interaction tags describe other locations within one rule invocation

Rule tags `may_invalidate_other_matches` and `may_enable_other_matches` are
conservative possibility flags: **false is the certificate**; true means the
interaction is possible or has not been ruled out. They refer to distinct
tuples of cell locations for the same concrete compiled rule. They exclude the
tuple just applied, which can consume its own match (`[ A ] -> [ B ]`).

The initial proof covers exactly one cell total: one bracket containing one
non-ellipsis cell. Replacements affect only that cell, so they cannot change
the object or movement predicates at any other cell. It also covers rules
without RHS replacements: they write no cells and queue commands separately.
For multi-cell rules containing only concrete object terms, the analyzer also
compares possible object additions/removals with positive and negative match
reads. Movement reads and writes are compared by collision layer: any object
write on a movement-read layer is treated as possibly changing its movement.
The flags can differ. A write that only satisfies a positive read can enable
another match without invalidating an existing match; a write that only
violates a negative read can invalidate without enabling. Properties,
aggregates, random RHS terms and dynamic directions remain conservative.

The live compiler can inspect lowered object and movement masks directly. It
applies the same polarity check to more rule forms, while treating random
choices and dynamic property/aggregate sinks as uncertain. It omits later
match rechecks only where its `may_invalidate_other_matches` result is false.
When exactly one rule is active in a non-random rule group, a false
`may_enable_other_matches` result can eliminate later group scans if its
replacement is fixed and either the rule has one isolated match cell or it
also cannot invalidate other matches. The isolated-cell case cannot affect
another tuple. In the multi-cell case neither certificate permits a change
to any match predicate, so the fixed replacements reach a fixed point after
one scan only if overlapping tuples also have compatible replacement writes.
Fixed constants alone do not suffice: `right [ A | A ] -> [ right A | left A ]`
on `AAA` repeatedly changes the middle cell. The lowered compiler checks for
conflicting set/clear assignments between pattern cells before certifying the
singleton rescan fast path. Other rules in a group may affect one another, so their group still
iterates. Collecting all matches first means new matches are not visited
within the same scan.

`[ A ] [ B ]` is not a single-cell rule: different Cartesian-product tuples
can share a cell. Ellipsis matches can also overlap. `[ A | A ] -> [ B | B ]`
on `AAA` can invalidate a collected match; `[ A | no A ] -> [ A | A ]` on
`A..` can create a new match absent from the original collection.

The compiled JavaScript interpreter consumes the invalidation certificate to
omit redundant rechecks of previously collected matches. It consumes the
enabling certificate to avoid later scans of a one-rule group. Fusing scanning
and application would additionally require stable scan bookkeeping and the
existing match order. Neither flag permits applying every match of a random
rule, changing RNG consumption, or bypassing bindings or queued commands.
Single-cell rules can still re-enable each other when grouped together, and a
randomized replacement can still change again at the same cell; those cases
retain the existing group loop.
`rulegroup_flow.single_pass_safe` is a separate certificate.

## 5. Rule-group independence includes replacement conflicts

The group graph covers both predicate interference and write/write interference.
`[ > Player | Crate ] -> [ > Player | > Crate ]` expands to directional rules
that need not enable one another's LHS, yet opposing players can overwrite the
same crate movement until the group hits its 200-pass guard. Such rules belong
to one component and cannot receive a single-pass certificate.

Object effects include provisional writes before movement resolution, expanded
properties and collision-layer siblings. Movement effects include assignments,
implicit clears and all five bits on affected collision layers. A write that
can invalidate a predicate also connects components. The winflow/program-flow
wake graphs keep their separate enabling-only interpretation.

Single-pass safety additionally requires a proof against conflicting writes
from overlapping tuples of each rule. The semantic analyzer conservatively
rejects multi-cell state writers. This does not by itself prevent splitting
independent components: a component may still require internal repetition.
Random/dynamic replacements, observable commands, rigid rules and force-always
rules retain conservative blockers. Single successful replays are not proof
of independence on arbitrary boards or after other rules assign movement.

Group-skip masks apply only to an already clean group. They cover replacement
outputs as well as LHS reads: changing a RHS-only movement can require a rule
to rewrite it even though its match predicate never changed. These masks do
not establish convergence and do not permit skipping a first evaluation.
