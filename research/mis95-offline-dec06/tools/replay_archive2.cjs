'use strict';
// Archived candidates: does the base board's own solution still win on each solved candidate, and is that candidate harder?
// usage: node replay_archive2.cjs <repo> <game.txt> <jobs.json (with .jobs[].{id,base})> <thresholds.json> <family> <out.json> <list-of-candidate-streams.txt>
const fs = require('fs');
const [repo, gameFile, jobsFile, thrFile, fam, outFile, listFile] = process.argv.slice(2);
const f = +fam;
(async () => {
  const eng = await require('./engine.cjs')(repo);
  const { model, native, C } = eng.open(fs.readFileSync(gameFile, 'utf8'));
  const jobs = JSON.parse(fs.readFileSync(jobsFile, 'utf8')).jobs;
  const thr = JSON.parse(fs.readFileSync(thrFile, 'utf8'))[f].threshold;
  const B = b => ({ w: b.w, h: b.h, cells: Int32Array.from(b.cells) });
  const A = { timeMs: 120000, refineTimeMs: 120000, primaryMaxExpanded: 200000, maxExpanded: 200000, refineGate: 0, deterministic: true };
  const bases = new Map();
  for (const j of jobs) bases.set(j.id, { id: j.id, raw: j.base, cands: new Map(), records: 0 });
  const streams = fs.readFileSync(listFile, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
  for (const file of streams) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line) continue;
      const e = JSON.parse(line), r = e.result || e.r, id = e.jobId !== undefined ? e.jobId : e.id, b = bases.get(id);
      if (!b || !r || r.status !== 'solved' || !e.board) continue;
      b.records++;
      const key = e.board.cells.join(',');
      if (!b.cands.has(key)) b.cands.set(key, { raw: e.board, effort: r.effort, role: e.role, refined: !!r.refined });
    }
  }
  const rows = [];
  let calibN = 0, calibSame = 0;
  for (const b of bases.values()) {
    if (!b.cands.size) continue;
    const board = B(b.raw);
    const a = native.assess(board, A);
    const row = { id: b.id, baseStatus: a.status, baseEffort: a.status === 'solved' ? a.effort : null, baseLen: a.solution ? a.solution.length : 0, threshold: thr[b.id], records: b.records, distinct: b.cands.size, cells: [] };
    if (a.status === 'solved') {
      const key0 = b.raw.cells.join(',');
      let n = 0;
      for (const [key, c] of b.cands) {
        if (key === key0) continue;
        const cb = B(c.raw);
        const survives = C.validateSolution(model, cb, a.solution);
        row.cells.push([survives ? 1 : 0, c.effort, C.boardDiffCount(board, cb, model.stride), c.role === 'gpu' ? 1 : 0, c.refined ? 1 : 0]);
        if (n++ < 3 && c.refined) { const x = native.assess(cb, A); calibN++; if (x.effort === c.effort) calibSame++; }
      }
    }
    rows.push(row);
  }
  fs.writeFileSync(outFile, JSON.stringify({ family: f, streams: streams.length, calibN, calibSame, rows }));
  const solved = rows.filter(r => r.baseStatus === 'solved');
  let t = { sv: 0, svH: 0, br: 0, brH: 0 };
  for (const r of solved) for (const [s, e] of r.cells) { if (s) { t.sv++; if (e > r.baseEffort) t.svH++; } else { t.br++; if (e > r.baseEffort) t.brH++; } }
  console.log('family', f, 'streams', streams.length, 'bases with candidates', rows.length, 'solved bases', solved.length, 'calib', calibSame + '/' + calibN, JSON.stringify(t));
})().catch(e => { console.error(e); process.exit(1); });
