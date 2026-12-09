const r = require(process.argv[2]);
const FLOOR = 1 / 16;
const lift = x => Math.max(FLOOR, (x.top || []).concat(Array(8).fill(0)).slice(0, 8).reduce((a, b) => a + b, 0) / 8 / x.baseEffort);
const key = x => [x.game, x.level, x.generator, x.rep].join('|');
const by = {};
for (const x of r.rows) (by[key(x)] || (by[key(x)] = {}))[x.variant] = x;
const pairs = Object.values(by).filter(p => p.ref && p.levels && p.ref.ok && p.levels.ok && !p.ref.hung && !p.levels.hung);
const gm = a => Math.exp(a.reduce((s, v) => s + Math.log(v), 0) / a.length);
const med = a => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
console.log('pairs', pairs.length);
const slot = (x, i) => Math.max((x.top || [])[i] || 0, 1e-9);
function summarize(name, ps) {
  if (!ps.length) return;
  const f = (g) => gm(ps.map(g));
  console.log(name.padEnd(34), String(ps.length).padStart(4),
    'lift', f(p => lift(p.ref)).toFixed(2), '->', f(p => lift(p.levels)).toFixed(2),
    ' ratio', f(p => lift(p.levels) / lift(p.ref)).toFixed(2),
    ' top1', f(p => (slot(p.levels, 0) + 1) / (slot(p.ref, 0) + 1)).toFixed(2),
    ' top8', f(p => (slot(p.levels, 7) + 1) / (slot(p.ref, 7) + 1)).toFixed(2),
    ' harder', (ps.reduce((s, p) => s + p.ref.harder, 0) / ps.length).toFixed(1), '->', (ps.reduce((s, p) => s + p.levels.harder, 0) / ps.length).toFixed(1),
    ' assessed', med(ps.map(p => p.ref.assessed)), '->', med(ps.map(p => p.levels.assessed)),
    ' t/o share ref', (ps.reduce((s, p) => s + p.ref.timeouts / Math.max(1, p.ref.assessed), 0) / ps.length).toFixed(2));
}
summarize('all', pairs);
const toShare = p => p.ref.timeouts / Math.max(1, p.ref.assessed);
summarize('ref timeouts 0', pairs.filter(p => p.ref.timeouts === 0));
summarize('ref t/o share (0,0.1]', pairs.filter(p => toShare(p) > 0 && toShare(p) <= 0.1));
summarize('ref t/o share (0.1,0.5]', pairs.filter(p => toShare(p) > 0.1 && toShare(p) <= 0.5));
summarize('ref t/o share >0.5', pairs.filter(p => toShare(p) > 0.5));
console.log();
summarize('ref harder == 0', pairs.filter(p => p.ref.harder === 0));
summarize('ref harder 1..7', pairs.filter(p => p.ref.harder > 0 && p.ref.harder < 8));
summarize('ref harder >= 8', pairs.filter(p => p.ref.harder >= 8));
console.log();
summarize('ref lift < 1', pairs.filter(p => lift(p.ref) < 1));
summarize('ref lift 1..2', pairs.filter(p => lift(p.ref) >= 1 && lift(p.ref) < 2));
summarize('ref lift 2..5', pairs.filter(p => lift(p.ref) >= 2 && lift(p.ref) < 5));
summarize('ref lift >= 5', pairs.filter(p => lift(p.ref) >= 5));
console.log();
const games = {};
for (const p of pairs) (games[p.ref.game] || (games[p.ref.game] = [])).push(p);
const gl = Object.entries(games).map(([g, ps]) => [g, ps, gm(ps.map(p => lift(p.levels) / lift(p.ref)))]).sort((a, b) => a[2] - b[2]);
console.log('games', gl.length, 'worse(<0.95)', gl.filter(x => x[2] < 0.95).length, 'better(>1.05)', gl.filter(x => x[2] > 1.05).length);
for (const [g, ps] of gl.slice(0, 8).concat(gl.slice(-8))) summarize(g.slice(0, 33), ps);
// how many levels-mode shortlist slots exceed 1.5x base primary? unknown; show distribution of top1/base
console.log();
console.log('median top1/base  ref', med(pairs.map(p => slot(p.ref, 0) / p.ref.baseEffort)).toFixed(2), 'levels', med(pairs.map(p => slot(p.levels, 0) / p.levels.baseEffort)).toFixed(2));
console.log('work  ref', med(pairs.map(p => p.ref.work / p.ref.seconds)).toFixed(2), 'levels', med(pairs.map(p => p.levels.work / p.levels.seconds)).toFixed(2));
console.log('wall secs/run  ref', (pairs.reduce((s,p)=>s+p.ref.secs,0)/pairs.length).toFixed(1), 'levels', (pairs.reduce((s,p)=>s+p.levels.secs,0)/pairs.length).toFixed(1));
