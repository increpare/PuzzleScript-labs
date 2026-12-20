'use strict';
const {fs,path,assert,read,hash,root,out,sourceOf,app,backends,programs,save,error,supervise}=require('../gallery/common.cjs');
const {cell}=require('../../mis95-overnight-dec03/generator-followup.cjs');
const {install}=require('../run.cjs');
const presets=require('../presets.cjs');
const {pairs,fixed}=require('../gallery/results.cjs').inspect();
const build=path.join(root,'build/mis95-rules');
const provenance=read(path.join(build,'provenance.json'));
app.rules=path.join(build,'win-unpacked/resources/app');
backends.rules=path.join(app.rules,'backend');
const worker='bin/win32-x64/mis-native-worker.exe';
const running=path.join(backends.rules,worker);
const files=read(path.join(backends.rules,'assets-manifest.json')).files;
const old=read(path.join(backends.final,'assets-manifest.json')).files;
assert.deepEqual(files,{...old,[worker]:provenance.after});
assert.equal(hash(JSON.stringify(files)),provenance.identity);
for(const [name,digest] of Object.entries(files))
  assert.equal(hash(fs.readFileSync(path.join(backends.rules,name))),digest,name);
assert.equal(pairs.length,65);
const plan=pairs.map(({f,title,sha256,level,effort,duration,seed},i)=>({
  f,title,sha256,level,effort,duration,seed,arms:i%2?['rules','stock']:['stock','rules']
}));
supervise('rules-live',40,async({dir,log,until,hardware,identity})=>{
  identity.rules=provenance.identity;
  log({provenance});
  const schedule=path.join(dir,'plan.json');
  if(fs.existsSync(schedule))assert.deepEqual(read(schedule),plan);
  else save(schedule,plan);
  for(const [i,p] of plan.entries()){
    const {f,title,level,seed,duration,arms}=p,base=fixed[f],source=sourceOf(f);
    const game={file:title,sha256:p.sha256,jobs:[base.job],decisions:[base.decision]};
    for(const arm of arms){
      if(Date.now()>until-45000)throw Error('Cutoff before next measurement');
      const name=f+'-'+arm,receipt=path.join(dir,name+'.json');
      if(fs.existsSync(receipt)){
        const old=read(receipt);
        assert(old.passed && old.seed===seed && old.duration===duration && old.sha256===p.sha256);
        assert.deepEqual(old.hardware,hardware);
        assert.equal(old.inspection.release,identity[arm]);
        continue;
      }
      let stage='presets';
      try{
        process.env.MIS95_USER_DATA=process.env.PUZZLESCRIPT_MIS_USER_DATA=path.join(dir,'profile-'+name);
        const resources=app[arm],presetFacts=presets(resources,null,f,source);
        log({i,f,arm,title,level,seed,starting:true});
        stage='open';
        await cell('gallery',f,1,arm,hardware,until,{
          source,game,level,seed,duration,resources,backend:backends[arm],workers:7,
          nativeExe:arm==='rules'?running:programs.stock,
          receipt,allowIdle:true,rendererOptions:{presetFacts},
          stage:label=>{stage=label;},
          install:opts=>{
            const probe=install(opts,false);
            return {stop:probe.stop,finish:(...args)=>({...probe.finish(...args),release:identity[arm],staticPresets:true})};
          }
        });
        const r=read(receipt);
        log({i,f,arm,ms:r.firstFourMs,grids:r.harderTotal,full:r.inspection.complete,gpu:r.counters.gpu_attempts,
          errors:r.counters.gpu_errors,replay:r.replay.checked,invalid:r.replay.invalid});
      }catch(e){
        const r={i,f,title,arm,stage,error:error(e)};
        log(r);save(path.join(dir,name+'-error.json'),r);
        console.log('failed',i,f,title,arm,stage,r.error.slice(0,200));
        if(stage==='replay'||/Mismatch|reject|invalid replay/i.test(r.error))throw e;
      }
    }
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
