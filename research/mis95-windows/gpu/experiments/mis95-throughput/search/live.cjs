'use strict';
const {fs,path,assert,read,hash,root,out,data,save,verify,release,native,gallery,source,error,supervise,fail,stage,preview}=require('./common.cjs');
const {cell}=require('../../mis95-overnight-dec03/generator-followup.cjs');
const {firstDisplayedQuartet}=require('../../mis95-overnight-dec03/board-variety.cjs');
const {setTimeout:sleep}=require('node:timers/promises');
const {install}=require('../run.cjs');
const presets=require('../presets.cjs');
const mode=process.argv[2],pilot=mode.startsWith('pilot');
assert(pilot||['gallery','holdout'].includes(mode));
const variants=pilot?process.argv.slice(3):['before','after'];
const paths=Object.fromEntries(variants.map(v=>[v,v==='before'?release:v==='after'?preview:stage(v)]));
const fixed=require('./plan.json');
function schedule(){
  let games=mode==='holdout'?read(path.join(data('starts'),'eligible.json')):gallery;
  if(pilot){
    const archived=fs.readFileSync(path.join(__dirname,'../autopresets/evidence/live.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l));
    const time=g=>archived.find(r=>r.mode==='gallery'&&r.f===g.f&&r.arm==='after').firstFourMs??5000;
    const slow=games.slice().sort((x,y)=>time(y)-time(x));
    const rest=slow.slice(8).sort((a,b)=>hash('pilot/'+a.sha256).localeCompare(hash('pilot/'+b.sha256)));
    games=[...slow.slice(0,8),...rest.slice(0,4)];
    if(mode==='pilot3')games=games.filter(p=>p.effort>=64||p.job.base.w*p.job.base.h>=160);
  }
  return games.flatMap((p,i)=>(pilot?[0]:[0,1]).map(round=>({
    ...p,round,duration:pilot&&mode!=='pilot3'?2400:fixed.clocks[round],
    seed:pilot?parseInt(hash(mode+'/'+p.sha256).slice(0,8),16):round?parseInt(hash('search/replica/'+p.sha256).slice(0,8),16):p.seed,
    arms:variants.map((_,k)=>variants[(k+i+round)%variants.length])
  })));
}
async function waitForResult({start,duration,events,decision}){
  let checked=0;
  const harder=[];
  do{
    await sleep(Math.min(10,Math.max(0,start+duration-performance.now())));
    const n=harder.length;
    for(;checked<events.length;checked++){
      const e=events[checked];
      if(e.r.effort>decision.effort)harder.push({board:e.board,effort:e.r.effort,ms:e.now-start});
    }
    if(harder.length>=4&&harder.length>n&&firstDisplayedQuartet(harder,decision.effort+1).fourth!=null)return;
  }while(performance.now()<start+duration);
}
function instrument(opts,build){
  const probe=install(opts,false);
  let counters;
  return {stop(){
    probe.stop();
    const group=opts.live.jobs[0]?.group;
    counters={primary:group?.primary,search:group?.search?.stats,slots:group?.search?.pool?.length};
  },finish:(...args)=>({...probe.finish(...args),release:build,staticPresets:true,...counters})};
}
supervise(mode,pilot?22:65,async({dir,log,until,hardware})=>{
  const builds=Object.fromEntries(variants.map(v=>[v,verify(paths[v])]));
  if(!pilot){
    const frozen=require('./freeze.json');
    assert.deepEqual(builds,frozen.builds);
    assert.equal(frozen.plan,hash(JSON.stringify(fixed)));
    for(const [name,h] of Object.entries(frozen.scripts))assert.equal(hash(fs.readFileSync(path.join(__dirname,name))),h);
  }
  const plan=schedule(),record=path.join(dir,'plan.json');
  if(fs.existsSync(record))assert.deepEqual(read(record),plan);else save(record,plan);
  log({builds,count:plan.length,schedule:hash(JSON.stringify(plan))});
  console.log(mode,plan.length,variants);
  for(const [i,p] of plan.entries()){
    const {f,title,level,seed,duration,arms,round}=p,s=source(p);
    const game={file:title,sha256:p.sha256,jobs:[p.job],decisions:[p.decision]};
    for(const arm of arms){
      if(Date.now()>until-70000)throw Error('Cutoff before next measurement');
      const name=[f,round,arm].join('-'),receipt=path.join(dir,name+'.json'),failure=path.join(dir,name+'-error.json');
      if(fs.existsSync(receipt)){
        const old=read(receipt);
        assert(old.passed&&old.seed===seed&&old.duration===duration&&old.sha256===p.sha256);
        assert.deepEqual(old.hardware,hardware);
        assert.equal(old.inspection.release,builds[arm]);
        continue;
      }
      if(fs.existsSync(failure)&&mode==='holdout')continue;
      let phase='presets';
      try{
        process.env.MIS95_USER_DATA=process.env.PUZZLESCRIPT_MIS_USER_DATA=path.join(dir,'profile-'+name);
        const resources=paths[arm],backend=path.join(resources,'backend');
        log({i,f,arm,title,level,seed,round,starting:true});
        const presetFacts=presets(resources,null,f,s);
        phase='open';
        await cell('gallery',f,round+1,arm,hardware,until,{
          source:s,game,level,seed,duration,resources,backend,workers:7,nativeExe:path.join(backend,native),
          receipt,allowIdle:true,rendererOptions:{presetFacts},waitForResult:round?waitForResult:null,
          stage:label=>{phase=label;},install:opts=>instrument(opts,builds[arm])
        });
        const r=read(receipt);
        assert(!round||r.firstFourMs!==null||r.stopMs>=duration);
        log({i,f,arm,round,ms:r.firstFourMs,grids:r.harderTotal,full:r.inspection.complete,peak:r.inspection.completeTop[0]||0,
          gpu:r.counters.gpu_attempts,errors:r.counters.gpu_errors,replay:r.replay.checked,invalid:r.replay.invalid,search:r.inspection.search});
      }catch(e){
        const r={i,f,title,arm,round,phase,error:error(e)};
        log(r);console.log('failed',i,f,title,arm,phase,r.error.slice(0,200));
        if(mode!=='holdout'||!(['open','presets','cuda-ready'].includes(phase)||
          (phase==='replay'&&r.error.includes('failed released original-engine replay'))))throw e;
        save(failure,r);
      }
    }
  }
}).catch(fail);
