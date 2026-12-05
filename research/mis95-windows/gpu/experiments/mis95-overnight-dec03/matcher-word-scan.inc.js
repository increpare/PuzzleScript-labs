	// Compile the common conjunction of required and forbidden object bits once
	// for each position in this scan. Complex property tests use the general matcher.
	function findWordPatternMatches(board, pattern, dirs) {
		const n = pattern.length, required = new Int32Array(n), forbidden = new Int32Array(n);
		for (let k = 0; k < n; k++) {
			for (const term of pattern[k]) {
				const needsAlternatives = term.neg ? term.kind === 'aggregate' : term.kind !== 'aggregate';
				if (term.ids.length !== 1 && needsAlternatives) return null;
				let mask = 0;
				for (const id of term.ids) {
					if (!Number.isInteger(id) || id < 0 || id >= 32) return null;
					mask |= 1 << id;
				}
				if (term.neg) forbidden[k] |= mask;
				else required[k] |= mask;
			}
		}
		const out = [], cells = board.cells, w = board.w, h = board.h;
		if (n === 1) {
			for (let tile = 0; tile < w * h; tile++) {
				const word = cells[tile];
				if ((word & required[0]) === required[0] && (word & forbidden[0]) === 0) out.push([tile]);
			}
			return out;
		}
		for (const name of dirs) {
			const d = DIRS[name], dx = d[0] * (n - 1), dy = d[1] * (n - 1);
			const fromX = Math.max(0, -dx), toX = Math.min(w, w - dx);
			const fromY = Math.max(0, -dy), toY = Math.min(h, h - dy);
			const step = d[0] * h + d[1];
			for (let x = fromX; x < toX; x++) {
				const top = x * h;
				for (let y = fromY; y < toY; y++) {
					const first = top + y;
					let k = 0;
					for (let tile = first; k < n; k++, tile += step) {
						const word = cells[tile];
						if ((word & required[k]) !== required[k] || (word & forbidden[k]) !== 0) break;
					}
					if (k === n) {
						const tiles = new Array(n);
						for (let i = 0; i < n; i++) tiles[i] = first + i * step;
						out.push(tiles);
					}
				}
			}
		}
		return out;
	}

