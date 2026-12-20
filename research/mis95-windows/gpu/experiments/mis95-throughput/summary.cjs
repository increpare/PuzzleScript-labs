'use strict';
const assert=require('node:assert/strict');
const {fs,path,root,read}=require('../mis95-overnight-dec03/paths.cjs');
const dir=path.join(root,'tmp/mis95-throughput',process.argv[2]||'paired');
const arms=process.argv.slice(3);
if(!arms.length)arms.push('stock','final');
const pairs=new Map();
for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.json'))){
  const r=read(path.join(dir,name));
  if(!arms.includes(r.arm))continue;
  const id=[r.f,r.index,r.round].join('/');
  if(!pairs.has(id))pairs.set(id,{});
  assert(r.passed && r.replay.invalid===0 && r.counters.gpu_errors===0);
  pairs.get(id)[r.arm]=r;
}
const totals=arms.map(()=>({n:0,ms:0,yield:0,replays:0,top:0,missing:0,cpu:0,gpu:0,refined:0}));
const rows=[];
for(const [id,p] of pairs){
  const both=arms.map(v=>p[v]);
  if(!both.every(Boolean))continue;
  const a=both[0];
  const row=[id];
  both.forEach((b,i)=>{
    for(const k of ['duration','seed','sha256','hardware','baseId','baseEffort'])assert.deepEqual(a[k],b[k]);
    assert.deepEqual(a.audit.seeds,b.audit.seeds);
    assert.equal(a.audit.transformCount,b.audit.transformCount);
    const t=totals[i],top=b.inspection.top8;
    t.n++;t.ms+=b.firstFourMs??b.duration;t.yield+=b.harderTotal;
    t.replays+=b.replay.checked;t.missing+=Number(b.firstFourMs===null);
    t.cpu+=b.firstHarderByRole.cpu;t.gpu+=b.firstHarderByRole.gpu;
    t.top+=top.reduce((s,n)=>s+n,0)/8/b.baseEffort;
    if(b.inspection.complete===undefined)t.refined=null;
    else t.refined+=b.inspection.complete;
    row.push(b.firstFourMs===null?'miss':Math.round(b.firstFourMs),b.harderTotal,top[0]||0);
  });
  rows.push(row);
}
console.table(rows);
console.table(totals);
console.log('speed',totals[0].ms/totals[1].ms,'yield',totals[1].yield/totals[0].yield);
