'use strict';
const {fs,path,assert,read,hash,preview,save,supervise,fail,source,native,verify}=require('../search/common.cjs');
const {cell}=require('../../mis95-overnight-dec03/generator-followup.cjs');
const {work}=require('../../mis95-overnight-dec03/paths.cjs');
const {install}=require('../run.cjs');
const presets=require('../presets.cjs');
const {cases}=require('./fixtures.cjs');
const {stage}=require('./stage.cjs');
const {score}=require('./audit.cjs');

function instrument(opts,trial,arm,build) {
  const {live,events}=opts;
  const probe=install(opts,false);
  if(arm==='hybrid')live.hybridSpec=trial.spec;
  // Attribute arrivals at the point that knows the real live job, without
  // mutating a cached result. Apply identical instrumentation in both arms.
  const accept=live.accept.bind(live);
  live.accept=(c,found)=>accept(c,found&&{...found,result:{...found.result,hybridLane:c.lane??arm}});
  let summary;
  return {
    stop(){
      probe.stop();
      const group=live.jobs[0].group,search=group.guided?.search??group.search;
      summary=structuredClone({build,stats:search?.stats,slots:search?.pool?.length,
        counts:group.guided?.counts,lanes:live.jobs.map(j=>j.contexts[0].lane??arm)});
      if(arm==='hybrid'){
        assert.equal(summary.lanes.filter(v=>v==='guided').length,4);
        assert.equal(summary.lanes.filter(v=>v==='auto').length,4);
        assert(group.guided.presetStats!==group.presetStats||!group.presetStats);
      }
    },
    finish(start,duration,measurement){
      const audit=score(events,start,trial,measurement,arm);
      const profile=probe.finish(start,duration);
      assert.equal(audit.refined.hard,profile.complete);
      return {...summary,audit,profile};
    }
  };
}

async function main(){
  const [flag,importDir]=process.argv.slice(2);
  assert(flag==='--paired','Explicit --paired required');
  const label=importDir?'hybrid-import':'hybrid-paired';
  await supervise(label,6,async({dir,log,until,hardware})=>{
    const owner=read(path.join(work,'night-supervisor.json'));
    assert.equal(process.pid,owner.pid);
    process.env.MIS95_SUPERVISOR_PID=String(owner.pid);
    process.env.MIS95_SUPERVISOR_RECEIPT=owner.receipt;
    const {dest,identity}=stage();
    const builds={search:verify(preview),hybrid:identity};
    const plan=cases(importDir);
    const scripts=Object.fromEntries(['audit','fixtures','live','stage','hybrid','structure'].map(name=>
      [name,hash(fs.readFileSync(path.join(__dirname,name+'.cjs')))]));
    const schedule={builds,scripts,trials:plan.map(({p,model,...trial})=>({
      f:p.f,level:p.level,sha256:p.sha256,effort:p.effort,...trial}))};
    const file=path.join(dir,'schedule.json');
    if(fs.existsSync(file))assert.deepEqual(read(file),schedule);else save(file,schedule);
    log({builds,schedule:hash(JSON.stringify(schedule))});
    for(const trial of plan){
      const {p,seed,duration,arms,round}=trial,{f,title,level}=p;
      const game={file:title,sha256:p.sha256,jobs:[p.job],decisions:[p.decision]};
      const src=source(p);
      for(const arm of arms){
        assert(Date.now()+45000<until,'Cutoff before next measurement');
        const name=[f,round,arm].join('-'),receipt=path.join(dir,name+'.json');
        if(fs.existsSync(receipt)){
          const r=read(receipt);
          assert(r.passed&&r.inspection.build===builds[arm]&&r.seed===seed&&r.duration===duration&&r.sha256===p.sha256);
          assert.deepEqual(r.hardware,hardware);
          log({name,resumed:true});
          continue;
        }
        process.env.MIS95_USER_DATA=process.env.PUZZLESCRIPT_MIS_USER_DATA=path.join(dir,'profile-'+name);
        const resources=arm==='search'?preview:dest,backend=path.join(resources,'backend');
        log({name,level,title,seed,starting:true});
        const presetFacts=presets(resources,null,f,src);
        await cell('gallery',f,round+1,arm,hardware,until,{
          source:src,game,level,seed,duration,resources,backend,workers:7,nativeExe:path.join(backend,native),
          receipt,rendererOptions:{presetFacts},install:opts=>instrument(opts,trial,arm,builds[arm])
        });
        const r=read(receipt),{raw,lanes}=r.inspection.audit;
        assert(r.passed&&r.replay.invalid===0&&r.counters.gpu_errors===0);
        const {ms,hard,faithful,faithfulMs,peak,faithfulPeak}=raw;
        log({name,ms,hard,faithful,faithfulMs,peak,faithfulPeak,lanes,counts:r.inspection.counts,
          gpu:r.counters.gpu_attempts,checked:r.replay.checked,invalid:r.replay.invalid});
        console.log(name,faithful,faithfulMs,lanes.guided?.hard,r.inspection.counts);
      }
    }
  });
}
if(require.main===module)main().catch(fail);
