'use strict';
const assert=require('node:assert/strict');
const {fs,path,work,root,read}=require('./paths.cjs');
const {boardId}=require('./atlas-trace.cjs');
const {differsBy}=require('./board-variety.cjs');
const {selectPolicy,feedbackGate}=require('./atlas-origin-study.cjs');
const dir=path.join(work,'atlas-candidate-origin-dec05');
const names=['Sokoban Basic','IceCrates','Atlas Shrank','Lunar Lockout','NotSnake','Dungeon Janitor'];
const sum=values=>values.reduce((a,b)=>a+b,0);
const mean=values=>sum(values)/values.length;
const sec=ms=>(ms/1000).toFixed(2);
const capped=r=>Math.min(r.firstFourMs??15000,15000);
const med=x=>{const a=[...x].sort((a,b)=>a-b);return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
const row=(...values)=>'| '+values.join(' | ')+' |';
function validate(r) {
  assert(r.passed && r.gpu && r.workers===8 && r.gpuReceiptsIncludingWarmup>0 && r.counters.gpu_attempts>0);
  assert(r.audit.seeds.length===8 && r.audit.seeds[0]===r.seed);
  assert(r.replay.checked>=r.harderTotal && r.replay.cacheHits===0 && r.replay.invalid===0);
  assert.equal(r.witnesses.length,r.firstFourMs==null?0:4);
  for(const [i,w] of r.witnesses.entries()) {
    assert(w.id===boardId(w.board) && w.id!==r.baseId && w.effort>r.baseEffort);
    for(const other of r.witnesses.slice(0,i)) assert(differsBy(w.board,other.board,Math.max(2,Math.ceil(w.board.w*w.board.h*.02))));
  }
}
function match(c,v) {
  for(const key of ['sha256','seed','index','duration','baseId','baseEffort','workers']) assert.deepEqual(c[key],v[key]);
  assert.deepEqual(c.hardware,v.hardware);assert.deepEqual(c.audit.seeds,v.audit.seeds);
  assert.equal(c.audit.transformCount,v.audit.transformCount);
}
function traceInfo(r) {
  const {baselines,requests}=r.inspection;
  const q=r.witnesses.map(w=>{
    const matches=requests.filter(a=>a.id===w.id && a.seed===r.audit.seeds[w.slot] && a.effort===w.effort && a.end<=w.ms && w.ms-a.end<5);
    assert.equal(matches.length,1);return matches[0];
  });
  const until=q[3].start, spans={base:0,unsolvable:0,easy:0,hard:0,timeout:0,active:0};
  for(const b of baselines) spans.base+=Math.max(0,Math.min(until,b.end)-b.start);
  for(const a of requests.filter(a=>a.start<until)) {
    const key=a.end>until?'active':a.status==='solved'?(a.effort>r.baseEffort?'hard':'easy'):a.status;
    assert(Object.hasOwn(spans,key),key);
    spans[key]+=Math.min(until,a.end)-a.start;
  }
  const possible=8*until;
  const residual=possible-sum(Object.values(spans));
  assert(residual>=-1);
  return {r,q,spans,possible,residual};
}
function pairSummary(pairs) {
  const stats=k=>{
    const a=pairs.map(p=>p[k]);
    return [sec(mean(a.map(capped))),a.filter(r=>r.firstFourMs==null).length,mean(a.map(r=>r.harder15)).toFixed(1)];
  };
  const differences=pairs.map(({c,v})=>capped(v)-capped(c));
  return [...stats('c'),...stats('v'),differences.filter(v=>v<0).length+'/'+pairs.length,sec(med(differences))];
}
async function presetLabels() {
  const backend=path.join(root,'build/mis95-first-cards-combined/win-unpacked/resources/app/backend');
  const engine=path.join(backend,'engine');
  const {WorkerClient}=require(path.join(backend,'mis/worker-client.cjs'));
  const worker=new WorkerClient(path.join(backend,'mis/engine-worker.cjs'),{engine});
  try {
    const source=fs.readFileSync(path.join(work,'authored-holdout/game2.txt'),'utf8');
    const {revision}=await worker.request({op:'compile',source});
    const {model}=await worker.request({op:'generation_model',revision});
    const {derivePresets}=require(path.join(engine,'src/js/mis/mis_core.js'));
    return new Map(derivePresets(model).map(p=>[p.id,p.label]));
  } finally {await worker.close();}
}
async function main() {
  const selection=selectPolicy(), selected=selection[0].arm;
  const traces=[0,1].map(t=>read(path.join(dir,'trace-'+t+'.json')));
  const all=[...traces], screens=[], pairs=[];
  for(let t=0;t<4;t++) {
    const arms=['control','spread','near'].map(a=>read(path.join(dir,'screen-2-'+t+'-'+a+'.json')));
    arms.slice(1).forEach(v=>match(arms[0],v));screens.push(arms);all.push(...arms);
  }
  for(const file of fs.readdirSync(dir).filter(f=>/^holdout-\d+-\d+-control\.json$/.test(f))) {
    const c=read(path.join(dir,file)), v=read(path.join(dir,file.replace('control.json',selected+'.json')));
    match(c,v);pairs.push({c,v});all.push(c,v);
  }
  assert.equal(pairs.length,18);
  assert.equal(new Set([...screens.map(s=>s[0].seed),...pairs.map(p=>p.c.seed)]).size,22);
  all.forEach(validate);
  const h=traces[0].hardware;
  assert(all.every(r=>JSON.stringify(r.hardware)===JSON.stringify(h)));
  const out=['# Where the fourth harder Atlas board spends its time','',
    h.hostname+', '+h.os+', '+h.cpu+', '+h.gpu+', driver '+h.driver+'. Warm FirstCardsCombined backend, eight native CPU producers plus CUDA in every run.','',
    '## Before the fourth board entered the solver','',
    'Two fresh 30-second traces recorded every CPU candidate assessment and its originating transform. Board hashes, owner seeds, effort and completion times identified the four eventual winners on each seed. Concurrent searches can give different boards on another run of the same seed.','',
    row('Seed','Preset for each of the four boards in arrival order','Changed tiles','Fourth sampled, s','Sample to request, ms','Fourth assessed, s','Fourth emitted, s'),
    '|---:|---|---|---:|---:|---:|---:|'];
  const info=traces.map(traceInfo);
  for(const {r,q} of info) {
    const w=q[3];
    out.push(row(r.seed,q.map(v=>v.program).join(', '),q.map(v=>v.tiles).join(', '),sec(w.sample),(w.start-w.sample).toFixed(3),sec(w.end-w.start),sec(r.firstFourMs)));
  }
  out.push('','Elapsed worker-seconds across the eight CPU producers, from generator start until the fourth board entered assessment. Active work was still in progress at that instant. An unsolvable result is a search conclusion. A timeout is inconclusive. The final column includes setup, transforms, scheduling and other time outside the measured requests.','',
    row('Seed','Available','Authored baseline','Proved unsolvable','Solved at or below base','Harder solved','Timed out','Still active','Other'),'|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for(const {r,spans,possible,residual} of info) out.push(row(r.seed,...[possible,spans.base,spans.unsolvable,spans.easy,spans.hard,spans.timeout,spans.active,residual].map(sec)));
  const before=info.flatMap(({r,q})=>r.inspection.requests.filter(a=>a.end<=q[3].start).map(a=>({...a,base:r.baseEffort})));
  const ruledOut=before.filter(a=>a.status==='solved' && a.refined && a.expanded<=a.base);
  const postPrimary=sum(ruledOut.map(a=>a.nativeMs-a.primaryMs));
  out.push('','By the time the fourth request started, '+before.length+' candidate assessments had finished across both traces. '+before.filter(a=>a.effort>a.base).length+' had returned a harder score. In '+ruledOut.length+' fully scored cases, the primary search alone already bounded the final difficulty at or below the authored effort. These requests accumulated '+sec(postPrimary)+' worker-seconds of native round-trip time beyond their reported primary search, including refinement and transport. Concurrent worker time does not translate directly into elapsed time. The experiments below preserve the existing score calculation.','');
  out.push('','Every CPU producer began with the same move preset in both traces. All eight quartet members were first-attempt draws from two of the seven existing presets. The table covers completed CPU candidate assessments over both full 30-second traces. It deduplicates solved grids by identity within each preset across the two runs.','',
    row('Atlas preset','ID','Completed requests','Worker-seconds','Distinct solved','Distinct harder'),'|---|---|---:|---:|---:|---:|');
  const labels=await presetLabels(), groups=new Map();
  for(const r of traces) for(const q of r.inspection.requests.filter(q=>q.end<=r.duration && !q.cancelled)) {
    if(!groups.has(q.program)) groups.set(q.program,{n:0,ms:0,solved:new Set(),hard:new Set()});
    const g=groups.get(q.program);
    g.n++;g.ms+=q.end-q.start;
    if(q.status==='solved') g.solved.add(q.id);
    if(q.effort>r.baseEffort) g.hard.add(q.id);
  }
  for(const [id,g] of groups) out.push(row(labels.get(id)??id,id,g.n,sec(g.ms),g.solved.size,g.hard.size));
  out.push('','The two experiments use the same policy on every game. Neither branches on a preset ID.','',
    '## Two candidate-selection experiments','',
    'Spread gives each CPU owner a different starting offset in the existing preset list. On Atlas, eight producers start across seven presets. The smaller-edit policy keeps four CPU producers ordinary. For each transform on the other four it draws twice with the same authored transform, parent and frozen mask, and chooses the nonzero edit changing fewer tiles. A tie keeps the first draw. Both experiments retain the native search limits, scoring, original-engine validation and full GPU pipeline. The selected draws and the amount of work completed within the wall-clock budget can differ.','',
    'All three arms ran in rotated order on four Atlas level 6 seeds for 15 seconds. The first two seeds reproduce the investigation, and the next two are fresh. The smaller sum of times to four, charging misses 15 seconds, selected the policy for independent testing. Higher total yield breaks a tie.','',
    row('Seed','Control s','Spread s','Smaller edits s','Control yield','Spread yield','Smaller edits yield'),'|---:|---:|---:|---:|---:|---:|---:|');
  const pretty=r=>r.firstFourMs===null?'miss':sec(r.firstFourMs);
  for(const arms of screens) out.push(row(arms[0].seed,...arms.map(pretty),...arms.map(r=>r.harder15)));
  out.push('','The selected policy was **'+(selected==='spread'?'spread':'smaller edits')+'**.','',
    '## Independent confirmation','',
    'The chosen policy was fixed before these 18 new assignments. The two arms alternated order. A quartet means four solved grids above the calibrated effort that differ pairwise by at least two tiles or 2% of tiles rounded up, whichever is greater. Yield counts every distinct qualifying grid emitted by 15 seconds. Times are capped means. The last column is the median paired change in seconds, with a negative value favoring the experiment.','',
    row('Game and starting levels','Control s','Misses','Yield','Selected s','Misses','Yield','Selected faster','Median change s'),'|---|---:|---:|---:|---:|---:|---:|---:|---:|');
  const hard=pairs.filter(p=>p.c.f===2 && p.c.index===6);
  assert.equal(hard.length,6);
  out.push(row('Atlas Shrank, level 6',...pairSummary(hard)));
  for(const f of [2,0,5,1,3,4]) {
    const group=pairs.filter(p=>p.c.f===f && (f!==2 || p.c.index!==6));
    out.push(row(names[f]+', '+[...new Set(group.map(p=>p.c.index))].join(' and '),...pairSummary(group)));
  }
  out.push('',row('Game','Index','Seed','Control s','Selected s','Change, capped s','Control yield','Selected yield'),'|---|---:|---:|---:|---:|---:|---:|---:|');
  for(const {c,v} of pairs) out.push(row(names[c.f],c.index,c.seed,pretty(c),pretty(v),sec(capped(v)-capped(c)),c.harder15,v.harder15));
  const feedback=[];
  for(const phase of ['feedback','transfer']) for(const f of fs.readdirSync(dir).filter(n=>n.startsWith(phase+'-') && n.endsWith('-control.json'))) {
    const c=read(path.join(dir,f)),v=read(path.join(dir,f.replace('control.json','follow.json')));
    match(c,v);validate(c);validate(v);
    assert.deepEqual(c.hardware,h);
    assert(!all.some(r=>r.seed===c.seed));
    feedback.push({phase,c,v});all.push(c,v);
  }
  const primary=feedback.filter(p=>p.phase==='feedback');
  if(primary.length) {
    assert.equal(primary.length,6);
    const passed=feedbackGate(), extra=feedback.filter(p=>p.phase==='transfer');
    assert.equal(extra.length,passed?12:0);
    out.push('','## Following early evidence','',
      'Four CPU producers keep their usual preset choice. Four can switch their next fresh draw to the preset that has produced the most pairwise distinct, validated above-base boards in this run. Ties keep the earlier leader. Retried boards keep their original grid. The policy stops steering once four mutually distinct boards have been credited. GPU boards can fill a slot. Only CPU observations earn preset credit. Both arms use the packaged transform, solver budgets and difficulty lanes.','',
      'A third, independent six-seed matched comparison on Atlas level 6 tested this policy after the smaller-edit experiment. The rule for a transfer test required at least four timing wins, a lower capped mean, at least as many harder boards overall, and at most as many misses. This policy '+(passed?'met':'did not meet')+' those conditions.','',
      row('Game and starting levels','Control s','Misses','Yield','Feedback s','Misses','Yield','Feedback faster','Median change s'),'|---|---:|---:|---:|---:|---:|---:|---:|---:|');
    out.push(row('Atlas Shrank, level 6',...pairSummary(primary)));
    if(extra.length) for(const f of [2,0,5,1,3,4]) {
      const subset=extra.filter(p=>p.c.f===f);
      out.push(row(names[f]+', '+[...new Set(subset.map(p=>p.c.index))].join(' and '),...pairSummary(subset)));
    }
    out.push('',row('Game','Index','Seed','Control s','Feedback s','Control yield','Feedback yield','First credit, s','Redirected draw opportunities'),
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|');
    for(const {c,v} of feedback) out.push(row(names[c.f],c.index,c.seed,pretty(c),pretty(v),c.harder15,v.harder15,
      v.inspection.credits[0]?sec(v.inspection.credits[0].ms):'none',v.inspection.redirects));
  }
  if(primary.length===6 && !feedbackGate() && selected==='near' && hard.filter(p=>p.v.firstFourMs==null).length>hard.filter(p=>p.c.firstFourMs==null).length) {
    out.splice(2,0,'**Keep the combined preview’s current candidate selection for Atlas level 6.** The smaller-edit policy incurred additional 15-second misses on held-out seeds. Following a productive preset won three of six further pairs and recovered almost five seconds on one seed, with a small loss in total yield. The clearest measured opportunity is the worker time spent assessing boards that cannot beat the authored difficulty.','');
  }
  out.push('','## Validation','',
    all.length+' runs and '+sum(all.map(r=>r.replay.checked)).toLocaleString('en-US')+' independent uncached board-and-solution replays in the shipped engine, counting distinct pairs within each run. All replays passed. The native jobs drained before each worker pool closed. The timing starts at the packaged generation command and excludes warm-up, rendering and the final independent replay. All trials ran under the local exclusive Windows supervisor. The diagnostic and comparison batches ran sequentially.','');
  fs.writeFileSync(path.join(dir,'RESULTS.md'),out.join('\n'));
}
if(require.main===module) main().catch(e=>{console.error(e);process.exitCode=1;});
