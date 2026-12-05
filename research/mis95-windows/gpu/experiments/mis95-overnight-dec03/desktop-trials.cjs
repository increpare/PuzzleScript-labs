'use strict';
const {fs,path,root,work,previous,packageDir,fixture,read,shipped,product,verifyBenchmarkHost}=require('./paths.cjs');
verifyBenchmarkHost();
const assert=require('node:assert/strict'),crypto=require('node:crypto'),zlib=require('node:zlib');
const online=['greedyPilot','greedyConfirm'].includes(process.argv[2]);
const routing=/^routing/.test(process.argv[2]||'');
const parents=/^parents/.test(process.argv[2]||'');
const trialPackage=parents?path.join(root,'build/mis95-parents/win-unpacked'):routing?path.join(root,'build/mis95-routing/win-unpacked'):online?path.join(root,'build/mis95-online/win-unpacked'):['adaptive','authored'].includes(process.argv[2])?path.join(root,'build/mis95-adaptive/win-unpacked'):packageDir;
const backend=path.join(trialPackage,'resources/app/backend'),engine=path.join(backend,'engine'),mis=path.join(backend,'mis');
const {DesktopBackend}=require(path.join(mis,'desktop-backend.cjs'));
const {NativeMisBackend}=require(path.join(mis,'native-backend.cjs'));
const thresholds=read(path.join(__dirname,'../generation-hybrid-dec03/thresholds.json'));
const phase=process.argv[2]||'pilot';
const authored=['authored','routingAuthored','parentsAuthored'].includes(phase)?read(path.join(work,'authored-holdout/manifest.json')):null;
const configs={
 cpu9:{gpu:false,native:9,io:'scalar'},
 released:{gpu:true,native:1,io:'scalar',released:true},
 loan:{gpu:true,native:1,io:'scalar'},
 warp:{gpu:true,native:1,io:'warp'},
 splitWarp:{gpu:true,native:4,io:'warp'},
 wideWarp:{gpu:true,native:1,io:'warp',credit:true},
 hashWarp:{gpu:true,native:1,io:'parallel-hash'},
 idleWarp:{gpu:true,native:4,io:'warp',adaptive:'idle'},
 yieldWarp:{gpu:true,native:4,io:'warp',adaptive:'yield'},
 balanceWarp:{gpu:true,native:1,io:'warp',scorers:5},
 scoreWarp:{gpu:true,native:1,io:'warp',scorers:7},
 greedyAlways:{gpu:true,native:4,io:'warp',greedy:'always'},
 greedyPressure:{gpu:true,native:4,io:'warp',greedy:'pressure'},
 localWarp:{gpu:true,native:4,io:'warp',local:true},
 inline32:{gpu:true,native:4,io:'warp',cap:32},
 inline128:{gpu:true,native:4,io:'warp',cap:128},
 route32:{gpu:true,native:4,io:'warp',local:true,cap:32},
 route128:{gpu:true,native:4,io:'warp',local:true,cap:128},
 sharedBest:{gpu:true,native:4,io:'warp',parents:'best'},
 sharedDiverse:{gpu:true,native:4,io:'warp',parents:'diverse'},
 sharedLocal:{gpu:true,native:4,io:'warp',parents:'best',local:true},
 stockBest:{gpu:true,native:1,io:'scalar',stock:true,parents:'best'},
 stockLocal:{gpu:true,native:1,io:'scalar',stock:true,local:true},
 stockBoth:{gpu:true,native:1,io:'scalar',stock:true,parents:'best',local:true}
};
const plans={
 pilot:{families:[0,2,5],counts:[1],trials:1,budget:7000,modes:['cpu9','loan','warp','splitWarp']},
 screen:{families:[0,2,5,1,3,4],counts:[1,2],trials:3,budget:10000,modes:['cpu9','loan','warp','splitWarp','wideWarp']},
 confirm:{families:[0,2,5,1,3,4],counts:[1,2],trials:2,budget:30000,modes:['cpu9','loan','selected']},
 adaptive:{families:[2,0,5,1,3,4],counts:[1,2],trials:2,budget:18000,modes:['cpu9','selected','idleWarp','yieldWarp']},
 bulk:{families:[0,2,5,1,3,4],counts:[16,129],trials:2,budget:15000,modes:['cpu9','loan','warp','balanceWarp','scoreWarp','wideWarp','hashWarp']},
 authored:{families:authored?.filter(c=>c.jobs.length).map(c=>c.f)||[],counts:[1,2],trials:3,budget:45000,modes:['cpu9','loan','splitWarp','idleWarp','yieldWarp']},
 greedyPilot:{families:[0,1,2,3,4,5],counts:[2],trials:1,budget:12000,modes:['splitWarp','greedyAlways','greedyPressure']},
 greedyConfirm:{families:[2,0,1,3,4,5],counts:[1,16],trials:2,budget:20000,modes:['cpu9','splitWarp','greedyAlways','greedyPressure']},
 routingPreflight:{families:[5,1],counts:[1],trials:1,budget:4000,modes:['released','route32','splitWarp']},
 routingPilot:{families:[5,0,2,1,3,4],counts:[2],trials:2,budget:10000,modes:['cpu9','splitWarp','localWarp','inline32','inline128','route32','route128']},
 routingConfirm:{families:[3,1,4,0,5,2],counts:[1,16],trials:3,budget:20000,modes:['released','cpu9','splitWarp','routeSelected']},
 routingAuthored:{families:authored?.filter(c=>c.jobs.length).map(c=>c.f)||[],counts:[1,2],trials:3,budget:30000,modes:['released','cpu9','splitWarp','routeSelected']},
 routingBulk:{families:[4,0,3,2,1,5],counts:[16,129],trials:4,budget:22000,modes:['released','cpu9','splitWarp','routeSelected','sharedLocal']},
 parentsPilot:{families:[0,5,1,2,3,4],counts:[1,2],trials:2,budget:12000,modes:['cpu9','splitWarp','sharedBest','sharedDiverse']},
 parentsAuthored:{families:authored?.filter(c=>c.jobs.length).map(c=>c.f)||[],counts:[1,2],trials:2,budget:30000,modes:['released','stockBest','stockLocal','stockBoth','cpu9','splitWarp','sharedBest','sharedDiverse','sharedLocal']}
};
assert(plans[phase]);const plan=plans[phase],out=path.join(work,'desktop-'+phase);fs.mkdirSync(out,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function yieldToBuild(){
 const request=path.join(work,'maintenance-request.json'),paused=path.join(work,'timing-paused.json');
 if(!fs.existsSync(request))return;
 persist(paused,{pid:process.pid,phase,time:new Date().toISOString()});
 try{while(fs.existsSync(request))await sleep(750);}finally{fs.unlinkSync(paused);}
}
function persist(file,value){const temp=file+'.'+process.pid+'.tmp';fs.writeFileSync(temp,JSON.stringify(value));fs.renameSync(temp,file);}
function baseJobs(f,count,t){
 if(authored){
  const jobs=authored[f].jobs;
  assert(count<=jobs.length);return Array.from({length:count},(_,i)=>jobs[(t+i)%jobs.length]);
 }
 const archived=read(path.join(previous,'bulk-f'+f,'f'+f+'-native-cache-t0','identity.json')).jobs;
 if(online){const offset=phase==='greedyPilot'?23+f*10:45+f*8+t*23;return Array.from({length:count},(_,i)=>archived[(offset+i)%archived.length]);}
 if(routing){const offset=(phase==='routingPilot'?7+f*4+t*19:67+f*5+t*23);return Array.from({length:count},(_,i)=>archived[(offset+i)%archived.length]);}
 if(parents){const offset=33+2*f+25*t;return Array.from({length:count},(_,i)=>archived[(offset+i)%archived.length]);}
 if(phase==='bulk'){
  assert(archived.length>=count);const offset=(11+f*7+t*43)%archived.length;
  return Array.from({length:count},(_,i)=>archived[(offset+i)%archived.length]);
 }
 const offset=phase==='adaptive'?101+2*f+13*t:phase==='confirm'?17+(f*13+t*53)%83:t===0?0:3+(f*19+t*37)%95;
 return Array.from({length:count},(_,i)=>archived[offset+i]);
}
async function cell(f,count,t,mode){
 const id=[f,count,t,mode].join('-'),resultFile=path.join(out,id+'.json');
 if(fs.existsSync(resultFile)){assert(read(resultFile).passed);return;}
 const choice=mode==='routeSelected'?read(path.join(work,'routing-choice.json')).choice:mode==='selected'?read(path.join(work,'screen-choice.json'))[f+'-'+count]:mode;
 const cfg=configs[choice];assert(cfg,choice);
 process.env.MIS95_NATIVE_PRODUCERS=String(cfg.native);process.env.MIS95_GPU_WARP_IO=cfg.io;
 process.env.MIS95_LOCAL_GPU_PROJECTION=cfg.local?'1':'0';process.env.MIS95_INLINE_BFS_CAP=String(cfg.cap||0);
 process.env.MIS95_PARENT_ARCHIVE=cfg.parents||'';
 process.env.MIS95_ADAPTIVE_PRODUCERS=cfg.adaptive||'';
 process.env.MIS95_OFFLOAD_GREEDY=cfg.greedy||'off';
 process.env.MIS95_SCORE_LOANS='1';process.env.MIS95_GPU_POOL_CREDIT=cfg.credit?'1':'0';
 process.env.MIS95_COMPACT_NODES='1';process.env.MIS95_TURN_CACHE='1';
 const dir=path.join(out,id+'-'+Date.now()),source=fs.readFileSync(path.join(authored?path.join(work,'authored-holdout'):fixture,'game'+f+'.txt'),'utf8'),jobs=baseJobs(f,count,t);
 const events=[],errors=[];let start=Infinity,end=0,live,reference,greedyReference;
 const scoreWorkers=cfg.scorers||2;
 const runtime=cfg.released?path.join(product,'release/mis/win-unpacked/resources/app/backend'):cfg.stock?path.join(root,'build/mis95-stock-options/win-unpacked/resources/app/backend'):cfg.parents?path.join(root,'build/mis95-parents/win-unpacked/resources/app/backend'):backend;
 const RuntimeBackend=runtime===backend?DesktopBackend:require(path.join(runtime,'mis/desktop-backend.cjs')).DesktopBackend;
 const runtimeEngine=path.join(runtime,'engine');
 const app=new RuntimeBackend({engine:runtimeEngine,directory:dir,gpu:cfg.gpu,workers:cfg.gpu?9-scoreWorkers:9,scoreWorkers,gpuOptions:{reference:path.join(runtimeEngine,'typescript')},onEvent:({message:e})=>{
  if(e.type==='genError')errors.push(e.message);
  if(e.type==='candidate'){const now=performance.now();if(now>=start && now<=end)events.push({ms:now-start,id:e.jobId,board:e.board,r:e.result,role:e.role});}
 }});
 try{
  const open=await app.open({source});assert(open.available,open.reason);
  live=app.views.get(open.handle).game.live;
  const gpuInfo=await live.gpuReady;if(cfg.gpu && !authored)assert(gpuInfo.available,gpuInfo.reason);
  if(gpuInfo.available){await live.exactReady;if(!authored)assert(live.exactAvailable,live.lastGpuError);}
  if(cfg.greedy)assert(live.greedyReady,live.lastGpuError);
  const warm=jobs[0].base,opts={strategy:'bfs',timeMs:60000,maxExpanded:32,deterministic:true};
  await Promise.all(live.pool.slots.map(()=>live.pool.request('solve',warm,opts)));
  if(gpuInfo.available){
   await Promise.all(live.scorer.slots.map(()=>live.scorer.request('solve',warm,opts)));
   await live.assistant.assist(warm,{timeoutMs:60000,maxExpanded:32,deferValidation:true});if(live.exactAvailable)await live.exact.score(warm,{maxExpanded:32,validate:false});
  }
  live.pool.stats.peak_active=0;if(live.scorer)live.scorer.stats.peak_active=0;
  const messages=jobs.map(j=>({...j,jobId:j.id,revision:1,generationEpoch:1,seed:live.core.hashString('mis95-night/'+phase+'/'+f+'/'+t+'/'+j.id)}));
  const assign=jobs=>app.command({handle:open.handle,message:{type:'generationJobs',jobs}});
  start=performance.now();end=start+plan.budget;assert.deepEqual((await assign(messages)).fallbackJobs,[]);
  await sleep(Math.max(0,end-performance.now()));
  const archives=[...live.entries.values()].map(j=>j.parentArchive).filter(Boolean);
  await assign([]);const elapsed=performance.now()-start;
  assert.deepEqual(errors,[]);assert.equal(live.pending.size,0);if(!cfg.released&&!cfg.stock)assert.equal(live.scoreLoans.active,0);
  assert.equal(live.pool.stats.completed,live.pool.stats.submitted);if(live.scorer)assert.equal(live.scorer.stats.completed,live.scorer.stats.submitted);
  const perBase=jobs.map(j=>({id:j.id,threshold:authored?j.threshold:thresholds[f].threshold[j.id],distinct:new Set(),qualified:new Set(),times:[],best:0})),seen=new Set(),proofs=new Map(),greedyProofs=new Map(),inlineProofs=new Map();
  const variety=require('./board-variety.cjs').varietyTracker(perBase);
  for(const e of events){assert(e.r.validated_original);assert.equal(e.r.status,'solved');
   variety.add(e);
   assert.equal(e.r.effort,Math.max(1,Math.min(...Object.values(e.r.lanes))));const b=perBase.find(x=>x.id===e.id);assert(b);
   const full=JSON.stringify(e.board),key=crypto.createHash('sha256').update(full).digest('hex'),replay=key+'|'+JSON.stringify(e.r.solution);
   b.best=Math.max(b.best,e.r.effort);b.distinct.add(key);
   if(e.r.effort>=b.threshold&&!b.qualified.has(key)){b.qualified.add(key);b.times.push(e.ms);}
   if(!seen.has(replay)){const replayed=await live.engineClient.request({op:'validate',revision:live.prepared.revision,board:e.board,solution:e.r.solution});assert(replayed.valid);seen.add(replay);}
   const evidence=e.r.bfs_evidence;if(evidence?.gpu?.gpu_receipts && ['work_limit','exhausted','candidate_solution'].includes(evidence.gpu.status))proofs.set(key+'|'+evidence.cap,e);
   if(e.r.scoring_backend==='inline-native-bfs')inlineProofs.set(key+'|'+e.r.expanded,e);
   assert(!('deferredGreedyCap' in e.r));const ge=e.r.greedy_evidence;
   if(ge?.receipts && ['work_limit','exhausted','candidate_solution'].includes(ge.status))greedyProofs.set(key+'|'+ge.cap,e);
  }
  const audit=[...proofs.values()],checked=Math.min(audit.length,8);
  if(checked || inlineProofs.size){reference=new NativeMisBackend({engineClient:live.engineClient,prepared:live.prepared,source,exe:shipped,log:path.join(dir,'reference.log')});await reference.initialize();}
  for(let i=0;i<checked;i++){const e=audit[Math.floor(i*audit.length/checked)],evidence=e.r.bfs_evidence,q=evidence.gpu;
   const r=await reference.solve(e.board,{strategy:'bfs',timeMs:60000,maxExpanded:evidence.cap,deterministic:true});
   assert.equal(q.expanded,r.expanded);if(q.status==='candidate_solution'){assert.equal(r.status,'solved');assert.equal(e.r.lanes.bfs,r.expanded);}else {assert.equal(r.status,q.status==='work_limit'?'timeout':'unsolvable');assert(!('bfs' in e.r.lanes));}
  }
  const stats=(await app.diagnostics()).backends[0].generation;
  const inlineCases=[...inlineProofs.values()],inlineChecked=Math.min(inlineCases.length,8);
  for(let i=0;i<inlineChecked;i++){
   const e=inlineCases[Math.floor(i*inlineCases.length/inlineChecked)],cap=Math.max(1,e.r.expanded+6);
   assert(cap<=cfg.cap);
   const b=await reference.solve(e.board,{strategy:'bfs',maxExpanded:cap,timeMs:60000,deterministic:true});
   assert.equal(e.r.lanes.bfs,b.status==='solved'?b.expanded:undefined);
  }
  const candidates=[...greedyProofs.values()],greedyChecked=Math.min(12,candidates.length);
  if(greedyChecked){
   greedyReference=new NativeMisBackend({engineClient:live.engineClient,prepared:live.prepared,source,exe:path.join(backend,'bin/win32-x64/mis-native-worker.exe'),log:path.join(dir,'greedy-reference.log')});
   await greedyReference.initialize();
   for(let i=0;i<greedyChecked;i++){
    const e=candidates[Math.floor(i*candidates.length/greedyChecked)],g=e.r.greedy_evidence;
    const r=await greedyReference.solve(e.board,{strategy:'greedy',misCostEstimate:true,maxExpanded:g.cap,timeMs:120000,deterministic:true});
    assert.equal(r.expanded,g.expanded);if(g.status==='candidate_solution'){assert.deepEqual(r.solution,g.solution);assert.equal(r.expanded,e.r.lanes.greedy);}
    else{assert.equal(r.status,g.status==='exhausted'?'unsolvable':'timeout');assert(!('greedy' in e.r.lanes));}
   }
  }
  if(cfg.gpu&&!authored)assert(stats.gpu.gpu_receipts>0);
  if(cfg.adaptive){if(gpuInfo.available)assert(stats.producerPolicy?.checks>0);assert.equal(stats.producerPolicy.reverseActive,0);}
  const bases=perBase.map(b=>({id:b.id,threshold:b.threshold,best:b.best,all:b.distinct.size,qual:b.qualified.size,first:b.times[0]??null,fourth:b.times[3]??null}));
  fs.writeFileSync(path.join(dir,'candidates.jsonl.gz'),zlib.gzipSync(events.map(e=>JSON.stringify(e)).join('\n'),{level:1}));
  persist(resultFile,{passed:true,phase,id,f,game:authored?.[f].file,count,t,mode,choice,budget:plan.budget,elapsed,bases,variety:variety.results(),events:events.length,replayed:seen.size,checked,greedyChecked,greedyCounts:stats.gpu_score?.misGreedy,availableProofs:audit.length,gpuAvailable:gpuInfo.available,gpuReason:gpuInfo.reason,
   archives:archives.map(a=>({draws:a.draws,promotions:a.promotions,retained:a.entries.size})),inlineChecked,inlineBfs:stats.gpu_score?.inlineBfs||0,localProjections:stats.gpu?.localProjections||0,cpuPeak:stats.native.peak_active,scorePeak:stats.scorer?.peak_active,loans:stats.scoreLoans,producerPolicy:stats.producerPolicy,discoveryGpuReceipts:stats.gpu?.gpu_receipts,score:stats.gpu_score?{eligible:stats.gpu_score.eligible,solved:stats.gpu_score.gpu_solved,bounded:stats.gpu_score.gpu_bounded,fallbacks:stats.gpu_score.cpu_fallbacks}:null,dir});
  console.log(phase,id,choice,'qualified',bases.map(b=>b.qual).join('/'),'replayed',seen.size,'peak',stats.native.peak_active);
 }finally{await greedyReference?.close();await reference?.close();await app.close();}
}
function choose(){const rows=fs.readdirSync(out).filter(f=>/^\d.*\.json$/.test(f)).map(f=>read(path.join(out,f)));const choice={};
 for(const f of plan.families)for(const count of plan.counts){
  const summary=plan.modes.filter(m=>m!=='cpu9').map(mode=>{const cells=rows.filter(r=>r.f===f&&r.count===count&&r.mode===mode);assert.equal(cells.length,plan.trials);const b=cells.flatMap(r=>r.bases);return {mode,hit4:b.filter(r=>r.fourth!==null).length,utility:b.reduce((n,r)=>n+Math.log1p(r.qual),0),hit1:b.filter(r=>r.first!==null).length};});
  summary.sort((a,b)=>b.hit4-a.hit4||b.hit1-a.hit1||b.utility-a.utility);choice[f+'-'+count]=summary[0].mode;
 }persist(path.join(work,'screen-choice.json'),choice);
}
(async()=>{
 const priorities=read(path.join(__dirname,'overnight-priorities.json'));
 if(Date.parse(process.env.MIS95_STUDY_UNTIL)===Date.parse(priorities.end) && priorities.deferred[phase]){
  console.log('Deferred for this overnight run:',phase,priorities.deferred[phase]);
  return;
 }
 const lock=path.join(work,'gpu-owner.json'),reserved=process.env.MIS95_RESERVATION_TOKEN;
 if(reserved){
  assert.equal(read(path.join(work,'maintenance-request.json')).token,reserved);
  if(fs.existsSync(lock))assert.equal(read(path.join(work,'timing-paused.json')).pid,read(lock).pid);
 }else{const fd=fs.openSync(lock,'wx');fs.writeFileSync(fd,JSON.stringify({pid:process.pid,phase,began:new Date().toISOString()}));fs.closeSync(fd);}
 try{
 if(phase==='parentsAuthored' && fs.existsSync(path.join(work,'desktop-parentsPilot/DONE.json'))){
  // Fill the earlier pilot's structural measurements while this run exclusively owns the device.
  require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'variety-report.cjs'),'parentsPilot'],{stdio:'inherit'});
  const editor=path.join(__dirname,'editor-trials.cjs');
  if(fs.existsSync(editor))for(const p of ['pilot','confirm','witness']){
   if(Date.now()>=Date.parse(process.env.MIS95_STUDY_UNTIL))break;
   require('node:child_process').execFileSync(process.execPath,[editor,p],{stdio:'inherit'});
  }
 }
 for(let t=0;t<plan.trials;t++)for(const f of plan.families)for(const count of plan.counts)for(let i=0;i<plan.modes.length;i++){
  if(authored && count>authored[f].jobs.length)continue;
  if(process.env.MIS95_STUDY_UNTIL && Date.now()+plan.budget>Date.parse(process.env.MIS95_STUDY_UNTIL))return;
  const mode=plan.modes[(i+t+f+count-1)%plan.modes.length];if(!reserved)await yieldToBuild();await cell(f,count,t,mode);
 }if(phase==='screen')choose();
 if(phase==='routingPilot'){
  const rows=fs.readdirSync(out).filter(f=>/^\d.*\.json$/.test(f)).map(f=>read(path.join(out,f)));
  assert.equal(rows.length,plan.trials*plan.families.length*plan.counts.length*plan.modes.length);
  // Give each base/trial equal weight, counting misses as zero utility.
  const ranking=plan.modes.filter(m=>m!=='cpu9').map(m=>{const bases=rows.filter(r=>r.mode===m).flatMap(r=>r.bases);return {mode:m,hit4:bases.filter(b=>b.fourth!==null).length,utility:bases.reduce((v,b)=>v+Math.log1p(b.qual),0)};});
  ranking.sort((a,b)=>b.hit4-a.hit4||b.utility-a.utility);persist(path.join(work,'routing-choice.json'),{choice:ranking[0].mode,ranking});
 }
 persist(path.join(out,'DONE.json'),{passed:true,finished:new Date().toISOString()});
 }finally{if(!reserved)fs.unlinkSync(lock);}
})().catch(error=>{fs.writeFileSync(path.join(out,'failure-'+Date.now()+'.txt'),error.stack);console.error(error);process.exitCode=1;});
