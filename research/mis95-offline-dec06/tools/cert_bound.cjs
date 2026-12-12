'use strict';
// Upper bound on what count-based unsolvability checks could catch: regenerate the same candidate sequence as
// funnel_sample.cjs (same seed, same loop) and test each board's win conditions against object counts, ASSUMING
// every count is invariant during play (the real certificate would have to prove that; so this is an upper bound).
// usage: node cert_bound.cjs <repo> <manifest.json> <family> <funnel dir>
const fs = require('fs'), path = require('path');
const [repo, manifestFile, fam, funnelDir] = process.argv.slice(2);
const f = +fam;
(async () => {
  const eng = await require('./engine.cjs')(repo);
  const entry = JSON.parse(fs.readFileSync(manifestFile, 'utf8')).find(g => g.f === f);
  const { model, C } = eng.open(fs.readFileSync(path.join(repo, 'src/demo', entry.file + '.txt'), 'utf8'));
  const wins = state.winconditions.map(w => ({ q: w[0], a: Array.from(w[1].data), b: Array.from(w[2].data), aggA: !!w[4], aggB: !!w[5] }));
  const B = b => ({ w: b.w, h: b.h, cells: Int32Array.from(b.cells) }), S = model.stride;
  const presets = C.derivePresets(model).map(p => ({ id: p.id, program: C.parseTransform(p.text, model) })).filter(p => !p.program.errors.length && p.program.statements.length);
  const match = (cells, i, mask, agg) => { let any = false, all = true; for (let k = 0; k < S; k++) { const m = mask[k] | 0, v = cells[i * S + k] & m; if (v) any = true; if (v !== m) all = false; } return agg ? all : any; };
  const empty = mask => mask.every(x => !x);
  function infeasible(board) {
    const n = board.w * board.h;
    for (const w of wins) {
      let A = 0, Bc = 0, AB = 0;
      for (let i = 0; i < n; i++) { const a = match(board.cells, i, w.a, w.aggA), b = empty(w.b) ? true : match(board.cells, i, w.b, w.aggB); if (a) A++; if (b) Bc++; if (a && b) AB++; }
      if (w.q === 1 && !empty(w.b) && A > Bc) return 'all: more subjects than targets';
      if (w.q === 0 && (A === 0 || Bc === 0)) return 'some: none present';
      if (w.q === -1 && empty(w.b) && A > 0 && false) return 'no';
    }
    return null;
  }
  for (const job of entry.jobs) {
    const file = path.join(funnelDir, `f${f}-b${job.id}.json`);
    if (!fs.existsSync(file)) continue;
    const { head, rows } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!rows.length) continue;
    const base = B(job.base), rng = C.makeRng(head.seed + job.id * 7919), seen = new Set([C.cellsKey(base.cells)]);
    let draws = 0, i = 0; const t = { unsolvable: [0, 0], timeout: [0, 0], solved: [0, 0] }, why = {};
    while (i < rows.length) {
      const p = presets[draws++ % presets.length];
      const cand = C.runTransform(model, p.program, base, null, rng), key = C.cellsKey(cand.cells);
      if (key === C.cellsKey(base.cells) || seen.has(key)) continue;
      seen.add(key);
      const r = rows[i++], cls = r.st === 'solved' ? 'solved' : r.st === 'unsolvable' ? 'unsolvable' : 'timeout';
      if (r.p !== p.id) throw new Error('sequence mismatch at ' + i);
      const x = infeasible(cand); t[cls][1]++; if (x) { t[cls][0]++; why[x] = (why[x] || 0) + 1; }
    }
    console.log(`${entry.file} base ${job.id}: flagged unsolvable ${t.unsolvable[0]}/${t.unsolvable[1]}, timeout ${t.timeout[0]}/${t.timeout[1]}, solved (false alarms) ${t.solved[0]}/${t.solved[1]}`, JSON.stringify(why), 'wins', wins.map(w => w.q).join(','));
  }
})().catch(e => { console.error(e); process.exit(1); });
