// node seeds_compare.cjs <seed-11 auto json> <seed-11 rules json> <seed-12 json with auto + rules>
// Auto reward rules against the current rule, per seed and pooled; 95% intervals by resampling levels.
const fs = require('fs');
const rows = f => JSON.parse(fs.readFileSync(f)).rows;
const [fa, fr, f2] = process.argv.slice(2);
const lift = r => { const t = r.top || []; let s = 0; for (let i = 0; i < 8; i++) s += (t[i] || 0); return Math.max(1 / 16, s / 8 / r.baseEffort); };
const key = r => r.game + '|' + r.level;
function table(rs) { const m = {}; for (const r of rs) { if (!r.ok || r.hung) continue; (m[r.variant] = m[r.variant] || new Map()).set(key(r), r); } return m; }
const s11 = table(rows(fa).concat(rows(fr))), s12 = table(rows(f2));
const base = Object.keys(s11).find(v => !['shortlist', 'rank', 'gain'].includes(v));
const base12 = Object.keys(s12).find(v => !['shortlist', 'rank', 'gain'].includes(v));
let seed = 99; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
function ci(v) { const n = v.length, m = v.reduce((a, b) => a + b, 0) / n, bs = []; for (let i = 0; i < 4000; i++) { let s = 0; for (let j = 0; j < n; j++) s += v[Math.floor(rnd() * n)]; bs.push(s / n); } bs.sort((a, b) => a - b); const p = x => ((Math.exp(x) - 1) * 100).toFixed(1); return p(m) + '% [' + p(bs[100]) + ', ' + p(bs[3899]) + ']'; }
function diffs(t, a, b) { const out = new Map(); for (const [k, ra] of t[a]) { const rb = t[b].get(k); if (rb) out.set(k, Math.log(lift(rb) / lift(ra))); } return out; }
const gm = m => Math.exp([...m.values()].reduce((s, r) => s + Math.log(lift(r)), 0) / m.size).toFixed(2);
console.log('seed 11 current', gm(s11[base]), s11[base].size, ' seed 12 current', gm(s12[base12]), s12[base12].size);
for (const v of ['shortlist', 'rank', 'gain']) {
  const d1 = diffs(s11, base, v), d2 = diffs(s12, base12, v);
  const bw = d => { const x = [...d.values()]; return x.filter(y => y > Math.log(1.05)).length + ' / ' + x.filter(y => y < -Math.log(1.05)).length; };
  const pooled = []; for (const [k, x] of d1) { const y = d2.get(k); pooled.push(y === undefined ? x : (x + y) / 2); }
  console.log(v.padEnd(10), 's11', gm(s11[v]), ci([...d1.values()]), 'b/w', bw(d1), '| s12', gm(s12[v]), ci([...d2.values()]), 'b/w', bw(d2), '| pooled', ci(pooled), 'both seeds better', [...d1].filter(([k, x]) => x > 0 && d2.get(k) > 0).length, 'both worse', [...d1].filter(([k, x]) => x < 0 && d2.get(k) < 0).length);
}
for (const [a, b] of [['shortlist', 'gain'], ['shortlist', 'rank']]) { const d1 = diffs(s11, a, b), d2 = diffs(s12, a, b); const pooled = []; for (const [k, x] of d1) { const y = d2.get(k); pooled.push(y === undefined ? x : (x + y) / 2); } console.log(b, 'vs', a, 'pooled', ci(pooled)); }
// never-tried transforms in Auto rows
for (const [n, t] of [['seed 11', s11], ['seed 12', s12]]) for (const v of Object.keys(t)) { let c = 0; for (const r of t[v].values()) if ((r.transforms || []).some(x => !x.pulls)) c++; console.log(n, v, 'levels with a never-tried transform', c, 'of', t[v].size); }
