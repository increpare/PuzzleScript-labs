# How to reproduce the Auto preset comparison

The control is the [previously measured dual-path worker package](../rules/RESULTS.md). The treatment changes the generated transform list and the way Auto chooses between transforms. The [frozen manifest](freeze.json) records the release hashes, comparison scripts, unchanged native worker and unchanged CUDA service. The sibling product tree and installed app are outside the experiment.

## Development and holdout

The [split](split.cjs) was written before tuning. The gallery side uses all 65 previously paired titles and their exact starting boards and seeds. See the [earlier methods](../gallery/METHODS.md) for the original 142 titles, 125 with fixed measurements and 82 eligible starts. The 17 previous dual setup failures remain excluded. All available gallery sources, including excluded games, and the engine's demo texts were used for overlap checks.

The PedroPSI list is the local 955-entry database from the previous [static survey](../gallery/survey.cjs). Its raw sources and broad rule features had been seen in that earlier coverage study. No PedroPSI generation outcomes entered preset design or variant selection. This is a holdout for this optimization. It is not a new independent collection of unseen game designs.

The split orders candidates by a salted SHA-256 digest of normalized source. It screens for a prior successful raw compile, a declared win mechanism and at least one board of 512 tiles or fewer. It rejects gallery gist IDs, matching normalized source or title, absent or repeated mechanics-family assignments, matching normalized rule text and missing titles, in that order. The mechanics families come from the large library's existing classifier. Each accepted source also excludes repeats later in the list. Rejection counts combine overlaps with development games and duplicates inside PedroPSI. This reduces overlap and cannot rule out every renamed derivative.

Of 666 candidates left, the first 72 form the [fixed sample](holdout.json). Neither the version nor the sample is chosen using live results. The [start screen](starts.cjs) ran after the package freeze. The unchanged backend tried the first, middle and second playable boards up to 512 tiles, stopping at the first qualifying solve. Each primary search had 1,024 states and 1,500 ms. Qualification required positive effort, a nonempty solution and an original-engine replay. The 19 without a qualifying sampled board remain in the eligibility table. All 53 eligible starts enter the live queue regardless of title or performance. Missing setup results remain separate from valid five-second misses.

## Diagnosing the old menu

The [probe](profile.cjs) runs 32 seeded draws per preset and gallery level from the same base. It counts no change, distinct board contents per preset and how many distinct edits reached the minimum tile distance from the base. Distance from the base does not prove mutual separation. It asks the unchanged native worker to assess the first four unique edits, or six for newly introduced programs. Matching programs reuse identical probe observations. Shared board keys can reuse assessments within a game, so the count of sampled edits per program can exceed native calls. The primary cap is four times base effort clamped to 192–4,096 states, with a 1.5 s wall limit. A timeout is unknown. The probe diagnoses failure modes and cannot forecast a time-limited Auto run. The first collection stopped at a typed-array mismatch in the probe's validation fallback. After matching the production array format it resumed from completed games. The logs retain both receipts.

The [12-game pilot](live.cjs) takes eight hash-selected games that previously completed plus the four previous misses. It uses a different seed and 2.2 seconds per arm with rotating order. The same pilot compares the original menu, level-specific filtering and ordering, additional combined transforms, and then shared selection feedback. The full gallery is a development benchmark. A separate summary removes the pilot games.

## Implementation

- [Selection](selection.inc) parses generated programs and tests for a possible first edit against the current board. If no statement has an alternative whose left-hand patterns all match, the program cannot change that base. A positive match is only a necessary condition. Patterns can collide, be frozen, or cancel. Manual presets and custom transforms keep their original code.
- [Combined edits](combined.inc) generate editable PuzzleScript transforms for moving two pieces, adding a detour, varying obstacles, walking while pulling, shuffling and relocating, and crossing terrain observed under that actor. Terrain evidence never overrides same-layer exclusions. The regular transform interpreter enforces locks, layer occupancy, and syntax. The renderer accepts unedited Auto blocks from the previous build.
- [Selection feedback](policy.inc) shares observations between workers generating the same level. CPU search and GPU discovery maintain separate statistics. Initial exploration gives the menu coverage, then a score balances harder discoveries, tile distance, shortlist improvement and time used, with periodic revisits. Duplicate draws incur a minimum work cost. A retry of a parked board receives no credit for a different transform. Each cohort discards its history at the end of the session. No trained data, source digests, titles or game-specific object names are in the runtime path.
- [Staging](stage.cjs) applies checked changes to a copy of the desktop resources. It updates the renderer and engine copies together and refreshes the packaged backend manifest. The earlier smaller and wider rule evaluators, search budgets, validation and CPU/GPU job counts are unchanged.

## Measurements

Each game has two fresh five-second windows, alternating which build runs first. Time starts at Generate with the game and workers warmed. It includes Auto selection and certificate work from that point, and excludes initial compilation, preset derivation at load, CUDA setup, window painting and independent replay. Each arm uses seven CPU workers, the same renderer seed sequence and the same base effort. Schedules are frozen per cohort. Execution order inside each concurrent run varies with timing.

The primary wait ends at the first four mutually distinct solved options beating the base effort. Each pair must differ by at least two tiles or 2% of the board rounded up, whichever is larger. A miss costs the entire five seconds. Output counts distinct harder board contents per run. It does not impose the quartet distance on every board. The strict measure also requires completed refinement with no deferred BFS. Peak effort is the highest reported minimum lane count among qualifying boards and serves as a solver-based difficulty proxy. Harder for the solver does not imply a better puzzle.

The benchmark validates discoveries against the original game and then independently replays all distinct emitted board-and-solution pairs, including easy ones, in the original JavaScript engine with caching disabled. Existing per-program pull, worker-time and reward counters are read after the timed window. Multiple workers run concurrently. Their summed time can exceed five seconds. Shortlist reward indicates credit assigned by the existing generator and is not a causal estimate of an individual transform's effect.

The independent check stopped on Find Girlfriend! in both arms. After each stop, [record-failure.cjs](record-failure.cjs) copied the failed arm's terminal assertion from the append-only log into the corresponding error receipt. The supervisor resumed the same schedule with the next unmeasured arm. Both failures remain in the eligibility table and neither contributes to the timing or output totals. No failed arm was rerun for a better result. [Separate diagnostic runs](diagnose-replay.cjs) captured the first rejected solution and counted disagreements across all candidates. Their counts cannot be substituted for the stopped measurements.

The analysis resamples paired games 20,000 times for percentile intervals. These quantify uncertainty across the game mix, conditional on one seed per title and a single PC. A ratio of mean waits weights slow games more than the median paired ratio. Totals can be dominated by a few productive titles, so the report includes per-game comparisons and a sensitivity analysis.

Two additional checks were decided after the runs began. For PedroPSI, one keeps only games with an author header whose normalized text differs from every gallery credit and author header. It lowercases and retains Unicode letters and digits. Variations in spelling or collaborators can still evade this check. The second keeps games with a standalone `noaction` line before the objects section in each collection. This checks whether the output pattern appears in games that explicitly disable Action, in light of the concurrent static analysis audit. Neither check changes eligibility or selects a build. Neither establishes that the analyzer is sound.

## Local reproduction

Follow the repository hardware guard and inspect the owner and most recent receipt before starting or resuming a measurement. Only the original Windows PC and this checkout are supported. Each study has one supervisor with exclusive GPU access, a fixed cutoff and durable JSONL receipts. Never run two study commands concurrently. Existing receipts and measured packages should stay intact. The commands below document a clean run with the previous study's local assets.

~~~powershell
$j = 'gpu/experiments/mis95-throughput/autopresets'
node "$j/split.cjs"
node "$j/models.cjs"
node "$j/profile.cjs" before
foreach ($variant in 'rank','combo','guided') { node "$j/stage.cjs" $variant }
node "$j/profile.cjs" combo
node "$j/live.cjs" pilot
node "$j/package.cjs" guided
node "$j/starts.cjs"
node "$j/live.cjs" gallery
node "$j/live.cjs" holdout
# Only after a terminal replay assertion, preserve that failure and resume
# with the remaining arms. Repeat the host and receipt checks each time.
node "$j/record-failure.cjs"
node "$j/live.cjs" holdout
# Once every scheduled arm has either passed or has an error receipt
node "$j/diagnose-replay.cjs"
node "$j/../smoke.cjs" --auto
# Use the desktop.json path printed by the successful smoke check.
node "$j/results.cjs" --export --smoke $smokeReceipt
node --test "$j/presets.test.cjs" "$j/audit.test.cjs"
~~~

The [offline audit](audit.test.cjs) uses the exported receipts and requires no engine. The preset tests also use cached gallery models and the local builds.
