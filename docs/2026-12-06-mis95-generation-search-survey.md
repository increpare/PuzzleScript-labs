# MIS95 level generation: CPU and GPU search survey, and where the next gains are

6 December 2026. Survey of the repository at `1fb9c31c`. The survey itself is read-only: every number in it is quoted from a document or derived from code in the tree, and the source is named. Where I add arithmetic or a hypothesis of my own, it is marked **(estimate)** or **(hypothesis)**.

Later the same day I ran the offline tests the survey proposed. They are in [Offline tests](#offline-tests): deterministic, CPU-only, counted in solver states, with no timing claims. They changed three of the survey's conclusions, and those places are marked **Updated**.

The offline tests put one change first: budgeting the solver in levels. I then built it and scored it on the generator benchmark, and it scored 27% lower than the current generator. It is no longer recommended; see [Result 6](#result-6-the-budget-level-prototype-scores-worse).

On 6–7 December I ran three more benchmark measurements ([Results 7–9](#result-7-auto-mode-against-single-transforms)). They move the state graph down the order and put Auto mode's choice between transforms at the top.

On 7 December I repeated the reward-rule measurement on a second seed and made the best rule (`gain`) the generator's default. That change is in the working tree, not committed; see [Result 9](#result-9-reward-rules-for-autos-choice-of-transform).

## Summary

MIS95 generates levels by sampling random edits of a base board and scoring each one with four solver searches. The December 3–5 study tried about forty changes to that pipeline. Most did not move the end-to-end numbers.

Reading the code and the measurements together, eight things stand out:

1. **Three quarters of a scored assessment is repeated work.** The greedy, weighted A* and BFS lanes each restart from scratch and replay turns the primary search already executed. On eleven Atlas Shrank boards the lanes took 7.58 s of 10.43 s. Sharing successors between lanes measured 1.78× on fixed work on December 3. It is not in the product source. **Updated:** on the generator benchmark the lanes are about 15% of states and removing their cost entirely gains 6% ([Result 8](#result-8-the-lanes-are-a-small-share-of-the-benchmarks-work)), because the shortlist gate already skips most lane work.
2. **Much of the solver's work goes to boards that never get solved.** In a labelled sample of 15 authored bases, timeouts and unsolvability proofs took 22–100% of solver states (median 53%). On bases from four of the six games, timeouts alone took 54–100%. **Updated:** the survey first read the Atlas Shrank level 6 trace as "96% of time on boards that are not harder"; that trace is censored, and the complete accounting is in [Offline tests](#offline-tests).
3. **The GPU is doing the two jobs it is least suited to.** Exact BFS expands one parent per query per wave and is slower than two CPU workers. Discovery only forwards boards a 512-expansion greedy search can solve, which on a base harder than 512 are the boards that cannot win.
4. **On cheap games the bottleneck is probably the single JavaScript coordinator thread** in Electron's main process, not the solvers. That would explain why enabling CUDA cuts Sokoban CPU throughput fourfold. **(hypothesis)**
5. **Producers duplicate each other.** Cross-worker repeats run 29–87%. Each producer has a private dedupe set, a private shortlist floor and a private bandit, and re-solves the base.
6. **Sampling the base's neighbourhood saturates.** New harder cards per 30 s fall 253 → 35 → 31 in the sustained run.
7. **The difficulty number constrains everything else.** It is defined by the solver's implementation details, is not deterministic under wall-clock budgets, and any search improvement that changes expansion order changes every score.
8. **The measurement harness cannot see 10% effects.** Identical stock runs differ by 2–26% in yield.

The ranked list of what I would do about it is in [Opportunities](#opportunities). The short version, reordered after the offline tests and the prototype benchmark:

| Order | Change | Kind | Keeps scores exact | Evidence |
|---|---|---|---|---|
| 1 | Reward Auto's transforms by how much they raise the shortlist. **Done in the working tree, 7 December** | Generation | Yes (ordering only) | +12% on the benchmark over two seeds (interval 6–20%), a few lines in the generator |
| 2 | Shared dedupe, shared gate, generator off the main thread | Orchestration | Yes | Not tested offline |
| 3 | Replay the base's solution and use the result as bandit context | Generation | Yes (ordering only) | 0.53–0.74 of the states to a fourth harder board on five bases, about 1.0 on Atlas level 6. That measure did not predict the benchmark score for budget levels, so score this one on the benchmark before building on it |
| 4 | Enumerate small neighbourhoods; escalate to elite parents when novelty drops | Generation | Yes | Not tested offline |
| 5 | Board-at-a-time (bit-sliced) rule matching | Engine | Yes | Not tested offline |
| 6 | Split the rating from the production solver; make it deterministic and versioned | Difficulty | Redefines the version | Scores rise when walls are removed and the same solution still works |
| 7 | One explored state graph per candidate, walked by all four lanes | Search, data structure | Yes | Was first. Free lanes gain 6% on the benchmark at most; needs a timing measurement before it is built |

**Tested and not supported: budget in levels.** After the offline simulation this was first in the order. A prototype scored 27% lower than the current generator on the work-clock benchmark (95% interval 19–35% lower), and a corrected reward rule still lost on five of eight traced cases. See [Result 6](#result-6-the-budget-level-prototype-scores-worse).

Dropped after testing: count-based unsolvability checks caught 5 of about 3,600 unsolvable candidates.

## Contents

- [Sources and what counts as "current"](#sources-and-what-counts-as-current)
- [What it does right now](#what-it-does-right-now)
- [What has been measured](#what-has-been-measured)
- [What has been tried](#what-has-been-tried)
- [Diagnosis](#diagnosis)
- [Offline tests](#offline-tests)
- [Opportunities](#opportunities)
- [Suggested order of work](#suggested-order-of-work)
- [Not verified](#not-verified)

## Sources and what counts as "current"

There are three different things called "the generator" in the tree, and the documents do not always say which one a number belongs to.

| Name | Where | What it is |
|---|---|---|
| Product, web | `src/js/mis/`, `native/src/wasm/` | JS generator loop in Web Workers, native solver compiled to WebAssembly |
| Product, desktop | `desktop/mis/backend/`, `native/gpu/cuda/`, `native/src/desktop/` | Same JS generator hosted in Electron main; native helper processes; one CUDA service. Defaults from commit `b759f53b` (13 November) |
| Research previews | `research/mis95-windows/` | December 3–5 experimental builds and patches. The commit that added them says "Keep the published generator defaults" |

The lane-sharing turn cache, compact GPU nodes, worker loans, the one-word transform matcher, eight producers with CUDA, independent GPU seeds and early card refresh all live only in the research directory. I checked two directly: `native/src` contains no lane turn cache, and `desktop/mis/backend/mis/live-generation.cjs` still uses the `7919` seed stride.

Main documents read:

- [docs/mis95.md](mis95.md), [the generator profile](benchmarks/2026-09-27-mis-generator-profile.md), [the generator benchmark](benchmarks/2026-09-27-mis-generator-bench.md), [GPU scoring on Windows](benchmarks/2026-11-13-gpu-scoring-windows.md)
- [The December study index](../research/mis95-windows/README.md) and its result files, cited below as **[H]** hybrid results, **[W]** Windows Generate, **[S]** generation study, **[RB]** refinement bound, **[RR]** refinement resume, **[AC]** Atlas candidate origin, **[AG]** CPU versus CUDA across games
- [The July search-strategy plan](solver-forensics/2026-07-03-solver-search-strategy-plan.md) and `src/tests/JS_SOLVER_NEXT.md` for what is already rejected

Hardware benchmarks for this work are restricted to the study PC by [research/mis95-windows/AGENTS.md](../research/mis95-windows/AGENTS.md). Every first test proposed below is either offline (archived candidate streams, the deterministic work clock) or a fixed-work native check.

## What it does right now

### The loop for one candidate

Code: [mis_generator.js](../src/js/mis/mis_generator.js), [mis_core.js](../src/js/mis/mis_core.js).

1. **Pick a transform.** In Auto mode a bandit chooses among the game's derived presets (shuffle movers, add/remove each wall-like object, swap pairs, backward design, a mix). The score is `rate × (1 + bonus)` with rate = reward per second of work. Reward is +1 for a board harder than the base and +3 more for beating a full shortlist's floor. Every context starts on preset 0.
2. **Pick a parent.** Always the base board. Elite parents and scaled `choose` counts exist as options; the application enables neither.
3. **Apply the transform.** `runTransform` clones the board and, for each `choose` iteration, rescans the whole board for matches, shuffles them and tries up to 40.
4. **Dedupe.** The key is the cell array as a string. The seen set is private to the context and bounded (at most 20,000 keys).
5. **Check the certificate.** A recount of object classes against the session's transform analysis. The resulting `facts` are passed to `assess`, and no solver path reads them.
6. **Assess** (next section).
7. **Admit.** A candidate joins the context's private top 8 if its effort reaches the floor. Every solved candidate is sent to the page, one message each.

Budget: the primary search gets 7× the base level's own solve time, capped at 20× (1–5 s). It only ever grows. A timeout is parked (at most 32) and retried from scratch once the budget has grown.

### One assessment and the difficulty number

Code: [difficulty.cpp](../native/src/search/difficulty.cpp), [mis_wasm.cpp](../native/src/wasm/mis_wasm.cpp), design in [the multi-difficulty spec](superpowers/specs/2026-06-22-puzzlescriptmis-multi-difficulty-design.md).

```
effort = min( E_portfolio, E_greedy, E_weightedA*, E_BFS )      E = parents expanded when a winning child appears
```

1. **Primary.** An adaptive portfolio: one node table and visited set, four or five priority queues (weighted A* at several weights, greedy, BFS) advanced round-robin in slices chosen per game. If it does not solve, the assessment ends as unsolvable or timeout.
2. **Gate.** The three lanes run only when the primary count reaches the caller's `refineGate`. The generator passes its private shortlist floor, which is 0 until that context alone has admitted eight boards.
3. **Lanes.** Greedy (heuristic `mis-cost-estimate`), weighted A* (weight 2, heuristic `auto`), then BFS. Each is capped at `E_portfolio + 6` expansions. The cap is not lowered when an earlier lane beats the primary.
4. **Each lane is a complete, independent solve.** It builds a fresh session, reloads the level, rebuilds the heuristic context, allocates new node and visited tables, re-executes every turn, and on success replays its solution in a second session for validation. The lane's solution is then discarded.

On desktop the BFS lane can be deferred (`bfsDeferred`) and run on the GPU.

### The CPU engine

Code: [solver/main.cpp](../native/src/solver/main.cpp), [runtime/core.cpp](../native/src/runtime/core.cpp).

| Aspect | Current behaviour |
|---|---|
| Rule execution | The interpreter. The MIS builds link no generated rule kernels, since games are edited at run time |
| Board | Cell-major: per cell, a bitmask of objects. Plus per-object cell bitsets and row/column/board presence masks, kept incrementally |
| Matching | Board-mask precheck, then scan the cells holding the rule's rarest object, then a scalar per-cell pattern test |
| Successor | No undo. A scratch state is retargeted to the parent by diffing every cell, then `turn()` runs |
| Visited set | Open addressing, 128-bit key, full state compare on a key match |
| Hash | Recomputed from scratch per child, over every board word and all 256 bytes of RC4 state |
| Node | Board vector on the heap, 256-byte RNG state inline. Lanes additionally keep a full session snapshot per node; the code comment in `mis_wasm.cpp` puts that near 10 KB on a 7×9 board |
| Frontier | Binary heap for every strategy, BFS included |
| Pruning | Transposition only. No deadlock detection, symmetry, macro moves or partial-order reduction |
| Build, WebAssembly | 64-bit mask words, no pattern-kernel define, no SIMD |
| Build, desktop helper | `PS_MASK_WORD_BITS=32`, LTO off, `-march=native` off |

### The GPU service

Code: [native/gpu/cuda/](../native/gpu/cuda/), one binary built from `production-service.cu`. Several files in that directory (`service-*.inc`, parking, routing, continuations) belong to an older design and are not compiled.

**Interpreter.** Compiled rules are tables in a `u32` array. Execution is a resumable phase machine: one loop iteration is one unit of fuel (2,048 per dispatch), and all cursors live in the state, so a lane that runs out simply continues next wave. Each (query, parent, action) gets one 32-thread block. Thread 0 runs the gameplay serially. The other 31 only evaluate match and eligibility predicates between warp rendezvous points.

**State and keys.** Lane state is a flat `u32` array holding the RC4 state at one byte per word, the board, movements and about a dozen scratch copies. The search key stored per node is 72 header words (RNG included), then board, movements and the restart board. For a 10×10 one-word game that is 372 words, 1,488 bytes, of which 100 words are the board.

**One wave** is ten kernel launches (twelve when guided): prepare, restore each lane from its parent's key, execute, capture key and hash, settle, four insert passes, finish. Four waves are captured as one CUDA graph, followed by a readback of the whole query array.

**Exact BFS** (the scoring lane) expands **one parent per query per wave**: at most five active blocks per query. Thirty-two scorer slots, 4,096 nodes each.

**Discovery** is greedy best-first search with a Manhattan-style heuristic, 16 parents per wave, capped at 512 expansions. Its only output to the generator is a solution witness. A board it cannot solve returns nothing.

**Limits.** Deterministic games only, at most 512 cells, four object words and 16 win conditions. Random rules and `cancel` / `restart` / `checkpoint` / `message` commands fall back to native. Atlas Shrank and Dungeon Janitor are both declined by the exact scorer [W].

### Orchestration

**Web.** `min(8, hardwareConcurrency − 1)` generator workers. A level is replicated across spare workers with different seeds. Workers send one message per solved candidate. The page merges, dedupes, ranks, and proves the shortest solution of visible cards on a background worker. Nothing flows back to the workers.

**Desktop.** Code: [desktop/mis/backend/mis/](../desktop/mis/backend/mis/).

```
Electron main (one JS thread)
 ├─ per owner: 1 CPU generator context ──assess──▶ 7 native producer processes (JSON lines)
 │                                     ◀─result──   then a second validate_original request
 └─ per owner: ~64 GPU generator contexts (512 total)
        │ transform + dedupe in JS
        ▼
     CUDA discovery (greedy, 512 expansions) ──no witness──▶ dropped
        │ witness
        ▼
     fair broker ─▶ 2 native scorers (primary, greedy, A*; BFS skipped)
        ▼
     CUDA exact BFS (cap primary + 6) ─▶ effort = min(lanes)
```

The generator is the same `mis_generator.js`, text-patched to be asynchronous, and every context of every owner runs in the main process. Results return only to the context that proposed the board.

## What has been measured

**Speed of the parts**

| Quantity | Value | Source |
|---|---|---|
| Native solver, WebAssembly | 42–47k states/s per worker | wasm backend benchmark |
| Native solver, x86 | 56–73k states/s | wasm backend benchmark |
| Atlas Shrank L6 primary search | about 8k expansions/s | **(estimate)** 23,074 expansions in 2.86 s, from the [RB] table |
| Assessment round trip, CPU-only | Sokoban 2.2 ms, IceCrates 7.0, Atlas 22, Lunar 23, NotSnake 126, Dungeon 232 | [W] |
| Same with CUDA enabled | Sokoban 7.7 ms, IceCrates 10.1, Atlas 36, Lunar 32 | [W] |
| One winning Atlas L6 assessment | 2.6–4.8 s | [AG] |
| GPU exact BFS, 576 boards × 256 expansions | 7,212 ms one-parent; 2,011 ms eight-parent; 1,680 ms for two native workers | GPU scoring benchmark |
| GPU BFS assist racing the CPU | GPU first on 0 of 1,152 | [W] |
| GPU during hybrid clicks | 83.2% busy at 74.5 W; machine CPU 48.3% busy | [W] |
| GPU traffic over the hybrid clicks | 1,725,016 dispatches, 43.73 GiB of readback | [W] |

**Where an assessment's time goes.** On eleven Atlas boards [RR]: primary 2.85 s, remaining lanes 7.58 s. The lanes are 73%.

**Where a hard session's time goes.** Atlas Shrank L6, eight producers, worker-seconds before the fourth winner entered the solver [AC]:

| Outcome | Seed A | Seed B |
|---|---:|---:|
| Solved at or below the base effort | 30.47 | 9.07 |
| Proved unsolvable | 12.72 | 12.60 |
| Timed out | 12.44 | 3.57 |
| Still running | 11.76 | 16.73 |
| Re-solving the authored base, once per producer | 4.70 | 4.44 |
| Solved and harder | 2.87 | 0.00 |
| Transforms, scheduling, other | 0.48 | 0.42 |
| **Available** | **75.45** | **46.81** |

In the same traces the GPU completed 2,723 and 2,687 discovery requests unresolved, solved 33 and 25 boards at or below the base, and found none above it [AG].

**End-to-end baselines.** Time to four distinct harder boards, 288-click confirmation [W]:

| Game | Stock CUDA | CPU only |
|---|---:|---:|
| Sokoban Basic | 0.52 s | 0.43 s |
| IceCrates | 2.96 s | 1.78 s |
| Atlas Shrank | 6.61 s | 5.69 s |
| Lunar Lockout | 1.02 s | 0.83 s |
| NotSnake | 0.46 s | 0.40 s |
| Dungeon Janitor | 0.63 s | 2.69 s |

CPU-only is faster on five of six games. The GPU wins clearly on one. The earlier bulk study [H] reported the hybrid at 2.7–2.9× the CPU's qualifying output; it used a different game set and a many-bases bulk mode, so the two results are not directly comparable.

**Other figures used below**

- Cross-worker repeats: 29–87% of candidates; Dungeon Janitor 86.5%; 46% of Dungeon's scorer wait is cross-owner repeats [W].
- Sustained 90 s run: 253 / 35 / 31 new visible harder cards per 30 s interval [W].
- Electron main process: 27–99 CPU-seconds per 90 s click; `applyRandomMatch` is 10–49% of its samples [W].
- Identical stock repeats: median yield gap 2–26%; Atlas timing gap 350 ms [W].
- Small levels: about 95% of candidates are unsolvable, at about 120 states each (generator profile).
- JS solver step waste: 38.3% no-op moves, 32.3% duplicates (`JS_SOLVER_NEXT.md`).

## What has been tried

Verdicts are the studies' own. "Preview" means recommended inside the research builds only.

**Assessment and scoring**

| Change | Effect | Verdict |
|---|---|---|
| Share successors between lanes (turn cache) [H] | Fixed work 1.78× (1.00–2.10× by game); CPU qualifying boards 247 → 312 | Kept in research builds; not in product |
| Gate lanes at base effort + 1, rescore later [RB] | −72.5% on affected boards; Atlas L6 12.22 → 12.22 s | Neutral live |
| Same, restart variant, second cohort [RR] | 11.98 → 10.94 s, 0 misses, faster on 5 of 6 | Private |
| Same, exact native continuation [RR] | Scores identical; 12.40 s; transfer yield 10,061 → 12,849 | Keep current default |
| Share finished scores across replicas [W] | Sokoban 646 → 528 | No consistent benefit |
| Cache validated replays [W] | Sokoban 390 → 203 | Rejected |

**GPU**

| Change | Effect | Verdict |
|---|---|---|
| Compact node keys (864 → 224 B) [H] | No speed change alone; coverage 472 → 504 once the freed space buys more slots | Mixed by game |
| Eight-parent BFS kernel | 3.6× on fixed work, no generator gain | Not selected |
| Cooperative warp kernel + parallel hash [S] | Fixed BFS 62 → 47 ms (Cake), 1,405 → 1,212 ms (Castle Mouse) | Modest |
| Exact greedy lane on GPU [S] | 5,063–5,758 versus 5,898 | Rejected |
| Union of greedy and A* frontiers on device [S] | 13,556 versus 20,221 turns | Diagnostic only |
| Route small BFS lanes inline on CPU [S] | 2.84–3.18 s versus 2.90 s | No gain |
| Pause or pace GPU admissions when CPU dominates [W] | Large Sokoban gains; NotSnake regresses 13–21% under every policy | Experimental |
| Independent GPU seeds [W] | Atlas repeats 28.7% → 13.8% | Preview |
| Choose CPU or CUDA per game [W] | Unfamiliar-game rule right 22 of 47 | Not adopted |

**Candidate selection**

| Change | Effect | Verdict |
|---|---|---|
| Elite parents (September bench) | +13.1% at 4× run time; neutral at 3–15 s | Opt-in |
| Shared elite archive for GPU streams [S] | 21,748 versus 14,591 boards in repeated-mutation mode | Works only in that mode |
| Smaller edits [AC] | Atlas L6 10.51 → 11.68 s, 3 misses | Rejected |
| Follow the productive preset [AC] | 12.81 → 11.83 s, faster on 3 of 6 | Criteria not met |
| Short probes, then deep search on structurally different boards [W] | Atlas 13.60 → 15.00 s; 154 deep searches found 4 harder | Rejected |
| Reuse (state, action) results across candidates [S] | Potential hits: Cake 16%, Castle Mouse 0, Smother 0 | Not pursued |
| Hash-shard candidates across workers | No gain on high-variety transforms | Not adopted |

**Plumbing**

| Change | Effect | Verdict |
|---|---|---|
| One-word transform matcher [W] | Fixed 1.3–2.7×; Sokoban CUDA yield +20.7% | Preview |
| Direct board projection [S] | Preparation 72.5 → 3.0 ms; live unchanged | No end-to-end gain |
| Buffered native transport [W] | Validation 10.6 → 8.3 ms; live yield lower | Rejected |
| Early card refresh [W] | Native-to-card gap 184 → 18 ms; 2.03 → 1.61 s | Preview |

Already ruled out by the July plan and not reopened here: more distance-field heuristic variants, interleaved multi-heuristic portfolios inside one budget, occupancy-based no-op predicates, backward search through rewrite rules.

## Diagnosis

### 1. The assessment repeats itself

Four searches explore one small state space. The primary has already executed most of the turns the lanes need, and each lane throws that away, along with the session, the tables and the heuristic context. The December 3 cache proved the point with a string-keyed `unordered_map` bolted onto `turn()`.

That cache also refuses any game whose rules use a command other than `again` or `win` (`supportedTurns` in [turn-cache.inc](../research/mis95-windows/gpu/experiments/generation-hybrid-dec03/turn-cache.inc)). As far as I can tell that is the same restriction that makes the GPU scorer decline Atlas Shrank, so the hardest measured case got no benefit from it.

### 2. Hard sessions are a selection problem

A harder Atlas L6 board must survive four lanes of more than 3,843 expansions each. At about 8k expansions per second that is roughly 2 s of unavoidable work **(estimate)**, and 2.6–4.8 s was observed. Eight workers could therefore produce four winners in one assessment's time if they only assessed winners. They take 11–12 s because one candidate in several dozen is a winner.

So on hard bases there are two levers and they multiply: make each assessment cheaper, and put fewer losers in front of the solver. Three attempts at the second lever failed (smaller edits, preset feedback, structural-difference probes). All three used signals about the *edit*. None used the base's *solution*.

**Updated.** The trace overstates the selection problem. It counts what had *finished* before the fourth winner started, and harder boards are the slowest to finish. In an unbiased sample of 650 distinct level 6 candidates, 57 (8.8%) are harder, and they take 39% of solver states. Boards that keep the base's solution and are not harder take 25%, and boards that never solve take 30%. Using the base's solution helps less on this level than I expected: see [Offline tests](#offline-tests).

### 3. The GPU's two jobs are both a poor fit

**Exact BFS.** It accelerates at most one lane in four. That lane is capped at `primary + 6` expansions, so the searches are hundreds to a few thousand expansions: below any GPU break-even. To match native counts it runs one parent per query per wave, behind ten kernel launches. An 80-SM card runs about 160 blocks (32 slots × 5 actions, **estimate**). The eight-parent kernel was 3.6× faster and changed nothing downstream, which is what you would expect if this lane was never the bottleneck.

**Discovery.** It forwards only boards that a 512-expansion greedy search solves. Greedy is close kin to one of the four lanes, so such a board's effort is at most a few hundred. When the base's effort exceeds the cap, discovery is by construction a finder of boards that cannot win. The Atlas L6 trace shows exactly that: 58 solved, 0 harder. The boards it *could not* solve, which include every winner, are dropped.

The interpreter design compounds it. One thread per block does the gameplay while 31 wait, and serial code on a GPU thread is far slower than on a CPU core.

### 4. A single JS thread feeds everything (hypothesis)

All generator contexts run in Electron's main process: 8 CPU contexts and 512 GPU contexts, each doing its transform, string-key dedupe, cache lookup and JSON marshalling there. On Sokoban, where an assessment takes 2 ms, the main process uses up to 95 CPU-seconds of a 90 s click, and whole-machine CPU sits at 48%.

That fits the otherwise unexplained result that enabling CUDA cuts Sokoban's CPU requests from 591k to 137k and raises the round trip from 2.2 to 7.7 ms: the CPU contexts are queued behind 512 GPU contexts on one event loop while the native workers idle. The study notes that "timings alone cannot isolate a particular resource". Measuring event-loop lag would settle it.

### 5. Producers do not share anything

Each of the eight owners runs the same base with a different seed and private state.

- **Dedupe is private.** 29–87% of candidates are assessed by more than one producer. On Dungeon Janitor each repeat costs 232 ms.
- **The lane gate is private** and stays at 0 until one context has eight admissions, which on desktop is spread over 8 × 65 contexts. In practice every solved candidate gets all four lanes.
- **The bandit is private**, starts every context on preset 0, and needs one full assessment per arm to warm up.
- **The base is re-solved per owner**: 4.7 worker-seconds on Atlas L6.

The Dungeon Janitor result deserves a second look in this light. It is the one game where CUDA clearly wins, and it is also the game with 86.5% cross-worker repeats and the slowest assessments. Part of the GPU's advantage there may be that its streams propose different boards, not that the GPU computes anything faster. A CPU-only run with shared dedupe would separate the two **(hypothesis)**.

**Updated.** The offline sample gives a better explanation. The Dungeon Janitor base solves in 22 expansions, yet 693 of 800 sampled candidates neither solve nor exhaust within 2,000 states. The product's budget has a 200 ms floor, and the measured CPU round trip on this game is 232 ms. So the CPU path is very probably spending almost all its time on budget-floor timeouts, and the GPU's 512-expansion discovery acts as the cheap first pass the CPU lacks. Duplicates may add to it, but the budget is the larger effect.

### 6. The neighbourhood runs dry

The product applies the written transform once to the base, every time. For a `choose 1` or `choose 2` transform on a small board the set of distinct children is a few hundred to a few thousand. Sampling with replacement wastes a growing share of draws on repeats, and then there is nothing left. The 253 / 35 / 31 curve is that. The page advertises overnight runs.

### 7. The rating is welded to the solver

- **It is implementation-defined.** The count depends on input order, tie-breaks, the per-game portfolio profile and its slice sizes, and the heuristics. The native and JS backends already give incomparable numbers.
- **It is not deterministic in production.** The portfolio switches lanes on measured step time unless `deterministic` is set, and budgets are wall-clock. `E_portfolio` sets the cap for the other lanes, so the whole score can vary between runs and machines.
- **It blocks solver improvements.** Deadlock pruning, macro moves or a better heuristic would lower every score, so they cannot be adopted without invalidating shortlists and benchmarks.
- **Nothing in the repository relates it to human difficulty.**

### 8. Effects under 10% are invisible

With 6–8 seeds per arm, a miss charged at 15 s, real-time budgets and concurrent workers that reorder completions, several December verdicts are within noise (12.22 versus 12.22 s; 5 of 8 wins). The September benchmark already has the remedy: a work clock that counts solver states, so a run depends only on inputs and seed. The desktop studies did not use it.

## Offline tests

Run on 6 December after the survey. Scripts, per-candidate results and reproduction commands are in [research/mis95-offline-dec06](../research/mis95-offline-dec06/README.md). Everything here counts solver states. Nothing was timed and the GPU was not used.

### What was run

**Labelled sample.** For each of the 15 authored bases that solve (Sokoban Basic, IceCrates, Atlas Shrank, Lunar Lockout, NotSnake, Dungeon Janitor), 800 distinct candidates drawn the way the product draws them: base as parent, `choose` counts as written, every Auto preset in turn. Each candidate got two things:

- a replay of the base's own solution in the original engine;
- a full four-lane assessment in the WebAssembly native solver, deterministic, with the primary capped at 10× the base's primary count (at least 2,000 states).

The solver reproduced the study's recorded base effort on all 15 bases. Atlas Shrank level 6 reached its 20-minute limit at 650 candidates.

**Prototype benchmark.** One of the proposals below, budget in levels, was then built and scored on the generator benchmark. That is [Result 6](#result-6-the-budget-level-prototype-scores-worse).

**Archived candidates.** The replay step alone, on 149,000 distinct solved candidates kept in the December 3–4 evidence archives for five fixture games. Those runs used elite parents and scaled `choose` counts, and unsolved candidates were not archived. The solver reproduced 54 of 54 re-assessed archived scores.

### Result 1: where the states go

| Base | Base effort | Harder / candidates | States on boards never solved | Of which timeouts | States in the three lanes |
|---|---:|---:|---:|---:|---:|
| Sokoban Basic 0 | 280 | 10 / 800 | 53% | 0% | 35% |
| Sokoban Basic 1 | 57 | 25 / 800 | 96% | 80% | 3% |
| IceCrates 1 | 6 | 148 / 800 | 56% | 0% | 34% |
| IceCrates 3 | 8 | 217 / 800 | 44% | 3% | 41% |
| IceCrates 5 | 48 | 100 / 800 | 47% | 0% | 38% |
| IceCrates 7 | 673 | 49 / 800 | 48% | 7% | 36% |
| Atlas Shrank 1 | 6 | 63 / 800 | 27% | 10% | 49% |
| Atlas Shrank 4 | 417 | 72 / 800 | 22% | 11% | 47% |
| Atlas Shrank 5 | 357 | 62 / 800 | 32% | 10% | 47% |
| Atlas Shrank 6 | 3,843 | 57 / 650 | 30% | 12% | 51% |
| Lunar Lockout 1 | 299 | 94 / 800 | 74% | 54% | 19% |
| Lunar Lockout 3 | 745 | 106 / 800 | 76% | 74% | 17% |
| Lunar Lockout 5 | 1,338 | 45 / 800 | 93% | 90% | 5% |
| NotSnake 0 | 518 | 219 / 800 | 61% | 61% | 29% |
| Dungeon Janitor 2 | 22 | 14 / 800 | 100% | 100% | 0% |

Two different problems show up, and they split the games:

- **Atlas Shrank and IceCrates** spend a third to a half of their states in the three lanes. That is what the shared state graph removes.
- **Lunar Lockout, NotSnake, Dungeon Janitor and Sokoban level 1** spend 54–100% on candidates that hit the budget without an answer. Lane sharing does nothing for these.

The product's budget is at least as generous as the one sampled here. It starts at 7× the base's solve time with a 200 ms floor, and its cap is at least 1 s. For a base that solves in a millisecond that is hundreds of times its own cost.

### Result 2: budget in levels

The simulation replays the recorded outcomes in 200 shuffled orders and counts states until the fourth harder board. A candidate's primary search is capped at a series of levels: 1.5× the base's primary count, then doubling up to the full budget. "Lowest first" always works on the lowest level available. The "level bandit" chooses a level by the harder boards per state it has returned so far, in the same way the generator already chooses presets.

States to the fourth harder board, relative to giving every candidate the full budget in generated order (lower is better):

| Base | Lowest level first | Level bandit, searches resume | Level bandit, searches restart |
|---|---:|---:|---:|
| Dungeon Janitor 2 | 0.03 | 0.08 | 0.09 |
| Sokoban Basic 1 | 0.17 | 0.36 | 0.43 |
| Lunar Lockout 5 | 0.29 | 0.53 | 0.58 |
| Lunar Lockout 3 | 0.54 | 0.75 | 0.94 |
| NotSnake 0 | 0.72 | 0.86 | 1.19 |
| Lunar Lockout 1 | 0.78 | 0.90 | 1.22 |
| Atlas Shrank 5 | 0.96 | 1.00 | 1.31 |
| Sokoban Basic 0 | 1.22 | 1.00 | 1.10 |
| Atlas Shrank 4 | 1.39 | 1.00 | 1.28 |
| Atlas Shrank 6 | 1.73 | 1.00 | 1.39 |
| IceCrates 7 | 4.90 | 1.00 | 1.47 |
| Four trivial bases (effort 6–48) | 1.20–2.34 | 0.97–1.02 | 1.39–1.64 |

- Where timeouts dominate, a low first cap finds the cheap harder boards without paying the full budget for every dead end: 1.1× to 12× fewer states with the bandit, up to 30× with lowest-first.
- Lowest-first is a bad fixed rule. Where harder boards need deep primary searches (IceCrates 7, Atlas 6) it sweeps everything shallowly first and loses.
- The bandit with resumable searches never did worse than 1.02. With restarts it loses up to 1.6× on bases that did not need levels at all. Resuming is what makes the policy safe, and the state graph in opportunity 1 is what makes resuming cheap.

Caveats: the simulation knows all 800 candidates up front, and "resume" assumes the parked searches fit in memory.

**Superseded by [Result 6](#result-6-the-budget-level-prototype-scores-worse).** This table counts states to the fourth board that is harder than the base at all. The benchmark scores how hard the best eight boards are. A prototype built on this result found more harder boards and scored lower.

### Result 3: replaying the base's solution

Among all sampled candidates, how often is a board harder when the base's solution still wins on it, and when it does not:

| Base | Solution survives | Harder if it survives | Harder if it is broken |
|---|---:|---:|---:|
| Atlas Shrank 1 | 515 | 0.0% | 22.1% |
| Atlas Shrank 4 | 356 | 0.0% | 16.2% |
| Atlas Shrank 5 | 371 | 2.7% | 12.1% |
| Atlas Shrank 6 | 128 | 7.0% | 9.2% |
| Lunar Lockout 1, 3, 5 | 100 | 3.0% | 10.5% |
| IceCrates 7 | 131 | 3.8% | 6.6% |
| Sokoban Basic 0 | 27 | 18.5% | 0.6% |
| Sokoban Basic 1 | 37 | 8.1% | 2.9% |
| IceCrates 1, 3, 5 | 573 | 45.7% | 11.1% |
| Dungeon Janitor 2 | 9 | 22.2% | 1.5% |

The signal is real, and it points in opposite directions.

- **On Atlas Shrank and Lunar Lockout, a surviving solution means "same puzzle".** On Atlas levels 1 and 4, none of 871 survivors is harder, and they take 44–48% of all states. Three presets (add or remove Door, ShadowDoor, H_grav) produce nothing but survivors on level 4: 334 candidates, 43% of the states, no harder board.
- **On Sokoban, small IceCrates levels and Dungeon Janitor, a surviving solution means "known to be solvable"**, and that is the scarce property, because most broken candidates there are unsolvable.
- **It also depends on the preset.** On Atlas level 6, all 83 candidates from the H_grav preset survive and none is harder (20% of the states). From the Shadowcrate preset, 8 of 10 survivors are harder, and that one preset yields 43 of the 57 harder boards.

So a fixed rule is wrong. As a second input to the preset bandit it gives modest gains. States to the fourth harder board with a 512-candidate look-ahead and a two-arm bandit over the classes:

| Base | Adaptive | Best fixed direction |
|---|---:|---:|
| Sokoban Basic 1 | 0.53 | 0.53 |
| Sokoban Basic 0 | 0.61 | 0.56 |
| Dungeon Janitor 2 | 0.64 | 0.64 |
| IceCrates 7 | 0.74 | 0.66 |
| Atlas Shrank 4 | 0.74 | 0.59 |
| Lunar Lockout 1, 3 | 0.88 | 0.87 |
| Atlas Shrank 5 | 0.94 | 0.70 |
| Atlas Shrank 6 | 1.00 | 0.81 |
| Lunar Lockout 5, NotSnake 0 | 1.00–1.11 | 1.00–1.11 |
| Four trivial bases | 1.05–2.75 | |

On the trivial bases an assessment costs fewer states than a replay, so looking ahead is a loss; the policy should switch off when assessments are that cheap. A bandit over preset and class together would capture the level 6 structure, and I did not simulate that.

The archived candidates agree in outline. Share of solved candidates reaching the study's frozen, higher threshold:

| Game | If the solution survives | If it is broken |
|---|---:|---:|
| Cake Monsters | 2.1% of 11,757 | 37.4% of 22,587 |
| Pushy-V Pully-H | 4.1% of 1,302 | 46.3% of 10,919 |
| Smother | 0.0% of 470 | 25.8% of 2,778 |
| Cucumber Surprise | 0.9% of 19,437 | 55.5% of 27,528 |
| Castle Mouse | 59.2% of 40,241 | 88.2% of 12,267 |

Individual bases reverse here too (Cucumber Surprise base 0: 20% of survivors beat the base against 9% of broken boards).

### Result 4: count checks do not find unsolvable boards

Testing each win condition against object counts, and generously assuming every count is fixed during play, flagged 5 of about 3,600 unsolvable candidates across Sokoban, IceCrates, Lunar Lockout and Atlas Shrank. Unsolvable candidates in these games are positional dead ends, which counting cannot see.

### Result 5: the score rewards open space

On IceCrates level 3, 62% of the candidates on which the base's solution still wins score higher than the base, at a median of 4× its effort. The wall presets produce them: remove walls, the same solution still works, and the solver has more room to search. Sokoban shows the same on a smaller scale. The score measures how much the solver explored, and decoration can raise that without changing the puzzle.

### Result 6: the budget-level prototype scores worse

I built the level bandit from Result 2 as an option (`budgetLevels`) on `mis_generator.js` and scored it with `mis_generator_bench_node.js run --quick --work`: 103 games, 588 level-and-transform runs per variant, deterministic work clock. The prototype restarts a search when it raises a board; the solver cannot resume one.

| | Current generator | Budget levels |
|---|---:|---:|
| Score (geometric mean of lift) | 1.17 | 0.85 |
| Harder boards per run | 57.6 | 94.6 |
| Candidates per second | 30.6 | 45.0 |
| Runs cut off at 210 s | 2 | 1 |

Score change: −27.1%, 95% interval −35.1% to −18.7% (resampling games). 71 games scored more than 5% lower and 11 more than 5% higher. All three cut-off runs are level 5 of one game, match three billiards.

**Not every run was deterministic.** A work-clock run stops early if it takes more than ten times its level's wall-clock allowance. With 12 threads on 8 cores, 118 of the current generator's runs and 124 of the prototype's stopped that way, so those depend on machine load. On the 460 pairs where neither run was cut short the score ratio is 0.73, the same as on all pairs.

Paired runs, grouped by what the current generator achieved on the same level and transform:

| Current generator's run | Runs | Lift, current | Lift, levels | Ratio |
|---|---:|---:|---:|---:|
| Lift under 1 | 176 | 0.20 | 0.21 | 1.06 |
| Lift 1–2 | 212 | 1.27 | 1.17 | 0.93 |
| Lift 2–5 | 116 | 3.10 | 1.91 | 0.62 |
| Lift 5 or more | 82 | 13.82 | 3.37 | 0.24 |
| No timeouts | 349 | 1.15 | 0.86 | 0.75 |
| Timeouts over half of candidates | 41 | 0.30 | 0.27 | 0.91 |

The prototype loses most where the current generator does best, and it does not win where timeouts dominate. On the 152 runs where the current generator found no harder board at all, levels scored 1.14× it.

**Cause 1: the reward counted boards, not hardness.** A level earned a point for any board harder than the base. On sokobond demake level 4 (base effort 15) the lowest level, capped at 27 states, earned 8.2 points per 1,000 states and took 99.7% of the work. The hardest board found was 19× the base, against 1,153× for the current generator. This is a flaw in the prototype, and in the simulation's measure.

**Cause 2 survives the fix.** I added a rule under which a level earns only for boards that enter the shortlist, and traced eight cases (the first level of each game in the benchmark manifest, which is not always a quick-set level; `move` transform, seed 11). Lift, not floored:

| Case | Current | Levels | Levels, shortlist reward |
|---|---:|---:|---:|
| sokobond demake 4 | 464.6 | 4.7 | 213.8 |
| chaos wizard 2 | 18.7 | 5.1 | 1.7 |
| no heroes necessary 1 | 5.8 | 2.9 | 3.9 |
| paint everything everywhere 1 | 3.7 | 1.5 | 3.3 |
| Varifocal Nightmare 1 | 3.6 | 3.6 | 3.6 |
| m c eschers armageddon 0 | 1.3 | 1.3 | 1.3 |
| The sponge what lights up the seafloor 1 | 0.5 | 0 | 0 |
| hairtug 1 | 0 | 1.5 | 1.5 |

A third variant, which also starts new boards at the lowest level able to reach the shortlist, gave the same figures within 4%.

My reading of why. In the current generator an easy candidate already stops as soon as it is solved, so a low cap saves nothing on it. Levels can only save on searches that never finish, and they charge restarts and delay to the hard solvable boards, which are the ones the score counts. hairtug is the case levels were designed for: the current generator spent 770,000 states on 37 boards and solved none, while levels screened 9,880 boards and found 22 harder ones.

**What this leaves open.** Resumable searches would remove the restart cost, which the simulation put at up to 1.6×; that does not cover losses of 2–10×. A narrower rule that only limits searches on runs where nothing is being solved (the hairtug pattern, 152 of 586 runs here) is untested.

Files: `research/mis95-offline-dec06/bench/` holds the benchmark output, the eight traces and the prototype as a patch against `1fb9c31c`.

### Result 7: Auto mode against single transforms

The benchmark's usual score runs each transform of a level on its own. The application runs Auto: one run that chooses among all of a level's transforms. I scored Auto on the same 103 levels with the same work per run (`{"auto":true}`, work clock). The single-transform figures here are from the Result 8 run, which has few runs cut short, so they are a little higher than in Result 6.

| | Score |
|---|---:|
| Average single transform | 1.27 |
| Auto | 2.46 |
| Best single transform per level, chosen with hindsight | 4.06 |

Auto against the average transform: +94%, 95% interval +65% to +132%. Auto against the hindsight best: −39%, interval −46% to −32%.

**Runs that find nothing are mostly a single-transform effect.** 149 of the 585 single-transform runs found no board harder than the base. In the Result 6 run, where the count was 152, they divided as follows:

| What the run's candidates mostly were | Runs |
|---|---:|
| Unsolvable | 78 |
| Solved, but easier than the base | 42 |
| Timeouts | 15 |
| Fewer than ten candidates judged | 17 |

Some transform found nothing on 66 of the 103 levels. Auto found harder boards on 59 of those 66 and ends with nothing on 7. Only 3 levels fail on every transform. The hairtug pattern that Result 6 left open (many timeouts, nothing solved) is 15 runs, so a rule aimed at it has little to gain.

**Auto spends little on the transform that is best alone.** Auto scored more than 5% below the hindsight best on 73 levels, within 5% on 23 and above on 7. A level has a median of five transforms. The share of Auto's work that went to the one that scores best alone:

| Quartile | Share of work |
|---|---:|
| Lower | 5% |
| Median | 12% |
| Upper | 58% |

An even split over five would give 20%. The bandit's reward is one point for any board harder than the base and three more for beating a full shortlist's floor, per unit of work. A transform that produces many slightly harder boards can therefore outscore one that produces a few very hard ones. This is the same flaw as cause 1 of Result 6. [Result 9](#result-9-reward-rules-for-autos-choice-of-transform) tests three other rules.

Three of the 103 Auto runs hit the wall limit.

### Result 8: the lanes are a small share of the benchmark's work

Item 1 proposes sharing work between the primary search and the three lanes. To bound what that can gain, I added a measurement-only option (`freeLanes`) that leaves the lanes out of the work clock, as if they cost nothing, and reran the quick set against the unmodified generator. Both variants ran with the wall limit raised from 10× to 40×; 9 and 18 of 588 runs still hit it.

| | Current generator | Lanes not charged |
|---|---:|---:|
| Score | 1.27 | 1.35 |
| Harder boards per run | 79.5 | 109.3 |
| Candidates judged, all runs | 1.13 M | 1.33 M |

Score change: +6.3%, 95% interval +4.7% to +8.0%. 140 runs improved by more than 5% and none got worse. On the 565 pairs where neither run hit the wall limit the ratio is the same, 1.07.

The lanes are about 15% of charged states (17.7% more candidates fit in the same work). The gain is concentrated: 12 of 101 games gain more than 20% (midas, unclean residues, chaos wizard, kreiseln, icecrates among them) and 64 gain under 5%.

**What this says about item 1.** Sharing turn execution between lanes can raise the benchmark score by at most about 6%, and a real implementation would get part of that. The 34–51% lane shares in Result 1 came from a sample that ran all four lanes on every solved candidate. The generator runs them only on candidates whose primary count reaches the shortlist floor, and that gate already removes most of the lane work.

**What it does not say.** The work clock counts states. Each lane also builds a session, reloads the level and replays its solution, which cost time and no states, so the saving in seconds on the desktop could be larger than 6%. The [RB] figure (7.58 s of 10.43 s) is for eleven boards that passed the gate, not for a whole session. The desktop's eight producers each keep a private floor, so they run lanes on more boards than one shared floor would.

### Result 9: reward rules for Auto's choice of transform

I added an option (`rewardMode`) that changes what a transform and a step size earn from one step, and ran Auto on the quick set under three rules. Nothing else differs from the Result 7 run.

- **shortlist:** one point for a board that is harder than the base and raises the shortlist's total.
- **rank:** for such a board, points by the place it takes in the shortlist (8 for a new best, 1 for last place).
- **gain:** the rise in the shortlist's total effort, in units of the base's effort.

| Rule | Score | Against current Auto | Levels better / worse by 5% | Against hindsight best | Levels with nothing harder | Share of work on best-alone transform, median |
|---|---:|---:|---:|---:|---:|---:|
| Current | 2.46 | | | −39% | 7 | 12% |
| shortlist | 2.79 | +13% (4 to 26) | 34 / 15 | −31% | 6 | 22% |
| rank | 2.76 | +12% (2 to 24) | 35 / 18 | −32% | 6 | 15% |
| gain | 2.72 | +11% (0 to 22) | 34 / 26 | −33% | 5 | 44% |

Intervals are 95%, from resampling levels. On the 100 levels where no run in any variant hit the wall limit or hung, the three ratios are 1.14, 1.13 and 1.11. Two levels account for every cut-off run (CODEX LUBRICUS level 24, match three billiards level 5) plus one more in the current-Auto run.

The three rules cannot be told apart from each other on this run (rank against shortlist −1%, interval −7% to +5%). All three beat the current rule. The gain is largest where current Auto did worst: on the 19 levels where it scored under 1, the shortlist rule scored 1.5× it, and 1.05–1.09× on the rest.

**Second seed.** I reran the three rules with seed 12, this time with current Auto in the same batch.

| Rule | Seed 11 | Seed 12 | Both seeds | Levels better / worse by 5%, seed 12 | Levels better on both seeds / worse on both |
|---|---:|---:|---:|---:|---:|
| Current, score | 2.46 | 2.39 | | | |
| shortlist | 2.79, +13% | 2.56, +7% (1 to 14) | +10% (4 to 18) | 28 / 17 | 26 / 9 |
| rank | 2.76, +12% | 2.56, +7% (1 to 14) | +10% (3 to 17) | 29 / 18 | 24 / 11 |
| gain | 2.72, +11% | 2.74, +15% (7 to 24) | +12% (6 to 20) | 36 / 19 | 22 / 14 |

"Both seeds" averages each level's two ratios and resamples levels. All three rules beat the current one on each seed. They still cannot be told apart from each other: `gain` against `shortlist` is +2% over both seeds, interval −3% to +7%, and the order of the three reversed between seeds.

**Adopted: `gain`.** I made it the default because it has the best two-seed estimate and because its reward is the benchmark's own objective, the rise of the top-eight total. `shortlist` would be an equally defensible choice on this evidence. `gain` moves more levels in both directions (22 better on both seeds and 14 worse, against 26 and 9).

What changed, in the working tree and not committed:

- `src/js/mis/mis_generator.js`: in `step()`, a transform and a step size now earn the rise in the shortlist's total effort divided by the base's effort. The `rewardMode` option was not carried over.
- `desktop/mis/backend/tools/async-mis-generator.cjs`: the pinned hash of the generator source.

Checks:

- The adopted code reproduces the measured `rewardMode: 'gain'` runs exactly on 8 benchmark levels (shortlist, counts and per-transform statistics).
- With one transform and step sizes off, the rule has nothing to choose between. The benchmark's standard single-transform set confirms it: 576 of 576 comparable runs are identical to the earlier baseline, and the score stays 1.27. The other 12 runs hit the wall limit or hung in one of the two batches.
- All seven option sets of the desktop adapter still apply to the new source, and the default adapted generator matches the plain one over 1,500 steps on Sokoban (`tools/adapter_check.cjs`).
- `node src/tests/mis_core_node.js`: 29 passed. `node --test desktop/mis/files.test.cjs`: 2 passed.

Not checked: the desktop application was not rebuilt or run, and step sizes (`adaptive`) were off in every benchmark run, so the rule's effect on the choice of step size is unmeasured.

**Found on the way: transforms that are never tried.** Before the bandit scores anything, each transform is tried in turn until it has used 150 ms. On the work clock a step that draws a duplicate or no candidate costs nothing, so a transform that only produces those holds the turn for thousands of steps. On manic_ammo level 12 one wall transform took 4,955 steps to reach 150 ms and six transforms were never tried. Where each step is very expensive the run ends before the round is complete (cooperacing level 3, about 14 untried). This affects 3 or 4 of the 103 levels on each seed, under every rule. Charging a minimum per step, or capping the steps of the first round, would fix the first kind. It is not part of the adopted change.

**What it leaves.** Auto is still about 31% below the hindsight best. Part of that is not reachable: the hindsight figure takes the maximum of five noisy runs, and Auto must spend some work finding out which transform is good. With one seed I cannot say how much. The `gain` rule moves far more work onto the best-alone transform (median 44%) without scoring higher, so share of work on that transform is not the whole story either.

Files: `bench/quick-work-auto.json`, `bench/quick-work-ref-vs-free-lanes.json`, `bench/quick-work-auto-reward-rules.json`, `bench/quick-work-auto-reward-rules-seed12.json`, `bench/quick-work-adopted-single.json`, `bench/free-lanes-measurement.patch` and `bench/auto-reward-rules.patch` in `research/mis95-offline-dec06/`. `tools/auto_compare.cjs` produces the tables in Results 7 and 9, `tools/seeds_compare.cjs` the two-seed table and `tools/single_compare.cjs` the single-transform check.

## Opportunities

Each item names what the evidence is, what I expect, and the cheapest way to find out. Items 1–5 and 13 keep every score exactly as it is today. Item 8 has been withdrawn twice: its original content (count checks) after the offline tests, and its replacement (budget levels) after the prototype benchmark.

### 1. One explored state graph per candidate

**What.** Replace "four independent solves" with one assessment object that owns:

- an interned state table (state → small integer id), stored compactly once;
- memoised successors, `succ[id][action]` → id plus flags (changed, won, cancelled, restarted), filled on first use by running `turn()`;
- memoised heuristic values per id, one slot per heuristic.

The portfolio and the three lanes become graph walks over integer ids, each with its own frontier and its own closed bits, in its own expansion order. Their counts are unchanged because only turn execution is shared.

**Why it should beat the measured 1.78×.**

- The December cache still hashed a full-board string per lookup and kept the per-lane session reload, table allocation, heuristic-context construction and solution replay. An interned graph removes all of those.
- Recording outcome flags per edge extends coverage to games with `cancel`, `restart` and similar commands, which the cache refused. That includes Atlas.
- Lanes would stop keeping a full session snapshot per node.
- Deferring lanes and resuming them later becomes free, so the [RR] continuation costs nothing to build on top.

**Expected.** Between 1.8× (measured floor) and about 3.6× (lanes cost nothing) on assessments that run lanes **(estimate)**. On Atlas-like boards that is most of the 7.58 s.

**Two small exact additions while there:**

- Cap each later lane at the running minimum, not `primary + 6`. A lane that cannot beat the current minimum cannot change the score. My arithmetic on the eleven [RB] boards puts this near 10% of an assessment at best **(estimate)**.
- Validate one solution, the one that is returned.

**Benchmark ceiling: about 6%.** With the lanes left out of the work clock altogether, the benchmark score rises 6.3% (interval 4.7–8.0%); see [Result 8](#result-8-the-lanes-are-a-small-share-of-the-benchmarks-work). The estimate above applies to assessments that run lanes, and the gate keeps those to about 15% of states. The remaining case for this item is time the work clock does not count (session rebuilds, replays) and the desktop's private per-producer floors, and both need a timing measurement on the target PC.

**Offline evidence.** In the labelled sample, which ran the lanes on every solved candidate, the three lanes take 47–51% of all solver states on Atlas Shrank, 34–41% on IceCrates and 35% on Sokoban level 0, and 0–29% on the timeout-heavy bases ([Result 1](#result-1-where-the-states-go)). The generator's gate removes most of that.

**First test.** Fixed-work comparison on the 24-boards-per-game set from [H] plus the eleven Atlas boards, asserting identical lane counts, paths and effort.

### 2. Share state between producers, and move production off the main thread

Four independent changes, cheapest first.

- **One seen set per (base, transform set, revision)** across all owners. `mis_generator.js` already accepts a caller-owned `seen`; it needs a bound. This removes the 29–87% repeats before they reach a solver. The rejected "share finished scores" experiment was different: it shared results after the work, keyed by owner and options, and was judged on Sokoban where a repeat costs 2 ms.
- **One gate.** Use `max(authored effort, merged shortlist floor)` as `refineGate` for every context. In the shipped base-only mode, the only consumers of a score below that line are a bandit reward that asks "harder than base?" and nothing else. [RB] measured −72.5% on the boards this affects.
- **One baseline and one bandit per job.** Solve the base once. Start producers on different presets and pool their rewards.
- **Run generator contexts in worker threads or in the native helpers**, with batched messages. `native/src/generator/generation_rules.cpp` already implements `choose` and `option` rules natively for the standalone generator; I did not check it against the MIS transform language feature by feature. This is the fix if diagnosis 4 is right.

**First test.** Log main-process event-loop lag and per-context queue time during a Sokoban hybrid click. Then rerun the Dungeon Janitor CPU-only arm with a shared seen set.

### 3. Use the base's solution as context for the bandit

**Updated after the offline test.** The survey proposed replaying the base's solution on each candidate and sending survivors to the back of the queue. The replay costs a few dozen turns against thousands of states for an assessment. [Result 3](#result-3-replaying-the-bases-solution) shows the signal is real but that a fixed rule is wrong: survival means "same puzzle" on Atlas Shrank and Lunar Lockout, and "known to be solvable" on Sokoban, small IceCrates levels and Dungeon Janitor.

**What to build.** Record survival as a second attribute of each candidate, and let the existing bandit choose among (preset, survives) pairs by harder boards per unit of work. A surviving candidate also needs no solvability search: its solution is in hand.

**Expected.** 1.3–1.9× fewer states to a fourth harder board on five of the eleven non-trivial bases, nothing on Atlas level 6 with the simple two-class version. The level 6 data suggests the per-preset version would do better there (one preset produces only survivors and no harder board, for 20% of the states), and that is not yet simulated.

**Not built on this:** footprint-biased edits (weighting match sites by the cells the base solution touches). The mixed direction of the survival signal makes the same bias risky, so it should wait for the per-preset simulation.

### 4. Enumerate, then go deeper

- **Sample without replacement.** When the number of distinct children of a transform is small, enumerate them in a shuffled order. No seen set is needed, there are no repeats, and exhaustion is known exactly.
- **Escalate on exhaustion.** When the novelty rate falls, switch that job to elite parents automatically. The September benchmark shows elite parents are neutral for short runs and +13% at four times the run length, which is the regime where base-only sampling has run dry.
- **Keep the archive diverse.** Elite choice is uniform over the top 16 by effort. Selecting parents across a small grid of features (solution length, tiles changed, pieces) is the usual quality-diversity remedy for an archive collapsing onto one family.

**First test.** Work-clock benchmark at 4× and 16× budget, base-only versus escalate-on-exhaustion.

### 5. Turn GPU discovery into a falsifier

Keep the hardware path, invert the policy. When a job's threshold T (base effort or shortlist floor) exceeds the discovery cap:

- raise the discovery cap to about T;
- a board the GPU solves within the cap is very probably not harder: deprioritise it, or confirm cheaply with a native greedy lane capped at T;
- a board the GPU **cannot** solve within the cap goes to the CPU queue first.

Today the second class is dropped and the first is forwarded. The GPU's greedy heuristic is not the native lane's, so this is a ranking signal and not a proof, which is all triage needs.

A cap near 4,000 expansions needs far more than 4,096 nodes per slot. That is where the compact-key work earns its place: the measured 864 → 224 B keys are what make larger per-query capacity affordable.

**Updated.** The offline tests put this in a different light. A capped GPU search is a first budget level in the sense of item 8, and that is probably why CUDA helps on Dungeon Janitor. It would be simpler to give the CPU path the same first level and then see what the GPU still adds.

**First test.** From the Atlas L6 traces, check what share of the 2,700 unresolved boards per run were later assessed, and how many of the winners were among them.

### 6. Board-at-a-time rule matching

**What.** The engine already keeps, per object, a bitset of the cells that hold it, and uses it only to pick anchors. Extend that into set algebra over whole boards:

```
cells matching pattern cell i   P_i = AND(required objects) & OR-groups & ~forbidden & movement planes
placements of a k-cell row      M   = P_0 & shift(P_1, -d) & shift(P_2, -2d) & ...    (edge masks stop wraparound)
```

`M` is every placement of the row at once, in a handful of word operations that do not depend on board size. Almost always `M` is empty and the rule is finished. When it is not, the set bits are visited in scan order and each replacement is applied with the existing re-check, so PuzzleScript's sequential semantics are untouched. Ellipsis rows can use ray-fill operations, or stay scalar.

It needs movement planes (per layer and direction) kept incrementally, as the object bitsets already are.

**Why this is the machine-level direction that fits.**

- It moves interpretive overhead from per cell to per rule row. Runtime-edited games rule out ahead-of-time code generation, and this gets much of its benefit anyway.
- A 512-cell board is eight 64-bit words: one AVX-512 register on the 7800X3D, two AVX2 registers elsewhere, four WebAssembly `v128`. The earlier `-msimd128` test was 5% slower because the code it was applied to was scalar in shape.
- On the GPU it would replace "one thread works, 31 help with predicates" with branch-poor straight-line code, so a lane could be one thread and the same card could run 32 times as many lanes.

**Expected.** Unknown. Turn execution, matching and mask upkeep are the largest block in the published profiles, but I have no current breakdown fine enough to promise a factor.

**First test.** Prototype the match-set computation for the three hottest rules of one game behind a flag, verify against the existing matcher, and measure microseconds per generated state.

### 7. Smaller exact wins in the engine

All read directly from the code; none changes a score.

| Item | Where | Note |
|---|---|---|
| RC4 state hashed, compared and copied per state in games with no random rules | `main.cpp` `persistentLevelStateKey`; GPU key words 8–71 | 258 bytes per state, against a 400-byte (32-bit words) or 800-byte (64-bit) board at 10×10 with one mask word |
| Hash recomputed from scratch per child | same | `retargetSessionBoard` already diffs the cells; an incremental hash falls out of that pass |
| Static objects in every key and compare | same | The static-object analysis already exists and feeds only the heuristic |
| Lane nodes carry full session snapshots | `difficulty.cpp` uses default options | `misw_solve` already opts into compact storage |
| BFS uses a binary heap | `main.cpp` | A FIFO suffices |
| WebAssembly build sets no pattern-match kernel | `native/wasm/build_mis_wasm.sh` | CMake defaults to `anchor-cache`; the script defaults to kernel 0 |
| Desktop helper built without LTO or profile guidance | `desktop/mis/backend/README.md` | Branchy interpreters usually respond to both |
| GPU keys carry movements and the restart board | `core.cuh` `capture_key` | Constant between turns for the game class the scorer admits |
| GPU re-hashes and probes no-op moves | `production-search.cuh` | The interpreter's modified flag is not consulted; no-ops are 38% of steps in the JS profile |

One item to **verify**, not a claim of a bug: in the production BFS path, sibling node ids are assigned by a compare-and-swap race on the query's node count, and I found no code that enforces action order among the five siblings. The header comment says order within a depth is unspecified, while the backend README says native ordering and counts are preserved, and the scoring tests pass. It is worth an explicit adversarial test.

### 8. Budget in levels

**Not supported by the benchmark.** The prototype scored 27% lower than the current generator ([Result 6](#result-6-the-budget-level-prototype-scores-worse)). The text below is the proposal as it stood after the offline tests, kept for the record.

**Withdrawn.** The survey proposed count-based unsolvability checks from the unused session certificate. [Result 4](#result-4-count-checks-do-not-find-unsolvable-boards): they catch 5 of about 3,600. The `opts.facts` hook still has no consumer worth building.

**What the data says instead.** Candidates that hit the budget without an answer take 54–100% of solver states on bases from four of the six games ([Result 1](#result-1-where-the-states-go)). Each one costs the whole budget, and the budget is 7–20× the base's solve time with a 200 ms floor and a cap of at least 1 s.

**What to build.**

- Cap the primary search in levels, starting near 1.5× the base's own primary count and doubling up to today's budget.
- Treat "raise a waiting candidate to level i" as an arm, alongside "draw a new candidate", and choose by harder boards per unit of work. The generator already does this for presets.
- Keep the parked search so a raise continues it. Today a parked timeout restarts from scratch, and only when the budget has grown.
- Count the budget in states, not milliseconds. That also removes the floor, and makes the run deterministic.

**Expected** ([Result 2](#result-2-budget-in-levels)). 1.1× to 12× fewer states to a fourth harder board on the six timeout-heavy bases, and no loss on the others when searches resume. With restarts in place of resumes, up to 1.6× worse on bases that did not need levels, so the resumable search matters.

**This probably explains Dungeon Janitor.** A 512-expansion GPU discovery pass is a crude first level. The CPU path has none.

**First test.** Work-clock benchmark of the level bandit against the current budget rule on the 103-level quick set, then the six authored games on hardware. **Done for the quick set: −27%.** The hardware runs are not worth doing on this version.

### 9. If the GPU keeps an exact lane

I would not invest here first: with item 1, the BFS lane on the CPU becomes cheap, and the measurements say it was never the bottleneck. If it is kept:

- **Level-synchronous BFS with deterministic ids.** Expand a whole depth level per wave, then assign child ids by sorting on (parent index, action) and compacting. `E_BFS` only requires that parents are counted in FIFO order and the first winning parent is identified, which a sorted commit preserves. That lifts the one-parent limit without giving up exact counts.
- **Compact keys** (item 7) and a larger per-query capacity.
- **Bulk exhaustive enumeration of small state spaces** is the workload a GPU does well and the CPU pipeline does not need to order. It gives exact solvability, shortest length, state count and dead-end share for thousands of small candidates at once, which is also raw material for item 11.

### 10. Transfer transitions between siblings (research)

Candidates differ from the base in two to eight cells, yet each is searched as if nothing were known. The study measured exact (state, action) reuse across candidates at 0–16%, which is expected: the key includes the edited cells.

The stronger form: a base transition s → s′ remains valid in a child when no rule placement that covers an edited cell matches, or stops matching, at any point in that turn. Checking only the placements that cover the edit is far cheaper than a full turn. For games with local rules, most of the base's explored graph would carry over, and assessing a sibling becomes "walk the base graph, re-derive the edges near the edit". This is incremental search in the sense of Lifelong Planning A*, applied to board edits.

It is hard to get right with rule-group loops, movement resolution, late rules and `again`.

**First test.** Instrument the interpreter to record, per turn, the cells whose contents were read. Over a base graph, count the turns whose read set avoids a random two-to-eight-cell edit. A high share on Sokoban-like games and a low one on gravity games would say where it is worth building.

### 11. Difficulty rating

**Separate the rating from the solver.** Define the score by a frozen, deterministic reference procedure with a version number: fixed lane definitions, fixed tie-breaks, state budgets and no timing decisions. Run it over the graph from item 1. The production solver is then free to use anything that proves solvability faster (pruning, macro moves, the GPU) without moving a score. Scores become cacheable across runs and machines, and benchmark changes stop being confounded by rating drift.

**Make production deterministic now.** Independently of the above, pass `deterministic` and state budgets in the product as the work-clock benchmark already does.

**Find out what the number measures.** There is no human data in the repository. Published work on Sokoban-like puzzles (I recall Jarušek and Pelánek's Sokoban studies and van Kreveld, Löffler and Mutser's difficulty estimation; cited from memory, check before relying on them) found solution length a weak predictor and counter-intuitive moves a strong one. The min-over-lanes effort is a reasonable proxy for that, because it is small exactly when a greedy heuristic is not misled. Features that the shared graph yields at no extra search cost would let that be tested and refined:

- shortest solution length, and how many distinct shortest solutions exist;
- the number of solution moves that increase the heuristic;
- the share of successors along the solution that are dead ends;
- the size of the explored region relative to the solution.

**Use a cheap predictor for ordering.** Each session produces hundreds to thousands of labelled examples (edit → effort, unsolvable, timeout). A small per-session model over replay survival, start heuristic and edit location could rank the queue. The offline sample already supplies such a data set, and its first lesson is that the strongest single feature, replay survival, changes sign between games and presets, so any model has to be fitted per session.

**Decide whether open space should count.** [Result 5](#result-5-the-score-rewards-open-space): removing walls raises the score while the same solution still works. If that is not what a designer means by harder, the rating could discount candidates on which the base's solution survives, or report the two cases separately.

### 12. Measurement

- **Evaluate policy changes under the work clock** with a per-game cost model, and take only the survivors to hardware. Gate, dedupe, ordering and parent policies are all decidable this way.
- **State the detectable effect before a hardware run.** With the measured noise, six seeds cannot resolve a 10% change.
- **Mine recorded outcomes first.** The labelled sample in [research/mis95-offline-dec06](../research/mis95-offline-dec06/README.md) can replay any ordering or budget policy in seconds. Items 3 and 8 were tested that way; the per-preset version of item 3 and the GPU-as-first-level reading of item 5 can be too.

### 13. Auto's choice between transforms

**Done in the working tree on 7 December, not committed.** In `step()` of `mis_generator.js`, a transform and a step size now earn the rise in the shortlist's total effort, in base efforts. Before, they earned a point for any board harder than the base, plus three for beating a full shortlist's floor.

**Evidence.** [Result 9](#result-9-reward-rules-for-autos-choice-of-transform): +12% over two seeds on the quick set, interval 6–20%. Two simpler rules score +10% and are not separable from it.

**Next questions, in order.**

- Fix the first round so that no transform goes untried (Result 9, "Found on the way"). It costs 3 or 4 levels in 103.
- Measure the rule with step sizes on. The benchmark runs with them off.
- The remaining gap to the hindsight best is about 31%. Try giving each transform a fixed first share of the run before the bandit takes over, and measure how much of the gap is the cost of finding out.
- The eight desktop producers each run their own bandit. One shared set of transform statistics would let all of them use what any one has learned (item 2).
- Confirm on the target PC that the desktop pipeline's yield does not fall. The benchmark counts solver states, not seconds.

## Suggested order of work

Reordered after the offline tests and the benchmark runs. Budget in levels (item 8) was first and is removed. The state graph (item 1) was second and is now seventh.

1. **Auto's reward rule** (item 13). Done in the working tree. What remains is the first-round fix and a run on the target PC.
2. **Shared seen set, shared gate, single baseline, shared transform statistics** (item 2): small changes in the coordinator.
3. **Deterministic budgets and a versioned rating** (item 11), so that everything after is measurable. In the benchmark, replace the wall-time limit on work-clock runs with a state limit; it cut short a fifth of runs under load.
4. **Survival as bandit context** (item 3), scored on the work-clock benchmark, not by states to the fourth harder board.
5. **Enumerate and escalate** (item 4).
6. **Generator off the main thread** (item 2, last part), if the event-loop measurement confirms diagnosis 4.
7. **Candidate state graph** (item 1), only if a timing measurement on the target PC shows the lanes cost much more in seconds than the 15% they cost in states.
8. **Board-at-a-time matching prototype** (item 6).
9. **GPU falsifier policy** (item 5). Result 6 weakens the case: a low first cap did not help the CPU path on the benchmark, so test this on Dungeon Janitor before building it. Exact-lane GPU work (item 9) only after that.
10. **Sibling transfer probe** (item 10).

## Not verified

- The survey sections quote the studies' own fixed-work and live numbers. I ran no hardware benchmark.
- The offline tests count solver states in the WebAssembly solver with a budget of my choosing (10× the base's primary count, at least 2,000 states). The product budgets in milliseconds, so the shares in Result 1 are indicative for the product, not measured on it.
- The prototype benchmark is the quick set on the work clock, one seed. It measures solver states, not time, and says nothing about the desktop pipeline, where the option cannot run until the async adapter is updated.
- Results 7 and 8 are one seed on the quick set, on the work clock. Result 9 is two seeds on the quick set, not the full set. Its seed-11 variants ran in a separate batch from the current-Auto run they are compared with; the work clock makes runs repeatable except where the wall limit cuts in, and the comparison on the 100 unaffected levels gives the same answer. The seed-12 runs shared a batch.
- The adopted reward rule was measured on the benchmark only. I did not rebuild or run the desktop application with it, and ran no hardware benchmark. Its effect in seconds on the target PC is unknown.
- The benchmark runs with step sizes off, so the adopted rule's effect on the choice of step size is unmeasured.
- The `freeLanes` option exists only as a patch and was not run through the desktop pipeline.
- The eight traced cases in Result 6 were chosen from the best and worst games in the benchmark, not at random.
- One seed per base, 800 candidates (650 on Atlas level 6). The simulations shuffle order 200 times but do not resample candidates.
- The level and class simulations see all candidates up front and ignore memory limits on parked searches.
- The Dungeon Janitor budget-floor explanation is an inference from three figures (693 of 800 unresolved at 2,000 states, the 200 ms floor in the generator, the 232 ms measured round trip), not a measurement of the product.
- The December result files were read directly for [H], [RB], [RR], [AC] and [AG]. The two long logs ([W], [S]) and the checkpoint file were digested by a delegated reader; I spot-checked the sustained-yield and GPU power figures against [W].
- The CUDA sources and the native solver were surveyed by delegated readers. I checked these points in the code myself: one parent per query for `parallel-bfs`; the key layout; the from-scratch hash including RNG bytes; per-solve replay validation; default full node storage for lanes; the generator loop; the assessment sequence.
- Estimates marked as such are my arithmetic on published tables, not measurements.
- Diagnosis 4 is a hypothesis with supporting figures, not an established cause.
