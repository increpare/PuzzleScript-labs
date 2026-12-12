'use strict';
const assert = require('node:assert/strict');
const {fs,path,read} = require('./paths.cjs');
const {dir,receipt,permutations} = require('./refinement-resume.cjs');
const contract=read(path.join(dir,'contract.json'));
const build=read(path.join(dir,'build.json'));
const sum=(values)=>values.reduce((a,b)=>a+b,0);
const sec=ms=>(ms/1000).toFixed(2);
const cap=r=>r.firstFourMs??15000;
const time=r=>r.firstFourMs===null?'miss':sec(r.firstFourMs);
function group(phase,f,t,arms) {
  const rows=Object.fromEntries(arms.map(arm=>[arm,read(receipt(phase,f,t,arm))]));
  const c=rows.control;
  for(const [arm,r] of Object.entries(rows)) {
    assert(r.passed && r.arm===arm && r.duration===15000 && r.f===f && r.round===t);
    for (const k of ['seed','index','sha256','baseId','baseEffort','supervisorReceipt']) assert.equal(c[k],r[k]);
    assert.deepEqual(r.hardware,contract.hardware);
    assert.deepEqual(c.audit.seeds,r.audit.seeds);
    assert.equal(r.replay.invalid+r.replay.cacheHits,0);
    assert(r.gpu && r.workers===8 && r.counters.gpu_attempts>0);
    if(arm==='resume') assert.equal(r.inspection.resumed,r.inspection.backfilled-r.inspection.backfillInterrupted);
  }
  return rows;
}
const hard=permutations.map((arms,t)=>group('hard',2,t,arms));
const transfer=Array.from({length:6},(_,f)=>[0,1].map(t=>group('transfer',f,t,['control','resume'])));
const all=[...hard,...transfer.flat()].flatMap(Object.values);
function stats(rows,arm) {
  const rr=rows.map(p=>p[arm]);
  return {mean:sum(rr.map(cap))/rr.length,misses:rr.filter(r=>r.firstFourMs===null).length,
    yield:sum(rr.map(r=>r.harder15)),wins:rows.filter(p=>cap(p[arm])<cap(p.control)).length,
    ties:rows.filter(p=>cap(p[arm])===cap(p.control)).length};
}
const line=(cells)=>'| '+cells.join(' | ')+' |';
const name=r=>r.game.replace(/^.*[\\/]/,'').replace(/\.txt$/,'');
const hardStats=Object.fromEntries(['control','defer','resume'].map(a=>[a,stats(hard,a)]));
const fixedMs=k=>sum(contract.cases.map(d=>d[k]));
const h=contract.hardware;
let lines=['# Resuming native MIS95 difficulty assessment','',
  'Warm generator dispatch on '+h.hostname+' running '+h.os+', '+h.cpu+', '+h.gpu+', driver '+h.driver+'. All timed runs used eight CPU producers and CUDA.',
  '', '## Native equivalence','',
  'Across '+contract.cases.length+' recovered Atlas Shrank grids, one worker solved the primary and a second worker completed the original supplemental scoring code. The resulting scores, individual lanes, primary expansion counts and paths equalled independent full assessments from the packaged native worker. A separate deferred-BFS comparison also matched. The released game engine replayed '+contract.replay.checked+' fixed-board proofs. All passed.',
  '', 'The worker rejected five mismatches before scoring ('+contract.negatives.join(', ')+').',
  '', 'The timings below sum one serial observation per grid on each path.',
  '', '| Full packaged score | Capture primary | Resume remaining work | Capture plus resume |',
  '|---:|---:|---:|---:|',line([sec(fixedMs('fullMs')),sec(fixedMs('primaryRequestMs')),sec(fixedMs('supplementalRequestMs')),sec(fixedMs('primaryRequestMs')+fixedMs('supplementalRequestMs'))].map(v=>v+' s')),
  '', '## Atlas Shrank, level index 6','',
  'Six fresh seeds covered all six execution orders of the three configurations. Control used the packaged worker with ordinary scoring. Restart and resume used the private worker, the same early difficulty bound, the same queue of two boards per producer and the same four-second eligibility rule. Restart called ordinary assessment again. Resume ran only the remaining lanes with their original budgets. All three kept the ordinary gate and scoring policy for candidates outside the deferred queue.',
  '', '| Configuration | Mean time to four (s) | Misses / 6 | Harder boards by 15 s, total | Faster / tied vs control |',
  '|---|---:|---:|---:|---:|'];
for(const [arm,label] of [['control','Current'],['defer','Defer and restart'],['resume','Defer and resume']]) {
  const s=hardStats[arm];
  lines.push(line([label,sec(s.mean),s.misses,s.yield,arm==='control'?'—':s.wins+' / '+s.ties]));
}
lines.push('', '| Seed | Current (s) | Restart (s) | Resume (s) | Yield, current / restart / resume | Resumes completed |',
  '|---:|---:|---:|---:|---:|---:|');
for (const {control:c,defer:d,resume:r} of hard) {
  lines.push(line([c.seed,time(c),time(d),time(r),[c,d,r].map(v=>v.harder15).join(' / '),r.inspection.resumed]));
}
const totalStat=(arm,key)=>sum(hard.map(p=>p[arm].inspection[key]));
const pairedHits=hard.filter(p=>p.control.firstFourMs!==null && p.resume.firstFourMs!==null);
const slowest=pairedHits.sort((a,b)=>(cap(b.resume)-cap(b.control))-(cap(a.resume)-cap(a.control)))[0];
if(slowest && cap(slowest.resume)>cap(slowest.control)) {
  const describe=r=>{
    const times=r.witnesses.map(v=>v.ms).sort((a,b)=>a-b);
    assert.equal(times.length,4);
    assert.equal(times[3],r.firstFourMs);
    return sec(times[2])+' s and '+sec(times[3])+' s';
  };
  lines.push('','Among seeds where both arms reached four, the largest slowdown was on seed '+slowest.control.seed+
    '. The third and fourth members of its first qualifying quartet arrived at '+describe(slowest.control)+
    ' under current scoring, and '+describe(slowest.resume)+' under resume. These are candidate arrival times.');
}
lines.push('','On the hard seeds, restart spent '+sec(totalStat('defer','backfillPrimaryMs'))+' worker-seconds repeating successful primary searches. Resume finished '+totalStat('resume','resumed')+' continuations carrying '+sec(totalStat('resume','reusedPrimaryMs'))+' worker-seconds of already completed primary search. At Stop, '+totalStat('resume','backfillInterrupted')+' attempted continuations were interrupted and '+totalStat('resume','pending')+' remained queued. Worker time is summed across producers. The original upper bound excludes these boards from the harder shortlist.',
  '', '## Held-out transfer','',
  'Each row contains two fresh matched seeds. Counts include both seeds. The run order alternated within game.',
  '', '| Game and level indices | Current mean (s) | Resume mean (s) | Misses, current / resume | 15 s yield, current / resume | Resume wins / ties |',
  '|---|---:|---:|---:|---:|---:|');
for(const p of transfer) {
  const c=stats(p,'control'),v=stats(p,'resume');
  lines.push(line([name(p[0].control)+' ('+p.map(r=>r.control.index).join(', ')+')',sec(c.mean),sec(v.mean),c.misses+' / '+v.misses,c.yield+' / '+v.yield,v.wins+' / '+v.ties]));
}
const tc=stats(transfer.flat(),'control'),tr=stats(transfer.flat(),'resume');
lines.push(line(['All 12 pairs',sec(tc.mean),sec(tr.mean),tc.misses+' / '+tr.misses,tc.yield+' / '+tr.yield,tr.wins+' / '+tr.ties]),
  '', '## Decision','',
  'Keep the current generator as the default. The private continuation preserved exact scoring on the fixed boards and eliminated repeat primary searches on completed backfills. Time to four increased on average in both the hard Atlas and transfer samples. The transfer yield gain was concentrated on the easier Atlas levels. Two seeds per game provide limited evidence for a game-specific policy.',
  '', 'Timing begins at warm generator dispatch. Four boards must all exceed the authored effort and differ pairwise by at least two tiles or 2% of tiles rounded up, whichever is larger. Misses contribute 15 seconds to the means. Yield counts distinct harder grids observed by 15 seconds. These timings omit desktop app startup and painting. Real-time budgets and concurrent workers can change completion order across matched seeds.',
  '', 'All '+all.length+' timed runs passed their Stop and drain checks. The released game engine independently replayed '+sum(all.map(r=>r.replay.checked))+' unique board-and-path outputs across those runs with zero invalid paths and zero cache hits. Each JSON receipt retains board witnesses, budgets, producer seeds and hardware. Binary and native source digests are recorded in build.json.',
  '', 'The private worker SHA-256 was '+build.exe+'.','');
fs.writeFileSync(path.join(dir,'RESULTS.md'),lines.join('\n'));
