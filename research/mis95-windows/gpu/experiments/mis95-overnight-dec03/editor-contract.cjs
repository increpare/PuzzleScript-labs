'use strict';
const assert=require('node:assert/strict');
const {path,root,product}=require('./paths.cjs');
const {renderer}=require('./editor-trials.cjs');
const packages=[path.join(product,'release/mis/win-unpacked'),...['mis95-editor','mis95-editor-stock','mis95-editor-streams','mis95-presets-seed-control','mis95-gpu-share'].map(p=>path.join(root,'build',p,'win-unpacked'))];
(async()=>{
  for(const [i,pkg] of packages.entries())for(const elite of i>=1&&i<=3?[false,true]:[false]){
    const resources=path.join(pkg,'resources/app');
    let serial=0;
    const errors=[], assignments=[], events=[],live={model:{},ruleQuantity:{},analysis:{sessionCertificate:(m,p,b,o)=>({repeated:!!o.repeated})},
      core:{derivePresets:()=>['a','b'].map(id=>({id,label:id,text:id})),parseTransform:()=>({errors:[],statements:[{}]}),
        countObjects:()=>0,boardDiffCount:()=>1,cellsKey:cells=>String(cells),cloneBoard:b=>b}};
    const host={open:async()=>({available:true,handle:'worker-'+(++serial)}),closeView:async()=>{},
      command:async({handle,message})=>{for(const job of message.jobs){assignments.push({handle,job});assert.equal(job.keep,8);assert.equal(job.baseEffort,3);assert.equal(job.frozen.length,4);assert.equal(job.transforms.length,2);assert.equal(job.adaptive,undefined);}return {fallbackJobs:[]};}};
    const ui=renderer(resources,live,host,'test',{elite},events,errors,{base:{w:2,h:2,cells:[0,1,1,0]}},{index:0,effort:3},0xfffffff0);
    ui.start();await new Promise(r=>setImmediate(r));await ui.drain();
    assert.equal(ui.audit().owners,8);assert.equal(ui.audit().preset,'auto');assert.equal(ui.audit().certificateRepeated,elite);
    const deliver = ({handle,job}) => ui.dispatch({handle,message:{
      type:'candidate',jobId:job.jobId,revision:job.revision,generationEpoch:job.generationEpoch,
      board:{w:2,h:2,cells:[1,0,1,0]},result:{status:'solved',effort:5},role:'cpu',
    }});
    const old = assignments[0];
    deliver(old);assert.equal(events.length,1);
    ui.stop();await ui.drain();deliver(old);assert.equal(events.length,1);
    ui.start();await ui.drain();deliver(old);assert.equal(events.length,1);
    deliver(assignments.at(-1));assert.equal(events.length,2);
    ui.stop();await ui.drain();ui.pool.destroy();assert.deepEqual(errors,[]);
  }
  for(const replicas of [1,2,4,8])for(const base of [0,0x80000000,0xffffffff]){
    const seeds=new Set();for(let s=0;s<replicas;s++)for(let i=1;i<=Math.floor(512/replicas);i++)
      seeds.add((base+s*7919+Math.imul(i,0x9e3779b9)+0x85ebca6b)>>>0);
    assert.equal(seeds.size,512);
  }
  console.log('Packaged Generate handler, preload, worker bridge and eight-worker pool passed on all previews. Independent seeds passed across wraparound.');
})().catch(err=>{console.error(err);process.exitCode=1;});
