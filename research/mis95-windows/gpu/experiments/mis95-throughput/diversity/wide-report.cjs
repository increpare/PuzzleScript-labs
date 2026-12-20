'use strict';
const {data,read,path,assert,hash,fs}=require('../search/common.cjs');
const {differsBy}=require('../../mis95-overnight-dec03/board-variety.cjs');
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const {separation}=require('./signature.cjs');
const dir=data('diversity-wide'),schedule=read(path.join(dir,'schedule.json'));
const rows=[];
let hardware;
for(const t of schedule.trials)for(const arm of t.arms){
  const name=[t.split,t.f,arm].join('-'),file=path.join(dir,name+'.json'),proof=path.join(dir,name+'-matrix.json');
  if(!fs.existsSync(proof)&&process.argv.includes('--progress'))continue;
  const r=read(file),wins=read(proof);
  hardware??=r.hardware;assert.deepEqual(r.hardware,hardware);
  assert(r.passed&&r.gpu&&!r.counters.gpu_errors&&r.replay.invalid===0);
  assert(r.seed===t.seed&&r.duration===t.duration&&r.sha256===t.sha256);
  const {activeIds,layout,enabled,full,eligible,eligibleMs,inputs,peak,res}=r.inspection;
  const {examples,stats,time,policy}=res;
  assert.equal(!res.late&&examples.length===4,time!==null);
  const pairs=[];
  for(const [i,a] of examples.entries()){
    for(const [j,b] of examples.entries()){
      assert.equal(wins[i][j],+(i===j));
      if(j>=i)continue;
      assert(differsBy(a.board,b.board,Math.max(2,Math.ceil(a.board.w*a.board.h*.02))));
      const sep=separation(a,b);
      assert(sep.apart);
      pairs.push({i,j,...sep});
    }
  }
  const picked=examples.map(e=>({id:boardId(e.board),ms:e.ms,effort:e.effort,
    origin:e.origin,lane:e.lane,role:e.role,inputs:e.solution.length,events:e.tokens.length}));
  rows.push({name,title:r.game,f:t.f,split:t.split,arm,seed:r.seed,base:r.baseEffort,duration:r.duration,
    sha256:hash(fs.readFileSync(file)),stopMs:r.stopMs,began:r.began,finished:r.finished,
    supervisor:path.basename(r.supervisorReceipt),checked:r.replay.checked,invalid:r.replay.invalid,
    gpuAttempts:r.counters.gpu_attempts,gpuErrors:r.counters.gpu_errors,
    raw:r.harderTotal,rawMs:r.firstFourMs,full,eligible,eligibleMs,inputs,peak,
    enabled,activeIds,layout,best:res.late?null:examples.length,diverseMs:time,stats,policy,pairs,picked});
  console.log(name,[r.harderTotal,full,eligible,inputs,eligibleMs,examples.length,time,stats.profiled,
    stats.dropped,stats.repeatPath,stats.untracked,stats.crossPairs,stats.substitutions].map(n=>n==null?'-':Math.round(n)).join(' '));
}
for(const [file,h] of Object.entries(schedule.scripts))assert.equal(hash(fs.readFileSync(path.join(__dirname,file+'.cjs'))),h);
for(const split of ['gallery','holdout','both','layout'])for(const arm of ['control','diverse']){
  const group=rows.filter(r=>r.arm===arm&&(split==='both'?r.split!=='layout':r.split===split));
  if(!group.length)continue;
  const sum=f=>group.reduce((n,r)=>n+f(r),0);
  const times=group.map(r=>r.diverseMs??r.duration).sort((a,b)=>a-b);
  const n=group.length;
  console.log(split,arm,n,sum(r=>+(r.diverseMs!==null)),Math.round(sum(r=>r.diverseMs??r.duration)/n),
    Math.round((times[Math.floor((n-1)/2)]+times[Math.floor(n/2)])/2),sum(r=>r.raw),sum(r=>r.full),
    sum(r=>r.inputs),sum(r=>r.checked),sum(r=>r.best**2));
}
if(process.argv.includes('--save')){
  assert.equal(rows.length,2*schedule.trials.length);
  fs.writeFileSync(path.join(__dirname,'wide-evidence.json'),JSON.stringify({hardware,...schedule,rows},null,2)+'\n',{flag:'wx'});
}
