'use strict';
// Establish eligible PedroPSI starting levels after freezing the two packages.
// Use only the unchanged control engine. Neither arm gets to pick a level.
const {fs,path,assert,hash,read,save,root,out,source,release,verify,backend,native,supervise,engineClient,NativeMisBackend,error,fail}=require('./common.cjs');
const split=require('./plan.json'),frozen=require('./freeze.json');
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const options={deterministic:true,primaryMaxExpanded:1024,timeMs:1500,refineTimeMs:1500,refineGate:0};
async function prepare(p,s,dir){
  const engine=engineClient();
  const r={...p,title:s.match(/^\s*title[ \t]+(.+)$/mi)?.[1]?.trim()||p.file,stage:'compile',attempts:[]};
  let client;
  try{
    const prepared=await engine.request({op:'compile',source:s},30000);
    assert.equal(prepared.source_sha256,p.sha256);
    const pool=prepared.levels.filter(l=>l.board.w*l.board.h<=512);
    if(!pool.length){r.stage='size';return r;}
    r.stage='initialize';
    client=new NativeMisBackend({engineClient:engine,prepared,exe:path.join(backend,native),source:s,log:path.join(dir,p.f+'.log')});
    await client.initialize();
    for(const l of new Set([pool[0],pool[Math.floor(pool.length/2)],pool[1]].filter(Boolean))){
      const base={w:l.board.w,h:l.board.h,cells:Array.from(l.board.cells)};
      r.stage='assess';
      await client.solve(base,{strategy:'bfs',maxExpanded:2,timeMs:1500,deterministic:true});
      const a=await client.assess(base,options);
      r.attempts.push({index:l.index,boardId:boardId(base),status:a.status,expanded:a.expanded,effort:a.effort});
      if(a.status!=='solved'||!a.effort||!a.solution.length)continue;
      r.stage='validate';
      const replay=await engine.request({op:'validate',revision:prepared.revision,board:base,solution:a.solution});
      if(!replay.valid)continue;
      const seed=parseInt(hash('MIS95 Auto holdout seed/'+r.sha256+'/'+l.index).slice(0,8),16);
      return {...r,level:l.index,effort:a.effort,seed,stage:'eligible',job:{id:l.index,base},
        decision:{index:l.index,status:'solved',effort:a.effort,usable:true}};
    }
    r.stage='no solved start';
  }catch(e){r.error=error(e);}
  finally{if(client)await client.close().catch(()=>{});await engine.close();}
  return r;
}
supervise('starts',18,async({dir,log,until})=>{
  assert.equal(frozen.plan,hash(JSON.stringify(split)));
  assert.equal(frozen.builds.before,verify(release));
  assert.equal(frozen.builds.after,verify(path.join(root,'build/mis95-search/win-unpacked/resources/app')));
  for(const [name,h] of Object.entries(frozen.scripts))assert.equal(hash(fs.readFileSync(path.join(__dirname,name))),h);
  log({frozen,options});
  const eligible=[];
  for(const [i,p] of split.sample.entries()){
    if(Date.now()>until-65000)throw Error('Cutoff before next title');
    const file=path.join(dir,p.f+'.json');
    const r=fs.existsSync(file)?read(file):await prepare(p,source(p),dir);
    assert.equal(r.sha256,p.sha256);
    save(file,r);
    if(r.stage==='eligible')eligible.push(r);
    log({i,f:r.f,stage:r.stage,level:r.level,error:r.error?.split('\n')[0]});
    if(i%10===0)console.log(i+1,eligible.length);
  }
  save(path.join(dir,'eligible.json'),eligible);
  console.log('eligible',eligible.length);
}).catch(fail);
