'use strict';
const {sum,count,median,compare,liveSummary,single,bootstrap,sensitivity}=require('../gallery/metrics.cjs');
const additions=new Set(['detour','retreat','remix','surface','landscape','tandem']);
const family=id=>id.split('-')[0];
function difficulty(pairs){
  // Distinct contents only. Top eight records don't establish separation.
  return [2,5,10,20,50].map(multiple=>{
    const hits=(arm,rank)=>count(pairs,p=>p[arm].inspection.completeTop[rank-1]>=multiple*p[arm].baseEffort);
    return {multiple,oneBefore:hits('stock',1),oneAfter:hits('final',1),fourBefore:hits('stock',4),fourAfter:hits('final',4)};
  });
}
function summary(pairs){
  const first=(p,arm)=>single(p[arm]).early[2];
  return {all:liveSummary(pairs),strict:liveSummary(pairs,true),sensitivity:sensitivity(pairs),
    intervals:bootstrap(pairs),strictIntervals:bootstrap(pairs,true),difficulty:difficulty(pairs),
    topEight:compare(pairs,p=>single(p.final,true).top8-single(p.stock,true).top8),
    firstSecond:compare(pairs,p=>first(p,'final')-first(p,'stock')),
    firstBefore:liveSummary(pairs.filter(p=>p.arms[0]==='before')),
    firstAfter:liveSummary(pairs.filter(p=>p.arms[0]==='after')),
    bothManual:count(pairs,p=>p.stock.audit.preset!=='auto'&&p.final.audit.preset!=='auto'),
    menuBefore:median(pairs.map(p=>p.stock.audit.transformCount)),menuAfter:median(pairs.map(p=>p.final.audit.transformCount)),
    avgStopBefore:sum(pairs,p=>p.stock.stopMs)/pairs.length,avgStopAfter:sum(pairs,p=>p.final.stopMs)/pairs.length};
}
function table(pairs){
  return pairs.map(p=>{
    const row={f:p.f,game:p.title,level:p.level,base:p.effort,seed:p.seed,first:p.arms[0],capMs:p.duration};
    for(const [v,r] of [['before',p.stock],['after',p.final]]){
      const a=single(r),b=single(r,true);
      for(const [k,x] of Object.entries({Menu:r.audit.transformCount,Ms:a.ms,Grids:a.grids,Peak:a.best,FullMs:b.ms,FullGrids:b.grids,
          FullPeak:b.best,FirstSecond:a.early[2],Cpu:a.cpu,Gpu:a.gpu,GpuAttempts:a.attempts,GpuErrors:a.errors,Replays:a.replays}))
        row[v+k]=x;
    }
    return {...row,speed:single(p.stock).wait/single(p.final).wait};
  });
}
function samples(rows){
  const total=k=>sum(rows,r=>r[k]||0);
  return {games:new Set(rows.map(r=>r.f)).size,programs:rows.length,noEdit:count(rows,r=>!r.unique),
    draws:total('trials'),unchanged:total('noop'),unique:total('unique'),large:total('distinct'),scored:total('scored'),
    solved:total('solved'),harder:total('hard'),timeouts:total('timeout'),editMs:total('ms'),assessmentMs:total('edits')};
}
function allocation(data){
  return Object.values(Object.groupBy(data,r=>[r.mode,r.arm,r.role,r.type].join('/'))).map(xs=>{
    const {mode,arm,role,type}=xs[0];
    return {mode,arm,role,type,games:new Set(xs.map(x=>x.f)).size,pulls:sum(xs,x=>x.pulls),workerMs:sum(xs,x=>x.ms),
      reward:sum(xs,x=>x.reward),creditedGames:new Set(xs.filter(x=>x.reward>0).map(x=>x.f)).size};
  });
}
function coverage(data){
  return Object.values(Object.groupBy(data,r=>[r.mode,r.arm].join('/'))).map(xs=>{
    const menus=Object.values(Object.groupBy(xs,r=>r.f)).map(rows=>({
      count:new Set(rows.map(r=>r.id)).size,
      tried:new Set(rows.filter(r=>r.pulls>0).map(r=>r.id)).size
    }));
    return {mode:xs[0].mode,arm:xs[0].arm,menus:menus.length,
      total:sum(menus,m=>m.count),tried:sum(menus,m=>m.tried),complete:count(menus,m=>m.count===m.tried),
      pulls:sum(xs,r=>r.pulls),workerMs:sum(xs,r=>r.ms),newMs:sum(xs,r=>additions.has(r.id)?r.ms:0),
      newCredited:new Set(xs.filter(r=>additions.has(r.id)&&r.reward>0).map(r=>r.f)).size};
  });
}
module.exports={summary,table,samples,allocation,coverage,family,additions};
