# Offline candidate analyses, 6 December 2026

These back the "Offline tests" section of [the generation search survey](../../docs/2026-12-06-mis95-generation-search-survey.md). They count solver states, not time. No GPU, no wall-clock budgets and no timing claims: outcomes depend only on the inputs and the seed.

## Labelled sample (`sample/`)

For each of the 15 solved authored bases in [the holdout manifest](../mis95-windows/results/mis95-overnight-dec03/authored-holdout/manifest.json), `tools/funnel_sample.cjs` draws up to 800 distinct candidates the way the product does: the base as parent, `choose` counts as written, every Auto preset in turn. For each candidate it

1. replays the base's own solution with the original JS engine (`MISCore.validateSolution`), and
2. assesses it with the WebAssembly native solver, deterministic, primary capped at 10× the base's primary count (at least 2,000 and at most 100,000 states), all four lanes.

Each `fF-bB.json` holds a header and one row per candidate: preset `p`, tiles changed `d`, base solution survives `sb`, a shortlisted harder board's solution survives `se`, status `st`, effort `e`, primary states `x`, total states including lanes `w`.

The solver reproduced the manifest's base effort on all 15 bases. Atlas Shrank level 6 stopped at its 20-minute limit with 650 candidates.

```sh
node tools/funnel_sample.cjs <repo> <manifest.json> <family 0-5> <out dir> 800 20
node tools/tab_funnel.cjs sample            # outcome table           -> sample/table.json
node tools/simulate2.cjs sample             # look-ahead ordering     -> sample/sim-order.json
node tools/simulate3.cjs sample             # budget-level scheduling -> sample/sim-levels.json
node tools/cert_bound.cjs <repo> <manifest.json> <family> sample   # count-check upper bound
```

The simulations replay the recorded outcomes in 200 shuffled orders. `simulate2` charges each drawn candidate a small replay cost (solution length / 5 + 2 states). `simulate3` assumes a candidate's primary search can be capped at successive levels (1.5× the base primary count, doubling up to the budget); "resume" keeps the search between levels, "restart" repeats it.

## Archived candidates (`archive/summary.json`)

`tools/replay_archive2.cjs` does the replay step only, on the solved candidates stored in the December 3–4 evidence archives (`study-desktop-{parentsPilot,pilot,confirm,greedyPilot}` and `baseline-live`). Those runs used elite parents and scaled `choose` counts, and the archives keep solved candidates only.

It needs two things that are not in this repository: the archives extracted somewhere, and the six fixture game sources (`gameF.txt`) from the study workspace's `gpu/mis/scoring/fixtures/scoring`. Base boards come from the `identity.json` files inside the extracted bulk runs. The solver reproduced 54 of 54 re-assessed archived efforts. Bicycle-Kick Football has no base that solves within 200,000 states, so it contributes nothing.

```sh
node tools/replay_archive2.cjs <repo> <gameF.txt> <identity.json> <thresholds.json> <family> <out.json> <list of candidates.jsonl>
node tools/tab_arch.cjs <dir with out-fF.json>
```

## Budget-level prototype (`bench/`)

Result 6 of the survey. The level bandit that `simulate3` models was built as an option on `src/js/mis/mis_generator.js` and scored on the generator benchmark with the deterministic work clock. It scored 27% lower than the current generator.

- `bench/budget-levels-prototype.patch`: the prototype, against commit `1fb9c31c`. Options: `budgetLevels`, `levelReward: 'shortlist'`, `levelSkip`. It changes `mis_generator.js`, so the desktop backend's adapter (`desktop/mis/backend/tools/async-mis-generator.cjs`, which pins that file's hash) refuses to load it. Apply it in a separate worktree.
- `bench/quick-work-ref-vs-levels.json`: benchmark output, 588 runs per variant.
- `bench/levels-diag-eight-cases.txt`: eight traced cases, four variants each, with the work spent per level.

```sh
# from the main checkout, with the patch applied in <worktree>; about 80 minutes on 12 threads
node src/tests/mis_generator_bench_node.js run --quick --work --jobs 12 --variant ref \
  --variant 'levels={"src":"<worktree>/src","gen":{"budgetLevels":true}}' --out run.json
node tools/bench_pairs.cjs run.json                      # paired breakdown by game and by outcome
node tools/levels_diag.cjs <worktree>/src <worktree>/src/tests/mis_generator_bench_seeds.json "<game name part>"
```

The benchmark prints a time estimate that assumes wall-clock runs. Work-clock runs took about five times that here.

A work-clock run also stops if it takes more than ten times its level's wall-clock allowance. On 12 threads that cut short about a fifth of the runs above. The two patches below raise the limit to forty times, which left 9–18 of 588.

## Auto mode, lanes ceiling and reward rules (`bench/`)

Results 7–9 of the survey. All on the quick set with the work clock. One seed (11), except the reward rules, which also ran on seed 12.

- `bench/quick-work-auto.json`: Auto mode on the current generator, 103 levels.
- `bench/free-lanes-measurement.patch`: adds `freeLanes` (the three lanes are not charged to the work clock; a measurement, not a feature) and the raised wall limit.
- `bench/quick-work-ref-vs-free-lanes.json`: current generator against `freeLanes`, 588 runs each. Its `ref` rows are the single-transform figures used in Result 7.
- `bench/auto-reward-rules.patch`: adds `rewardMode` (`shortlist`, `rank`, `gain`) to the generator's `step()`, the raised wall limit, and `--seed-offset` on the benchmark. Against commit `1fb9c31c`.
- `bench/quick-work-auto-reward-rules.json`: Auto under each of the three rules, 103 levels each, seed 11.
- `bench/quick-work-auto-reward-rules-seed12.json`: current Auto and the three rules in one batch, seed 12.
- `bench/quick-work-adopted-single.json`: the standard single-transform set on the generator with `gain` as its default, seed 11. Compare with the `ref` rows of `quick-work-ref-vs-free-lanes.json`.

```sh
# in a worktree with the patch applied; 2 to 3.5 hours each
node src/tests/mis_generator_bench_node.js run --quick --work --jobs 2 --variant 'auto={"auto":true}' --out auto.json
node src/tests/mis_generator_bench_node.js run --quick --work --jobs 10 --variant ref \
  --variant 'free={"gen":{"freeLanes":true}}' --out free_lanes.json
node src/tests/mis_generator_bench_node.js run --quick --work --jobs 3 \
  --variant 'shortlist={"auto":true,"gen":{"rewardMode":"shortlist"}}' \
  --variant 'rank={"auto":true,"gen":{"rewardMode":"rank"}}' \
  --variant 'gain={"auto":true,"gen":{"rewardMode":"gain"}}' --out auto_rewards.json
node tools/auto_compare.cjs free_lanes.json auto.json auto_rewards.json
node src/tests/mis_generator_bench_node.js run --quick --work --jobs 8 --seed-offset 1   --variant 'auto={"auto":true}'   --variant 'shortlist={"auto":true,"gen":{"rewardMode":"shortlist"}}'   --variant 'rank={"auto":true,"gen":{"rewardMode":"rank"}}'   --variant 'gain={"auto":true,"gen":{"rewardMode":"gain"}}' --out auto_rewards_seed12.json
node tools/seeds_compare.cjs auto.json auto_rewards.json auto_rewards_seed12.json   # per seed and both
```

## The adopted reward rule

On 7 December `gain` became the default in `src/js/mis/mis_generator.js` (no option), and the hash pinned in `desktop/mis/backend/tools/async-mis-generator.cjs` was updated to match. The checks:

```sh
# from the raised-wall-limit worktree, scoring the main checkout's generator; about 1.75 hours
node src/tests/mis_generator_bench_node.js run --quick --work --jobs 10   --variant 'adopted={"src":"<main checkout>/src"}' --out adopted_single.json
node tools/single_compare.cjs free_lanes.json ref adopted_single.json adopted   # 576 of 576 clean pairs identical
node tools/adapter_check.cjs <main checkout>    # adapter option sets apply; adapted run equals plain run
node src/tests/mis_core_node.js
node --test desktop/mis/files.test.cjs
```

Both patches change `mis_generator.js`, so the same caution about the desktop adapter's hash applies.
