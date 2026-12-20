'use strict';
const {fs,path,assert,read,hash,games,out,sourceOf,app,backends,programs,save,error,supervise}=require('./common.cjs');
const {cell}=require('../../mis95-overnight-dec03/generator-followup.cjs');
const {install}=require('../run.cjs');
const presets=require('../presets.cjs');
const duration=5000,round=1;
const rank=r=>hash('MIS95 gallery order/'+r.sha256);
supervise('live',45,async({dir,log,until,hardware,identity})=>{
  const cohort=games.map((g,f)=>{
    const row=read(path.join(out,'fixed',f+'.json'));
    assert.equal(g.sha256,row.sha256);
    return row;
  }).filter(r=>r.stage==='eligible').sort((a,b)=>rank(a).localeCompare(rank(b)));
  const plan=cohort.map(({f,title,sha256,job,decision},i)=>({
    f,title,sha256,level:job.id,effort:decision.effort,duration,
    seed:parseInt(hash('MIS95 gallery 1/'+sha256+'/'+job.id).slice(0,8),16),
    arms:i%2?['final','stock']:['stock','final']
  }));
  const schedule=path.join(dir,'plan.json');
  if(fs.existsSync(schedule))assert.deepEqual(read(schedule),plan);
  else save(schedule,plan);
  console.log('starts',plan.length);
  for(const [i,p] of plan.entries()){
    if(Date.now()>until-45000)throw Error('Cutoff before next pair');
    const {f,title,level,seed,arms}=p,base=cohort[i],source=sourceOf(f);
    const game={file:title,sha256:p.sha256,jobs:[base.job],decisions:[base.decision]};
    for(const arm of arms){
      const name=f+'-'+arm,receipt=path.join(dir,name+'.json'),failure=path.join(dir,name+'-error.json');
      if(fs.existsSync(receipt)){
        const old=read(receipt);
        assert(old.passed && old.seed===seed && old.duration===duration && old.sha256===p.sha256);
        assert.deepEqual(old.hardware,hardware);
        assert.equal(old.inspection.release,identity[arm]);
        continue;
      }
      if(fs.existsSync(failure)){log({f,arm,resumedFailure:true});continue;}
      let stage='presets',available;
      try{
        process.env.MIS95_USER_DATA=process.env.PUZZLESCRIPT_MIS_USER_DATA=path.join(dir,'profile-'+name);
        const resources=app[arm],presetFacts=presets(resources,null,f,source);
        log({i,f,arm,title,level,seed,starting:true});
        stage='open';
        await cell('gallery',f,round,arm,hardware,until,{
          source,game,level,seed,duration,resources,backend:backends[arm],workers:7,nativeExe:programs[arm],
          receipt,allowIdle:true,rendererOptions:{presetFacts},
          stage:(label,ok)=>{stage=label;if(ok!==undefined)available=ok;},
          install:opts=>{
            const probe=install(opts,false);
            return {stop:probe.stop,finish:(...args)=>({...probe.finish(...args),release:identity[arm],staticPresets:true})};
          }
        });
        const r=read(receipt);
        log({i,f,arm,ms:r.firstFourMs,grids:r.harderTotal,full:r.inspection.complete,gpu:r.counters.gpu_attempts,
          errors:r.counters.gpu_errors,replay:r.replay.checked,invalid:r.replay.invalid});
      }catch(e){
        const r={i,f,title,arm,stage,available,error:error(e)};
        log(r);save(failure,r);
        console.log('failed',i,f,title,arm,stage,r.error.slice(0,150));
      }
    }
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
