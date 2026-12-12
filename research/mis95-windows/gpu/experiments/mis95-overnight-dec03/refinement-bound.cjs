'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const {fs,path,work,root,read,verifyBenchmarkHost,verifyStudyOwner}=require('./paths.cjs');
const {exclusive}=require('./reserve.cjs');
const {cell}=require('./generator-followup.cjs');
const {firstDisplayedQuartet}=require('./board-variety.cjs');
const {checkedAdaptedSource}=require('./atlas-preset-feedback.cjs');
const {replayReleased}=require('./release-replay.cjs');
const {boardId}=require('./atlas-trace.cjs');
const dir=path.join(work,'refinement-bound-dec05');
const inputs=path.join(work,'authored-holdout');
const games=read(path.join(inputs,'manifest.json'));
const dataFile=(phase,f,t,arm)=>path.join(dir,[phase,f,t,arm].join('-')+'.json');
const capped=r=>r.firstFourMs??15000;

function wasSkipped(result,oldGate,base) {
  return result.status==='solved' && !result.refined && result.expanded>=oldGate && result.expanded<=base;
}

function boundFactory(live) {
  let source=checkedAdaptedSource(live);
  const replace=(anchor,value)=>{
    assert.equal(source.split(anchor).length,2,anchor);
    source=source.replace(anchor,value);
  };
  replace('const group = groups[groupIndex];',
    'const pending = opts.deferred.take();\n'+
    'if (pending) { groupIndex = pending.group; groups[groupIndex].armIndex = pending.arm; }\n'+
    'const group = groups[groupIndex];');
  replace('const found = await stepWith(arm.program);',
    'const found = pending ? await assessLazy(pending.board, false) : await stepWith(arm.program);');
  const afterWork='workStates += states;';
  assert(source.includes(afterWork));
  replace(afterWork,afterWork+'\n'+
    'if (r.boundPostponed) { opts.deferred.keep(board, r.limits, groupIndex, groups[groupIndex].armIndex, r.primaryTicket); if (retried) stats.timeout--; return null; }\n'+
    'if (r.boundInterrupted) return null;');
  const env={module:{exports:{}},MISCore:live.core,performance,console};
  vm.runInNewContext(source,env,{filename:'study-bound-refinement.js',timeout:10000});
  return env.module.exports;
}

// Keep two low-bound grids per owner. The next request after four seconds
// or after the quartet may backfill one, always alternating with fresh work.
function deferredOwner(base,active,stats,clock=performance,resume=false) {
  const queue=[];
  let current,previousWasBackfill=false;
  return {
    take() {
      current=null;
      if(previousWasBackfill) {previousWasBackfill=false;return null;}
      if(queue.length && (!active() || clock.now()-queue[0].at>=4000)) {
        previousWasBackfill=true;
        current=queue.shift();
        return current;
      }
      return null;
    },
    keep(board,limits,group,arm,ticket) {
      assert(queue.length<2);
      if(resume) assert(ticket?.digest,'Missing native primary continuation');
      queue.push({board,limits,group,arm,ticket,at:clock.now()});
      stats.postponed++;
    },
    pending(){return queue.length;},
    async assess(request,board,limits) {
      stats.assessments++;
      if(current) {
        assert.equal(current.board,board);
        const options=resume?{...current.limits,savedPrimary:current.ticket}:current.limits;
        const r=await request(board,options);
        stats.backfilled++;
        if(r.status==='solved') {
          assert(r.validated_original);
          if(resume) {
            assert(r.resumedPrimary && r.refined);
            assert.equal(r.primaryMs,current.ticket.primary.elapsedMs);
            assert.equal(r.expanded,current.ticket.primary.expanded);
            stats.resumed++;
            stats.reusedPrimaryMs+=r.primaryMs;
          } else stats.backfillPrimaryMs+=r.primaryMs||0;
          if(r.effort>base) stats.recheckHarder++;
          return r;
        }
        assert.notEqual(r.status,'unsolvable','A deferred board already had a validated solution');
        stats.backfillInterrupted++;
        return {...r,boundInterrupted:true};
      }
      if(!active() || queue.length===2 || !Number.isInteger(limits.refineGate) || limits.refineGate>=base+1 || limits.refine===false)
        return request(board,limits);
      stats.raisedGate++;
      const r=await request(board,{...limits,refineGate:base+1,...(resume?{captureFrom:limits.refineGate}:{})});
      if(!wasSkipped(r,limits.refineGate,base)) return r;
      assert(r.validated_original && r.effort<=base);
      return {...r,boundPostponed:true,limits};
    }
  };
}
function install(arm) {
  return ({live,decision})=>{
    const base=decision.effort, observations=[], seen=new Set(), owners=[];
    let active=true, stoppedForCapacity=false;
    const stats={assessments:0,postponed:0,raisedGate:0,backfilled:0,backfillInterrupted:0,backfillPrimaryMs:0,recheckHarder:0,resumed:0,reusedPrimaryMs:0};
    const candidate=live.onCandidate;
    live.onCandidate=r=>{
      if(active && r.result.effort>base) {
        const id=live.core.cellsKey(Int32Array.from(r.board.cells));
        if(!seen.has(id)) {
          seen.add(id);observations.push({board:r.board,effort:r.result.effort,ms:0});
          if(firstDisplayedQuartet(observations,base+1).fourth!==null) active=false;
          else if(seen.size===128) {active=false;stoppedForCapacity=true;}
        }
      }
      return candidate(r);
    };
    const original=live.adapted.generator.create;
    const factory=['defer','resume'].includes(arm)?boundFactory(live):null;
    live.adapted.generator.create=opts=>{
      if(live.entries.get(opts.id).msg.seed!==opts.seed) return original(opts);
      assert(!opts.workClock && !opts.adaptive && (opts.parents??'seed')==='seed' && opts.baseEffort===base && !opts.accept);
      const state=deferredOwner(base,()=>active,stats,performance,arm==='resume');
      owners.push(state);
      if(!factory) return original(opts);
      return factory.create({...opts,deferred:state,backend:{...opts.backend,assess:(b,o)=>state.assess(opts.backend.assess,b,o)}});
    };
    return {finish(){
      assert.equal(owners.length,8);
      const pending=owners.reduce((s,o)=>s+o.pending(),0);
      assert.equal(stats.postponed,stats.backfilled+pending);
      return {...stats,pending,stoppedForCapacity};
    }};
  };
}

function recoveredGrids() {
  const saved=new Map(), samples=new Map();
  for(const t of [0,1]) for(const arm of ['firstCardsMix8','priority8']) {
    const r=read(path.join(work,'packaged-generate-priority','2-'+t+'-'+arm+'.json'));
    for(const s of r.candidateSearch.samples) saved.set(boardId(s.board),s.board);
  }
  for(const t of [0,1]) {
    const r=read(path.join(work,'atlas-candidate-origin-dec05','trace-'+t+'.json'));
    const last=r.witnesses[3];
    const q=r.inspection.requests.find(v=>v.id===last.id && v.seed===r.audit.seeds[last.slot] && v.effort===last.effort);
    for(const v of r.inspection.requests) {
      if(v.end<=q.start && v.status==='solved' && v.refined && v.expanded<=r.baseEffort && saved.has(v.id))
        samples.set(v.id,saved.get(v.id));
    }
  }
  return samples;
}
async function fixedGrids(native,source,hardware) {
  const cases=[], proofs=[];
  const boards=recoveredGrids();
  assert(boards.size>0);
  const limits={timeMs:120000,refineTimeMs:120000,primaryMaxExpanded:18000,deterministic:true};
  for(const [i,[id,board]] of [...boards].entries()) {
    verifyStudyOwner();
    assert(Date.now()+3000<Date.parse(process.env.MIS95_STUDY_UNTIL));
    const draws=[];
    for(let t=0;t<2;t++) for(const gate of (t+i)%2?[3844,0]:[0,3844]) {
      const start=performance.now(), r=await native.assess(board,{...limits,refineGate:gate});
      const ms=performance.now()-start;
      assert(r.status==='solved' && r.validated_original);
      assert.equal(r.refined,!gate || r.expanded>=gate);
      draws.push({gate,expanded:r.expanded,effort:r.effort,refined:r.refined,ms});
      proofs.push({board,solution:r.solution});
    }
    assert(draws.every(r=>r.expanded===draws[0].expanded));
    const [full,bound]=[0,3844].map(g=>draws.filter(r=>r.gate===g));
    assert(full.every(r=>r.effort===full[0].effort));
    if(!bound[0].refined) assert(full[0].effort<=3843);
    else assert.equal(bound[0].effort,full[0].effort);
    cases.push({id,draws});
  }
  const replay=await replayReleased(source,proofs);
  fs.writeFileSync(path.join(dir,'fixed-grids.json'),JSON.stringify({hardware,cases,replay,passed:true},null,2));
}
async function check(hardware,fixed=false) {
  const backend=path.join(root,'build/mis95-first-cards-combined/win-unpacked/resources/app/backend');
  const engine=path.join(backend,'engine'),source=fs.readFileSync(path.join(inputs,'game2.txt'),'utf8');
  const {WorkerClient}=require(path.join(backend,'mis/worker-client.cjs'));
  const {NativeMisBackend}=require(path.join(backend,'mis/native-backend.cjs'));
  const client=new WorkerClient(path.join(backend,'mis/engine-worker.cjs'),{engine});
  let native;
  try {
    const prepared=await client.request({op:'compile',source});
    native=new NativeMisBackend({engineClient:client,prepared,exe:path.join(backend,'bin/win32-x64/mis-native-worker.exe'),source,
      ...(fixed?{gridMode:'local',validation:'native'}:{}),log:path.join(dir,fixed?'fixed-native.log':'contract-native.log')});
    await native.initialize();
    if(fixed) return await fixedGrids(native,source,hardware);
    const previous=read(path.join(work,'abstract-generator-dec05/atlas-2-0-traced.json'));
    const boards=[games[2].jobs.find(j=>j.id===6).base,previous.witnesses[0].board,previous.witnesses[3].board];
    const cases=[],proofs=[];
    for(const board of boards) {
      const opts={timeMs:120000,refineTimeMs:120000,primaryMaxExpanded:18000,deterministic:true,refineGate:0};
      const full=await native.assess(board,opts);
      assert(full.status==='solved' && full.refined && full.validated_original && full.effort<=Math.max(1,full.expanded));
      proofs.push({board,solution:full.solution});
      for(const base of new Set([3843,full.expanded-1,full.expanded,full.expanded+1])) {
        const r=await native.assess(board,{...opts,refineGate:base+1});
        assert.equal(r.expanded,full.expanded);
        assert(r.validated_original);
        assert.equal(wasSkipped(r,0,base),r.expanded<=base);
        if(r.expanded>base) {assert.deepEqual(r.lanes,full.lanes);assert.equal(r.effort,full.effort);}
        else assert(full.effort<=base);
        proofs.push({board,solution:r.solution});
        cases.push({id:boardId(board),expanded:r.expanded,base,refined:r.refined,fullEffort:full.effort});
      }
    }
    const replay=await replayReleased(source,proofs);
    fs.writeFileSync(path.join(dir,'contract.json'),JSON.stringify({hardware,cases,replay,passed:true},null,2));
  } finally {await native?.close();await client.close();}
}
function pair(phase,f,t) {
  const [c,v]=['control','defer'].map(a=>read(dataFile(phase,f,t,a)));
  assert(c.passed && v.passed && c.seed===v.seed && c.baseId===v.baseId && c.sha256===v.sha256 && c.baseEffort===v.baseEffort);
  assert.deepEqual(c.audit.seeds,v.audit.seeds);
  return {c,v,delta:capped(v)-capped(c)};
}
function transferGate() {
  const pairs=Array.from({length:8},(_,t)=>pair('hard',2,t));
  return pairs.filter(p=>p.delta<0).length>=5 && pairs.reduce((s,p)=>s+p.delta,0)<0 &&
    pairs.reduce((s,p)=>s+Number(p.v.firstFourMs===null)-Number(p.c.firstFourMs===null),0)<=0 &&
    pairs.reduce((s,p)=>s+p.v.harder15-p.c.harder15,0)>=0;
}
async function main() {
  const phase=process.argv[2], until=Date.parse(process.env.MIS95_STUDY_UNTIL);
  assert(Number.isFinite(until) && Number(process.env.MIS95_SUPERVISOR_PID)===process.ppid);
  verifyStudyOwner();
  const hardware=verifyBenchmarkHost();
  fs.mkdirSync(dir,{recursive:true});
  await exclusive('refinement bound '+phase,async()=>{
    if(phase==='check') return check(hardware);
    assert(read(path.join(dir,'contract.json')).passed);
    assert(phase==='hard'||phase==='transfer');
    if(phase==='transfer') {
      await check(hardware,true);
      if(!transferGate()) {console.log('Hard-level transfer criteria were not met');return;}
    }
    const plan=[];
    if(phase==='hard') for(let t=0;t<8;t++) plan.push({f:2,t,level:6});
    else for(const f of [0,5,1,3,4,2]) for(let t=0;t<2;t++) {
      const g=games[f], hardest=g.decisions.filter(d=>d.usable).sort((a,b)=>b.effort-a.effort)[0].index;
      plan.push({f,t,level:f===2?g.jobs[t].id:t?hardest:g.jobs[0].id});
    }
    for(const [i,{f,t,level}] of plan.entries()) {
      const seed=createHash('sha256').update('refine-bound-dec05/'+phase+'/'+f+'/'+t).digest().readUInt32LE();
      for(const arm of i%2?['defer','control']:['control','defer'])
        await cell('bound-'+phase,f,t,arm,hardware,until,{level,seed,duration:15000,receipt:dataFile(phase,f,t,arm),install:install(arm)});
    }
  },until);
}
module.exports={wasSkipped,deferredOwner,boundFactory,dir,pair,transferGate,capped,install,recoveredGrids};
if(require.main===module) main().catch(e=>{console.error(e);process.exitCode=1;});
