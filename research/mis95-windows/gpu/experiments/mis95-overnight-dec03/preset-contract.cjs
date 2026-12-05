'use strict';
const assert = require('node:assert/strict');
const { path, root, product } = require('./paths.cjs');

async function initialPresets(backend, count, baseSeed, rotate) {
  const { FairGeneration } = require(path.join(backend, 'mis/fair-generation.cjs'));
  const programs = Object.freeze(Array.from({ length: count }, (_, id) => Object.freeze({
    id: 'preset-' + id, program: Object.freeze({ id })
  })));
  const frequency = Array(count).fill(0);
  const signal = new AbortController().signal;
  const session = {
    signalFor: () => signal, analysis: { gate: () => null },
    adapted: { generator: { create: options => options } }
  };
  for (let owner = 0; owner < 8; owner++) {
    const seed = (baseSeed + 7919 * owner) >>> 0;
    const job = { msg: { seed }, programs, baselineReady: Promise.resolve({}) };
    for (let index = 1; index <= 64; index++) {
      const replica = { role: 'gpu', index, seed: index, job };
      const options = await FairGeneration.prototype.context.call(session, replica);
      assert.equal(options.seed, index);
      const first = rotate ? (index - 1 + seed % count) % count : 0;
      assert.equal(options.program, programs[first].program);
      if (count === 1) assert.equal(options.programs, null);
      else {
        assert.equal(options.programs.length, count);
        options.programs.forEach((entry, i) => assert.equal(entry, programs[(first + i) % count]));
      }
      frequency[first]++;
    }
  }
  assert.equal(frequency.reduce((sum, n) => sum + n, 0), 512);
  return frequency;
}

(async () => {
  const stock = path.join(product, 'release/mis/win-unpacked/resources/app/backend');
  const previews = ['mis95-presets', 'mis95-seeds-presets'].map(name =>
    path.join(root, 'build', name, 'win-unpacked/resources/app/backend'));
  for (const [backend, rotate] of [[stock, false], ...previews.map(folder => [folder, true])]) {
    for (const seed of [0, 0xfffffff0]) {
      for (const count of [1, 4, 10]) {
        const frequency = await initialPresets(backend, count, seed, rotate);
        if (count === 10 && seed === 0) console.log(backend, frequency.join(', '));
      }
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
