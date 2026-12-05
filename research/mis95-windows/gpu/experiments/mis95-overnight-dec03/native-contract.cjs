'use strict';
const {fs,path,root,work,host,engine,fixture,read}=require('./paths.cjs'),assert=require('node:assert/strict');
const {WorkerClient}=require(path.join(host,'worker-client.cjs')),{NativeMisBackend}=require(path.join(host,'native-backend.cjs'));
const out=path.join(work,'native-contract-'+Date.now());fs.mkdirSync(out);
(async()=>{
 const rows=[];process.env.PS_EXPERIMENT_CACHE='1';
 for(let f=0;f<6;f++){
  const client=new WorkerClient(path.join(host,'engine-worker.cjs'),{engine});let native;
  try{
   const source=fs.readFileSync(path.join(fixture,'game'+f+'.txt'),'utf8'),prepared=await client.request({op:'compile',source});
   native=new NativeMisBackend({engineClient:client,prepared,exe:path.join(work,'online/native/mis-turn-worker.exe'),source,log:path.join(out,'native-'+f+'.log')});await native.initialize();
   for(let i=0;i<24;i++){
    const c=read(path.join(root,'gpu/mis/scoring/out/lane-profile-r2/case-'+f+'-'+i+'.json'));
    const partial=await native.assess(c.board,{...c.options,skipGreedy:true,skipBfs:true});
    const full=await native.assess(c.board,c.options);for(const field of ['status','solution','expanded','lanes','effort'])assert.deepEqual(full[field],c.result[field]);
    assert(!('deferredGreedyCap'in full));assert(partial.bfsDeferred);assert.equal(partial.deferredGreedyCap,Math.max(1,full.expanded+6));
    const {greedy,bfs,...rest}=full.lanes;assert.deepEqual(partial.lanes,rest);
    const lane=await native.solve(c.board,{strategy:'greedy',misCostEstimate:true,maxExpanded:partial.deferredGreedyCap,timeMs:120000,deterministic:true});
    if(greedy===undefined)assert.notEqual(lane.status,'solved');else{assert.equal(lane.status,'solved');assert.equal(lane.expanded,greedy);}
    rows.push({f,i,greedy,lane:lane.status,cap:partial.deferredGreedyCap});
   }
   console.log('verified native full, deferred, standalone greedy',f);
  }finally{await native?.close();await client.close();}
 }
 fs.writeFileSync(path.join(work,'online-native-verified.json'),JSON.stringify({passed:true,rows}));
})().catch(e=>{console.error(e);process.exitCode=1;});

