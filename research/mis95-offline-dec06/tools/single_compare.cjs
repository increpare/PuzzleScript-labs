// node single_compare.cjs <ref run json> <ref variant> <new run json> <new variant>
const fs = require('fs');
const [fa, va, fb, vb] = process.argv.slice(2);
const A = JSON.parse(fs.readFileSync(fa)).rows.filter(r => r.variant === va);
const B = JSON.parse(fs.readFileSync(fb)).rows.filter(r => r.variant === vb);
const key = r => r.game + '|' + r.level + '|' + r.generator + '|' + r.rep;
const lift = r => { const t = r.top || []; let s = 0; for (let i = 0; i < 8; i++) s += (t[i] || 0); return Math.max(1 / 16, s / 8 / r.baseEffort); };
const mB = new Map(B.map(r => [key(r), r]));
const pairs = [];
for (const a of A) { const b = mB.get(key(a)); if (!b) continue; if (!a.ok || !b.ok || a.hung || b.hung) continue; pairs.push({ a, b, g: a.game, lr: Math.log(lift(b) / lift(a)), wall: !!(a.hitWall || b.hitWall) }); }
function summarize(ps, label) {
  const byGame = new Map(); for (const p of ps) { if (!byGame.has(p.g)) byGame.set(p.g, []); byGame.get(p.g).push(p.lr); }
  const games = [...byGame.values()].map(v => v.reduce((x, y) => x + y, 0) / v.length);
  const mean = games.reduce((x, y) => x + y, 0) / games.length;
  let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const bs = []; for (let i = 0; i < 4000; i++) { let s = 0; for (let j = 0; j < games.length; j++) s += games[Math.floor(rnd() * games.length)]; bs.push(s / games.length); }
  bs.sort((x, y) => x - y);
  const pct = x => ((Math.exp(x) - 1) * 100).toFixed(1) + '%';
  const better = ps.filter(p => p.lr > 1e-9).length, worse = ps.filter(p => p.lr < -1e-9).length;
  const gm = k => Math.exp(ps.reduce((s, p) => s + Math.log(lift(p[k])), 0) / ps.length).toFixed(3);
  console.log(label, 'pairs', ps.length, 'games', games.length, 'ratio', pct(mean), '[' + pct(bs[100]) + ', ' + pct(bs[3899]) + ']', 'better', better, 'worse', worse, 'same', ps.length - better - worse, 'geomean', gm('a'), '->', gm('b'));
}
console.log('rows', A.length, B.length, 'hitWall', A.filter(r => r.hitWall).length, B.filter(r => r.hitWall).length, 'hung', A.filter(r => r.hung).length, B.filter(r => r.hung).length);
summarize(pairs, 'all  ');
summarize(pairs.filter(p => !p.wall), 'clean');
const byGen = new Map(); for (const p of pairs.filter(p => !p.wall)) { if (!byGen.has(p.a.generator)) byGen.set(p.a.generator, []); byGen.get(p.a.generator).push(p); }
for (const [g, ps] of byGen) { const m = ps.reduce((s, p) => s + p.lr, 0) / ps.length; console.log('  ', g.padEnd(14), ps.length, ((Math.exp(m) - 1) * 100).toFixed(1) + '%', 'better', ps.filter(p => p.lr > 1e-9).length, 'worse', ps.filter(p => p.lr < -1e-9).length); }
const srt = pairs.filter(p => !p.wall).sort((x, y) => x.lr - y.lr);
console.log('worst', srt.slice(0, 5).map(p => p.g.slice(0, 22) + ' L' + p.a.level + ' ' + p.a.generator + ' ' + Math.exp(p.lr).toFixed(2)).join('; '));
console.log('best ', srt.slice(-5).map(p => p.g.slice(0, 22) + ' L' + p.a.level + ' ' + p.a.generator + ' ' + Math.exp(p.lr).toFixed(2)).join('; '));
// harder per run, assessed
const sum = (rs, k) => rs.reduce((s, r) => s + (r[k] || 0), 0);
console.log('harder', sum(pairs.map(p => p.a), 'harder'), sum(pairs.map(p => p.b), 'harder'), 'assessed', sum(pairs.map(p => p.a), 'assessed'), sum(pairs.map(p => p.b), 'assessed'));
