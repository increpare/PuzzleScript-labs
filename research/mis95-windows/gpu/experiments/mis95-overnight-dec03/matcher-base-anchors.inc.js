	// Generate can sample the same authored board thousands of times. Before
	// the first edit, the matching tile lists depend solely on these exact
	// board words, the pattern and the direction order. Frozen cells are
	// checked by applyMatch using the current mask on every attempt.
	const startingBoards = new Map();
	function startingAnchors(board, stride) {
		if (board.w * board.h > 512 || board.cells.byteLength > 65536) return null;
		const key = board.w + '/' + board.h + '/' + stride + '\0' + cellsKey(board.cells);
		let entry = startingBoards.get(key);
		if (!entry) {
			if (startingBoards.size >= 8) startingBoards.delete(startingBoards.keys().next().value);
			entry = { patterns: new Map(), bytes: 0 };
			startingBoards.set(key, entry);
		}
		return entry;
	}

	function startingPatternMatches(entry, board, pattern, dirs, stride) {
		const key = JSON.stringify([pattern, dirs]);
		const prior = entry.patterns.get(key);
		if (prior) return prior.slice();
		const found = findPatternMatches(board, pattern, dirs, stride);
		// Each row contains exactly pattern.length tile indices. Keep bounded
		// storage per starting board, including empty pattern results.
		const bytes = 128 + 2 * key.length + found.length * (72 + 8 * pattern.length);
		if (entry.patterns.size < 64 && entry.bytes + bytes <= 512 * 1024) {
			entry.patterns.set(key, found.slice());
			entry.bytes += bytes;
		}
		return found;
	}
