#!/usr/bin/env node
'use strict';

// Which transform presets are worth a button? Runs candidate preset families
// (src/tests/mis_preset_candidates.js: the app's analysed presets plus new
// ones) on the generator benchmark levels
// (src/tests/mis_generator_bench_seeds.json, each with its frozen time).
//
//   node src/tests/mis_preset_candidates_node.js plan [--full] [--game SUBSTR] [--out plan.json]
//   node src/tests/mis_preset_candidates_node.js solo --plan plan.json [--cap 2] [--family REGEX] [--time-scale 1] [--seed 11] [--out solo.json]
//   node src/tests/mis_preset_candidates_node.js report solo.json [--min-games 8]
//   node src/tests/mis_preset_candidates_node.js auto --plan plan.json --list 'NAME=JSON'... [--repeats 1] [--time-scale 1] [--out auto.json]
//   node src/tests/mis_preset_candidates_node.js lists auto.json... [--ref NAME]
//   node src/tests/mis_preset_candidates_node.js compact in.json out.json
//
// plan:   every candidate preset of every benchmark level (--full: all 319
//         levels, otherwise one per game), with whether it can change that
//         level at all (out of 40 tries) and how many different boards it
//         made. Prints how many games and levels each family applies to.
// solo:   each applicable candidate alone on each level for the level's time,
//         at most --cap per family and level (the ones that made the most
//         different boards). Scored like the generator benchmark: lift = mean
//         effort of the 8-slot shortlist / the level's own effort.
// report: per family: games covered, score (geometric mean lift, per game
//         first), how often it found something harder, how often it was among
//         a level's best, solution length of what it found, drift.
// auto:   the app's Auto mode over preset lists, side by side on the same
//         levels. A list is {"families": REGEX, "drop": REGEX, "plus": REGEX,
//         "new": false, "applicable": true, "cap": N, "first": [family...]}:
//         families to take / leave out, the new families to take (default
//         all; "new": false for none), only presets that can change the
//         level, at most N per family, and families to put first (Auto warms
//         up in list order). Writes rows the benchmark's
//         scorer reads: node src/tests/mis_generator_bench_node.js score auto.json
// lists:  the Auto lists of one or more runs side by side: score, fresh score,
//         each against the first (or --ref) run by run, and what each family
//         earned and the time it got.
// compact: a smaller copy of a result file to keep (docs/benchmarks).
//
// Jobs run on worker threads (--jobs, default = cores) with a hard deadline.

const fs = require('fs');
const os = require('os');
const vm = require('vm');
const path = require('path');
const { Worker, isMainThread, parentPort } = require('worker_threads');

const srcDir = path.join(__dirname, '..');
const CORPUS = path.join(srcDir, 'tests/solver_tests');
const MANIFEST = path.join(srcDir, 'tests/mis_generator_bench_seeds.json');
const LIFT_FLOOR = 1 / 16;

/////////////////////////////////////////////////////////////////////
// Worker: engine + core + generator + native + static analysis
/////////////////////////////////////////////////////////////////////

if (!isMainThread) {
	global.window = global;
	global.document = {
		URL: 'mis://', body: { classList: { contains() { return false; } }, addEventListener() {}, removeEventListener() {} },
		createElement() { return { style: {}, getContext() { return null; } }; }, getElementById() { return null; },
	};
	const files = [
		'js/mis/mis_shims.js', 'js/storagewrapper.js', 'js/bitvec.js', 'js/level.js', 'js/languageConstants.js',
		'js/globalVariables.js', 'js/debug.js', 'js/plugin_header_on.js', 'js/font.js', 'js/rng.js', 'js/riffwave.js',
		'js/sfxr.js', 'js/codemirror/stringstream.js', 'js/colorhelpers.js', 'js/colors.js', 'js/engine.js',
		'js/parser.js', 'js/compiler.js', 'js/soundbar.js',
	];
	let code = '';
	for (const f of files) code += '\n' + fs.readFileSync(path.join(srcDir, f), 'utf8');
	code += '\nmisAfterEngineLoaded();\n' + fs.readFileSync(path.join(srcDir, 'js/mis/mis_core.js'), 'utf8');
	code += '\n' + fs.readFileSync(path.join(srcDir, 'js/mis/mis_generator.js'), 'utf8');
	code += '\nglobal.MISCore = MISCore; global.misCompile = misCompile; global.MISGenerator = MISGenerator;\n';
	vm.runInThisContext(code, { filename: 'mis_combined.js' });
	vm.runInThisContext(fs.readFileSync(path.join(srcDir, 'js/semantic_compile.js'), 'utf8'));
	vm.runInThisContext(fs.readFileSync(path.join(srcDir, 'js/mis/mis_optimizer_bundle.js'), 'utf8') + '\nglobal.MISOptimizer = MISOptimizer;\n');
	const { analyzeCompiledState } = require(path.join(srcDir, 'js/static_analysis.js'));
	const Candidates = require('./mis_preset_candidates.js');
	const MISNative = require(path.join(srcDir, 'js/mis/mis_native.js'));
	const C = global.MISCore;
	const nativeP = require(path.join(srcDir, 'js/mis/wasm/mis_native.js'))().then(M => MISNative.create(M));
	let cached = null;

	async function game(file) {
		if (cached && cached.file === file) return cached;
		const native = await nativeP;
		const text = fs.readFileSync(file, 'utf8');
		if (!global.misCompile(text).ok) return (cached = { file, reason: 'js compile failed' });
		const model = C.extractModel(text);
		if (!model) return (cached = { file, reason: 'no model' });
		const attached = native.attach(text, model);
		if (!attached.ok) return (cached = { file, reason: attached.reason });
		return (cached = { file, model, text, native });
	}

	// The game's candidate presets (once per game).
	function candidatesOf(g) {
		if (g.candidates) return g.candidates;
		const facts = global.MISOptimizer.presetFacts(g.text);
		if (!facts) throw new Error('static analysis failed');
		const semantic = psCompileSemantic(g.text, true);
		const report = analyzeCompiledState(semantic.state, { arbitraryBoards: true,
			familyFilter: ['mergeability', 'movement_action', 'win_relevance', 'count_layer_invariants'] });
		g.relations = Candidates.ruleRelations(report);
		g.candidates = Candidates.candidates(C, g.model, facts, g.relations);
		return g.candidates;
	}

	parentPort.on('message', async (job) => {
		try {
			const g = await game(job.file);
			if (g.reason) { parentPort.postMessage({ id: job.id, ok: false, reason: g.reason }); return; }
			const base = g.model.levels[job.level].board;
			if (job.type === 'plan') {
				const list = candidatesOf(g).map((p) => {
					const program = C.parseTransform(p.text, g.model);
					const entry = { id: p.id, family: p.family, label: p.label, isNew: p.isNew, text: p.text };
					if (program.errors.length || !program.statements.length) { entry.error = program.errors.length ? program.errors[0].message : 'empty'; entry.distinct = 0; return entry; }
					// Can it change this level, and into how many different boards?
					const rng = C.makeRng(12345), seen = new Set(), baseKey = C.cellsKey(base.cells);
					for (let i = 0; i < 40; i++) { const k = C.cellsKey(C.runTransform(g.model, program, base, null, rng).cells); if (k !== baseKey) seen.add(k); }
					entry.distinct = seen.size;
					return entry;
				});
				parentPort.postMessage({ id: job.id, ok: true, candidates: list, relations: g.relations, cells: base.w * base.h });
				return;
			}
			if (job.type === 'run') {
				const baseline = g.native.assess(base, { timeMs: 3000, maxExpanded: 400000, refineGate: 0 });
				const baseEffort = baseline.status === 'solved' ? baseline.effort : 0;
				const programs = job.transforms.map(t => ({ id: t.id, program: C.parseTransform(t.text, g.model) }))
					.filter(t => !t.program.errors.length && t.program.statements.length);
				if (!programs.length) { parentPort.postMessage({ id: job.id, ok: false, reason: 'no usable transform' }); return; }
				const gen = MISGenerator.create({ model: g.model, backend: g.native, program: programs[0].program, programs: programs.length > 1 ? programs : undefined,
					base, seed: job.seed, keep: 8, baseEffort, seedPrimaryMs: baseline.status === 'solved' ? baseline.primaryMs : undefined });
				const solvable = new Set(), harder = new Set();
				const found = []; // { effort, length, board }, hardest first, at most 8
				// The hardest boards the level's own solution does not solve ("fresh"):
				// removing walls can raise effort while the old solution still works.
				const baseSolution = baseline.status === 'solved' ? baseline.solution : null;
				const fresh = [];
				const t0 = Date.now();
				let exhaustedAt = null;
				while (Date.now() - t0 < job.seconds * 1000) {
					// A preset on its own with few boards to make runs out of new ones: stop
					// there. (Auto runs its whole time, as the app does.)
					if (programs.length === 1 && gen.exhausted()) { exhaustedAt = (Date.now() - t0) / 1000; break; }
					const r = gen.step();
					if (!r) continue;
					const key = C.cellsKey(r.board.cells);
					if (solvable.has(key)) continue;
					solvable.add(key);
					if (r.result.effort > baseEffort) harder.add(key);
					found.push({ effort: r.result.effort, length: r.result.length || 0, board: r.board });
					found.sort((a, b) => b.effort - a.effort);
					if (found.length > 8) found.length = 8;
					if (baseSolution && (fresh.length < 8 || r.result.effort > fresh[fresh.length - 1]) && !C.validateSolution(g.model, r.board, baseSolution)) {
						fresh.push(r.result.effort);
						fresh.sort((a, b) => b - a);
						if (fresh.length > 8) fresh.length = 8;
					}
				}
				const st = gen.stats();
				const assessed = st.solved + st.unsolvable + st.timeout;
				parentPort.postMessage({ id: job.id, ok: true, secs: (Date.now() - t0) / 1000, exhaustedAt, baseEffort, baseLength: baseline.status === 'solved' ? baseline.length : 0,
					top: gen.best().slice(), topLength: found.map(f => f.length), drift: gen.drift(),
					topFresh: baseSolution ? fresh : undefined, topSurvives: baseSolution ? found.map(f => C.validateSolution(g.model, f.board, baseSolution)) : undefined, transforms: programs.length > 1 ? gen.transforms() : undefined,
					samples: st.generated + st.duplicates + st.unchanged, assessed, solved: st.solved, timeouts: st.timeout,
					solvedPct: assessed ? st.solved / assessed : 0, newSolvable: solvable.size, harder: harder.size });
				return;
			}
		} catch (e) {
			parentPort.postMessage({ id: job.id, ok: false, reason: 'threw: ' + (e && e.message || e) });
		}
	});
	return;
}

/////////////////////////////////////////////////////////////////////
// Main
/////////////////////////////////////////////////////////////////////

const args = process.argv.slice(2);
const mode = args[0];
function arg(name, dflt) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; }
function argAll(name) { const out = []; for (let i = 0; i < args.length; i++) if (args[i] === name) out.push(args[i + 1]); return out; }
const JOBS = +arg('--jobs', os.cpus().length);

function makePool(size) {
	const slots = [], queue = [];
	let nextId = 1;
	function spawn(slot) {
		slot.worker = new Worker(__filename);
		slot.busy = null;
		slot.worker.on('message', (m) => {
			const job = slot.busy;
			if (!job || m.id !== job.id) return;
			clearTimeout(job.timer); slot.busy = null; job.resolve(m); pump();
		});
		slot.worker.on('error', (e) => {
			const job = slot.busy;
			slot.busy = null;
			if (job) { clearTimeout(job.timer); job.resolve({ id: job.id, ok: false, reason: 'worker error: ' + e.message }); }
			spawn(slot); pump();
		});
	}
	for (let i = 0; i < size; i++) { const s = {}; spawn(s); slots.push(s); }
	function pump() {
		for (const slot of slots) {
			if (slot.busy || !queue.length) continue;
			const job = queue.shift();
			slot.busy = job;
			job.timer = setTimeout(() => {
				const j = slot.busy;
				slot.busy = null;
				slot.worker.removeAllListeners(); slot.worker.terminate(); spawn(slot);
				if (j) j.resolve({ id: j.id, ok: false, hung: true, reason: 'hung: exceeded ' + j.deadlineMs + 'ms' });
				pump();
			}, job.deadlineMs);
			slot.worker.postMessage(job.msg);
		}
	}
	return {
		run(msg, deadlineMs) { return new Promise((resolve) => { const id = nextId++; queue.push({ id, msg: Object.assign({ id }, msg), deadlineMs, resolve }); pump(); }); },
		close() { slots.forEach(s => s.worker.terminate()); },
	};
}

function quickSet(seeds) {
	// One level per game: the one with the median seed effort (as the generator benchmark's --quick).
	const byGame = {};
	for (const s of seeds) (byGame[s.game] || (byGame[s.game] = [])).push(s);
	return Object.values(byGame).map((l) => { l = l.slice().sort((a, b) => a.baseEffort - b.baseEffort || a.level - b.level); return l[(l.length - 1) >> 1]; });
}
const mean = x => x.reduce((a, b) => a + b, 0) / x.length;
const median = (x) => { const s = x.slice().sort((a, b) => a - b); return s.length ? s[(s.length - 1) >> 1] : NaN; };
function lift(r) { return Math.max(LIFT_FLOOR, (r.top || []).reduce((a, b) => a + b, 0) / 8 / r.baseEffort); }

async function plan() {
	const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
	let seeds = args.includes('--full') ? manifest.seeds : quickSet(manifest.seeds);
	const only = arg('--game', null);
	if (only) seeds = seeds.filter(s => s.game.toLowerCase().includes(only.toLowerCase()));
	const out = arg('--out', 'mis_preset_candidates_plan.json');
	const pool = makePool(JOBS);
	let done = 0;
	// By game, so each worker compiles and analyses a game once.
	const levels = await Promise.all(seeds.map(s => pool.run({ type: 'plan', file: path.join(CORPUS, s.game), level: s.level }, 180000).then((m) => {
		if (++done % 25 === 0 || done === seeds.length) process.stderr.write(`  planned ${done}/${seeds.length}\n`);
		return { game: s.game, level: s.level, seconds: s.benchSeconds, baseEffort: s.baseEffort, cells: m.cells, ok: !!m.ok, reason: m.ok ? undefined : m.reason,
			relations: m.relations, candidates: m.candidates || [] };
	})));
	pool.close();
	fs.writeFileSync(out, JSON.stringify({ kind: 'mis_preset_candidates_plan', generated_at: new Date().toISOString(), full: args.includes('--full'), levels }) + '\n');
	const failed = levels.filter(l => !l.ok);
	if (failed.length) console.log('failed: ' + failed.map(l => l.game + ' (' + l.reason + ')').join(', '));
	const errors = new Set();
	levels.forEach(l => l.candidates.forEach((c) => { if (c.error) errors.add(c.family + ': ' + c.error); }));
	if (errors.size) console.log('transform errors:\n  ' + Array.from(errors).join('\n  '));
	coverage(levels);
	console.log('wrote ' + out);
}

function coverage(levels) {
	const fam = {};
	const games = new Set(levels.map(l => l.game));
	for (const l of levels) {
		const seen = {};
		for (const c of l.candidates) {
			const f = fam[c.family] || (fam[c.family] = { isNew: c.isNew, games: new Set(), gamesApplicable: new Set(), levels: 0, levelsApplicable: 0, presets: 0, applicable: 0, distinct: [] });
			f.presets++; f.games.add(l.game);
			if (c.distinct > 0) { f.applicable++; f.gamesApplicable.add(l.game); f.distinct.push(c.distinct); }
			if (!seen[c.family]) { seen[c.family] = 1; f.levels++; }
			if (c.distinct > 0 && seen[c.family] === 1) { seen[c.family] = 2; f.levelsApplicable++; }
		}
	}
	const per = levels.map(l => l.candidates.filter(c => !c.isNew).length), perApp = levels.map(l => l.candidates.filter(c => !c.isNew && c.distinct > 0).length);
	console.log(`${levels.length} levels, ${games.size} games. The app's presets per level: median ${median(per)}, max ${Math.max(...per)}; ` +
		`that can change the level: median ${median(perApp)}, max ${Math.max(...perApp)} (${Math.round(100 * perApp.reduce((a, b) => a + b, 0) / per.reduce((a, b) => a + b, 0))}% of all)`);
	console.log('\nfamily                 new  games  games it can act in  presets/level  share applicable  median boards of 40');
	Object.keys(fam).sort((a, b) => fam[b].gamesApplicable.size - fam[a].gamesApplicable.size || (a < b ? -1 : 1)).forEach((k) => {
		const f = fam[k];
		console.log(`${k.padEnd(22)} ${(f.isNew ? 'new' : '').padEnd(4)} ${String(f.games.size).padStart(5)} ${String(f.gamesApplicable.size).padStart(20)} ${(f.presets / f.levels).toFixed(1).padStart(14)} ${(Math.round(100 * f.applicable / f.presets) + '%').padStart(17)} ${String(median(f.distinct)).padStart(20)}`);
	});
}

function loadPlan() {
	const file = arg('--plan', null);
	if (!file) throw new Error('--plan plan.json is required');
	return JSON.parse(fs.readFileSync(file, 'utf8'));
}

async function solo() {
	const p = loadPlan();
	const capN = +arg('--cap', 2), timeScale = +arg('--time-scale', 1), seed = +arg('--seed', 11);
	const famRe = arg('--family', null) ? new RegExp(arg('--family', null)) : null;
	const out = arg('--out', 'mis_preset_candidates_solo.json');
	const tasks = [];
	for (const l of p.levels) {
		const byFam = {};
		for (const c of l.candidates) {
			if (!(c.distinct > 0) || (famRe && !famRe.test(c.family))) continue;
			(byFam[c.family] || (byFam[c.family] = [])).push(c);
		}
		for (const f of Object.keys(byFam)) {
			// The instances that made the most different boards on this level.
			byFam[f].sort((a, b) => b.distinct - a.distinct);
			for (const c of byFam[f].slice(0, capN)) tasks.push({ l, c });
		}
	}
	const threadSeconds = tasks.reduce((t, x) => t + x.l.seconds * timeScale, 0);
	process.stderr.write(`${tasks.length} runs on ${p.levels.length} levels, ${JOBS} threads: at most ~${Math.round(threadSeconds / JOBS / 60)} min\n`);
	const pool = makePool(JOBS);
	let done = 0;
	const rows = await Promise.all(tasks.map(({ l, c }) => pool.run({ type: 'run', file: path.join(CORPUS, l.game), level: l.level,
		transforms: [{ id: c.id, text: c.text }], seconds: l.seconds * timeScale, seed }, (l.seconds * timeScale + 60) * 1000).then((m) => {
		if (++done % 100 === 0 || done === tasks.length) process.stderr.write(`  ${done}/${tasks.length}\n`);
		return Object.assign({ game: l.game, level: l.level, seed, seconds: l.seconds * timeScale, family: c.family, label: c.label, isNew: c.isNew, distinct: c.distinct }, m, { id: c.id });
	})));
	pool.close();
	fs.writeFileSync(out, JSON.stringify({ kind: 'mis_preset_candidates_solo', generated_at: new Date().toISOString(), cap: capN, time_scale: timeScale, seed, threads: JOBS,
		machine: { cpu: os.cpus()[0].model, cores: os.cpus().length }, rows }) + '\n');
	console.log('wrote ' + out);
	report([out]);
}

// Per family, over the games it ran in. A family's value on a level is the
// mean log lift of its instances there (at most --cap), and on a game the mean
// over the game's levels.
function freshLift(r) { return Math.max(LIFT_FLOOR, (r.topFresh || []).reduce((a, b) => a + b, 0) / 8 / r.baseEffort); }
function report(files) {
	const minGames = +arg('--min-games', 1);
	const rows = [];
	for (const f of files) for (const r of JSON.parse(fs.readFileSync(f, 'utf8')).rows) if (r.ok && r.baseEffort > 0) rows.push(r);
	const hasFresh = rows.some(r => r.topFresh);
	const levelKey = r => r.game + '#' + r.level + '#' + (r.seed || 0);
	const levels = {};
	for (const r of rows) {
		const L = levels[levelKey(r)] || (levels[levelKey(r)] = { game: r.game, fam: {}, rows: [] });
		(L.fam[r.family] || (L.fam[r.family] = [])).push(r);
		L.rows.push(r);
	}
	const nLevels = Object.keys(levels).length;
	const sum8 = list => list.slice().sort((a, b) => b - a).slice(0, 8).reduce((a, b) => a + b, 0);
	const famStat = {};
	for (const L of Object.values(levels)) {
		const value = {};
		for (const f of Object.keys(L.fam)) value[f] = mean(L.fam[f].map(r => Math.log(lift(r))));
		const sorted = Object.values(value).sort((a, b) => b - a);
		const best = sorted[0], third = sorted[Math.min(2, sorted.length - 1)], med = median(sorted);
		// The level's pooled shortlist: the 8 hardest boards any family found.
		const all = [];
		for (const r of L.rows) for (const e of r.top || []) all.push({ e, f: r.family });
		all.sort((x, y) => y.e - x.e);
		const pooled = all.slice(0, 8), total = pooled.reduce((t, x) => t + x.e, 0);
		for (const f of Object.keys(L.fam)) {
			const S = famStat[f] || (famStat[f] = { isNew: L.fam[f][0].isNew, games: {}, fresh: {}, runs: 0, harder: 0, top3: 0, best: 0, levels: 0, vsMedian: [], lenRatio: [], drift: [], solved: [],
				exhausted: 0, full: 0, share: 0, loss: 0, survives: [], cps: [], waste: [], timeouts: [], dryAt: [] });
			(S.games[L.game] || (S.games[L.game] = [])).push(value[f]);
			if (hasFresh) (S.fresh[L.game] || (S.fresh[L.game] = [])).push(mean(L.fam[f].filter(r => r.topFresh).map(r => Math.log(freshLift(r)))));
			S.levels++;
			if (value[f] >= third) S.top3++;
			if (value[f] >= best) S.best++;
			S.vsMedian.push(value[f] - med);
			S.share += pooled.filter(x => x.f === f).length / 8;
			S.loss += total > 0 ? 1 - sum8(all.filter(x => x.f !== f).map(x => x.e)) / total : 0;
			for (const r of L.fam[f]) {
				S.runs++;
				if (r.harder > 0) S.harder++;
				if (r.exhaustedAt !== null && r.exhaustedAt !== undefined) { S.exhausted++; S.dryAt.push(r.exhaustedAt / r.seconds); }
				if ((r.top || []).length >= 8) S.full++;
				if (r.drift > 0) S.drift.push(r.drift);
				S.solved.push(r.solvedPct);
				if (r.secs > 0) S.cps.push(r.assessed / r.secs);
				if (r.samples > 0) S.waste.push(1 - r.assessed / r.samples);
				if (r.assessed > 0) S.timeouts.push(r.timeouts / r.assessed);
				if (r.baseLength > 0 && r.topLength && r.topLength.length) S.lenRatio.push(mean(r.topLength) / r.baseLength);
				if (r.topSurvives && r.topSurvives.length) S.survives.push(r.topSurvives.filter(Boolean).length / r.topSurvives.length);
			}
		}
	}
	const gm = games => Math.exp(mean(Object.values(games).map(v => mean(v.filter(x => !Number.isNaN(x)))).filter(x => !Number.isNaN(x))));
	const list = Object.keys(famStat).map((f) => {
		const S = famStat[f];
		return Object.assign({ family: f, nGames: Object.keys(S.games).length, score: gm(S.games), freshScore: hasFresh ? gm(S.fresh) : NaN }, S);
	}).filter(x => x.nGames >= minGames).sort((a, b) => b.score - a.score);
	const pct = (a, b) => (b ? Math.round(100 * a / b) + '%' : '-');
	const p0 = x => (x.length ? Math.round(100 * median(x)) + '%' : '-');
	console.log(`\n${nLevels} levels, ${rows.length} runs.`);
	console.log('score: geometric mean lift (mean effort of the 8-slot shortlist / the level\'s own effort), per game first.');
	console.log('fresh: the same, counting only boards the level\'s own solution does not solve. old sol.: share of the shortlist it still solves.');
	console.log('vs median: against the median family on the same level. top 3 / best: share of its levels where it is among the three best families / the best.');
	console.log('\nfamily                 new  games  score  fresh  vs median  found harder  top 3  best  full list  old sol.  length x  drift');
	for (const x of list) {
		console.log(`${x.family.padEnd(22)} ${(x.isNew ? 'new' : '').padEnd(4)} ${String(x.nGames).padStart(5)} ${x.score.toFixed(2).padStart(6)} ${(hasFresh ? x.freshScore.toFixed(2) : '-').padStart(6)} ${('x' + Math.exp(mean(x.vsMedian)).toFixed(2)).padStart(10)} ` +
			`${pct(x.harder, x.runs).padStart(13)} ${pct(x.top3, x.levels).padStart(6)} ${pct(x.best, x.levels).padStart(5)} ${pct(x.full, x.runs).padStart(10)} ${(x.survives.length ? Math.round(100 * mean(x.survives)) + '%' : '-').padStart(9)} ` +
			`${(x.lenRatio.length ? median(x.lenRatio).toFixed(2) : '-').padStart(9)} ${(x.drift.length ? median(x.drift).toFixed(1) : '-').padStart(6)}`);
	}
	console.log(`\nPortfolio: each level's pooled shortlist is the 8 hardest boards any family found there.`);
	console.log(`pooled share: share of those boards this family made, over all ${nLevels} levels. loss without: how much lower the pooled total is without this family (all levels / the levels it ran on).`);
	console.log('\nfamily                 new  levels  pooled share  loss without  on its levels');
	list.slice().sort((a, b) => b.loss - a.loss).forEach((x) => {
		console.log(`${x.family.padEnd(22)} ${(x.isNew ? 'new' : '').padEnd(4)} ${String(x.levels).padStart(6)} ${((100 * x.share / nLevels).toFixed(1) + '%').padStart(13)} ${((100 * x.loss / nLevels).toFixed(2) + '%').padStart(13)} ${((100 * x.loss / x.levels).toFixed(2) + '%').padStart(14)}`);
	});
	console.log('\nProfile (medians over runs). candidates/s: boards judged per second. repeats: samples that were unchanged or already seen. ran dry: runs that ran out of new boards, and when (share of the run).');
	console.log('\nfamily                 new   runs  candidates/s  solvable  timeouts  repeats  ran dry  dry at');
	for (const x of list) {
		console.log(`${x.family.padEnd(22)} ${(x.isNew ? 'new' : '').padEnd(4)} ${String(x.runs).padStart(5)} ${(x.cps.length ? median(x.cps).toFixed(1) : '-').padStart(13)} ${p0(x.solved).padStart(9)} ${p0(x.timeouts).padStart(9)} ${p0(x.waste).padStart(8)} ${pct(x.exhausted, x.runs).padStart(8)} ${p0(x.dryAt).padStart(7)}`);
	}
}

// A list spec picks presets from a level's plan.
function pick(level, spec) {
	const re = x => (x ? new RegExp(x) : null);
	const take = re(spec.families), drop = re(spec.drop), plus = re(spec.plus);
	let list = level.candidates.filter(c => !c.error && (!take || take.test(c.family)) && (!drop || !drop.test(c.family)) &&
		(!c.isNew || (spec.new !== false && (!spec.plus || plus.test(c.family)))) && (!spec.applicable || c.distinct > 0));
	if (spec.cap) {
		// At most `cap` per family: the ones that made the most different boards.
		const byFam = {};
		list.forEach((c) => { (byFam[c.family] || (byFam[c.family] = [])).push(c); });
		const keep = new Set();
		Object.values(byFam).forEach((l) => { l.slice().sort((x, y) => y.distinct - x.distinct).slice(0, spec.cap).forEach(c => keep.add(c)); });
		list = list.filter(c => keep.has(c));
	}
	if (spec.first) {
		const rank = (f) => { const i = spec.first.indexOf(f); return i < 0 ? spec.first.length : i; };
		list = list.map((c, i) => ({ c, i })).sort((x, y) => rank(x.c.family) - rank(y.c.family) || x.i - y.i).map(x => x.c);
	}
	return list;
}

async function auto() {
	const p = loadPlan();
	const repeats = +arg('--repeats', 1), timeScale = +arg('--time-scale', 1);
	const out = arg('--out', 'mis_preset_candidates_auto.json');
	const variants = argAll('--list').map((s) => { const eq = s.indexOf('='); return Object.assign({ name: s.slice(0, eq), auto: true }, { spec: JSON.parse(s.slice(eq + 1)) }); });
	if (!variants.length) throw new Error('give at least one --list NAME=JSON');
	const tasks = [];
	for (let rep = 0; rep < repeats; rep++) for (const l of p.levels) for (const v of variants) tasks.push({ l, v, rep, list: pick(l, v.spec) });
	const threadSeconds = tasks.reduce((t, x) => t + x.l.seconds * timeScale, 0);
	process.stderr.write(`${tasks.length} Auto runs, ${variants.length} list(s) [${variants.map(v => v.name).join(', ')}], ${JOBS} threads: ~${Math.round(threadSeconds / JOBS / 60)} min\n`);
	variants.forEach((v) => { const n = p.levels.map(l => pick(l, v.spec).length); process.stderr.write(`  ${v.name}: presets per level median ${median(n)}, max ${Math.max(...n)}\n`); });
	const pool = makePool(JOBS);
	let done = 0;
	const rows = await Promise.all(tasks.map(({ l, v, rep, list }) => {
		if (!list.length) return Promise.resolve({ variant: v.name, game: l.game, level: l.level, generator: 'auto', rep, seconds: l.seconds * timeScale, ok: false, reason: 'empty list' });
		return pool.run({ type: 'run', file: path.join(CORPUS, l.game), level: l.level, transforms: list.map(c => ({ id: c.id, text: c.text })),
			seconds: l.seconds * timeScale, seed: 11 + rep }, (l.seconds * timeScale + 60) * 1000).then((m) => {
			if (++done % 100 === 0 || done === tasks.length) process.stderr.write(`  ${done}/${tasks.length}\n`);
			// A one-preset list reports no per-transform split.
			const fam = {};
			list.forEach((c) => { fam[c.id] = c.family; });
			return Object.assign({ variant: v.name, game: l.game, level: l.level, generator: 'auto', rep, seconds: l.seconds * timeScale, presets: list.length }, m,
				{ transforms: (m.transforms || []).map(t => Object.assign({ family: fam[t.id] }, t)) });
		});
	}));
	pool.close();
	fs.writeFileSync(out, JSON.stringify({ schema_version: 1, kind: 'mis_generator_bench', generated_at: new Date().toISOString(), plan: arg('--plan', null), repeats, jobs: JOBS, time_scale: timeScale, clock: 'time',
		machine: { cpu: os.cpus()[0].model, cores: os.cpus().length }, variants: variants.map(v => ({ name: v.name, auto: true, list: v.spec })), rows }) + '\n');
	console.log('wrote ' + out);
	lists([out]);
}

// Auto lists side by side: score and fresh score of each, against the first
// (or --ref NAME) run by run with a 95% interval from resampling games, and
// what each family earned in each list.
function familiesOf(r) {
	if (r.families) return r.families;
	const out = {};
	for (const t of r.transforms || []) { const x = out[t.family] || (out[t.family] = [0, 0, 0]); x[0] += t.ms; x[1] += t.reward; x[2]++; }
	return out;
}
function lists(files) {
	const rows = [], names = [];
	for (const f of files) {
		const res = JSON.parse(fs.readFileSync(f, 'utf8'));
		for (const v of res.variants) if (!names.includes(v.name)) names.push(v.name);
		for (const r of res.rows) if (r.ok && r.baseEffort > 0) rows.push(Object.assign({ file: f }, r));
	}
	const ref = arg('--ref', names[0]);
	const key = r => r.file + '#' + r.game + '#' + r.level + '#' + r.rep;
	const by = {};
	for (const n of names) by[n] = {};
	for (const r of rows) by[r.variant][key(r)] = r;
	const val = (r, fresh) => Math.log(fresh ? freshLift(r) : lift(r));
	const score = (n, fresh) => { const g = {}; for (const r of Object.values(by[n])) (g[r.game] || (g[r.game] = [])).push(val(r, fresh)); return Math.exp(mean(Object.values(g).map(mean))); };
	const pc = x => (x >= 0 ? '+' : '') + ((Math.exp(x) - 1) * 100).toFixed(1) + '%';
	const versus = (n, fresh) => {
		const g = {};
		for (const id of Object.keys(by[n])) { const x = by[n][id], y = by[ref][id]; if (y) (g[x.game] || (g[x.game] = [])).push(val(x, fresh) - val(y, fresh)); }
		const d = Object.values(g).map(mean);
		let seed = 12345;
		const rng = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
		const boots = [];
		for (let i = 0; i < 2000; i++) { let t = 0; for (let k = 0; k < d.length; k++) t += d[Math.floor(rng() * d.length)]; boots.push(t / d.length); }
		boots.sort((x, y) => x - y);
		return `${pc(mean(d))} [${pc(boots[50])}, ${pc(boots[1949])}]`;
	};
	console.log('score: geometric mean lift, per game first. fresh: counting only boards the level\'s own solution does not solve. old sol.: share of the shortlist it still solves.');
	console.log(`\nlist             runs  presets  score  fresh  old sol.  vs ${ref}: score            fresh`);
	for (const n of names) {
		const rs = Object.values(by[n]);
		const surv = rs.filter(r => r.topSurvives && r.topSurvives.length).map(r => r.topSurvives.filter(Boolean).length / r.topSurvives.length);
		console.log(`${n.padEnd(16)} ${String(rs.length).padStart(4)} ${String(median(rs.map(r => r.presets || 1))).padStart(8)} ${score(n, false).toFixed(2).padStart(6)} ${score(n, true).toFixed(2).padStart(6)} ` +
			`${(surv.length ? Math.round(100 * mean(surv)) + '%' : '-').padStart(9)}  ` + (n === ref ? '' : `${versus(n, false).padEnd(26)} ${versus(n, true)}`));
	}
	for (const n of names) {
		const rs = Object.values(by[n]).filter(r => Object.keys(familiesOf(r)).length);
		if (!rs.length) continue;
		const fam = {};
		let rewarded = 0, untried = 0, presets = 0;
		for (const r of rs) {
			const f = familiesOf(r);
			const total = Object.values(f).reduce((t, x) => t + x[1], 0), ms = Object.values(f).reduce((t, x) => t + x[0], 0);
			if (total > 0) rewarded++;
			untried += r.untried !== undefined ? r.untried : (r.transforms || []).filter(t => t.pulls === 0).length;
			presets += r.presets || 0;
			for (const k of Object.keys(f)) {
				const F = fam[k] || (fam[k] = { runs: 0, share: 0, time: 0 });
				F.runs++; F.time += ms ? f[k][0] / ms : 0;
				if (total > 0) F.share += f[k][1] / total;
			}
		}
		console.log(`\n${n}: what earned the reward (share of each run's shortlist gain) and the time it got; ${presets ? Math.round(100 * untried / presets) : 0}% of presets never got a turn`);
		console.log('family                  runs  reward share  time share');
		Object.keys(fam).sort((a, b) => fam[b].share - fam[a].share).forEach((k) => {
			console.log(`${k.padEnd(23)} ${String(fam[k].runs).padStart(4)} ${((100 * fam[k].share / rewarded).toFixed(1) + '%').padStart(13)} ${((100 * fam[k].time / rs.length).toFixed(1) + '%').padStart(11)}`);
		});
	}
}

// Smaller result files to keep: rounded numbers, no labels, and for Auto rows
// each family's time and reward instead of every preset's.
function compact(src, dst) {
	const j = JSON.parse(fs.readFileSync(src, 'utf8'));
	const r3 = x => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : x);
	j.rows = j.rows.map((r) => {
		const o = {};
		for (const k of Object.keys(r)) {
			if (k === 'label') continue;
			if (k === 'transforms') {
				if (!r.transforms.length) continue;
				o.untried = r.transforms.filter(t => t.pulls === 0).length;
				const f = familiesOf(r);
				Object.keys(f).forEach((n) => { f[n][1] = Math.round(f[n][1] * 10000) / 10000; });
				o.families = f;
			} else if (k === 'topSurvives') o.topSurvives = (r.topSurvives || []).map(b => (b ? 1 : 0));
			else o[k] = r3(r[k]);
		}
		return o;
	});
	if (j.plan) j.plan = path.basename(j.plan);
	fs.writeFileSync(dst, JSON.stringify(j) + '\n');
	console.log('wrote ' + dst + ' (' + Math.round(fs.statSync(dst).size / 1024) + ' KB)');
}

(async function main() {
	if (mode === 'plan') await plan();
	else if (mode === 'solo') await solo();
	else if (mode === 'report') report(args.slice(1).filter(a => a.endsWith('.json')));
	else if (mode === 'auto') await auto();
	else if (mode === 'lists') lists(args.slice(1).filter(a => a.endsWith('.json')));
	else if (mode === 'compact') compact(args[1], args[2]);
	else if (mode === 'coverage') coverage(loadPlan().levels);
	else {
		console.log('usage: mis_preset_candidates_node.js plan [--full] | solo --plan plan.json | report solo.json... | auto --plan plan.json --list NAME=JSON... | lists auto.json... | compact in.json out.json');
		process.exit(2);
	}
})().catch((e) => { console.error(e); process.exit(1); });
