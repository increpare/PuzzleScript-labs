'use strict';
// Budget-level scheduling on recorded outcomes. A candidate climbs levels: level i caps its primary search at caps[i].
// Arm i of the scheduler = "take the oldest candidate waiting below level i and raise it to level i" (arm 0 draws a new one).
// Compared with the product-like baseline: every candidate gets the full budget at once, in generated order.
// usage: node simulate3.cjs <funnel dir> [--json out.json]
const fs = require('fs'), path = require('path');
const dir = process.argv[2];
const files = fs.readdirSync(dir).filter(f => /^f\d+-b\d+\.json$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
function rngOf(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const SHUFFLES = 200, K = 4;
function baseline(rows, E) { let work = 0, hard = 0, at = null; for (const r of rows) { work += r.w; if (r.st === 'solved' && r.e > E && ++hard === K && at === null) at = work; } return { work, at, hard }; }
function levels(rows, E, caps, resume, mode) {
  const L = caps.length, queues = caps.map(() => []), st = caps.map(() => ({ work: 0, hard: 0, n: 0 }));
  let next = 0, work = 0, hard = 0, at = null, unit = Math.max(1, caps[0]);
  const avail = i => i === 0 ? next < rows.length : queues[i - 1].length > 0;
  while (true) {
    let arm = -1;
    if (mode === 'lowestFirst') { for (let i = 0; i < L; i++) if (avail(i)) { arm = i; break; } }
    else { // bandit: harder boards per state at each level, with an optimism bonus
      let best = -Infinity; const tot = work + 1;
      for (let i = 0; i < L; i++) { if (!avail(i)) continue; const s = st[i];
        const score = s.n < 3 ? Infinity - i : ((s.hard + 0.5) / (s.work + unit)) * (1 + Math.sqrt(2 * Math.log(tot / unit + 1) / (s.work / unit + 0.05)));
        if (score > best) { best = score; arm = i; } }
    }
    if (arm < 0) break;
    const r = arm === 0 ? rows[next++] : queues[arm - 1].shift(), cap = caps[arm], prev = arm ? caps[arm - 1] : 0;
    let w;
    if (r.x <= cap && (r.st === 'solved' || r.st === 'unsolvable')) { w = (resume ? r.x - Math.min(prev, r.x) : r.x) + (r.w - r.x); if (r.st === 'solved' && r.e > E) { hard++; st[arm].hard++; if (hard === K && at === null) at = work + w; } }
    else { w = resume ? cap - prev : cap; if (arm + 1 < L) queues[arm].push(r); }
    work += w; st[arm].work += w; st[arm].n++;
  }
  return { work, at, hard };
}
const out = [];
for (const file of files) {
  const { head, rows } = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  if (rows.length < 50) continue;
  const E = head.baseEffort, P = head.basePrimary, caps = [];
  for (let c = Math.max(8, Math.round(1.5 * P)); c < head.budget; c *= 2) caps.push(c); caps.push(head.budget);
  const variants = { generated: o => baseline(o, E),
    'lowest level first, restart': o => levels(o, E, caps, false, 'lowestFirst'), 'lowest level first, resume': o => levels(o, E, caps, true, 'lowestFirst'),
    'level bandit, restart': o => levels(o, E, caps, false, 'bandit'), 'level bandit, resume': o => levels(o, E, caps, true, 'bandit') };
  const sums = {}, rnd = rngOf(4242);
  for (let s = 0; s < SHUFFLES; s++) {
    const o = rows.slice(); for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
    for (const [name, fn] of Object.entries(variants)) { const r = fn(o), a = sums[name] || (sums[name] = { at: 0, miss: 0, work: 0, hard: 0 }); a.work += r.work; a.hard += r.hard; if (r.at === null) { a.at += r.work; a.miss++; } else a.at += r.at; }
  }
  const res = { game: head.game, base: head.base, baseEffort: E, basePrimary: P, budget: head.budget, caps, n: rows.length, harder: rows.filter(r => r.st === 'solved' && r.e > E).length,
    timeouts: rows.filter(r => r.st !== 'solved' && r.st !== 'unsolvable').length, variants: {} };
  for (const [name, a] of Object.entries(sums)) res.variants[name] = { toFourth: Math.round(a.at / SHUFFLES), misses: a.miss, total: Math.round(a.work / SHUFFLES), harder: +(a.hard / SHUFFLES).toFixed(1) };
  out.push(res);
}
const j = process.argv.indexOf('--json'); if (j > 0) fs.writeFileSync(process.argv[j + 1], JSON.stringify(out, null, 1));
console.log('States to the 4th harder board relative to generated order (mean of ' + SHUFFLES + ' shuffles); then total states to exhaust the same 800 candidates, relative');
console.log('game base | E P budget levels | harder timeouts /n | generated to-4th | lowest-first restart, resume | bandit restart, resume | totals: lowest restart, bandit restart');
for (const r of out) { const v = r.variants, g = v.generated, f = n => (v[n].toFourth / g.toFourth).toFixed(2), t = n => (v[n].total / g.total).toFixed(2);
  console.log([r.game, r.base, '|', r.baseEffort, r.basePrimary, r.budget, r.caps.length, '|', r.harder, r.timeouts, '/' + r.n, '|', Math.round(g.toFourth / 1000) + 'k', '|', f('lowest level first, restart'), f('lowest level first, resume'), '|', f('level bandit, restart'), f('level bandit, resume'), '|', t('lowest level first, restart'), t('level bandit, restart')].join(' ')); }
