'use strict';
// Isolated discovery-policy experiment. The authored transforms, protected CPU
// producers, score formula and final original-game check stay in the parent.
const assert=require('node:assert/strict'),{performance}=require('node:perf_hooks'),{GenerationSession}=require('./generation-session.cjs');
class RetryGeneration extends GenerationSession {
 constructor(options){super(options);this.discoveryHistory=new Map();this.historyBytes=0;this.initialDiscovery=options.initialDiscovery||512;this.maxDiscovery=options.maxDiscovery||2048;assert(this.initialDiscovery>0&&this.maxDiscovery>=this.initialDiscovery&&this.maxDiscovery<=1000000);Object.assign(this.stats,{retry_searches:0,cached_assessments:0,cached_discoveries:0,cached_exhausted:0,history_evictions:0});}
 history(key){let e=this.discoveryHistory.get(key);if(!e){e={key,cap:0,witness:false,status:null,result:null,options:null,flight:null,users:0,bytes:key.length*2+128};this.discoveryHistory.set(key,e);this.historyBytes+=e.bytes;}else{this.discoveryHistory.delete(key);this.discoveryHistory.set(key,e);}return e;}
 trim(){for(const [key,e]of this.discoveryHistory){if(this.discoveryHistory.size<=8192&&this.historyBytes<=64*1024*1024)break;if(e.flight||e.users)continue;this.discoveryHistory.delete(key);this.historyBytes-=e.bytes;this.stats.history_evictions++;}}
 auxiliary(job,raw,options){const board={w:raw.w,h:raw.h,cells:Array.from(raw.cells)},boardKey=this.key(job,board),optionKey=JSON.stringify(options),key=boardKey+'\0'+optionKey;
  if(this.pending.has(key)){this.stats.duplicate_requests++;return this.pending.get(key);}
  const e=this.history(boardKey);if(e.options===optionKey&&e.result){this.stats.cached_assessments++;return Promise.resolve(JSON.parse(e.result));}
  if(this.pending.size>=512)return Promise.resolve({status:'timeout',expanded:0,reason:'admission_capacity',admission_deferred:true});
  e.users++;const task=(async()=>{if(!e.witness){
    if(e.status==='exhausted'){this.stats.cached_exhausted++;return {status:'timeout',expanded:0,reason:'cached_gpu_exhaustion',bounded_unknown:true};}
    if(!e.flight){const prior=e.cap;e.cap=prior?Math.min(this.maxDiscovery,prior*2):this.initialDiscovery;if(prior)this.stats.retry_searches++;this.stats.gpu_attempts++;
     const start=performance.now();e.flight=(async()=>this.assistant.assist(board,{timeoutMs:Math.max(1,Math.min(60000,Math.ceil(this.deadline-start))),maxExpanded:e.cap,signal:this.signalFor(job),deferValidation:true}))().then(r=>{this.stats.gpu_request_ms+=performance.now()-start;e.status=r.gpu?.status||r.reason;e.witness=r.status==='candidate_solution'||r.status==='solved';if(e.witness){assert(r.status==='solved'?r.validated_original:r.validation_deferred&&!r.validated_original);this.stats.gpu_witnesses++;}this.onEvaluation?.({role:'gpu',jobId:job.msg.id,board,result:r,observed_ms:performance.now()-this.began});return r;}).catch(()=>{e.cap=prior;this.stats.gpu_errors++;return null;}).finally(()=>{e.flight=null;});
    }else this.stats.duplicate_requests++;
    await e.flight;if(this.stopped(job)||!e.witness)return {status:'timeout',expanded:0,reason:e.status||'gpu_unknown',bounded_unknown:true};
   }else this.stats.cached_discoveries++;
   const start=performance.now();this.stats.aux_assessments++;const result=await this.scorer.request('assess',board,options,{signal:this.signalFor(job),deadline:this.deadline});this.stats.aux_assess_ms+=performance.now()-start;
   if(result.status==='solved'){assert(result.validated_original);this.stats.aux_solved++;result.discovery='cuda';}
   if(!this.stopped(job)&&['solved','unsolvable'].includes(result.status)){
    const json=JSON.stringify(result),bytes=e.key.length*2+optionKey.length*2+json.length*2+128;
    if(bytes<=64*1024*1024){this.historyBytes+=bytes-e.bytes;e.bytes=bytes;e.options=optionKey;e.result=json;}
   }return result;
  })().finally(()=>{e.users--;this.pending.delete(key);this.trim();});
  this.pending.set(key,task);this.stats.peak_retained=Math.max(this.stats.peak_retained,this.pending.size);return task;
 }
}
module.exports={RetryGeneration};
