'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {assessCandidate,counters,install}=require('./candidate-search.cjs');

function fixture(enabled=true) {
  const stats=counters(enabled),state={credit:0},job={msg:{baseEffort:40},top:[]};
  const board={w:4,h:1,cells:[1,1,1,1]},options={timeMs:200,refineGate:7,refineTimeMs:1500,primaryMaxExpanded:500};
  const queue=[],calls=[],control={signal:new AbortController().signal,deadline:5000};
  let time=0;
  const request=async(method,raw,limits,owner)=>{
    assert.equal(method,'assess');assert.equal(raw,board);assert.equal(owner,control);calls.push(limits);
    const r=queue.shift();assert(r);time+=r.ms;return r;
  };
  const run=()=>assessCandidate({request,board,options,control,job,state,stats,clock:{now:()=>time}});
  return {run,queue,calls,board,options,stats,state,job};
}
test('a shallow solution retains the native score and all refinement settings',async()=>{
  const f=fixture(),answer={status:'solved',validated_original:true,effort:50,expanded:30,ms:4};
  f.queue.push(answer);assert.equal(await f.run(),answer);
  assert.deepEqual(f.calls,[{...f.options,timeMs:50,primaryMaxExpanded:40}]);
  assert.equal(f.stats.deep,0);
});
test('an unfinished near board funds a distinct probe reaching the same expansion threshold',async()=>{
  const f=fixture(),bounded={status:'timeout',expanded:40,ms:10};
  f.job.top=[{board:f.board,result:{effort:41}}];f.queue.push(bounded);
  const deferred=await f.run();assert(deferred.bounded_unknown);assert.equal(f.state.credit,190);
  f.job.top=[{board:{...f.board,cells:[0,0,1,1]},result:{effort:41}}];
  const solved={status:'solved',validated_original:true,effort:70,expanded:205,ms:60};
  f.queue.push(bounded,solved);assert.equal(await f.run(),solved);
  assert.deepEqual(f.calls.at(-1),{...f.options,timeMs:380,primaryMaxExpanded:460});
  assert.equal(f.stats.extraGrantedMs,190);assert.equal(f.state.credit,0);assert.equal(f.stats.deepHarder,1);
});
test('the control forwards the exact assessment and a cancelled probe never retries',async()=>{
  const control=fixture(false),unknown={status:'timeout',expanded:40,ms:10};
  control.queue.push(unknown);assert.equal(await control.run(),unknown);assert.equal(control.calls[0],control.options);
  const trial=fixture(),cancelled={...unknown,cancelled:true};trial.queue.push(cancelled);
  assert.equal(await trial.run(),cancelled);assert.equal(trial.calls.length,1);
});
test('the study hook affects native generator assessments and leaves the baseline and GPU pool intact',async()=>{
  class Session{context(c){return c.gen;}signalFor(job){return job.controller.signal;}}
  const session=new Session(),calls=[];
  session.pool={request:async(method,board,opts)=>{calls.push(opts);return {status:'solved',expanded:3,ms:1};}};
  session.scorer={request:()=>0};const originalGpu=session.scorer.request;
  const job={controller:new AbortController(),msg:{baseEffort:40,seed:123},top:[]};
  const stats=install(Session,true),c={role:'cpu',job,gen:{}};
  assert.equal(session.context(c),c.gen);session.context(c);
  const board={w:2,h:1,cells:[1,2]},control={signal:job.controller.signal},baseline={timeMs:3000,refine:false};
  await session.pool.request('assess',board,baseline,control);
  await session.pool.request('assess',board,{timeMs:200,refineGate:0,refineTimeMs:1500},control);
  assert.equal(calls[0],baseline);assert.equal(calls[1].primaryMaxExpanded,40);
  assert.equal(stats.assessed,1);assert.equal(stats.samples[0].workerSeed,123);assert.equal(session.scorer.request,originalGpu);
});
