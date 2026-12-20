#!/usr/bin/env node
'use strict';

// Checks for the MIS95 core (src/js/mis/mis_core.js):
// transform language, board <-> source write-back, solver, presets, simplify.
//
//   node src/tests/mis_core_node.js

const fs = require('fs');
const vm = require('vm');
const path = require('path');
const assert = require('assert');

const srcDir = path.join(__dirname, '..');

global.window = global;
global.document = {
	URL: 'mis://', body: { classList: { contains() { return false; } }, addEventListener() {}, removeEventListener() {} },
	createElement() { return { style: {}, getContext() { return null; } }; }, getElementById() { return null; },
};

const files = [
	'js/mis/mis_shims.js',
	'js/storagewrapper.js', 'js/bitvec.js', 'js/level.js', 'js/languageConstants.js', 'js/globalVariables.js',
	'js/debug.js', 'js/plugin_header_on.js', 'js/font.js', 'js/rng.js', 'js/riffwave.js', 'js/sfxr.js',
	'js/codemirror/stringstream.js', 'js/colorhelpers.js', 'js/colors.js', 'js/engine.js', 'js/parser.js',
	'js/compiler.js', 'js/soundbar.js',
];
let code = '';
for (const f of files) code += `\n// ---- ${f} ----\n` + fs.readFileSync(path.join(srcDir, f), 'utf8');
code += '\nmisAfterEngineLoaded();\n';
code += fs.readFileSync(path.join(srcDir, 'js/mis/mis_core.js'), 'utf8');
code += '\n' + fs.readFileSync(path.join(srcDir, 'js/mis/mis_generator.js'), 'utf8');
code += '\nglobal.MISCore = MISCore; global.misCompile = misCompile; global.MISGenerator = MISGenerator;\n';
vm.runInThisContext(code, { filename: 'mis_combined.js' });

let passed = 0;
function test(name, fn) {
	try { fn(); passed++; console.log('ok   ' + name); }
	catch (e) { console.log('FAIL ' + name + '\n     ' + (e.stack || e)); process.exitCode = 1; }
}

function load(rel) {
	const text = fs.readFileSync(path.join(srcDir, rel), 'utf8');
	const res = misCompile(text);
	assert(res.ok, rel + ' should compile');
	return { text, model: MISCore.extractModel(text) };
}

const C = MISCore;
const soko = load('demo/sokoban_basic.txt');
const firstLevel = soko.model.levels.find(l => l.board);

test('compile warnings with line numbers remain warnings', () => {
	try {
		const warning = misCompile(soko.text.replace('[ > Player | Crate ]', '[ > Player no Wall | Crate ]'));
		assert(warning.ok);
		assert(warning.errors.some(issue => issue.line && /leave this out/.test(issue.message)));
		assert(warning.errors.every(issue => !issue.isError), JSON.stringify(warning.errors));
		assert.strictEqual(warning.hasErrors, false);
		const error = misCompile(soko.text.replace('[ > Player | Crate ]', '[ > Player Player | Crate ]'));
		assert(error.hasErrors);
		assert(error.errors.some(issue => issue.line && issue.isError));
	} finally { misCompile(soko.text); }
});

test('selected-level search can disable both the clock and expansion limits', () => {
	const now = Date.now;
	let clock = 0;
	try {
		Date.now = () => (clock += 100000);
		const r = C.assess(soko.model, firstLevel.board, { timeMs: -1, maxExpanded: 0, refine: false });
		assert.strictEqual(r.status, 'solved');
		assert(r.solution.length > 0);
	} finally { Date.now = now; }
});

test('model: names, glyphs and levels', () => {
	const m = soko.model;
	assert.strictEqual(m.levels.length, 2);
	assert(m.levelMapOK);
	assert.deepStrictEqual(m.playerIds, [m.names.player.ids[0]]);
	assert.strictEqual(m.names['@'].kind, 'aggregate');
	assert(m.movers.crate && m.movers.player);
	assert.deepStrictEqual(m.winText, [{ quant: 'all', a: 'target', b: 'crate' }]);
});

test('write-back is a no-op for unchanged levels (corpus sample)', () => {
	for (const rel of ['demo/sokoban_basic.txt', 'demo/microban.txt', 'tests/good_games/ALL GREEN TO BLUE.txt', 'demo/tiny treasure hunt.txt']) {
		const g = load(rel);
		for (const lv of g.model.levels) {
			if (!lv.board) continue;
			assert.strictEqual(C.writeLevelToSource(g.model, g.text, lv.index, lv.board), g.text, rel + ' level ' + lv.index);
		}
	}
});

test('write-back invents a legend glyph for new object combinations', () => {
	const m = soko.model;
	const b = C.cloneBoard(firstLevel.board);
	// Player standing on a target has no glyph in this game.
	let tile = -1;
	for (let t = 0; t < b.w * b.h && tile < 0; t++) if (C.hasBit(b.cells, t, m.names.player.ids[0], m.stride)) tile = t;
	C.setBit(b.cells, tile, m.names.target.ids[0], m.stride);
	const text = C.writeLevelToSource(m, soko.text, firstLevel.index, b);
	assert(/\n\S = Player and Target|\n\S = Target and Player/.test(text), 'legend line added');
	assert(misCompile(text).ok);
	const again = C.extractModel(text);
	assert(C.boardsEqual(again.levels[firstLevel.index].board, b), 'recompiled board matches');
	misCompile(soko.text);
});

test('transform parser reports useful errors', () => {
	const m = soko.model;
	const r = C.parseTransform('choose 3 [ Wal ] -> [ Crate ]\nchoose x [Crate] -> []\n[ Crate | Wall ] -> [ Crate ]\nor', m);
	assert.strictEqual(r.statements.length, 0);
	assert.deepStrictEqual(r.errors.map(e => e.line), [0, 1, 2]);
	assert(/Unknown object name 'wal'/.test(r.errors[0].message));
	const ok = C.parseTransform('(comment)\nchoose 2-4 option 0.5 [ Wall ] -> [ ]\nor option 0.5 [ no Wall no Crate no Player ] -> [ Wall ]\nchoose 1 [ Crate ] [ Target ] -> [ ] [ ]', m);
	assert.deepStrictEqual(ok.errors, []);
	assert.strictEqual(ok.statements.length, 2);
	assert.deepStrictEqual(ok.statements[0].choose, [2, 4]);
	assert.strictEqual(ok.statements[0].alts.length, 2);
});

test('indexed transforms preserve ordered choices, frozen retries and the next random draw', () => {
	const m = soko.model, b = firstLevel.board;
	assert.strictEqual(m.stride, 1);
	for (const text of [
		'choose 40 [ Player | no Wall no Crate ] -> [ | Player ]\nor [ no Wall no Crate | Player | Crate ] -> [ Player | Crate | ]',
		'choose 10 horizontal [ no Player no Wall | Crate ] -> [ Crate | ]\nor [ Crate ] -> [ Player ]',
		'choose 10 [ Player ] -> [ Crate ]\nor [ Crate ] -> [ Player ]',
		'choose 8 [ no Crate no Player no Wall ] -> [ Wall ]\nor [ Wall ] -> [ ]',
		'choose 8 [ Player ] [ Crate ] -> [ Crate ] [ Player ]',
	]) {
		const parsed = C.parseTransform(text, m);
		assert.deepStrictEqual(parsed.errors, []);
		// Deserialized patterns do not have a compiled plan. They use the
		// general term matcher and a fresh board scan on every choice.
		const reference = JSON.parse(JSON.stringify(parsed));
		for (let seed = 0; seed < 30; seed++) {
			const frozen = Uint8Array.from({ length: b.w * b.h }, (_, i) =>
				seed % 3 === 0 ? 0 : seed % 3 === 1 ? i % 4 === 0 : 1);
			const a = C.makeRng(seed), r = C.makeRng(seed);
			const expected = C.runTransform(m, reference, b, frozen, r);
			const actual = C.runTransform(m, parsed, b, frozen, a);
			assert.deepStrictEqual(actual.cells, expected.cells, text + ' seed ' + seed);
			assert.strictEqual(a(), r(), text + ' RNG at seed ' + seed);
		}
	}
});

test('choose moves into newly vacated cells with bit 31 and across the stride boundary', () => {
	for (const id of [31, 32]) {
		const stride = id === 31 ? 1 : 2;
		const m = {
			stride, backgroundId: 0, backgroundLayer: 0,
			layerMasks: [new Int32Array(stride), new Int32Array(stride)],
			objects: { [id]: { layer: 1 } },
			names: { token: { kind: 'object', ids: [id] } },
		};
		m.layerMasks[0][0] = 1;
		C.setBit(m.layerMasks[1], 0, id, stride);
		const b = { w: 12, h: 1, cells: new Int32Array(12 * stride) };
		for (let i = 0; i < b.w; i++) C.setBit(b.cells, i, 0, stride);
		C.setBit(b.cells, 3, id, stride);
		// Moving right creates a matching leftward move and vice versa.
		// Freezing both outer cells leaves exactly one legal move per step.
		const frozen = Uint8Array.from({ length: b.w }, (_, i) => i !== 3 && i !== 4);
		for (const steps of [7, 8]) {
			const prog = C.parseTransform('choose ' + steps + ' horizontal [ no Token | Token ] -> [ Token | ]', m);
			assert.deepStrictEqual(prog.errors, []);
			const a = C.makeRng(31), r = C.makeRng(31);
			const expected = C.runTransform(m, JSON.parse(JSON.stringify(prog)), b, frozen, r);
			const actual = C.runTransform(m, prog, b, frozen, a);
			assert(C.hasBit(actual.cells, 3 + steps % 2, id, stride));
			assert.deepStrictEqual(actual.cells, expected.cells);
			assert.strictEqual(a(), r());
		}
	}
});

test('transforms change boards, keep object counts where they should, and respect locks', () => {
	const m = soko.model;
	const prog = C.parseTransform('choose 6 [ Crate | no Wall no Crate no Player ] -> [ | Crate ]', m);
	const rng = C.makeRng(7);
	const crates = b => { let n = 0; for (let t = 0; t < b.w * b.h; t++) if (C.hasBit(b.cells, t, m.names.crate.ids[0], m.stride)) n++; return n; };
	let changed = 0;
	for (let i = 0; i < 30; i++) {
		const out = C.runTransform(m, prog, firstLevel.board, null, rng);
		assert.strictEqual(crates(out), crates(firstLevel.board));
		if (!C.boardsEqual(out, firstLevel.board)) changed++;
	}
	assert(changed > 20);
	const locked = new Uint8Array(firstLevel.board.w * firstLevel.board.h).fill(1);
	for (let i = 0; i < 10; i++) assert(C.boardsEqual(C.runTransform(m, prog, firstLevel.board, locked, rng), firstLevel.board));
});

test('"everywhere" rules and option probabilities', () => {
	const m = soko.model;
	const fill = C.parseTransform('[ Target no Crate ] -> [ Target Crate ]', m);
	const out = C.runTransform(m, fill, firstLevel.board, null, C.makeRng(1));
	let bad = 0;
	for (let t = 0; t < out.w * out.h; t++) if (C.hasBit(out.cells, t, m.names.target.ids[0], m.stride) && !C.hasBit(out.cells, t, m.names.crate.ids[0], m.stride)) bad++;
	assert.strictEqual(bad, 0);
	const none = C.parseTransform('option 0 [ Wall ] -> [ ]', m);
	assert(C.boardsEqual(C.runTransform(m, none, firstLevel.board, null, C.makeRng(2)), firstLevel.board));
});

test('solver: BFS optimum, unsolvable detection, MIS effort', () => {
	const m = soko.model;
	const bfs = C.solve(m, firstLevel.board, { strategy: 'bfs', maxExpanded: 300000 });
	assert.strictEqual(bfs.status, 'solved');
	assert.strictEqual(bfs.solution.length, 33);
	const r = C.assess(m, firstLevel.board, { timeMs: 5000, bfsFloor: 300000 });
	assert.strictEqual(r.status, 'solved');
	assert(r.optimal && r.length === 33);
	assert(r.effort > 0 && r.effort <= r.lanes.astar);
	// Wall off the player completely -> unsolvable.
	const b = C.cloneBoard(firstLevel.board);
	const wall = m.names.wall.ids[0];
	let p = -1;
	for (let t = 0; t < b.w * b.h; t++) if (C.hasBit(b.cells, t, m.names.player.ids[0], m.stride)) p = t;
	const px = Math.floor(p / b.h), py = p % b.h;
	for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) C.placeObject(m, b.cells, (px + dx) * b.h + (py + dy), wall);
	assert.strictEqual(C.solve(m, b, { strategy: 'astar' }).status, 'unsolvable');
});

test('games with no win conditions and no win command are reported unwinnable without searching', () => {
	assert.strictEqual(soko.model.canWin, true);
	const noWin = soko.text.replace(/(WINCONDITIONS\s*=+\s*\n)[\s\S]*?(\n=+\s*\nLEVELS)/i, '$1\n$2');
	assert(misCompile(noWin).ok);
	const m = C.extractModel(noWin);
	assert.strictEqual(m.canWin, false);
	const r = C.solve(m, m.levels.find(l => l.board).board, { strategy: 'bfs' });
	assert.strictEqual(r.status, 'unsolvable');
	assert.strictEqual(r.reason, 'nowin');
	assert.strictEqual(r.expanded, 0);
	// A rule with the win command is enough.
	const winCmd = noWin.replace(/(RULES\s*=+\s*\n)/i, '$1\nlate [ Player ] -> [ Player ] win\n');
	assert(misCompile(winCmd).ok);
	assert.strictEqual(C.extractModel(winCmd).canWin, true);
	assert(misCompile(soko.text).ok); // later tests share the engine's compiled game
});

test('replayed solution frames end in a win', () => {
	const m = soko.model;
	const r = C.solve(m, firstLevel.board, { strategy: 'astar' });
	const frames = C.replayFrames(m, firstLevel.board, r.solution);
	assert.strictEqual(frames.length, r.solution.length + 1);
	C.loadBoardIntoEngine(m, frames[frames.length - 1]);
	assert(C.winconditionsNow());
});

test('presets are derived from rules and win conditions and all parse', () => {
	for (const rel of ['demo/sokoban_basic.txt', 'tests/good_games/ALL GREEN TO BLUE.txt', 'demo/limerick.txt', 'demo/microban.txt']) {
		const g = load(rel);
		const presets = C.derivePresets(g.model);
		assert(presets.length > 0, rel + ' has presets');
		for (const p of presets) assert.deepStrictEqual(C.parseTransform(p.text, g.model).errors, [], rel + ': ' + p.label);
	}
	misCompile(soko.text);
	const labels = C.derivePresets(soko.model).map(p => p.label);
	assert(labels.includes('Swap a Target/Crate pair'));
	assert(labels.includes('Backward design'));
	assert.deepStrictEqual(C.staticSolids(soko.model), [soko.model.names.wall.ids[0]]);
});

test('simplify keeps the shortest solution length and removes clutter', () => {
	const m = soko.model;
	const r = C.simplify(m, firstLevel.board, { budgetMs: 60000 });
	assert(r.ok);
	assert(r.changed > 0);
	assert.strictEqual(C.solve(m, r.board, { strategy: 'bfs', maxExpanded: 400000 }).solution.length, r.length);
	assert(C.countObjects(m, r.board) < C.countObjects(m, firstLevel.board));
});

// Custom construction transforms must apply once, as written, to the seed.
// A solved stub makes every sample eligible as a parent; checking all assessed
// boards catches both silent choose-count scaling and accumulated additions.
function checkConstructionSamples(options) {
	const { text, model } = load('tests/fixtures/mis-two-feet/game.txt');
	try {
		const transform = fs.readFileSync(path.join(srcDir, 'tests/fixtures/mis-two-feet/transform.txt'), 'utf8');
		const program = C.parseTransform(transform, model);
		assert.deepStrictEqual(program.errors, []);
		const base = model.levels.find(l => l.board).board;
		const original = C.cellsKey(base.cells);
		let assessed = 0;
		const count = (board, name) => {
			let n = 0;
			for (let tile = 0; tile < board.w * board.h; tile++) {
				model.names[name].ids.forEach(id => { if (C.hasBit(board.cells, tile, id, model.stride)) n++; });
			}
			return n;
		};
		const backend = { assess(board) {
			assessed++;
			assert.strictEqual(count(board, 'wall'), 3, 'three choose-1 wall rules must add exactly three walls');
			assert.strictEqual(count(board, 'foot_selected'), 1, 'one selected foot per sample');
			assert.strictEqual(count(board, 'foot_unselected'), 1, 'one unselected foot per sample');
			return { status: 'solved', effort: assessed, expanded: 10000, primaryMs: 1, refined: true, optimal: true, solution: [], length: 0 };
		} };
		const gen = MISGenerator.create(Object.assign({ model, backend, program, base, seed: 5, workClock: true }, options));
		for (let i = 0; i < 500; i++) gen.step();
		assert(assessed > 100, 'exercise many distinct generator samples');
		assert.strictEqual(C.cellsKey(base.cells), original, 'the blank seed must stay unchanged');
	} finally { misCompile(soko.text); }
}

test('generator: choose counts stay literal by default', () => checkConstructionSamples({ parents: 'seed' }));
test('generator: samples use the starting board by default', () => checkConstructionSamples({ adaptive: false }));
test('generator: construction transform keeps exactly two feet', () => checkConstructionSamples({}));

// Rule goals: sokoban_basic's only rule (line 78) pushes crates.
const ICE_GAME = soko.text.replace('[ > Player | Crate ] -> [ > Player | > Crate ]',
	'[ > Player | Crate ] -> [ > Player | > Crate ]\n+ [ > Crate | Crate ] -> [ > Crate | > Crate ]\n[ Target Crate ] -> [ Target Crate ] sfx0');

test('rule goals: compiled rule lines', () => {
	misCompile(soko.text);
	assert.deepStrictEqual(C.compiledRuleLines(), { lines: [78], random: false });
});

test('rule goals: a solution trace names the rules that fired, per step', () => {
	misCompile(soko.text);
	const r = C.solve(soko.model, firstLevel.board, { strategy: 'bfs' });
	const steps = C.traceRules(soko.model, firstLevel.board, r.solution);
	assert.strictEqual(steps.length, r.solution.length + 1);
	assert.deepStrictEqual(steps[0], []);
	const summary = C.summarizeTrace(steps);
	assert.deepStrictEqual(Object.keys(summary), ['78']);
	assert(summary[78].steps > 0 && summary[78].steps <= r.solution.length);
	assert(summary[78].first >= 1);
	// The engine's own hooks are restored afterwards.
	assert(!Rule.prototype.tryApply.toString().includes('current.add'));
});

test('rule goals: command-only rules count as firing', () => {
	misCompile(ICE_GAME);
	const model = C.extractModel(ICE_GAME);
	const board = model.levels.find(l => l.board).board;
	const r = C.solve(model, board, { strategy: 'bfs' });
	const summary = C.summarizeTrace(C.traceRules(model, board, r.solution));
	assert(summary[80], 'the sfx-only rule fires when a crate sits on a target');
	misCompile(soko.text);
});

// Sokoban with one extra rule on line 79.
function withRule(rule) {
	const text = soko.text.replace('[ > Player | Crate ] -> [ > Player | > Crate ]', '[ > Player | Crate ] -> [ > Player | > Crate ]\n' + rule);
	assert(misCompile(text).ok);
	return C.extractModel(text);
}

test('rule goals: every solution pushes, so push is needed and can\'t be banned', () => {
	misCompile(soko.text);
	assert.strictEqual(C.ruleGoalSearch(soko.model, firstLevel.board, { need: [78] }).status, 'met');
	const r = C.ruleGoalSearch(soko.model, firstLevel.board, { ban: [78] });
	assert.strictEqual(r.status, 'broken');
	assert(C.validateSolution(soko.model, firstLevel.board, r.solution), 'the witness is a real solution');
	assert(C.summarizeTrace(C.traceRules(soko.model, firstLevel.board, r.solution))[78]);
	// The witness is a shortest solution (33 moves on level 1).
	assert.strictEqual(r.solution.length, C.solve(soko.model, firstLevel.board, { strategy: 'bfs' }).solution.length);
});

test('rule goals: an optional rule is neither needed nor banned', () => {
	const model = withRule('[ > Player | Wall ] -> [ > Player | ]'); // bore through walls
	const board = model.levels.find(l => l.board).board;
	assert.strictEqual(C.ruleGoalSearch(model, board, { need: [79] }).status, 'broken');
	assert.strictEqual(C.ruleGoalSearch(model, board, { ban: [79] }).status, 'broken');
	misCompile(soko.text);
});

test('rule goals: a rule that can never fire is banned only after searching everything', () => {
	const model = withRule('[ Player Target ] [ Crate Player ] -> [ Player Target ] [ ]'); // Player and Crate share a layer
	const board = model.levels.find(l => l.board).board;
	const r = C.ruleGoalSearch(model, board, { ban: [79] }, { maxExpanded: 0 });
	assert.strictEqual(r.status, 'met');
	const firstSolution = C.solve(model, board, { strategy: 'bfs', maxExpanded: 0 });
	assert(r.expanded > firstSolution.expanded, 'proving a ban explores past the first solution, to the whole level');
	assert.strictEqual(C.ruleGoalSearch(model, board, { ban: [79] }, { maxExpanded: 50 }).status, 'unknown');
	// Needing push and banning the dead rule together.
	assert.strictEqual(C.ruleGoalSearch(model, board, { need: [78], ban: [79] }).status, 'met');
	misCompile(soko.text);
});

test('rule goals: turns that change nothing still count (bumping a wall fires a cancel rule)', () => {
	const model = withRule('[ > Player | Wall ] -> cancel');
	const board = model.levels.find(l => l.board).board;
	const r = C.ruleGoalSearch(model, board, { ban: [79] });
	assert.strictEqual(r.status, 'broken');
	assert(C.summarizeTrace(C.traceRules(model, board, r.solution))[79], 'the witness bumps a wall');
	misCompile(soko.text);
});

test('rule goals: once every needed rule has fired, the search stops following that path', () => {
	misCompile(soko.text);
	const needed = C.ruleGoalSearch(soko.model, firstLevel.board, { need: [78] }, { maxExpanded: 0 });
	const plain = C.solve(soko.model, firstLevel.board, { strategy: 'bfs', maxExpanded: 0 });
	assert(needed.expanded < plain.expanded, needed.expanded + ' < ' + plain.expanded);
});


// ---- Native (WebAssembly) backend, when built (native/wasm/build_mis_wasm.sh) ----
const wasmJs = path.join(srcDir, 'js/mis/wasm/mis_native.js');
(async () => {
	if (!fs.existsSync(wasmJs)) {
		console.log('skip native backend checks (src/js/mis/wasm not built)');
	} else {
		global.MISCore = MISCore;
		const MISNative = require(path.join(srcDir, 'js/mis/mis_native.js'));
		const native = MISNative.create(await require(wasmJs)());
		misCompile(soko.text);
		test('native: attach checks object tables and agrees with JS on BFS optimum', () => {
			assert(native.attach(soko.text, soko.model).ok);
			const r = native.solve(firstLevel.board, { strategy: 'bfs', maxExpanded: 300000 });
			assert.strictEqual(r.status, 'solved');
			assert.strictEqual(r.solution.length, 33);
			// Its solution wins when replayed on the JS engine.
			const frames = C.replayFrames(soko.model, firstLevel.board, r.solution);
			C.loadBoardIntoEngine(soko.model, frames[frames.length - 1]);
			assert(C.winconditionsNow());
		});
		test('native: MIS assessment reports lanes and effort', () => {
			const r = native.assess(firstLevel.board, { timeMs: 3000, bfsFloor: 300000 });
			assert.strictEqual(r.status, 'solved');
			assert(r.lanes.portfolio > 0 && r.effort > 0 && r.effort <= r.lanes.portfolio);
			assert(r.optimal && r.length === 33);
		});
		test('native: simplify keeps backgrounds and the shortest length', () => {
			const r = native.simplify(firstLevel.board, {});
			assert(r.ok && r.changed > 0 && r.length === 33);
			for (let t = 0; t < r.board.w * r.board.h; t++) assert(C.hasBit(r.board.cells, t, soko.model.backgroundId, soko.model.stride));
			assert.strictEqual(C.solve(soko.model, r.board, { strategy: 'bfs', maxExpanded: 400000 }).solution.length, 33);
		});
		test('native: work-clock generation is reproducible', () => {
			// Same seed, same states budget: identical candidates and shortlist,
			// whatever the timing (the benchmark's --work mode relies on this).
			const program = C.parseTransform('choose 2 [ Wall ] -> [ ]\nchoose 2 [ no Wall no Crate no Player no Target ] -> [ Wall ]', soko.model);
			const trace = () => {
				const gen = MISGenerator.create({ model: soko.model, backend: native, program, base: firstLevel.board, seed: 5, keep: 8, workClock: true, baseEffort: 100 });
				const out = [];
				while (gen.work() < 400) { const r = gen.step(); if (r) out.push(r.result.effort + ':' + C.cellsKey(r.board.cells)); }
				return { out, best: gen.best(), stats: JSON.stringify(gen.stats()) };
			};
			const a = trace(), b = trace();
			assert(a.out.length > 0);
			assert.deepStrictEqual(a, b);
		});
		test('native: unsolvable boards and objects outside collision layers', () => {
			const lunar = load('demo/lunar_lockout.txt'); // Captain is in no collision layer
			assert(native.attach(lunar.text, lunar.model).ok);
			misCompile(soko.text);
			assert(native.attach(soko.text, soko.model).ok);
		});
	}
	console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
})();
