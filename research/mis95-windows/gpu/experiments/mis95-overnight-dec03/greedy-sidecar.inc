 async finishGreedy(job,board,context,key,partial,timeout,deterministic){
  const cap=partial.deferredGreedyCap;if(cap===undefined)return true;
  assert(partial.validated_original && !('greedy' in partial.lanes));
  const stats=this.greedyStats,signal=this.signalFor(job);
  const admit=(broker,run)=>broker.submit({base:job.msg.id,context,covered:()=>job.top.length>0,signal,deadline:this.deadline,bytes:board.cells.length*4+512,run});
  let response;
  if(cap>=1 && cap<=1000000 && this.greedyReady){
   stats.attempts++;
   response=await admit(this.gpuAdmission,()=>this.greedy.score(board,{maxExpanded:cap,timeoutMs:timeout,signal,validate:false})
    .catch(e=>({status:'unknown',reason:'gpu_error',detail:e.message})));
  }
  if(this.stopped(job)||response?.cancelled)return false;
  let count;
  if(response?.status==='solved'){count=response.expanded;stats.solved++;}
  else if(response?.gpu?.gpu_receipts && ['work_limit','exhausted'].includes(response.reason)){stats.bounded++;}
  else{
   stats.fallbacks++;
   const native=await admit(this.broker,()=>this.requestScore('solve',board,{strategy:'greedy',misCostEstimate:true,
    maxExpanded:cap,timeMs:timeout,deterministic},{signal,deadline:this.deadline}));
   if(this.stopped(job)||native.cancelled)return false;
   assert(['solved','timeout','unsolvable'].includes(native.status),'MIS greedy fallback failed');
   if(native.status==='solved')count=native.expanded;
  }
  if(count!==undefined){partial.lanes.greedy=count;partial.effort=Math.max(1,Math.min(...Object.values(partial.lanes)));}
  partial.greedy_evidence={status:response?.gpu?.status,cap,expanded:response?.gpu?.expanded,solution:response?.solution,receipts:response?.gpu?.gpu_receipts||0};
  delete partial.deferredGreedyCap;return true;
 }

