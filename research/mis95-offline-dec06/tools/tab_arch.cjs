'use strict';
const fs = require('fs'), path = require('path');
const dir = process.argv[2], names = ['cakemonsters', 'Pushy-V Pully-H', 'castlemouse', 'Bicycle-Kick Football', 'smother', 'Cucumber Surprise'];
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '-';
const all = [];
for (const f of fs.readdirSync(dir).filter(x => /^out-f\d\.json$/.test(x)).sort()) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const solved = d.rows.filter(r => r.baseStatus === 'solved' && r.cells.length);
  const t = { game: names[d.family], bases: solved.length, basesUnsolved: d.rows.length - solved.length, calib: d.calibSame + '/' + d.calibN, sv: 0, svH: 0, svQ: 0, br: 0, brH: 0, brQ: 0, svBig: 0, brBig: 0, perBase: [] };
  for (const r of solved) { const b = { id: r.id, E: r.baseEffort, thr: r.threshold, sv: 0, svH: 0, br: 0, brH: 0 };
    for (const [s, e] of r.cells) { const h = e > r.baseEffort, q = e >= r.threshold, big = e >= 1.25 * r.baseEffort;
      if (s) { t.sv++; b.sv++; if (h) { t.svH++; b.svH++; } if (q) t.svQ++; if (big) t.svBig++; } else { t.br++; b.br++; if (h) { t.brH++; b.brH++; } if (q) t.brQ++; if (big) t.brBig++; } }
    t.perBase.push(b); }
  all.push(t);
  console.log(`${t.game}: ${t.bases} solved bases (${t.basesUnsolved} skipped), calibration ${t.calib} | survives n=${t.sv} harder ${pct(t.svH, t.sv)} >=1.25x ${pct(t.svBig, t.sv)} qualifying ${pct(t.svQ, t.sv)} | broken n=${t.br} harder ${pct(t.brH, t.br)} >=1.25x ${pct(t.brBig, t.br)} qualifying ${pct(t.brQ, t.br)}`);
  for (const b of t.perBase) console.log(`   base ${b.id} E=${b.E} thr=${b.thr}: survives ${b.svH}/${b.sv} (${pct(b.svH, b.sv)}) broken ${b.brH}/${b.br} (${pct(b.brH, b.br)})`);
}
fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(all, null, 1));
