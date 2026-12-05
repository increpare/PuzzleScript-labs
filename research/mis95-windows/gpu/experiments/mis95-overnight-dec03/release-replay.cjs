'use strict';
const assert = require('node:assert/strict');
const {path,product} = require('./paths.cjs');

async function replayReleased(source, proofs) {
  const backend = path.join(product,'release/mis/win-unpacked/resources/app/backend');
  const {WorkerClient} = require(path.join(backend,'mis/worker-client.cjs'));
  const worker = new WorkerClient(path.join(backend,'mis/engine-worker.cjs'),{
    engine:path.join(backend,'engine'),validationCache:false,
  });
  try {
    const {revision} = await worker.request({op:'compile',source});
    let checked = 0;
    for (const {board,solution} of proofs) {
      const proof = await worker.request({op:'validate',revision,board,solution});
      assert(proof.valid && proof.engine==='MIS original Labs engine','A solution failed released original-engine replay');
      checked++;
    }
    const stats = await worker.request({op:'validation_stats',revision});
    assert.equal(stats.replays,checked);
    assert.equal(stats.cache_hits,0);
    assert.equal(stats.invalid,0);
    return {backend,checked,cacheHits:stats.cache_hits,invalid:stats.invalid};
  } finally { await worker.close(); }
}

module.exports = {replayReleased};
