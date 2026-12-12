// Compare Auto-mode benchmark variants per level.
//   node auto_compare.cjs <single-transform run json> <baseline auto json> [<auto variants json>]
// Lift = mean of the top 8 efforts / base effort, floored at 1/16 (the benchmark's score).
// Intervals: 2,000 resamples of levels (the quick set has one level per game).
const fs = require('fs');
const path = require('path');
const load = f => JSON.parse(fs.readFileSync(path.resolve(f), 'utf8')).rows;
const lift = r => { if (!r || !r.ok || !r.baseEffort) return null; let s = 0; for (let i = 0; i < 8; i++) s += (r.top[i] || 0); return Math.max(1 / 16, s / 8 / r.baseEffort); };
const gm = a => Math.exp(a.reduce((s, x) => s + Math.log(x), 0) / a.length);
const lk = r => r.game + '|' + r.level;
function ci(ratios) {
  let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const out = [];
  for (let i = 0; i < 2000; i++) { let s = 0; for (let j = 0; j < ratios.length; j++) s += Math.log(ratios[Math.floor(rnd() * ratios.length)]); out.push(Math.exp(s / ratios.length)); }
  out.sort((a, b) => a - b); return [out[50], out[1949]];
}
const pct = x => (x >= 1 ? '+' : '') + ((x - 1) * 100).toFixed(1) + '%';
const single = {}; // level -> {transform: lift}
load(process.argv[2]).filter(r => r.variant === 'ref' && r.generator !== 'auto').forEach(r => { const l = lift(r); if (l != null) (single[lk(r)] = single[lk(r)] || {})[r.generator] = l; });
const variants = {};
const add = f => load(f).forEach(r => { (variants[r.variant] = variants[r.variant] || {})[lk(r)] = r; });
add(process.argv[3]); if (process.argv[4]) add(process.argv[4]);
const names = Object.keys(variants); const base = variants[names[0]];
console.log('variant      levels  score  vs ' + names[0] + ' [95% CI]            better/worse  vs best transform [95% CI]     none harder  wall  share on best (q25/med/q75)');
names.forEach(n => {
  const v = variants[n]; const keys = Object.keys(v).filter(k => lift(v[k]) != null && lift(base[k]) != null && single[k]);
  const ls = keys.map(k => lift(v[k]));
  const rb = keys.map(k => lift(v[k]) / lift(base[k]));
  const ro = keys.map(k => lift(v[k]) / Math.max.apply(null, Object.values(single[k])));
  const shares = keys.map(k => { const s = single[k]; const best = Object.keys(s).sort((a, b) => s[b] - s[a])[0]; let tot = 0, on = 0; (v[k].transforms || []).forEach(t => { tot += t.ms; if (t.id === best) on += t.ms; }); return tot ? on / tot : 0; }).sort((a, b) => a - b);
  const q = f => shares[Math.floor(shares.length * f)].toFixed(2);
  const c1 = ci(rb), c2 = ci(ro);
  console.log([n.padEnd(12), String(keys.length).padStart(6), gm(ls).toFixed(2).padStart(6),
    (' ' + pct(gm(rb)) + ' [' + pct(c1[0]) + ', ' + pct(c1[1]) + ']').padEnd(34),
    (rb.filter(x => x > 1.05).length + '/' + rb.filter(x => x < 1 / 1.05).length).padEnd(13),
    (pct(gm(ro)) + ' [' + pct(c2[0]) + ', ' + pct(c2[1]) + ']').padEnd(30),
    String(keys.filter(k => !(v[k].harder > 0)).length).padStart(11), String(keys.filter(k => v[k].hitWall).length).padStart(5), '  ' + q(.25) + '/' + q(.5) + '/' + q(.75)].join(' '));
});
const ks = Object.keys(single); console.log('single transforms: average ' + gm(ks.map(k => gm(Object.values(single[k])))).toFixed(2) + ', best per level ' + gm(ks.map(k => Math.max.apply(null, Object.values(single[k])))).toFixed(2) + ' (' + ks.length + ' levels)');
