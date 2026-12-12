'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {fs,path,work,read,product}=require('./paths.cjs');
const {firstDisplayedQuartet}=require('./board-variety.cjs');

function results(repeat=''){
  if(repeat)assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(repeat));
  const dir=path.join(repeat?path.join(work,'replications',repeat):work,'packaged-generate-priority');
  if(!fs.existsSync(dir))return;
  const names=fs.readdirSync(dir);
  const games=read(path.join(work,'authored-holdout/manifest.json'));
  const rows=names.filter(n=>/^\d+-\d+-\w+\.json$/.test(n)).map(n=>read(path.join(dir,n)));
  if(!rows.length)return;
  const profiles=new Set(),pairs=[],images=[],imageErrors=[];
  const arms=['firstCardsMix8','priority8'],assignments=[[2,0],[2,1],[5,0],[0,0],[1,0],[3,0],[4,0]];
  const backend=path.join(product,'release/mis/win-unpacked/resources/app/backend');
  const policyHash=createHash('sha256').update(fs.readFileSync(require.resolve('./candidate-search.cjs'))).digest('hex');
  const hardware=rows[0].hardware;
  const cohort=names.filter(n=>/^night-run-\d+-cohort\.json$/.test(n)).map(n=>read(path.join(dir,n))).at(-1);
  if(cohort){assert.deepEqual(cohort.hardware,hardware);assert.deepEqual(cohort.assignments,assignments);assert.equal(cohort.planned,14);}
  for(const [f,round] of assignments){
    const side=arms.map(arm=>rows.find(r=>r.f===f && r.round===round && r.arm===arm));
    for(const r of side.filter(Boolean)){
      const g=games[f],job=g.jobs.reduce((best,j)=>g.decisions.find(d=>d.index===j.id).effort>g.decisions.find(d=>d.index===best.id).effort?j:best);
      const seedFamily='display/priority'+(r.seedSeries?'/series/'+r.seedSeries:'');
      const seed=createHash('sha256').update(seedFamily+'/'+f+'/'+round).digest().readUInt32LE();
      assert.equal(r.seed,seed);assert.equal(r.assignedSeed,seed);assert.equal(r.index,job.id);
      assert.equal(r.sha256,g.sha256);assert.deepEqual(r.hardware,hardware);
      assert.equal(r.position,(arms.indexOf(r.arm)+f+round)%2);assert(r.passed && r.hidden && r.budget===15000);
      assert.equal(path.dirname(r.profile),dir);assert(!profiles.has(r.profile));profiles.add(r.profile);
      const v=r.viewport;assert(v?.geometry && v.harderAt15===v.harder && r.layoutChecks>0);
      if(v.witness){
        assert.equal(firstDisplayedQuartet(v.witness.boards,r.baseEffort+1).fourth,v.fourthMs);
        assert.equal(v.witness.boards.length,4);
        const [l,t,rr,bb]=v.witness.clip;
        for(const {box:[x,y,x1,y1]} of v.witness.boards)assert(x>=l && y>=t && x1<=rr && y1<=bb && x<x1 && y<y1);
      }else assert.equal(v.fourthMs,null);
      const s=r.candidateSearch;assert.equal(s.enabled,r.arm==='priority8');assert(s.assessed>0);
      assert.equal(s.implementationSha256,policyHash);
      assert(s.deepSolved<=s.deep && s.deepHarder<=s.deepSolved && s.extraGrantedMs<=s.creditEarnedMs);
      assert.equal(s.nativeCalls,s.assessed+s.deep);
      assert(r.diagnostics.some(x=>x.gpu && x.gpuAttempts>0));assert(r.diagnostics.some(x=>x.cpuAssessments>0));
      const checked=r.releaseValidation;assert(checked.backend===backend && checked.invalid===0 && checked.cacheHits===0);
      assert.equal(checked.checked,r.replayed+(r.snapshot?.witness?.length||0)+s.proofs.length);
      if(r.snapshot?.file){
        const image=r.snapshot;assert.equal(path.dirname(image.file),dir);
        assert.equal(createHash('sha256').update(fs.readFileSync(image.file)).digest('hex'),image.sha256);
        assert(image.width>0 && image.height>0 && image.windowVisibleAtCapture===false);
        if(image.witness.length)assert.equal(firstDisplayedQuartet(image.witness,r.baseEffort+1).fourth,0);
        images.push({game:r.game,file:image.file,harder:image.harder,paths:image.witness.length});
      }else if(r.snapshot?.error)imageErrors.push({game:r.game,error:r.snapshot.error.split('\n')[0]});
    }
    if(side.every(Boolean))pairs.push({f,round,control:side[0],candidate:side[1]});
  }
  assert.equal(profiles.size,rows.length);
  const seeds=[...new Set(rows.map(r=>r.seed))];
  if(cohort?.complete)assert.equal(pairs.length,assignments.length);
  return {rows,pairs,seeds,hardware,complete:!!cohort?.complete,images,imageErrors,
    supervisor:cohort?.supervisorReceipt,replays:rows.reduce((n,r)=>n+r.releaseValidation.checked,0)};
}

function table(gameNames,repeat){
  const result=results(repeat);if(!result)return [];
  const {rows,pairs}=result;
  const lines=['## Directing search toward harder, structurally different boards','',
    'The control and candidate used the same combined preview, CUDA discovery, eight CPU producers, starting board, seed and 15-second click. The candidate changed how those CPU producers spent primary search time. A short native probe used up to a quarter of the primary time and 16–256 expansions, scaled to the starting effort. A solved probe retained the usual scoring and original-engine checks. A bounded probe that reached its expansion cap could receive the remaining time if the grid differed from every harder board on the worker’s shortlist by at least two tiles or 2% of the grid. A worker could transfer unused primary time from deferred probes to a later qualifying board. Deep search restarted from the board. The actual expansions and candidate streams could differ between arms.','',
    '| Game | Seeds | Mean seconds to four in pane, control / candidate | Misses, control / candidate | Mean distinct harder in pane by 15 s, control / candidate | Candidate slower | Deep searches / solved / harder | Near boards deferred |',
    '|---|---:|---:|---:|---:|---:|---:|---:|'];
  const cost=r=>r.viewport.fourthMs??r.budget;
  for(const f of [2,5,0,1,3,4]){
    const g=pairs.filter(p=>p.f===f);if(!g.length)continue;
    const sum=fn=>g.reduce((n,p)=>n+fn(p),0),two=fn=>['control','candidate'].map(k=>fn(k)).join(' / ');
    lines.push('| '+[gameNames[g[0].control.game],g.length,two(k=>(sum(p=>cost(p[k]))/g.length/1000).toFixed(2)),
      two(k=>sum(p=>Number(p[k].viewport.fourthMs===null))),two(k=>(sum(p=>p[k].viewport.harder)/g.length).toFixed(1)),
      sum(p=>Number(cost(p.candidate)>cost(p.control))),['deep','deepSolved','deepHarder'].map(k=>sum(p=>p.candidate.candidateSearch[k])).join(' / '),
      sum(p=>p.candidate.candidateSearch.nearDeferred)].join(' | ')+' |');
  }
  let shared=0,probes=0,extraMs=0,proofs=0;
  for(const {control,candidate} of pairs){
    const key=x=>JSON.stringify([x.workerSeed,x.board.w,x.board.h,x.board.cells,x.timeMs,x.primaryCap,x.refineGate,x.refineTimeMs]);
    const previous=new Set(control.candidateSearch.samples.map(key));
    shared+=new Set(candidate.candidateSearch.samples.map(key).filter(k=>previous.has(k))).size;
    probes+=candidate.candidateSearch.probes;extraMs+=candidate.candidateSearch.extraGrantedMs;
    proofs+=candidate.candidateSearch.proofs.length;
  }
  const primaryTotals=key=>['control','candidate'].map(arm=>Math.round(pairs.reduce((n,p)=>n+p[arm].candidateSearch[key],0)).toLocaleString('en-US')).join(' / ');
  lines.push('','The study saved '+rows.length+' of 14 clicks and '+pairs.length+' of seven matched pairs. Atlas Shrank used two fresh seeds on its hardest calibrated level. The five other games each had one planned fresh seed on their highest-effort study level. A miss contributes 15 seconds. The shipped engine independently replayed '+result.replays+' paths across the saved clicks.','',
    'Across matched pairs the candidate made '+probes+' short probes and transferred '+extraMs+' ms of nominal unused primary budget. Completed native calls reported '+primaryTotals('expanded')+' primary expansions and '+primaryTotals('primaryMs')+' ms of primary search (control / candidate). The instrument recorded the first 16 incoming grids per CPU worker in both configurations. It found '+shared+' identical worker-seed/grid/budget combinations in both samples, counting each combination once per click pair. The original engine also replayed '+proofs+' sampled harder paths returned by deeper searches, included in the replay total.','');
  return lines;
}
module.exports={results,table};
