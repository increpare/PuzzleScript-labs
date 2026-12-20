'use strict';
const {separation}=require('./signature.cjs');

// The previous graph cannot contain a larger clique than best. Every new
// improvement must therefore contain the latest arrival. Try every compatible
// subset of its earlier neighbours, checking expensive edges only on demand.
class Graph {
  constructor(diff,cross){
    this.diff=diff;this.cross=cross;
    this.rows=[];this.links=[];this.proved=new Set();this.best=[];
    this.stats={inputAndEventEdges:0,crossPairs:0,substitutions:0};
  }
  find(next,need){
    if(need===0)return [];
    for(let i=0;i<=next.length-need;i++){
      const index=next[i];
      const rest=this.find(next.slice(i+1).filter(j=>this.links[j].has(index)),need-1);
      if(rest)return [index,...rest];
    }
    return null;
  }
  async add(row){
    const n=this.rows.length,edges=new Set();
    for(let i=0;i<n;i++){
      const prev=this.rows[i];
      if(this.diff(row.board,prev.board)&&separation(row,prev).apart)edges.add(i);
    }
    this.stats.inputAndEventEdges+=edges.size;
    this.rows.push(row);this.links.push(edges);
    for(;;){
      const picks=this.find([...edges],this.best.length);
      if(!picks)return false;
      picks.push(n);
      let compatible=true;
      outer:for(let i=1;i<picks.length;i++)for(let j=0;j<i;j++){
        const a=picks[i],b=picks[j],key=a+'/'+b;
        if(!this.proved.has(key)){
          this.stats.crossPairs++;
          if(await this.cross(this.rows[a],this.rows[b])){
            this.links[a].delete(b);
            this.stats.substitutions++;
            compatible=false;
            break outer;
          }
          this.proved.add(key);
        }
      }
      if(compatible){this.best=picks;return true;}
    }
  }
}

function packed(b){return {w:b.w,h:b.h,cells:Array.from(b.cells)};}

function collect(live,rules,modes,effort,policy){
  const {core,model,engineClient,prepared}=live;
  const request=fields=>engineClient.request({revision:prepared.revision,...fields});
  const diff=(a,b)=>core.boardDiffCount(a,b,model.stride)>=Math.max(2,Math.ceil(a.w*a.h*.02));
  const graph=new Graph(diff,(a,b)=>request({op:'diversity_cross',
    a:packed(a.board),sa:a.solution,b:packed(b.board),sb:b.solution}));
  let stopped=false,error=null,busy=false,done=null;
  const queue=[],seen=new Set(),paths=new Map();
  const stats={scanned:0,duplicates:0,repeatPath:0,untracked:0,dropped:0,profiled:0,ms:0};
  async function pump(){
    if(busy)return;
    busy=true;
    try{
      while(!stopped&&!done&&queue.length){
        const row=queue.shift(),start=performance.now();
        const trace=await request({op:'diversity_signature',board:packed(row.board),solution:row.solution,modes});
        if(stopped)return;
        if(!trace||!trace.tokens.length){stats.untracked++;continue;}
        stats.profiled++;
        Object.assign(row,trace);
        const improved=await graph.add(row);
        if(stopped)return;
        stats.ms+=performance.now()-start;
        if(policy)policy.reward(row,improved);
        if(graph.best.length===4){done=performance.now();policy?.finish();}
      }
    }catch(e){if(!stopped)error=e;}
    finally{busy=false;}
  }
  function offer(c,{board,result:r}){
    if(done||stopped||error||!r.validated_original||r.effort<=effort||!r.refined||r.bfsDeferred)return;
    if(!rules.locate(board))return;
    if(!r.solution?.length||r.solution.length>256||board.cells.length*(1+r.solution.length)>524288||model.usesRandom){
      stats.untracked++;return;
    }
    stats.scanned++;
    if(queue.length>=48||seen.size>=128){stats.dropped++;return;}
    const key=core.cellsKey(board.cells),path=r.solution.join(',');
    if(seen.has(key)){stats.duplicates++;return;}
    // Identical inputs can never pass the mutual substitution test. Retain
    // a few different boards per string to allow different compatible sets.
    if((paths.get(path)||0)>=3){stats.repeatPath++;return;}
    seen.add(key);paths.set(path,(paths.get(path)||0)+1);
    queue.push({board,solution:r.solution,effort:r.effort,role:c.role,lane:c.lane,
      origin:c.guided?.lastOrigin,arrival:performance.now()});
    void pump();
  }
  let final;
  function stop(){
    stopped=true;
    if(error)throw error;
    final={done,stats:{...stats,...graph.stats,queued:queue.length},best:graph.best.map(i=>graph.rows[i]),
      policy:policy?.snapshot()};
    queue.length=0;
  }
  function result(start,duration){
    const {done,best,stats,policy}=final;
    const time=done!==null&&done<=start+duration?done-start:null;
    return {time,stats,policy,examples:best.map(({touch,mechanic,arrival,board,...r})=>
      ({...r,ms:arrival-start,board:packed(board)})),late:done!==null&&time===null};
  }
  return {offer,stop,result};
}
module.exports={Graph,collect};
