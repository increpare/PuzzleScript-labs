'use strict';
const {differsBy}=require('./board-variety.cjs');

function counters(enabled) {
  return {enabled,assessed:0,expanded:0,nativeCalls:0,primaryMs:0,probes:0,probeSolved:0,probeUnsolvable:0,
    deep:0,deepSolved:0,deepHarder:0,nearDeferred:0,lowProgress:0,noRemainingBudget:0,
    timeGrantedMs:0,extraGrantedMs:0,creditEarnedMs:0,samples:[],proofs:[]};
}

// Each worker has its own validated shortlist and budget. A shallow solve
// still runs the original refinement lanes. Unknowns never become solutions.
async function assessCandidate({request,board,options,control,job,state,stats,clock=performance}) {
  const baseline=job.msg.baseEffort;
  const timeMs=Math.floor(options.timeMs);
  state.requests=(state.requests||0)+1;
  const sample=state.requests<=16 && stats.samples.length<128?
    {workerSeed:job.msg.seed,ordinal:state.requests,board,timeMs,primaryCap:options.primaryMaxExpanded||0,
      refineGate:options.refineGate,refineTimeMs:options.refineTimeMs,attempts:[]}:null;
  if(sample)stats.samples.push(sample);
  const run=async limits=>{
    stats.nativeCalls++;
    const r=await request('assess',board,limits,control);
    stats.expanded+=r.expanded||0;stats.primaryMs+=r.primaryMs||0;
    if(sample)sample.attempts.push({timeMs:limits.timeMs,primaryCap:limits.primaryMaxExpanded||0,
      status:r.status,expanded:r.expanded,effort:r.effort});
    return r;
  };
  stats.assessed++;
  if(!stats.enabled || timeMs<4 || !Number.isFinite(baseline) || baseline<=0 || options.deterministic)return run(options);
  const cap=options.primaryMaxExpanded||Infinity;
  const probeCap=Math.min(cap,Math.max(16,Math.min(256,Math.ceil(baseline))));
  if(probeCap===cap)return run(options);
  const start=clock.now();
  stats.probes++;
  const first=await run({...options,primaryMaxExpanded:probeCap,timeMs:Math.floor(timeMs/4)});
  if(first.status!=='timeout' || first.cancelled || control.signal?.aborted){
    if(first.status==='solved')stats.probeSolved++;
    if(first.status==='unsolvable')stats.probeUnsolvable++;
    return first;
  }
  const remaining=Math.max(0,Math.floor(timeMs-(clock.now()-start)));
  const unknown=()=>({...first,status:'unknown',bounded_unknown:true,reason:'candidate_probe_budget'});
  const minimum=Math.max(2,Math.ceil(board.w*board.h*0.02));
  const near=job.top.some(row=>row.result.effort>baseline && !differsBy(board,row.board,minimum));
  if(near || !(first.expanded>=probeCap)){
    if(near)stats.nearDeferred++;else stats.lowProgress++;
    const deposit=Math.min(remaining,1000-state.credit);
    state.credit+=deposit;stats.creditEarnedMs+=deposit;
    return unknown();
  }
  // Spent probe time is deducted. Only unused primary time from earlier
  // deferred candidates can increase this board's original allowance.
  const extra=Math.min(state.credit,timeMs,Math.max(0,1000-timeMs));
  const grant=Math.min(remaining+extra,Math.floor((control.deadline??Infinity)-clock.now()));
  const left=cap-first.expanded;
  if(grant<1 || left<1){stats.noRemainingBudget++;return unknown();}
  const debit=Math.max(0,grant-remaining);
  state.credit-=debit;stats.extraGrantedMs+=debit;stats.timeGrantedMs+=grant;stats.deep++;
  const deeper={...options,timeMs:grant};
  if(Number.isFinite(left))deeper.primaryMaxExpanded=left;
  const result=await run(deeper);
  if(result.status==='solved'){
    stats.deepSolved++;
    if(result.effort>baseline){
      stats.deepHarder++;
      if(stats.proofs.length<4 && result.validated_original && Array.isArray(result.solution))
        stats.proofs.push({board,solution:result.solution,effort:result.effort});
    }
  }
  if(Number.isFinite(first.primaryMs) && Number.isFinite(result.primaryMs))
    return {...result,primaryMs:first.primaryMs+result.primaryMs};
  return result;
}

function install(LiveGeneration,enabled){
  const stats=counters(enabled),jobs=new WeakMap(),pools=new WeakSet();
  const context=LiveGeneration.prototype.context;
  LiveGeneration.prototype.context=function(c){
    if(c.role==='cpu'){
      const signal=this.signalFor(c.job);
      if(!jobs.has(signal))jobs.set(signal,{job:c.job,state:{credit:0}});
      if(!pools.has(this.pool)){
        pools.add(this.pool);
        const request=this.pool.request.bind(this.pool);
        this.pool.request=(method,board,options,control)=>{
          const entry=control?.signal && jobs.get(control.signal);
          if(!entry || method!=='assess' || options.refineGate===undefined || options.refine===false)
            return request(method,board,options,control);
          return assessCandidate({request,board,options,control,...entry,stats});
        };
      }
    }
    return context.call(this,c);
  };
  return stats;
}

// Runs only in the isolated benchmark app's main process.
function installInApp({app},{file,enabled}){
  const path=process.getBuiltinModule('node:path');
  const load=process.getBuiltinModule('node:module').createRequire(path.join(app.getAppPath(),'main.cjs'));
  const {LiveGeneration}=load('./backend/mis/live-generation.cjs');
  process[Symbol.for('mis95.candidateSearchStudy')]=load(file).install(LiveGeneration,enabled);
}
function readInApp(){return {...process[Symbol.for('mis95.candidateSearchStudy')]};}
module.exports={counters,assessCandidate,install,installInApp,readInApp};
