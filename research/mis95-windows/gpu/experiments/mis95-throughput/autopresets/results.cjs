'use strict';
const {fs,path,assert,read,hash,games,sourceOf,source,gallery,data,get,root,release,manifest,verify}=require('./common.cjs');
const {summary,table,samples,allocation,coverage,family,additions}=require('./metrics.cjs');
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const {firstDisplayedQuartet}=require('../../mis95-overnight-dec03/board-variety.cjs');
const {liveSummary}=require('../gallery/metrics.cjs');
const frozen=require('./freeze.json'),split=require('./holdout.json');
const evidence=path.join(__dirname,'evidence');
const file=(mode,name)=>path.join(data(mode),name);
const write=(name,body)=>fs.writeFileSync(path.join(evidence,name),body);
const json=(name,r)=>write(name,JSON.stringify(r,null,2)+'\n');
const csv=(name,rows)=>{
  const fields=[...new Set(rows.flatMap(r=>Object.keys(r)))];
  const encode=v=>typeof v==='string'?'"'+v.replaceAll('"','""')+'"':v??'';
  write(name,[fields.join(','),...rows.map(r=>fields.map(k=>encode(r[k])).join(','))].join('\n')+'\n');
};
function runs(labels){
  return labels.flatMap(label=>fs.readdirSync(data(label)).filter(n=>n.endsWith('.jsonl')).map(n=>{
    const a=fs.readFileSync(file(label,n),'utf8').trim().split('\n').map(l=>JSON.parse(l));
    const {hardware,pid,time,until,digest,cuda}=a[0];
    return {label,log:n,hardware,pid,time,until,digest,cuda,worker:a[1].worker,finish:a.at(-1).time,complete:!!a.at(-1).complete,
      error:a.at(-1).error?.split('\n')[0],builds:a[2]?.builds,schedule:a[2]?.schedule};
  }));
}
function check(p,r,arm,mode){
  assert(r.passed&&r.gpu&&r.gpuReceiptsIncludingWarmup>0&&r.inspection.staticPresets);
  assert.equal(r.arm,arm);assert.equal(r.index,p.level);
  assert.equal(r.sha256,p.sha256);assert.equal(r.seed,p.seed);
  assert.equal(r.duration,p.duration);assert.equal(r.baseEffort,p.effort);
  assert.equal(r.baseId,boardId(p.job.base));
  assert.equal(r.replay.invalid+r.replay.cacheHits,0);
  assert.equal(r.harderTotal,r.firstHarderByRole.cpu+r.firstHarderByRole.gpu);
  assert.equal(firstDisplayedQuartet(r.witnesses,r.baseEffort+1).fourth,r.firstFourMs);
  for(const w of r.witnesses)assert.equal(boardId(w.board),w.id);
  if(mode!=='pilot')assert.equal(r.inspection.release,frozen.builds[arm]);
}
function inspect(mode,partial=false){
  const plan=get(mode,'plan'),all=[],missing=[],work=[];
  const official=mode==='holdout'?get('starts','eligible'):gallery;
  if(mode!=='pilot')assert.deepEqual(plan.map(p=>p.sha256),official.map(p=>p.sha256));
  for(const p of plan){
    const arms={};
    for(const v of p.arms){
      const name=p.f+'-'+v;
      if(!fs.existsSync(file(mode,name+'.json'))){
        if(!partial)missing.push(get(mode,name+'-error'));
        continue;
      }
      const r=arms[v]=get(mode,name);
      check(p,r,v,mode);
    }
    if(Object.keys(arms).length!==p.arms.length)continue;
    for(const [v,r] of Object.entries(arms)){
      assert.deepEqual(r.hardware,arms.before.hardware);
      assert.deepEqual(r.audit.seeds,arms.before.audit.seeds);
      assert.equal(r.workers,arms.before.workers);
      for(const t of r.inspection.presets)work.push({mode,f:p.f,arm:v,type:family(t.id),...t});
    }
    all.push({...p,...arms});
  }
  const pairs=v=>all.map(p=>({...p,stock:p.before,final:p[v]}));
  return {all,plan,missing,work,pairs};
}
function slim(r){
  const {inspection:i,witnesses,replay,counters,game,arm,f,index,baseId,baseEffort,audit,workers,seed,sha256,began,finished,hardware,duration,
    gpu,gpuReceiptsIncludingWarmup,stopMs,harderTotal,firstFourMs,firstHarderByRole,earlyHarder,passed}=r;
  return {game,arm,f,index,baseId,baseEffort,audit,workers,seed,sha256,began,finished,hardware,duration,gpu,gpuReceiptsIncludingWarmup,
    stopMs,harderTotal,firstFourMs,firstHarderByRole,earlyHarder,passed,counters,
    inspection:{release:i.release,staticPresets:i.staticPresets,complete:i.complete,completeFourth:i.completeFourth,
      completeTop:i.completeTop,top8:i.top8},replay:{checked:replay.checked,invalid:replay.invalid,cacheHits:replay.cacheHits},
    witnesses:witnesses.map(({board,solution,...w})=>w)};
}
function exportAll(){
  fs.mkdirSync(evidence,{recursive:true});
  assert.equal(frozen.split,hash(JSON.stringify(split)));
  assert.equal(verify(release),frozen.builds.before);
  const after=path.join(root,'build/mis95-auto/win-unpacked/resources/app');
  assert.equal(verify(after),frozen.builds.after);
  const analysis={};
  for(const name of ['mis_optimizer_bundle.js','mis_analysis_bundle.js','mis_transform_analysis.js']){
    const key='engine/src/js/mis/'+name;
    const digest=manifest(release)[key];
    assert(digest && manifest(after)[key]===digest);
    analysis[name]=digest;
  }
  const report={analysis},work=[],logs=[];
  const probes=['before','combo'].flatMap(v=>gallery.flatMap(p=>get('probe-'+v,p.f).rows.map(({examples,...r})=>({variant:v,f:p.f,game:p.title,...r}))));
  csv('probe.csv',probes);
  const valid=probes.filter(r=>!r.errors);
  const types=Object.values(Object.groupBy(valid,r=>r.variant+'/'+r.type)).map(rs=>({variant:rs[0].variant,type:rs[0].type,...samples(rs)}));
  csv('families.csv',types);
  report.probe={invalid:probes.length-valid.length,before:samples(valid.filter(r=>r.variant==='before')),
    combo:samples(valid.filter(r=>r.variant==='combo')),newPresets:samples(valid.filter(r=>r.variant==='combo'&&additions.has(r.id)))};
  const pilot=inspect('pilot');
  assert.equal(pilot.all.length,12);
  report.pilot=Object.fromEntries(['rank','combo','guided'].map(v=>[v,liveSummary(pilot.pairs(v))]));
  csv('pilot.csv',pilot.all.flatMap(p=>p.arms.map(v=>({f:p.f,game:p.title,arm:v,ms:p[v].firstFourMs,grids:p[v].harderTotal,full:p[v].inspection.complete,peak:p[v].inspection.completeTop[0]||0}))));
  for(const mode of ['gallery','holdout']){
    const {plan,all,missing,work:entries,pairs}=inspect(mode);
    const measured=pairs('after');
    assert.equal(plan.length,all.length+new Set(missing.map(x=>x.f)).size);
    report[mode]={planned:plan.length,failures:missing.length,...summary(measured)};
    // Post-hoc check prompted by the Action pruning audit. Match only
    // explicit standalone declarations before the OBJECTS section.
    const noAction=measured.filter(p=>/^\s*noaction\s*$/im.test(source(p).split(/^\s*objects\b/im)[0]));
    report[mode+'NoAction']={ids:noAction.map(p=>p.f),all:liveSummary(noAction),strict:liveSummary(noAction,true)};
    if(mode==='gallery'){
      const training=new Set(pilot.all.map(p=>p.f));
      report.outsidePilot=liveSummary(measured.filter(p=>!training.has(p.f)));
      report.vsArchivedStock=liveSummary(measured.map(p=>({...p,stock:read(path.join(data('gallery'),'../rules-live',p.f+'-stock.json'))})));
    }
    csv(mode+'.csv',table(measured));
    logs.push(...all.flatMap(p=>p.arms.map(v=>({mode,...slim(p[v])}))));
    work.push(...entries);
    if(mode==='holdout'){
      // Post-hoc sensitivity only. Do not remove any of these games from
      // the frozen holdout, even when a series spans multiple authors.
      const clean=s=>(s||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
      const author=s=>clean(s.match(/^\s*author[ \t]+(.+)$/mi)?.[1]);
      const known=new Set(games.flatMap((g,i)=>[clean(g.author),author(sourceOf(i))]));
      const rows=split.sample.map(p=>{
        const r=get('starts',p.f);
        const by=author(source(p)),differentAuthor=!!by&&!known.has(by);
        return {f:p.f,game:r.title,family:p.family,sha256:r.sha256,stage:r.stage,level:r.level,effort:r.effort,
          differentAuthor,
          paired:all.some(q=>q.f===p.f),before:missing.find(x=>x.f===p.f&&x.arm==='before')?.error.split('\n')[0],
          after:missing.find(x=>x.f===p.f&&x.arm==='after')?.error.split('\n')[0]};
      });
      csv('eligibility.csv',rows);
      json('eligibility.json',rows);
      report.otherAuthors=liveSummary(measured.filter(p=>rows.find(r=>r.f===p.f).differentAuthor));
      report.otherAuthorsStrict=liveSummary(measured.filter(p=>rows.find(r=>r.f===p.f).differentAuthor),true);
    }
  }
  csv('allocation.csv',allocation(work));
  report.coverage=coverage(work);
  csv('per-preset.csv',work);
  write('live.jsonl',logs.map(l=>JSON.stringify(l)).join('\n')+'\n');
  json('runs.json',runs(['models','probe-before','probe-combo','pilot','starts','gallery','holdout']));
  json('summary.json',report);
  if(fs.existsSync(data('diagnose'))){
    const checks=fs.readdirSync(data('diagnose')).filter(n=>n.endsWith('-check.json')).map(n=>read(file('diagnose',n)));
    json('diagnosis.json',{runs:runs(['diagnose']),checks});
  }
  const smoke=process.argv.indexOf('--smoke');
  if(smoke>=0){
    const {receipt,result,...info}=read(process.argv[smoke+1]);
    assert(info.passed&&!info.expired&&info.build==='mis95-auto');
    const {proofs,replay,...status}=result;
    const {backend,...verified}=replay;
    json('smoke.json',{...info,result:{...status,replay:verified}});
  }
}
if(require.main===module){
  if(process.argv.includes('--export'))exportAll();
  else{
    const mode=process.argv[2]||'gallery',rows=inspect(mode,true).pairs('after');
    if(rows.length)console.log(liveSummary(rows));
  }
}
module.exports={inspect,exportAll};
