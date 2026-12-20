# Reproducing the MIS95 rule measurements

This experiment uses the [same gallery snapshot, initial boards, seeds and replay criteria](../gallery/METHODS.md) as the previous comparison. The target is DESKTOP-JGRH0EH with Windows 11 Pro 10.0.26300, Ryzen 7 7800X3D, RTX 4080 SUPER and NVIDIA 617.42. All runs used Node 22.12.0. The gallery is a development corpus for this iteration. Several static rule features were chosen after studying the gallery, PedroPSI and the larger archive.

## What changes during a solve

The worker is an overlay on the native engine in the sibling checkout. The build [stages the C++ changes](stage.cjs) with checked substitutions. It links the updated core, solver and difficulty objects against the same 32-bit mask libraries. The source checkout, control package and earlier optimized package remain intact. The original turn implementation runs outside solver expansion, including native original-game validation.

1. The [indexed matcher](indexed.inc) compiles eligible rules separately. It picks a low-frequency required object or union of alternatives, looks up its occupied tiles, converts those to valid starts and checks the actual pattern. Horizontal rows, vertical rows and single ellipses preserve the interpreter's scan order. The Cartesian product of row hits is streamed with the first row varying fastest. Later combinations are checked again after earlier edits. The engine's capture, replacement and command functions still run. Random groups and unsupported forms keep the original implementation.
2. The [wide evaluator](wide.hpp) compiles a whole shape for at most 512 cells, 64 objects, 12 collision layers and two words apiece for object and movement masks. It checks up to four rows, a gap per row, multiple alternative predicates, layer-dependent movements and loop jumps. False preconditions can skip a rule whose effect requires the full runtime. A matching unsupported effect, excess matches, exhausted work limit or unsupported shape returns control to the interpreter with the parent unchanged. Rigid games and random groups use that interpreter. The [smaller evaluator](../quick-turn.hpp) is tried first in the packaged version on shapes within its bounds.
3. [Compiled cell tests](predicate.hpp) resolve static mask offsets and handle direction fields across word boundaries. Binding rules use the original capture logic when streaming matches. [Transition reuse](memo.inc) is scoped per thread and per level assessment. The lookup compares the entire parent board and RNG state. Only compact search nodes with suitable metadata may use it. A restart dependency, changed RNG, pending continuation, or more than 16 changed words prevents storing the transition. A hash collision can evict an entry.
4. [Sparse tests](sieve.inc) skip empty mask words in larger games. Positive and negative predicates share a cell load. Dense horizontal rows can scan directly in result order to avoid a sort.

## Measurements

The native sweep caches serialized compiler output after a source SHA-256 check. Each run verifies board identifiers and warms each worker with two BFS expansions. Timings cover one full assessment per board including transport and normal solution validation. The primary limit is 1,024 states with an extended 60 s wall allowance. All variants must agree with the archived stock status, expansion count, solution, effort, refinement flag and lane results. Diagnostic builds also replay individual transitions with the ordinary runtime. For compact transitions the check compares wins, restart, the successor board and RNG when continuing, treating an unchanged board as its parent. The general path checks changed, won, restart, pending continuation, board and RNG. Terminal compact transitions need no stored successor. No diagnostic timing counts as a release timing.

The first indexed timing includes counters. The wide and memo builds ran separately. Stock, the previous release and the sparse build without the smaller evaluator rotated order on every board. The dual release and its diagnostic companion then ran in a separate sweep. Differences of a few percent between sweeps are inconclusive. The counts in [counters.csv](evidence/counters.csv) are for interpreter work in the diagnostic builds. Visited counts active rules in ordinary groups before the incremental and mask screens. Entered counts calls reaching the indexed matcher. Handled counts those it could decide, including negative matches. Neither represents time saved. The compact path flag in [games.csv](evidence/games.csv) requires an observed compact step on an authored board. It says nothing about the share of turns using the path during generation.

The [live supervisor](live.cjs) runs only the previous 65 matched gallery titles, one starting board apiece. The other 17 of 82 eligible starts failed live setup in both earlier builds and remain outside the test. This iteration changes the CPU worker, including native assessments of GPU proposals. The generator policy, score thresholds, CUDA service, scheduling and renderer are identical to the previous optimized build. Each new pair runs fresh stock and the new package sequentially with alternating order. Logical worker seeds, source and starting board agree. Scheduling and wall-clock time introduce variation. Comparisons with the earlier optimized build use its saved receipts. Resampling paired games 20,000 times describes sensitivity to the game mix, conditional on one seed per game.

After the live run, every distinct board in a qualifying quartet from either arm is reassessed by stock and the diagnostic build at the same fixed budget. These comparisons test the transition logic on actual edits and use no timing from the diagnostic build. A timed-out search is compared with the same capped stock search.

## Local reconstruction

Run from the root of this Windows checkout with the dependencies and frozen controls described in [the previous methods](../gallery/METHODS.md). Follow the repository's hardware and supervisor instructions. Check the latest receipt and processes before resuming. Each benchmark verifies the host, reserves the GPU, records a cutoff and writes durable receipts under tmp/mis95-throughput/gallery. Keep the archived workers and results together. A rebuild with a different digest needs a new output directory. The package step refuses to overwrite a measured package.

~~~powershell
$a = 'gpu/experiments/mis95-throughput/rules'
node "$a/prepare.cjs"
& "$a/build.ps1" index -Profile
& "$a/build.ps1" widecheck -Profile -Verify
& "$a/build.ps1" wide
& "$a/build.ps1" verify -Profile -Verify
& "$a/build.ps1" memo
& "$a/build.ps1" tunedcheck -Profile -Verify
& "$a/build.ps1" release
& "$a/build.ps1" dual
& "$a/build.ps1" dualcheck -Profile -Verify
foreach ($variant in 'index','widecheck','wide','verify','memo','tunedcheck') {
    node "$a/fixed.cjs" $variant $variant
}
node "$a/fixed.cjs" paired stock final release
node "$a/fixed.cjs" dual dual dualcheck
node "$a/package.cjs" dual
node "$a/live.cjs"
node "$a/fixed.cjs" generated stock dualcheck
node "$a/results.cjs" --export
node --test "$a/audit.test.cjs"
node "$a/../smoke.cjs" --rules
~~~

The historical worker is called final in the scripts. The fourth pass is called release. The worker packaged for this study is dual. [The audit](audit.test.cjs) reads the saved exports locally and launches no workers.
