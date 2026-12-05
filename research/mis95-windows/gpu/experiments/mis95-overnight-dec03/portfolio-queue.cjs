'use strict';
const assert = require('node:assert/strict');

// Each native slot can claim any unfinished board. GPU copies start at the
// back so they can work while the CPU is busy, without reserving any boards.
async function runQueue(boards, order, assist, solve, {cpuWidth=8,gpuWidth=8,refill=false}={}) {
  assert(Number.isInteger(cpuWidth) && cpuWidth>=0 && cpuWidth<=8);
  assert(Number.isInteger(gpuWidth) && gpuWidth>=1 && gpuWidth<=32 && (cpuWidth || assist));
  assert.equal(order.length, boards.length);
  assert.equal(new Set(order).size, boards.length);
  assert(order.every(i => Number.isInteger(i) && i >= 0 && i < boards.length));
  const winners = new Map(), controllers = new Map(), completed = [];
  const submitted = {cpu:0, gpu:0};
  let cursor = 0, readyMs, cancellations = 0, cancelledReceipts = 0;
  const started = performance.now();
  function record(i, device, result) {
    if (result.cancelled) {
      assert.equal(device, 'gpu');
      assert.equal(winners.get(i)?.device, 'cpu');
      cancellations++;
      cancelledReceipts += result.receipts || 0;
      return;
    }
    completed.push({i, device, result});
    if (winners.has(i)) return;
    winners.set(i, {device, result});
    if (winners.size === boards.length) readyMs = performance.now() - started;
    if (device === 'cpu') controllers.get(i)?.abort();
  }
  async function cpuLane(slot) {
    while (cursor < order.length) {
      const i = order[cursor++];
      if (winners.has(i)) continue;
      submitted.cpu++;
      record(i, 'cpu', await solve('cpu', boards[i], slot));
    }
  }
  const pending = Array.from({length:Math.min(cpuWidth, boards.length)}, (_, slot) => cpuLane(slot));
  let peakGpuQueries = 0, activeGpu = 0;
  if (assist) {
    const gpuOrder = cpuWidth===0 ? order : (refill ? [...order] : order.slice(cpuWidth).slice(-gpuWidth)).reverse();
    let gpuCursor = 0;
    async function gpuLane() {
      while (gpuCursor < gpuOrder.length) {
        const i = gpuOrder[gpuCursor++];
        if (winners.has(i)) continue;
        const control = new AbortController();
        controllers.set(i, control);
        submitted.gpu++;
        peakGpuQueries = Math.max(peakGpuQueries, ++activeGpu);
        try { record(i, 'gpu', await solve('gpu', boards[i], i, control.signal)); }
        finally { activeGpu--; controllers.delete(i); }
      }
    }
    for (let lane=0; lane<Math.min(gpuWidth,gpuOrder.length); lane++) pending.push(gpuLane());
  }
  const settled = await Promise.allSettled(pending);
  for (const item of settled) if (item.status === 'rejected') throw item.reason;
  const drainMs = performance.now() - started;
  assert.equal(winners.size, boards.length);
  const gpuWins = [...winners.values()].filter(w => w.device === 'gpu').length;
  return {readyMs, drainMs, cpuWins:boards.length-gpuWins, gpuWins, submitted,peakGpuQueries,
    cancellations, cancelledReceipts, completed};
}

module.exports = {runQueue};
