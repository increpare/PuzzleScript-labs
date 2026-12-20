'use strict';
// Check saved measurements offline without starting the app or any workers.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {boardId}=require('../mis95-overnight-dec03/atlas-trace.cjs');
const {firstDisplayedQuartet}=require('../mis95-overnight-dec03/board-variety.cjs');
const dir=path.join(__dirname,'evidence');
const read=name=>fs.readFileSync(path.join(dir,name),'utf8').trim();
const json=name=>JSON.parse(read(name+'.json'));
const lines=name=>read(name+'.jsonl').split('\n').map(l=>JSON.parse(l));
const sum=(values,fn)=>values.reduce((s,v)=>s+fn(v),0);
const sortedMedian=a=>{
  a.sort((x,y)=>x-y);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
};
const wait=r=>r.firstFourMs??r.duration;
const packageHashes=json('provenance');
const worker='bin/win32-x64/mis-native-worker.exe';

for(const study of ['paired','strict'])test(study+' aggregate, controls and saved quartets',()=>{
  const summary=json(study);
  const runs=fs.readdirSync(dir).filter(n=>n.startsWith(study+'-')).map(n=>JSON.parse(read(n)));
  const byArm={};
  for(const arm of ['stock','final']){
    const rows=byArm[arm]=runs.filter(r=>r.arm===arm).sort((a,b)=>a.f-b.f||a.index-b.index);
    const s=summary[arm];
    assert.equal(rows.length,study==='paired'?15:6);
    assert.equal(new Set(rows.map(r=>[r.f,r.index].join('/'))).size,rows.length);
    for(const r of rows){
      const ids=r.inspection.identity;
      assert.equal(ids[worker],packageHashes.changes[worker][arm==='stock'?'before':'after']);
      assert.equal(ids['bin/win32-x64/puzzlescript-guided-service.exe'],packageHashes.cuda);
      assert(r.passed && r.gpu && r.inspection.staticPresets && r.counters.gpu_attempts>0);
      assert.equal(r.counters.gpu_errors+r.replay.invalid+r.replay.cacheHits,0);
      assert.equal(r.firstHarderByRole.cpu+r.firstHarderByRole.gpu,r.harderTotal);
      assert.equal(r.witnesses.length,r.firstFourMs===null?0:4);
      for(const row of r.witnesses){
        assert.equal(boardId(row.board),row.id);
        assert(row.ms<=r.duration && row.effort>r.baseEffort);
      }
      assert.equal(firstDisplayedQuartet(r.witnesses,r.baseEffort+1).fourth,r.firstFourMs);
      if(study==='strict')assert.equal(r.inspection.completeFourth,r.firstFourMs);
    }
    assert.equal(s.ms,sum(rows,wait));
    assert.equal(s.median,sortedMedian(rows.map(wait)));
    assert.equal(s.misses,rows.filter(r=>r.firstFourMs===null).length);
    assert.equal(s.harder,sum(rows,r=>r.harderTotal));
    assert.equal(s.replay,sum(rows,r=>r.replay.checked));
    for(const [ms,count] of Object.entries(s.early)){
      assert.equal(count,sum(rows,r=>{
        const bin=r.earlyHarder.find(b=>b.untilMs===Number(ms));
        return bin.cpu+bin.gpu;
      }));
    }
    if(study==='strict')assert.equal(s.strict.harder,sum(rows,r=>r.inspection.complete));
  }
  const {stock,final}=byArm;
  const ratios=stock.map((a,i)=>{
    const b=final[i];
    for(const key of ['hardware','game','index','baseId','baseEffort','sha256','seed','duration','workers'])
      assert.deepEqual(a[key],b[key]);
    assert.deepEqual(a.audit.seeds,b.audit.seeds);
    assert.equal(a.audit.transformCount,b.audit.transformCount);
    assert(a.harderTotal<b.harderTotal);
    return wait(a)/wait(b);
  });
  assert.equal(summary.wins,ratios.filter(r=>r>1).length);
  assert.equal(summary.medianRatio,sortedMedian(ratios));
  assert.equal(summary.cappedRatio,summary.stock.ms/summary.final.ms);
  assert.equal(summary.yieldRatio,summary.final.harder/summary.stock.harder);
  assert.equal(summary.bestWins,stock.filter((a,i)=>a.inspection.top8[0]<final[i].inspection.top8[0]).length);
});

test('fixed assessments and wider bounded comparison are complete',()=>{
  const fixed=lines('parity'),corpus=lines('corpus');
  assert(fixed.at(-1).passed);
  assert.equal(fixed[0].programs.final,packageHashes.changes[worker].after);
  assert.equal(fixed.filter(r=>r.answer?.status==='solved').length,75);
  assert.equal(sum(fixed,r=>r.replay?.checked||0),75);
  assert.equal(sum(fixed,r=>r.replay?.invalid||0),0);
  assert.equal(corpus.at(-1).errors,0);
  assert.equal(corpus.filter(r=>r.rows).length,94);
  const levels=corpus.flatMap(r=>r.rows||[]);
  assert.equal(levels.length,200);
  assert(levels.every(r=>r.status!=='timeout'||r.expanded===512));
  assert(json('desktop').passed);
});
