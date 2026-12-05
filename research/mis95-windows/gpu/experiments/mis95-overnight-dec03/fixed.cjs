'use strict';
const {fs,path,engine,host,work,stage1,fixture,read,shipped}=require('./paths.cjs'),assert=require('node:assert/strict');
const {WorkerClient}=require(path.join(host,'worker-client.cjs')),{NativeMisBackend}=require(path.join(host,'native-backend.cjs'));
const {ExactBfs}=require(path.join(host,'exact-bfs.cjs')),{SharedClient}=require(path.join(host,'shared-client.cjs'));
const out=path.join(work,'fixed-warp'),modes=['scalar','warp','parallel-hash'];
fs.mkdirSync(out);const rows=[];
async function runMode({worker,prepared,source,samples,references,f,mode,t,bits}){
 process.env.PS_EXPERIMENT_COMPACT='1';process.env.PS_EXPERIMENT_CREDIT='0';process.env.MIS95_GPU_WARP_IO=mode;
 const dir=path.join(out,[f,mode,t,bits].join('-'));fs.mkdirSync(dir);
 const owner=new SharedClient(stage1,dir),guided=owner.view('greedy');let gpu,lease;
 try{
  const c=await guided.request({op:'configure',mode:'cuda',search_mode:'greedy',parents_per_job:16,batch:32,gpu_contexts:1,nodes_per_query:4096,device_mb:2048,key_mb:1024,waves:4,root_count_slots:true,hash_bits:bits});assert(c.ok,c.error);
  gpu=new ExactBfs({engine,engineClient:worker,prepared,directory:path.join(dir,'score'),client:owner.view('parallel-bfs'),exe:stage1,capacity:32,contexts:1});await gpu.initialize(source);
  const shape=await gpu.shape(samples[0].board.w,samples[0].board.h);lease=await gpu.cache.acquire(shape,()=>false);
  const batch=()=>Promise.all(samples.map(s=>gpu.score(s.board,{maxExpanded:s.cap,timeoutMs:60000,validate:false})));
  await batch();const start=performance.now(),results=await batch(),ms=performance.now()-start;
  for(const [i,r] of results.entries()){const ref=references[i],q=r.gpu;
   assert(q?.gpu_receipts>0,JSON.stringify(r));assert.equal(q.cpu_expanded,0);assert.equal(q.parallel_io,modes.indexOf(mode));assert.equal(q.expanded,ref.expanded);
   if(ref.status==='solved'){assert.equal(r.status,'solved');assert.deepEqual(r.solution,ref.solution);
    assert((await worker.request({op:'validate',revision:prepared.revision,board:samples[i].board,solution:r.solution})).valid);}
   else assert.equal(r.reason,ref.status==='timeout'?'work_limit':'exhausted');
  }
  rows.push({f,mode,t,bits,ms,expanded:results.reduce((n,r)=>n+r.gpu.expanded,0),receipts:results.reduce((n,r)=>n+r.gpu.gpu_receipts,0),slots:results[0].gpu.pool_slots});
  fs.writeFileSync(path.join(out,'rows.json'),JSON.stringify(rows));console.log('fixed',f,mode,t,bits,ms.toFixed(2));
 }finally{if(lease)gpu.cache.release(lease);await gpu?.close();await guided.close();}
}
(async()=>{for(const f of [0,2,1,3,4,5]){
 const worker=new WorkerClient(path.join(host,'engine-worker.cjs'),{engine}),source=fs.readFileSync(path.join(fixture,'game'+f+'.txt'),'utf8');let native;
 try{const prepared=await worker.request({op:'compile',source}),samples=Array.from({length:24},(_,i)=>read(path.join(fixture,'case-'+f+'-'+i+'.json'))).map(c=>({board:c.board,cap:Math.min(256,c.result.expanded+6)}));
  native=new NativeMisBackend({engineClient:worker,prepared,source,exe:shipped,log:path.join(out,'native-'+f+'.log')});await native.initialize();const references=[];
  for(const s of samples)references.push(await native.solve(s.board,{strategy:'bfs',timeMs:60000,maxExpanded:s.cap,deterministic:true}));
  for(let t=0;t<3;t++)for(let m=0;m<3;m++)await runMode({worker,prepared,source,samples,references,f,mode:modes[(t+f+m)%3],t,bits:64});
  if(f===0)await runMode({worker,prepared,source,samples,references,f,mode:'parallel-hash',t:3,bits:1});
 }finally{await native?.close();await worker.close();}
}fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify({passed:true,rows}));})().catch(error=>{fs.writeFileSync(path.join(out,'failed.txt'),error.stack);console.error(error);process.exitCode=1;});
