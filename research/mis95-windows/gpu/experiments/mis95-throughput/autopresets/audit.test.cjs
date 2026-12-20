'use strict';
// Recompute published metrics from the compact evidence without launching
// an engine or fetching any game sources.
const test=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const hash=v=>createHash('sha256').update(v).digest('hex');
const read=f=>fs.readFileSync(path.join(__dirname,f));
const split=require('./holdout.json'),frozen=require('./freeze.json');
const report=require('./evidence/summary.json'),runs=require('./evidence/runs.json');
const {summary}=require('./metrics.cjs');
const {liveSummary}=require('../gallery/metrics.cjs');
const eligibility=require('./evidence/eligibility.json');
const diagnostic=require('./evidence/diagnosis.json');
const smoke=require('./evidence/smoke.json');
const logs=read('evidence/live.jsonl').toString().trim().split('\n').map(l=>JSON.parse(l));
test('the split and runner predate evaluation, both cohorts used the frozen builds',()=>{
  assert.equal(frozen.split,hash(JSON.stringify(split)));
  for(const [name,digest] of Object.entries(frozen.scripts))assert.equal(hash(read(name)),digest);
  for(const r of runs){
    assert.equal(r.hardware.hostname,'DESKTOP-JGRH0EH');
    assert.equal(r.hardware.gpu,'NVIDIA GeForce RTX 4080 SUPER');
    assert.equal(r.worker,frozen.worker);assert.equal(r.cuda,frozen.cuda);
    if(['gallery','holdout','starts'].includes(r.label))assert(r.time>=frozen.frozen);
    if(['gallery','holdout'].includes(r.label))assert.deepEqual(r.builds,frozen.builds);
  }
  assert.equal(split.sample.length,72);
  for(const key of ['f','source','family','sha256'])assert.equal(new Set(split.sample.map(r=>r[key])).size,72);
  assert(!split.gallery.some(p=>split.sample.some(r=>r.sha256===p.sha256)));
});
test('isolated Auto preview exercises both engines and displays replayable cards',()=>{
  assert.equal(smoke.build,'mis95-auto');
  assert(smoke.passed&&smoke.result.stopped&&!smoke.expired);
  assert.equal(smoke.result.preset,'auto');
  assert(smoke.result.combined.length>0&&smoke.result.controller.cpu_assessments>0&&smoke.result.receipts>0);
  assert.equal(smoke.result.replay.checked,8);
  assert.equal(smoke.result.replay.invalid+smoke.result.replay.cacheHits,0);
  assert.deepEqual(smoke.result.errors,[]);
});
test('rejected replay remains visible and outside both timing cohorts',()=>{
  const excluded=eligibility.filter(r=>r.before?.includes('failed released original-engine replay'));
  assert.equal(excluded.length,1);
  assert.equal(diagnostic.checks.length,2);
  assert.deepEqual(new Set(diagnostic.checks.map(r=>r.arm)),new Set(['before','after']));
  for(const r of diagnostic.checks){
    assert.equal(r.sha256,excluded[0].sha256);
    assert(!logs.some(t=>t.sha256===r.sha256));
    assert(r.failure && r.invalid>0 && r.invalid<=r.proofs);
    assert.equal(r.harderInvalid,0);
    assert(r.first.native && !r.first.js && r.first.alternatives.includes(4));
  }
});
test('all sampled games are accounted for, including setup errors',()=>{
  assert.deepEqual(eligibility.map(r=>r.sha256),split.sample.map(r=>r.sha256));
  const starts=eligibility.filter(r=>r.stage==='eligible');
  assert.equal(starts.length,report.holdout.planned);
  assert.equal(starts.filter(r=>r.paired).length,report.holdout.all.n);
  assert.equal(starts.filter(r=>!r.paired).length*2,report.holdout.failures);
  for(const r of starts.filter(r=>!r.paired))assert(r.before && r.before===r.after);
  assert.deepEqual(new Set(eligibility.filter(r=>r.paired).map(r=>r.sha256)),
    new Set(logs.filter(r=>r.mode==='holdout').map(r=>r.sha256)));
});
for(const mode of ['gallery','holdout'])test(mode+' results use paired starts, equal clocks, CPU+GPU and independently replayed boards',()=>{
  const rows=logs.filter(r=>r.mode===mode),plan=mode==='gallery'?split.gallery:split.sample;
  const pairs=[];
  for(const candidates of Object.values(Object.groupBy(rows,r=>r.f))){
    assert.equal(candidates.length,2);
    const stock=candidates.find(r=>r.arm==='before'),final=candidates.find(r=>r.arm==='after');
    const p=plan.find(p=>p.f===stock.f);
    assert.equal(p.sha256,stock.sha256);
    if(mode==='gallery'){assert.equal(stock.seed,p.seed);assert.equal(stock.index,p.level);}
    for(const key of ['baseId','index','sha256','seed','workers','baseEffort','hardware','duration'])assert.deepEqual(stock[key],final[key]);
    assert.deepEqual(stock.audit.seeds,final.audit.seeds);
    for(const r of candidates){
      assert(r.passed&&r.gpu&&r.gpuReceiptsIncludingWarmup>0&&r.inspection.staticPresets);
      assert.equal(r.duration,split.budgetMs);
      assert.equal(r.inspection.release,frozen.builds[r.arm]);
      assert.equal(r.replay.invalid+r.replay.cacheHits,0);
      assert.equal(r.firstHarderByRole.cpu+r.firstHarderByRole.gpu,r.harderTotal);
      assert.equal(r.witnesses.length,r.firstFourMs===null?0:4);
      if(r.witnesses.length){
        assert.equal(r.witnesses.at(-1).ms,r.firstFourMs);
        assert.equal(new Set(r.witnesses.map(w=>w.id)).size,4);
        assert(r.witnesses.every(w=>w.effort>r.baseEffort));
      }
    }
    pairs.push({f:stock.f,title:stock.game,stock,final,arms:candidates.map(r=>r.arm),order:rows.indexOf(candidates[0])});
  }
  pairs.sort((a,b)=>a.order-b.order);
  if(mode==='gallery')assert.equal(pairs.length,65);
  const {planned,failures,...published}=report[mode];
  assert.equal(planned,pairs.length+failures/2);
  assert.deepEqual(summary(pairs),published);
  const check=report[mode+'NoAction'];
  const subset=pairs.filter(p=>check.ids.includes(p.stock.f));
  assert.equal(subset.length,check.ids.length);
  assert.deepEqual(liveSummary(subset),check.all);
  assert.deepEqual(liveSummary(subset,true),check.strict);
  if(mode==='holdout'){
    const other=pairs.filter(p=>eligibility.find(r=>r.f===p.stock.f).differentAuthor);
    assert.deepEqual(liveSummary(other),report.otherAuthors);
    assert.deepEqual(liveSummary(other,true),report.otherAuthorsStrict);
  }
});
