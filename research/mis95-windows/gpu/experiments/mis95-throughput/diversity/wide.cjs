'use strict';
const {fs,path,assert,read,hash,save,supervise,fail,source,native,product,gallery,data}=require('../search/common.cjs');
const {cell}=require('../../mis95-overnight-dec03/generator-followup.cjs');
const {work}=require('../../mis95-overnight-dec03/paths.cjs');
const presets=require('../presets.cjs');
const {cases}=require('../hybrid/fixtures.cjs');
const {stage}=require('./stage.cjs');
const {setup}=require('./wide-setup.cjs');

function sample(){
  const controls=cases();
  const prior=new Set(controls.map(t=>t.p.f));
  const result=[];
  for(const [split,group,k] of [['gallery',gallery,3],['holdout',read(path.join(data('starts'),'eligible.json')),2]]){
    const order=group.filter(p=>!(split==='gallery'&&prior.has(p.f))&&
      fs.existsSync(path.join(data(split),p.f+'-0-after.json'))).sort((a,b)=>a.effort-b.effort||a.f-b.f);
    const key=p=>hash('diversity/breadth/'+p.sha256);
    for(let i=0;i<3;i++){
      const band=order.slice(Math.floor(order.length*i/3),Math.floor(order.length*(i+1)/3));
      for(const p of band.sort((a,b)=>key(a).localeCompare(key(b))).slice(0,k))
        result.push({split,band:i,p,spec:{shapes:[],sums:[]},duration:2500});
    }
  }
  const {p,spec}=controls.find(t=>t.p.f===134);
  result.push({split:'layout',band:0,p,spec,duration:5000});
  return result.map((r,i)=>({...r,arms:i%2?['diverse','control']:['control','diverse']}));
}

async function matrix(src,examples){
  if(!examples.length)return [];
  const backend=path.join(product,'release/mis/win-unpacked/resources/app/backend');
  const {WorkerClient}=require(path.join(backend,'mis/worker-client.cjs'));
  const client=new WorkerClient(path.join(backend,'mis/engine-worker.cjs'),{
    engine:path.join(backend,'engine'),validationCache:false});
  try{
    const {revision}=await client.request({op:'compile',source:src});
    const wins=[];
    for(const [i,{board}] of examples.entries()){
      const row=[];
      for(const [j,{solution}] of examples.entries()){
        const {valid}=await client.request({op:'validate',revision,board,solution});
        assert.equal(valid,i===j,'Released engine disagrees on the selected set');
        row.push(Number(valid));
      }
      wins.push(row);
    }
    return wins;
  }finally{await client.close();}
}

async function main(){
  assert.equal(process.argv[2],'--paired');
  await supervise('diversity-wide',8,async({dir,log,until,hardware})=>{
    const owner=read(path.join(work,'night-supervisor.json'));
    assert.equal(process.pid,owner.pid);
    process.env.MIS95_SUPERVISOR_PID=String(owner.pid);
    process.env.MIS95_SUPERVISOR_RECEIPT=owner.receipt;
    const {dest,identity}=stage();
    const plan=sample();
    const scripts=Object.fromEntries(['signature','archive','policy','wide','wide-setup','layout','stage','../hybrid/audit','../hybrid/structure'].map(name=>
      [name,hash(fs.readFileSync(path.join(__dirname,name+'.cjs')))]));
    const schedule={identity,scripts,trials:plan.map(({p,...trial})=>({
      f:p.f,title:p.title,seed:p.seed,level:p.level,sha256:p.sha256,effort:p.effort,...trial}))};
    const file=path.join(dir,'schedule.json');
    if(fs.existsSync(file))assert.deepEqual(read(file),schedule);else save(file,schedule);
    log({identity,schedule:hash(JSON.stringify(schedule))});
    for(const {p,split,spec,arms,duration} of plan){
      const {f,title,level,seed}=p;
      const game={file:title,sha256:p.sha256,jobs:[p.job],decisions:[p.decision]};
      const src=source(p);
      for(const arm of arms){
        assert(Date.now()+45000<until,'Cutoff before next measurement');
        const name=[split,f,arm].join('-'),receipt=path.join(dir,name+'.json'),proof=path.join(dir,name+'-matrix.json');
        if(!fs.existsSync(receipt)){
          process.env.MIS95_USER_DATA=process.env.PUZZLESCRIPT_MIS_USER_DATA=path.join(dir,'profile-'+name);
          const backend=path.join(dest,'backend');
          log({name,level,title,seed,starting:true});
          const presetFacts=presets(dest,null,f,src);
          await cell(split,f,1,arm,hardware,until,{
            source:src,game,level,seed,duration,resources:dest,backend,workers:7,nativeExe:path.join(backend,native),
            receipt,allowIdle:true,rendererOptions:{presetFacts},install:opts=>setup(opts,p,spec,presetFacts,arm==='diverse')
          });
        }
        const r=read(receipt),{res,eligibleMs,full,eligible,inputs,enabled}=r.inspection;
        assert(r.passed&&r.seed===seed&&r.duration===duration&&r.sha256===p.sha256);
        assert.deepEqual(r.hardware,hardware);
        assert(r.replay.invalid===0&&r.counters.gpu_errors===0);
        if(!fs.existsSync(proof))save(proof,await matrix(src,res.examples));
        log({name,enabled,raw:r.harderTotal,full,eligible,inputs,eligibleMs,time:res.time,
          size:res.examples.length,stats:res.stats,gpu:r.counters.gpu_attempts,checked:r.replay.checked});
        console.log(name,enabled,eligible,inputs,res.time,res.examples.length);
      }
    }
  });
}
if(require.main===module)main().catch(fail);
module.exports={sample};
