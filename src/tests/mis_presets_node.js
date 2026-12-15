#!/usr/bin/env node
'use strict';

// Checks for MIS95's transform preset buttons derived from the game-wide
// static analysis (MISOptimizer.prepare -> presetFacts -> MISCore.derivePresets).
//
//   node src/tests/mis_presets_node.js

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const vm = require('node:vm');
const src = path.resolve(__dirname, '..');
globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
const files = [
	'js/mis/mis_shims.js', 'js/storagewrapper.js', 'js/bitvec.js', 'js/level.js',
	'js/languageConstants.js', 'js/globalVariables.js', 'js/debug.js', 'js/plugin_header_on.js',
	'js/font.js', 'js/rng.js', 'js/riffwave.js', 'js/sfxr.js', 'js/codemirror/stringstream.js',
	'js/colorhelpers.js', 'js/colors.js', 'js/engine.js', 'js/parser.js', 'js/compiler.js',
	'js/soundbar.js',
];
vm.runInThisContext(files.map(file => fs.readFileSync(path.join(src, file), 'utf8')).join('\n')
	+ '\nmisAfterEngineLoaded();\n'
	+ fs.readFileSync(path.join(src, 'js/mis/mis_core.js'), 'utf8')
	+ '\nglobalThis.MISCore = MISCore; globalThis.misCompile = misCompile;');
const MISTransformAnalysis = require('../js/mis/mis_transform_analysis.js');
const C = MISCore;

let passed = 0;
function test(name, fn) {
	try { fn(); passed++; console.log('ok   ' + name); }
	catch (e) { console.log('FAIL ' + name + '\n     ' + (e.stack || e)); process.exitCode = 1; }
}

const DEMOS = [
	'demo/sokoban_basic.txt', 'demo/microban.txt', 'demo/twolittlecrates1.txt', 'demo/icecrates.txt',
	'demo/heroes_of_sokoban.txt', 'tests/good_games/ALL GREEN TO BLUE.txt', 'demo/lunar_lockout.txt',
	'demo/zokoban.txt', 'demo/castlecloset.txt', 'demo/atlas shrank.txt', 'demo/notsnake.txt',
	'demo/cakemonsters.txt', 'demo/byyourside.txt', 'demo/bouncers.txt',
];

const cache = new Map();
function game(rel) {
	if (cache.has(rel)) return cache.get(rel);
	const text = fs.readFileSync(path.join(src, rel), 'utf8');
	assert(misCompile(text).ok, rel + ' should compile');
	const model = C.extractModel(text);
	const prepared = MISOptimizer.prepare(text, model);
	const facts = prepared.presetFacts;
	const g = { rel, text, model, facts, presets: C.derivePresets(model, facts) };
	cache.set(rel, g);
	return g;
}
const labels = g => g.presets.map(p => p.label);
const byLabel = (g, label) => g.presets.find(p => p.label === label);
// Whether a preset matches or places the object (`no X` only keeps a slot free).
const mentions = (p, name) => new RegExp('\\b' + name + '\\b', 'i').test(p.text.replace(/\bno\s+[\w]+/gi, ''));

function run() {
	test('the worker preparation reports preset facts for each object', () => {
		const g = game('demo/sokoban_basic.txt');
		assert(g.facts && g.facts.objects, 'presetFacts.objects');
		assert.equal(g.facts.objects.crate.moves, true);
		assert.equal(g.facts.objects.wall.moves, false);
		assert.equal(g.facts.objects.wall.static, true);
		assert.equal(g.facts.objects.background.cosmetic, true);
	});

	test('presetFacts on its own (benchmarks) gives the same facts as the worker preparation', () => {
		for (const rel of ['demo/sokoban_basic.txt', 'demo/castlecloset.txt', 'demo/icecrates.txt']) {
			const g = game(rel);
			const before = state;
			assert.deepEqual(MISOptimizer.presetFacts(g.text), g.facts, rel);
			assert.equal(state, before, rel + ': the engine state is restored');
		}
		assert.equal(MISOptimizer.presetFacts('this is not a game'), null);
	});

	test('the generator bench compares two Auto preset lists run by run', () => {
		const row = (variant, game, lift) => ({ variant, game, level: 1, generator: 'auto', rep: 0, ok: true, baseEffort: 100,
			top: new Array(8).fill(100 * lift), secs: 1, assessed: 10, harder: 1, drift: 1 });
		const games = Array.from({ length: 12 }, (_, i) => 'g' + i);
		const file = path.join(os.tmpdir(), 'mis_presets_bench_score_' + process.pid + '.json');
		fs.writeFileSync(file, JSON.stringify({ variants: [{ name: 'text', auto: true }, { name: 'analysed', auto: true, presets: 'analysed' }],
			rows: games.flatMap(g => [row('text', g, 2), row('analysed', g, 4)]) }));
		try {
			const out = execFileSync(process.execPath, [path.join(__dirname, 'mis_generator_bench_node.js'), 'score', file]).toString();
			assert.match(out, /analysed\s+score\s+\+100\.0%.*BETTER/, out);
			assert.doesNotMatch(out, /vs average transform/, out);
		} finally { fs.unlinkSync(file); }
	});

	test('every derived preset parses, with unique ids, on every demo', () => {
		for (const rel of DEMOS) {
			const g = game(rel);
			assert(g.presets.length > 0, rel + ' has presets');
			const ids = new Set();
			for (const p of g.presets) {
				assert.deepEqual(C.parseTransform(p.text, g.model).errors, [], rel + ': ' + p.label + '\n' + p.text);
				assert(!ids.has(p.id), rel + ': duplicate id ' + p.id);
				ids.add(p.id);
			}
		}
	});

	test('without facts the presets are the text-derived ones', () => {
		const g = game('demo/sokoban_basic.txt');
		assert.deepEqual(C.derivePresets(g.model).map(p => p.label),
			['Shuffle movers', 'Add/remove Wall', 'Swap a Target/Crate pair', 'Backward design', 'A bit of everything']);
	});

	test('Sokoban: walls get add, remove and add/remove buttons', () => {
		const g = game('demo/sokoban_basic.txt');
		for (const label of ['Add/remove Wall', 'Add Wall', 'Remove Wall']) assert(labels(g).includes(label), label + ' in ' + labels(g));
		assert(!mentions(byLabel(g, 'Add Wall'), 'Wall\\s*\\]\\s*->\\s*\\[\\s*\\]'), 'Add Wall only adds');
	});

	test('Sokoban: crates can be added and removed; targets and the player can be moved', () => {
		const g = game('demo/sokoban_basic.txt');
		for (const label of ['Add/remove Crate', 'Add Crate', 'Remove Crate', 'Move a Target', 'Move the Player']) {
			assert(labels(g).includes(label), label + ' in ' + labels(g));
		}
		assert(labels(g).includes('Swap a Target/Crate pair') && labels(g).includes('Backward design'));
	});

	test('Move the Player keeps a one-player level at one player', () => {
		for (const rel of ['demo/sokoban_basic.txt', 'demo/icecrates.txt', 'demo/zokoban.txt']) {
			const g = game(rel);
			const p = g.presets.find(x => x.id === 'teleport-player');
			assert(p, rel + ' has Move the Player: ' + labels(g));
			const key = g.model.playerIds.slice().sort((a, b) => a - b).join(',');
			const facts = MISTransformAnalysis.analyzeTransform(g.model, C.parseTransform(p.text, g.model)).classes[key];
			assert(facts.keeps_one, rel + ': ' + p.text);
		}
	});

	test('Sokoban: every preset changes the first level', () => {
		const g = game('demo/sokoban_basic.txt');
		const board = g.model.levels.find(l => l.board).board;
		const rng = C.makeRng(7);
		for (const p of g.presets) {
			const prog = C.parseTransform(p.text, g.model);
			let changed = false;
			for (let i = 0; i < 20 && !changed; i++) changed = !C.boardsEqual(C.runTransform(g.model, prog, board, null, rng), board);
			assert(changed, p.label + ' never changed the board');
		}
	});

	test('Ice Crates: no buttons for objects only rules make', () => {
		const g = game('demo/icecrates.txt');
		for (const name of ['Water2', 'Water3', 'Water4', 'Water5', 'Water6', 'StillCrate', 'PlayerL', 'FilledWater']) {
			for (const p of g.presets) {
				if (p.id === 'mix') continue;
				assert(!mentions(p, name), p.label + ' mentions ' + name);
			}
		}
	});

	test('Ice Crates: wall pieces are not movers, and walls get buttons', () => {
		const g = game('demo/icecrates.txt');
		const move = g.presets.find(p => p.id === 'move');
		assert(move && !mentions(move, 'Wall_\\d+'), move && move.text);
		assert(g.presets.some(p => /^Add\/remove Wall/.test(p.label)), labels(g).join(', '));
	});

	test('Castle Closet: interchangeable wall pieces share their buttons', () => {
		const g = game('demo/castlecloset.txt');
		const walls = g.presets.filter(p => /^Add\/remove Wall/i.test(p.label));
		assert.equal(walls.length, 1, labels(g).join(', '));
		const prog = C.parseTransform(walls[0].text, g.model);
		const removes = new Set(prog.statements[0].alts.flatMap(alt => alt.lhs.flat(2).filter(t => !t.neg).flatMap(t => t.ids || [])));
		for (const piece of ['wallv', 'wallh', 'wallendv']) assert(removes.has(g.model.names[piece].ids[0]), piece + ' removable: ' + walls[0].text);
		assert(g.presets.filter(p => /^Add\/remove /.test(p.label)).length < 30, labels(g).join(', '));
	});

	test('Cake Monsters: walls on their own layer, cakes from the win condition, recoloured monsters', () => {
		const g = game('demo/cakemonsters.txt');
		assert(labels(g).includes('Add/remove Wall'), labels(g).join(', '));
		assert(g.presets.some(p => p.id === 'no-cake'), labels(g).join(', '));
		assert(labels(g).includes('Add Cake') && labels(g).includes('Remove Cake'), labels(g).join(', '));
		assert(g.presets.some(p => p.id === 'recolor-monster'), labels(g).join(', '));
	});

	test('Two Little Crates: crates can be recoloured or swapped', () => {
		const g = game('demo/twolittlecrates1.txt');
		const recolor = g.presets.find(p => p.id === 'recolor-crate');
		assert(recolor, labels(g).join(', '));
		assert(mentions(recolor, 'OrangeCrate') && mentions(recolor, 'BlueCrate'));
		assert(g.presets.some(p => p.id === 'swap-crate'), labels(g).join(', '));
	});

	test('Heroes of Sokoban: heroes recoloured, goals moved, crates added', () => {
		const g = game('demo/heroes_of_sokoban.txt');
		assert(g.presets.some(p => p.id === 'recolor-player'), labels(g).join(', '));
		assert(labels(g).includes('Move a Goal'), labels(g).join(', '));
		assert(labels(g).includes('Add/remove Crate'), labels(g).join(', '));
	});

	test('Atlas Shrank: no buttons for rule-made helpers', () => {
		const g = game('demo/atlas shrank.txt');
		for (const name of ['H_grav', 'H_drop', 'H_step', 'ShadowDoor', 'Shadowcrate', 'Heldcrate']) {
			for (const p of g.presets) assert(!mentions(p, name), p.label + ' mentions ' + name);
		}
	});
}

(async function main() {
	const { buildMisOptimizer } = await import('../../scripts/build-mis-optimizer.mjs');
	await buildMisOptimizer();
	vm.runInThisContext(fs.readFileSync(path.join(src, 'js/semantic_compile.js'), 'utf8'));
	vm.runInThisContext(fs.readFileSync(path.join(src, 'js/mis/mis_optimizer_bundle.js'), 'utf8'));
	run();
	console.log(passed + ' passed' + (process.exitCode ? ', some failed' : ''));
})().catch(e => { console.error(e); process.exitCode = 1; });
