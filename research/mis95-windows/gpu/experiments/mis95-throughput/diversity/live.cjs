'use strict';
const {fs,path,assert,read,hash,save,supervise,fail,source,native,product}=require('../search/common.cjs');
const {cell}=require('../../mis95-overnight-dec03/generator-followup.cjs');
const {work}=require('../../mis95-overnight-dec03/paths.cjs');
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const {install}=require('../run.cjs');
const presets=require('../presets.cjs');
const {cases}=require('../hybrid/fixtures.cjs');
const {compile}=require('../hybrid/structure.cjs');
const {score,auditor}=require('../hybrid/audit.cjs');
const {stage}=require('./stage.cjs');
const {channels}=require('./signature.cjs');
const {collect}=require('./archive.cjs');
const {policy}=require('./policy.cjs');

function instrument(opts,trial,arm,facts){
  const {live,events}=opts,{spec,p}=trial;
  const probe=install(opts,false);
  live.hybridSpec=spec;
  const rules=compile(live.model,p.job.base,spec);
  assert.equal(rules.shapes.length,spec.shapes.length);
  const modes=channels(live.model,facts,spec);
  if(arm==='diverse')live.diversity=policy(live,rules,p.job.base);
  const archive=collect(live,rules,modes,p.effort,live.diversity);
  const accept=live.accept.bind(live);
  live.accept=(c,found)=>{
    accept(c,found&&{...found,result:{...found.result,hybridLane:c.lane}});
    if(found&&!live.stopped(c.job))archive.offer(c,found);
  };
  let snapshot;
  return {
    stop(){
      probe.stop();archive.stop();
      const group=live.jobs[0].group;
      const lanes=live.jobs.map(j=>j.contexts[0].lane);
      assert.equal(lanes.filter(v=>v==='guided').length,4);
      assert.equal(lanes.filter(v=>v==='auto').length,4);
      snapshot=structuredClone({counts:group.guided.counts,search:group.guided.search.stats,
        programs:live.jobs[0].programs.map(o=>o.id),modes:Array.from(modes)});
    },
    finish(start,duration,measurement){
      const audit=score(events,start,trial,measurement,arm);
      const profile=probe.finish(start,duration);
      const result=archive.result(start,duration);
      const faithful=auditor(trial.model,p.job.base,spec);
      const first=[],seen=new Set(),chosen=new Set(result.examples.map(r=>boardId(r.board)+'/'+r.solution.join(',')));
      for(const {now,board,r,role} of events){
        if(now<start||now>start+duration||!r.refined||r.bfsDeferred||r.effort<=p.effort)continue;
        if(!chosen.size&&first.length>=8)break;
        const id=boardId(board);
        if(!faithful(board).faithful)continue;
        chosen.delete(id+'/'+r.solution.join(','));
        if(!seen.has(id)&&first.length<8)first.push({board,solution:r.solution,effort:r.effort,role,ms:now-start});
        seen.add(id);
      }
      if(!result.late)assert.equal(chosen.size,0,'Selected outside the faithful arrival stream');
      assert.equal(audit.refined.hard,profile.complete);
      return {...snapshot,audit,profile,result,first};
    }
  };
}

// Recheck the selected matrix independently after the clock, with the
// unmodified shipping engine. Also test a portable first-eight selector.
async function verifyExamples(src,inspection){
  const backend=path.join(product,'release/mis/win-unpacked/resources/app/backend');
  const {WorkerClient}=require(path.join(backend,'mis/worker-client.cjs'));
  const client=new WorkerClient(path.join(backend,'mis/engine-worker.cjs'),{
    engine:path.join(backend,'engine'),validationCache:false});
  try{
    const {revision}=await client.request({op:'compile',source:src});
    async function matrix(rows){
      const wins=[];
      for(const {board} of rows){
        const row=[];
        for(const {solution} of rows){
          const {valid}=await client.request({op:'validate',revision,board,solution});
          row.push(Number(valid));
        }
        wins.push(row);
      }
      return wins;
    }
    const selected=await matrix(inspection.result.examples);
    for(const [i,row] of selected.entries())for(const [j,value] of row.entries())assert.equal(value,+(i===j));
    const first=await matrix(inspection.first);
    for(const [i,row] of first.entries())assert(row[i]);
    return {selected,first};
  }finally{await client.close();}
}

async function main(){
  const [flag]=process.argv.slice(2);
  assert(['--probe','--paired','--pilot'].includes(flag));
  const label='diversity-'+flag.slice(2);
  await supervise(label,6,async({dir,log,until,hardware})=>{
    const owner=read(path.join(work,'night-supervisor.json'));
    assert.equal(process.pid,owner.pid);
    process.env.MIS95_SUPERVISOR_PID=String(owner.pid);
    process.env.MIS95_SUPERVISOR_RECEIPT=owner.receipt;
    const {dest,identity,control}=stage();
    const plan=cases().filter(({p})=>flag==='--paired'||p.f===133);
    // Two fresh seeds for the primary composite after the exploratory pass.
    if(flag==='--paired')for(const round of [2,3]){
      const sample=plan.find(t=>t.p.f===133);
      const seed=parseInt(hash('diversity/'+round+'/'+sample.p.sha256).slice(0,8),16);
      plan.push({...sample,round,seed});
    }
    for(const [i,t] of plan.entries())t.arms=i%2?['diverse','hybrid']:['hybrid','diverse'];
    const scripts=Object.fromEntries(['signature','archive','policy','live','stage','../hybrid/audit','../hybrid/fixtures','../hybrid/structure'].map(name=>
      [name,hash(fs.readFileSync(path.join(__dirname,name+'.cjs')))]));
    const schedule={identity,control,scripts,trials:plan.map(({p,model,...trial})=>({
      f:p.f,level:p.level,sha256:p.sha256,effort:p.effort,...trial}))};
    const file=path.join(dir,'schedule.json');
    if(fs.existsSync(file))assert.deepEqual(read(file),schedule);else save(file,schedule);
    const digest=hash(JSON.stringify(schedule));
    log({identity,control,schedule:digest});
    for(const trial of plan){
      const {p,seed,duration,arms,round}=trial,{f,title,level}=p;
      const game={file:title,sha256:p.sha256,jobs:[p.job],decisions:[p.decision]};
      const src=source(p);
      for(const arm of arms){
        assert(Date.now()+45000<until,'Cutoff before next measurement');
        const name=[f,round,arm].join('-'),receipt=path.join(dir,name+'.json'),proof=path.join(dir,name+'-matrix.json');
        if(!fs.existsSync(receipt)){
          process.env.MIS95_USER_DATA=process.env.PUZZLESCRIPT_MIS_USER_DATA=path.join(dir,'profile-'+name);
          const backend=path.join(dest,'backend');
          log({name,level,title,seed,starting:true});
          const presetFacts=presets(dest,null,f,src);
          await cell('gallery',f,round+1,arm,hardware,until,{
            source:src,game,level,seed,duration,resources:dest,backend,workers:7,nativeExe:path.join(backend,native),
            receipt,rendererOptions:{presetFacts},install:opts=>instrument(opts,trial,arm,presetFacts)
          });
        }
        const r=read(receipt),{raw,refined}=r.inspection.audit,{time,stats,policy,examples}=r.inspection.result;
        assert(r.passed&&r.seed===seed&&r.duration===duration&&r.sha256===p.sha256);
        assert.deepEqual(r.hardware,hardware);
        assert(r.replay.invalid===0&&r.counters.gpu_errors===0);
        if(!fs.existsSync(proof))save(proof,await verifyExamples(src,r.inspection));
        const summary={name,ms:raw.ms,hard:raw.hard,faithful:raw.faithful,refined:refined.faithful,faithfulMs:refined.faithfulMs,
          diverseMs:time,best:examples.length,stats,policy,gpu:r.counters.gpu_attempts,checked:r.replay.checked};
        log(summary);
        console.log(name,summary.refined,summary.faithfulMs,time,examples.length,stats.profiled,stats.substitutions);
      }
    }
  });
}
if(require.main===module)main().catch(fail);
