'use strict';
// Postprocess saved runs. Does not launch workers. No game sources in the export.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {fixedSummary,liveSummary,single,bootstrap,sensitivity}=require('./metrics.cjs');
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const {firstDisplayedQuartet}=require('../../mis95-overnight-dec03/board-variety.cjs');
const root=path.resolve(__dirname,'../../../../tmp/mis95-throughput/gallery');
const evidence=path.join(__dirname,'evidence');
const file=(...parts)=>path.join(root,...parts);
const read=name=>JSON.parse(fs.readFileSync(name,'utf8'));
const get=(...parts)=>read(file(...parts));
const records=name=>fs.readFileSync(name,'utf8').trim().split('\n').map(l=>JSON.parse(l));
const csv=(name,rows)=>{
  const keys=[...new Set(rows.flatMap(r=>Object.keys(r)))];
  const field=s=>typeof s==='string'?'"'+s.replaceAll('"','""')+'"':s??'';
  const lines=[keys.join(','),...rows.map(r=>keys.map(k=>field(r[k])).join(','))];
  fs.writeFileSync(path.join(evidence,name),lines.join('\r\n')+'\r\n');
};
const write=(name,x)=>fs.writeFileSync(path.join(evidence,name),JSON.stringify(x,null,2)+'\n');
const writeLines=(name,a)=>fs.writeFileSync(path.join(evidence,name),a.map(r=>JSON.stringify(r)).join('\n')+'\n');
const countBy=(xs,key)=>Object.fromEntries(Object.entries(Object.groupBy(xs,key)).map(([k,a])=>[k,a.length]));
function inspect(){
  const {product,games}=require('./common.cjs');
  const clean=s=>s?.toLowerCase().replace(/[^a-z0-9]/g,'');
  const demoDir=path.join(product,'src/demo');
  const titles=new Set(fs.readdirSync(demoDir).filter(n=>n.endsWith('.txt')).flatMap(n=>{
    const src=fs.readFileSync(path.join(demoDir,n),'utf8');
    return [clean(n.slice(0,-4)),clean(src.match(/^\s*title\s+(.*)/mi)?.[1])];
  }).filter(Boolean));
  const fixed=Array.from({length:142},(_,f)=>get('fixed',f+'.json'));
  for(const r of fixed)r.demoTitle=r.exactDemo||titles.has(clean(r.title))||titles.has(clean(games[r.f].sourceTitle));
  const plan=get('live','plan.json');
  assert.equal(new Set(plan.map(r=>r.f)).size,plan.length);
  assert.equal(plan.length,fixed.filter(r=>r.stage==='eligible').length);
  const pairs=[],failed=[],incomplete=[];
  for(const p of plan){
    const row=fixed[p.f],pair={...p,fast:row.fast,exactDemo:row.exactDemo,demoTitle:row.demoTitle,attribution:row.attribution};
    for(const arm of p.arms){
      const f=file('live',p.f+'-'+arm+'.json'),err=file('live',p.f+'-'+arm+'-error.json');
      if(fs.existsSync(err))failed.push(read(err));
      if(!fs.existsSync(f))continue;
      const r=read(f);
      assert(r.passed && r.gpu && r.gpuReceiptsIncludingWarmup>0 && r.inspection.staticPresets);
      assert.equal(r.arm,arm);assert.equal(r.index,p.level);
      assert.equal(r.sha256,row.sha256);assert.equal(r.seed,p.seed);
      assert.equal(r.duration,p.duration);assert.equal(r.baseEffort,p.effort);
      assert.equal(r.baseId,boardId(row.job.base));
      assert.equal(r.replay.invalid+r.replay.cacheHits,0);
      assert.equal(r.harderTotal,r.firstHarderByRole.cpu+r.firstHarderByRole.gpu);
      assert.equal(firstDisplayedQuartet(r.witnesses,r.baseEffort+1).fourth,r.firstFourMs);
      for(const w of r.witnesses)assert.equal(boardId(w.board),w.id);
      pair[arm]=r;
    }
    const {stock:a,final:b}=pair;
    if(!a||!b){incomplete.push(p);continue;}
    assert.deepEqual(a.hardware,b.hardware);assert.equal(a.workers,b.workers);
    assert.deepEqual(a.audit.seeds,b.audit.seeds);assert.equal(a.audit.transformCount,b.audit.transformCount);
    pairs.push(pair);
  }
  return {fixed,plan,pairs,failed,incomplete};
}
function summary({fixed,plan,pairs,failed,incomplete}){
  const valid=fixed.filter(r=>r.fixed.length);
  const split=(a,fn)=>({all:fn(a),fast:fn(a.filter(r=>r.fast)),fallback:fn(a.filter(r=>!r.fast)),
    noExactDemo:fn(a.filter(r=>!r.exactDemo)),noDemo:fn(a.filter(r=>!r.demoTitle)),
    demo:fn(a.filter(r=>r.demoTitle)),verified:fn(a.filter(r=>r.attribution!=='provisional'))});
  const run=a=>liveSummary(a),strict=a=>liveSummary(a,true);
  return {stages:countBy(fixed,r=>r.stage),planned:plan.length,failed:countBy(failed,r=>r.stage),missing:incomplete.length,
    fixed:split(valid,fixedSummary),live:split(pairs,run),full:split(pairs,strict),
    order: {stockFirst:run(pairs.filter(r=>r.arms[0]==='stock')),finalFirst:run(pairs.filter(r=>r.arms[0]==='final'))},
    active:run(pairs.filter(p=>p.stock.counters.gpu_attempts && p.final.counters.gpu_attempts)),
    errorFree:run(pairs.filter(p=>!p.stock.counters.gpu_errors&&!p.final.counters.gpu_errors)),
    mix:bootstrap(pairs),mixFull:bootstrap(pairs,true),concentration:sensitivity(pairs),concentrationFull:sensitivity(pairs,true)};
}
function table(pairs){
  return pairs.map(p=>{
    const a=single(p.stock),b=single(p.final),c=single(p.stock,true),d=single(p.final,true);
    return {f:p.f,game:p.title,level:p.level,base:p.effort,fastObserved:p.fast,identicalDemo:p.exactDemo,demoTitle:p.demoTitle,
      first:p.arms[0],seed:p.seed,budgetMs:p.duration,stockMs:a.ms,finalMs:b.ms,cappedRatio:a.wait/b.wait,
      stockGrids:a.grids,finalGrids:b.grids,stockPeak:a.best,finalPeak:b.best,
      stockFullMs:c.ms,finalFullMs:d.ms,stockFullGrids:c.grids,finalFullGrids:d.grids,stockFullPeak:c.best,finalFullPeak:d.best,
      stockFirstSecond:a.early[2],finalFirstSecond:b.early[2],stockCpu:a.cpu,finalCpu:b.cpu,stockGpu:a.gpu,finalGpu:b.gpu,
      stockGpuAttempts:a.attempts,finalGpuAttempts:b.attempts,stockGpuErrors:a.errors,finalGpuErrors:b.errors,
      stockReplays:a.replays,finalReplays:b.replays};
  });
}
function exportAll(data,report){
  const {fixed,plan,pairs,failed,incomplete}=data;
  assert(incomplete.every(p=>failed.some(e=>e.f===p.f)));
  fs.mkdirSync(evidence,{recursive:true});
  write('summary.json',report);
  write('plan.json',plan);
  const runs=['fixed','live'].flatMap(label=>fs.readdirSync(file(label)).filter(n=>n.endsWith('.jsonl')).map(n=>{
    const a=records(file(label,n));const {receipt,...start}=a[0];
    return {label,log:n,...start,finish:a.at(-1).time,complete:!!a.at(-1).complete};
  }));
  write('runs.json',runs);
  csv('paired.csv',table(pairs));
  csv('inventory.csv',fixed.map(r=>({f:r.f,game:r.title,attribution:r.attribution,sha256:r.sha256,
    sameDemo:r.exactDemo,demoTitle:r.demoTitle,levels:r.levels,inSize:r.inSize,stage:r.stage,selected:r.job?.id,fastObserved:r.fast,
    levelsCompared:r.fixed.length,retry:!!r.retried,live:!r.job?'':pairs.some(p=>p.f===r.f)?'paired':'incomplete',
    stockError:failed.find(e=>e.f===r.f&&e.arm==='stock')?.error.split('\n')[0].slice(0,200),
    finalError:failed.find(e=>e.f===r.f&&e.arm==='final')?.error.split('\n')[0].slice(0,200)})));
  csv('identical.csv',fixed.flatMap(r=>r.fixed.map(t=>({f:r.f,game:r.title,level:t.index,w:t.w,h:t.h,boardId:t.id,
    fastObserved:r.fast,stockMs:t.arms.stock?.ms,finalMs:t.arms.final?.ms,stockRepeat:t.arms.stock?.repeat,finalRepeat:t.arms.final?.repeat,
    status:t.arms.stock?.answer.status,expanded:t.arms.stock?.answer.expanded,effort:t.arms.stock?.answer.effort,
    matched:t.match,checkMatched:t.checkMatch,wallCutoff:t.wall,replayed:t.validated}))));
  writeLines('live.jsonl',pairs.flatMap(p=>p.arms.map(arm=>{
    const {inspection:i,witnesses,replay:r,...rest}=p[arm];
    return {...rest,inspection:{...i,jobs:undefined,harder:undefined},replay:{...r,backend:'packaged original Labs engine'},
      witnesses:witnesses.map(({board,solution,...w})=>w)};
  })));
}
if(require.main===module){
  const data=inspect(),report=summary(data);
  if(process.argv.includes('--export'))exportAll(data,report);
  console.log(JSON.stringify({planned:data.plan.length,failed:report.failed,overall:report.live.all,full:report.full.all,fast:report.live.fast.waitRatio,other:report.live.fallback.waitRatio}));
}
module.exports={file,read,get,records,csv,write,writeLines,inspect,summary,table,evidence};
