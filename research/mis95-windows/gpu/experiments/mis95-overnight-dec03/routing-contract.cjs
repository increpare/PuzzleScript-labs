'use strict';
const assert = require('node:assert/strict');
const { fs, path, work, root, read, fixture } = require('./paths.cjs');
const backend = path.join(root, 'build/mis95-routing/win-unpacked/resources/app/backend');
const engine = path.join(backend, 'engine');
const { WorkerClient } = require(path.join(backend, 'mis/worker-client.cjs'));
const { NativeMisBackend } = require(path.join(backend, 'mis/native-backend.cjs'));
const { makeProjector } = require(path.join(backend, 'mis/gpu-board-projection.cjs'));
const out = path.join(work, 'routing-contract-' + Date.now());
fs.mkdirSync(out);
function remap(projected, fromStride, toStride, map) {
  const objects = Array(projected.w * projected.h * toStride).fill(0);
  for (let tile = 0; tile < projected.w * projected.h; tile++) {
    for (let w = 0; w < fromStride; w++) {
      let bits = projected.cells[tile * fromStride + w] >>> 0;
      while (bits) {
        const id = map[w * 32 + 31 - Math.clz32(bits & -bits)];
        const at = tile * toStride + (id >>> 5);
        objects[at] = (objects[at] | (1 << (id & 31))) >>> 0;
        bits = (bits & (bits - 1)) >>> 0;
      }
    }
  }
  return objects;
}
function edgeCases() {
  const objects = Array(35).fill(null);
  for (const [id, layer] of [[0, 0], [1, 0], [31, 33], [32, 34], [33, 35], [34, 36]]) objects[id] = { layer };
  const idMap = objects.map((o, id) => o ? ({0:0,1:1,31:2,32:3,33:3,34:-1})[id] : -1);
  const project = makeProjector({ original: { objects, layerCount: 37, stride: 2 }, idMap }, [33, 0, 31, 1], 2);
  assert.deepEqual(project({w:1,h:2,cells:[-2147483647,7,2,0]}), [2147483650,2,1,0]);
  for (const cells of [[3,0],[4,0],[0.2,0],[0,2**32],[0],[0,-2147483649]]) {
    assert.throws(() => project({w:1,h:1,cells}));
  }
}
async function check(f, authored) {
  const source = fs.readFileSync(path.join(authored ? path.join(work,'authored-holdout') : fixture, 'game'+f+'.txt'), 'utf8');
  const worker = new WorkerClient(path.join(backend,'mis/engine-worker.cjs'), {engine});
  const compiler = new WorkerClient(path.join(backend,'mis/compiler-worker.cjs'), {reference:path.join(engine,'typescript')});
  let native;
  try {
    const p = await worker.request({op:'compile',source});
    const gpu = await compiler.request({op:'compile',source:p.source});
    const names = new Map(gpu.objects.filter(Boolean).map(o=>[o.name,o.id]));
    const map = p.solver.objects.map(o=>o ? names.get(o.name) : -1);
    const project = makeProjector(p, map, gpu.stride);
    const cases = authored ? p.levels.filter(l=>l.board.w*l.board.h<=512).slice(0,24) :
      Array.from({length:24}, (_,i)=>read(path.join(root,'gpu/mis/scoring/out/lane-profile-r2/case-'+f+'-'+i+'.json')));
    let inlined=0, deferred=0;
    if (!authored) {
      native = new NativeMisBackend({engineClient:worker,prepared:p,source,log:path.join(out,'native-'+f+'.log')});
      await native.initialize();
    }
    for (const c of cases) {
      const b = {...c.board, cells:Array.from(c.board.cells)};
      const projected = await worker.request({op:'project',revision:p.revision,board:b});
      assert.deepEqual(project(b),remap(projected,p.solver.stride,gpu.stride,map));
      if (!native) continue;
      const r = await native.assess(b,{...c.options,skipBfs:true});
      const cap = Math.max(1,c.result.expanded+6);
      assert.equal(r.bfsDeferred,cap>64);
      const lanes = {...c.result.lanes};
      if (cap>64) { delete lanes.bfs; deferred++; } else inlined++;
      assert.deepEqual(r.lanes,lanes);
      assert.equal(r.effort,Math.max(1,Math.min(...Object.values(lanes))));
      for (const field of ['status','solution','expanded']) assert.deepEqual(r[field],c.result[field]);
      assert((await worker.request({op:'validate',revision:p.revision,board:b,solution:r.solution})).valid);
    }
    return {f,authored,boards:cases.length,inlined,deferred};
  } finally { await native?.close(); await compiler.close(); await worker.close(); }
}
(async()=>{
  process.env.MIS95_INLINE_BFS_CAP='64';
  edgeCases();
  const rows=[];
  for (const authored of [false,true]) for(let f=0;f<6;f++) {
    const r=await check(f,authored); rows.push(r); console.log(r);
  }
  assert(rows.some(r=>r.inlined) && rows.some(r=>r.deferred));
  fs.writeFileSync(path.join(work,'routing-verified.json'),JSON.stringify({passed:true,out,rows},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
