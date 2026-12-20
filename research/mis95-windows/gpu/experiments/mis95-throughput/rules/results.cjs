'use strict';
// Reconcile receipts offline. No game sources or generated solutions in exports.
const {fs,path,assert,read,hash,out,root}=require('../gallery/common.cjs');
const {inspect,records}=require('../gallery/results.cjs');
const {sum,count,median,liveSummary,single,bootstrap}=require('../gallery/metrics.cjs');
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const {firstDisplayedQuartet}=require('../../mis95-overnight-dec03/board-variety.cjs');
const file=(label,name)=>path.join(out,'rules-'+label,name);
const get=(label,f)=>read(file(label,f+'.json'));
const evidence=path.join(__dirname,'evidence');
const write=(name,body)=>fs.writeFileSync(path.join(evidence,name),body);
const json=(name,data)=>write(name,JSON.stringify(data,null,2)+'\n');
const csv=(name,rows)=>{
  const fields=Object.keys(rows[0]);
  const encode=v=>typeof v==='string'?'"'+v.replaceAll('"','""')+'"':v??'';
  write(name,[fields.join(','),...rows.map(r=>fields.map(k=>encode(r[k])).join(','))].join('\n')+'\n');
};
function runs(labels){
  return labels.flatMap(label=>fs.readdirSync(file(label,'')).filter(n=>n.endsWith('.jsonl')).map(n=>{
    const a=records(file(label,n));const {receipt,...start}=a[0];
    return {label,log:n,...start,finish:a.at(-1).time,complete:!!a.at(-1).complete,
      binaries:a[1].digest??a[1].provenance,options:a[1].options};
  }));
}
function profile(f,variant){
  const log=fs.readFileSync(file(variant==='dualcheck'?'dual':variant,f+'-'+variant+'.log'),'utf8');
  assert(!log.includes('Mismatch'));
  const [edges,visited,entered,handled,empty,hits,tests,tuples,ellipsis,changes,packed]=log.match(/rules ([\d ]+)/)[1].trim().split(' ').map(Number);
  const [probes,reused]=(log.match(/memo ([\d ]+)/)?.[1]||'0 0').trim().split(' ').map(Number);
  return {edges,visited,entered,handled,empty,hits,tests,tuples,ellipsis,changes,packed,probes,reused};
}
function fixedRows({fixed,pairs}){
  const games=[],boards=[],counts=[];
  for(const g of fixed.filter(x=>x.fixed.length)){
    const {f,title,fast}=g,live=pairs.some(p=>p.f===f);
    const variants=['index','wide','widecheck','verify','memo','tunedcheck','paired','dual'];
    const data=Object.fromEntries(variants.map(v=>[v,get(v,f)]));
    for(const [key,r] of Object.entries(data)){
      assert.equal(r.sha256,g.sha256);
      assert.equal(r.results.length,g.fixed.length,key);
    }
    const wide=fs.readFileSync(file('dual',f+'-dualcheck.log'),'utf8').includes('checked ');
    const rows=g.fixed.map((t,j)=>{
      const arms={};
      for(const r of Object.values(data)){
        assert.equal(r.results[j].id,t.id);
        Object.assign(arms,r.results[j].arms);
      }
      const a=t.arms.stock.answer;
      for(const v of Object.values(arms))assert.deepEqual(v.answer,a);
      return {f,game:title,level:t.index,w:t.w,h:t.h,live,fast,wide,boardId:t.id,status:a.status,
        expanded:a.expanded,effort:a.effort,answerHash:hash(JSON.stringify(a)),order:data.paired.results[j].order.join(' '),
        stock:arms.stock.ms,previous:arms.final.ms,index:arms.index.ms,wideMs:arms.wide.ms,memo:arms.memo.ms,sieve:arms.release.ms,release:arms.dual.ms};
    });
    boards.push(...rows);
    const total=k=>sum(rows,r=>r[k]);
    games.push({f,game:title,live,fast,wide,levels:rows.length,stock:total('stock'),previous:total('previous'),
      index:total('index'),wideMs:total('wideMs'),memo:total('memo'),sieve:total('sieve'),release:total('release'),speed:total('stock')/total('release')});
    for(const v of ['index','dualcheck'])counts.push({f,game:title,variant:v,...profile(f,v)});
  }
  return {games,boards,counts};
}
function fixedSummary(gs){
  const times=Object.fromEntries(['stock','previous','index','wideMs','memo','sieve','release'].map(k=>[k,sum(gs,g=>g[k])]));
  return {games:gs.length,levels:sum(gs,g=>g.levels),priorPath:count(gs,g=>g.fast),widePath:count(gs,g=>g.wide),...times,
    speed:times.stock/times.release,vsPrevious:times.previous/times.release,median:median(gs.map(g=>g.speed)),
    faster:count(gs,g=>g.speed>1),ten:count(gs,g=>g.speed>=10),abovePrevious:count(gs,g=>g.release<g.previous)};
}
function readPair(p,arm){
  const r=get('live',p.f+'-'+arm),a=p.stock;
  assert(r.passed && r.gpu && r.gpuReceiptsIncludingWarmup>0 && r.inspection.staticPresets);
  assert.equal(r.arm,arm);
  for(const k of ['index','seed','sha256','duration','workers','baseEffort','baseId','hardware'])assert.deepEqual(r[k],a[k],k);
  assert.deepEqual(r.audit.seeds,a.audit.seeds);assert.equal(r.audit.transformCount,a.audit.transformCount);
  assert.equal(r.replay.invalid+r.replay.cacheHits,0);
  assert.equal(r.harderTotal,r.firstHarderByRole.cpu+r.firstHarderByRole.gpu);
  assert.equal(firstDisplayedQuartet(r.witnesses,r.baseEffort+1).fourth,r.firstFourMs);
  for(const w of r.witnesses)assert.equal(boardId(w.board),w.id);
  return r;
}
function paired(data,games,partial=false){
  const plan=read(file('live','plan.json'));
  assert.deepEqual(plan.map(p=>p.f),data.pairs.map(p=>p.f));
  return data.pairs.flatMap((p,i)=>{
    if(partial && !plan[i].arms.every(v=>fs.existsSync(file('live',p.f+'-'+v+'.json'))))return [];
    const stock=readPair(p,'stock'),final=readPair(p,'rules');
    const wide=games.find(g=>g.f===p.f)?.wide;
    return [{...p,first:plan[i].arms[0],stock,final,oldStock:p.stock,previous:p.final,wide}];
  });
}
function liveTable(pairs){
  return pairs.map(p=>{
    const row={f:p.f,game:p.title,level:p.level,base:p.effort,seed:p.seed,first:p.first,budgetMs:p.duration,
      priorCompact:p.fast,compact:p.wide,demoMatch:p.demoTitle};
    for(const v of ['stock','previous','rules']){
      const r=v==='rules'?p.final:p[v],a=single(r),b=single(r,true);
      for(const [k,x] of Object.entries({Ms:a.ms,Grids:a.grids,Peak:a.best,FullMs:b.ms,FullGrids:b.grids,
          FullPeak:b.best,FirstSecond:a.early[2],Cpu:a.cpu,Gpu:a.gpu,GpuAttempts:a.attempts,GpuErrors:a.errors,Replays:a.replays}))
        row[v+k]=x;
    }
    return {...row,ratio:single(p.stock).wait/single(p.final).wait};
  });
}
function liveReport(pairs){
  const vsPrevious=pairs.map(p=>({...p,stock:p.previous}));
  const drift=pairs.map(p=>({stock:p.oldStock,final:p.stock}));
  const split=a=>({all:liveSummary(a),previousFast:liveSummary(a.filter(p=>p.fast)),previousInterpreter:liveSummary(a.filter(p=>!p.fast)),
    newlyCompact:liveSummary(a.filter(p=>p.wide&&!p.fast)),interpreter:liveSummary(a.filter(p=>!p.wide)),
    noDemo:liveSummary(a.filter(p=>!p.demoTitle)),refined:liveSummary(a,true),intervals:bootstrap(a),refinedIntervals:bootstrap(a,true)});
  return {fresh:split(pairs),historical:split(vsPrevious),controlDrift:liveSummary(drift)};
}
function exportAll(){
  const data=inspect(),{games,boards,counts}=fixedRows(data),pairs=paired(data,games);
  assert.equal(boards.length,260);assert.equal(pairs.length,65);
  const generated=pairs.flatMap(p=>{
    const r=get('generated',p.f);
    const ids=new Set([...p.stock.witnesses,...p.final.witnesses].map(w=>w.id));
    assert.deepEqual(new Set(r.results.map(t=>t.id)),ids);
    return r.results.map(t=>{
      assert.deepEqual(t.arms.stock.answer,t.arms.dualcheck.answer);
      const a=t.arms.stock.answer;
      return {f:p.f,game:p.title,origin:t.origin,level:t.index,boardId:t.id,status:a.status,
        expanded:a.expanded,effort:a.effort,answerHash:hash(JSON.stringify(a))};
    });
  });
  fs.mkdirSync(evidence,{recursive:true});
  csv('generated.csv',generated);
  csv('boards.csv',boards);csv('games.csv',games);csv('counters.csv',counts);csv('paired.csv',liveTable(pairs));
  const stats=Object.fromEntries(['index','dualcheck'].map(v=>[v,Object.fromEntries(Object.keys(counts[0]).slice(3)
    .map(k=>[k,sum(counts.filter(t=>t.variant===v),t=>t[k])]))]));
  const fixed={all:fixedSummary(games),liveTitles:fixedSummary(games.filter(g=>g.live)),
    interpreter:fixedSummary(games.filter(g=>!g.wide)),compact:fixedSummary(games.filter(g=>g.wide))};
  json('summary.json',{fixed,stats,live:liveReport(pairs),generated:{games:new Set(generated.map(g=>g.f)).size,
    count:generated.length,solved:count(generated,g=>g.status==='solved')}});
  json('runs.json',runs(['inputs','index','widecheck','wide','verify','memo','tunedcheck','paired','dual','live','generated']));
  json('worker.json',read(path.join(root,'build/mis95-rules/provenance.json')));
  write('live.jsonl',pairs.flatMap(p=>[p.stock,p.final].map(({inspection:i,witnesses,replay:r,...rest})=>
    JSON.stringify({...rest,inspection:{...i,jobs:undefined,harder:undefined},replay:{...r,backend:'packaged original Labs engine'},
      witnesses:witnesses.map(({board,solution,...w})=>w)}))).join('\n')+'\n');
}
if(require.main===module){
  if(process.argv.includes('--export'))exportAll();
  else if(process.argv.includes('--fixed')){
    const {games}=fixedRows(inspect());console.log(fixedSummary(games),fixedSummary(games.filter(g=>g.live)));
  }else{
    const rows=paired(inspect(),[],true);
    if(rows.length)console.log(liveSummary(rows));
  }
}
module.exports={fixedRows,fixedSummary,paired,liveReport,liveTable};
