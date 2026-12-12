'use strict';
const assert = require('node:assert/strict');
const os = require('node:os');
const { gunzipSync } = require('node:zlib');
const { fs, path, work, read } = require('./paths.cjs');

// Re-score previously replayed event streams without launching a solver.
// The comparison is paired within a game, base and seed.
os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
const cutoffs = [1000, 2000, 5000, 6000, 10000];
const counts = cutoffs.map(ms => ({ ms, agree: 0, reversed: 0, tiedEarly: 0, tiedFinal: 0 }));
const samples = [];
function prefixCounts(family, trial, mode) {
  const file = [family, 1, trial, mode].join('-') + '.json';
  const row = read(path.join(work, 'desktop-screen', file));
  assert(row.passed && row.budget === cutoffs.at(-1) && row.bases.length === 1);
  const base = row.bases[0];
  const seen = new Set(), result = cutoffs.map(() => 0);
  const events = gunzipSync(fs.readFileSync(path.join(row.dir, 'candidates.jsonl.gz'))).toString();
  for (const line of events.split('\n')) {
    if (!line) continue;
    const e = JSON.parse(line);
    assert.equal(e.id, base.id);
    if (e.r.effort < base.threshold) continue;
    const key = JSON.stringify(e.board);
    if (seen.has(key)) continue;
    seen.add(key);
    for (let i = 0; i < cutoffs.length; i++) if (e.ms <= cutoffs[i]) result[i]++;
  }
  assert.equal(result.at(-1), base.qual);
  return { base: base.id, threshold: base.threshold, result };
}
for (let family = 0; family < 6; family++) {
  for (let trial = 0; trial < 3; trial++) {
    const cpu = prefixCounts(family, trial, 'cpu9');
    const gpu = prefixCounts(family, trial, 'splitWarp');
    assert.equal(cpu.base, gpu.base);
    assert.equal(cpu.threshold, gpu.threshold);
    const signs = gpu.result.map((value, i) => Math.sign(value - cpu.result[i]));
    signs.forEach((sign, i) => {
      const field = !signs.at(-1) ? 'tiedFinal' : !sign ? 'tiedEarly' : sign === signs.at(-1) ? 'agree' : 'reversed';
      counts[i][field]++;
    });
    samples.push({ family, trial, base: cpu.base, cpu: cpu.result, hybrid: gpu.result });
  }
}
const file = path.join(work, 'early-screen.json'), temp = file + '.' + process.pid + '.tmp';
fs.writeFileSync(temp, JSON.stringify({ cutoffs, counts, samples }, null, 2));
fs.renameSync(temp, file);
console.table(counts);
