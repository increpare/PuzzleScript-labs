'use strict';

// MIS95 - candidate generation loop.
//
// Shared by the Web Worker and the Node profiler (src/tests/mis_generator_profile_node.js)
// so both run the same code. Mirrors the MIS app's curator: sample a
// transformed board, prove it solvable within a time budget, refine its
// difficulty only if it could make the shortlist, and grow the budget toward
// the difficulty frontier. Timeouts are parked and retried once the budget has
// grown past the one they failed at.
//
// Every phase is timed (performance.now is cheap in JS) so profiles can split
// a worker's time into transform / dedupe / primary solves by outcome /
// refinement.
//
// Work clock (opts.workClock): budgets and the step-size bandit count solver
// states instead of milliseconds (at a nominal WORK_STATES_PER_MS), and the
// solver makes no timing-based decisions, so a run depends only on its inputs
// and seed. work() reports the ms-equivalent spent. For benchmarking changes to
// the loop's choices without timing noise (src/tests/mis_generator_bench_node.js).

const MISGenerator = (function () {

	const now = typeof performance !== 'undefined' ? function () { return performance.now(); } : Date.now;
	const WORK_STATES_PER_MS = 50;
	const WORK_TIME_LIMIT_MS = 120000; // safety net only: states budgets bind first
	const WORK_PER_SAMPLE = 1; // states charged per sampled board (transform + dedupe)
	// Adaptive step sizes scale `choose` counts by these factors. The session
	// certificate (mis_transform_analysis.js) bounds counts by the largest.
	const CHOOSE_SCALES = [0.125, 0.25, 0.5, 1, 2];
	const MAX_CHOOSE_SCALE = Math.max.apply(null, CHOOSE_SCALES);

	function create(opts) {
		const model = opts.model, backend = opts.backend, C = MISCore;
		const base = opts.base;
		const frozen = opts.frozen || null;
		const program = opts.program;
		const rng = C.makeRng(opts.seed >>> 0);
		const baseKey = C.cellsKey(base.cells);
		const seen = opts.seen || new Set();
		// Bound private dedupe for unattended sessions. A caller-owned set may
		// be shared across workers or inspected by a profiler: never evict it.
		const maxSeen = opts.seen ? Infinity : (Number.isFinite(opts.maxSeen) ? Math.max(1, Math.floor(opts.maxSeen)) : Math.max(32, Math.min(20000, Math.floor(4194304 / Math.max(16, base.cells.byteLength)))));
		seen.add(baseKey);
		function remember(key) {
			seen.add(key);
			while (seen.size > maxSeen) seen.delete(seen.values().next().value);
		}
		const keepCount = opts.keep || 8;
		// Solver budget per candidate: doubles on timeouts until something
		// solves, then follows 7x the admitted candidates' solve time. Relative to
		// the seed level (seedPrimaryMs: its own primary solve time; under the work
		// clock, its states / WORK_STATES_PER_MS) it starts at 7x that and is
		// capped at 20x (at least 1 s, at most 5 s). Without the seed's time (or
		// with seedBudget: false) it starts at 200 ms with a 5 s cap. The seed
		// cap stops slow candidates eating the budget: the benchmark score rose
		// 9.5% (the shortlist fills up), though on the slowest levels the levels
		// found are ~7% less hard (docs/benchmarks/2026-09-27-mis-generator-bench.md).
		const basePrimaryMs = opts.seedBudget !== false && opts.seedPrimaryMs > 0 ? opts.seedPrimaryMs : 0;
		const maxBudget = basePrimaryMs
			? Math.min(opts.maxBudgetMs || 5000, Math.max(1000, Math.round(basePrimaryMs * 20)))
			: opts.maxBudgetMs || 5000;
		// States a BFS may spend proving a shortlisted candidate's shortest solution.
		const optimalCap = opts.optimalCap !== undefined ? opts.optimalCap : 20000;
		// Shortest-length proofs: 'lazy' (default) leaves them to whoever shows
		// the candidate (the app proves the cards on screen); 'eager' proves every
		// admitted candidate here. They only set the displayed move count, never
		// which candidates are kept, and took ~20% of generation time.
		const eagerProofs = opts.proofs === 'eager';
		// Parents: 'seed' (default) applies the written transform once to the
		// starting board. Explicit 'elite' mode transforms one of the best boards found so
		// far, or the base level with probability seedShare, so difficulty can
		// build up over several steps; 'seed' transforms the base every time.
		// Benchmark at 4x the usual run time: +13.1% [+6.2, +21.2], best level
		// +9%, shortlist ~1 tile further from the base (neutral on 3-15 s runs).
		const eliteParents = opts.parents === 'elite';
		const seedShare = opts.seedShare !== undefined ? opts.seedShare : 0.7;
		const eliteSize = opts.eliteSize || 16;
		const elite = []; // { effort, board }, hardest first
		// Optional sharding: only assess boards whose hash lands on this worker,
		// so parallel workers never solve the same board twice.
		const shard = opts.shard || null; // { index, count }
		const topEfforts = [];
		const parked = [];
		// A parked timeout is retried once the budget exceeds the one it timed out
		// at by this factor (1, the default: any growth at all). 2 found ~10% more
		// harder-than-base levels but no better shortlist in the same time.
		const retryGrowth = opts.retryGrowth || 1;

		// Adaptive mutation strength. How many changes a transform makes per
		// sample decides most of the useful yield (big steps are mostly
		// unsolvable, tiny ones run out of distinct boards), and the best size
		// differs per level and transform. Each arm scales every `choose`
		// count; a UCB bandit spends time on the arm that raises the shortlist
		// fastest per second of work.
		//
		// Several transforms (opts.programs: [{ id, program }], the app's Auto
		// mode): the same bandit first picks the transform, then that
		// transform's step size, so time goes to whichever transform is raising
		// the shortlist fastest on this level.
		const baseEffort = opts.baseEffort || 0;
		const groups = (opts.programs || [{ id: 'transform', program: program }]).map(function (entry) {
			const arms = [];
			const hasChoose = entry.program.statements.some(function (st) { return !!st.choose; });
			// Scaling changes the written choose counts, so require explicit opt-in.
			const scales = opts.adaptive === true && hasChoose ? CHOOSE_SCALES : [1];
			scales.forEach(function (scale) {
				arms.push({ scale: scale, program: scaleProgram(entry.program, scale), ms: 0, reward: 0, pulls: 0 });
			});
			// Start at the transform as written.
			return { id: entry.id, arms: arms, armIndex: arms.length > 1 ? 3 : 0, ms: 0, reward: 0, pulls: 0 };
		});
		let groupIndex = 0;
		let budget = Math.min(maxBudget, Math.max(opts.initialBudgetMs || 200, Math.round(basePrimaryMs * 7)));
		let streak = 0;
		const legacy = opts.pipeline === 'legacy';
		const workClock = !!opts.workClock;
		if (workClock && legacy) throw new Error('workClock needs the lazy pipeline');
		let workStates = 0;
		// Solver states an assessment spent: the primary, plus each refinement
		// lane (capped at primary + 6; a lane that gave up reports no count).
		function assessStates(r) {
			let n = r.expanded || 0;
			if (r.refined) {
				['greedy', 'astar', 'bfs'].forEach(function (k) { n += r.lanes && r.lanes[k] >= 0 ? r.lanes[k] : (r.expanded || 0) + 6; });
			}
			return n;
		}

		const stats = { generated: 0, duplicates: 0, unchanged: 0, otherShard: 0, solved: 0, unsolvable: 0, timeout: 0, offGoal: 0, budgetMs: budget,
			gateChecked: 0, gatePassed: 0, gateFailed: 0 };
		// Session gate (mis_transform_analysis.js): { facts, check(board) }.
		// Facts the session's certificate proves for every candidate reach the
		// solver (assess/solve opts.facts) only for boards that pass the check.
		// A failure means the certificate was wrong: withdraw it for the rest
		// of the session.
		let gate = opts.gate || null;
		const boardFacts = new WeakMap();
		function checkGate(board) {
			if (!gate) return;
			stats.gateChecked++;
			if (gate.check(board)) { stats.gatePassed++; boardFacts.set(board, gate.facts); }
			else { stats.gateFailed++; gate = null; }
		}
		function factsFor(board) {
			return gate ? boardFacts.get(board) : undefined;
		}
		// Optional filter (the app's rule goals): solved candidates it rejects
		// never reach the shortlist or the caller.
		const accept = opts.accept || null;
		// Profile: milliseconds and counts per phase.
		const prof = {
			transformMs: 0, keyMs: 0, primarySolvedMs: 0, primaryUnsolvableMs: 0, primaryTimeoutMs: 0,
			refineMs: 0, refines: 0, refineAdmitted: 0, proofMs: 0, proofs: 0, samples: 0,
			primaryExpandedSolved: 0, primaryExpandedUnsolvable: 0, primaryExpandedTimeout: 0,
		};

		function scaleProgram(prog, scale) {
			if (scale === 1) return prog;
			return {
				errors: prog.errors,
				statements: prog.statements.map(function (st) {
					if (!st.choose) return st;
					const lo = Math.max(1, Math.round(st.choose[0] * scale));
					const hi = Math.max(lo, Math.round(st.choose[1] * scale));
					return Object.assign({}, st, { choose: [lo, hi] });
				}),
			};
		}

		function pickArm(arms) {
			if (arms.length === 1) return 0;
			let totalMs = 0;
			arms.forEach(function (a) { totalMs += a.ms; });
			// Round-robin until every arm has had a little time.
			for (let i = 0; i < arms.length; i++) if (arms[i].ms < 150) return i;
			let best = 0, bestScore = -Infinity;
			for (let i = 0; i < arms.length; i++) {
				const a = arms[i];
				const rate = (a.reward + 0.5) / (a.ms / 1000 + 0.5);
				const bonus = Math.sqrt(2 * Math.log(totalMs / 1000 + 1) / (a.ms / 1000 + 0.05));
				const score = rate * (1 + bonus);
				if (score > bestScore) { bestScore = score; best = i; }
			}
			return best;
		}

		// Shortlist efforts, plus how many tiles each differs from the base.
		const topInfo = [];
		function admit(effort, board) {
			topEfforts.push(effort);
			topEfforts.sort(function (a, b) { return b - a; });
			if (topEfforts.length > keepCount) topEfforts.length = keepCount;
			topInfo.push({ effort: effort, drift: C.boardDiffCount(base, board, model.stride) });
			topInfo.sort(function (a, b) { return b.effort - a.effort; });
			if (topInfo.length > keepCount) topInfo.length = keepCount;
		}

		function addElite(effort, board) {
			if (elite.length >= eliteSize && effort <= elite[elite.length - 1].effort) return;
			elite.push({ effort: effort, board: board });
			elite.sort(function (a, b) { return b.effort - a.effort; });
			if (elite.length > eliteSize) elite.length = eliteSize;
		}

		function pickParent() {
			if (!eliteParents || !elite.length || rng() < seedShare) return base;
			return elite[Math.floor(rng() * elite.length)].board;
		}

		function shardOf(key) {
			return C.hashString(key) % shard.count;
		}

		// One unit of work. Returns a solved candidate {board, result} or null.
		function step() {
			const t0 = now(), w0 = workStates;
			let sumBefore = 0;
			topEfforts.forEach(function (x) { sumBefore += x; });
			const group = groups[groupIndex];
			const arm = group.arms[group.armIndex];
			const found = stepWith(arm.program);
			const spent = workClock ? (workStates - w0) / WORK_STATES_PER_MS : now() - t0;
			// A step earns what it adds to the shortlist: the rise in its total
			// effort, in base efforts. Counting harder boards instead favoured
			// transforms that make many slightly harder ones (generator bench:
			// docs/2026-12-06-mis95-generation-search-survey.md, Result 9).
			let reward = 0;
			if (found) {
				let sumAfter = 0;
				topEfforts.forEach(function (x) { sumAfter += x; });
				reward = Math.max(0, sumAfter - sumBefore) / Math.max(1, baseEffort);
			}
			[arm, group].forEach(function (a) { a.ms += spent; a.pulls++; a.reward += reward; });
			group.armIndex = pickArm(group.arms);
			groupIndex = pickArm(groups);
			return found;
		}

		function stepWith(program) {
			let board = null, retried = false;
			for (let i = 0; i < parked.length; i++) {
				if (parked[i].budget * retryGrowth < budget || (retryGrowth > 1 && budget >= maxBudget && parked[i].budget < budget)) { board = parked[i].board; parked.splice(i, 1); retried = true; break; }
			}
			if (!board) {
				prof.samples++;
				workStates += WORK_PER_SAMPLE;
				let t = now();
				board = C.runTransform(model, program, pickParent(), frozen, rng);
				prof.transformMs += now() - t;
				t = now();
				const key = C.cellsKey(board.cells);
				let skip = null;
				if (key === baseKey) skip = 'unchanged';
				else if (seen.has(key)) skip = 'duplicates';
				else {
					remember(key);
					if (shard && shardOf(key) !== shard.index) skip = 'otherShard';
				}
				prof.keyMs += now() - t;
				if (skip) { stats[skip]++; streak++; return null; }
				stats.generated++;
				checkGate(board);
			}
			streak = 0;
			return legacy ? assessLegacy(board, retried) : assessLazy(board, retried);
		}

		function floor() {
			return topEfforts.length < keepCount ? 0 : topEfforts[topEfforts.length - 1];
		}

		function recordUnsolved(primary, primaryMs, board, retried) {
			if (primary.status === 'unsolvable') {
				prof.primaryUnsolvableMs += primaryMs;
				prof.primaryExpandedUnsolvable += primary.expanded || 0;
				stats.unsolvable++;
				if (retried) stats.timeout--;
			} else {
				prof.primaryTimeoutMs += primaryMs;
				if (!retried) stats.timeout++;
				if (parked.length < 32) parked.push({ board: board, budget: budget });
				if (!topEfforts.length) budget = Math.min(maxBudget, budget * 2);
			}
			return null;
		}

		// One assessment per candidate: primary search, then the refinement
		// lanes only when the primary count could reach the shortlist floor
		// (it bounds the final min from above). Shortest-length BFS proof only
		// for admitted candidates. Budget follows the primary's time, as in MIS.
		function assessLazy(board, retried) {
			let t = now();
			const shortlistFloor = floor();
			const r = workClock
				? backend.assess(board, { timeMs: WORK_TIME_LIMIT_MS, primaryMaxExpanded: Math.round(budget * WORK_STATES_PER_MS), deterministic: true,
					maxExpanded: 400000, refineGate: shortlistFloor, refineTimeMs: WORK_TIME_LIMIT_MS, facts: factsFor(board) })
				: backend.assess(board, { timeMs: budget, maxExpanded: 400000, refineGate: shortlistFloor, refineTimeMs: Math.max(budget, 1500), facts: factsFor(board) });
			const ms = now() - t;
			const states = assessStates(r);
			workStates += states;
			if (r.status !== 'solved') return recordUnsolved(r, ms, board, retried);
			stats.solved++;
			if (retried) stats.timeout--;
			if (accept && !accept(board, r)) { stats.offGoal++; return null; }
			if (r.refined) { prof.refineMs += ms; prof.refines++; } else prof.primarySolvedMs += ms;
			prof.primaryExpandedSolved += r.expanded || 0;
			if (eliteParents) addElite(r.effort, board);
			if (r.effort >= shortlistFloor || topEfforts.length < keepCount) {
				admit(r.effort, board);
				prof.refineAdmitted++;
				const primaryCost = workClock ? (r.expanded || 0) / WORK_STATES_PER_MS : (r.primaryMs || r.ms || ms);
				budget = Math.min(maxBudget, Math.max(budget, Math.round(primaryCost * 7), 200));
				if (eagerProofs && !r.optimal && optimalCap > 0 && backend.solve) {
					t = now();
					const bfs = workClock
						? backend.solve(board, { strategy: 'bfs', maxExpanded: optimalCap, timeMs: WORK_TIME_LIMIT_MS, deterministic: true, facts: factsFor(board) })
						: backend.solve(board, { strategy: 'bfs', maxExpanded: optimalCap, timeMs: Math.max(budget, 1500), facts: factsFor(board) });
					workStates += bfs.expanded || 0;
					prof.proofMs += now() - t;
					prof.proofs++;
					if (bfs.status === 'solved') { r.solution = bfs.solution; r.length = bfs.solution.length; r.optimal = true; }
				}
			}
			return { board: board, result: r };
		}

		// The original loop: a separate full re-assessment (primary again,
		// lanes, BFS proof) for every candidate that might place.
		function assessLegacy(board, retried) {
			let t = now();
			const primary = backend.assess(board, { timeMs: budget, maxExpanded: 400000, refine: false, facts: factsFor(board) });
			const primaryMs = now() - t;
			if (primary.status !== 'solved') return recordUnsolved(primary, primaryMs, board, retried);
			prof.primarySolvedMs += primaryMs;
			prof.primaryExpandedSolved += primary.expanded || 0;
			stats.solved++;
			if (retried) stats.timeout--;
			if (accept && !accept(board, primary)) { stats.offGoal++; return null; }
			const couldPlace = topEfforts.length < keepCount || primary.effort >= floor();
			let result = primary;
			if (couldPlace) {
				t = now();
				result = backend.assess(board, { timeMs: Math.max(budget, 1500), maxExpanded: 400000, bfsFloor: optimalCap, facts: factsFor(board) });
				prof.refineMs += now() - t;
				prof.refines++;
				if (result.status !== 'solved') result = primary;
			}
			if (couldPlace && (topEfforts.length < keepCount || result.effort >= floor())) {
				admit(result.effort, board);
				prof.refineAdmitted++;
				budget = Math.min(maxBudget, Math.max(budget, Math.round((result.ms || primaryMs) * 7), 200));
			}
			return { board: board, result: result };
		}

		return {
			step: step,
			stats: function () { stats.budgetMs = budget; return stats; },
			profile: function () { return prof; },
			// Work clock: ms-equivalent of the solver states spent so far.
			work: function () { return workStates / WORK_STATES_PER_MS; },
			exhausted: function () { return streak > 3000; },
			best: function () { return topEfforts.slice(); },
			// Mean number of tiles the shortlist differs from the base level.
			drift: function () { return topInfo.length ? topInfo.reduce(function (t, x) { return t + x.drift; }, 0) / topInfo.length : 0; },
			// Step-size arms, summed over transforms.
			arms: function () {
				return groups[0].arms.map(function (a0, i) {
					const out = { scale: a0.scale, ms: 0, reward: 0, pulls: 0 };
					groups.forEach(function (g) { const a = g.arms[i] || g.arms[0]; if (a.scale !== a0.scale) return; out.ms += a.ms; out.reward += a.reward; out.pulls += a.pulls; });
					out.ms = Math.round(out.ms);
					return out;
				});
			},
			// Per transform (several only in Auto mode).
			transforms: function () { return groups.map(function (g) { return { id: g.id, ms: Math.round(g.ms), reward: g.reward, pulls: g.pulls }; }); },
		};
	}

	return { create: create, WORK_STATES_PER_MS: WORK_STATES_PER_MS, MAX_CHOOSE_SCALE: MAX_CHOOSE_SCALE };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MISGenerator;
