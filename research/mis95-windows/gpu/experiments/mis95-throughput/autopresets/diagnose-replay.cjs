'use strict';
// Separate from the paired study. Capture candidate proofs after Generate
// stops, so a failed assertion can be investigated without changing a build.
const {fs,path,assert,hash,read,root,out,data,get,save,release,verify,native,source,supervise,engineClient,NativeMisBackend,fail}=require('./common.cjs');
const {cell}=require('../../mis95-overnight-dec03/generator-followup.cjs');
const {boardGrid}=require(path.join(release,'backend/mis/board-grid.cjs'));
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const presets=require('../presets.cjs');
const frozen=require('./freeze.json');
const {replayReleased}=require('../../mis95-overnight-dec03/release-replay.cjs');
const plan=get('holdout','plan');
async function investigate(p,arm,opts){
  const {hardware,dir,log,until}=opts;
  const {f,title,level,seed,duration}=p,s=source(p);
  const resources=arm==='before'?release:path.join(root,'build/mis95-auto/win-unpacked/resources/app');
  const backend=path.join(resources,'backend'),exe=path.join(backend,native);
  assert.equal(verify(resources),frozen.builds[arm]);
  const key=f+'-'+arm,receipt=path.join(dir,key+'.json');
  const dest=path.join(dir,key+'-check.json');
  if(fs.existsSync(dest))return;
  process.env.MIS95_USER_DATA=process.env.PUZZLESCRIPT_MIS_USER_DATA=path.join(dir,'profile-'+key);
  const game={file:title,sha256:p.sha256,jobs:[p.job],decisions:[p.decision]};
  let candidates,stage,failure=false;
  try{
    await cell('gallery',f,1,arm,hardware,until,{
      source:s,game,level,seed,duration,resources,backend,workers:7,nativeExe:exe,receipt,allowIdle:true,
      rendererOptions:{presetFacts:presets(resources,null,f,s)},stage:k=>stage=k,
      install:({events})=>({stop(){},finish(start,len){
        const unique=new Map();
        for(const e of events)if(e.now>=start&&e.now<=start+len){
          const {board,role,r:{solution,effort,validation_engine}}=e;
          const id=boardId(board)+'|'+JSON.stringify(solution);
          if(!unique.has(id))unique.set(id,{board,solution,role,effort,validation_engine});
        }
        candidates=[...unique.values()];
        return {};
      }})
    });
  }catch(e){
    if(stage!=='replay'||!e.message.includes('failed released original-engine replay'))throw e;
    failure=true;
  }
  const engine=engineClient();
  let worker;
  const result={hardware,sha256:p.sha256,f,arm,failure,proofs:candidates.length,invalid:0,harderInvalid:0,roles:{}};
  try{
    const prepared=await engine.request({op:'compile',source:s});
    const validate=(board,solution)=>engine.request({op:'validate',revision:prepared.revision,board,solution});
    worker=new NativeMisBackend({engineClient:engine,prepared,exe,source:s,log:path.join(dir,key+'.log')});
    await worker.initialize();
    for(const c of candidates){
      const {board,solution,role,effort,validation_engine}=c;
      if((await validate(board,solution)).valid)continue;
      result.invalid++;result.harderInvalid+=Number(effort>p.effort);
      result.roles[role]=(result.roles[role]||0)+1;
      if(result.first)continue;
      const nativeProof=await worker.request({op:'validate_original',...boardGrid(prepared,board,true),solution});
      let fresh=true;
      try{await replayReleased(s,[c]);}catch(e){if(!e.message.includes('failed released original-engine replay'))throw e;fresh=false;}
      const alternatives=[];
      for(let move=0;move<5;move++)if((await validate(board,[...solution.slice(0,-1),move])).valid)alternatives.push(move);
      result.first={role,effort,solution,validation_engine,native:nativeProof.valid,js:fresh,alternatives,boardId:boardId(board)};
      save(path.join(dir,key+'-first.json'),{...c,board:{...board,cells:Array.from(board.cells)},objects:prepared.original.objects});
    }
  }finally{if(worker)await worker.close();await engine.close();}
  log(result);save(dest,result);console.log(result);
}
supervise('diagnose',5,async ctx=>{
  for(const p of plan)for(const arm of p.arms){
    const failure=path.join(data('holdout'),p.f+'-'+arm+'-error.json');
    if(fs.existsSync(failure)&&read(failure).stage==='replay')await investigate(p,arm,ctx);
  }
}).catch(fail);
