'use strict';
// Pair a fixed pool of archived boards with each selector. No regeneration.
// Run from the Windows study checkout. Time only the selector on a compiled game.
const {fs,path,assert,read,hash,save,supervise,fail,source,product,gallery,data,root,out}=require('../search/common.cjs');
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const vm=require('node:vm');
const work=path.join(root,'tmp/mis95-throughput/route-ranking');
const src=process.argv.includes('--stage')?work:product;
const file=name=>path.join(src,'src/js/mis',name+'.js');
const oldFile=path.join(work,'before.cjs');
assert.equal(hash(fs.readFileSync(oldFile)),'0b962ef254f6074107a86414389f4685be7b75abddad94a52ec195d0dd322781');
const before=require(oldFile),after=require(file('mis_solution_rank'));
// --paired reuses the exhaustive audit and the identical seed witnesses.
const reference=process.argv.includes('--paired')?read(path.join(data('route-shelf'),'bc8363a41365/summary.json')):null;
const refFile=path.join(work,'reference.cjs');
if(reference)assert.equal(hash(fs.readFileSync(refFile)),reference.selector);
const engine=['mis/mis_shims','storagewrapper','bitvec','level','languageConstants','globalVariables','debug',
  'plugin_header_on','font','rng','riffwave','sfxr','codemirror/stringstream','colorhelpers','colors','engine','parser','compiler','soundbar'];
const code=engine.map(f=>fs.readFileSync(path.join(product,'src/js',f+'.js'),'utf8')).join('\n')+
  '\nmisAfterEngineLoaded();\n'+fs.readFileSync(file('mis_core'),'utf8')+'\nglobal.core=MISCore;global.compileGame=misCompile;';
vm.runInThisContext(code,{filename:'route-engine.js'});
const C=global.core;
const typed=b=>({...b,cells:Int32Array.from(b.cells)});
function candidates(split,p){
  const cards=new Map(),files=[];
  for(const name of ['0-after','1-after','0-before','1-before','after','before']){
    const extra=!name.includes('-');
    if(extra&&(split!=='gallery'||!files.length))continue;
    const f=path.join(extra?path.join(out,'auto-'+split):data(split),p.f+'-'+name+'.json');
    if(!fs.existsSync(f))continue;
    const r=read(f);
    assert(r.passed&&r.sha256===p.sha256&&r.baseId===boardId(p.job.base)&&r.replay.invalid===0);
    files.push(hash(fs.readFileSync(f)));
    for(const c of r.witnesses){
      assert.equal(c.id,boardId(c.board));
      assert(c.effort>p.effort);
      if(!cards.has(c.id))cards.set(c.id,{...c,board:typed(c.board)});
    }
  }
  return {files,cards:[...cards.values()].sort((a,b)=>b.effort-a.effort)};
}
// Independent audit. Reconstruct changed bits from consecutive full frames,
// find the longest common contiguous run with dynamic programming and test
// every directed replay. Enumerate subsets in decreasing size / rank order.
function audit(model,cards,seed){
  const all=cards.concat(seed),s=cards.length;
  const start=C.replayFrames(model,seed.board,[])[0];
  const routes=all.map(({board,solution},i)=>{
    if(!solution)return null;
    const frames=C.replayFrames(model,board,solution);
    const changes=[];
    let visit=-1;
    for(let k=0;k<frames.length;k++){
      if(k<frames.length-1&&visit<0&&C.boardsEqual(frames[k],start))visit=k;
      if(!k)continue;
      const x=frames[k-1].cells,y=frames[k].cells;
      const delta=[];
      for(let j=0;j<x.length;j++)if(x[j]!==y[j])delta.push([j,x[j]^y[j],(x[j]^y[j])&y[j]]);
      if(delta.length)changes.push(JSON.stringify(delta));
    }
    return {changes,visit};
  });
  const wins=all.map(({board},i)=>all.map(({solution},j)=>solution&&C.validateSolution(model,board,solution)));
  const share=(a,b)=>{
    if(!a||!b)return false;
    const A=a.changes,B=b.changes,dp=Array(B.length+1).fill(0);
    let common=0;
    for(const x of A)for(let k=B.length;k;k--){
      dp[k]=x===B[k-1]?dp[k-1]+1:0;
      common=Math.max(common,dp[k]);
    }
    return common>=4&&common*4>=3*Math.min(A.length,B.length);
  };
  const causes=cards.map((c,i)=>{
    const tags=[];
    assert(wins[i][i]);
    if(routes[i].visit>=0)tags.push('visit');
    if(share(routes[i],routes[s]))tags.push('same');
    if(wins[i][s])tags.push('seedWins');
    if(wins[s][i])tags.push('winsSeed');
    return tags;
  });
  const matrix=cards.map((a,i)=>cards.map((b,j)=>wins[i][j]||wins[j][i]||
    C.boardDiffCount(a.board,b.board,model.stride)<Math.max(2,Math.ceil(.02*a.board.w*a.board.h))?1:
    share(routes[i],routes[j])?2:0));
  function best(pool,strict=true){
    let best=[];
    function walk(set,next){
      if(set.length>best.length)best=set;
      if(best.length===4)return;
      for(let k=next;k<pool.length;k++){
        const i=pool[k];
        if(set.every(j=>matrix[i][j]===0||(!strict&&matrix[i][j]===2)))walk(set.concat(i),k+1);
      }
    }
    walk([],0);
    return best;
  }
  return {causes,matrix,best,visits:routes.slice(0,s).map(r=>r.visit)};
}

function run(split,p,idx){
  const {files,cards}=candidates(split,p);
  if(!files.length)return;
  const base={split,f:p.f,title:p.title,files,cards:cards.length};
  if(!cards.length)return base;
  const text=source(p),result=global.compileGame(text);
  if(!result.ok||result.hasErrors)return {...base,excluded:'compile'};
  const model=C.extractModel(text);
  if(model.usesRandom||C.compiledRuleLines().random)return {...base,excluded:'random'};
  const board=typed(p.job.base);
  const known=reference?.results.find(r=>r.f===p.f&&r.split===split);
  const proof=known?{solution:known.seed}:C.solve(model,board,{strategy:'bfs',maxExpanded:10000});
  if(!known&&!proof.solution)Object.assign(proof,C.solve(model,board,{strategy:'astar',maxExpanded:10000}));
  const seed={board,solution:proof.solution};
  if(seed.solution)assert(C.validateSolution(model,board,seed.solution));
  if(known){
    assert.deepEqual(files,known.files);
    assert.deepEqual(cards.map(c=>c.id),known.grids);
    for(const c of cards)assert(C.validateSolution(model,c.board,c.solution));
  }
  const tests=known?{old:[before,8],initial:[require(refFile),24],strict24:[after,24]}:
    {old:[before,8],strict8:[after,8],strict16:[after,16],strict24:[after,24]};
  const timed={};
  const variants=Object.keys(tests);
  const offset=idx%variants.length;
  for(const name of variants.slice(offset).concat(variants.slice(0,offset))){
    const [selector,n]=tests[name];
    let calls=0;
    const rank=selector.create(model,{...C,validateSolution(...args){calls++;return C.validateSolution(...args);}});
    const shelf=cards.slice(0,n),t=performance.now(),answer=rank(shelf,seed),ms=performance.now()-t;
    const cold=calls,t2=performance.now(),cached=rank(shelf,seed),warm=performance.now()-t2;
    assert.deepEqual(cached,answer);
    assert.equal(cold,calls);
    if(known){
      const {ms,warm,calls,...expected}=name==='old'?known.old:known.strict24;
      assert.deepEqual(answer,expected,p.title+' '+name);
    }
    timed[name]={...answer,calls,ms,warm};
  }
  if(known)return {...base,...timed};
  const {causes,matrix,best,visits}=audit(model,cards,seed);
  const ids=cards.map((_,i)=>i),eligible=ids.filter(i=>!causes[i].length);
  const selected=timed.old.indices;
  assert.deepEqual(selected,best(ids.slice(0,8),false),p.title+' original');
  for(const n of [8,16,24]){
    const res=timed['strict'+n];
    assert.equal(res.checked,Math.min(n,ids.length),p.title);
    assert.deepEqual(res.visits,ids.slice(0,n).filter(i=>visits[i]>=0).map(index=>({index,step:visits[index]})),p.title+' visits');
    assert.deepEqual(res.indices,best(eligible.filter(i=>i<n)),p.title+' '+n);
  }
  const passed=best(selected.filter(i=>!causes[i].length));
  const oldPairs=selected.flatMap((i,k)=>selected.slice(0,k).filter(j=>matrix[i][j]===2).map(j=>[j,i]));
  return {...base,seed:seed.solution,causes,oldPairs,passed,grids:cards.map(c=>c.id),...timed};
}

supervise(reference?'route-paired':'route-shelf',7,async({dir,log,until,hardware})=>{
  const groups={gallery,holdout:read(path.join(data('starts'),'eligible.json'))},results=[];
  const id={hardware,engine:hash(code),selector:hash(fs.readFileSync(file('mis_solution_rank'))),script:hash(fs.readFileSync(__filename))};
  if(reference){
    assert.equal(id.engine,reference.engine);
    assert.deepEqual(hardware,reference.hardware);
    id.reference=hash(JSON.stringify(reference));
  }
  log(id);
  const receipt=path.join(dir,hash(JSON.stringify(id)).slice(0,12));
  fs.mkdirSync(receipt,{recursive:true});
  for(const [split,plans] of Object.entries(groups))for(const p of plans){
    assert(Date.now()+5000<until,'Cutoff');
    const f=path.join(receipt,split+'-'+p.f+'.json');
    if(!fs.existsSync(f)){
      console.log(split,p.f,p.title);
      const r=run(split,p,results.length);
      if(!r)continue;
      save(f,r);
    }
    const r=read(f);
    assert.deepEqual(candidates(split,p).files,r.files);
    results.push(r);
    log({split,f:p.f,n:r.cards,ms:r.strict24?.ms,excluded:r.excluded});
  }
  save(path.join(receipt,'summary.json'),{...id,results});
  console.log('Saved',receipt,results.length);
}).catch(fail);
