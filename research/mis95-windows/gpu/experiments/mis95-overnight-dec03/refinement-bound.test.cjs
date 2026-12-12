'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {wasSkipped,deferredOwner}=require('./refinement-bound.cjs');

test('only an additional skip caused by the stricter bound can enter the queue',()=>{
  const solved={status:'solved',expanded:8,refined:false};
  assert(wasSkipped(solved,8,8));
  assert(!wasSkipped(solved,9,10));
  assert(!wasSkipped(solved,0,7));
  assert(!wasSkipped({...solved,refined:true},0,8));
  assert(!wasSkipped({...solved,status:'timeout'},0,8));
});

test('bounded queue backfills using the original options and alternates with fresh work',async()=>{
  let now=0,active=true;
  const stats={assessments:0,backfilled:0,raisedGate:0,postponed:0,backfillPrimaryMs:0};
  const owner=deferredOwner(10,()=>active,stats,{now:()=>now});
  const options={refineGate:3,timeMs:1000,refineTimeMs:1500};
  const boards=[{},{},{}],calls=[];
  const native=async(b,o)=>{
    calls.push(o);
    return {status:'solved',refined:o.refineGate<=8,expanded:8,validated_original:true,effort:o.refineGate<=8?5:8,primaryMs:7};
  };
  for(const [index,b] of boards.slice(0,2).entries()) {
    assert.equal(owner.take(),null);
    const r=await owner.assess(native,b,options);
    assert(r.boundPostponed);
    assert.equal(calls.at(-1).refineGate,11);
    owner.keep(b,r.limits,index,0);
  }
  assert.equal(owner.pending(),2);
  assert.equal(owner.take(),null);
  assert.equal((await owner.assess(native,boards[2],options)).effort,5);
  assert.equal(calls.at(-1),options);
  now=4000;
  assert.equal(owner.take().board,boards[0]);
  assert.equal((await owner.assess(native,boards[0],{...options,timeMs:1})).effort,5);
  assert.equal(calls.at(-1),options);
  active=false;
  assert.equal(owner.take(),null);
  assert.equal(owner.take().board,boards[1]);
  const r=await owner.assess(native,boards[1],options);
  assert(!r.boundPostponed && r.refined);
  assert.equal(owner.pending(),0);
  assert.equal(stats.backfilled,2);
});

test('resume carries one validated saved primary back to its own grid at the original gate',async()=>{
  const stats={assessments:0,backfilled:0,raisedGate:0,postponed:0,backfillPrimaryMs:0,resumed:0,reusedPrimaryMs:0};
  let active=true;
  const owner=deferredOwner(10,()=>active,stats,performance,true);
  const options={refineGate:8,timeMs:900,primaryMaxExpanded:100};
  const board={},ticket={primary:{elapsedMs:17,expanded:8},digest:'test'};
  const partial={status:'solved',expanded:8,primaryMs:17,effort:8,refined:false,validated_original:true,primaryTicket:ticket};
  const postponed=await owner.assess(async(b,o)=>{
    assert.equal(b,board);
    assert.deepEqual(o,{...options,refineGate:11,captureFrom:8});
    return partial;
  },board,options);
  assert(postponed.boundPostponed);
  owner.keep(board,postponed.limits,0,0,postponed.primaryTicket);
  active=false;
  assert.equal(owner.take().board,board);
  const complete=await owner.assess(async(b,o)=>{
    assert.equal(b,board);
    assert.deepEqual(o,{...options,savedPrimary:ticket});
    return {...partial,effort:5,refined:true,resumedPrimary:true};
  },board,{refineGate:0,timeMs:1});
  assert.equal(complete.effort,5);
  assert.equal(stats.resumed,1);
  assert.equal(stats.reusedPrimaryMs,17);
  assert.equal(stats.backfillPrimaryMs,0);
  assert.equal(owner.pending(),0);
});
