'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { choose, create, overlaps, MAX_CARDS } = require('../js/mis/mis_solution_rank');
const { solutionBias, preferNewSolutions } = require('../js/mis/mis_solution_search');
const core = require('../js/mis/mis_core');
const { workerFixture } = require('./mis_worker_fixture');

function exhaustive(rows, wins) {
	let best = [];
	for (let mask = 1; mask < (1 << rows.length); mask++) {
		const indices = rows.map(r => r.index).filter(i => mask & (1 << i));
		if (indices.length > 4 || indices.length < best.length) continue;
		if (indices.length === best.length && indices.join() >= best.join()) continue;
		if (indices.every(i => indices.every(j => i === j || !wins[i][j]))) best = indices;
	}
	return best;
}

test('lazy replay finds the highest-ranked maximum set, including one-way conflicts', () => {
	let seed = 12;
	const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
	for (let trial = 0; trial < 200; trial++) {
		const rows = Array.from({ length: 8 }, (_, index) => ({ index, path: String(index) }));
		const wins = rows.map(() => rows.map(() => next() % 5 === 0));
		const calls = new Set();
		const picked = choose(rows, (a, b) => {
			const key = a.index + '/' + b.index;
			assert(!calls.has(key));
			calls.add(key);
			return wins[a.index][b.index];
		}, () => true);
		assert.deepEqual(picked, exhaustive(rows, wins));
	}
});

test('skip identical witnesses and close boards, reject unknowns and oversized requests', () => {
	const rows = ['a', 'a', 'c', 'd'].map((path, board) => ({ board, path }));
	const picked = choose(rows, (a, b) => {
		assert.notEqual(a.path, b.path);
		assert.notEqual(a.board + b.board, 2);
		return a.board === 3 ? undefined : false;
	}, (a, b) => a + b !== 2);
	assert.deepEqual(picked, [1, 2]);
	assert.throws(() => choose(Array(MAX_CARDS + 1)), RangeError);
});

test('a winning prefix prevents transfer certification without playing the pair', () => {
	for (const paths of [['03', '033'], ['033', '03']]) {
		assert.deepEqual(choose(paths.map(path => ({path})), () => assert.fail('unnecessary replay'), () => true), [0]);
	}
});

test('self-validate and cache by exact target board and input, including a replaced proof', () => {
	let calls = 0;
	const rank = create({ stride: 1 }, { ...core, validateSolution(model, b, solution, observe) {
		calls++;
		observe?.(b.cells, 0);
		observe?.(b.cells, solution.length);
		return b.cells[0] === solution[0];
	} });
	const card = i => ({board: {w: 3, h: 1, cells: Int32Array.of(i, i, 0)}, solution: [i]});
	const cards = [card(0), card(1), card(2), card(3)];
	assert.deepEqual(rank(cards), { indices: [0, 1, 2, 3], order: [0, 1, 2, 3], checked: 4, visits: [], similar: [] });
	assert.equal(calls, 16);
	rank(structuredClone(cards));
	assert.equal(calls, 16);
	cards[0].solution = [3];
	assert.deepEqual(rank(cards).indices, [1, 2, 3]);
	cards[0].solution = [0, 2];
	assert.deepEqual(rank(cards).indices, [0, 1, 2, 3]);
	assert(calls > 16);
	cards[0].board.cells[0] = 4;
	assert.deepEqual(rank(cards).indices, [1, 2, 3]);
	for (const bad of [[], null, [42], ['2']]) assert.equal(rank([{ ...card(2), solution: bad }]).checked, 0);
});

test('a late alternative can replace a higher-ranked duplicate', () => {
	const rows = Array.from({length: 24}, (_, i) => ({path: String(i % 3), board: i}));
	rows[23].path = '3';
	assert.deepEqual(choose(rows, () => false, () => true), [0, 1, 2, 23]);
});

test('four consecutive changes and three quarters of the shorter route are both required', () => {
	assert(!overlaps('abc', 'abc'));
	assert(!overlaps('abcdxy', 'abcdzq'));
	assert(overlaps('xabcdefy', 'pabcdefq'));
	assert(overlaps('xxabcdef', 'abcdeffgh'));
	assert(!overlaps('abcdeffg', 'abcdezzzz'));
	assert(!overlaps('aaaa', 'aaabaaa'));
	// Compare the middle-alignment optimization with all contiguous substrings.
	let seed = 41;
	function sequence() {
		const draw = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
		return Array.from({ length: draw() % 19 }, () => 'abc'[draw() % 3]).join('');
	}
	for (let i = 0; i < 1000; i++) {
		const a = sequence(), b = sequence();
		const n = Math.max(4, Math.ceil(0.75 * Math.min(a.length, b.length)));
		const expected = Array.from(a).some((_, j) => j + n <= a.length && b.includes(a.slice(j, j + n)));
		assert.equal(overlaps(a, b), expected);
	}
});

const card = (cells, solution) => ({board: {w: 3, h: 1, cells: Int32Array.from(cells)}, solution});
test('ignore waits and static scenery when the last four changes are identical', () => {
	const rank = create({stride: 1}, {...core, validateSolution(model, b, solution, observe) {
		const cells = b.cells.slice();
		observe?.(cells, 0);
		if (solution[0] !== cells[0]) return false;
		for (let i = 0; i < solution.length; i++) {
			if (solution[i] !== 4) cells[0] = i === 0 ? 8 : cells[0] * 2;
			observe?.(cells, i + 1);
		}
		return true;
	}});
	const a = card([1, 0, 0], [1, 0, 0, 0, 0]);
	const b = card([2, 1, 0], [2, 3, 4, 3, 3, 3]);
	assert.deepEqual(rank([a, b]).indices, [0]);
	b.solution = [2, 3, 4, 3, 3];
	assert.deepEqual(rank([a, b]).indices, [0, 1]);
});

test('check transfer onto the original even before a valid seed solution arrives', () => {
	const calls = [];
	const rank = create({stride: 1}, {...core, validateSolution(model, b, solution, observe) {
		const id = b.cells[0];
		calls.push([id, solution[0]]);
		observe?.(b.cells, 0);
		if (!solution.length) return false;
		observe?.(Int32Array.of(9, 9, 9), 1);
		return solution[0] === id || (id === 0 && solution[0] === 1) || (id === 2 && solution[0] === 0);
	}});
	const seed = card([0, 0, 0], null);
	const cards = [card([1, 1, 0], [1]), card([2, 2, 0], [2])];
	assert.deepEqual(rank(cards, seed).similar, [0]);
	assert(calls.some(([target, input]) => target === 0 && input === 1));
	seed.solution = [4]; // Invalid on the original.
	assert.deepEqual(rank(cards, seed).similar, [0]);
	seed.solution = [0];
	assert.deepEqual(rank(cards, seed).similar, [0, 1]);
});

test('classify pre-win seed visits against the settled start and refresh on edits', () => {
	const rank = create({stride: 1}, {...core, validateSolution(model, b, solution, observe) {
		const cells = b.cells.slice();
		cells[2] = 4; // Simulate run_rules_on_level_start.
		observe?.(cells, 0);
		if (cells[0] === 0 || !solution.length) return false;
		cells[0] = 0;
		observe?.(cells, 1);
		if (solution[0] === 3) return true; // Explicit WIN on the same grid.
		cells[1] = 3;
		observe?.(cells, 2);
		return true;
	}});
	const seed = card([0, 1, 0], null);
	const cards = [card([2, 1, 7], [1, 2])];
	assert.deepEqual(rank(cards, seed).visits, [{index: 0, step: 1}]);
	seed.board.cells[1] = 0;
	assert.deepEqual(rank(cards, seed).visits, []);
	seed.board.cells[1] = 1;
	cards[0].solution = [3, 0, 0];
	assert.deepEqual(rank(cards, seed).visits, []);
});

test('overlap requires four changes and three quarters of the shorter route, at any offset', () => {
	assert(!overlaps('abc', 'xyzabc'));
	assert(overlaps('xabcd', 'abcdxyz'));
	assert(overlaps('12345678', 'zz234567y'));
	assert(!overlaps('12345678', 'zz23456xy'));
	// Check the alignment shortcut independently against all substrings.
	let seed = 41;
	function randomPath(n) {
		return Array.from({ length: n }, () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) >>> 30).join('');
	}
	for (let n = 0; n < 21; n++) for (let k = 0; k < 15; k++) {
		const a = randomPath(n), b = randomPath(4) + a.slice(k) + randomPath(3);
		const need = Math.max(4, Math.ceil(0.75 * Math.min(a.length, b.length)));
		let match = false;
		for (let j = 0; j + need <= a.length; j++) if (b.includes(a.slice(j, j + need))) match = true;
		assert.equal(overlaps(a, b), match);
		assert.equal(overlaps(b, a), match);
	}
});

function corridor(levels) {
	const w = workerFixture(`title Compare routes
run_rules_on_level_start

objects
Background
black

Player
white

Target
green

Dust
grey

legend
. = Background
P = Player
G = Target
D = Dust

sounds

collisionlayers
Background
Player
Target
Dust

rules
[ Dust ] -> [ ]

winconditions
all Player on Target

levels
${levels}
`);
	w.preparation.activateOriginal();
	const boards = w.model.levels.filter(l => l.board).map(l => l.board);
	return { ...w, boards, rank: create(w.model, w.core) };
}

test('replay checks the settled seed, tracks replacement seeds and stops on the first win', () => {
	const { rank, boards } = corridor('....P..G..D.\n\nP......G....\n\n.......G...P\n\n....P..G....\n\n....P.G.....');
	const seed = { board: boards[0], solution: [3, 3, 3] };
	const left = { board: boards[1], solution: Array(7).fill(3) };
	// The inputs after the first win would eventually reach the original.
	const right = { board: boards[2], solution: Array(7).fill(1) };
	const same = { board: boards[3], solution: [3, 3, 3] };
	const result = rank([left, right, same], seed);
	assert.deepEqual(result.visits, [{ index: 0, step: 4 }, { index: 2, step: 0 }]);
	assert.deepEqual(result.indices, [1]);
	assert.deepEqual(result.order, [1, 0, 2]);
	assert.deepEqual(rank([left, right, same], right).visits, [{ index: 1, step: 0 }]);
	assert.deepEqual(rank([left, right], { board: seed.board }).visits, [{ index: 0, step: 4 }]);
	// A candidate can solve the seed before the seed's own proof is ready.
	assert.deepEqual(rank([same, right], { board: boards[4] }).similar, [0]);
});

test('different static goals can hide identical changes, even with no shared full boards or transferable solution', () => {
	const { core, model, rank, boards } = corridor('......G\nP......\n.......\n\n.......\nP......\n......G');
	const up = { board: boards[0], solution: [3, 3, 3, 3, 3, 3, 0] };
	const down = { board: boards[1], solution: [3, 3, 4, 3, 3, 3, 3, 2] };
	assert(!core.validateSolution(model, up.board, down.solution));
	assert(!core.validateSolution(model, down.board, up.solution));
	assert.deepEqual(rank([up, down]).indices, [0]);
	assert.deepEqual(rank([down], up).similar, [0]);
});

test('look beyond a full row of returns to the unchanged puzzle', () => {
	const left = Array.from({ length: 16 }, (_, x) => '.'.repeat(x) + 'P' + '.'.repeat(18 - x) + 'G...');
	const { rank, boards } = corridor(['................P..G...', ...left, '...................G..P'].join('\n\n'));
	const cards = left.map((_, x) => ({ board: boards[x + 1], solution: Array(19 - x).fill(3) }));
	cards.push({ board: boards.at(-1), solution: [1, 1, 1] });
	const result = rank(cards, { board: boards[0], solution: [3, 3, 3] });
	assert.deepEqual(result.indices, [16]);
	assert.equal(result.visits.length, 16);
	assert.equal(result.order[0], 16);
});

test('only repeated, verified routes steer later draws, without spending extra replays', () => {
	const { core, model, boards } = corridor('....P..G....\n\nP......G....\n\n.P.....G....\n\n.......G...P');
	const seed = { board: boards[0], solution: [3, 3, 3] };
	const a = { board: boards[1], solution: Array(7).fill(3) };
	const b = { board: boards[2], solution: Array(6).fill(3) };
	const c = { board: boards[3], solution: Array(4).fill(1) };
	let calls = 0;
	const rank = create(model, { ...core, validateSolution(...args) {
		calls++;
		return core.validateSolution(...args);
	} });
	assert.deepEqual(rank([a, { ...b, solution: [4] }], seed, solutionBias).bias, []);
	const before = rank([a, b], seed), count = calls;
	const { bias, ...after } = rank([a, b], seed, solutionBias);
	assert.deepEqual(before, after);
	assert.equal(calls, count);
	assert.deepEqual(bias, [String(1 << model.playerIds[0])]);
	assert.deepEqual(rank([a, b, c], seed, solutionBias).bias, [], 'a distinct route offsets a repeat');
});

test('shared candidate routes count even with no seed conflicts, close boards alone do not', () => {
	const board = (a, b) => ({ w: 2, h: 1, cells: Int32Array.of(0, a, 0, b) });
	const seed = { board: board(0, 0) };
	// All edits affect the same two object IDs in the high word.
	const cards = [board(1, 2), board(2, 1), board(3, 1)].map(board => ({ board, solution: [3] }));
	const rank = create({ stride: 2 }, { ...core, validateSolution(model, b, solution, observe) {
		observe?.(b.cells, 0);
		observe?.(b.cells, 1);
		return b.cells[1] !== 0;
	} });
	// A picked board balances one of the two repeats.
	assert.deepEqual(rank(cards, seed, solutionBias).bias, []);
	cards.push({ board: board(3, 3), solution: [3] });
	assert.deepEqual(rank(cards, seed, solutionBias).bias, ['0,3']);
	const near = cards.map((c, i) => ({ board: board(3, i), solution: [i] }));
	assert.deepEqual(rank(near, seed, solutionBias).bias, []);
});

test('deferred draws drain in order on exhaustion, including when every edit repeats', () => {
	const base = { cells: Int32Array.of(0) };
	const proposals = Array.from({ length: 16 }, () => ({ cells: Int32Array.of(1) }));
	let next = 0;
	const sample = preferNewSolutions(() => proposals[next++] || base, base, 1, () => ['1']);
	const rng = () => 0;
	for (const proposal of proposals) assert.equal(sample(base, rng), proposal);
	assert.equal(sample(base, rng), base);
});
