'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {liveSummary,bootstrap}=require('../gallery/metrics.cjs');
const read=name=>fs.readFileSync(path.join(__dirname,'evidence',name),'utf8').trim();
const rows=name=>read(name).split('\n').map(l=>JSON.parse(l));
const summary=JSON.parse(read('summary.json'));
const runs=JSON.parse(read('runs.json'));
const worker=JSON.parse(read('worker.json'));
const prior=Object.groupBy(rows('../../gallery/evidence/live.jsonl'),r=>r.f);
const gallery=Object.groupBy(rows('live.jsonl'),r=>r.f);
test('the deployed worker, tagged binary and frozen controls agree',()=>{
  const fixed=runs.find(r=>r.label==='dual'),live=runs.find(r=>r.label==='live');
  assert.equal(worker.after,fixed.binaries.dual);
  assert.deepEqual(worker,live.binaries);
  for(const r of runs){
    assert.equal(r.hardware.hostname,'DESKTOP-JGRH0EH');
    assert.deepEqual(r.hardware,live.hardware);
    assert.equal(r.programs.final,worker.before);
    assert.equal(r.cuda,worker.cuda);
    assert.equal(r.digest,live.digest);
  }
  assert.equal(summary.fixed.all.levels,260);
  assert.equal(summary.fixed.all.games,125);
  assert.equal(read('boards.csv').split('\n').length,261);
  assert.equal(read('games.csv').split('\n').length,126);
  assert.equal(read('counters.csv').split('\n').length,251);
});
test('the fixed-budget cross-check covers the union of both arms’ displayed quartets',()=>{
  const expected=new Set(rows('live.jsonl').flatMap(r=>r.witnesses.map(w=>r.f+'-'+w.id)));
  const actual=read('generated.csv').split('\n').slice(1).map(l=>{
    const m=l.match(/^(\d+),.*,"([a-f0-9]{64})","(solved|timeout)",\d+,[^,]*,"[a-f0-9]{64}"$/);
    assert(m,l);
    return m[1]+'-'+m[2];
  });
  assert.equal(actual.length,expected.size);
  assert.deepEqual(new Set(actual),expected);
  assert.equal(summary.generated.count,actual.length);
});
test('desktop generation exercised CPU and GPU, replayed results and stopped',()=>{
  const smoke=JSON.parse(read('smoke.json'));
  assert(smoke.passed&&smoke.result.stopped);
  assert.equal(smoke.build,'mis95-rules');
  assert(smoke.result.receipts>0&&smoke.result.controller.cpu_assessments>0);
  assert.equal(smoke.result.controller.gpu_errors,0);
  assert.deepEqual(smoke.result.errors,[]);
  assert(smoke.result.replay.checked>=4&&!smoke.result.replay.invalid);
});
test('all prior matched games are retained, both arms used CUDA and replayed every proof',()=>{
  assert.equal(Object.keys(gallery).length,65);
  const a=[],b=[];
  for(const {f,seed,sha256,level,duration,effort} of JSON.parse(read('../../gallery/evidence/plan.json'))){
    if(!prior[f]||prior[f].length!==2)continue;
    const pair=gallery[f];assert.equal(pair.length,2);
    const stock=pair.find(r=>r.arm==='stock'),final=pair.find(r=>r.arm==='rules');
    const previous=prior[f].find(r=>r.arm==='final');
    assert.equal(final.inspection.release,worker.identity);
    for(const r of [stock,final]){
      assert(r.passed&&r.gpu&&r.gpuReceiptsIncludingWarmup>0&&r.inspection.staticPresets);
      assert.equal(r.seed,seed);assert.equal(r.index,level);
      assert.equal(r.sha256,sha256);assert.equal(r.duration,duration);
      assert.equal(r.baseEffort,effort);assert.equal(r.baseId,previous.baseId);
      assert.equal(r.workers,previous.workers);assert.deepEqual(r.hardware,previous.hardware);
      assert.deepEqual(r.audit.seeds,previous.audit.seeds);
      assert.equal(r.audit.transformCount,previous.audit.transformCount);
      assert.equal(r.replay.invalid+r.replay.cacheHits,0);
      assert.equal(r.firstHarderByRole.cpu+r.firstHarderByRole.gpu,r.harderTotal);
      assert.equal(r.witnesses.length,r.firstFourMs===null?0:4);
      if(r.witnesses.length)assert.equal(r.witnesses.at(-1).ms,r.firstFourMs);
    }
    a.push({stock,final});b.push({stock:previous,final});
  }
  assert.equal(a.length,65);
  for(const [v,pairs] of [['fresh',a],['historical',b]]){
    const s=summary.live[v];
    assert.deepEqual(liveSummary(pairs),s.all);
    assert.deepEqual(liveSummary(pairs,true),s.refined);
    assert.deepEqual(bootstrap(pairs),s.intervals);
  }
});
