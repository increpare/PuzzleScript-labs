#!/usr/bin/env node
'use strict';

// Benchmark score for the MIS95 level generator: does a change make
// generation better? Faster solving, better choices of candidates, discarding
// dead ends sooner: anything that helps shows up as a better shortlist in the
// same time.
//
//   node src/tests/mis_generator_bench_node.js run [--quick] [--work] [--repeats 1] [--jobs N] [--game SUBSTRING]
//        [--generator REGEX] [--time-scale K]
//        [--variant NAME='{"src":"../ref/src","gen":{...},"slowdown":1.5}']... [--out bench_run.json]
//   node src/tests/mis_generator_bench_node.js score bench_run.json [more_runs.json ...]
//   node src/tests/mis_generator_bench_node.js calibrate survey.json    (writes benchSeconds into the manifest)
//   node src/tests/mis_generator_bench_node.js corpus [--out corpus.txt]  (engine replay workload)
//   node src/tests/mis_generator_bench_node.js replay corpus.txt [--cap 30000] [--passes N] [--wasm DIR]
//
// Levels: src/tests/mis_generator_bench_seeds.json (see
// docs/benchmarks/2026-09-27-mis-generator-bench.md). Every (level, generator)
// run gets the level's frozen time (benchSeconds: what the reference generator
// needed to judge 30 candidates, 3-15 s), so a faster engine or smarter loop
// has the same time to do more with. --quick uses one level per game.
//
// Score: per run, lift = shortlist value / seed effort, where the shortlist
// value is the mean effort over its 8 slots (an empty slot counts as 0) and
// lift is floored at 1/16. A variant's score is the geometric mean of lift,
// averaged per game first so every game counts the same.
//
// --work: deterministic work clock. Budgets count solver states (50 per ms
// of the level's time) instead of time, and the solver makes no timing-based
// decisions, so identical code gives identical results. It measures the
// loop's choices only; engine speed shows only in the timed mode.
//
// Variants run at the same time on the same machine, interleaved, each on
// jobs / variants threads, so machine load affects them alike. The first
// variant is the reference: each other variant's score is compared run by run
// (same level, generator, repeat and random seed) with a 95% confidence
// interval from resampling games. A variant's "src" is the src/ directory of
// another checkout (e.g. a git worktree of the commit to compare against);
// "gen" passes MISGenerator options (e.g. {"seedBudget": false}); "slowdown" busy-waits to make every solver call
// that many times slower (a check that the score can see speed). "auto": true
// runs each level once with all its transforms (the app's Auto mode), and
// "presets": "analysed" makes those transforms the presets the app derives from
// its static analysis instead of the manifest's text-derived ones. Two Auto
// variants are compared run by run (make mis_presets_bench):
//   --variant 'text={"auto":true}' --variant 'analysed={"auto":true,"presets":"analysed"}'

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const { makePool, CORPUS, srcDir } = require('./mis_generator_seed_survey_node.js');

const args = process.argv.slice(2);
const mode = args[0];
function arg(name, dflt) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; }
function argAll(name) { const out = []; args.forEach((a, i) => { if (a === name) out.push(args[i + 1]); }); return out; }
const MANIFEST = arg('--manifest', path.join(srcDir, 'tests/mis_generator_bench_seeds.json'));
const LIFT_FLOOR = 1 / 16;

function gitInfo(dir) {
	try {
		const head = execSync('git rev-parse --short HEAD', { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
		const dirty = execSync('git status --porcelain -- .', { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() ? '+dirty' : '';
		return head + dirty;
	} catch (e) { return null; }
}

function quickSet(seeds) {
	// One level per game: the one with the median seed effort (lower median).
	const byGame = {};
	for (const s of seeds) (byGame[s.game] || (byGame[s.game] = [])).push(s);
	return Object.values(byGame).map((l) => {
		l = l.slice().sort((a, b) => a.baseEffort - b.baseEffort || a.level - b.level);
		return l[(l.length - 1) >> 1];
	});
}

/////////////////////////////////////////////////////////////////////
// calibrate: frozen time per level from a candidate-budget survey
/////////////////////////////////////////////////////////////////////

function calibrate() {
	const survey = JSON.parse(fs.readFileSync(args[1], 'utf8'));
	const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
	const minS = +arg('--min-seconds', 3), maxS = +arg('--max-seconds', 15);
	const per = {};
	for (const r of survey.rows) {
		if (!r.ok || !r.budget || !r.budget.candidates) continue;
		const target = r.budget.candidates;
		// Time to judge `target` candidates (extrapolated when the run hit its limit).
		const t = r.hitMax ? r.secs * target / Math.max(1, r.assessed) : r.secs;
		(per[r.game + '#' + r.level] || (per[r.game + '#' + r.level] = [])).push(t);
	}
	const med = (x) => { x = x.slice().sort((a, b) => a - b); return x[x.length >> 1]; };
	let missing = 0, runSeconds = 0;
	for (const s of manifest.seeds) {
		const ts = per[s.game + '#' + s.level];
		if (!ts) { missing++; s.benchSeconds = maxS; continue; }
		s.benchSeconds = Math.min(maxS, Math.max(minS, Math.round(med(ts) * 2) / 2));
		runSeconds += s.benchSeconds * ((manifest.generators[s.game] || []).length || 1);
	}
	manifest.calibration = {
		from: path.basename(args[1]), survey_budget: survey.budget, generated_at: new Date().toISOString(),
		rule: `median over the level's generators of the time to judge ${survey.budget && survey.budget.candidates} candidates, clamped to ${minS}-${maxS} s, rounded to 0.5 s`,
		levels_without_data: missing, total_run_seconds: Math.round(runSeconds),
	};
	fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1) + '\n');
	const q = quickSet(manifest.seeds);
	const qs = q.reduce((t, s) => t + s.benchSeconds * ((manifest.generators[s.game] || []).length || 1), 0);
	console.log(`calibrated ${manifest.seeds.length} levels (${missing} without data): one full pass = ${Math.round(runSeconds / 60)} thread-minutes; --quick (${q.length} levels) = ${Math.round(qs / 60)} thread-minutes`);
}

/////////////////////////////////////////////////////////////////////
// run
/////////////////////////////////////////////////////////////////////

function parseVariants() {
	const specs = argAll('--variant');
	if (!specs.length) return [{ name: 'current' }];
	return specs.map((spec) => {
		const eq = spec.indexOf('=');
		const name = eq < 0 ? spec : spec.slice(0, eq);
		const v = Object.assign({ name }, eq < 0 ? {} : JSON.parse(spec.slice(eq + 1)));
		if (v.presets && (v.presets !== 'analysed' || !v.auto)) throw new Error(`${name}: "presets" can only be "analysed", with "auto": true`);
		if (v.src) {
			v.src = path.resolve(v.src);
			if (!fs.existsSync(path.join(v.src, 'js/mis/mis_generator.js'))) throw new Error(`${name}: ${v.src} has no js/mis/mis_generator.js`);
		}
		return v;
	});
}

async function run() {
	const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
	if (!manifest.seeds.every(s => s.benchSeconds > 0)) throw new Error('manifest has no benchSeconds: run calibrate first');
	const quick = args.includes('--quick');
	const repeats = +arg('--repeats', 1);
	const jobs = +arg('--jobs', os.cpus().length);
	const out = arg('--out', 'mis_generator_bench_run.json');
	const variants = parseVariants();
	// --work: deterministic work-clock runs (solver states instead of time).
	const work = args.includes('--work');
	let seeds = quick ? quickSet(manifest.seeds) : manifest.seeds;
	const only = arg('--game', null);
	if (only) seeds = seeds.filter(s => s.game.includes(only));
	if (!seeds.length) throw new Error('no benchmark levels selected');
	// --time-scale K: K times each level's frozen time (longer horizons, e.g.
	// for search strategies that build up over many rounds).
	const timeScale = +arg('--time-scale', 1);
	const genFilter = arg('--generator', null) ? new RegExp(arg('--generator', null)) : null;
	const secondsOf = s => s.benchSeconds * timeScale;
	const perVariant = Math.max(1, Math.floor(jobs / variants.length));
	const pools = variants.map(v => makePool(perVariant, v.src ? { srcDir: v.src } : null));
	for (const v of variants) v.commit = gitInfo(v.src || srcDir);

	const tasks = [];
	for (let rep = 0; rep < repeats; rep++) {
		for (const s of seeds) {
			const gens = (manifest.generators[s.game] || []).filter(p => !genFilter || genFilter.test(p.id));
			gens.forEach((p, i) => tasks.push({ s, p, rep, first: i === 0, gens }));
		}
	}
	// Auto variants run once per level, the others once per transform.
	const threadSeconds = Math.max(...variants.map(v => tasks.reduce((t, x) => t + (v.auto && !x.first ? 0 : secondsOf(x.s)), 0)));
	process.stderr.write(`${tasks.length} runs x ${variants.length} variant(s) [${variants.map(v => v.name).join(', ')}], ` +
		`${perVariant} thread(s) each: ~${Math.round(threadSeconds / perVariant / 60)} min\n`);
	let done = 0;
	const total = variants.reduce((t, v) => t + (v.auto ? tasks.filter(x => x.first).length : tasks.length), 0);
	const rows = [];
	const promises = [];
	// Interleave: every task is queued for all variants back to back.
	for (const { s, p, rep, first, gens } of tasks) {
		variants.forEach((v, vi) => {
			// "auto": one run per level with all its transforms (the app's Auto mode).
			if (v.auto && !first) return;
			const slow = v.slowdown > 1 ? v.slowdown : 1;
			promises.push(pools[vi].run({
				type: 'survey', file: path.join(CORPUS, s.game), level: s.level, transform: p.text,
				transforms: v.auto && !v.presets ? gens.map(g => ({ id: g.id, text: g.text })) : undefined, presets: v.presets,
				candidates: 0, minSeconds: secondsOf(s), maxSeconds: secondsOf(s), seed: 11 + rep,
				genOpts: v.gen || null, slowdown: slow, workClock: work,
			}, ((work ? 10 : 1) * secondsOf(s) + 60) * 1000 * slow).then((m) => {
				done++;
				if (done % 50 === 0 || done === total) process.stderr.write(`  ${done}/${total}\n`);
				rows.push({
					variant: v.name, game: s.game, level: s.level, generator: v.auto ? 'auto' : p.id, rep, seconds: secondsOf(s), presets: v.presets, transforms: m.transforms,
					ok: !!m.ok, hung: !!m.hung, reason: m.ok ? undefined : m.reason,
					secs: m.secs, work: m.work, hitWall: m.hitWall || undefined, baseEffort: m.baseEffort, top: m.top, drift: m.drift, assessed: m.assessed, timeouts: m.timeouts,
					harder: m.harder, newSolvable: m.newSolvable, solvedPct: m.solvedPct,
				});
			}));
		});
	}
	await Promise.all(promises);
	pools.forEach(p => p.close());
	const result = {
		schema_version: 1, kind: 'mis_generator_bench_run', generated_at: new Date().toISOString(),
		manifest: path.relative(process.cwd(), MANIFEST), quick, repeats, jobs, time_scale: timeScale, generator_filter: genFilter ? genFilter.source : undefined, clock: work ? 'work' : 'time',
		machine: { cpus: os.cpus().length, model: (os.cpus()[0] || {}).model, node: process.version },
		variants, rows,
	};
	fs.writeFileSync(out, JSON.stringify(result) + '\n');
	score([result]);
	console.log('wrote ' + out);
}

/////////////////////////////////////////////////////////////////////
// score
/////////////////////////////////////////////////////////////////////

function lift(r) {
	const top = r.top || [];
	const value = top.reduce((a, b) => a + b, 0) / 8;
	return Math.max(LIFT_FLOOR, value / r.baseEffort);
}

function makeRng(seed) {
	let s = seed >>> 0;
	return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function score(results) {
	// Merge files; variant names are made unique.
	const rows = [], names = [];
	for (const res of results) {
		const rename = {};
		for (const v of res.variants) {
			let n = v.name, k = 2;
			while (names.includes(n)) n = v.name + '#' + (k++);
			names.push(n); rename[v.name] = n;
		}
		for (const r of res.rows) rows.push(Object.assign({}, r, { variant: rename[r.variant] }));
	}
	const key = r => `${r.game}#${r.level}#${r.generator}#${r.rep}`;
	const by = {};
	for (const n of names) by[n] = {};
	for (const r of rows) if (r.ok && r.baseEffort > 0) by[r.variant][key(r)] = r;
	const mean = x => x.reduce((a, b) => a + b, 0) / x.length;
	const f2 = x => x.toFixed(2), pctc = x => (x >= 1 ? '+' : '') + ((x - 1) * 100).toFixed(1) + '%';

	console.log('\nvariant              runs  hung   score  harder/run  candidates/s  drift');
	for (const n of names) {
		const rs = Object.values(by[n]);
		const games = {};
		for (const r of rs) (games[r.game] || (games[r.game] = [])).push(Math.log(lift(r)));
		const sc = Math.exp(mean(Object.values(games).map(mean)));
		const hung = rows.filter(r => r.variant === n && r.hung).length;
		const cps = rs.reduce((t, r) => t + r.assessed, 0) / rs.reduce((t, r) => t + r.secs, 0);
		// Drift: tiles the shortlist differs from the seed (median over runs).
		const dr = rs.filter(r => r.drift > 0).map(r => r.drift).sort((a, b) => a - b);
		console.log(`${n.slice(0, 20).padEnd(20)} ${String(rs.length).padStart(5)} ${String(hung).padStart(5)} ${f2(sc).padStart(7)} ${mean(rs.map(r => r.harder)).toFixed(2).padStart(11)} ${cps.toFixed(1).padStart(13)} ${(dr.length ? dr[dr.length >> 1].toFixed(1) : '-').padStart(6)}`);
	}
	if (names.length < 2) return;
	const ref = names[0];
	console.log(`\nvs ${ref} (paired runs; 95% CI from resampling games; "better/worse" = runs whose lift changed by more than 5%):`);
	const bootstrap = (g) => {
		const rng = makeRng(12345);
		const boots = [];
		for (let i = 0; i < 2000; i++) {
			let t = 0;
			for (let j = 0; j < g.length; j++) t += g[Math.floor(rng() * g.length)];
			boots.push(t / g.length);
		}
		boots.sort((x, y) => x - y);
		return [Math.exp(boots[Math.floor(0.025 * boots.length)]), Math.exp(boots[Math.floor(0.975 * boots.length)])];
	};
	const allAuto = rs => rs.length > 0 && rs.every(r => r.generator === 'auto');
	const refAuto = allAuto(Object.values(by[ref]));
	for (const n of names.slice(1)) {
		const vrows = Object.values(by[n]);
		// Auto against per-transform runs. (Auto against Auto, e.g. two preset
		// lists, is an ordinary paired comparison below.)
		if (allAuto(vrows) && !refAuto) {
			// Auto: one run per level; compare with the reference's runs of each
			// transform on that level - their average (a random pick) and their best.
			const vsMean = {}, vsBest = {};
			for (const b of vrows) {
				const refs = Object.values(by[ref]).filter(a => a.game === b.game && a.level === b.level && a.rep === b.rep).map(a => Math.log(lift(a)));
				if (!refs.length) continue;
				const la = Math.log(lift(b));
				(vsMean[b.game] || (vsMean[b.game] = [])).push(la - mean(refs));
				(vsBest[b.game] || (vsBest[b.game] = [])).push(la - Math.max(...refs));
			}
			for (const [label, per] of [['vs average transform', vsMean], ['vs best transform (oracle)', vsBest]]) {
				const g = Object.values(per).map(mean);
				const [lo, hi] = bootstrap(g);
				const verdict = g.length < 10 ? 'too few games for a CI' : lo > 1 ? 'BETTER' : hi < 1 ? 'WORSE' : 'no significant change';
				console.log(`  ${n.slice(0, 20).padEnd(20)} ${label.padEnd(27)} ${pctc(Math.exp(mean(g))).padStart(7)}  [${pctc(lo)}, ${pctc(hi)}]  ${verdict}  (${g.length} games)`);
			}
			continue;
		}
		const perGame = {};
		let better = 0, worse = 0, pairs = 0, candA = 0, candB = 0, secA = 0, secB = 0;
		for (const k in by[n]) {
			const a = by[ref][k], b = by[n][k];
			if (!a) continue;
			pairs++;
			const d = Math.log(lift(b)) - Math.log(lift(a));
			if (d > Math.log(1.05)) better++; else if (d < -Math.log(1.05)) worse++;
			(perGame[b.game] || (perGame[b.game] = [])).push(d);
			candA += a.assessed; candB += b.assessed; secA += a.secs; secB += b.secs;
		}
		const g = Object.values(perGame).map(mean);
		const est = mean(g);
		const rng = makeRng(12345);
		const boots = [];
		for (let i = 0; i < 2000; i++) {
			let t = 0;
			for (let j = 0; j < g.length; j++) t += g[Math.floor(rng() * g.length)];
			boots.push(t / g.length);
		}
		boots.sort((x, y) => x - y);
		const lo = Math.exp(boots[Math.floor(0.025 * boots.length)]), hi = Math.exp(boots[Math.floor(0.975 * boots.length)]);
		const verdict = g.length < 10 ? 'too few games for a CI' : lo > 1 ? 'BETTER' : hi < 1 ? 'WORSE' : 'no significant change';
		console.log(`  ${n.slice(0, 20).padEnd(20)} score ${pctc(Math.exp(est)).padStart(7)}  [${pctc(lo)}, ${pctc(hi)}]  ${verdict.padEnd(22)} ` +
			`better/worse runs ${better}/${worse} of ${pairs}  candidates/s ${pctc((candB / secB) / (candA / secA))}`);
	}
}

/////////////////////////////////////////////////////////////////////
// corpus: generator candidates as a replay workload for engine work
/////////////////////////////////////////////////////////////////////

// Writes "GAME <path>" / "ASSESS <name> <w> <h> <count> <ids...>" lines for
// native/wasm/mis_wasm_bench_native.cpp: the seed level and the first
// --per-generator candidates each of its generators assesses (work clock, so
// the corpus is the same every time), for every --quick level.
async function corpus() {
	const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
	const per = +arg('--per-generator', 6);
	const out = arg('--out', 'mis_candidate_corpus.txt');
	const pool = makePool(+arg('--jobs', os.cpus().length));
	const seeds = quickSet(manifest.seeds);
	const jobs = [];
	for (const s of seeds) {
		for (const p of manifest.generators[s.game] || []) {
			jobs.push(pool.run({ type: 'corpus', file: path.join(CORPUS, s.game), level: s.level, transform: p.text, seed: 11, max: per, workMs: 20000 }, 600000)
				.then(m => ({ s, p, m })));
		}
	}
	const results = await Promise.all(jobs);
	pool.close();
	const lines = [];
	let n = 0, lastGame = null;
	const seenBase = new Set();
	for (const { s, p, m } of results.sort((a, b) => a.s.game.localeCompare(b.s.game) || a.s.level - b.s.level)) {
		if (!m.ok) continue;
		if (s.game !== lastGame) { lines.push('GAME ' + path.join(CORPUS, s.game)); lastGame = s.game; }
		const tag = (s.game.replace(/\.txt$/, '') + '#' + s.level).replace(/\s+/g, '_');
		const emit = (name, g) => { lines.push(`ASSESS ${name} ${g.w} ${g.h} ${g.ids.length} ${g.ids.join(' ')}`); n++; };
		if (!seenBase.has(tag)) { seenBase.add(tag); emit(tag + '#seed', m.base); }
		m.grids.forEach((g, i) => emit(`${tag}#${p.id}#${i}`, g));
	}
	fs.writeFileSync(out, lines.join('\n') + '\n');
	console.log(`${n} boards from ${seeds.length} levels -> ${out}`);
}

// replay: the corpus through the WebAssembly build (the wasm counterpart of
// native/wasm/mis_wasm_bench_native.cpp --passes): same assessment, same
// checksum, time of the assessments only. --wasm DIR loads another build.
async function replay() {
	const wasmDir = path.resolve(arg('--wasm', path.join(srcDir, 'js/mis/wasm')));
	const M = await require(path.join(wasmDir, 'mis_native.js'))();
	const cap = +arg('--cap', 30000), passes = +arg('--passes', 1);
	const lines = fs.readFileSync(args[1], 'utf8').split('\n');
	const enc = new TextEncoder();
	for (let pass = 0; pass < passes; pass++) {
		let checksum = 14695981039346656037n, ms = 0, states = 0, boards = 0;
		const mix = (v) => { checksum = ((checksum ^ BigInt.asUintN(64, BigInt(Math.trunc(v)))) * 1099511628211n) & 0xffffffffffffffffn; };
		for (const line of lines) {
			if (line.startsWith('GAME ')) {
				const src = enc.encode(fs.readFileSync(line.slice(5), 'utf8'));
				const ptr = M._malloc(src.length + 1);
				M.HEAPU8.set(src, ptr);
				M.HEAPU8[ptr + src.length] = 0;
				if (!M._misw_compile(ptr, src.length)) console.error('compile failed: ' + line);
				M._free(ptr);
			} else if (line.startsWith('ASSESS ')) {
				const f = line.split(' ');
				const w = +f[2], h = +f[3], count = +f[4];
				const g = M._misw_grid_buffer(count) >> 2;
				for (let i = 0; i < count; i++) M.HEAP32[g + i] = +f[5 + i];
				const t = performance.now();
				const st = M._misw_assess(w, h, count, 600000, 1, 600000, 0, cap, 1);
				ms += performance.now() - t;
				[st, M._misw_result_expanded(), M._misw_result_greedy(), M._misw_result_weighted_astar(), M._misw_result_bfs(), M._misw_result_difficulty()].forEach(mix);
				states += M._misw_result_expanded();
				boards++;
			}
		}
		console.log(`pass ${pass + 1}: ${boards} boards, ${states} primary states, ${ms.toFixed(1)} ms, checksum ${checksum.toString(16).padStart(16, '0')}`);
	}
}

(async () => {
	if (mode === 'replay') await replay();
	else if (mode === 'calibrate') calibrate();
	else if (mode === 'corpus') await corpus();
	else if (mode === 'run') await run();
	else if (mode === 'score') score(args.slice(1).filter(a => a.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(f, 'utf8'))));
	else {
		console.log('usage: mis_generator_bench_node.js run [--quick] [--repeats N] [--variant NAME=JSON]... | score run.json... | calibrate survey.json');
		process.exit(2);
	}
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
