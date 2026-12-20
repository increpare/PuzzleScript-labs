// Auto always starts from the level being generated. A program cannot
	// change this board if none of its statements has all its patterns.
	// Keep every manual button and edited transform available separately.
	function autoPresets(model, board, presets) {
		const ranks = [];
		const present = new Set();
		if (board) for (let i = 0; i < board.w * board.h; i++) {
			for (let j = 0; j < model.stride; j++) {
				let bits = board.cells[i * model.stride + j] >>> 0;
				while (bits) {
					present.add(32 * j + 31 - Math.clz32(bits & -bits));
					bits &= bits - 1;
				}
			}
		}
		function possible(stmt) {
			return stmt.alts.some(function (alt) {
				return alt.lhs.every(function (pat) {
					return findPatternMatches(board, pat, alt.dirs, model.stride, true).length > 0;
				});
			});
		}
		function priority(id) {
			if (id === 'move') return 0;
			if (id === 'surface') return 1;
			if (id === 'remix') return 1;
			if (id === 'detour') return 2;
			if (id === 'retreat') return 3;
			if (id === 'teleport-player') return 4;
			if (id === 'landscape') return 5;
			if (id === 'tandem') return 6;
			if (/^teleport-/.test(id)) return 7;
			if (/^goal-/.test(id)) return 8;
			if (/^move-/.test(id)) return 9;
			if (/^pair-/.test(id)) return 10;
			if (/^remove-/.test(id)) return 11;
			if (/^add-\d+$/.test(id) && !present.has(Number(id.slice(4)))) return 16;
			if (/^(add|walls|mover|no)-/.test(id)) return 12;
			if (id === 'mix') return 15;
			return 13;
		}
		const parsed = [];
		presets.forEach(function (p) {
			const program = parseTransform(p.text, model);
			if (program.errors.length || !program.statements.length) return;
			const entry = { id: p.id, text: p.text, program: program };
			parsed.push(entry);
			if (board && !program.statements.some(possible)) return;
			ranks.push({ entry: entry, rank: priority(p.id) });
		});
		// If there is no match, keep the same empty-neighbourhood behavior.
		if (!ranks.length) return parsed;
		return ranks.sort(function (a, b) { return a.rank - b.rank; }).map(function (r) { return r.entry; });
	}
