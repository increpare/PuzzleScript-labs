'use strict';
const assert=require('node:assert/strict');
const {fs,path,root,read}=require('../mis95-overnight-dec03/paths.cjs');
const source=path.join(root,'tmp/mis95-throughput');
const target=path.join(__dirname,'evidence');
fs.mkdirSync(target,{recursive:true});
const rows=[];
const sum=(values,fn)=>values.reduce((total,row)=>total+fn(row),0);
const median=values=>{
  const a=values.slice().sort((x,y)=>x-y);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
};
for(const study of ['screen','--invalid','paired','strict']){
  const dir=path.join(source,study);
  if(!fs.existsSync(dir) && (study==='screen'||study==='--invalid'))continue;
  for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.json'))){
    const r=read(path.join(dir,name)),i=r.inspection,c=i.calls.cpu_assess;
    assert(r.passed && r.replay.invalid===0 && r.counters.gpu_errors===0);
    const row={study:study==='--invalid'?'stock-repeat':study,arm:r.arm,game:r.game,f:r.f,level:r.index,seed:r.seed,
      budgetMs:r.duration,base:r.baseEffort,fourMs:r.firstFourMs,harder:r.harderTotal,
      cpuHarder:r.firstHarderByRole.cpu,gpuHarder:r.firstHarderByRole.gpu,best:i.top8[0],
      ratio8:sum(i.top8,e=>e)/8/r.baseEffort,fullFourMs:i.completeFourth,fullHarder:i.complete,fullBest:i.completeTop?.[0],
      cpu:r.counters.cpu_assessments,discovery:r.counters.gpu_attempts,witness:r.counters.gpu_witnesses,scored:r.counters.aux_solved,
      gpuQueries:i.gpuQueries,exactQueries:i.exactQueries,loopPct:100*i.loop.utilization,p99DelayMs:i.delayP99,
      cpuRequests:c?.started,cpuRepeats:c?.repeat,primaryMs:c?.primaryMs,primaryExpanded:c?.expanded,
      timeoutMs:c?.status.timeout?.ms,cpuP95Ms:c?.p95,scorerRequests:i.calls.scorer_assess?.started,scorerRepeats:i.calls.scorer_assess?.repeat,
      ...Object.fromEntries(r.earlyHarder.map(t=>['at'+t.untilMs,t.cpu+t.gpu])),
      replays:r.replay.checked,invalid:r.replay.invalid,receipt:study+'/'+name};
    rows.push(row);
    if(study==='paired' || study==='strict')fs.writeFileSync(path.join(target,study+'-'+name),JSON.stringify({
      ...r, inspection:{...i,harder:undefined},replay:{...r.replay,backend:'packaged original Labs engine'}
    }));
  }
}
fs.writeFileSync(path.join(target,'runs.csv'),[Object.keys(rows[0]),...rows.map(r=>Object.values(r))].map(a=>a.map(v=>v??'').join(',')).join('\n')+'\n');
for(const study of ['paired','strict']){
  const arm=name=>rows.filter(r=>r.study===study && r.arm===name).sort((a,b)=>a.f-b.f||a.level-b.level);
  const a=arm('stock'),b=arm('final');
  assert.equal(a.length,study==='paired'?15:6);
  assert.equal(b.length,a.length);
  for(const [j,row] of a.entries()){
    for (const key of ['game','level','seed','budgetMs','base'])assert.equal(row[key],b[j][key]);
    if(study==='strict')for(const entry of [row,b[j]])assert.equal(entry.fourMs,entry.fullFourMs);
  }
  const time=r=>r.fourMs??r.budgetMs,full=r=>r.fullFourMs??r.budgetMs;
  const inspect=rr=>({n:rr.length,ms:sum(rr,time),median:median(rr.map(time)),misses:rr.filter(r=>r.fourMs===null).length,
    early:Object.fromEntries([250,500,1000,2000].map(ms=>[ms,sum(rr,r=>r['at'+ms])])),
    harder:sum(rr,r=>r.harder),top8:sum(rr,r=>r.ratio8)/rr.length,cpu:sum(rr,r=>r.cpuHarder),gpu:sum(rr,r=>r.gpuHarder),
    replay:sum(rr,r=>r.replays),strict:study==='strict'?{ms:sum(rr,full),harder:sum(rr,r=>r.fullHarder)}:undefined});
  const summary={stock:inspect(a),final:inspect(b),wins:a.filter((r,i)=>time(r)>time(b[i])).length,
    bestWins:a.filter((r,i)=>r.best<b[i].best).length,medianRatio:median(a.map((r,i)=>time(r)/time(b[i]))),
    cappedRatio:sum(a,time)/sum(b,time),yieldRatio:sum(b,r=>r.harder)/sum(a,r=>r.harder)};
  fs.writeFileSync(path.join(target,study+'.json'),JSON.stringify(summary,null,2));
  console.log(study,JSON.stringify(summary));
}
