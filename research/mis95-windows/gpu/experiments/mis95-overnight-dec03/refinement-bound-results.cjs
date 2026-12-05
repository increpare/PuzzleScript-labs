'use strict';
const assert=require('node:assert/strict');
const {fs,path,read}=require('./paths.cjs');
const {dir,pair,capped,transferGate}=require('./refinement-bound.cjs');
const {boardId}=require('./atlas-trace.cjs');
const {differsBy}=require('./board-variety.cjs');
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const mean=xs=>sum(xs)/xs.length;
const median=xs=>{const a=[...xs].sort((x,y)=>x-y);return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
const sec=ms=>(ms/1000).toFixed(2);
const row=(...values)=>'| '+values.join(' | ')+' |';
function validate(r,hardware) {
  assert.deepEqual(r.hardware,hardware);
  assert(r.gpu && r.workers===8 && r.gpuReceiptsIncludingWarmup>0 && r.counters.gpu_attempts>0);
  assert(r.counters.gpu_errors===0 && r.replay.cacheHits===0 && r.replay.invalid===0);
  assert(r.replay.checked>=r.harderTotal && r.audit.seeds.length===8 && r.audit.seeds[0]===r.seed);
  assert.equal(r.witnesses.length,r.firstFourMs===null?0:4);
  for(const [i,w] of r.witnesses.entries()) {
    assert(w.effort>r.baseEffort && w.id===boardId(w.board) && w.id!==r.baseId);
    for(const o of r.witnesses.slice(0,i))
      assert(differsBy(o.board,w.board,Math.max(2,Math.ceil(w.board.w*w.board.h*.02))));
  }
}
function stats(pairs) {
  const arm=k=>[sec(mean(pairs.map(p=>capped(p[k])))),pairs.filter(p=>p[k].firstFourMs===null).length,mean(pairs.map(p=>p[k].harder15)).toFixed(1)];
  return [...arm('c'),...arm('v'),pairs.filter(p=>p.delta<0).length+'/'+pairs.length,sec(median(pairs.map(p=>p.delta)))];
}
function main() {
  const contract=read(path.join(dir,'contract.json')), fixed=read(path.join(dir,'fixed-grids.json'));
  const h=contract.hardware;
  assert(contract.passed && fixed.passed);
  assert.deepEqual(h,fixed.hardware);
  const hard=Array.from({length:8},(_,t)=>pair('hard',2,t));
  const transfer=fs.readdirSync(dir).filter(n=>n.startsWith('transfer-') && n.endsWith('-control.json')).map(n=>{
    const r=read(path.join(dir,n));return pair('transfer',r.f,r.round);
  });
  const passed=transferGate();
  assert.equal(transfer.length,passed?12:0);
  const pairs=[...hard,...transfer], runs=pairs.flatMap(p=>[p.c,p.v]);
  assert.equal(new Set(pairs.map(p=>p.c.seed)).size,pairs.length);
  runs.forEach(r=>validate(r,h));
  const ordinary=[],gated=[];
  for(const c of fixed.cases) {
    assert.equal(c.draws.length,4);
    ordinary.push(mean(c.draws.filter(d=>d.gate===0).map(d=>d.ms)));
    gated.push(mean(c.draws.filter(d=>d.gate===3844).map(d=>d.ms)));
  }
  const inspections=hard.map(p=>p.v.inspection);
  const count=key=>sum(inspections.map(s=>s[key]));
  const out=['# Deferring refinement during MIS95 generation','',
    'On eight fresh Atlas Shrank level 6 seeds, the mean time to four distinct harder boards changed from **'+sec(mean(hard.map(p=>capped(p.c))))+' s to '+sec(mean(hard.map(p=>capped(p.v))))+' s**. The mean paired change was '+mean(hard.map(p=>p.delta)).toFixed(2)+' ms (deferred minus control). The prototype was faster on '+hard.filter(p=>p.delta<0).length+' of eight seeds. '+(passed?'It met the criteria for a six-game transfer test.':'It did not meet the criteria for a six-game transfer test.') ,'',
    h.os+' on '+h.hostname+' with '+h.cpu+', '+h.gpu+', driver '+h.driver+'. Warm FirstCardsCombined generator, eight native CPU producers and CUDA in both arms.','',
    '## Exact-board timing','',
    'The trace contained 13 fully refined assessments whose primary expansion count was at or below the authored effort. Stored grid identities recovered '+fixed.cases.length+' distinct inputs. The packaged native solver assessed each with identical deterministic work limits twice per mode, counterbalancing the order. The ordinary gate was zero and the stricter gate was 3,844, one above the authored effort. Original-engine replay checked the returned paths.','',
    'Summing the mean request time per grid gave '+sec(sum(ordinary))+' s for ordinary scoring and '+sec(sum(gated))+' s for the gated requests, a '+(100*(1-sum(gated)/sum(ordinary))).toFixed(1)+'% difference in this serial measurement. The gated request returns a validated solution and an upper bound. Reporting a final score for a deferred grid still requires its usual assessment.','',
    row('Grid ID prefix','Primary expansions','Full effort','Full ms','Gated ms'),'|---|---:|---:|---:|---:|'];
  for(const [i,c] of fixed.cases.entries()) out.push(row(c.id.slice(0,12),c.draws[0].expanded,c.draws.find(d=>d.gate===0).effort,ordinary[i].toFixed(1),gated[i].toFixed(1)));
  out.push('','## Live generator comparison','',
    'While the quartet is missing, the prototype raises the native refinement gate only for CPU candidate assessments. It permits up to two deferred grids per producer. At a subsequent step a producer can resume the oldest after four seconds or when four qualifying boards have arrived, alternating resumed and fresh work. The native worker re-runs the primary search with the original options to finish a deferred board. Only ordinary results enter the shortlist. Stopping cancels in-flight work and discards any easier grids still in the queue.','',
    'Paired trials used the same starting grid, transforms, owner seeds, search limits, and 15-second window. Run order alternated. Timing starts at the generation command after warm-up. Four solved grids must exceed the authored score and differ pairwise by at least two tiles or 2% of tiles rounded up, whichever is larger. A miss contributes 15 seconds to the mean. Yield counts distinct harder grids emitted within 15 seconds. The transfer criterion required five of eight timing wins, a lower capped mean, at most as many misses, and equal or higher total yield.','',
    row('Game and starting levels','Control s','Misses','Yield','Deferred s','Misses','Yield','Deferred faster','Median paired change s'),'|---|---:|---:|---:|---:|---:|---:|---:|---:|');
  out.push(row('Atlas Shrank, level 6',...stats(hard)));
  if(transfer.length) for(const f of [2,0,5,1,3,4]) {
    const group=transfer.filter(p=>p.c.f===f);
    out.push(row(group[0].c.game+' '+[...new Set(group.map(p=>p.c.index))].join(', '),...stats(group)));
  }
  out.push('',row('Game','Index','Seed','Control s','Deferred s','Control yield','Deferred yield','Grids postponed','Rescore attempts','Pending at Stop'),'|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  const pretty=r=>r.firstFourMs===null?'miss':sec(r.firstFourMs);
  for(const {c,v} of pairs) out.push(row(c.game,c.index,c.seed,pretty(c),pretty(v),c.harder15,v.harder15,v.inspection.postponed,v.inspection.backfilled,v.inspection.pending));
  out.push('','Across the eight hard-level treatment runs, workers postponed '+count('postponed')+' assessments and began '+count('backfilled')+' rescoring attempts. '+count('backfillInterrupted')+' attempts were interrupted or inconclusive and '+count('pending')+' lower-priority grids were still queued at Stop. Successful rescoring attempts spent '+sec(count('backfillPrimaryMs'))+' worker-seconds repeating primary search. '+count('recheckHarder')+' returned a harder score when rescored.','',
    'The fixed boundary check covered '+contract.cases.length+' configurations on three grids, including equality and both adjacent thresholds. All cases in which the primary exceeded the authored threshold preserved the control’s difficulty lanes and score. The shipped engine performed '+sum(runs.map(r=>r.replay.checked)).toLocaleString('en-US')+' uncached board-and-path replays from '+runs.length+' timed runs, plus '+(contract.replay.checked+fixed.replay.checked)+' correctness and fixed-grid replays. Every replay passed.','',
    'The native scorer already separates the primary result from the greedy, weighted A* and BFS passes. A continuation could retain the validated primary solution, expansion count and score with the board and compiled revision, then run only the outstanding passes using their original limits. The present measurements cover rescoring through the packaged assess operation. A continuation would require its own equivalence and timing comparison.','');
  fs.writeFileSync(path.join(dir,'RESULTS.md'),out.join('\n'));
}
if(require.main===module) main();
