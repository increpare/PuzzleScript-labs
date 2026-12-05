'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {runQueue} = require('./portfolio-queue.cjs');

const order = Array.from({length:16}, (_, i) => i);
const proof = i => ({expanded:i, status:'solved', solution:[i % 5]});

test('eight native workers remain available for every board and every losing GPU copy drains', async () => {
  for (const assist of [false, true]) {
    const active = new Set();
    let highWater = 0;
    const result = await runQueue(order, order, assist, async (device, i, slot, signal) => {
      if (device === 'gpu') return new Promise(resolve => {
        signal.addEventListener('abort', () => resolve({cancelled:true, receipts:2}), {once:true});
      });
      assert(!active.has(slot));
      active.add(slot);
      highWater = Math.max(highWater, active.size);
      await new Promise(resolve => setImmediate(resolve));
      active.delete(slot);
      return proof(i);
    });
    assert.equal(highWater, 8);
    assert.equal(result.cpuWins, 16);
    assert.equal(result.submitted.cpu, 16);
    assert.equal(result.submitted.gpu, assist ? 8 : 0);
    assert.equal(result.cancellations, result.submitted.gpu);
    assert.equal(result.cancelledReceipts, 2 * result.submitted.gpu);
    assert(result.readyMs <= result.drainMs);
    assert.equal(result.completed.length, 16);
  }
});

test('the CPU skips GPU-finished boards in the same rotated order', async () => {
  const rotated = order.map(i => (i + 5) % order.length);
  const assigned = {cpu:[], gpu:[]};
  const result = await runQueue(order, rotated, true, async (device, i) => {
    assigned[device].push(i);
    if (device === 'cpu') await new Promise(resolve => setImmediate(resolve));
    return proof(i);
  });
  assert.deepEqual(assigned.cpu, rotated.slice(0, 8));
  assert.deepEqual(assigned.gpu, rotated.slice(8).reverse());
  assert.equal(result.gpuWins, 8);
  assert.equal(result.cancellations, 0);
  for (const entry of result.completed) assert.deepEqual(entry.result, proof(entry.i));
});

test('32 device slots refill over 48 boards and preserve the input order for GPU-only work', async () => {
  const many=Array.from({length:48},(_,i)=>i);
  const starts=[];
  const r=await runQueue(many,many,true,async(device,i)=>{
    assert.equal(device,'gpu');
    starts.push(i);
    await new Promise(resolve=>setImmediate(resolve));
    return proof(i);
  },{cpuWidth:0,gpuWidth:32,refill:true});
  assert.deepEqual(starts,many);
  assert.equal(r.peakGpuQueries,32);
  assert.equal(r.gpuWins,48);
  assert.equal(r.completed.length,48);
});
