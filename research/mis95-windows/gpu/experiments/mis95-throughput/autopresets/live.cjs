'use strict';
const {fs,path,assert,read,hash,root,out,data,save,verify,release,native,gallery,source,error,supervise,fail}=require('./common.cjs');
const {cell}=require('../../mis95-overnight-dec03/generator-followup.cjs');
const {install}=require('../run.cjs');
const presets=require('../presets.cjs');
const mode=process.argv[2];
assert(['pilot','gallery','holdout','trial'].includes(mode));
const trial=mode==='pilot'||mode==='trial';
const variants=mode==='pilot'?['before','rank','combo','guided']:mode==='trial'?['before','tuned']:['before','after'];
const paths=Object.fromEntries(variants.map(v=>[v,v==='before'?release:v==='after'?path.join(root,'build/mis95-auto/win-unpacked/resources/app'):path.join(out,'auto-build',v)]));
function identity(app){
  const files=['mis_core.js','mis_app.js'];
  for(const name of files)assert.equal(hash(fs.readFileSync(path.join(app,'web/js/mis',name))),hash(fs.readFileSync(path.join(app,'backend/engine/src/js/mis',name))));
  return verify(app);
}
function plan(){
  let games=gallery;
  if(mode==='holdout')games=read(path.join(data('starts'),'eligible.json'));
  if(trial){
    const rank=p=>hash('pilot'+p.sha256);
    // Eight hash-selected starts plus all four misses from the preceding study.
    const misses=p=>read(path.join(out,'rules-live',p.f+'-rules.json')).firstFourMs===null;
    games=gallery.filter(p=>!misses(p)).sort((a,b)=>rank(a).localeCompare(rank(b))).slice(0,8).concat(gallery.filter(misses));
  }
  return games.map((p,i)=>({...p,duration:trial?2200:5000,seed:trial?parseInt(hash('MIS pilot/'+p.sha256).slice(0,8),16):p.seed,
    arms:variants.map((_,k)=>variants[(k+i)%variants.length])}));
}
function instrument(opts,build){
  const probe=install(opts,false);
  let snapshot;
  return {stop(){
    probe.stop();
    // Read the already accumulated counters after the timed window.
    const groups=new Map();
    for(const job of opts.live.jobs)for(const ctx of job.contexts)if(ctx.gen){
      for(const row of ctx.gen.transforms()){
        const key=ctx.role+'/'+row.id;
        const t=groups.get(key)||{role:ctx.role,id:row.id,pulls:0,ms:0,reward:0};
        t.pulls+=row.pulls;t.ms+=row.ms;t.reward+=row.reward;
        groups.set(key,t);
      }
    }
    snapshot=[...groups.values()];
  },finish:(...args)=>({...probe.finish(...args),release:build,staticPresets:true,presets:snapshot})};
}
supervise(mode,trial?18:45,async({dir,log,until,hardware})=>{
  const builds=Object.fromEntries(variants.map(v=>[v,identity(paths[v])]));
  if(!trial){
    const frozen=read(path.join(__dirname,'freeze.json'));
    assert.deepEqual(builds,frozen.builds);
    assert.equal(frozen.split,hash(JSON.stringify(require('./holdout.json'))));
    for(const [name,h] of Object.entries(frozen.scripts))assert.equal(hash(fs.readFileSync(path.join(__dirname,name))),h);
  }
  const schedule=plan(),record=path.join(dir,'plan.json');
  if(fs.existsSync(record))assert.deepEqual(read(record),schedule);else save(record,schedule);
  log({builds,count:schedule.length,schedule:hash(JSON.stringify(schedule))});
  console.log(mode,schedule.length,variants);
  for(const [i,p] of schedule.entries()){
    const {f,title,level,seed,duration,arms}=p,s=source(p);
    const game={file:title,sha256:p.sha256,jobs:[p.job],decisions:[p.decision]};
    for(const arm of arms){
      if(Date.now()>until-70000)throw Error('Cutoff before next measurement');
      const name=f+'-'+arm,receipt=path.join(dir,name+'.json'),failure=path.join(dir,name+'-error.json');
      if(fs.existsSync(receipt)){
        const old=read(receipt);
        assert(old.passed&&old.seed===seed&&old.duration===duration&&old.sha256===p.sha256);
        assert.deepEqual(old.hardware,hardware);
        assert.equal(old.inspection.release,builds[arm]);
        continue;
      }
      if(fs.existsSync(failure)&&mode==='holdout')continue;
      let stage='presets';
      try{
        process.env.MIS95_USER_DATA=process.env.PUZZLESCRIPT_MIS_USER_DATA=path.join(dir,'profile-'+name);
        const resources=paths[arm],backend=path.join(resources,'backend');
        log({i,f,arm,title,level,seed,starting:true});
        const presetFacts=presets(resources,null,f,s);
        stage='open';
        await cell('gallery',f,1,arm,hardware,until,{
          source:s,game,level,seed,duration,resources,backend,workers:7,nativeExe:path.join(backend,native),
          receipt,allowIdle:true,rendererOptions:{presetFacts},
          stage:label=>{stage=label;},install:opts=>instrument(opts,builds[arm])
        });
        const r=read(receipt);
        log({i,f,arm,ms:r.firstFourMs,grids:r.harderTotal,full:r.inspection.complete,gpu:r.counters.gpu_attempts,
          errors:r.counters.gpu_errors,replay:r.replay.checked,invalid:r.replay.invalid,menu:r.audit.transformCount});
      }catch(e){
        const r={i,f,title,arm,stage,error:error(e)};
        log(r);console.log('failed',i,f,title,arm,stage,r.error.slice(0,200));
        if(mode!=='holdout'||!['open','presets','cuda-ready'].includes(stage))throw e;
        save(failure,r);
      }
    }
  }
}).catch(fail);
