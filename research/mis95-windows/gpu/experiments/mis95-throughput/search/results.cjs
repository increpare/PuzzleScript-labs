'use strict';
const {fs,path,assert,read,hash,gallery,source,data,get,release,preview,verify}=require('./common.cjs');
const {pairs,summary,timing}=require('./metrics.cjs');
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const {firstDisplayedQuartet}=require('../../mis95-overnight-dec03/board-variety.cjs');
const {liveSummary}=require('../gallery/metrics.cjs');
const schedule=require('./plan.json');
const target=path.join(__dirname,'evidence');
function csv(name,rs){
  const fields=[...new Set(rs.flatMap(r=>Object.keys(r)))];
  const enc=x=>typeof x==='string'?'"'+x.replaceAll('"','""')+'"':x??'';
  fs.writeFileSync(path.join(target,name),[fields.join(','),...rs.map(r=>fields.map(k=>enc(r[k])).join(','))].join('\n')+'\n');
}
function json(name,data){fs.writeFileSync(path.join(target,name),JSON.stringify(data,null,2)+'\n');}
function runs(mode){
  return fs.readdirSync(data(mode)).filter(n=>n.endsWith('.jsonl')).map(n=>{
    const log=fs.readFileSync(path.join(data(mode),n),'utf8').trim().split('\n').map(l=>JSON.parse(l));
    const {pid,time,hardware,until,digest,cuda}=log[0];
    return {mode,log:n,pid,time,hardware,until,digest,cuda,worker:log[1].worker,
      finish:log.at(-1).time,complete:!!log.at(-1).complete,error:log.at(-1).error?.split('\n')[0],
      schedule:log.find(r=>r.schedule)?.schedule,builds:log.find(r=>r.builds)?.builds};
  });
}
function inspect(mode,partial=false){
  const plan=get(mode,'plan'),all=[],failures=[];
  const pilot=mode.startsWith('pilot');
  const latest=runs(mode).at(-1);
  assert.equal(latest.schedule,hash(JSON.stringify(plan)));
  if(!pilot){
    assert.deepEqual(latest.builds,require('./freeze.json').builds);
    const chosen=mode==='holdout'?get('starts','eligible'):gallery;
    assert.deepEqual(plan.map(q=>q.sha256),chosen.flatMap(q=>[q.sha256,q.sha256]));
  }
  for(const p of plan){
    const rs=[];
    for(const arm of p.arms){
      const name=[p.f,p.round,arm].join('-');
      if(!fs.existsSync(path.join(data(mode),name+'.json'))){
        if(!partial){
          const {f,round,title,phase,error}=get(mode,name+'-error');
          assert.equal(f,p.f);
          failures.push({mode,f,round,title,arm,phase,error:error.split('\n')[0]});
        }
        continue;
      }
      const r=get(mode,name),a=rs[0]||r;
      assert.equal(r.inspection.release,latest.builds[arm]);
      assert(r.passed&&r.gpu&&r.gpuReceiptsIncludingWarmup>0&&r.inspection.staticPresets);
      assert.equal(r.replay.invalid+r.replay.cacheHits,0);
      assert.equal(r.workers,7);assert.equal(r.round,p.round+1);assert.equal(r.index,p.level);
      assert.equal(r.seed,p.seed);assert.equal(r.sha256,p.sha256);assert.equal(r.baseId,boardId(p.job.base));
      assert.equal(r.arm,arm);assert.equal(r.duration,p.duration);assert.equal(r.baseEffort,p.effort);
      assert.deepEqual(r.hardware,a.hardware);if(rs.length)assert.deepEqual(r.audit.seeds,a.seeds);
      assert.equal(firstDisplayedQuartet(r.witnesses,r.baseEffort+1).fourth,r.firstFourMs);
      for(const w of r.witnesses)assert.equal(boardId(w.board),w.id);
      if(p.round&&r.firstFourMs===null)assert(r.stopMs>=r.duration);
      const {f,game,index,baseId,baseEffort,workers,hardware,seed,sha256,duration,gpu,stopMs,gpuReceiptsIncludingWarmup,
        firstFourMs,harderTotal,firstHarderByRole,earlyHarder,counters,replay,inspection,audit,witnesses}=r;
      const {release,top8,complete,completeFourth,completeTop,search,slots,primary}=inspection;
      rs.push({mode,f,game,arm,round:p.round,first:p.arms[0],index,baseId,baseEffort,workers,hardware,seed,sha256,duration,
        gpu,stopMs,gpuReceiptsIncludingWarmup,firstFourMs,harderTotal,firstHarderByRole,earlyHarder,counters,
        replay:{checked:replay.checked,invalid:replay.invalid,cacheHits:replay.cacheHits},
        inspection:{release,top8,complete,completeFourth,completeTop,search,slots,primary},seeds:audit.seeds,preset:audit.preset,
        witnesses:witnesses.map(({board,solution,...w})=>w)});
    }
    all.push(...rs);
  }
  const valid=Object.values(Object.groupBy(all,x=>x.f)).filter(rs=>rs.length===(pilot?plan[0].arms.length:4)).flat();
  return {all,valid,failures,plan};
}
function table(g){
  const r={f:g.f,game:g.title,level:g.rounds[0].stock.index,base:g.rounds[0].stock.baseEffort};
  for(const [arm,key] of [['stock','before'],['final','after']]){
    const a=g.rounds[0][arm],b=g.rounds[1][arm];
    Object.assign(r,{[key+'Ms1']:a.firstFourMs,[key+'Ms2']:b.firstFourMs,[key+'MeanMs']:g[key],
      [key+'Grids']:a.harderTotal,[key+'Refined']:a.inspection.complete,[key+'Peak']:a.inspection.completeTop[0]||0,
      [key+'CPU']:a.firstHarderByRole.cpu,[key+'GPU']:a.firstHarderByRole.gpu});
  }
  return {...r,ratio:g.before/g.after,...g.rounds[0].final.inspection.search};
}
function exportAll(){
  const frozen=require('./freeze.json');
  assert.equal(verify(release),frozen.builds.before);
  assert.equal(verify(preview),frozen.builds.after);
  assert.equal(hash(JSON.stringify(schedule)),frozen.plan);
  fs.mkdirSync(target,{recursive:true});
  const report={},logs=[],errors=[],pilot=[],tried=new Set();
  for(const mode of ['pilot1','pilot2','pilot3']){
    const {all,plan}=inspect(mode);
    for(const r of all){
      tried.add(r.f);
      pilot.push({mode,f:r.f,game:r.game,arm:r.arm,seed:r.seed,ms:r.firstFourMs,grids:r.harderTotal,
        refined:r.inspection.complete,peak:r.inspection.completeTop[0]||0,...r.inspection.search});
    }
    report[mode]={};
    for(const v of plan[0].arms){
      const ps=plan.map(p=>({stock:all.find(x=>x.f===p.f&&x.arm===plan[0].arms[0]),final:all.find(x=>x.f===p.f&&x.arm===v)}));
      report[mode][v]={...timing(ps),output:liveSummary(ps).final.grids,refined:liveSummary(ps,true).final.grids};
    }
  }
  csv('pilot.csv',pilot);
  for(const mode of ['gallery','holdout']){
    const {valid,all,plan,failures}=inspect(mode);
    logs.push(...all);errors.push(...failures);
    assert.equal(all.length+failures.length,plan.length*2);
    report[mode]={planned:plan.length/2,failures:failures.length,...summary(valid)};
    if(mode==='gallery')report.outsidePilot=summary(valid.filter(r=>!tried.has(r.f)));
    csv(mode+'.csv',pairs(valid).map(table));
    if(mode==='holdout'){
      const rows=schedule.sample.map(p=>{
        const r=get('starts',p.f);assert.equal(r.sha256,p.sha256);
        return {f:p.f,game:r.title,sha256:p.sha256,family:p.family,stage:r.stage,effort:r.effort,level:r.level,
          paired:valid.some(x=>x.f===p.f),failed:failures.filter(x=>x.f===p.f).map(x=>x.phase).join(' '),
          problem:r.error?.split('\n')[0]||failures.find(x=>x.f===p.f)?.error};
      });
      csv('eligibility.csv',rows);json('eligibility.json',rows);
    }
  }
  json('failures.json',errors);
  const interrupted=[];
  for(const mode of ['gallery','holdout']){
    const dir=data(mode);
    for(const name of fs.readdirSync(dir).filter(n=>n.includes('.gpu-errors-'))){
      const {arm,f,round,game,seed,counters,firstFourMs,harderTotal,replay,inspection}=read(path.join(dir,name));
      interrupted.push({name,mode,arm,f,round:round-1,game,seed,counters,firstFourMs,harderTotal,checked:replay.checked,
        refined:inspection.complete,release:inspection.release});
    }
  }
  json('superseded.json',interrupted);
  const pos=process.argv.indexOf('--smoke');
  if(pos>=0){
    const {receipt,result,...info}=read(process.argv[pos+1]);
    assert(info.passed&&!info.expired&&info.build==='mis95-search-desktop');
    const {proofs,replay,...status}=result;
    const {backend,...verified}=replay;
    json('smoke.json',{...info,result:{...status,replay:verified}});
    json('desktop.json',read(path.join(preview,'../../../../mis95-search-desktop/provenance.json')));
  }
  fs.writeFileSync(path.join(target,'live.jsonl'),logs.map(r=>JSON.stringify(r)).join('\n')+'\n');
  json('runs.json',['pilot1','pilot2','pilot3','starts','gallery','holdout'].flatMap(runs));
  json('summary.json',report);
}
if(require.main===module)exportAll();
module.exports={inspect,exportAll,table,runs};
