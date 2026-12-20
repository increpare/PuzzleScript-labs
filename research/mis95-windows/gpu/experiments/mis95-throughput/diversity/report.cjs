'use strict';
const {data,read,path,assert,hash,fs}=require('../search/common.cjs');
const {differsBy}=require('../../mis95-overnight-dec03/board-variety.cjs');
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const {cases}=require('../hybrid/fixtures.cjs');
const {choose}=require('./portable.cjs');
const {distance,separation}=require('./signature.cjs');
const models=cases();
const diff=(a,b)=>differsBy(a,b,Math.max(2,Math.ceil(a.w*a.h*.02)));

function portability(rows,wins){
  let pairs=0,sameInput=0,alsoWin=0,oneWay=0,similar=0;
  for(let i=0;i<rows.length;i++)for(let j=0;j<i;j++){
    const a=rows[i],b=rows[j];
    if(!diff(a.board,b.board))continue;
    pairs++;
    const d=distance(a.solution,b.solution);
    if(!d){sameInput++;assert(wins[i][j]&&wins[j][i]);}
    else if(wins[i][j]||wins[j][i]){
      alsoWin++;
      if(wins[i][j]!==wins[j][i])oneWay++;
    }else if(d<Math.max(2,Math.ceil(.15*Math.max(a.solution.length,b.solution.length))))similar++;
  }
  return {n:rows.length,pairs,sameInput,alsoWin,oneWay,similar,choice:choose(rows,wins,diff),wins};
}

function editNames(row,f){
  const {p,model}=models.find(t=>t.p.f===f);
  return model.objects.filter(Boolean).filter(({id})=>{
    for(let i=id>>>5;i<row.board.cells.length;i+=model.stride)
      if((row.board.cells[i]^p.job.base.cells[i])&(1<<(id&31)))return true;
    return false;
  }).map(o=>o.display);
}

const dir=data('diversity-paired'),schedule=read(path.join(dir,'schedule.json'));
const rows=[];
let hardware;
for(const t of schedule.trials)for(const arm of t.arms){
  const name=[t.f,t.round,arm].join('-'),file=path.join(dir,name+'.json'),r=read(file);
  const proof=read(path.join(dir,name+'-matrix.json'));
  hardware??=r.hardware;assert.deepEqual(r.hardware,hardware);
  assert(r.passed&&r.gpu&&r.counters.gpu_attempts>0&&!r.counters.gpu_errors&&r.replay.invalid===0);
  assert(r.seed===t.seed&&r.duration===t.duration&&r.sha256===t.sha256);
  const {audit,result,first}=r.inspection;
  const {raw,refined}=audit;
  const portable=portability(first,proof.first);
  const {examples,stats,time,policy}=result;
  assert(!result.late);
  assert.equal(examples.length===4,time!==null);
  const pairs=[];
  for(const [i,a] of examples.entries()){
    for(const [j,b] of examples.entries()){
      assert.equal(proof.selected[i][j],+(i===j));
      if(j>=i)continue;
      assert(diff(a.board,b.board));
      const sep=separation(a,b);
      assert(sep.apart);
      pairs.push({i,j,...sep});
    }
  }
  const picked=examples.map(e=>({id:boardId(e.board),ms:e.ms,edits:editNames(e,t.f),
    effort:e.effort,origin:e.origin,lane:e.lane,role:e.role,inputs:e.solution.length,events:e.tokens.length}));
  rows.push({name,title:r.game,f:t.f,round:t.round,seed:t.seed,arm,base:r.baseEffort,
    sha256:hash(fs.readFileSync(file)),stopMs:r.stopMs,began:r.began,finished:r.finished,
    supervisor:path.basename(r.supervisorReceipt),checked:r.replay.checked,invalid:r.replay.invalid,
    gpuAttempts:r.counters.gpu_attempts,gpuErrors:r.counters.gpu_errors,
    raw:raw.hard,rawMs:raw.ms,rawPeak:raw.peak,faithful:raw.faithful,faithfulMs:raw.faithfulMs,
    refined:refined.faithful,refinedMs:refined.faithfulMs,peak:refined.faithfulPeak,
    best:examples.length,diverseMs:time,stats,policy,portable,pairs,picked});
  console.log(name,[raw.hard,raw.faithful,refined.faithful,refined.faithfulMs,examples.length,time,stats.profiled,
    stats.dropped,portable.n,portable.choice.length,portable.sameInput,portable.alsoWin,portable.oneWay,portable.similar].map(n=>n==null?'-':Math.round(n)).join(' '));
}
for(const [file,h] of Object.entries(schedule.scripts))assert.equal(hash(fs.readFileSync(path.join(__dirname,file+'.cjs'))),h);
console.log('Replayed',rows.reduce((n,r)=>n+r.checked,0));
if(process.argv.includes('--save'))fs.writeFileSync(path.join(__dirname,'evidence.json'),JSON.stringify({hardware,...schedule,rows},null,2)+'\n',{flag:'wx'});
