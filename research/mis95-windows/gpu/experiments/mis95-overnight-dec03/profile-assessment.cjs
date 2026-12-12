'use strict';
const { performance } = require('node:perf_hooks');

// Observe requests without sharing results or changing cancellation. This is
// a diagnostic phase with its own receipts, outside the performance comparisons.
function profileAssessment(live) {
  const completed = new Map();
  let retainedBytes = 0;
  const totals = {requests:0, eligible:0, crossOwnerHits:0, observedWaitMs:0, hitWaitMs:0, evictions:0};
  const score = live.scoreCandidate;
  live.scoreCandidate = async function(job, board, options, context, originalKey) {
    // One LiveGeneration owns a single compiled game. The complete board and
    // assessment options must agree, including budget, refinement and gate.
    const cells = board.cells instanceof Int32Array ? board.cells : Int32Array.from(board.cells);
    const key = JSON.stringify([board.w, board.h, this.core.cellsKey(cells),
      Object.entries(options).sort(([a],[b]) => a.localeCompare(b))]);
    const prior = completed.get(key);
    const hit = prior !== undefined && prior.owner !== job.owner;
    totals.requests++;
    if (hit) totals.crossOwnerHits++;
    const start = performance.now();
    const result = await score.call(this, job, board, options, context, originalKey);
    const elapsed = performance.now() - start;
    totals.observedWaitMs += elapsed;
    if (hit) totals.hitWaitMs += elapsed;
    if (result.status === 'solved' && result.validated_original && result.refined && !result.bfsDeferred) {
      totals.eligible++;
      const bytes = 2 * (key.length + JSON.stringify(result).length);
      if (bytes <= 8 * 1024 * 1024) {
        const replaced = completed.get(key);
        if (replaced) { retainedBytes -= replaced.bytes; completed.delete(key); }
        completed.set(key, {owner:job.owner, bytes});
        retainedBytes += bytes;
        while (completed.size > 2048 || retainedBytes > 8 * 1024 * 1024) {
          const oldest = completed.keys().next().value;
          retainedBytes -= completed.get(oldest).bytes;
          completed.delete(oldest);
          totals.evictions++;
        }
      }
    }
    return result;
  };
  return totals;
}

// Every validation still goes to its original native worker. Count how often
// an identical board and path already passed in this compiled game and how
// long those repeat calls actually occupied their slots.
function profileValidations(live) {
  const completed = new Map();
  const totals = {evictions:0, retainedBytes:0, slotsWithOriginalGrid:0, slots:0, byPool:{}};
  for (const [name,pool] of Object.entries({native:live.pool, scorer:live.scorer})) {
    if (!pool) continue;
    const counts = {calls:0,hits:0,samePoolHits:0,valid:0,elapsedMs:0,hitMs:0};
    totals.byPool[name] = counts;
    for (const slot of pool.slots) {
      const backend = slot.client;
      totals.slots++;
      if (backend.original) totals.slotsWithOriginalGrid++;
      const request = backend.request;
      backend.request = async function(query) {
        if (query.op !== 'validate_original') return request.call(this, query);
        const words = Int32Array.from(query.grid);
        const key = query.width + '/' + query.height + '/' + words.length + '/' +
          Buffer.from(words.buffer).toString('latin1') + Buffer.from(query.solution).toString('latin1');
        const prior = completed.get(key);
        counts.calls++;
        if (prior) {
          counts.hits++;
          if (prior === name) counts.samePoolHits++;
        }
        const started = performance.now();
        const result = await request.call(this, query);
        const elapsed = performance.now()-started;
        counts.elapsedMs += elapsed;
        if (prior) counts.hitMs += elapsed;
        if (result.valid) {
          counts.valid++;
          const bytes = key.length*2 + 64;
          if (bytes <= 8*1024*1024) {
            if (completed.delete(key)) totals.retainedBytes -= bytes;
            completed.set(key,name);
            totals.retainedBytes += bytes;
            while (completed.size > 4096 || totals.retainedBytes > 8*1024*1024) {
              const first = completed.keys().next().value;
              completed.delete(first);
              totals.retainedBytes -= first.length*2 + 64;
              totals.evictions++;
            }
          }
        }
        return result;
      };
    }
  }
  return totals;
}

module.exports = { profileAssessment, profileValidations };
