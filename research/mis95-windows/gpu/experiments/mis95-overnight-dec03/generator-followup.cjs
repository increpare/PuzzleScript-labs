'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {setTimeout: sleep} = require('node:timers/promises');
const {fs,path,root,work,read,verifyBenchmarkHost,verifyStudyOwner} = require('./paths.cjs');
const {renderer} = require('./editor-trials.cjs');
const {firstDisplayedQuartet} = require('./board-variety.cjs');
const {replayReleased} = require('./release-replay.cjs');
const {boardId,installTrace} = require('./atlas-trace.cjs');
const {exclusive} = require('./reserve.cjs');
const {replaceFile} = require('./replace-file.cjs');
const inputs = path.join(work,'authored-holdout');
const games = read(path.join(inputs,'manifest.json'));
const output = path.join(work,'abstract-generator-dec05');
const defaultResources = path.join(root,'build/mis95-first-cards-combined/win-unpacked/resources/app');
const budget = 15000;
const sha = input => createHash('sha256').update(input).digest();
const cellName = (phase,f,round,arm) => path.join(output,[phase,f,round,arm].join('-')+'.json');
function save(file,data) {
  const tmp = file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(data,null,2));
  replaceFile(tmp,file);
}
function analyze(events,start,duration,baseEffort) {
  const unique = new Map(), proofs = new Map(), harder = [], sources = {cpu:0,gpu:0};
  let messages = 0;
  for (const {now,board,r,role,slot} of events) {
    const ms = now-start;
    if (ms<0 || ms>duration) continue;
    assert(r.status==='solved' && r.validated_original);
    assert.equal(r.effort,Math.max(1,Math.min(...Object.values(r.lanes))));
    const id = boardId(board), proof = id+'|'+JSON.stringify(r.solution);
    if (!proofs.has(proof)) proofs.set(proof,{board,solution:r.solution});
    messages++;
    if (r.effort<=baseEffort || unique.has(id)) continue;
    const row = {id,board,solution:r.solution,effort:r.effort,ms,role,slot};
    unique.set(id,row);
    sources[role]++;
    harder.push(row);
  }
  const quartet = firstDisplayedQuartet(harder,baseEffort+1);
  const earlyHarder = [250,500,1000,2000].map(untilMs=>{
    const early=harder.filter(b=>b.ms<=untilMs);
    return {untilMs,cpu:early.filter(b=>b.role==='cpu').length,gpu:early.filter(b=>b.role==='gpu').length};
  });
  return {proofs, harder, measurement:{messages,firstFourMs:quartet.fourth,
    witnesses:quartet.examples,harder15:harder.filter(b=>b.ms<=budget).length,
    harderTotal:harder.length,firstHarderByRole:sources,earlyHarder}};
}
async function cell(phase,f,round,arm,hardware,until,experiment) {
  const resources = experiment?.resources ?? defaultResources;
  const backend = experiment?.backend ?? path.join(resources,'backend');
  const engine = path.join(resources,'backend/engine');
  const workers = experiment?.workers ?? 8;
  const {DesktopBackend} = require(path.join(backend,'mis/desktop-backend.cjs'));
  verifyStudyOwner();
  const receipt = experiment?.receipt??cellName(phase,f,round,arm), game = experiment?.game??games[f], atlas = phase==='atlas';
  const job = experiment?game.jobs.find(j=>j.id===experiment.level):atlas?game.jobs.find(j=>j.id===6):game.jobs[phase==='confirm'?round%game.jobs.length:0];
  const decision = game.decisions.find(d=>d.index===job.id);
  assert(decision.usable && !job.frozen?.some(Boolean));
  const series = atlas?'display/priority':phase==='pairs'?'display/paired-pane/series/followupDec05':'display/paired-six/series/abstractConfirmDec05';
  const seed = experiment?.seed??sha(series+'/'+f+'/'+round).readUInt32LE();
  if(atlas) assert.equal(seed,[1770595547,123735290][round]);
  const duration = experiment?.duration??(atlas?30000:budget);
  const source = experiment?.source??fs.readFileSync(path.join(inputs,'game'+f+'.txt'),'utf8');
  assert.equal(sha(source).toString('hex'),game.sha256);
  if(fs.existsSync(receipt)) {
    const old=read(receipt);
    assert(old.passed && old.seed===seed && old.duration===duration && old.sha256===game.sha256);
    assert.deepEqual(old.hardware,hardware);
    return;
  }
  assert(Date.now()+duration+10000<until,'Cutoff reached before the next whole cell');
  const began = new Date().toISOString();
  const gpu = arm!=='cpu', traced = arm==='traced', events=[], errors=[];
  let ui, result;
  const directory=path.join(path.dirname(receipt),'workers',[phase,f,round,arm,Date.now()].join('-'));
  const host=new DesktopBackend({engine,directory,workers,gpu,nativeExe:experiment?.nativeExe,gpuOptions:{reference:path.join(engine,'typescript')},onEvent:e=>ui?.dispatch(e)});
  try {
    const opened=await host.open({source});
    assert(opened.available,opened.reason);
    const live=host.views.get(opened.handle).game.live;
    const info=await live.gpuReady;
    experiment?.stage?.('cuda-ready',info.available);
    assert.equal(info.available,gpu,info.reason);
    assert.equal(live.pool.slots.length,workers);
    const warm={strategy:'bfs',maxExpanded:32,timeMs:60000,deterministic:true};
    await Promise.all(live.pool.slots.map(()=>live.pool.request('solve',job.base,warm)));
    if(gpu) {
      await live.exactReady;
      await Promise.all(live.scorer.slots.map(()=>live.scorer.request('solve',job.base,warm)));
      await live.assistant.assist(job.base,{timeoutMs:60000,maxExpanded:32,deferValidation:true});
      if(live.exactAvailable) await live.exact.score(job.base,{maxExpanded:32,validate:false});
    }
    experiment?.stage?.('renderer');
    const bins=[];
    let start;
    function countCompleted(role,method,result,end) {
      if(!(role==='cpu' && method==='assess') && method!=='auxiliary') return;
      const bin=Math.floor((end-performance.timeOrigin-start)/1000);
      if(bin<0 || bin>=duration/1000) return;
      const counts=bins[bin]??={};
      const status=result?.status==='solved'?(result.effort>decision.effort?'harder':'easy'):'unresolved';
      const key=role+'_'+status;
      counts[key]=(counts[key]||0)+1;
    }
    const lookup=traced?installTrace({prototype:live},countCompleted):null;
    const inspection=experiment?.install?.({live,engine,backend,job,decision,events});
    ui=renderer(resources,live,host,source,experiment?.rendererOptions??{},events,errors,job,decision,seed);
    const before={...live.stats};
    experiment?.stage?.('generate');
    start=performance.now();
    ui.start();
    if(experiment?.waitForResult)await experiment.waitForResult({start,duration,events,decision});
    else await sleep(Math.max(0,start+duration-performance.now()));
    const stopMs=performance.now()-start;
    inspection?.stop?.();
    const counters=Object.fromEntries(Object.entries(live.stats).filter(([,v])=>typeof v==='number').map(([k,v])=>[k,v-before[k]]));
    ui.pool.stopAll();
    await ui.drain();
    const audit=ui.audit();
    assert.equal(audit.seeds[0],seed);
    assert.equal(audit.seeds.length,8);
    assert.deepEqual(errors,[]);
    assert.equal(live.entries.size,0);
    assert.equal(live.active.cpu.size+live.active.gpu.size,0);
    // In a gallery sweep a dead neighbourhood is itself a measurement.
    // Still require a CUDA receipt, even if no mutations reached the queue.
    if(!experiment?.allowIdle)assert(gpu?counters.gpu_attempts>0:counters.gpu_attempts===0);
    const stats=(await host.diagnostics()).backends[0].generation;
    if(gpu) assert(stats.gpu?.gpu_receipts>0);
    const {measurement,proofs,harder}=analyze(events,start,duration,decision.effort);
    const inspectionResult=inspection?.finish(start,duration,measurement);
    let trace;
    if(lookup) {
      const historical=read(path.join(work,'packaged-generate-priority','2-'+round+'-firstCardsMix8.json'));
      const previous=historical.viewport.witness.boards.map(b=>boardId(b.board));
      const wanted=[...historical.viewport.witness.boards,...(measurement.witnesses.length?measurement.witnesses:harder)].map(r=>r.board);
      const epoch=performance.timeOrigin+start;
      const intervals=lookup(wanted).map(e=>({...e,start:e.start-epoch,end:e.end===undefined?undefined:e.end-epoch}));
      trace={previous,intervals,completedBySecond:bins};
    }
    result={phase,f,game:game.file,index:job.id,round,arm,seed,baseId:boardId(job.base),sha256:game.sha256,
      baseEffort:decision.effort,duration,began,stopMs,hardware,supervisorReceipt:process.env.MIS95_SUPERVISOR_RECEIPT,
      gpu,workers,gpuReceiptsIncludingWarmup:stats.gpu?.gpu_receipts||0,counters,audit,...measurement,trace,inspection:inspectionResult};
    ui.pool.destroy();ui=null;
    await host.close();
    assert.equal(host.views.size+host.games.size+host.draining.size,0);
    experiment?.stage?.('replay');
    result.replay=await replayReleased(source,proofs.values());
  } finally {
    ui?.pool.destroy();
    await host.close();
  }
  verifyStudyOwner();
  save(receipt,{...result,passed:true,finished:new Date().toISOString()});
  console.log(phase,game.file,round,arm,result.firstFourMs,result.harder15,result.replay.checked);
}
function pilotDecision() {
  return [0,5].map(f=>{
    const pairs=Array.from({length:4},(_,t)=>{
      const cpu=read(cellName('pairs',f,t,'cpu')), gpu=read(cellName('pairs',f,t,'cuda'));
      assert.deepEqual(cpu.audit.seeds,gpu.audit.seeds);
      const winner=f===0?cpu:gpu,other=f===0?gpu:cpu;
      return {deltaMs:(other.firstFourMs??budget)-(winner.firstFourMs??budget),deltaYield:winner.harder15-other.harder15,
        deltaMiss:Number(winner.firstFourMs===null)-Number(other.firstFourMs===null)};
    });
    const qualifies=pairs.filter(p=>p.deltaMs>0).length>=3 &&
      pairs.reduce((s,p)=>s+p.deltaMs,0)>0 && pairs.reduce((s,p)=>s+p.deltaYield,0)>=0 && pairs.reduce((s,p)=>s+p.deltaMiss,0)<=0;
    return {f,expected:f===0?'cpu':'cuda',pairs,qualifies};
  });
}
async function main() {
  const phase=process.argv[2], until=Date.parse(process.env.MIS95_STUDY_UNTIL);
  assert(['pairs','atlas','confirm'].includes(phase) && Number.isFinite(until));
  assert.equal(Number(process.env.MIS95_SUPERVISOR_PID),process.ppid);
  verifyStudyOwner();
  const hardware=verifyBenchmarkHost();
  fs.mkdirSync(output,{recursive:true});
  await exclusive('abstract generator '+phase,async()=>{
    if(phase==='confirm') {
      const gate=pilotDecision();
      save(path.join(output,'six-game-gate.json'),gate);
      if(!gate.every(g=>g.qualifies)) {console.log('Mixed pilot; six-game extension withheld');return;}
    }
    const families=phase==='atlas'?[2]:phase==='pairs'?[0,5]:[0,5,1,3,2,4];
    for(let round=0;round<(phase==='atlas'?2:4);round++) for(const [i,f] of families.entries()) {
      const arms=phase==='atlas'?['control','traced']:['cpu','cuda'];
      if((round+i)%2) arms.reverse();
      for(const arm of arms) await cell(phase,f,round,arm,hardware,until);
    }
  },until);
}
if(require.main===module) main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={cell};
