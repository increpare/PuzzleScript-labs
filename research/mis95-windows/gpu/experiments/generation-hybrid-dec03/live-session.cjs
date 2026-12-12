'use strict';
const {path,host}=require('./paths.cjs');
const {LiveGeneration}=require(path.join(host,'live-generation.cjs'));
const {loadAsyncGenerator}=require(path.join(host,'../tools/async-mis-generator.cjs'));
class ExperimentLive extends LiveGeneration {
 constructor(options){super(options);this.loan=options.loan;this.share=options.share;this.nativeReplicas=options.nativeReplicas;this.loaned=0;this.peakLoans=0;this.loans=0;this.donations=0;}
 async initialize(source){
  const r=await super.initialize(source);
  if(this.useGpu){const ready=await this.gpuReady;if(!ready.available)throw Error(ready.reason);await this.exactReady;if(!this.exactAvailable)throw Error(this.lastGpuError);}
  if(this.loan){const dedicated=this.scorer.request.bind(this.scorer);
   this.scorer.request=(...args)=>{
    if(this.loaned>=this.allowance() || this.pool.queue.length || this.scorer.slots.some(s=>!s.busy) || this.pool.slots.every(s=>s.busy))return dedicated(...args);
    this.loans++;this.loaned++;this.peakLoans=Math.max(this.peakLoans,this.loaned);
    return this.pool.request(...args).finally(()=>{this.loaned--;});
   };
  }
  if(this.share){
   const original=this.adapted.generator.create,sets=new WeakMap(),session=this;
   this.adapted.generator.create=function(options){
    const job=session.entries.get(options.id);
    if(!job || options.seed===(job.msg.seed>>>0) || options.parents!=='elite')return original(options);
    if(!sets.has(job)){
     let attempted=0,used=0;
     const core={...session.core,runTransform(model,program,parent,frozen,rng){
      if(++attempted%8===0 && job.top.length){
       const donor=job.top[used++%job.top.length];if(!donor.result.validated_original)throw Error('Unvalidated parent');
       const board=donor.board;parent={w:board.w,h:board.h,cells:Int32Array.from(board.cells)};session.donations++;
      }
      return session.core.runTransform(model,program,parent,frozen,rng);
     }};
     sets.set(job,loadAsyncGenerator(path.join(session.engine,'src/js/mis/mis_generator.js'),core,performance,{boundedDiscovery:true}).generator);
    }
    return sets.get(job).create(options);
   };
  }
  return r;
 }
 allowance(){return this.entries.size?Math.max(0,this.workers-this.entries.size):0;}
 rebalance(){
  super.rebalance();
  if(this.nativeReplicas && this.jobs.length){
   this.jobs.forEach((job,index)=>{
    const wanted=Math.max(1,Math.floor(this.workers/this.jobs.length)+Number(index<this.workers%this.jobs.length));
    while(job.contexts.length<wanted){
     const i=job.contexts.length;
     job.contexts.push({...job.contexts[0],seed:this.core.hashString('native-replica/'+job.msg.seed+'/'+i),index:i,steps:0,busy:false,gen:null});
    }
    this.contexts.cpu.push(...job.contexts.slice(1,wanted));
   });
  }
  if(this.loan){this.broker.slots=this.scoreWorkers+this.allowance();this.broker.pump();}
 }
}
module.exports={ExperimentLive};
