'use strict';

// A small ranked shelf. A pair is incompatible if either saved path wins
// the other board. Unknown replays must never certify a pair.
const MISSolutionRank = (function () {
	// Search the still-possible sets in rank order. At most eight candidates.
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

	function choose(rows, validate, different) {
		if (rows.length > 8) throw new RangeError('At most eight finalists');
		const conflicts = rows.map((row, i) => rows.slice(0, i).map(other =>
			row.path === other.path || !different(row.board, other.board)));
		// Defer expensive cross-replays until a pair could reach the front.
		// A conflict removes an edge permanently. Reconsider earlier choices
		// so a high-ranked outlier cannot prevent a larger compatible set.
		const checked = new Set();
		for (;;) {
			const indices = bestSet(conflicts, 4);
			let retry = false;
			outer: for (let i = 1; i < indices.length; i++) for (let j = 0; j < i; j++) {
				const a = indices[i], b = indices[j], key = 8 * a + b;
				if (checked.has(key)) continue;
				if (validate(rows[a], rows[b]) !== false || validate(rows[b], rows[a]) !== false) {
					conflicts[a][b] = true;
					retry = true;
					break outer;
				}
				checked.add(key);
			}
			if (!retry) return indices;
		}
	}

	// Owned by a dedicated worker with one fixed, unoptimized game. Keep
	// only the preceding shelf's answers, indexed by target grid and inputs.
	function create(model, core) {
		let cache = new Map();
		return function rank(cards) {
			if (cards.length > 8) throw new RangeError('At most eight finalists');
			const next = new Map();
			function replay(target, source) {
				const key = target.key + '\0' + source.path;
				if (!next.has(key)) next.set(key, cache.has(key) ? cache.get(key) :
					core.validateSolution(model, target.board, source.solution));
				return next.get(key);
			}
			const rows = [];
			cards.forEach(({ board, solution }, index) => {
				if (!Array.isArray(solution) || !solution.length ||
					!solution.every(n => Number.isInteger(n) && n >= 0 && n <= 4)) return;
				if (board.cells.length !== board.w * board.h * model.stride) return;
				const key = board.w + 'x' + board.h + '|' + core.cellsKey(board.cells);
				const row = { board, solution, index, key, path: solution.join('') };
				// Recovered and newly proved cards may carry different witnesses.
				if (replay(row, row) === true) rows.push(row);
			});
			const picks = choose(rows, replay, (a, b) => a.w === b.w && a.h === b.h &&
				core.boardDiffCount(a, b, model.stride) >= Math.max(2, Math.ceil(a.w * a.h * 0.02)));
			cache = next;
			return { indices: picks.map(i => rows[i].index), checked: rows.length };
		};
	}
	return { create, choose };
})();
if (typeof module !== 'undefined') module.exports = MISSolutionRank;
