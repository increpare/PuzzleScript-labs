'use strict';
const assert=require('node:assert/strict');
const {CompletedWitnesses}=require('./completed-witnesses.cjs');
const cache=new CompletedWitnesses(2000,2);
const solved={status:'solved',validated_original:true,solution:[0,1]};
for(const r of [{status:'timeout'},{status:'unsolvable'}, {...solved,validated_original:false},
  {status:'candidate_solution',solution:[0],validation_deferred:false}])cache.observe('a',1,r);
assert.equal(cache.entries.size,0);
cache.observe('a',1,solved);solved.solution[0]=4;
assert.equal(cache.get('a',1),undefined);
assert.deepEqual(cache.get('a',2).solution,[0,1]);
const result=cache.get('a',3);result.solution.push(2);
assert.deepEqual(cache.get('a',4).solution,[0,1]);
const candidate={status:'candidate_solution',validation_deferred:true,solution:[3]};
cache.observe('b',2,candidate);assert.equal(cache.get('b',1).validated_original,false);
cache.observe('c',1,candidate);assert.equal(cache.get('a',2),undefined);
cache.observe('too-big'.repeat(1000),1,candidate);assert.equal(cache.entries.size,2);
assert.equal(cache.stats.evicted,1);
console.log('Completed paths only, private cancellation, independent path copies, eviction and byte cap passed.');
