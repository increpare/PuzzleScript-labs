'use strict';

// Each instance belongs to one compiled game. An assessment is independent
// of the renderer replica once the original board and all scorer inputs agree.
class CompletedAssessments {
  constructor(limitBytes=8*1024*1024, limitEntries=2048) {
    this.limitBytes=limitBytes;
    this.limitEntries=limitEntries;
    this.entries=new Map();
    this.stats={requests:0,hits:0,saved:0,evicted:0,retainedBytes:0};
  }

  key(job,board,options,core) {
    const cells=board.cells instanceof Int32Array?board.cells:Int32Array.from(board.cells);
    return JSON.stringify([job.originalId,job.msg.revision,board.w,board.h,core.cellsKey(cells),
      Object.entries(options).sort(([a],[b])=>a.localeCompare(b))]);
  }

  lookup(key,owner) {
    this.stats.requests++;
    const entry=this.entries.get(key);
    if (!entry || entry.owner===owner) return null;
    this.stats.hits++;
    const result=JSON.parse(entry.value);
    result.assessment_reused=true;
    return result;
  }

  remember(key,owner,result) {
    if (result.status!=='solved' || !result.validated_original || !result.refined || result.bfsDeferred ||
        !Array.isArray(result.solution) || result.cancelled ||
        !['portfolio','greedy','astar','bfs'].every(lane=>Number.isSafeInteger(result.lanes?.[lane]) && result.lanes[lane]>=0)) return;
    const value=JSON.stringify(result);
    const bytes=2*(key.length+value.length)+128;
    if (bytes>this.limitBytes) return;
    const prior=this.entries.get(key);
    if (prior) {
      this.stats.retainedBytes-=prior.bytes;
      this.entries.delete(key);
    }
    this.entries.set(key,{owner,value,bytes});
    this.stats.retainedBytes+=bytes;
    this.stats.saved++;
    while (this.entries.size>this.limitEntries || this.stats.retainedBytes>this.limitBytes) {
      const oldest=this.entries.keys().next().value;
      this.stats.retainedBytes-=this.entries.get(oldest).bytes;
      this.entries.delete(oldest);
      this.stats.evicted++;
    }
  }
}

module.exports={CompletedAssessments};
