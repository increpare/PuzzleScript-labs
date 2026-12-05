'use strict';
const {performance}=require('node:perf_hooks');

// Decide how many native workers should generate mutations while the GPU searches.
// Counters affect scheduling only. All candidates still follow the normal scorer.
class ProducerPolicy {
 constructor(mode,now=()=>performance.now()){
  this.mode=mode;this.now=now;this.last=now();this.start=this.last;
  this.cpuMs=0;this.scoreMs=0;this.backlogMs=0;this.cpuReward=0;this.gpuReward=0;
  this.seen=new Set();this.reverseLoans=0;this.stats={checks:0,changes:0,reverse:0,targets:{}};
 }
 observe(row,baseline){
  if(this.mode!=='yield'||this.seen.has(row.key))return;
  this.seen.add(row.key);
  if(this.seen.size>2048)this.seen.delete(this.seen.values().next().value);
  if(!(baseline>0))return;
  const ratio=row.result.effort/baseline;
  if(ratio<1)return;
  const quality=1+Math.min(3,Math.log2(ratio));
  if(row.role==='cpu')this.cpuReward+=quality;
  if(row.role==='gpu')this.gpuReward+=quality;
 }
 update(live){
  if(!live.jobs?.length||!live.gpuAvailable||!live.scorer)return;
  const now=this.now(),dt=now-this.last;if(dt<20)return;
  this.last=now;
  const active=pool=>pool.slots.reduce((n,s)=>n+Number(s.busy),0);
  const loans=live.scoreLoans.active;
  this.cpuMs+=dt*Math.max(0,active(live.pool)-loans+this.reverseLoans);
  this.scoreMs+=dt*Math.max(0,active(live.scorer)+loans-this.reverseLoans);
  if(live.broker.queue.length||live.scorer.queue.length)this.backlogMs+=dt;
  const period=now-this.start;if(period<400)return;
  const total=live.workers+live.scoreWorkers;
  const floor=Math.min(live.jobs.length,live.workers),ceiling=total-1;
  let next=Math.max(floor,Math.min(ceiling,live.nativeProducers));
  const scoreUse=this.scoreMs/period,backlog=this.backlogMs/period;
  const freeForScoring=total-next;
  if(backlog<0.15 && scoreUse<freeForScoring-0.7)next++;
  else if(backlog>0.25 && scoreUse>freeForScoring-1){
   const measured=this.cpuReward>0&&this.cpuMs>20&&this.scoreMs>20;
   // At saturation, retain a producer when it is finding more strong boards
   // per occupied CPU second than GPU discovery plus its CPU scoring.
   if(this.mode==='yield' && measured && this.cpuReward/this.cpuMs>1.3*this.gpuReward/this.scoreMs)next++;
   else next--;
  }
  next=Math.max(floor,Math.min(ceiling,next));
  this.stats.checks++;this.stats.targets[next]=(this.stats.targets[next]||0)+1;
  this.start=now;this.cpuMs=this.scoreMs=this.backlogMs=this.cpuReward=this.gpuReward=0;
  if(next!==live.nativeProducers){live.nativeProducers=next;this.stats.changes++;live.rebalance();}
 }
 producerPool(live){
  if(live.nativeProducers<=live.workers || !live.scorer || this.reverseLoans>=live.scoreWorkers-1 ||
     live.broker.queue.length||live.scorer.queue.length||live.pool.slots.some(s=>!s.busy)||
     live.scorer.slots.every(s=>s.busy))return live.pool;
  return live.scorer;
 }
}
module.exports={ProducerPolicy};

