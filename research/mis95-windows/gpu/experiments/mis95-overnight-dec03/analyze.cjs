'use strict';
const {fs,path,work,read}=require('./paths.cjs'),assert=require('node:assert/strict');
const names=['Cake Monsters','Pushy-V Pully-H','Castle Mouse','Bicycle-Kick Football','Smother','Cucumber Surprise'];
const phases={pilot:['cpu9','loan','warp','splitWarp'],screen:['cpu9','loan','warp','splitWarp','wideWarp'],confirm:['cpu9','loan','selected'],adaptive:['cpu9','selected','idleWarp','yieldWarp'],bulk:['cpu9','loan','warp','balanceWarp','scoreWarp','wideWarp','hashWarp']};
const median=xs=>{const s=xs.slice().sort((a,b)=>a-b);return s.length%2?s[s.length>>1]:(s[(s.length>>1)-1]+s[s.length>>1])/2;};
const round=x=>Number(x.toFixed(3));
phases.authored=['cpu9','loan','splitWarp','idleWarp','yieldWarp'];
phases.greedyPilot=['splitWarp','greedyAlways','greedyPressure'];
phases.greedyConfirm=['cpu9','splitWarp','greedyAlways','greedyPressure'];
phases.routingPilot=['cpu9','splitWarp','localWarp','inline32','inline128','route32','route128'];
phases.routingPreflight=['released','route32','splitWarp'];
for(const phase of ['routingConfirm','routingAuthored'])phases[phase]=['released','cpu9','splitWarp','routeSelected'];
phases.routingBulk=['released','cpu9','splitWarp','routeSelected','sharedLocal'];
phases.parentsPilot=['cpu9','splitWarp','sharedBest','sharedDiverse'];
phases.parentsAuthored=['released','stockBest','stockLocal','stockBoth','cpu9','splitWarp','sharedBest','sharedDiverse','sharedLocal'];
function metrics(rows){
 const b=rows.flatMap(r=>r.bases.map(b=>({...b,budget:r.budget})));
 const variety=rows.every(r=>r.variety)?rows.flatMap(r=>r.variety.map(v=>({...v,budget:r.budget}))):null;
 return {bases:b.length,qual:b.reduce((n,r)=>n+r.qual,0),all:b.reduce((n,r)=>n+r.all,0),hit1:b.filter(r=>r.first!==null).length,hit4:b.filter(r=>r.fourth!==null).length,
  restrictedFirstSec:round(b.reduce((n,r)=>n+(r.first??r.budget)/1000,0)/b.length),restrictedFourthSec:round(b.reduce((n,r)=>n+(r.fourth??r.budget)/1000,0)/b.length),
  replayed:rows.reduce((n,r)=>n+r.replayed,0),bfsChecks:rows.reduce((n,r)=>n+r.checked,0),
  inlineChecks:rows.reduce((n,r)=>n+(r.inlineChecked||0),0),greedyChecks:rows.reduce((n,r)=>n+(r.greedyChecked||0),0),
  bestEffortGeometric:round(Math.expm1(b.reduce((sum,r)=>sum+Math.log1p(r.best),0)/b.length)),
  draws:rows.reduce((sum,r)=>sum+(r.archives||[]).reduce((n,a)=>n+a.draws,0),0),
  variedFour:variety?variety.filter(v=>v.fourth!==null).length:null,
  variedFourthSec:variety?round(variety.reduce((n,v)=>n+(v.fourth??v.budget),0)/variety.length/1000):null};
}
const result={created:new Date().toISOString(),phases:{},fixed:{}};
const fixed=read(path.join(work,'fixed-warp/summary.json'));assert(fixed.passed);
for(let f=0;f<names.length;f++){
 const times={};for(const m of ['scalar','warp','parallel-hash']){
  const rows=fixed.rows.filter(r=>r.f===f&&r.mode===m&&r.bits===64);assert.equal(rows.length,3);times[m]=round(median(rows.map(r=>r.ms)));
 }
 result.fixed[names[f]]=times;
}
for(const [phase,modes] of Object.entries(phases)){
 const dir=path.join(work,'desktop-'+phase);if(!fs.existsSync(dir))continue;
 const rows=fs.readdirSync(dir).filter(f=>/^\d+-\d+-\d+-\w+\.json$/.test(f)).map(f=>read(path.join(dir,f)));
 const groups=new Map();
 for(const r of rows){
  assert(r.passed&&r.phase===phase&&modes.includes(r.mode));
  const supplement=path.join(work,'variety',phase,r.id+'.json');
  if(!r.variety && fs.existsSync(supplement))r.variety=read(supplement);
  const k=[r.f,r.count,r.t].join(':');if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);
 }
 const complete=[...groups.values()].filter(g=>g.length===modes.length);
 for(const g of complete){
  assert.equal(new Set(g.map(r=>r.mode)).size,modes.length);
  for(const r of g.slice(1))assert.deepEqual(r.bases.map(b=>[b.id,b.threshold,r.budget]),g[0].bases.map(b=>[b.id,b.threshold,g[0].budget]));
 }
 const paired=complete.flat();
 const armSummary=(cells)=>{
  const data={};for(const m of modes){const subset=cells.filter(r=>r.mode===m);if(subset.length)data[m]=metrics(subset);}
  return data;
 };
 const perGame={};
 for(let f=0;f<names.length;f++){
  const cells=paired.filter(r=>r.f===f);if(cells.length)perGame[cells[0].game||names[f]]=armSummary(cells);
 }
 result.phases[phase]={finished:fs.existsSync(path.join(dir,'DONE.json')),cells:rows.length,matchedGroups:complete.length,totals:armSummary(paired),perGame};
}
const lines=['# Standalone MIS95 generation measurements','', 'Measurements on the RTX 4080 SUPER and Ryzen 7 7800X3D. A group uses the same game, base boards, random seeds, thresholds and time budget in every arm. Tables include only complete groups. A miss contributes the full time budget to the mean time to the fourth qualifying board.',''];
for(const [phase,v] of Object.entries(result.phases)){
 lines.push('## '+phase[0].toUpperCase()+phase.slice(1),'',
  v.cells+' completed arms, '+v.matchedGroups+' matched groups. '+(v.finished?'Phase complete.':'Phase in progress.'),'',
  '| Configuration | Qualifying boards | Bases reaching four | Restricted first (s) | Restricted fourth (s) | Replayed paths | Native BFS checks |','|---|---:|---:|---:|---:|---:|---:|');
 for(const [m,r] of Object.entries(v.totals))lines.push('| '+[m,r.qual,r.hit4+'/'+r.bases,r.restrictedFirstSec,r.restrictedFourthSec,r.replayed,r.bfsChecks].join(' | ')+' |');
 if(v.matchedGroups){
  const modes=Object.keys(v.totals);lines.push('','Distinct qualifying boards by game.','','| Game | '+modes.join(' | ')+' |','|---|'+modes.map(()=>'---:').join('|')+'|');
  for(const [name,arms] of Object.entries(v.perGame))lines.push('| '+name+' | '+modes.map(m=>arms[m].qual).join(' | ')+' |');
 }
 lines.push('');
}
lines.push('cpu9 uses nine cached C++ producers. loan uses the previous hybrid. warp adds cooperative GPU state transfers. splitWarp reserves four native producers. wideWarp increases the eligible GPU pool width. selected applies the configuration chosen during screening for that game and job count. The adaptive arms vary the producer count using scorer demand (idleWarp) or scorer demand and observed relative yield (yieldWarp). The latter uses candidate difficulty relative to the live base. It has no access to the benchmark thresholds.','');
for(const [name,data] of [['live-analysis.json',JSON.stringify(result,null,2)],['live-analysis.md',lines.join('\n')]]){
 const dest=path.join(work,name),temp=dest+'.'+process.pid+'.tmp';fs.writeFileSync(temp,data);fs.renameSync(temp,dest);
}
for(const [p,v] of Object.entries(result.phases))console.log(p,v.cells,v.matchedGroups,Object.fromEntries(Object.entries(v.totals).map(([m,r])=>[m,r.qual])));

