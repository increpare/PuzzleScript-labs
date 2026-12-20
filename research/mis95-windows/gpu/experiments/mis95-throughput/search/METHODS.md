# Solution-informed Auto generation

## What the comparison measures

The control is the [previous Auto preview](../autopresets/RESULTS.md), with the same native worker, CUDA service, interpreter, static analyzer, preset list, validation path and CPU/GPU configuration. The treatment changes the choice and composition of edits and the scheduling of solver work in the live desktop backend. Both arms use the desktop renderer and preload bridge in the benchmark harness, with seven CPU workers, 24 GPU discovery contexts and the same auxiliary scorers. The warm Generate clock includes baseline assessment, any route analysis, program preparation at Generate and the search itself. It excludes opening a game, deriving static facts, warming the GPU, painting the window and independently replaying every candidate afterward.

The [plan](plan.json) uses the same 65 gallery starts as the previous two studies. The gallery is development data, with all previously measured games kept including the automatic-win interstitial. [Selection](split.cjs) reconstructs the exact earlier 955-entry PedroPSI screen, checks its recorded first 72 entries and takes positions 73–112 from the remaining ordered set of 666. There are no shared source digests or classified families with the first 72. The screen also excludes matching gallery titles, sources, known gist IDs, classified families and normalized rule text. The archive was used in earlier static surveys. The new block was held out from generation tuning. Renamed derivatives or games from the same series may still remain.

The [start screen](starts.cjs) runs only after freezing a build. On each PedroPSI game the old worker tries the first, middle and second playable boards up to 512 tiles, retaining the first solve with positive effort, nonempty moves and an original-engine replay. Its primary cap is 1,024 states and 1.5 seconds. A game needs both arms and both seeds to enter the paired summary. The eligibility table and failure log retain games without a usable start, setup failures and any original-engine replay rejection. Such exclusions are distinct from a measured five-second miss.

## Search experiments

[Staging](stage.cjs) copies an immutable control and checks the anchors of each change. The backend applies its existing asynchronous adapter to the generator source, which remains hash-checked. [Search](search.cjs) receives the baseline solution from the existing primary assessment. The [route worker](route.inc) independently verifies that path in the original JavaScript engine, then collects tile changes, object changes and the first turn on which each source rule fires. Cells changed on such turns get more weight. A changing tile can reflect animation or global state. Route information is a search hint, never a proof of relevance. Work starts immediately while the trace runs once per cohort. Random games, missing solutions and paths over the replay bounds do not supply a route.

The first pilot tried ranking a few samples by tile distance and activity on the route, then adding short primary searches with selective promotion, then sharing solved parents. On larger boards this version combined different edits to hit the distance target. The second pilot protected the original path on some attempts and repeated a single terrain or object operation instead. A subset of other attempts deliberately sought edits near activity. Original manual locks always remain in effect. The selector prioritizes additions, removals, obstacle changes and swaps on difficult starts. Workers can revisit presets with recent harder finds before sweeping the whole menu again. The second version scopes extra work to starting effort at least 64 or area at least 160. The separate initial reordering starts at effort 96. These are engineering thresholds chosen on the gallery.

The evolutionary variant stores up to ten fully refined, validated, mutually separated parents at least as hard as the base, shared within a cohort. A stronger close neighbour can replace a weaker one. About 47% of draws use a parent when available. The rest keep the original start. Auto requests a repeated-application certificate, so bounds that hold for just one edit are unavailable. Explicit manual transforms, sharded work and sessions with required or forbidden rule lines do not use the new population.

The progressive variant leaves a full-budget worker in each group of four. Other workers start with a minimum of 64 states and caps scaled to 1.35, 2.1 or 3.2 times baseline primary expansions. State-limit timeouts with promising ancestry, recent discoveries or a sampled exploration slot may receive a larger cap. Some get a cheap replay of the starting solution first, up to 32 probes per cohort. The current native interface restarts promoted searches. There is no frontier reuse across requests. Timeouts remain unknown and the score is always calculated by the original assessment lanes. Explicit primary limits are preserved. The diagnostic counters count attempts before final deduplication. They can exceed unique output.

## Pilots, timings and error bars

The first two pilots used the eight slowest games in the previous gallery run plus four hash-selected starts, 2.4 seconds per build, different seeds per pilot and rotating build order. The third pilot compared the two finalists over five seconds on the eight pilot starts above the second version's activation threshold. None of the pilot timings enter the gallery comparison. A separate summary removes all 12 development titles.

[Live measurements](live.cjs) use a fresh five-second window per build on the original seed. A second seed comes from the source digest with a separate salt. This repetition measures latency only. It stops after the first qualifying four or five seconds. The harness checks arrivals approximately every ten milliseconds and records the actual arrival time of the fourth qualifying option. Each game alternates build order across the two rounds. The next game reverses the order. The scoring threshold is the same starting effort in both builds.

Four boards qualify if all beat the base effort and each pair differs in at least two tiles or 2% of the board rounded up, whichever is larger. The harness checks all mutually compatible groups of four. Capped wait assigns a five-second cost to every miss. The reported mean weights each game equally and averages its two seeds. Five-second output and peak difficulty use only the uninterrupted first window. Output is the number of unique harder boards without the quartet separation requirement. Fully refined output also requires completed refinement with no deferred BFS. Peak effort is the highest fully refined effort. Solver effort does not measure human enjoyment or guarantee distinct solution strategies.

The [analysis](metrics.cjs) resamples whole paired games with both seeds kept together for 20,000 percentile bootstrap replicates. These intervals describe sensitivity to the game mix on one machine. Two seeds and alternating order reduce some scheduling noise, but cannot eliminate it. Independent replay in the released JavaScript engine checks positive solution paths, including easy ones. It cannot certify optimality, rule out missed paths or establish that the analyzer is sound. Both builds retain the same analyzer and validator as the earlier Auto comparison.

The difficulty multiples and the effect of removing the three largest wait reductions are exploratory. Each multiple counts titles with at least one, four or eight distinct fully refined boards at that multiple of starting effort. The normalized top-eight score sums the effort of up to eight best fully refined boards, dividing by eight times the starting effort. Missing entries contribute zero. These diagnostics do not impose the extra visual separation test used for latency.

## Recovery and reproduction

The first gallery supervisor exited at the first control run of Rock, Paper, Scissors. The headless renderer called a missing display helper while handling an error. After checking that the owner and workers were gone, the interrupted ownership records were preserved and the [harness](../../mis95-overnight-dec03/editor-trials.cjs) was updated to retain the original error for the existing assertion instead of invoking a toast. The next run resumed on the same host from the last completed receipt. The error did not reproduce. Neither the underlying cause nor its relation to the separate GPU request errors is known.

The original continuous window for Heroes of Sokoban II had 12,411 failed control GPU requests. Both versions of that window were preserved and measured again with the same seed and order. The clean replacement pair is used in the report. The initial [superseded records](evidence/superseded.json) and the [interrupted supervisor log metadata](evidence/runs.json) remain visible. No game, seed, package or score threshold was changed in recovery.

Follow the repository host and ownership checks before each launch or resume. These are instructions for a clean run on the original PC with the existing corpus and previous packages. The release step deliberately refuses to overwrite an existing measured package. The separate desktop step retains the identical measured backend. It updates the renderer's displayed count bounds so the meter accounts for repeated edits in Auto.

~~~powershell
$w = 'gpu/experiments/mis95-throughput/search'
node "$w/split.cjs"
foreach ($variant in 'path','ladder','breed','focus','family','scout') { node "$w/stage.cjs" $variant }
node "$w/live.cjs" pilot1 before path ladder breed
node "$w/live.cjs" pilot2 before focus family scout
node "$w/live.cjs" pilot3 family scout
node "$w/package.cjs" scout
node "$w/starts.cjs"
node "$w/live.cjs" gallery
node "$w/live.cjs" holdout
node "$w/desktop.cjs"
node "$w/../smoke.cjs" --search
# Supply the desktop.json path printed by the successful smoke check.
node "$w/results.cjs" --smoke $smokeReceipt
node --test "$w/search.test.cjs" "$w/package.test.cjs" "$w/audit.test.cjs"
~~~

The offline audit needs only the evidence files and scripts. The model tests additionally need the previous cached models and local packages. The first pilot predates the later focus mode in the same source file. Its staged file digests are recorded in the corresponding pilot receipt. The two finalist builds use the frozen source.
