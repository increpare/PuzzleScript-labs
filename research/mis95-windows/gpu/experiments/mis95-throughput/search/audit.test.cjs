'use strict';
const test=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const hash=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');
const read=f=>fs.readFileSync(path.join(__dirname,f));
const plan=require('./plan.json'),old=require('../autopresets/holdout.json'),frozen=require('./freeze.json');
const report=require('./evidence/summary.json'),runs=require('./evidence/runs.json');
const failures=require('./evidence/failures.json'),eligibility=require('./evidence/eligibility.json');
const logs=read('evidence/live.jsonl').toString().trim().split('\n').map(l=>JSON.parse(l));
const {summary}=require('./metrics.cjs');
test('desktop kept the measured backend and exercised repeat-aware Auto',()=>{
  const receipt=require('./evidence/smoke.json'),app=require('./evidence/desktop.json');
  assert.equal(app.backend,frozen.builds.after);
  assert.equal(receipt.build,'mis95-search-desktop');
  assert(receipt.passed&&!receipt.expired);
  assert.equal(receipt.result.preset,'auto');
  assert(receipt.result.repeated&&receipt.result.stopped);
  assert(receipt.result.receipts>0&&receipt.result.controller.cpu_assessments>0);
  assert.equal(receipt.result.replay.checked,8);
  assert.equal(receipt.result.replay.invalid+receipt.result.replay.cacheHits,0);
  assert.deepEqual(receipt.result.errors,[]);
});
test('GPU request errors are disclosed and both sides of any affected pair were repeated',()=>{
  const initial=require('./evidence/superseded.json');
  assert(logs.every(r=>!r.counters.gpu_errors));
  for(const rows of Object.values(Object.groupBy(initial,r=>[r.mode,r.f,r.round].join('/')))){
    assert.equal(rows.length,2);
    assert(rows.some(r=>r.counters.gpu_errors>0));
    for(const a of rows){
      const current=logs.find(r=>r.f===a.f&&r.arm===a.arm&&r.round===a.round&&r.mode===a.mode);
      assert.equal(a.seed,current.seed);assert.equal(current.inspection.release,a.release);
    }
  }
});
test('the fresh sample avoids prior titles by identity and family, and keeps gallery starts',()=>{
  assert.equal(plan.sample.length,40);assert.deepEqual(plan.gallery,old.gallery);
  assert.deepEqual(eligibility.map(p=>p.sha256),plan.sample.map(p=>p.sha256));
  for(const key of ['source','sha256','family','f'])assert.equal(new Set([...plan.sample,...old.sample].map(p=>p[key])).size,old.sample.length+plan.sample.length);
  assert(!plan.gallery.some(p=>plan.sample.some(q=>p.sha256===q.sha256)));
});
test('both builds and the plan were frozen before any evaluation, on the required hardware',()=>{
  assert.equal(frozen.plan,hash(JSON.stringify(plan)));
  for(const [name,digest] of Object.entries(frozen.scripts))assert.equal(hash(read(name)),digest);
  for(const r of runs){
    assert.equal(r.hardware.hostname,'DESKTOP-JGRH0EH');assert.equal(r.hardware.gpu,'NVIDIA GeForce RTX 4080 SUPER');
    assert.equal(r.worker,frozen.worker);assert.equal(r.cuda,frozen.cuda);
    if(!r.mode.startsWith('pilot'))assert(r.time>=frozen.frozen);
    if(['gallery','holdout'].includes(r.mode))assert.deepEqual(r.builds,frozen.builds);
  }
  for(const label of ['gallery','holdout','starts','pilot1','pilot2','pilot3'])assert(runs.some(r=>r.mode===label&&r.complete));
});
for(const mode of ['gallery','holdout'])test(mode+' measurements reconcile at the game level across both seeds',()=>{
  const planned=mode==='gallery'?plan.gallery:eligibility.filter(p=>p.stage==='eligible');
  const data=logs.filter(l=>l.mode===mode),bad=failures.filter(r=>r.mode===mode);
  const rows=[];
  assert.equal(data.length+bad.length,planned.length*4);
  for(const g of planned){
    const rs=data.filter(r=>r.f===g.f);
    for(const round of [0,1])for(const arm of ['before','after']){
      const matches=r=>r.f===g.f&&r.arm===arm&&r.round===round;
      assert.equal(rs.filter(matches).length+bad.filter(matches).length,1);
    }
    for(const r of rs){
      assert.equal(r.sha256,g.sha256);assert.equal(r.index,g.level);
      if(r.round)assert.equal(r.seed,parseInt(hash('search/replica/'+r.sha256).slice(0,8),16));
      else if(mode==='gallery')assert.equal(r.seed,g.seed);
      assert.equal(r.duration,5000);
      if(!r.round)assert(r.stopMs>4900);
      if(r.firstFourMs==null&&r.round)assert(r.stopMs>=5000);
      assert(r.gpu&&r.gpuReceiptsIncludingWarmup>0);assert.equal(r.workers,7);
      assert.equal(r.replay.invalid+r.replay.cacheHits,0);
      assert.equal(r.inspection.release,frozen.builds[r.arm]);
      assert.equal(r.firstHarderByRole.cpu+r.firstHarderByRole.gpu,r.harderTotal);
      assert.equal(r.witnesses.length,r.firstFourMs===null?0:4);
      if(r.witnesses.length){
        assert.equal(new Set(r.witnesses.map(w=>w.id)).size,4);
        assert.equal(r.witnesses.at(-1).ms,r.firstFourMs);
        assert(r.witnesses.every(w=>w.effort>r.baseEffort));
      }
    }
    if(rs.length!==4)continue;
    assert.notEqual(rs[0].first,rs[2].first);
    for(const round of [0,1]){
      const [a,b]=rs.filter(r=>r.round===round);
      for(const key of ['baseId','baseEffort','seed','seeds','hardware','preset','duration'])assert.deepEqual(a[key],b[key]);
    }
    rows.push(...rs);
  }
  assert.equal(report[mode].games,rows.length/4);
  assert.equal(report[mode].failures,bad.length);
  if(mode==='gallery')assert.equal(report[mode].games,65);
  const {planned:count,failures:errors,...recorded}=report[mode];
  assert.deepEqual(summary(rows),recorded);
});
