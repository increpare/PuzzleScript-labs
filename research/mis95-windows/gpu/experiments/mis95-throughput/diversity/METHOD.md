# Measuring variety in desktop MIS95 suggestions

This experiment only changes a temporary copy of the desktop generator. The live apps, Search and Auto packages are unchanged. The Mac analyser thread owns the UI and the structure detector. This folder contains a portable finalist selector and desktop tests of more expensive replay feedback.

## The strict live test

A candidate must arrive during Generate, beat the seed's MIS effort, have a completed refinement with no BFS deferral, and pass original-engine validation. A supplied structure or starting-layout preference applies equally to both arms. Every pair in a group of four must pass all four tests.

1. The boards differ on at least two tiles or 2% of tiles rounded up, whichever is larger.
2. The recorded input sequences have Levenshtein distance at least two and at least 15% of the longer sequence.
3. Interaction sequences have Levenshtein distance at least one and at least 20% of the longer sequence. Each must contain an interaction.
4. Neither recorded solution wins the other board. The clock stops for this metric only after these replays have returned. The fixed generation window continues so unrestricted throughput is comparable.

I chose these thresholds as a practical screen. They have no claim to being a validated measure of human puzzle quality. Different witnesses could still have another solution in common. A rule changing something during a replay does not establish that the rule was necessary to win.

[Signature extraction](signature.cjs) compares consecutive settled boards after original-engine inputs, including automatic AGAIN ticks. It ignores walking, graphics and background. A token records changes to tracked object counts, or net displacement and number of changed cells for movers with stable counts. Changes in the position of attached overlays and nonmoving flags are ignored. Empty steps are omitted. Exact coordinates never enter the token. This can miss interactions that cancel within one turn, symmetric exchanges and rule-only changes. Missing signatures, wins before the last recorded input and random games are inconclusive. An unsupported path never counts as a fourth challenge.

[The archive](archive.cjs) uses a graph. A new best set must contain the newly inserted vertex. Search for a compatible subset of earlier neighbours, cross-replay only proposed edges and permanently remove a pair if either witness transfers. For each admitted prefix this finds a maximum compatible set up to four, without committing to early winners. Scarce replay time still limits how many candidates the graph sees. The queue holds 48, the archive admits up to 128 distinct grids and at most three per exact input string. Paths are capped at 256 steps and 524,288 frame words. Counts for skipped and queued boards are in the receipts. No timeout establishes that a level lacks four solutions.

## Feedback and controls

Both arms measure the same live selector. The experimental arm additionally gives priority to the origins of novel solutions, keeps up to twelve representatives, sometimes mutates one of those representatives and samples edits affecting previous paths. With inferred multi-cell assemblies it tries short whole translations and can move a matching tiled goal footprint under an applicable win condition. This stops after a quartet is confirmed. The defaults and solver legality never change.

The [wider experiment](wide.cjs) excludes all three original development titles from the sample. It uses the original Search and PedroPSI start lists with previous five-second receipts. Within each collection, sort by starting effort then index, cut into three equal-sized bands and take the lowest hashes of the source digest prefixed by `diversity/breadth/`. Three titles per gallery band and two per PedroPSI band gave 15 games. Use the same seed in both arms and reverse arm order on alternating titles. No invented shapes or count constraints are applied to these games. Expensive levels use the Search hook. A lightweight parent hook supports levels where Search normally takes its cheap Auto path. There is one 2.5-second window per title and arm. These games were held out of diversity development but had previously been used in performance studies.

A separate five-second layout check uses [clearance](layout.cjs) in addition to the known assembly. Exclude new overlaps with static, noncosmetic, non-goal terrain on another layer when that combination appears in neither the seed nor any authored start. This is a preference on shortlisted boards. A game can legitimately allow such overlaps during play.

## Portable option

[The small selector](portable.cjs) takes up to eight already validated, ranked boards and a replay callback. It looks for the earliest mutually compatible set of four in rank order, returning the largest smaller set on a miss. It checks board separation and solution transfer. It needs no game-specific names, frame traces, special generator or GPU. Identical input strings can be discarded as a pair immediately in deterministic games. Check both directions for all other chosen pairs, stopping on the first win. An unknown result never certifies a pair. Only use the replay callback on a deterministic, unchanged game revision with the original rules. Keep this work off the UI thread, invalidate the answers on edits and retain other candidates as a separately labelled fallback.

The cross-replay-only test is weaker than the strict measure. It is useful for filtering suggestions that can be solved interchangeably. It cannot say whether the player will experience two different ideas.
