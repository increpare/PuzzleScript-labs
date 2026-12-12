'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const {fs,path,root,work,read,verifyBenchmarkHost,verifyStudyOwner}=require('./paths.cjs');

function check(directory,rateLimited=false){
  const {GpuShare}=require(path.join(directory,'gpu-share.cjs'));
  function add(share,prefix,now,role='cpu',count=8,nativeCalls=128){
    if(rateLimited)share.nativeCalls+=nativeCalls;
    for(let i=0;i<count;i++)share.observe(prefix+i,role,true,now+i);
  }
  if(rateLimited){
    const slow=new GpuShare(0),fast=new GpuShare(0),late=new GpuShare(0);
    add(slow,'slow',10,'cpu',8,63);add(fast,'fast',10,'cpu',8,64);
    assert(!slow.paused(1000));assert.equal(slow.lowRateWindows,1);
    assert(fast.paused(1000));assert.equal(fast.fastWindows,1);
    add(fast,'next',1010,'cpu',8,50);assert(!fast.paused(2000));assert.equal(fast.earlyResumes,1);
    add(late,'late',10,'cpu',8,64);assert(!late.paused(1100),'Rate uses the entire elapsed observation window');
  }
  const sustained=new GpuShare(0);
  for(let t=0;t<11000;t+=1000){
    add(sustained,'window'+t+'/',t+50);
    assert.equal(sustained.paused(t+1000),t<10000);
  }
  assert.equal(sustained.reductions,1);
  assert.equal(sustained.renewals,9);
  assert.equal(sustained.fullPauses,1);
  const repeats=new GpuShare(0);
  add(repeats,'same',20);assert(repeats.paused(1000));
  add(repeats,'same',1100);assert.equal(repeats.cpu,0);
  assert(repeats.allows(1,2000));assert.equal(repeats.earlyResumes,1);
  const balanced=new GpuShare(0);
  add(balanced,'c',20);add(balanced,'g',60,'gpu',2);
  assert(!balanced.paused(1000));
  const bounded=new GpuShare(0);
  add(bounded,'board',10,'cpu',200);assert.equal(bounded.seen.size,128);
  const large=new GpuShare(0);
  add(large,'x'.repeat(20000),10);assert(large.seen.size<8 && !large.paused(1000));

  // Exercise the shipped preview's actual pump with the clock stopped. No CPU
  // completion or candidate arrives between the start of the pause and wake.
  const file=path.join(directory,'live-generation.cjs'), realRequire=createRequire(file);
  const pending=new Set();
  let now=1000,wakes=0;
  const context={module:{exports:{}},require(name){
    if(name==='node:perf_hooks')return {performance:{now:()=>now}};
    if(name==='./gpu-generation.cjs')return {GpuGeneration:class {}};
    return realRequire(name);
  },setTimeout(fn,delay){const timer={fn,delay,unref(){}};pending.add(timer);return timer;},
    clearTimeout(timer){pending.delete(timer);}};
  vm.runInNewContext(fs.readFileSync(file,'utf8'),context);
  const live=Object.create(context.module.exports.LiveGeneration.prototype);
  const share=new GpuShare(0);add(share,'before',10);
  const job={gpuShare:share,baseline:true};
  Object.assign(live,{closed:false,gpuAvailable:true,useGpu:true,jobs:[job],contexts:{cpu:[],gpu:[{job,busy:true}]},
    active:{cpu:new Set(),gpu:new Set()},cursor:{cpu:0,gpu:0},entries:new Map(),stopped:()=>false});
  live.kick=()=>{wakes++;live.pump();};
  live.pump();live.pump();assert.equal(pending.size,1);
  const [wake]=pending;assert.equal(wake.delay,1000);
  now+=wake.delay;pending.delete(wake);wake.fn();
  assert.equal(wakes,1);assert.equal(share.earlyResumes,1);assert(share.allows(512,now));assert.equal(pending.size,0);
  add(share,'fresh',2010);now=3000;live.pump();assert.equal(pending.size,1);
  live.rebalance();assert.equal(pending.size,0);assert.equal(live.gpuRecheck,null);
  return {sustainedRenewals:sustained.renewals,forcedGpuProbes:sustained.fullPauses,repeatOnlyResumes:repeats.earlyResumes,
    noEventWakeups:wakes,remainingTimers:pending.size,maximumRetainedKeys:bounded.seen.size,rateLimited};
}
module.exports={check};
if(require.main===module){
  const hardware=verifyBenchmarkHost();verifyStudyOwner();
  assert.equal(read(path.join(work,'night-supervisor.json')).pid,process.ppid);
  const rateLimited=process.argv[2]==='--native-rate';
  assert(!process.argv[2] || rateLimited);
  const directory=path.join(root,'build',rateLimited?'mis95-rate-pause':'mis95-renewable-pause','win-unpacked/resources/app/backend/mis');
  const checks=check(directory,rateLimited);
  const file=path.join(work,rateLimited?'rate-contract.json':'renewal-contract.json');
  fs.writeFileSync(file+'.tmp',JSON.stringify({passed:true,hardware,checks},null,2));fs.renameSync(file+'.tmp',file);
  console.log(checks);
}
