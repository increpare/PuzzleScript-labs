'use strict';

// Compare the saved routes under the original rules. This is a ranking
// preference, never an assertion about other solutions or human difficulty.
const MISSolutionRank = (function () {
	const MAX_CARDS = 24;
	// Each row is verified up to its first win. A longer input sequence
	// beginning with that winning prefix also wins the shorter one's board.
	function sharedPrefix(a, b) {
		return a.path.startsWith(b.path) || b.path.startsWith(a.path);
	}

	// Search the still-possible sets in rank order, up to four picks.
	function bestSet(conflicts, limit) {
		let best = [];
		function visit(chosen, start) {
			if (chosen.length > best.length) best = chosen;
			for (let i = start; i < conflicts.length; i++) {
				if (best.length === limit || chosen.length + conflicts.length - i <= best.length) return;
				if (chosen.every(j => !conflicts[i][j])) visit(chosen.concat(i), i + 1);
			}
		}
		visit([], 0);
		return best;
	}

	function choose(rows, validate, different, repeats) {
		if (rows.length > MAX_CARDS) throw new RangeError('Too many finalists');
		const conflicts = rows.map((row, i) => rows.slice(0, i).map(other => {
			// A small board distance alone is no evidence of route overlap.
			if (!sharedPrefix(row, other)) return !different(row.board, other.board);
			if (repeats) repeats.add(row.index);
			return true;
		}));
		// Defer expensive cross-replays until a pair could reach the front.
		// A conflict removes an edge permanently. Reconsider earlier choices
		// so a high-ranked outlier cannot prevent a larger compatible set.
		const checked = new Set();
		for (;;) {
			const indices = bestSet(conflicts, 4);
			let retry = false;
			outer: for (let i = 1; i < indices.length; i++) for (let j = 0; j < i; j++) {
				const a = indices[i], b = indices[j], key = MAX_CARDS * a + b;
				if (checked.has(key)) continue;
				const first = validate(rows[a], rows[b]);
				const conflict = first === false ? validate(rows[b], rows[a]) : first;
				if (conflict !== false) {
					if (repeats && conflict === true) repeats.add(rows[a].index);
					conflicts[a][b] = true;
					retry = true;
					break outer;
				}
				checked.add(key);
			}
			if (!retry) return indices;
		}
	}

	// An exact sequence of changes can survive a change of scenery. Compare
	// the words removed and added at each location, not input directions.
	// Any run covering at least 3/4 of the shorter route includes its middle
	// step. Only try alignments at that step, and stop at the threshold.
	function overlaps(a, b) {
		if (a.length > b.length) return overlaps(b, a);
		const need = Math.max(4, Math.ceil(3 * a.length / 4));
		if (a.length < need) return false;
		const mid = a.length >> 1;
		for (let j = 0; j < b.length; j++) {
			if (a[mid] !== b[j]) continue;
			let left = 0, right = 1;
			while (left < mid && left < j && a[mid - left - 1] === b[j - left - 1]) left++;
			while (left + right < need && mid + right < a.length && j + right < b.length &&
				a[mid + right] === b[j + right]) right++;
			if (left + right >= need) return true;
		}
		return false;
	}

	// Validate and observe in one pass. Only the previous board is needed.
	// Count changes after AGAIN settles. Waiting cannot inflate the overlap.
	function trace(model, core, board, solution, start) {
		const changes = [];
		let previous, visit = null, length = 0, words = 0;
		const won = core.validateSolution(model, board, solution, (cells, step) => {
			length = step;
			if (visit === null && start && cells.every((word, i) => word === start[i])) visit = step;
			if (!previous) { previous = cells.slice(); return; }
			const delta = [];
			for (let k = 0; k < cells.length; k++) {
				if (cells[k] === previous[k]) continue;
				// Bound retained traces even for global animation rules. The
				// caller can still show the ordinary list without route marks.
				if (++words > 32768) throw new RangeError('Solution trace too large');
				delta.push(k, previous[k] & ~cells[k], cells[k] & ~previous[k]);
				previous[k] = cells[k];
			}
			if (delta.length) changes.push(delta.join(','));
		});
		// A winning command may itself leave the grid looking like the seed.
		// Only a pre-win match is a return to the original puzzle.
		return won && length ? { changes, visit: visit === length ? null : visit, length } : null;
	}

	// Owned by one dedicated worker with a fixed, unoptimized game. Keep
	// only the preceding request's traces and answers. A new proof can
	// change the inputs without changing the board.
	function create(model, core) {
		let cache = new Map(), traces = new Map(), seedKey, start;
		function identity(board) {
			return board.w + 'x' + board.h + '|' + core.cellsKey(board.cells);
		}
		return function rank(cards, seed, feedback) {
			if (cards.length > MAX_CARDS) throw new RangeError('Too many finalists');
			const next = new Map(), nextTraces = new Map();
			const key = seed && identity(seed.board);
			if (key !== seedKey) {
				traces.clear();
				start = null;
				// Loading a level may run rules before the first input.
				if (seed) core.validateSolution(model, seed.board, [], cells => { start = cells.slice(); });
				seedKey = key;
			}
			function replay(target, source) {
				// Store the board key once even if many routes are tried on it.
				let paths = next.get(target.key);
				if (!paths) next.set(target.key, paths = new Map());
				if (!paths.has(source.path)) {
					const previous = cache.get(target.key);
					paths.set(source.path, previous?.has(source.path) ? previous.get(source.path) :
						core.validateSolution(model, target.board, source.solution));
				}
				return paths.get(source.path);
			}
			function inspect({ board, solution }, index) {
				if (!Array.isArray(solution) || !solution.length ||
					!solution.every(n => Number.isInteger(n) && n >= 0 && n <= 4)) return;
				if (board.cells.length !== board.w * board.h * model.stride) return;
				if (seed && (board.w !== seed.board.w || board.h !== seed.board.h)) return;
				const key = identity(board), k = key + '\0' + solution.join('');
				const route = traces.has(k) ? traces.get(k) : trace(model, core, board, solution, start);
				nextTraces.set(k, route);
				if (!route) return;
				const inputs = solution.slice(0, route.length);
				return { board, solution: inputs, index, key, path: inputs.join(''), ...route };
			}
			// We can try a candidate's moves on the seed even while the
			// original solver is still searching or its witness is invalid.
			const target = seed && { board: seed.board, key };
			const original = seed && inspect(seed, -1);
			const rows = cards.map(inspect).filter(Boolean);
			const visits = [], similar = [], eligible = [];
			for (const row of rows) {
				if (row.visit !== null) visits.push({ index: row.index, step: row.visit });
				// Try the shared target first. Repeated candidate paths reuse
				// this answer even when their starting grids differ.
				else if ((original && (sharedPrefix(original, row) || overlaps(original.changes, row.changes))) ||
					(target && replay(target, row) !== false) ||
					(original && replay(row, original) !== false)) similar.push(row.index);
				else eligible.push(row);
			}
			// Only confirmed conflicts witnessed during selection feed back
			// into sampling. No additional cross-replays are needed.
			const repeats = feedback && seed ? new Set() : null;
			const picks = choose(eligible, (a, b) => overlaps(a.changes, b.changes) || replay(a, b),
				(a, b) => a.w === b.w && a.h === b.h &&
					core.boardDiffCount(a, b, model.stride) >= Math.max(2, Math.ceil(a.w * a.h * 0.02)), repeats);
			cache = next;
			traces = nextTraces;
			const indices = picks.map(i => eligible[i].index);
			const order = [...new Set([...indices, ...eligible.map(r => r.index), ...similar, ...visits.map(v => v.index)])];
			const result = { indices, order, checked: rows.length, visits, similar };
			if (repeats) result.bias = feedback(seed.board, model.stride, cards, { ...result, repeats });
			return result;
		};
	}
	return { create, choose, overlaps, MAX_CARDS };
})();
if (typeof module !== 'undefined') module.exports = MISSolutionRank;
