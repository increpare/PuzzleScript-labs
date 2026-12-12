'use strict';
const assert = require('node:assert/strict');
const {fs,path,work,read} = require('./paths.cjs');
const {boardId} = require('./atlas-trace.cjs');
const {differsBy} = require('./board-variety.cjs');
const dir = path.join(work,'abstract-generator-dec05');
const games = ['Sokoban Basic','IceCrates','Atlas Shrank','Lunar Lockout','NotSnake','Dungeon Janitor'];
const sum = a=>a.reduce((x,y)=>x+y,0);
const mean = a=>sum(a)/a.length;
function median(values) {
  const a=[...values].sort((x,y)=>x-y);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
}
const time = ms=>ms==null?'miss':(ms/1000).toFixed(3);
function validate(row) {
  assert(row.passed && row.replay.invalid===0 && row.replay.cacheHits===0);
  assert(row.hardware.hostname==='DESKTOP-JGRH0EH' && row.workers===8);
  assert(row.gpu ? row.counters.gpu_attempts>0 && row.gpuReceiptsIncludingWarmup>0 : row.counters.gpu_attempts===0);
  assert.equal(row.counters.gpu_errors,0);
  assert(row.replay.checked>=row.harderTotal);
  const boards=row.witnesses;
  assert.equal(boards.length,row.firstFourMs==null?0:4);
  if(boards.length) assert.equal(boards[3].ms,row.firstFourMs);
  for(let i=0;i<boards.length;i++) {
    const r=boards[i];
    assert.equal(r.id,boardId(r.board));
    assert(r.effort>row.baseEffort && r.id!==row.baseId);
    for(let j=0;j<i;j++) assert(differsBy(r.board,boards[j].board,Math.max(2,Math.ceil(r.board.w*r.board.h*0.02))));
  }
}
function compare(phase,rows,out) {
  const table=[], summary=[];
  for(const f of [...new Set(rows.map(r=>r.f))].sort((a,b)=>a-b)) {
    const paired=[];
    for(let round=0;round<4;round++) {
      const [c,g]=['cpu','cuda'].map(arm=>rows.find(r=>r.f===f && r.round===round && r.arm===arm));
      for(const field of ['sha256','seed','baseId','index','baseEffort','duration']) assert.equal(c[field],g[field]);
      assert.deepEqual(c.audit.seeds,g.audit.seeds);
      assert.deepEqual(c.hardware,g.hardware);
      assert.equal(c.audit.transformCount,g.audit.transformCount);
      const d=(g.firstFourMs??15000)-(c.firstFourMs??15000);
      paired.push({c,g,d});
      table.push([games[f],c.index,c.seed,time(c.firstFourMs),time(g.firstFourMs),Math.round(d),c.harder15,g.harder15,g.harder15-c.harder15]);
    }
    const stats=k=>{
      const a=paired.map(p=>p[k]);
      return [time(mean(a.map(r=>r.firstFourMs??15000))),a.filter(r=>r.firstFourMs===null).length,mean(a.map(r=>r.harder15)).toFixed(1)];
    };
    const cuda=paired.map(p=>p.g);
    summary.push([games[f],...stats('c'),...stats('g'),paired.filter(p=>p.d<0).length+'/4',
      sum(cuda.map(r=>r.firstHarderByRole.cpu)),sum(cuda.map(r=>r.firstHarderByRole.gpu))]);
  }
  out.push('## '+(phase==='pairs'?'Four-seed comparison':'Independent six-game comparison'),'',
    '| Game | CPU seconds | CPU misses | CPU harder at 15 s | CUDA seconds | CUDA misses | CUDA harder at 15 s | CUDA faster | Hybrid harder first found by CPU | By GPU |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for(const row of summary) out.push('| '+row.join(' | ')+' |');
  out.push('','Times and yields are four-seed means. The last two columns count first qualifying emissions of distinct grids across all four hybrid runs. A grid can be found by both producers.','','| Game | Level index | Seed | CPU s | CUDA s | CUDA minus CPU ms | CPU yield | CUDA yield | Yield difference |','|---|---:|---:|---:|---:|---:|---:|---:|---:|');
  for(const row of table) out.push('| '+row.join(' | ')+' |');
  out.push('');
  if(phase==='pairs') {
    out.push('In the matched 15-second pilot the mean number of native CPU assessment requests per run was '+
      [0,5].map(f=>games[f]+' '+['cpu','cuda'].map(k=>Math.round(mean(rows.filter(r=>r.f===f && r.arm===k).map(r=>r.counters.cpu_assessments))).toLocaleString('en-US')).join(' with CPU alone and ')+' with CUDA').join(', and ')+
      '. The drop in Sokoban CPU work coincided with few new GPU discoveries. Dungeon Janitor kept nearly the same CPU request count and gained distinct boards from the GPU. These are counts of the live portfolio. They include changes to the work the generator discovers.','');
  }
}
function atlas(rows,out) {
  out.push('## Atlas Shrank, level index 6','','Each run used the combined hybrid and lasted 30 seconds. Only the traced runs recorded individual request intervals.','','| Seed | Run | Four, s | Miss by 15 s | Harder at 15 s | Harder at 30 s |','|---:|---|---:|---:|---:|---:|');
  for(const r of rows) out.push('| '+[r.seed,r.arm,time(r.firstFourMs),Number(r.firstFourMs==null||r.firstFourMs>15000),r.harder15,r.harderTotal].join(' | ')+' |');
  out.push('','The following times follow each member of the first qualifying quartet of each traced run. The request belongs to the emitting producer and is matched by result object, including across the emission copy. Native time includes transport to the solver. GPU requests also include discovery and admission. Repeats count completed, successful top-level assessment requests on the grid through first emission, across owners, including the winning request.','','| Seed | Effort | Producer | Request entered, s | Request duration, ms | Native, ms | Native validation, ms | Return to emit, ms | Emit, s | Successful assessments |','|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|');
  const last=[];
  for(const r of rows.filter(r=>r.trace)) {
    for(const b of r.witnesses) {
      const stages=r.trace.intervals.filter(e=>e.id===b.id);
      const emit=stages.find(e=>e.method==='emit' && e.role===b.role && e.effort===b.effort && Math.abs(e.start-b.ms)<10);
      assert(emit,'Missing witness emission');
      const req=stages.find(e=>e.request!=null && e.request===emit.resultRequest);
      if(req) assert(req.owner===emit.owner && req.role===emit.role && req.end<=emit.start+0.01);
      if(b===r.witnesses.at(-1) && req) last.push({seed:r.seed,req,emit});
      const prior=stages.filter(e=>e.end<=emit.start && ((e.role==='cpu' && e.method==='assess') || e.method==='auxiliary'));
      out.push('| '+[r.seed,b.effort,emit.role,req?time(req.start):'unresolved',req?(req.end-req.start).toFixed(1):'—',
        req?.transport?.native_ms?.toFixed(1)??'—',req?.transport?.validation_ms?.toFixed(1)??'—',req?(emit.start-req.end).toFixed(1):'—',time(emit.start),prior.length].join(' | ')+' |');
    }
  }
  out.push('');
  for(const {seed,req,emit} of last) out.push('Seed '+seed+' entered the winning fourth board’s '+req.role.toUpperCase()+' assessment '+time(req.start)+' s after start. The request took '+time(req.end-req.start)+' s. The generator emitted the assessed board '+(emit.start-req.end).toFixed(2)+' ms later.','');
  out.push('GPU candidate requests completed during the first 15 seconds of the traces. Counts include shared and repeated requests. An unresolved bounded search can still have a solution.','','| Seed | Unresolved | Solved at or below authored effort | Solved above authored effort |','|---:|---:|---:|---:|');
  for(const r of rows.filter(r=>r.trace)) {
    const bins=r.trace.completedBySecond.slice(0,15);
    out.push('| '+[r.seed,...['unresolved','easy','harder'].map(tag=>sum(bins.map(b=>b?.['gpu_'+tag]||0)))].join(' | ')+' |');
  }
  out.push('','Historical visible quartet grids looked up by exact identity over the new traced runs. Each count is out of four.','','| Seed | Successful recorded work | Emitted | Emitted harder | In fresh quartet |','|---:|---:|---:|---:|---:|');
  for(const r of rows.filter(r=>r.trace)) {
    const {previous,intervals}=r.trace;
    const count=fn=>previous.filter(id=>intervals.some(e=>e.id===id && fn(e))).length;
    out.push('| '+[r.seed,count(e=>e.method!=='emit'),count(e=>e.method==='emit'),count(e=>e.method==='emit' && e.effort>r.baseEffort),previous.filter(id=>r.witnesses.some(w=>w.id===id)).length].join(' | ')+' |');
  }
  out.push('');
}
function main() {
  const out=['# MIS95 generator measurements on the Windows desktop',''];
  const rows=fs.readdirSync(dir).filter(n=>/^(pairs|atlas|confirm)-\d+-\d+-\w+\.json$/.test(n)).map(n=>read(path.join(dir,n)));
  rows.forEach(validate);
  const h=rows[0].hardware;
  assert(rows.every(r=>JSON.stringify(r.hardware)===JSON.stringify(h)));
  const stopOffsets=rows.map(r=>r.stopMs-r.duration);
  const confirm=rows.filter(r=>r.phase==='confirm');
  if(confirm.length===48) {
    const cpu=confirm.filter(r=>r.arm==='cpu'),cuda=confirm.filter(r=>r.arm==='cuda');
    const capped=r=>r.firstFourMs??15000;
    const cpuWins=cpu.filter(r=>capped(r)<capped(cuda.find(g=>g.f===r.f && g.round===r.round))).length;
    out.push('Across 24 independent matched assignments, enabling CUDA changed the mean time to four harder boards from **'+
      time(mean(cpu.map(capped)))+' s to '+time(mean(cuda.map(capped)))+' s**. CPU alone reached four sooner on '+cpuWins+' assignments. Both configurations reached four within 15 seconds on '+cpu.filter(r=>r.firstFourMs!==null && cuda.some(g=>g.f===r.f && g.round===r.round && g.firstFourMs!==null)).length+' of the 24 assignments.','');
  }
  out.push(h.os+' on '+h.hostname+' with '+h.cpu+', '+h.gpu+', driver '+h.driver+'.','',
    'The timer starts immediately before the packaged generator receives the start command, with the authored game compiled, its base effort supplied and its workers warmed. It ends for the primary metric when the generator has emitted four mutually distinct solved grids, each harder than the authored level. Each pair differs on at least two tiles or 2% of tiles rounded up, whichever is larger. Each unique grid counts toward yield once, at its first qualifying score. All pairs used the same preview build, starting grid, transforms, eight owner seeds and eight native CPU producers. CUDA adds discovery and its scoring workers. CPU and hybrid ran sequentially in alternating order. Times exclude process launch, warm-up, rendering and the final independent replay. Each miss in a 15-second paired trial contributes 15 seconds to its mean.','');
  compare('pairs',rows.filter(r=>r.phase==='pairs'),out);
  const gate=read(path.join(dir,'six-game-gate.json'));
  out.push('The extension required the expected mode to be faster on at least three of four seeds in each game, faster on average, with equal or higher total yield and equal or fewer misses. The pilot '+(gate.every(r=>r.qualifies)?'passed':'did not pass')+' this rule.','');
  if(gate.every(r=>r.qualifies)) {assert.equal(confirm.length,48);compare('confirm',confirm,out);}
  const traced=rows.filter(r=>r.phase==='atlas');
  assert.equal(traced.length,4);
  atlas(traced,out);
  out.push('## Repeatability and validation','',
    'For scale, the eight historical pairs of identical stock CUDA runs used the ranked-card endpoint. Their median absolute paired timing differences were '+[0,5].map(f=>{
      const values=Array.from({length:8},(_,t)=>{
        const [a,b]=['released8','releaseRepeat8'].map(arm=>read(path.join(work,'packaged-generate-holdout',[f,t,arm].join('-')+'.json')));
        assert(a.seed===b.seed && a.index===b.index);
        return Math.abs((a.simultaneousEditorFourthMs??15000)-(b.simultaneousEditorFourthMs??15000));
      });
      return median(values).toFixed(1)+' ms on '+games[f]+' (range '+Math.min(...values).toFixed(1)+'–'+Math.max(...values).toFixed(1)+' ms)';
    }).join(' and ')+'. Those measurements used a different build and endpoint and provide only a rough scale.','',
    rows.length+' completed runs. The released original engine independently replayed '+sum(rows.map(r=>r.replay.checked)).toLocaleString('en-US')+' distinct board-and-path pairs counted within runs. Validation cache hits and invalid replays were both zero. The actual Stop request ranged from '+Math.min(...stopOffsets).toFixed(1)+' to +'+Math.max(...stopOffsets).toFixed(1)+' ms relative to the nominal deadline. Timestamps beyond the deadline were filtered out before counting. Every run drained active generator jobs and closed its workers before the next run. Individual JSON receipts contain the seeds, inputs, quartet grids and paths, worker counts, hardware, CUDA counters, and supervisor receipt.','');
  fs.writeFileSync(path.join(dir,'RESULTS.md'),out.join('\n'));
}
if(require.main===module) main();
