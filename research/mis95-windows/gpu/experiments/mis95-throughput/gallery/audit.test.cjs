'use strict';
// Recompute published headline results from the compact local evidence.
// This test runs without starting any MIS workers or accessing the archives.
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {read,records,evidence}=require('./results.cjs');
const {liveSummary,bootstrap}=require('./metrics.cjs');
const get=name=>read(path.join(evidence,name+'.json'));
test('every successful pair is on the frozen schedule with the same renderer inputs',()=>{
  const plan=get('plan'),summary=get('summary');
  const log=get('runs').find(r=>r.label==='live');
  const games=Object.groupBy(records(path.join(evidence,'live.jsonl')),r=>r.f);
  const pairs=[];
  for(const p of plan){
    const a=games[p.f];
    if(!a)continue;
    assert.equal(a.length,2);
    assert.deepEqual(a.map(r=>r.arm),p.arms);
    const pair={};
    for(const r of a){
      assert.equal(r.game,p.title);assert.equal(r.index,p.level);
      assert.equal(r.baseEffort,p.effort);assert.equal(r.seed,p.seed);
      assert.equal(r.sha256,p.sha256);assert.equal(r.duration,p.duration);
      assert.deepEqual(r.hardware,log.hardware);
      assert.equal(r.inspection.release,log.identity[r.arm]);
      assert.equal(r.replay.invalid,0);
      assert.equal(r.firstHarderByRole.cpu+r.firstHarderByRole.gpu,r.harderTotal);
      assert.equal(r.witnesses.length,r.firstFourMs===null?0:4);
      if(r.witnesses.length)assert.equal(r.witnesses.at(-1).ms,r.firstFourMs);
      pair[r.arm]=r;
    }
    assert.equal(a[0].baseId,a[1].baseId);
    assert.deepEqual(a[0].audit.seeds,a[1].audit.seeds);
    assert.equal(a[0].audit.transformCount,a[1].audit.transformCount);
    pairs.push(pair);
  }
  assert.equal(pairs.length,Object.keys(games).length);
  assert.equal(pairs.length+summary.missing,summary.planned);
  assert.deepEqual(liveSummary(pairs),summary.live.all);
  assert.deepEqual(liveSummary(pairs,true),summary.full.all);
  assert.deepEqual(bootstrap(pairs),summary.mix);
});
test('archive denominators and non-overlapping combinations reconcile',()=>{
  const d=get('coverage');
  assert.equal(d.galleryRaw.total,142);
  assert.equal(d.pedro.total,955);
  assert.equal(d.wild.total,30072);
  for(const key of ['galleryDesktop','galleryLive','galleryRaw','pedro','wild','families']){
    const s=d[key];
    assert(Math.abs(s.combinations.reduce((n,k)=>n+k.weight,0)-s.weight)<1e-5);
    assert(s.supported<=s.weight);
    if(s.possible!==undefined)assert(s.possible<=s.compiled);
    for(const t of s.combinationsTested)assert(t.fraction+1e-8>=s.fraction&&t.fraction<1+1e-8);
  }
});
