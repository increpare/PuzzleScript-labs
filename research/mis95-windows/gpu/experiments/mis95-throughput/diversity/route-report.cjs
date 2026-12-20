'use strict';
// Check both receipt sets and emit the per-game data used in ROUTES.md.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const hash=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
const audit=require('./reference/audit.json');
const paired=require('./reference/paired.json');
assert.deepEqual(audit.hardware,paired.hardware);
assert.equal(audit.engine,paired.engine);
assert.equal(hash(JSON.stringify(audit)),paired.reference);
assert.equal(hash(fs.readFileSync(path.join(__dirname,'reference/reference.cjs'))),audit.selector);
if(process.argv.includes('--check-source')){
  const file=path.resolve(__dirname,'../../../../../../src/js/mis/mis_solution_rank.js');
  assert.equal(hash(fs.readFileSync(file,'utf8').replaceAll('\r\n','\n')),paired.selector);
}
assert.equal(paired.results.length,audit.results.length);
const results=audit.results.map((r,i)=>{
  const p=paired.results[i];
  for(const key of ['f','split','title','files','cards','excluded'])assert.deepEqual(r[key],p[key]);
  const {split,f,title,cards}=r;
  const name={split,f,title,cards};
  if(!r.strict24)return {...name,excluded:r.excluded||'no candidates'};
  for(const [a,b] of [[r.old,p.old],[r.strict24,p.initial],[r.strict24,p.strict24]]){
    const {calls,ms,warm,...first}=a,{calls:other,ms:elapsed,warm:cached,...second}=b;
    assert.deepEqual(first,second);
  }
  const time=({ms,calls,warm})=>({ms:+ms.toFixed(3),calls,warm:+warm.toFixed(3)});
  return {...name,seedSolved:!!r.seed,old:r.old.indices,retained:r.passed,strict8:r.strict8.indices,
    strict16:r.strict16.indices,strict24:r.strict24.indices,visits:r.strict24.visits,similar:r.strict24.similar,
    oldOverlaps:r.oldPairs,causes:r.causes,baseline:time(p.old),initial:time(p.initial),final:time(p.strict24)};
});
for(const split of ['gallery','holdout','both']){
  const rows=results.filter(r=>!r.excluded&&(split==='both'||r.split===split));
  const sum=f=>rows.reduce((n,r)=>n+f(r),0);
  const count=f=>sum(r=>Number(!!f(r)));
  const median=a=>{a.sort((x,y)=>x-y);return (a[a.length>>1]+a[(a.length-1)>>1])/2;};
  console.log(split,{games:rows.length,cards:sum(r=>r.cards),directed:sum(r=>r.cards*(r.cards-1)),
    fours:['old','retained','strict8','strict16','strict24'].map(k=>count(r=>r[k].length===4)),
    reasons:['visit','same','seedWins','winsSeed'].map(t=>sum(r=>r.causes.filter(c=>c.includes(t)).length)),
    unavailable:count(r=>!r.seedSolved),zero:count(r=>!r.strict24.length),oldOverlap:count(r=>r.oldOverlaps.length),
    extra:rows.filter(r=>r.strict16.length<4&&r.strict24.length===4).map(r=>r.title)});
  for(const name of ['baseline','initial','final']){
    console.log(name,{median:median(rows.map(r=>r[name].ms)),total:sum(r=>r[name].ms),
      calls:sum(r=>r[name].calls),medianWarm:median(rows.map(r=>r[name].warm)),max:Math.max(...rows.map(r=>r[name].ms))});
  }
}
const {hardware,engine,selector,reference}=paired;
const evidence={hardware,engine,selector,reference,initialSelector:audit.selector,results};
if(process.argv.includes('--save'))fs.writeFileSync(path.join(__dirname,'route-evidence.json'),JSON.stringify(evidence)+'\n');
else assert.deepEqual(evidence,require('./route-evidence.json'));
