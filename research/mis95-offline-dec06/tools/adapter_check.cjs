// Checks the desktop adapter against the current generator source:
//  1. every option set applies all of its text replacements;
//  2. the default async adaptation produces the same run as the plain generator
//     (same boards, same shortlist, same per-transform statistics) on real
//     Sokoban assessments with the work clock.
//   node adapter_check.cjs <repo root>
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const root = path.resolve(process.argv[2]); const srcDir = path.join(root, 'src');
global.window = global;
global.document = { URL: 'mis://', body: { classList: { contains() { return false; } }, addEventListener() {}, removeEventListener() {} }, createElement() { return { style: {}, getContext() { return null; } }; }, getElementById() { return null; } };
const files = ['js/mis/mis_shims.js', 'js/storagewrapper.js', 'js/bitvec.js', 'js/level.js', 'js/languageConstants.js', 'js/globalVariables.js', 'js/debug.js', 'js/plugin_header_on.js', 'js/font.js', 'js/rng.js', 'js/riffwave.js', 'js/sfxr.js', 'js/codemirror/stringstream.js', 'js/colorhelpers.js', 'js/colors.js', 'js/engine.js', 'js/parser.js', 'js/compiler.js', 'js/soundbar.js'];
let code = ''; for (const f of files) code += '\n' + fs.readFileSync(path.join(srcDir, f), 'utf8');
code += '\nmisAfterEngineLoaded();\n' + fs.readFileSync(path.join(srcDir, 'js/mis/mis_core.js'), 'utf8') + '\n' + fs.readFileSync(path.join(srcDir, 'js/mis/mis_generator.js'), 'utf8');
code += '\nglobal.MISCore = MISCore; global.misCompile = misCompile; global.MISGenerator = MISGenerator;\n';
vm.runInThisContext(code, { filename: 'mis_combined.js' });
const C = MISCore;
const { loadAsyncGenerator, SUPPORTED } = require(path.join(root, 'desktop/mis/backend/tools/async-mis-generator.cjs'));
const genFile = path.join(srcDir, 'js/mis/mis_generator.js');
const sets = [{}, { boundedDiscovery: true }, { observeScoringState: true }, { incrementalWork: true }, { incrementalWork: true, priorityRefinement: true }, { incrementalWork: true, priorityRefinement: true, validFeedback: true }, { boundedDiscovery: true, observeScoringState: true, incrementalWork: true, priorityRefinement: true, validFeedback: true }];
for (const o of sets) { const a = loadAsyncGenerator(genFile, C, undefined, o); console.log('adapts  ' + (Object.keys(o).join('+') || 'default') + ': ' + a.identity.edits.length + ' edits'); }
console.log('pinned hash ' + SUPPORTED.slice(0, 12) + '… matches the source');

(async () => {
	const text = fs.readFileSync(path.join(srcDir, 'demo/sokoban_basic.txt'), 'utf8');
	assert(misCompile(text).ok);
	const model = C.extractModel(text);
	const base = model.levels.find(l => l.board).board;
	const presets = C.derivePresets(model);
	const programs = presets.map((p, i) => ({ id: 'p' + i, program: C.parseTransform(p.text, model) })).filter(p => !p.program.errors.length);
	assert(programs.length > 1, 'several Auto transforms');
	const baseR = C.assess(model, base, { maxExpanded: 200000, timeMs: -1 });
	const backend = { assess(board, o) { return C.assess(model, board, Object.assign({}, o, { timeMs: -1, maxExpanded: 4000 })); }, solve(board, o) { return C.solve(model, board, Object.assign({}, o, { timeMs: -1, maxExpanded: 4000 })); } };
	const opts = () => ({ model, backend, base, program: programs[0].program, programs, seed: 7, keep: 8, workClock: true, baseEffort: baseR.effort });
	const sync = MISGenerator.create(opts());
	const adapted = loadAsyncGenerator(genFile, C).generator.create(opts());
	const a = [], b = [];
	for (let i = 0; i < 1500; i++) { const f = sync.step(); a.push(f ? C.cellsKey(f.board.cells) + ':' + f.result.effort : ''); }
	for (let i = 0; i < 1500; i++) { const f = await adapted.step(); b.push(f ? C.cellsKey(f.board.cells) + ':' + f.result.effort : ''); }
	assert.deepStrictEqual(b, a, 'same candidates in the same order');
	assert.deepStrictEqual(Array.from(adapted.best()), Array.from(sync.best()));
	assert.deepStrictEqual(JSON.parse(JSON.stringify(adapted.transforms())), JSON.parse(JSON.stringify(sync.transforms())));
	const tr = sync.transforms();
	console.log('equivalent: 1500 steps, ' + a.filter(Boolean).length + ' solved, base effort ' + baseR.effort + ', shortlist ' + JSON.stringify(sync.best()));
	console.log('transforms: ' + tr.map(t => t.id + ' ms=' + t.ms + ' reward=' + (+t.reward).toFixed(2) + ' pulls=' + t.pulls).join('; '));
})().catch(e => { console.error('FAIL', e.stack || e); process.exit(1); });
