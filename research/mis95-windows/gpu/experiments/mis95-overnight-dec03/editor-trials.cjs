'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {fs,path,product,root,work,read,shipped,verifyBenchmarkHost,verifyStudyOwner}=require('./paths.cjs');
const {varietyTracker,firstDisplayedQuartet}=require('./board-variety.cjs');
const {exclusive}=require('./reserve.cjs');
const {replayReleased}=require('./release-replay.cjs');
const hardware = require.main === module ? verifyBenchmarkHost() : undefined;
const sets=path.join(work,'authored-holdout');
const corpus=read(path.join(sets,'manifest.json'));
const modes={
  released8:{}, seed8:{streams:true}, local8:{stock:true,local:true},
  hybrid8:{hybrid:true}, hybrid1:{hybrid:true,width:1},
  private8:{hybrid:true,elite:true}, shared8:{hybrid:true,elite:true,archive:'best'},
  shared1:{hybrid:true,elite:true,archive:'best',width:1}
};
const primaryArms=Object.keys(modes);
modes.witness8={witness:true};modes.seedWitness8={streams:true,witness:true};modes.cpu8={cpu:true};
modes.seedControl8={packageName:'mis95-presets-seed-control',streams:true};
modes.presets8={packageName:'mis95-presets'};
modes.seedPresets8={packageName:'mis95-seeds-presets',streams:true};
modes.cpu7={cpu:true,workers:7};
modes.gpu32={auxStreams:32};
modes.gpu32Cpu8={auxStreams:32,workers:8};
modes.gpuCpu8={workers:8};
modes.share8={packageName:'mis95-gpu-share'};
modes.transportControl8={nativeVariant:'control'};
modes.buffered8={nativeVariant:'buffered'};
modes.bufferedCpu8={nativeVariant:'buffered',cpu:true};
modes.mask8={packageName:'mis95-single-cell-masks'};
modes.maskCpu8={packageName:'mis95-single-cell-masks',cpu:true};
modes.baseShare8={packageName:'mis95-base-share'};
modes.verified8={packageName:'mis95-verified-paths'};
modes.verifiedCpu8={packageName:'mis95-verified-paths',cpu:true};
modes.word8={packageName:'mis95-word-scan'};
modes.wordCpu8={packageName:'mis95-word-scan',cpu:true};
modes.eight8={packageName:'mis95-eight-producers'};
modes.releaseRepeat8={};
modes.probe8={packageName:'mis95-gpu-probe'};
modes.fullScore8={packageName:'mis95-completed-assessments'};
modes.ramp8={packageName:'mis95-startup-ramp'};
modes.probeRamp8={packageName:'mis95-probe-ramp'};
modes.confirmed8={packageName:'mis95-confirmed-pause'};
modes.anchors8={packageName:'mis95-base-anchors'};
modes.anchorsCpu8={packageName:'mis95-base-anchors',cpu:true};
modes.term8={packageName:'mis95-single-object'};
modes.renew8={packageName:'mis95-renewable-pause'};
modes.rate8={packageName:'mis95-rate-pause'};
Object.assign(modes,require('./combined-configurations.cjs'));
const plans={
  pilot:{games:[1,0],rounds:1,budget:8000,arms:primaryArms},
  confirm:{games:[3,2,4,5,0,1],rounds:2,budget:20000,arms:[...primaryArms,'cpu8']},
  seedHoldout:{games:[5,0,2,4,1,3],rounds:2,budget:20000,arms:['released8','seed8','cpu8']},
  witness:{games:[0,2,5,1,3,4],rounds:2,budget:15000,arms:['released8','seed8','witness8','seedWitness8']},
  presets:{games:[0,1,3,2,4,5],rounds:2,budget:12000,arms:['released8','seedControl8','presets8','seedPresets8','cpu8']},
  shareScreen:{games:[0,5],rounds:2,baseRound:0,budget:10000,arms:['released8','share8','cpu8','gpuCpu8','seedControl8']},
  transportScreen:{games:[0,5],rounds:2,baseRound:0,budget:12000,
    arms:['released8','buffered8','transportControl8','cpu8','bufferedCpu8']},
  matchScreen:{games:[0,5],rounds:2,baseRound:0,budget:12000,
    arms:['released8','mask8','baseShare8','cpu8','maskCpu8']},
  proofScreen:{games:[0,5],rounds:2,baseRound:0,budget:12000,
    arms:['released8','verified8','word8','cpu8','verifiedCpu8','wordCpu8']},
  probeScreen:{games:[0,5],rounds:2,baseRound:0,budget:15000,
    arms:['released8','probe8','baseShare8','cpu8','releaseRepeat8']},
  scoreScreen:{games:[5,0],rounds:3,baseRound:0,budget:15000,arms:['released8','fullScore8','releaseRepeat8']},
  rampScreen:{games:[0,5],rounds:3,baseRound:0,budget:12000,arms:['released8','ramp8','probe8','probeRamp8','cpu8','releaseRepeat8']},
  persistenceScreen:{games:[4,0,5],rounds:3,baseRound:0,budget:20000,arms:['released8','confirmed8','releaseRepeat8','probe8','cpu8']},
  anchorScreen:{games:[0,5,4],rounds:3,baseRound:0,budget:12000,arms:['released8','anchors8','cpu8','anchorsCpu8','releaseRepeat8']},
  termScreen:{games:[0,1,4,5],rounds:2,baseRound:0,budget:10000,arms:['released8','term8','releaseRepeat8','word8']},
  renewalScreen:{games:[4,0,5,1],rounds:3,baseRound:0,budget:18000,arms:['released8','renew8','confirmed8','releaseRepeat8','cpu8','probe8']},
  rateScreen:{games:[4,0,5,1],rounds:3,baseRound:0,budget:12000,arms:['released8','rate8','renew8','releaseRepeat8','cpu8']},
  combinationScreen:{games:[5,0,4,1,2,3],rounds:3,baseRound:0,budget:10000,arms:['released8','wordEightSeed8','eight8','wordSeed8','word8','eightSeed8','seedControl8','wordEight8','releaseRepeat8']},
  allocationHoldout:{games:[1,3,4,2,5,0],rounds:8,budget:24000,rollingReport:true,
    arms:['released8','probe8','cpu8','eight8','seedControl8','releaseRepeat8','word8','wordCpu8']},
  cacheProfile:{games:[0,5,1,2,3,4],rounds:1,budget:6000,arms:['released8']},
  hostProfile:{games:[0,5,1,2,3,4],rounds:1,budget:6000,arms:['released8','cpu8']},
  dispatch:{games:[0,5],rounds:1,budget:6000,arms:['released8','gpu32','cpu7','cpu8']},
  dispatchRepeat:{games:[5,0],rounds:1,budget:6000,arms:['gpu32','released8']},
  dispatchFactorial:{games:[5,0],rounds:2,baseRound:0,budget:8000,
    arms:['cpu7','cpu8','gpu32','gpu32Cpu8','released8','gpuCpu8']},
  dispatchHoldout:{games:[2,3,4,1],rounds:2,budget:15000,arms:['released8','gpu32','cpu8']}
};
const phase=process.argv[2]||'pilot',plan=plans[phase];
const deadline=Date.parse(process.env.MIS95_STUDY_UNTIL||process.argv[3]);
const repeat=process.env.MIS95_EDITOR_REPEAT;
if(repeat)assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(repeat));
const out=path.join(repeat?path.join(work,'replications',repeat):work,'editor-'+phase);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function save(name,data){
  const tmp=name+'.'+process.pid+'.tmp';fs.writeFileSync(tmp,JSON.stringify(data));fs.renameSync(tmp,name);
}
// Load the packaged click handler and the actual Worker-shaped renderer bridge.
// The fallback worker only acknowledges initialization. Any work delegated to it fails the run.
function renderer(resources,live,host,source,cfg,events,errors,job,decision,seed){
  const web=path.join(resources,'web/js/mis'),code=fs.readFileSync(path.join(web,'mis_app.js'),'utf8');
  const commands=[],audited=[],certs=[];
  let dispatch;
  const bridge={
    open:data=>host.open(data),close:id=>host.closeView(id),onEvent:fn=>{dispatch=fn;},
    command:data=>{
      audited.push({handle:data.handle,seeds:data.message.jobs.map(j=>j.seed),parents:data.message.jobs.map(j=>j.parents||'seed')});
      const task=host.command(data);commands.push(task);return task;
    }};
  class Fallback {
    postMessage(m){
      if(m.type==='init')queueMicrotask(()=>this.onmessage({data:{type:'ready',ok:true}}));
      else if(m.type!=='generationJobs'||m.jobs.length)errors.push('Unexpected browser fallback '+m.type);
    }
    terminate(){}
  }
  const C=live.core,presets=C.derivePresets(live.model,cfg.presetFacts);assert(presets.length);
  const state={id:'level-'+decision.index,levelIndex:decision.index,transform:'',cards:[]},board={...job.base,cells:Int32Array.from(job.base.cells)};
  const model={...live.model,levels:{[decision.index]:{board}},canWin:true};
  const app={backendPref:'native',source,workspaces:{[decision.index]:state},board,levelIndex:decision.index,model,presets,locks:{[decision.index]:new Uint8Array(board.w*board.h)},
    assessCache:new Map([['base',{status:'solved',effort:decision.effort}]]),ruleQuantity:live.ruleQuantity};
  // Exercise the shipped preload API, using in-process calls at the Electron IPC boundary.
  const window={};
  const ipc={invoke:(channel,data)=>{
    const fn=({'mis:backend-open':bridge.open,'mis:backend-command':bridge.command,'mis:backend-close':bridge.close})[channel];
    assert(fn,channel);return fn(data);
  },on:(channel,cb)=>{assert.equal(channel,'mis:backend-event');bridge.onEvent(data=>cb(null,data));}};
  vm.runInNewContext(fs.readFileSync(path.join(resources,'preload.cjs'),'utf8'),{
    process:{platform:process.platform,env:{MIS95_EDITOR_ELITE:cfg.elite?'1':'0'}},
    require:name=>{assert.equal(name,'electron');return {ipcRenderer:ipc,contextBridge:{exposeInMainWorld:(k,v)=>{window[k]=v;}}};}
  });
  const env={window,document:{querySelector:()=>null,getElementById:()=>null},Worker:Fallback,queueMicrotask,console,
    app,C,focusWorker:null,ruleWorker:null,bgWorker:null,WORKER_URL:'mis_worker.js',SHOWN_CARDS:8,nextGenerationSeed:0,
    MISTransformAnalysis:{sessionCertificate:(...args)=>{const c=live.analysis.sessionCertificate(...args);certs.push(c);return c;}},
    Date:{now:()=>seed},workspace:()=>state,cacheKey:()=>'base',goalLines:()=>({need:[],ban:[]}),
    toast:(msg)=>{throw Error(msg);},clearTimeout,GEN_WORKERS:cfg.width||8};
  for(const name of ['showBackend','renderRuleGutter','pump','updateGenButton','updateGenerationIndicators','renderCards','updateMeter','checkpointSoon','scheduleCards','scheduleMeter'])env[name]=()=>{};
  const ctx=vm.createContext(env);
  vm.runInContext(fs.readFileSync(path.join(web,'mis_desktop_worker.js'),'utf8'),ctx);
  ctx.MISDesktopWorker=ctx.window.MISDesktopWorker;
  function sourceFunction(name){
    const start=code.indexOf('\tfunction '+name+'(');assert(start>=0,name);
    const line=code.indexOf('\n',start);
    if(code.slice(start,line).trimEnd().endsWith('}'))return code.slice(start,line);
    const end=code.indexOf('\n\t}',line);assert(end>start,name);return code.slice(start,end+3);
  }
  const header=code.match(/^\s*const AUTO_HEADER = .*;$/m);assert(header);
  vm.runInContext([header[0],...['spawnWorker','packBoard','unpackBoard','boardIdentity','autoText','presetIdForText','autoPrograms','addCandidate','ensureGenerationPool','startGeneration','stopGeneration'].map(sourceFunction)].join('\n'),ctx);
  state.transform=presets.length>1?ctx.autoText(presets):presets[0].text;
  const Pool=require(path.join(web,'mis_generation_pool.js'));
  ctx.MISGenerationPool={create:opts=>Pool.create({...opts,onMessage:(id,slot,m)=>{
      // The DOM-free harness has no toast UI. Keep the underlying backend
      // error and let the existing post-drain assertion fail the measurement.
      if(m.type==='genError'||m.type==='error'){errors.push(m.message);return;}
      if(m.type==='candidate')events.push({now:performance.now(),id,slot,revision:m.revision,epoch:m.generationEpoch,role:m.role,board:m.board,r:m.result});
      opts.onMessage(id,slot,m);
  }})};
  const pool=ctx.ensureGenerationPool();
  return {dispatch:e=>dispatch(e),start:()=>ctx.startGeneration(decision.index),stop:()=>ctx.stopGeneration(true,decision.index),pool,
    clearBaseCache:()=>app.assessCache.clear(),
    async drain(){await Promise.all(commands);await new Promise(r=>setImmediate(r));},
    audit(){
      const assigned=audited.filter(a=>a.seeds.length);
      assert.equal(new Set(assigned.map(a=>a.handle)).size,cfg.width||8);
      assert.equal(new Set(assigned.flatMap(a=>a.seeds)).size,cfg.width||8);
      assert(assigned.every(a=>a.parents.every(p=>p===(cfg.elite?'elite':'seed'))));
      assert.equal(certs.length,1);assert.equal(certs[0].repeated,!!cfg.elite);
      return {owners:assigned.length,seeds:assigned.map(a=>a.seeds[0]),certificateRepeated:certs[0].repeated,rendererInteresting:state.gen.interesting,rendererCards:state.cards.length,lastGpuError:live.stats.gpu_errors?live.lastGpuError:undefined,
        preset:state.presetId,transformCount:state.presetId==='auto'?ctx.autoPrograms().length:1};
    }};
}
async function cell(f,t,arm){
  const filename=path.join(out,[f,t,arm].join('-')+'.json');if(fs.existsSync(filename)){assert(read(filename).passed);return;}
  const openedAt=new Date().toISOString();
  const cfg=modes[arm],game=corpus[f],job=game.jobs[(plan.baseRound??t)%game.jobs.length],decision=game.decisions.find(x=>x.index===job.id);assert(decision?.usable);
  const packageRoot=cfg.packageName?path.join(root,'build',cfg.packageName,'win-unpacked'):cfg.witness?path.join(root,'build',cfg.streams?'mis95-witness-streams':'mis95-witness-stock','win-unpacked'):cfg.streams?path.join(root,'build/mis95-editor-streams/win-unpacked'):cfg.hybrid?path.join(root,'build/mis95-editor/win-unpacked'):cfg.stock?path.join(root,'build/mis95-editor-stock/win-unpacked'):path.join(product,'release/mis/win-unpacked');
  Object.assign(process.env,{MIS95_PARENT_ARCHIVE:cfg.archive||'',MIS95_NATIVE_PRODUCERS:'4',MIS95_LOCAL_GPU_PROJECTION:cfg.local?'1':'0',
    MIS95_GPU_WARP_IO:'warp',MIS95_SCORE_LOANS:'1',MIS95_GPU_POOL_CREDIT:'0',MIS95_COMPACT_NODES:'1',MIS95_TURN_CACHE:'1',
    MIS95_INLINE_BFS_CAP:'0',MIS95_OFFLOAD_GREEDY:'off',MIS95_ADAPTIVE_PRODUCERS:''});
  if(!cfg.hybrid)for(const k of ['MIS95_NATIVE_PRODUCERS','MIS95_SCORE_LOANS','MIS95_GPU_POOL_CREDIT','MIS95_COMPACT_NODES','MIS95_TURN_CACHE',
    'MIS95_GPU_WARP_IO','MIS95_INLINE_BFS_CAP','MIS95_OFFLOAD_GREEDY','MIS95_ADAPTIVE_PRODUCERS'])delete process.env[k];
  const resources=path.join(packageRoot,'resources/app'),backend=path.join(resources,'backend'),engine=path.join(backend,'engine');
  const {DesktopBackend}=require(path.join(backend,'mis/desktop-backend.cjs'));
  const dir=path.join(out,[f,t,arm,Date.now()].join('-')),events=[],errors=[];
  const source=fs.readFileSync(path.join(sets,'game'+f+'.txt'),'utf8');let ui,reference,coordinator;
  const host=new DesktopBackend({engine,directory:dir,gpu:!cfg.cpu,workers:cfg.workers,auxStreams:cfg.auxStreams,
    nativeExe:cfg.nativeVariant?path.join(work,'native-transport',cfg.nativeVariant,'mis-native-worker.exe'):undefined,
    gpuOptions:{reference:path.join(engine,'typescript')},onEvent:e=>ui?.dispatch(e)});
  try{
    const opened=await host.open({source});assert(opened.available,opened.reason);
    const live=host.views.get(opened.handle).game.live,info=await live.gpuReady;
    if(['presets','seedHoldout','shareScreen','transportScreen','matchScreen','proofScreen','probeScreen','scoreScreen','rampScreen','persistenceScreen','anchorScreen','termScreen','renewalScreen','rateScreen','combinationScreen','allocationHoldout'].includes(phase))assert.equal(info.available,!cfg.cpu,info.reason);
    if(arm==='eight8')assert.equal(live.pool.slots.length,8);
    if(cfg.expectedWorkers)assert.equal(live.pool.slots.length,cfg.expectedWorkers);
    if(phase.startsWith('dispatch')){
      assert.equal(info.available,!cfg.cpu);
      assert.equal(live.pool.slots.length,cfg.workers ?? (cfg.cpu?8:7));
    }
    const warm={strategy:'bfs',maxExpanded:32,timeMs:60000,deterministic:true};
    await Promise.all(live.pool.slots.map(()=>live.pool.request('solve',job.base,warm)));
    if(info.available){
      await live.exactReady;await Promise.all(live.scorer.slots.map(()=>live.scorer.request('solve',job.base,warm)));
      await live.assistant.assist(job.base,{timeoutMs:60000,maxExpanded:32,deferValidation:true});
      if(live.exactAvailable)await live.exact.score(job.base,{maxExpanded:32,validate:false});
    }
    const seed=live.core.hashString('editor/'+phase+'/'+f+'/'+t);
    const scoreSamples=new Map();
    if(arm==='fullScore8'){
      const previous=live.onEvaluation;
      live.onEvaluation=e=>{
        previous?.(e);
        if(e.role!=='score' || !e.result.assessment_reused || scoreSamples.size>=4)return;
        const key=JSON.stringify(e.board);
        if(!scoreSamples.has(key))scoreSamples.set(key,structuredClone({board:e.board,options:e.options,result:e.result}));
      };
    }
    const assessmentProfile = phase === 'cacheProfile'
      ? require('./profile-assessment.cjs').profileAssessment(live) : undefined;
    const validationProfile = phase === 'cacheProfile'
      ? require('./profile-assessment.cjs').profileValidations(live) : undefined;
    ui=renderer(resources,live,host,source,cfg,events,errors,job,decision,seed);
    const proofCache = live.pool.slots[0].client.verifiedPaths;
    const snapshot = () => ({
      controller: {...live.stats}, native: {...live.pool.stats}, scorer: {...live.scorer?.stats},
      verifiedPaths:proofCache?{hits:proofCache.hits,misses:proofCache.misses,evictions:proofCache.evictions}: {},
      admission: {...live.broker.stats, by_base: undefined},
    });
    const before = snapshot();
    if (phase === 'hostProfile') coordinator = await require('./profile-coordinator.cjs').profileCoordinator();
    const start=performance.now(),end=start+plan.budget;ui.start();
    const startupSamples=[];
    if(phase==='rampScreen')for(const ms of [125,375]){
      setTimeout(()=>{
        const now=performance.now();
        startupSamples.push({ms:now-start,limited:now<live.gpuStartupUntil,activeGpu:live.active.gpu.size});
      },ms);
    }
    await sleep(Math.max(0,end-performance.now()));await ui.drain();
    const elapsedMs = performance.now() - start;
    const assessmentSnapshot = assessmentProfile && {...assessmentProfile};
    const validationSnapshot = validationProfile && structuredClone(validationProfile);
    const after = snapshot();
    const coordinatorProfile = coordinator && await coordinator.stop(dir);
    const timing = Object.fromEntries(Object.entries(after).map(([group, counters]) =>
      [group, Object.fromEntries(Object.entries(counters)
        .filter(([name, value]) => typeof value === 'number' && !name.startsWith('peak_'))
        .map(([name, value]) => [name, value - (before[group][name] ?? 0)]))]));
    const pacingGroups = new Set([...live.entries.values()].map(job=>job.gpuShare).filter(Boolean));
    const pacing = [...pacingGroups].map(g=>({windows:g.windows,reductions:g.reductions,renewals:g.renewals,earlyResumes:g.earlyResumes,fullPauses:g.fullPauses,lowRateWindows:g.lowRateWindows,fastWindows:g.fastWindows}));
    if(arm==='rate8')assert(info.available && pacing.length===1 && pacing[0].windows>0 && Number.isSafeInteger(pacing[0].fastWindows));
    if (arm === 'share8') assert.equal(pacing.length, cfg.width || 8);
    if (['baseShare8','probe8','probeRamp8','confirmed8','renew8'].includes(arm)) assert.equal(pacing.length, 1, 'Same-click owners should share one pacing observation');
    for (const sample of startupSamples) if(sample.limited)assert(sample.activeGpu<=32);
    const streamSeeds=live.contexts.gpu.filter(c=>!c.retiring).map(c=>c.seed);
    const uniqueStreamSeeds=new Set(streamSeeds).size;
    if(phase.startsWith('dispatch'))assert.equal(streamSeeds.length,cfg.cpu?0:(cfg.auxStreams||512));
    if(streamSeeds.length===512 && (cfg.width||8)===8)
      assert.equal(uniqueStreamSeeds,cfg.streams?512:71);
    const archives=[...live.entries.values()].map(j=>j.parentArchive).filter(Boolean).map(a=>({draws:a.draws,promotions:a.promotions}));
    ui.pool.stopAll();await ui.drain();const quality=ui.audit();assert.deepEqual(errors,[]);
    const timed=events.filter(e=>e.now>=start&&e.now<=end);
    const cutoff=decision.effort+1,rows=new Map(),paths=new Map(),checks=new Map(),times=[];
    const crossOwnerBoards=new Set();let repeatedOnOtherOwner=0;
    const levelId='level-'+decision.index;
    const tracker=varietyTracker([{id:levelId,threshold:cutoff}]);
    const stricter=varietyTracker([{id:levelId,threshold:job.threshold}]);let qualifies=0,best=0;
    for(const e of timed){
      assert(e.r.validated_original);assert.equal(e.r.status,'solved');
      assert.equal(e.r.effort,Math.max(1,Math.min(...Object.values(e.r.lanes))));
      const key=JSON.stringify(e.board),solution=key+'|'+JSON.stringify(e.r.solution),ms=e.now-start;
      if(!paths.has(solution))paths.set(solution,{board:e.board,solution:e.r.solution});
      const proof=e.r.bfs_evidence;if(proof?.gpu?.gpu_receipts && ['candidate_solution','exhausted','work_limit'].includes(proof.gpu.status))checks.set(key,e);
      if(rows.has(key)){
        if(rows.get(key).slot!==e.slot){crossOwnerBoards.add(key);repeatedOnOtherOwner++;}
        continue;
      }
      rows.set(key,e);best=Math.max(best,e.r.effort);
      if(e.r.effort>=cutoff){times.push(ms);tracker.add({...e,ms});}
      if(e.r.effort>=job.threshold){qualifies++;stricter.add({...e,ms});}
    }
    const releaseValidation=await replayReleased(source,paths.values());
    const sample=Array.from(checks.values()),n=Math.min(sample.length,4);
    const greedyVariety=tracker.results()[0];
    const earlyBoards=[];
    for(const row of rows.values()){
      const ms=row.now-start;
      if(greedyVariety.fourth!==null && ms>greedyVariety.fourth)break;
      if(row.r.effort>=cutoff)earlyBoards.push({ms,board:row.board,effort:row.r.effort,solution:row.r.solution});
    }
    const quartet=firstDisplayedQuartet(earlyBoards,cutoff);
    if(greedyVariety.fourth!==null)assert(quartet.fourth!==null && quartet.fourth<=greedyVariety.fourth);
    if(n || scoreSamples.size){const {NativeMisBackend}=require(path.join(backend,'mis/native-backend.cjs'));
      reference=new NativeMisBackend({engineClient:live.engineClient,prepared:live.prepared,source,exe:shipped,log:path.join(dir,'reference.log')});await reference.initialize();}
    for(const {board,options,result} of scoreSamples.values()){
      const fresh=await reference.assess(board,options);
      assert.equal(fresh.status,'solved');
      assert(fresh.validated_original && fresh.refined);
      assert.deepEqual(fresh.lanes,result.lanes,'All four reused scores must match a fresh release assessment');
      assert.equal(fresh.effort,result.effort);
    }
    for(let i=0;i<n;i++){const e=sample[Math.floor(i*sample.length/n)],p=e.r.bfs_evidence;
      const r=await reference.solve(e.board,{...warm,maxExpanded:p.cap});assert.equal(r.expanded,p.gpu.expanded);
      assert.equal(r.status,({candidate_solution:'solved',exhausted:'unsolvable',work_limit:'timeout'})[p.gpu.status]);}
    const stats=(await host.diagnostics()).backends[0].generation;
    const earlyYield={};
    for(const seconds of [1,2,5])earlyYield[seconds]=times.filter(ms=>ms<=seconds*1000).length;
    const firstByRole={cpu:0,gpu:0},harderByRole={cpu:0,gpu:0};
    const harderTimeline=[100,250,500,1000,2000,5000].filter(ms=>ms<=plan.budget)
      .map(ms=>({ms,cpu:0,gpu:0}));
    for(const e of rows.values()){
      firstByRole[e.role]++;
      if(e.r.effort>=cutoff){
        harderByRole[e.role]++;
        for(const point of harderTimeline)if(e.now-start<=point.ms)point[e.role]++;
      }
    }
    const result={passed:true,phase,f,game:game.file,t,arm,index:decision.index,userBaseEffort:decision.effort,threshold:job.threshold,budget:plan.budget,
      hardware,openedAt,finished:new Date().toISOString(),packageRoot,supervisorReceipt:process.env.MIS95_SUPERVISOR_RECEIPT,
      ...quality,streams:streamSeeds.length,uniqueStreamSeeds,events:timed.length,distinct:rows.size,harder:times.length,fourth:times[3]??null,qualifies,best,variety:greedyVariety,
      earliestDistinctFourthMs:quartet.fourth,quartetExamples:quartet.examples,releaseValidation,
      higherThresholdVariety:stricter.results()[0],replayed:paths.size,audited:n,archives,gpu:info.available,gpuReason:info.reason,receipts:stats.gpu?.gpu_receipts,localProjections:stats.gpu?.localProjections||0,
      earlyYield,firstByRole,harderByRole,harderTimeline,workerCount:live.pool.slots.length,timing,elapsedMs,pacing,assessmentSnapshot,validationSnapshot,
      coordinatorProfile,completedAssessments:live.completedAssessments?.stats,reassessedSamples:arm==='fullScore8'?scoreSamples.size:undefined,
      startupSamples:startupSamples.length?startupSamples:undefined,sharedWitnesses:live.completedWitnesses?.stats||null,boardsSeenOnSeveralOwners:crossOwnerBoards.size,
      emissionsWithEarlierOtherOwner:repeatedOnOtherOwner,discoveryCache:stats.discovery_cache,
      candidateSources:Object.fromEntries(['cpu','gpu'].map(role=>[role,timed.filter(e=>e.role===role).length]))};
    save(filename,result);console.log(phase,game.file,arm,'harder',times.length,'qualifying',qualifies,'owners',quality.owners,'CUDA',info.available);
  }finally{coordinator?.close();ui?.pool.destroy();await reference?.close();await host.close();}
}
async function study(){
  for(let t=0;t<plan.rounds;t++)for(const f of plan.games){
    for(let i=0;i<plan.arms.length;i++){
      verifyStudyOwner();
      // Leave room to replay observed paths, drain native workers and write the receipt.
      if(Date.now()+plan.budget+120000>=deadline)return;
      await cell(f,t,plan.arms[(i+f+t)%plan.arms.length]);
    }
    if(plan.rollingReport && !repeat)require('./windows-report.cjs').writeReport();
  }
  save(path.join(out,'DONE.json'),{passed:true,finished:new Date().toISOString()});
}
module.exports={renderer};
if(require.main===module)(async()=>{assert(plan,phase);assert(Number.isFinite(deadline),'Supply an explicit study deadline');
  fs.mkdirSync(out,{recursive:true});
  if(process.env.MIS95_RESERVATION_TOKEN){
  assert.equal(read(path.join(work,'maintenance-request.json')).token,process.env.MIS95_RESERVATION_TOKEN);await study();
}else await exclusive('standalone editor '+phase,study,deadline);})().catch(err=>{console.error(err);fs.writeFileSync(path.join(out,'failure-'+Date.now()+'.txt'),err.stack);process.exitCode=1;});
