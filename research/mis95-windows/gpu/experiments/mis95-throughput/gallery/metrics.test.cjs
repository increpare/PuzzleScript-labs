'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {liveSummary,fixedSummary,bootstrap}=require('./metrics.cjs');
const {rawStats}=require('./coverage-results.cjs');
function sample(ms,n=4,full=ms){
  return {firstFourMs:ms,harderTotal:n,inspection:{completeFourth:full,complete:full===null?0:n,completeTop:full===null?[]:[20],top8:n?[20]:[]},
   firstHarderByRole:{cpu:n,gpu:0},earlyHarder:[0,1,2,3].map(()=>({cpu:0,gpu:0})),
   baseEffort:10,duration:5000,replay:{checked:n},counters:{gpu_attempts:1,gpu_errors:0,cpu_assessments:2}};
}
test('count misses on both sides, zero yields and effort-filtered measurements',()=>{
  const pairs=[{stock:sample(null,0),final:sample(null,0)},{stock:sample(500),final:sample(100,5,null)},
    {stock:sample(null,1),final:sample(700)},{stock:sample(250),final:sample(null,1)},
    {stock:sample(null,0),final:sample(50)}];
  const r=liveSummary(pairs);
  assert.equal(r.n,5);assert.equal(r.both,1);assert.equal(r.stockOnly,1);assert.equal(r.finalOnly,2);assert.equal(r.neither,1);
  assert.equal(r.medianBoth,5);assert.equal(r.stock.meanMs,3150);assert.equal(r.final.meanMs,2170);
  assert.deepEqual(r.wait,{better:3,worse:1,tied:1});
  assert.equal(r.yieldRatio,14/9);
  assert.equal(liveSummary(pairs,true).both,0);
  assert.equal(liveSummary(pairs,true).medianBoth,null);
  assert.deepEqual(bootstrap([{stock:sample(200),final:sample(100)}]),{time:[2,2],grids:[1,1],fraction:[0,0]});
});
test('fixed comparison counts differing cell counts and excludes early wall cutoffs',()=>{
  const matched={match:true,checkMatch:true,arms:{stock:{ms:10,answer:{status:'solved'}},final:{ms:5}}};
  const r=fixedSummary([{f:0,fixed:[matched,matched]},{f:1,fixed:[{match:false,wall:true,checkWall:true}]}]);
  assert.equal(r.wall,1);assert.equal(r.timed,2);assert.equal(r.measuredTitles,1);assert.equal(r.speed,2);
});
test('one vote per qualifying mechanics family with fractional credit for level sizes',()=>{
  const game={ok:true,plan:1,canWin:1,levels:1,small:1,medium:1,min:36,flags:[],group:0};
  const raw=[game,game,{...game,small:0,min:320},{...game,group:1,plan:0,flags:['layers','objects']},
    {...game,group:2,canWin:0},{...game,group:3,medium:0,small:0,min:600},{ok:false,group:4}];
  const bySource=rawStats(raw);
  assert.equal(bySource.possible,4);assert.equal(bySource.fraction,.5);
  const byFamily=rawStats(raw,true);
  assert.equal(byFamily.weight,2);assert.equal(byFamily.fraction,1/3);
  assert.equal(byFamily.groups['mask width'].only,1);
  assert.equal(byFamily.guards.layers.only,0);
  assert.equal(byFamily.combinationsTested.find(t=>t.allowed.join()==='mask width,area').fraction,1);
});
