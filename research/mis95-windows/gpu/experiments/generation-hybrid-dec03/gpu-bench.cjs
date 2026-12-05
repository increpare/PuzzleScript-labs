'use strict';
const {fs,path,host,engine,work,fixture,read,shipped,cuda}=require('./paths.cjs');
const {select}=require('./backend.cjs'),assert=require('node:assert/strict');
const {WorkerClient}=require(path.join(host,'worker-client.cjs')),{NativeMisBackend}=require(path.join(host,'native-backend.cjs'));
const {ExactBfs}=require(path.join(host,'exact-bfs.cjs')),{SharedClient}=require(path.join(host,'shared-client.cjs'));
const dispatch=process.argv.includes('--dispatch'),out=path.join(work,dispatch?'dispatch-fixed':'gpu-fixed');fs.mkdirSync(out);const rows=[];
(async()=>{for(const f of (dispatch?[0,2]:[0,1,2,3,4,5])){
 const w=new WorkerClient(path.join(host,'engine-worker.cjs'),{engine}),source=fs.readFileSync(path.join(fixture,'game'+f+'.txt'),'utf8');
 try{const p=await w.request({op:'compile',source}),samples=Array.from({length:24},(_,i)=>read(path.join(fixture,'case-'+f+'-'+i+'.json'))).map(c=>({board:c.board,cap:Math.min(256,c.result.expanded+6)}));
 const b=new NativeMisBackend({engineClient:w,prepared:p,source,exe:shipped,log:path.join(out,'cpu'+f+'.log')});await b.initialize();const expected=[];
 try{for(const s of samples)expected.push(await b.solve(s.board,{strategy:'bfs',timeMs:60000,maxExpanded:s.cap,deterministic:true}));}finally{await b.close();}
 for(let t=0;t<3;t++)for(const compact of ((t+f)%2?[true,false]:[false,true])){
  select(false,dispatch||compact);process.env.PS_EXPERIMENT_CREDIT=dispatch?'1':'0';process.env.PS_EXPERIMENT_GROUP=dispatch&&compact?'1':'0';const dir=path.join(out,[f,t,+compact].join('-'));fs.mkdirSync(dir);
  const shared=new SharedClient(cuda,dir),view=shared.view('greedy');let gpu;
  try{const conf=await view.request({op:'configure',mode:'cuda',search_mode:'greedy',parents_per_job:16,batch:32,gpu_contexts:1,nodes_per_query:4096,device_mb:2048,key_mb:1024,waves:4,root_count_slots:true});assert(conf.ok,conf.error);
   gpu=new ExactBfs({engine,engineClient:w,prepared:p,directory:path.join(dir,'score'),client:shared.view('parallel-bfs'),exe:cuda,capacity:32,contexts:1});await gpu.initialize(source);
   const shape=await gpu.shape(samples[0].board.w,samples[0].board.h),lease=await gpu.cache.acquire(shape,()=>false);
   const run=()=>Promise.all(samples.map(s=>gpu.score(s.board,{maxExpanded:s.cap,timeoutMs:60000,validate:false})));
   try{await run();const start=performance.now(),results=await run(),ms=performance.now()-start,words=new Set();
    for(let i=0;i<results.length;i++){const r=results[i],ref=expected[i];assert(r.gpu?.gpu_receipts>0,JSON.stringify(r));assert.equal(r.gpu.cpu_expanded,0);assert.equal(r.gpu.expanded,ref.expanded,JSON.stringify({f,i,compact,r,ref}));if(ref.status==='solved'){assert.equal(r.status,'solved');assert.deepEqual(r.solution,ref.solution);}else assert.equal(r.reason,ref.status==='timeout'?'work_limit':'exhausted');words.add(r.gpu.resident_key_words);}
    rows.push({f,t,compact:dispatch||compact,group:dispatch&&compact,ms,words:[...words],slots:results[0].gpu.pool_slots,expanded:expected.reduce((n,r)=>n+r.expanded,0)});fs.writeFileSync(path.join(out,'rows.json'),JSON.stringify(rows));console.log('GPU BFS',f,t,compact,ms.toFixed(1),[...words]);
   }finally{gpu.cache.release(lease);}
  }finally{await gpu?.close();await view.close();}
 }
 }finally{await w.close();}
}fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(rows));})().catch(e=>{console.error(e);process.exitCode=1;});
