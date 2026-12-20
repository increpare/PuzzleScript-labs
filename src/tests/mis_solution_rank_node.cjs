'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { choose, create, overlaps, MAX_CARDS } = require('../js/mis/mis_solution_rank');
const core = require('../js/mis/mis_core');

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
