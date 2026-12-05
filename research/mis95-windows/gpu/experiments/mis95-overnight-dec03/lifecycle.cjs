'use strict';
const {fs,path,root,work,previous,fixture,read}=require('./paths.cjs');
const assert=require('node:assert/strict');
const backend=path.join(root,'build/mis95-adaptive/win-unpacked/resources/app/backend');
const {DesktopBackend}=require(path.join(backend,'mis/desktop-backend.cjs'));
const engine=path.join(backend,'engine');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(test,description,timeout=20000){
 const deadline=Date.now()+timeout;
 while(!test()){if(Date.now()>deadline)throw Error('Timed out waiting for '+description);await sleep(25);}
}
async function run(missing){
 const source=fs.readFileSync(path.join(fixture,'game0.txt'),'utf8');
 const job=read(path.join(previous,'bulk-f0/f0-native-cache-t0/identity.json')).jobs[0];
 const events=[];const dir=path.join(work,'lifecycle-'+(missing?'no-service':'cuda')+'-'+Date.now());
 const app=new DesktopBackend({engine,directory:dir,gpu:true,workers:7,scoreWorkers:2,
  gpuOptions:{reference:path.join(engine,'typescript'),...(missing?{exe:path.join(dir,'absent-gpu.exe')}:{})},
  onEvent:e=>events.push(e)});
 const submit=(v,jobs)=>app.command({handle:v.handle,message:{type:'generationJobs',jobs}});
 const message=(rev)=>({...job,seed:77,jobId:'same',revision:rev,generationEpoch:rev});
 try{
  const a=await app.open({source}),b=await app.open({source});assert(a.available&&b.available);
  const live=app.views.get(a.handle).game.live,ready=await live.gpuReady;assert.equal(ready.available,!missing);
  if(!missing)await live.exactReady;
  await submit(a,[message(1)]);await submit(b,[message(1)]);
  const cand=(v,rev)=>events.find(e=>e.handle===v.handle&&e.message.type==='candidate'&&e.message.revision===rev)?.message;
  await waitFor(()=>cand(a,1)&&cand(b,1),'both views on the same job ID');
  const before=app.views.get(a.handle).game.live.entries;const get=(v)=>[...before.values()].find(x=>x.owner===v.handle);
  const b1=get(b);await submit(a,[message(2)]);const after=events.length;assert.equal(get(b),b1);
  await waitFor(()=>cand(a,2),'replacement revision');assert(events.slice(after).every(e=>e.handle!==a.handle||e.message.revision===2));
  await app.closeView(a.handle);const closed=events.length;
  const previousB=events.filter(e=>e.handle===b.handle&&e.message.type==='candidate').length;
  await waitFor(()=>events.filter(e=>e.handle===b.handle&&e.message.type==='candidate').length>previousB,'remaining view after close');
  const sample=cand(b,1);const proof=await live.engineClient.request({op:'validate',revision:live.prepared.revision,board:sample.board,solution:sample.result.solution});assert(proof.valid);
  const result=await app.command({handle:b.handle,message:{id:31,type:'prove',board:job.base,opts:{timeMs:8000,maxExpanded:5000}}});assert.equal(result.message.type,'proved');
  await submit(b,[]);assert.equal(live.pending.size,0);assert.equal(live.scoreLoans.active,0);assert.equal(live.policy.reverseLoans,0);
  assert(events.slice(closed).every(e=>e.handle!==a.handle));assert(events.every(e=>e.message.type!=='genError'));
  const d=await app.diagnostics();assert.equal(d.backends[0].jobs,0);assert.equal(d.views,1);
  if(missing)assert(events.filter(e=>e.message.type==='candidate').every(e=>e.message.role==='cpu'));
  await app.closeView(b.handle);assert.equal((await app.diagnostics()).games,0);
  return {missing,reason:ready.reason,events:events.length,verified:true};
 }finally{await app.close();}
}
(async()=>{process.env.MIS95_ADAPTIVE_PRODUCERS='idle';process.env.MIS95_NATIVE_PRODUCERS='4';process.env.MIS95_GPU_WARP_IO='warp';
 const rows=[];for(const absent of [true,false]){const r=await run(absent);rows.push(r);console.log(r);}
 fs.writeFileSync(path.join(work,'lifecycle-results.json'),JSON.stringify(rows,null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});

