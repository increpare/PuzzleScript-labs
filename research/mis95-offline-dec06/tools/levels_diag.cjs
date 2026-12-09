// Usage: node levels_diag.cjs <src dir> <manifest> <game substring> [row index] 
// One work-clock survey run, with and without budgetLevels, printing where the work went per level.
const fs = require('fs'), path = require('path'), vm = require('vm');
const srcDir = path.resolve(process.argv[2]);
const manifest = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const want = process.argv[4], pick = +(process.argv[5] || 0), genId = process.argv[6] || null;
global.window = global;
global.document = { URL: 'mis://', body: { classList: { contains() { return false; } }, addEventListener() {}, removeEventListener() {} },
  createElement() { return { style: {}, getContext() { return null; } }; }, getElementById() { return null; } };
const files = ['js/mis/mis_shims.js', 'js/storagewrapper.js', 'js/bitvec.js', 'js/level.js', 'js/languageConstants.js',
  'js/globalVariables.js', 'js/debug.js', 'js/plugin_header_on.js', 'js/font.js', 'js/rng.js', 'js/riffwave.js',
  'js/sfxr.js', 'js/codemirror/stringstream.js', 'js/colorhelpers.js', 'js/colors.js', 'js/engine.js',
  'js/parser.js', 'js/compiler.js', 'js/soundbar.js'];
let code = '';
for (const f of files) code += '\n' + fs.readFileSync(path.join(srcDir, f), 'utf8');
code += '\nmisAfterEngineLoaded();\n' + fs.readFileSync(path.join(srcDir, 'js/mis/mis_core.js'), 'utf8');
code += '\n' + fs.readFileSync(path.join(srcDir, 'js/mis/mis_generator.js'), 'utf8');
code += '\nglobal.MISCore = MISCore; global.misCompile = misCompile; global.MISGenerator = MISGenerator;\n';
vm.runInThisContext(code, { filename: 'mis_combined.js' });
const MISNative = require(path.join(srcDir, 'js/mis/mis_native.js'));
const C = global.MISCore;
(async () => {
  const native = MISNative.create(await require(path.join(srcDir, 'js/mis/wasm/mis_native.js'))());
  const seeds = manifest.seeds.filter(s => s.game.includes(want));
  const s = seeds[pick];
  const file = path.join(srcDir, 'tests/solver_tests', s.game);
  const text = fs.readFileSync(file, 'utf8');
  global.misCompile(text);
  const model = C.extractModel(text);
  native.attach(text, model);
  const base = model.levels[s.level].board;
  const gens = manifest.generators[s.game];
  const p = genId ? gens.find(g => g.id === genId) : gens[0];
  const baseline = native.assess(base, { timeMs: 120000, primaryMaxExpanded: 150000, deterministic: true, maxExpanded: 400000, refineGate: 0, refineTimeMs: 120000 });
  console.log(`${s.game} level ${s.level} [${p.id}] ${s.benchSeconds}s  base effort ${baseline.effort}, primary ${baseline.expanded} states`);
  const VARIANTS = [['REF', null], ['LEVELS', { budgetLevels: true }], ['LEVELS shortlist reward', { budgetLevels: true, levelReward: 'shortlist' }], ['LEVELS shortlist reward + skip', { budgetLevels: true, levelReward: 'shortlist', levelSkip: true }]];
  for (const [vname, vopts] of VARIANTS) { const levels = !!vopts;
    const seen = new Map(); let calls = 0, primaryStates = 0;
    const backend = { solve: (b, o) => native.solve(b, o), assess: (b, o) => {
      const r = native.assess(b, o); calls++; primaryStates += r.expanded || 0;
      const k = C.cellsKey(b.cells); seen.set(k, (seen.get(k) || 0) + 1); return r; } };
    const gen = MISGenerator.create({ model, backend, program: C.parseTransform(p.text, model), base, seed: 11, keep: 8, baseEffort: baseline.effort,
      seedPrimaryMs: baseline.expanded / 50, workClock: true, ...(vopts || {}) });
    const efforts = [];
    while (gen.work() < s.benchSeconds * 1000) { const r = gen.step(); if (r) efforts.push(r.result.effort); }
    const st = gen.stats();
    const top = gen.best();
    console.log(`\n${vname}: lift ${(top.reduce((a, b) => a + b, 0) / 8 / baseline.effort).toFixed(2)}  top ${top.join(' ')}`);
    console.log(`  assess calls ${calls} on ${seen.size} boards, primary states ${primaryStates} of ${Math.round(gen.work() * 50)} total work; solved ${st.solved} unsolvable ${st.unsolvable} timeout ${st.timeout}`);
    const harder = efforts.filter(e => e > baseline.effort).sort((a, b) => a - b);
    const q = f => harder.length ? harder[Math.min(harder.length - 1, Math.floor(f * harder.length))] : 0;
    console.log(`  harder boards ${harder.length}: effort/base median ${(q(0.5) / baseline.effort).toFixed(2)}, 90% ${(q(0.9) / baseline.effort).toFixed(2)}, max ${(q(1) / baseline.effort).toFixed(2)}`);
    if (levels) {
      const lv = gen.levels(); const tot = lv.reduce((a, l) => a + l.ms, 0);
      for (let i = 0; i < lv.length; i++) console.log(`  level ${i}: cap ${lv[i].cap} states  pulls ${lv[i].pulls}  work ${(100 * lv[i].ms / tot).toFixed(1)}%  reward ${lv[i].reward}  reward/1000 states ${(lv[i].reward / Math.max(1e-9, lv[i].ms * 50) * 1000).toFixed(2)}  waiting ${lv[i].waiting}`);
    } else console.log(`  final budget ${Math.round(st.budgetMs * 50)} states`);
  }
})().catch(e => { console.error(e); process.exit(1); });
