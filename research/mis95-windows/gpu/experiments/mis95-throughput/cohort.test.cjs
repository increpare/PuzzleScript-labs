'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {joinCohort,resizeCohorts,candidateOptions,rotated}=require('./cohort.cjs');

function replica(session, seed,override={}){
  const base={w:2,h:2,cells:new Int32Array([1,2,1,1])};
  const msg={id:'owner'+seed,jobId:'level',seed,revision:1,generationEpoch:seed,base,...override};
  const job={msg,base,controller:new AbortController(),programs:[1,2,3]};
  joinCohort(session,job);
  resizeCohorts(session);
  return job;
}
test('exact grid checks are separate for CPU and discovery, shared across slots and bounded',()=>{
  const session={},a=replica(session,1),b=replica(session,2);
  assert.equal(a.group,b.group);
  const {cpu,gpu}=a.group;
  cpu.resize(2); cpu.add('a');cpu.add('b');
  assert(b.group.cpu.has('a') && !gpu.has('a'));
  cpu.add('c');assert(!cpu.has('a') && cpu.has('b'));
  a.controller.abort();assert(!b.group.controller.signal.aborted);
  b.controller.abort();assert(b.group.controller.signal.aborted);
  assert.equal(session.cohorts.size,0);
  assert(!replica(session,3).group.cpu.has('b'));
});
test('revisions, locks, different levels, typed IDs and explicit shards are isolated',()=>{
  const s={},a=replica(s,0);
  for(const override of [{revision:2},{jobId:0},{jobId:'0'},{frozen:[1,0,0,0]},{transform:'new'}])
    assert.notEqual(replica(s,1,override).group,a.group);
  assert.equal(s.cohorts.size,6);
  for(const opts of [{workClock:true},{pipeline:'legacy'},{shardCount:2}]) assert(!replica(s,2,opts).group);
});
test('state limits are for scouts only, preserve explicit caps, and leave refinement alone',()=>{
  const s={},a=replica(s,0),b=replica(s,1);
  a.group.primary=240;
  const opts={timeMs:500,refineGate:11,refineTimeMs:1500};
  assert.equal(candidateOptions(a,opts),opts);
  assert.deepEqual(candidateOptions(b,opts),{...opts,primaryMaxExpanded:720});
  const explicit={...opts,primaryMaxExpanded:15};
  assert.equal(candidateOptions(b,explicit),explicit);
  assert.deepEqual(rotated({job:b,role:'gpu',index:1}),[3,1,2]);
  assert.deepEqual(b.programs,[1,2,3]);
  a.controller.abort();assert.equal(candidateOptions(b,opts),opts);
});
