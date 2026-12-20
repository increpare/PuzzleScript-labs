'use strict';
// Independent post-clock check. Enumerate *all* in-bounds translations in
// order, strike out complete copies, then demand no remaining shape bits.
const assert=require('node:assert/strict');
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const {firstDisplayedQuartet}=require('../../mis95-overnight-dec03/board-variety.cjs');

function auditor(model,seed,spec){
  const {w,h}=seed,{stride}=model;
  const ids=new Map(model.objects.filter(Boolean).map(o=>[(o.display??o.name).toLowerCase(),o.id]));
  function id(label){const k=ids.get(label.toLowerCase());assert(k!==undefined);return k;}
  const index=(t,k)=>stride*t+Math.floor(k/32);
  function count(b,k){
    let total=0;
    for(let i=0;i<w*h;i++)total+=(b.cells[index(i,k)]>>>(k%32))&1;
    return total;
  }
  const shapeChecks=(spec.shapes??[]).map(({cells})=>{
    const atoms=cells.flatMap(c=>c.objects.map(name=>({x:c.dx,y:c.dy,k:id(name)})));
    const parts=[...new Set(atoms.map(a=>a.k))];
    const maxX=w-Math.max(...atoms.map(a=>a.x)),maxY=h-Math.max(...atoms.map(a=>a.y));
    function copies(b){
      const tmp={cells:Int32Array.from(b.cells)};
      let matched=0;
      for(let x=0;x<maxX;x++)for(let y=0;y<maxY;y++){
        const at=a=>index((x+a.x)*h+y+a.y,a.k);
        if(atoms.every(a=>tmp.cells[at(a)]&(1<<(a.k%32)))){
          for(const a of atoms)tmp.cells[at(a)]^=1<<(a.k%32);
          matched++;
        }
      }
      return parts.some(k=>count(tmp,k))?-1:matched;
    }
    const expected=copies(seed);
    assert(expected>0,'Seed must be exactly tiled for the trial');
    return b=>copies(b)===expected;
  });
  const sumChecks=(spec.sums??[]).map(({terms,modulus})=>{
    const value=b=>terms.reduce((s,t)=>s+t.coefficient*count(b,id(t.object)),0);
    const expected=value(seed);
    return b=>modulus?(value(b)-expected)%modulus===0:value(b)===expected;
  });
  return b=>{
    assert(b.w===w&&b.h===h&&b.cells.length===w*h*stride);
    const shapes=shapeChecks.map(check=>check(b)),sums=sumChecks.map(check=>check(b));
    return {shapes,sums,faithful:shapes.every(Boolean)&&sums.every(Boolean)};
  };
}

function score(events,start,trial,measurement,arm){
  const {p,model,spec,duration}=trial;
  const test=auditor(model,p.job.base,spec);
  const all=new Map(),full=new Map(),lanes={};
  for(const {now,board,r,role} of events){
    const ms=now-start;
    if(ms<0||ms>duration)continue;
    const lane=r.hybridLane??arm;
    assert(arm==='search'||lane==='auto'||lane==='guided');
    const stat=lanes[lane]??={solved:0,passes:0,hard:0,faithfulHard:0};
    const report=test(board);
    if(lane==='guided')assert(report.faithful,'Guided board failed independent audit');
    stat.solved++;stat.passes+=+report.faithful;
    if(r.effort<=p.effort)continue;
    stat.hard++;stat.faithfulHard+=+report.faithful;
    const id=boardId(board);
    const record={id,board,ms,effort:r.effort,solution:r.solution,role,lane,...report};
    if(!all.has(id))all.set(id,record);
    if(r.refined&&!r.bfsDeferred&&!full.has(id))full.set(id,record);
  }
  function summarize(map){
    const records=[...map.values()],faithful=records.filter(b=>b.faithful);
    const first=firstDisplayedQuartet(records,p.effort+1);
    const good=firstDisplayedQuartet(faithful,p.effort+1);
    const peak=rows=>rows.reduce((v,r)=>Math.max(v,r.effort),0)||null;
    return {hard:records.length,ms:first.fourth,peak:peak(records),
      faithful:faithful.length,faithfulMs:good.fourth,faithfulPeak:peak(faithful),
      inFirstFour:first.fourth===null?null:first.examples.filter(b=>b.faithful).length,
      failedShapes:(spec.shapes??[]).map((_,i)=>records.filter(b=>!b.shapes[i]).length),
      failedSums:(spec.sums??[]).map((_,i)=>records.filter(b=>!b.sums[i]).length),
      witnesses:good.examples};
  }
  const raw=summarize(all),refined=summarize(full);
  assert.equal(raw.hard,measurement.harderTotal);
  assert.equal(raw.ms,measurement.firstFourMs);
  return {lanes,raw,refined};
}
module.exports={auditor,score};
