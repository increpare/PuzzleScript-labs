'use strict';
// Completed GPU paths can seed a fresh MIS assessment on any editor worker
// for the same compiled game, revision, dimensions, and complete board.
// Each worker retains ownership of its in-flight and cancellable searches.
class CompletedWitnesses {
  constructor(limit=8*1024*1024,capacity=2048){
    this.limit=limit;this.capacity=capacity;this.entries=new Map();this.bytes=0;
    this.stats={hits:0,stored:0,evicted:0};
  }
  get(key,version){
    const entry=this.entries.get(key);
    if(!entry||entry.version===version)return;
    this.entries.delete(key);this.entries.set(key,entry);this.stats.hits++;
    return {...entry.path,solution:entry.path.solution.slice(),discovery_cache:true};
  }
  observe(key,version,result){
    if(this.entries.has(key)||!Array.isArray(result.solution))return;
    if(!(result.status==='candidate_solution' && result.validation_deferred === true ||
         result.status==='solved' && result.validated_original === true))return;
    const path={status:result.status,solution:result.solution.slice(),validated_original:!!result.validated_original,
      validation_deferred:!!result.validation_deferred,difficulty_score:false,shortest_path_guaranteed:false,ms:0};
    const bytes=key.length*2+path.solution.length*8+384;
    if(bytes>this.limit)return;
    this.entries.set(key,{version,path,bytes});this.bytes+=bytes;this.stats.stored++;
    while(this.entries.size>this.capacity||this.bytes>this.limit){
      const first=this.entries.keys().next().value;
      this.bytes-=this.entries.get(first).bytes;this.entries.delete(first);this.stats.evicted++;
    }
  }
}
module.exports={CompletedWitnesses};
