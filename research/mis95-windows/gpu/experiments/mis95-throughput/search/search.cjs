'use strict';
// A cohort belongs to one game revision, starting board, lock mask and
// transform set. Never transfer candidates or statistics across cohorts.
function createSearch(session,c,baseline,mode){
  const {job,role}=c,{base,msg,group,programs}=job;
  const effort=baseline.baseEffort,n=base.w*base.h;
  if(!group||!msg.transforms?.length||msg.parents==='elite'||msg.goals?.need?.length||
    msg.goals?.ban?.length||msg.shardCount>1||msg.adaptive||!effort||n>2048)return;
  const {model,core}=session,{stride}=model;
  const costly=mode.focus?effort>=64||n>=160:effort>=32||n>=100;
  const target=Math.max(2,Math.ceil(n*.02));
  const population=mode.breed;
  if(!costly&&(mode.focus||!population))return;
  const shared=group.search??={pool:[],quality:new Map(),stats:{trace:0,traceError:0,samples:0,
    selected:0,composed:0,children:0,childWins:0,childHard:0,baseHard:0,
    scouts:0,stalls:0,promotions:0,promotedHard:0,replays:0,keptRoute:0}};
  const {stats,pool,quality}=shared;
  if(mode.focus){
    shared.hits??=[];
    shared.targeted=true;
    stats.protected??=0;
  }
  const solution=baseline.result?.solution;
  if(costly&&mode.path&&!shared.started&&solution?.length&&solution.length<=256&&
     (solution.length+1)*base.cells.length<=524288&&!model.usesRandom){
    shared.started=true;
    // The first draws proceed while the original engine verifies and traces.
    session.engineClient.request({op:'search_route',revision:session.prepared.revision,
      board:{w:base.w,h:base.h,cells:Array.from(base.cells)},solution}).then(route=>{
      if(!route||group.controller.signal.aborted)return;
      shared.route=route;stats.trace++;stats.steps=route.steps;stats.lines=route.lines;
      if(mode.focus){
        shared.protected=Uint8Array.from(route.heat,(h,i)=>Number(!!h||!!msg.frozen?.[i]));
      }
      stats.active=route.heat.reduce((k,v)=>k+Number(v>0),0);
    }).catch(()=>{stats.traceError++;});
  }
  const support=programs.filter(p=>/^(walls-|mover-|add-|remove-|move$|detour$|retreat$)/.test(p.id));
  const secondary=support.length?support:programs;
  function compare(board,route){
    let touches=0,dist=0,traffic=0;
    for(let i=0;i<n;i++){
      for(let j=0;j<stride;j++){
        const k=i*stride+j;
        const bits=board.cells[k]^base.cells[k];
        if(!bits)continue;
        if(route){
          if(route.heat[i])touches+=Math.min(3,route.heat[i]);
          const id=32*j+31-Math.clz32(bits&-bits);
          if(route.actors[id])traffic++;
        }
        dist++;break;
      }
    }
    return {touches,traffic,dist};
  }
  // Score changes near the known route and disperse edits on large boards.
  // An untouched route is still useful for finding solvable descendants.
  let child=false,current,origin;
  function draw(program,parent,frozen,rng,seen,id){
    child=false;current=null;origin=id;
    const route=shared.route;
    if(population&&pool.length&&rng()<(mode.focus ? .47 : costly ? .52 : .28)){
      parent=pool[Math.floor(rng()*pool.length)].board;
      child=true;stats.children++;
    }
    if(mode.focus&&route&&/^(add-|remove-|walls-|mover-)/.test(id)&&rng()<.65){
      const locks=rng()<.72?shared.protected:frozen;
      if(locks===shared.protected)stats.protected++;
      let candidate=core.runTransform(model,program,parent,locks,rng);
      if(target>=3){
        for(let i=0;i<5;i++){
          if(core.boardDiffCount(base,candidate,stride)>=target)break;
          const b=core.runTransform(model,program,candidate,locks,rng);
          if(core.boardsEqual(b,candidate))break;
          candidate=b;
        }
      }
      if(!seen.has(core.cellsKey(candidate.cells))&&!core.boardsEqual(candidate,parent)){
        current=compare(candidate,route);stats.selected++;
        return candidate;
      }
    }
    if(!costly||!mode.path||(!route&&target<=2)||rng()<(mode.focus ? .54 : .28))
      return core.runTransform(model,program,parent,frozen,rng);
    const disrupt=!child&&rng()<.60;
    let best=-Infinity,choice;
    for(let trial=0;trial<3;trial++){
      let board=core.runTransform(model,program,parent,frozen,rng);
      stats.samples++;
      let info=compare(board,route);
      if(!mode.focus&&info.dist>0&&target>2&&info.dist<target&&rng()<.76){
        // Compose existing Auto programs under the repeated-use certificate.
        for(let k=0;k<Math.min(6,target)&&info.dist<target;k++){
          const extra=secondary[Math.floor(rng()*secondary.length)];
          const next=core.runTransform(model,extra.program,board,frozen,rng);
          const changed=compare(next,route);
          if(changed.dist>info.dist){board=next;info=changed;}
        }
        stats.composed++;
      }
      const repeat=!info.dist||seen.has(core.cellsKey(board.cells));
      const activity=Math.min(3,info.touches)+Math.min(2,info.traffic)*.7;
      const score=(repeat?-1000:0)+Math.min(1,info.dist/target)*4+(disrupt?activity:-activity)+rng()*.3;
      if(score>best){best=score;choice=board;current=info;}
      if(!repeat&&info.dist>=target&&(disrupt?activity>=2:activity===0))break;
    }
    stats.selected++;
    return choice;
  }
  function feedback(found,retry){
    if(retry||!found)return;
    const {board,result}=found;
    if(!result.validated_original||!result.solution?.length)return;
    if(child)stats.childWins++;
    if(result.effort>effort){
      if(mode.focus){
        shared.hits.push(origin);
        if(shared.hits.length>12)shared.hits.shift();
      }
      stats[child?'childHard':'baseHard']++;
      quality.set(origin,1+(quality.get(origin)||0));
    }
    if(!population||!result.refined||result.bfsDeferred||result.effort<effort)return;
    // Keep at most one representative of near-identical starts, and
    // replace a neighbour only on improvement. The original seed stays.
    if(pool.length>=10&&result.effort<=pool[pool.length-1].effort)return;
    const close=[];
    for(let i=0;i<pool.length;i++)if(core.boardDiffCount(board,pool[i].board,stride)<target){
      if(pool[i].effort>=result.effort)return;
      close.push(i);
    }
    for(let i=close.length-1;i>=0;i--)pool.splice(close[i],1);
    pool.push({board,effort:result.effort});
    pool.sort((a,b)=>b.effort-a.effort);
    if(pool.length>10)pool.pop();
  }
  async function assess(board,opts,request){
    // Full workers retain the original limit. A scout gets one promotion
    // when it runs out of states on a promising or underexplored edit.
    if(!mode.ladder||!costly||role!=='cpu'||job.ordinal%4===0||opts.primaryMaxExpanded||!group.primary)
      return request(board,opts);
    const primary=group.primary;
    const cap=Math.max(64,Math.ceil(primary*[0,1.35,2.1,3.2][job.ordinal%4]));
    const ticket=++stats.scouts;
    const r=await request(board,{...opts,primaryMaxExpanded:cap});
    if(r.status!=='timeout'||r.cancelled||!(r.expanded>=cap)||session.stopped(job))return r;
    stats.stalls++;
    if(!child&&!quality.has(origin)&&ticket%8!==0&&!(current?.touches&&ticket%4===0))return r;
    if(stats.promotions*4>stats.scouts)return r;
    if(shared.route&&solution?.length&&ticket%3===0&&stats.replays<32){
      stats.replays++;
      const proof=await session.engineClient.request({op:'validate',revision:session.prepared.revision,
        board:{w:board.w,h:board.h,cells:Array.from(board.cells)},solution});
      if(proof.valid)stats.keptRoute++;
      else if(!child&&ticket%2!==0)return r;
    }
    if(session.stopped(job))return r;
    stats.promotions++;
    const next=await request(board,{...opts,primaryMaxExpanded:Math.min(400000,Math.max(384,cap*5))});
    if(next.status==='solved'&&next.effort>effort)stats.promotedHard++;
    return next;
  }
  return {draw,feedback,assess};
}
module.exports={createSearch};
