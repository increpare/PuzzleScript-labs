'use strict';
const {data,read,path,assert,hash,fs}=require('../search/common.cjs');
const dir=data(process.argv[2]==='--import'?'hybrid-import':'hybrid-paired');
const schedule=read(path.join(dir,'schedule.json'));
const rows=[];
let hardware;
function compact({witnesses,...rest}){
  return {...rest,quartet:witnesses.map(({id,effort,ms,lane,role})=>({id,effort,ms,lane,role}))};
}
for(const {f,round,arms,seed,duration,sha256} of schedule.trials)for(const arm of arms){
  const name=[f,round,arm].join('-')+'.json';
  const file=path.join(dir,name),r=read(file);
  const {audit,counts,stats,build}=r.inspection;
  hardware??=r.hardware;
  assert.deepEqual(r.hardware,hardware);
  assert(r.passed&&r.gpu&&r.counters.gpu_attempts>0&&!r.counters.gpu_errors&&r.replay.invalid===0);
  assert.equal(build,schedule.builds[arm]);
  assert(r.seed===seed&&r.duration===duration&&r.sha256===sha256);
  const {raw,refined,lanes}=audit;
  if(process.argv.includes('--details')){
    const {model,p}=require('./fixtures.cjs').cases().find(t=>t.p.f===f);
    const changes=raw.witnesses.map(({board})=>model.objects.filter(Boolean).filter(({id})=>{
      for(let k=id>>>5;k<board.cells.length;k+=model.stride)
        if((board.cells[k]^p.job.base.cells[k])&(1<<(id&31)))return true;
      return false;
    }).map(o=>o.display));
    const paths=raw.witnesses.map(w=>JSON.stringify(w.solution));
    console.log(name,'faithful quartet',paths.map(s=>hash(s).slice(0,12)),
      'unique input sequences',new Set(paths).size,'edited objects',changes);
  }
  rows.push({name,sha256:hash(fs.readFileSync(file)),title:r.game,seed,arm,base:r.baseEffort,
    stopMs:r.stopMs,began:r.began,finished:r.finished,supervisor:path.basename(r.supervisorReceipt),
    checked:r.replay.checked,invalid:r.replay.invalid,gpuAttempts:r.counters.gpu_attempts,gpuErrors:r.counters.gpu_errors,
    raw:compact(raw),refined:compact(refined),lanes,counts,stats});
  console.log(name,[raw.ms,raw.faithfulMs,raw.hard,raw.faithful,raw.peak,raw.faithfulPeak,
    raw.inFirstFour,refined.hard,refined.faithful,r.replay.checked].map(n=>n==null?'-':Math.round(n)).join(' '),
    raw.failedShapes,raw.failedSums,counts?.translatedHard);
}
console.log('Replayed',rows.reduce((n,r)=>n+r.checked,0));
if(process.argv.includes('--save'))fs.writeFileSync(path.join(__dirname,'evidence.json'),
  JSON.stringify({hardware,...schedule,rows},null,2)+'\n',{flag:'wx'});
