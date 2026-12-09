'use strict';
// Labelled candidate sample: for each authored base, draw candidates the way the product does (base parent, written
// choose counts, every Auto preset in turn), replay the base solution on each, then assess each with a deterministic
// state budget. No wall-clock decisions: outcomes depend only on inputs and seed.
// usage: node funnel_sample.cjs <repo> <manifest.json> <family> <outDir> <N per base> <max minutes per base> [seed]
const fs = require('fs'), path = require('path');
const [repo, manifestFile, fam, outDir, nArg, minArg, seedArg] = process.argv.slice(2);
const f = +fam, N = +nArg, maxMs = +minArg * 60000, seed = (+seedArg || 20261206) >>> 0;
(async () => {
  const eng = await require('./engine.cjs')(repo);
  const entry = JSON.parse(fs.readFileSync(manifestFile, 'utf8')).find(g => g.f === f);
  const text = fs.readFileSync(path.join(repo, 'src/demo', entry.file + '.txt'), 'utf8');
  const { model, native, C } = eng.open(text);
  const B = b => ({ w: b.w, h: b.h, cells: Int32Array.from(b.cells) });
  const presets = C.derivePresets(model).map(p => ({ id: p.id, program: C.parseTransform(p.text, model) })).filter(p => !p.program.errors.length && p.program.statements.length);
  const laneWork = r => { let n = r.expanded || 0; if (r.refined) for (const k of ['greedy', 'astar', 'bfs']) n += r.lanes && r.lanes[k] >= 0 ? r.lanes[k] : (r.expanded || 0) + 6; return n; };
  for (const job of entry.jobs) {
    const base = B(job.base), t0 = Date.now();
    const a = native.assess(base, { timeMs: 600000, refineTimeMs: 600000, primaryMaxExpanded: 400000, maxExpanded: 400000, refineGate: 0, deterministic: true });
    const decision = entry.decisions.find(d => d.index === job.id);
    const head = { family: f, game: entry.file, base: job.id, w: base.w, h: base.h, baseStatus: a.status, baseEffort: a.effort, basePrimary: a.expanded, baseLen: a.solution ? a.solution.length : 0,
      manifestEffort: decision && decision.effort, presets: presets.map(p => p.id), seed };
    if (a.status !== 'solved') { fs.writeFileSync(path.join(outDir, `f${f}-b${job.id}.json`), JSON.stringify({ head, rows: [] })); continue; }
    const budget = Math.max(2000, Math.min(100000, 10 * a.expanded));
    head.budget = budget;
    const rng = C.makeRng(seed + job.id * 7919), seen = new Set([C.cellsKey(base.cells)]), rows = [], elite = [];
    let draws = 0, dup = 0, unchanged = 0;
    while (rows.length < N && draws < 60 * N && Date.now() - t0 < maxMs) {
      const p = presets[draws++ % presets.length];
      const cand = C.runTransform(model, p.program, base, null, rng), key = C.cellsKey(cand.cells);
      if (key === C.cellsKey(base.cells)) { unchanged++; continue; }
      if (seen.has(key)) { dup++; continue; }
      seen.add(key);
      const sBase = C.validateSolution(model, cand, a.solution) ? 1 : 0;
      let sElite = 0;
      for (const e of elite) if (C.validateSolution(model, cand, e.solution)) { sElite = 1; break; }
      const r = native.assess(cand, { timeMs: 600000, refineTimeMs: 600000, primaryMaxExpanded: budget, maxExpanded: 400000, refineGate: 0, deterministic: true });
      rows.push({ p: p.id, d: C.boardDiffCount(base, cand, model.stride), sb: sBase, se: sElite, st: r.status, e: r.status === 'solved' ? r.effort : null, x: r.expanded || 0, w: laneWork(r) });
      if (r.status === 'solved' && r.effort > a.effort) { elite.push({ effort: r.effort, solution: r.solution }); elite.sort((u, v) => v.effort - u.effort); if (elite.length > 8) elite.length = 8; }
    }
    head.draws = draws; head.duplicates = dup; head.unchanged = unchanged; head.ms = Date.now() - t0;
    fs.writeFileSync(path.join(outDir, `f${f}-b${job.id}.json`), JSON.stringify({ head, rows }));
    const c = k => rows.filter(k).length;
    console.log(`f${f} ${entry.file} base ${job.id}: effort ${a.effort} (manifest ${head.manifestEffort}), n=${rows.length}, survive=${c(r => r.sb)}, harder=${c(r => r.st === 'solved' && r.e > a.effort)}, harder&survive=${c(r => r.sb && r.e > a.effort)}, unsolv=${c(r => r.st === 'unsolvable')}, timeout=${c(r => r.st !== 'solved' && r.st !== 'unsolvable')}, ${Math.round(head.ms / 1000)}s`);
  }
})().catch(e => { console.error(e); process.exit(1); });
