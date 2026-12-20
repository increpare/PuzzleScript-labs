'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {file,read,get,records,csv,write,inspect,evidence}=require('./results.cjs');
const {sum,count}=require('./metrics.cjs');
const inventory=tag=>records(file('survey',tag+'.jsonl'));
const key={
  layers:'mask width',objects:'mask width',length:'pattern size',rows:'pattern size',
  coupled:'bindings',binding:'bindings',multiAny:'bindings',player:'bindings',
  checkpoint:'state commands',restart:'state commands',message:'state commands',otherCommand:'state commands',
  sound:'sound',loop:'loops',rigid:'rigid',random:'random',ellipsis:'ellipsis',area:'area'
};
function profile(r,min=r.min){
  const flags=Array.from(new Set([...r.flags,...(min>256?['area']:[])])).sort();
  const categories=Array.from(new Set(flags.map(x=>key[x]||x))).sort();
  assert.equal(!categories.length,!!r.plan&&min<=256);
  return {...r,flags,categories,weight:1};
}
function summarize(rows) {
  const total=a=>sum(a,r=>r.weight);
  const fraction=a=>total(a)/total(rows);
  const subset=allowed=>rows.filter(r=>r.categories.every(k=>allowed.includes(k)));
  const current=subset([]);
  const groups=[...new Set(rows.flatMap(r=>r.categories))].sort();
  const flags=[...new Set(rows.flatMap(r=>r.flags))].sort();
  const incidence=(f,list)=>Object.fromEntries(list.map(k=>{
    const a=rows.filter(r=>r[f].includes(k)),only=a.filter(r=>r[f].length===1);
    return [k,{any:total(a),only:total(only),freq:fraction(a),gain:fraction(only),stockMsIfOnly:sum(only,r=>r.stockMs||0)}];
  }));
  const combinations=Array.from(Object.entries(Object.groupBy(rows,r=>r.categories.join(' + ')||'supported')),([k,a])=>
    ({k,weight:total(a),freq:fraction(a),stockMs:sum(a,r=>r.stockMs||0)})).sort((a,b)=>b.weight-a.weight);
  const tests=[['sound'],['mask width'],['area'],['pattern size'],['bindings'],['mask width','area'],['mask width','sound'],
    ['mask width','bindings'],['mask width','bindings','ellipsis'],['mask width','bindings','pattern size','ellipsis'],
    ['mask width','bindings','sound'],['mask width','bindings','sound','ellipsis'],
    ['mask width','area','sound'],['mask width','area','pattern size'],['mask width','area','sound','pattern size'],
    ['mask width','area','sound','pattern size','ellipsis','bindings']];
  const combinationsTested=tests.map(allowed=>{
    const next=subset(allowed);
    return {allowed,nominal:total(next),fraction:fraction(next),stockMs:sum(next,r=>r.stockMs||0)};
  });
  const smallerSteps=[['layers'],['layers','multiAny'],['layers','multiAny','coupled'],['layers','objects','multiAny','coupled'],
    ['layers','objects','multiAny','coupled','binding','player'],['layers','objects','multiAny','coupled','binding','player','sound']];
  const increments=smallerSteps.map(allowed=>{
    const subset=rows.filter(r=>r.flags.every(f=>allowed.includes(f)));
    const bounded=subset.filter(r=>r.layers<=12 && r.objects<=64);
    return {allowed,nominal:total(subset),fraction:fraction(subset),stockMs:sum(subset,r=>r.stockMs||0),
      upTo12Layers64Objects:total(bounded),boundedMs:sum(bounded,r=>r.stockMs||0)};
  });
  return {sources:rows.length,weight:total(rows),supported:total(current),fraction:fraction(current),increments,
    stockMs:sum(rows,r=>r.stockMs||0),fastMs:sum(current,r=>r.stockMs||0),
    groups:incidence('categories',groups),guards:incidence('flags',flags),combinations,combinationsTested};
}
function rawStats(all,group=false){
  const ok=all.filter(r=>r.ok),playable=ok.filter(r=>r.canWin&&r.medium);
  const rows=playable.map(r=>profile(r));
  if(group){
    const families=Object.groupBy(rows,r=>r.group);
    for(const family of Object.values(families))for(const r of family)r.weight=1/family.length;
  }
  return {total:all.length,compiled:ok.length,crashes:count(all,r=>'exit' in r),canWin:count(ok,r=>r.canWin),hasBoard:count(ok,r=>r.levels),
    possible:rows.length,nominal:count(ok,r=>r.plan&&r.small),allFamilies:group?new Set(all.map(r=>r.group)).size:undefined,
    ...summarize(rows)};
}
function main(){
  const {fixed,pairs}=inspect(),raw=inventory('gallery'),pedro=inventory('pedro'),wild=inventory('wild');
  const retries=fs.existsSync(file('survey','retry.jsonl'))?inventory('retry'):[];
  for(const retry of retries)assert.equal(wild[retry.i].source,retry.source);
  assert.equal(raw.length,142);assert.equal(pedro.length,955);assert.equal(wild.length,30072);
  assert(wild.every(r=>Number.isSafeInteger(r.group)));
  const live=new Set(pairs.map(r=>r.f));
  const checked=raw.filter(t=>t.solver?.ok).map(t=>{
    const r=fixed[t.f];assert.equal(r.sha256,t.sha256);
    return {...profile(t.solver,Math.min(...t.sizes)),f:t.f,game:r.title,fast:t.observed,live:live.has(t.f),predicted:t.predicted,
      sizes:t.sizes,selected:t.selected,stockMs:sum(r.fixed,l=>l.arms.stock.ms),finalMs:sum(r.fixed,l=>l.arms.final.ms)};
  });
  const targets=checked.filter(r=>r.fast!==r.predicted).map(r=>r.f);
  const uniquePedro=Array.from(new Map(pedro.map(r=>[r.source,r])).values());
  const byHash=new Map(wild.map(r=>[r.source,r.group]));
  const mapped=uniquePedro.filter(r=>byHash.has(r.source)).map(r=>({...r,group:byHash.get(r.source)}));
  const clean=({total,compiled,possible,supported,fraction,weight})=>({total,compiled,possible,supported,fraction,weight});
  const report={inputs:get('survey','inputs.json'),separateRetries:retries,policy:'IR rules plus board size, before per-turn fallback. Raw corpora require a win condition or WIN command and at least one board through 512 tiles.',
    mismatches:targets,missing:raw.filter(r=>fixed[r.f].fixed.length&&!r.solver?.ok).map(r=>r.f),
    galleryDesktop:summarize(checked),galleryLive:summarize(checked.filter(r=>r.live)),galleryRaw:rawStats(raw.map(r=>r.raw)),
    pedro:rawStats(pedro),pedroDistinct:rawStats(uniquePedro),pedroMappedFamilies:rawStats(mapped,true),wild:rawStats(wild),families:rawStats(wild,true)};
  const headings=['galleryDesktop','galleryLive','galleryRaw','pedro','pedroDistinct','pedroMappedFamilies','wild','families'];
  console.table(Object.fromEntries(headings.map(tag=>[tag,clean(report[tag])])));
  console.log('missing',report.missing,'disagree',targets);
  fs.mkdirSync(evidence,{recursive:true});
  write('coverage.json',report);
  csv('limits.csv',checked.map(r=>({f:r.f,game:r.game,source:r.selected,actualFast:r.fast,nominal:r.predicted,paired:r.live,
    objects:r.objects,layers:r.layers,rules:r.rules,maxPattern:r.width,maxRows:r.rows,sizes:r.sizes.join(' '),
    blockers:r.flags.join(' '),categories:r.categories.join(' + '),stockMs:r.stockMs,finalMs:r.finalMs})));
  csv('priorities.csv',headings.flatMap(dataset=>Object.entries(report[dataset].groups).map(([category,r])=>({dataset,category,...r}))));
  const stamp=fs.readdirSync(file('survey')).filter(n=>/^\d+\.jsonl$/.test(n)).map(n=>records(file('survey',n)));
  write('survey-runs.json',stamp.map(a=>({start:a[0].time,hardware:a[0].hardware,stop:a.at(-1).time,complete:a.at(-1).complete})));
}
if(require.main===module)main();
module.exports={profile,rawStats,summarize};
