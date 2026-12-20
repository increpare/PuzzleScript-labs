'use strict';
const sum=(a,f)=>a.reduce((s,r)=>s+f(r),0);
const ratio=(x,y)=>y?x/y:null;
const count=(a,f)=>a.filter(f).length;
function median(xs){
  if(!xs.length)return null;
  const a=xs.slice().sort((x,y)=>x-y);
  return (a[(a.length-1)>>1]+a[a.length>>1])/2;
}
function compare(rows,score){
  const better=count(rows,r=>score(r)>0),worse=count(rows,r=>score(r)<0);
  return {better,worse,tied:rows.length-better-worse};
}
function fixedSummary(gs){
  const all=gs.flatMap(g=>g.fixed);
  const matched=t=>t.match&&!t.wall;
  const subset=gs.map(g=>{
    const a=g.fixed.filter(matched);
    return {f:g.f,n:a.length,stock:sum(a,t=>t.arms.stock.ms),final:sum(a,t=>t.arms.final.ms)};
  }).filter(g=>g.n);
  const timed=all.filter(matched);
  const stock=sum(subset,g=>g.stock),final=sum(subset,g=>g.final);
  return {titles:gs.length,attempted:all.length,wall:count(all,t=>t.wall),unequal:count(all,t=>!t.wall&&!t.match),
    timed:timed.length,measuredTitles:subset.length,solved:count(timed,t=>t.arms.stock.answer.status==='solved'),
    stock,final,speed:ratio(stock,final),medianGame:median(subset.map(g=>g.stock/g.final)),
    medianLevel:median(timed.map(t=>t.arms.stock.ms/t.arms.final.ms)),games:compare(subset,g=>g.stock-g.final),
    faster10:count(subset,g=>g.stock>=10*g.final),
    unconfirmed:count(all,t=>!t.checkMatch&&!t.checkWall&&!t.wall),
    timedOutChecks:count(all,t=>t.checkWall),unstable:count(all,t=>t.unstable),invalid:count(all,t=>t.validated===false)};
}
function single(r,full=false){
  const inspect=r.inspection;
  const ms=full?inspect.completeFourth:r.firstFourMs;
  const best=full?inspect.completeTop:inspect.top8;
  return {ms,wait:ms??r.duration,grids:full?inspect.complete:r.harderTotal,
    best:best[0]??0,top8:sum(best,x=>x)/(8*r.baseEffort),cpu:r.firstHarderByRole.cpu,gpu:r.firstHarderByRole.gpu,
    early:r.earlyHarder.map(b=>b.cpu+b.gpu),replays:r.replay.checked,attempts:r.counters.gpu_attempts,
    errors:r.counters.gpu_errors,cpuRequests:r.counters.cpu_assessments};
}
function liveSummary(pairs,full=false){
  const rows=pairs.map(p=>({a:single(p.stock,full),b:single(p.final,full)}));
  const arm=a=>({meanMs:ratio(sum(a,r=>r.wait),a.length),medianMs:median(a.map(r=>r.wait)),miss:count(a,r=>r.ms===null),
    zero:count(a,r=>r.grids===0),grids:sum(a,r=>r.grids),medianGrids:median(a.map(r=>r.grids)),
    relativeTop8:ratio(sum(a,r=>r.top8),a.length),medianTop8:median(a.map(r=>r.top8)),...(full?{}:{
      cpu:sum(a,r=>r.cpu),gpu:sum(a,r=>r.gpu),early:[0,1,2,3].map(i=>sum(a,r=>r.early[i])),
      replays:sum(a,r=>r.replays),attempts:sum(a,r=>r.attempts),errors:sum(a,r=>r.errors),cpuRequests:sum(a,r=>r.cpuRequests)})});
  const stock=arm(rows.map(r=>r.a)),final=arm(rows.map(r=>r.b));
  const both=rows.filter(({a,b})=>a.ms!==null&&b.ms!==null);
  const any=rows.filter(({a,b})=>a.ms!==null||b.ms!==null);
  const pos=rows.filter(({a,b})=>a.grids&&b.grids);
  return {n:rows.length,stock,final,waitRatio:ratio(stock.meanMs,final.meanMs),medianRatio:median(rows.map(({a,b})=>a.wait/b.wait)),
    yieldRatio:ratio(final.grids,stock.grids),wait:compare(rows,r=>r.a.wait-r.b.wait),
    yield:compare(rows,r=>r.b.grids-r.a.grids),peak:compare(rows,r=>r.b.best-r.a.best),
    bothPositive:pos.length,peakBoth:compare(pos,r=>r.b.best-r.a.best),medianYieldBoth:median(pos.map(r=>r.b.grids/r.a.grids)),
    both:both.length,neither:rows.length-any.length,stockOnly:any.length-finalCount(rows),
    finalOnly:any.length-(rows.length-stock.miss),bothWait:compare(both,r=>r.a.wait-r.b.wait),
    medianBoth:median(both.map(r=>r.a.wait/r.b.wait)),medianAny:median(any.map(r=>r.a.wait/r.b.wait)),
    atLeastTen:count(rows,r=>r.a.wait>=10*r.b.wait)};
}
function finalCount(rows){return count(rows,r=>r.b.ms!==null);}
function sensitivity(pairs,full=false){
  if(pairs.length<2)return null;
  const rows=pairs.map(p=>({f:p.f,title:p.title,a:single(p.stock,full),b:single(p.final,full)}));
  const gain=sum(rows,r=>r.b.grids-r.a.grids);
  const gainOrder=rows.slice().sort((x,y)=>(y.b.grids-y.a.grids)-(x.b.grids-x.a.grids));
  const top=gainOrder.slice(0,5).map(r=>({f:r.f,title:r.title,change:r.b.grids-r.a.grids,timeSaved:r.a.wait-r.b.wait}));
  const remaining=gainOrder.slice(5);
  const omitted=rows.map(({f})=>{
    const sub=rows.filter(r=>r.f!==f);
    return {f,wait:ratio(sum(sub,r=>r.a.wait),sum(sub,r=>r.b.wait)),yield:ratio(sum(sub,r=>r.b.grids),sum(sub,r=>r.a.grids))};
  });
  const range=key=>[Math.min(...omitted.map(r=>r[key])),Math.max(...omitted.map(r=>r[key]))];
  return {top,fraction:ratio(sum(top,t=>t.change),gain),omitOneWait:range('wait'),omitOneYield:range('yield'),
    remainingYield:ratio(sum(remaining,r=>r.b.grids),sum(remaining,r=>r.a.grids))};
}
function bootstrap(pairs,full=false){
  if(!pairs.length)return null;
  // Resample whole paired games. This quantifies sensitivity to game mix,
  // conditional on the recorded seeds and this machine.
  let state=730241;
  const next=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const a=pairs.map(p=>[single(p.stock,full),single(p.final,full)]);
  const waits=[],yields=[],more=[];
  for(let i=0;i<20000;i++){
    let t=0,u=0,x=0,y=0,m=0;
    for(let j=0;j<a.length;j++){
      const [b,c]=a[Math.floor(next()*a.length)];
      t+=b.wait;u+=c.wait;x+=b.grids;y+=c.grids;
      m+=Number(c.ms!==null)-Number(b.ms!==null);
    }
    waits.push(t/u);if(x)yields.push(y/x);more.push(m/a.length);
  }
  const limits=a=>{a.sort((x,y)=>x-y);return [a[Math.floor(a.length*.025)],a[Math.floor(a.length*.975)]];};
  return {time:limits(waits),grids:limits(yields),fraction:limits(more)};
}
module.exports={sum,count,median,compare,fixedSummary,single,liveSummary,bootstrap,sensitivity};
