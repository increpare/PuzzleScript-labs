'use strict';
const {sum,count,median,compare,liveSummary,single}=require('../gallery/metrics.cjs');
const ratio=(a,b)=>b?a/b:null;
function pairs(rows){
  const cases=Object.values(Object.groupBy(rows,r=>r.f));
  return cases.map(rs=>{
    const rounds=[0,1].map(round=>{
      const stock=rs.find(r=>r.round===round&&r.arm==='before');
      const final=rs.find(r=>r.round===round&&r.arm==='after');
      return {stock,final,f:stock.f,title:stock.game};
    });
    const cycle=arm=>sum(rounds,p=>single(p[arm]).wait)/2;
    return {f:rs[0].f,title:rs[0].game,rounds,before:cycle('stock'),after:cycle('final')};
  });
}
function interval(cases){
  // Resample whole titles. Never treat two seeds as independent games.
  if(!cases.length)return;
  let state=238990;
  const time=[],output=[],full=[],rate=[];
  const data=cases.map(({before,after,rounds})=>{
    const {stock,final}=rounds[0];
    const hit=arm=>count(rounds,r=>r[arm].firstFourMs!==null);
    return [before,after,stock.harderTotal,final.harderTotal,stock.inspection.complete,final.inspection.complete,hit('final')-hit('stock')];
  });
  for(let i=0;i<20000;i++){
    const t=[0,0,0,0,0,0,0];
    for(let k=0;k<data.length;k++){
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      const row=data[Math.floor(state*data.length/4294967296)];
      for(let j=0;j<t.length;j++)t[j]+=row[j];
    }
    time.push(t[0]/t[1]);if(t[2])output.push(t[3]/t[2]);if(t[4])full.push(t[5]/t[4]);
    rate.push(t[6]/(data.length*2));
  }
  const limits=a=>{a.sort((x,y)=>x-y);return [a[Math.floor(a.length*.025)],a[Math.floor(a.length*.975)]];};
  return {speed:limits(time),output:limits(output),refined:limits(full),coverage:limits(rate)};
}
function timing(rs){
  const waits=arm=>rs.map(r=>single(r[arm]).wait);
  const a=waits('stock'),b=waits('final'),avg=a=>a.length?sum(a,x=>x)/a.length:null;
  const times=rs.map(p=>({a:single(p.stock).wait,b:single(p.final).wait}));
  const both=rs.filter(p=>p.stock.firstFourMs!==null&&p.final.firstFourMs!==null);
  return {n:rs.length,before:avg(a),after:avg(b),speed:ratio(avg(a),avg(b)),medianBefore:median(a),medianAfter:median(b),
    medianPaired:median(times.map(r=>r.a/r.b)),wait:compare(times,r=>r.a-r.b),
    missBefore:count(rs,p=>p.stock.firstFourMs===null),missAfter:count(rs,p=>p.final.firstFourMs===null),
    gained:count(rs,p=>p.stock.firstFourMs===null&&p.final.firstFourMs!==null),
    lost:count(rs,p=>p.stock.firstFourMs!==null&&p.final.firstFourMs===null),
    both:both.length,commonBefore:avg(both.map(p=>p.stock.firstFourMs)),commonAfter:avg(both.map(p=>p.final.firstFourMs))};
}
function summary(rows){
  const all=pairs(rows),p=all.map(g=>g.rounds[0]),rs=all.flatMap(g=>g.rounds);
  const changed=all.filter(g=>g.rounds.some(r=>r.final.inspection.search));
  const stats=p.map(r=>r.final.inspection.search).filter(Boolean);
  const saved=g=>g.before-g.after;
  const order=all.slice().sort((x,y)=>saved(y)-saved(x));
  const omit=order.slice(3);
  const fastest=order.slice(0,3).map(g=>({f:g.f,title:g.title,saved:saved(g)}));
  const bothSeeds=compare(all,g=>{
    const wins=g.rounds.map(r=>single(r.stock).wait-single(r.final).wait);
    return wins.every(v=>v>0)?1:wins.every(v=>v<0)?-1:0;
  });
  // Counts of different boards among the fully refined top eight. The
  // additional pairwise tile separation test belongs only to wait time.
  const difficulty=[2,5,10,20,50].map(multiple=>{
    const hits=(arm,n)=>count(p,r=>r[arm].inspection.completeTop[n-1]>=multiple*r[arm].baseEffort);
    return {multiple,oneBefore:hits('stock',1),oneAfter:hits('final',1),fourBefore:hits('stock',4),
      fourAfter:hits('final',4),eightBefore:hits('stock',8),eightAfter:hits('final',8)};
  });
  return {games:all.length,full:liveSummary(p),refined:liveSummary(p,true),timing:timing(rs),
    seeds:[timing(p),timing(all.map(g=>g.rounds[1]))],interval:interval(all),
    order:[timing(rs.filter(p=>p.stock.first==='before')),timing(rs.filter(p=>p.stock.first==='after'))],
    bothSeeds,fastest,omitThree:timing(omit.flatMap(g=>g.rounds)),difficulty,
    topEight:compare(p,r=>single(r.final,true).top8-single(r.stock,true).top8),
    firstSecond:compare(p,r=>single(r.final).early[2]-single(r.stock).early[2]),
    byTitle:compare(all,g=>g.before-g.after),medianTitle:median(all.map(g=>g.before/g.after)),
    active:timing(changed.flatMap(g=>g.rounds)),activeFull:liveSummary(changed.map(g=>g.rounds[0])),
    activeStrict:liveSummary(changed.map(g=>g.rounds[0]),true),
    counters:Object.fromEntries([...new Set(stats.flatMap(r=>Object.keys(r)))].map(k=>[k,sum(stats,x=>x[k]||0)])),
    replays:sum(rows,r=>r.replay.checked),gpuErrors:sum(rows,r=>r.counters.gpu_errors)};
}
module.exports={pairs,summary,timing,interval};
