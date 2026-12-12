'use strict';
const {fs,path,root,work,host,engine,fixture,read}=require('./paths.cjs'),assert=require('node:assert/strict');
const {ExactGreedy}=require('./exact-greedy.cjs');
const {SharedClient}=require(path.join(host,'shared-client.cjs')),{WorkerClient}=require(path.join(host,'worker-client.cjs'));
const exe=path.join(work,'online/gpu-build/puzzlescript-guided-service.exe'),out=path.join(work,'online-runs',String(Date.now()));
fs.mkdirSync(out,{recursive:true});
function nativeTrace(f,i){
 const buf=fs.readFileSync(path.join(work,'reference-graphs','f'+f+'-'+i+'.bin'));
 let idx=28;const next=()=>{const v=buf.readUInt32LE(idx);idx+=4;return v;};
 const cap=next(),weight=next(),solved=!!next(),expanded=next(),actions=Array.from({length:next()},next),solution=Array.from({length:next()},next);
 return {cap,solved,expanded,actions,solution};
}
async function family(f,bits){
 const dir=path.join(out,f+'-'+bits);fs.mkdirSync(dir);
 const worker=new WorkerClient(path.join(host,'engine-worker.cjs'),{engine});
 const owner=new SharedClient(exe,dir),guided=owner.view('greedy');let client,lease;
 try{
  const source=fs.readFileSync(path.join(fixture,'game'+f+'.txt'),'utf8'),prepared=await worker.request({op:'compile',source});
  const conf=await guided.request({op:'configure',mode:'cuda',search_mode:'greedy',parents_per_job:16,batch:32,gpu_contexts:1,nodes_per_query:8192,device_mb:4096,key_mb:2048,waves:4,root_count_slots:true,hash_bits:bits});assert(conf.ok,conf.error);
  client=new ExactGreedy({engine,prepared,exe,engineClient:worker,client:owner.view('mis-greedy'),directory:path.join(dir,'score'),reference:path.join(engine,'typescript'),capacity:32,contexts:1,nodes:8192});await client.initialize(source);
  const samples=Array.from({length:24},(_,i)=>read(path.join(root,'gpu/mis/scoring/out/lane-profile-r2/case-'+f+'-'+i+'.json')));
  const native=samples.map((_,i)=>nativeTrace(f,i)),shape=await client.shape(samples[0].board.w,samples[0].board.h);lease=await client.cache.acquire(shape,()=>false);
  const run=()=>Promise.all(samples.map((s,i)=>client.score(s.board,{maxExpanded:native[i].cap,validate:false})));
  const times=[];let last;
  for(let n=0;n<3;n++){const start=performance.now();last=await run();times.push(performance.now()-start);
   for(const [i,r] of last.entries()){
    const q=r.gpu,ref=native[i],where='family '+f+' case '+i+' '+JSON.stringify({status:r.status,reason:r.reason,expanded:q?.expanded,native:ref.expanded});
    assert(q?.gpu_receipts>0,where);assert.equal(q.ordinary_successor_readback_bytes,0,where);assert.equal(q.cpu_expanded,0,where);assert.equal(q.shortest_path_guaranteed,false,where);
    assert.equal(q.expanded,ref.expanded,where);assert.equal(r.status==='solved',ref.solved,where);
    if(ref.solved){assert.deepEqual(r.solution,ref.solution,where);if(n===0)assert((await worker.request({op:'validate',revision:prepared.revision,board:samples[i].board,solution:r.solution})).valid);}
    else assert.equal(q.status,ref.expanded===ref.cap?'work_limit':'exhausted',where);
   }
  }
  return {f,bits,cases:24,times,expanded:last.reduce((sum,r)=>sum+r.gpu.expanded,0),solved:native.filter(n=>n.solved).length,receipts:last.reduce((s,r)=>s+r.gpu.gpu_receipts,0)};
 }finally{if(lease)client.cache.release(lease);await client?.close();await guided.close();await worker.close();}
}
(async()=>{process.env.MIS95_GPU_WARP_IO='warp';process.env.PS_EXPERIMENT_COMPACT='1';const rows=[];
 for(const f of [0,1,2,3,4,5,0]){const bits=rows.length===6?1:64,entry=await family(f,bits);rows.push(entry);console.log(JSON.stringify(entry));fs.writeFileSync(path.join(out,'rows.json'),JSON.stringify(rows));}
 fs.writeFileSync(path.join(work,'online-greedy-verified.json'),JSON.stringify({passed:true,out,rows},null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});

