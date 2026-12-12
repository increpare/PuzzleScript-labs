'use strict';
// Tabulates funnel_sample outputs. usage: node tab_funnel.cjs <dir> [--json out.json]
const fs = require('fs'), path = require('path');
const dir = process.argv[2];
const files = fs.readdirSync(dir).filter(f => /^f\d+-b\d+\.json$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '-';
const med = v => v.length ? v.slice().sort((a, b) => a - b)[Math.floor(v.length / 2)] : null;
const out = [];
for (const file of files) {
  const { head, rows } = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  if (!rows.length) { out.push({ game: head.game, base: head.base, baseStatus: head.baseStatus, n: 0 }); continue; }
  const E = head.baseEffort, cls = { s: rows.filter(r => r.sb), b: rows.filter(r => !r.sb) };
  const o = r => r.st === 'solved' ? (r.e > E ? 'harder' : 'easier') : (r.st === 'unsolvable' ? 'unsolvable' : 'timeout');
  const row = { game: head.game, base: head.base, size: head.w + 'x' + head.h, baseEffort: E, budget: head.budget, n: rows.length, draws: head.draws, dup: head.duplicates, seconds: Math.round(head.ms / 1000) };
  const W = rows.reduce((t, r) => t + r.w, 0);
  for (const k of ['s', 'b']) {
    const v = cls[k], c = { n: v.length, harder: 0, easier: 0, unsolvable: 0, timeout: 0, work: 0, workBy: { harder: 0, easier: 0, unsolvable: 0, timeout: 0 } };
    for (const r of v) { const x = o(r); c[x]++; c.work += r.w; c.workBy[x] += r.w; }
    c.ratioMedian = med(v.filter(r => o(r) === 'harder').map(r => +(r.e / E).toFixed(3)));
    c.ratioMax = Math.max(0, ...v.filter(r => o(r) === 'harder').map(r => +(r.e / E).toFixed(3)));
    row[k] = c;
  }
  row.work = W;
  // "harder by a margin": at least 1.25x the base effort
  row.big = { s: cls.s.filter(r => r.st === 'solved' && r.e >= 1.25 * E).length, b: cls.b.filter(r => r.st === 'solved' && r.e >= 1.25 * E).length };
  // elite-solution replay: among candidates whose base solution is broken, does a known harder board's solution solve it?
  row.eliteHit = { n: cls.b.filter(r => r.se).length, harder: cls.b.filter(r => r.se && o(r) === 'harder').length };
  out.push(row);
}
const j = process.argv.indexOf('--json'); if (j > 0) fs.writeFileSync(process.argv[j + 1], JSON.stringify(out, null, 1));
console.log('game base size effort | n | SURVIVES: n harder easier | BROKEN: n harder easier unsolv timeout | P(h|surv) P(h|broken) P(h) | work share surv | >=1.25x: surv broken | ratio med surv/broken');
for (const r of out) {
  if (!r.n) { console.log(r.game, r.base, 'no data', r.baseStatus); continue; }
  const s = r.s, b = r.b;
  console.log([r.game, r.base, r.size, r.baseEffort, '|', r.n, '|', s.n, s.harder, s.easier, '|', b.n, b.harder, b.easier, b.unsolvable, b.timeout, '|', pct(s.harder, s.n), pct(b.harder, b.n), pct(s.harder + b.harder, r.n), '|', pct(s.work, r.work), '|', r.big.s, r.big.b, '|', s.ratioMedian, b.ratioMedian, '| work h/e/u/t broken:', pct(b.workBy.harder, r.work), pct(b.workBy.easier, r.work), pct(b.workBy.unsolvable, r.work), pct(b.workBy.timeout, r.work)].join(' '));
}
