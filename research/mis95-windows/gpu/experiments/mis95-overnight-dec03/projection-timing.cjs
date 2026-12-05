'use strict';
const { fs, path, work, root, read, fixture } = require('./paths.cjs');
const assert = require('node:assert/strict');
const backend = path.join(root,'build/mis95-routing/win-unpacked/resources/app/backend');
const engine = path.join(backend,'engine');
const { WorkerClient } = require(path.join(backend,'mis/worker-client.cjs'));
const { makeProjector } = require(path.join(backend,'mis/gpu-board-projection.cjs'));

async function family(f) {
  const worker = new WorkerClient(path.join(backend,'mis/engine-worker.cjs'),{engine});
  const compiler = new WorkerClient(path.join(backend,'mis/compiler-worker.cjs'),{reference:path.join(engine,'typescript')});
  try {
    const source = fs.readFileSync(path.join(fixture,'game'+f+'.txt'),'utf8');
    const p = await worker.request({op:'compile',source});
    const gpu = await compiler.request({op:'compile',source:p.source});
    const names = new Map(gpu.objects.filter(Boolean).map(o=>[o.name,o.id]));
    const map = p.solver.objects.map(o=>o ? names.get(o.name) : -1);
    const local = makeProjector(p,map,gpu.stride);
    const boards = Array.from({length:24},(_,i)=>read(path.join(root,'gpu/mis/scoring/out/lane-profile-r2/case-'+f+'-'+i+'.json')).board);
    async function remote(board) {
      const b=await worker.request({op:'project',revision:p.revision,board});
      const objects=Array(b.w*b.h*gpu.stride).fill(0);
      for(let tile=0;tile<b.w*b.h;tile++)for(let w=0;w<p.solver.stride;w++){
        let bits=b.cells[tile*p.solver.stride+w]>>>0;
        while(bits){const id=map[w*32+31-Math.clz32(bits&-bits)];assert(id>=0);
          const at=tile*gpu.stride+(id>>>5);objects[at]=(objects[at]|(1<<(id&31)))>>>0;bits=(bits&(bits-1))>>>0;}
      }
      return objects;
    }
    for (const board of boards) assert.deepEqual(local(board),await remote(board));
    const rows=[];
    for (const width of [1,24]) for(let trial=0;trial<5;trial++){
      for (const mode of ((trial+f)%2?['local','worker']:['worker','local'])) {
        const fn=mode==='local'?local:remote;
        let sum=0;
        const begin=performance.now();
        for(let repeat=0;repeat<12;repeat++)for(let i=0;i<boards.length;i+=width){
          const results=await Promise.all(boards.slice(i,i+width).map(fn));
          for(const values of results)sum+=values[(trial+repeat)%values.length];
        }
        rows.push({f,width,trial,mode,boards:12*24,ms:performance.now()-begin,sum});
      }
      assert.equal(rows.at(-1).sum,rows.at(-2).sum);
    }
    return rows;
  } finally {await compiler.close();await worker.close();}
}
(async()=>{
  const rows=[];
  for(let f=0;f<6;f++)rows.push(...await family(f));
  const summary=[];
  for (const width of [1,24]) {
    const totals=[];
    for(let t=0;t<5;t++){
      const total=mode=>rows.filter(r=>r.width===width && r.trial===t && r.mode===mode).reduce((n,r)=>n+r.ms,0);
      totals.push({worker:total('worker'),local:total('local')});
    }
    const median=key=>totals.map(r=>r[key]).sort((a,b)=>a-b)[2];
    summary.push({width,boards:1728,worker_ms:median('worker'),local_ms:median('local')});
  }
  fs.writeFileSync(path.join(work,'projection-timing.json'),JSON.stringify({rows,summary},null,2));
  console.table(summary);
})().catch(error=>{console.error(error);process.exitCode=1;});
