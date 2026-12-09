'use strict';
// Replays recorded candidate outcomes under different assessment orders and budget schedules, counting solver states.
// usage: node simulate2.cjs <funnel dir> [--json out.json]
const fs = require('fs'), path = require('path');
const dir = process.argv[2];
const files = fs.readdirSync(dir).filter(f => /^f\d+-b\d+\.json$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
function rngOf(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const SHUFFLES = 200, K = 4;
const pick = {
  generated: () => 0,
  survivorsFirst: buf => { const i = buf.findIndex(r => r.sb); return i < 0 ? 0 : i; },
  brokenFirst: buf => { const i = buf.findIndex(r => !r.sb); return i < 0 ? 0 : i; },
  adaptive: (buf, st) => {
    const has = [buf.findIndex(r => !r.sb), buf.findIndex(r => r.sb)];
    if (has[0] < 0) return has[1]; if (has[1] < 0) return has[0];
    for (const c of [0, 1]) if (st.n[c] < 2) return has[c];
    const tot = st.work[0] + st.work[1] + 1;
    const score = c => ((st.hard[c] + 0.5) / (st.work[c] + st.unit)) * (1 + Math.sqrt(2 * Math.log(tot / st.unit + 1) / (st.work[c] / st.unit + 0.05)));
    return score(1) > score(0) ? has[1] : has[0];
  },
};
// One pass, full budget per candidate, choosing from a look-ahead buffer. drawCost is charged per candidate drawn.
function ordered(rows, E, policy, BUF, drawCost) {
  const buf = [], st = { work: [0, 0], hard: [0, 0], n: [0, 0], unit: Math.max(1, E) };
  let next = 0, work = 0, hard = 0, at = null;
  while (true) {
    while (buf.length < BUF && next < rows.length) { buf.push(rows[next++]); work += drawCost; }
    if (!buf.length) break;
    const r = buf.splice(policy(buf, st), 1)[0], c = r.sb ? 1 : 0;
    work += r.w; st.work[c] += r.w; st.n[c]++;
    if (r.st === 'solved' && r.e > E) { hard++; st.hard[c]++; if (hard === K && at === null) at = work; }
  }
  return { work, at };
}
// Budget in rounds: every unresolved candidate gets the cap raised round by round. resume=true keeps the search.
function rounds(rows, E, P, budget, resume, first) {
  const caps = []; for (let c = Math.max(8, Math.round(first * P)); c < budget; c *= 2) caps.push(c); caps.push(budget);
  let work = 0, hard = 0, at = null, open = rows.slice(), prev = 0;
  for (const cap of caps) {
    const still = [];
    for (const r of open) {
      const resolves = r.x <= cap && (r.st === 'solved' || r.st === 'unsolvable');
      if (resolves) { work += (resume ? r.x - Math.min(prev, r.x) : r.x) + (r.w - r.x); if (r.st === 'solved' && r.e > E) { hard++; if (hard === K && at === null) at = work; } }
      else { work += resume ? cap - prev : cap; still.push(r); }
    }
    open = still; prev = cap;
  }
  return { work, at };
}
const out = [];
for (const file of files) {
  const { head, rows } = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  if (rows.length < 50) continue;
  const E = head.baseEffort, P = head.basePrimary, draw = Math.ceil(head.baseLen / 5) + 2;
  const variants = {
    generated: o => ordered(o, E, pick.generated, 1, 0),
    'adaptive, buffer 64': o => ordered(o, E, pick.adaptive, 64, draw),
    'adaptive, buffer 512': o => ordered(o, E, pick.adaptive, 512, draw),
    'survivors first, buffer 512': o => ordered(o, E, pick.survivorsFirst, 512, draw),
    'broken first, buffer 512': o => ordered(o, E, pick.brokenFirst, 512, draw),
    'rounds from 1.5x, restart': o => rounds(o, E, P, head.budget, false, 1.5),
    'rounds from 1.5x, resume': o => rounds(o, E, P, head.budget, true, 1.5),
  };
  const sums = {}, rnd = rngOf(999);
  for (let s = 0; s < SHUFFLES; s++) {
    const o = rows.slice(); for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
    for (const [name, fn] of Object.entries(variants)) { const r = fn(o), a = sums[name] || (sums[name] = { at: 0, miss: 0, work: 0 }); a.work += r.work; if (r.at === null) { a.at += r.work; a.miss++; } else a.at += r.at; }
  }
  const res = { game: head.game, base: head.base, baseEffort: E, basePrimary: P, budget: head.budget, n: rows.length, harder: rows.filter(r => r.st === 'solved' && r.e > E).length, variants: {} };
  for (const [name, a] of Object.entries(sums)) res.variants[name] = { toFourth: Math.round(a.at / SHUFFLES), misses: a.miss, total: Math.round(a.work / SHUFFLES) };
  out.push(res);
}
const j = process.argv.indexOf('--json'); if (j > 0) fs.writeFileSync(process.argv[j + 1], JSON.stringify(out, null, 1));
const names = Object.keys(out[0].variants);
console.log('Solver states to the 4th harder board, as a fraction of generated order (mean of ' + SHUFFLES + ' shuffles). Columns:'); names.forEach((n, i) => console.log('  ' + i + ' ' + n));
for (const r of out) { const g = r.variants.generated; console.log([r.game, r.base, 'E=' + r.baseEffort, r.harder + '/' + r.n, '| generated ' + Math.round(g.toFourth / 1000) + 'k' + (g.misses ? ' miss ' + g.misses : ''), '|', ...names.slice(1).map(n => (r.variants[n].toFourth / g.toFourth).toFixed(2)), '| total work rounds/resume vs generated', (r.variants['rounds from 1.5x, resume'].total / g.total).toFixed(2), 'restart', (r.variants['rounds from 1.5x, restart'].total / g.total).toFixed(2)].join(' ')); }
