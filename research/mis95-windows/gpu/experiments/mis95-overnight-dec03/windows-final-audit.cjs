'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {fs,path,product,work,read,verifyBenchmarkHost}=require('./paths.cjs');
const {firstDisplayedQuartet}=require('./board-variety.cjs');
const {replaceFile}=require('./replace-file.cjs');
const hex=data=>createHash('sha256').update(data).digest('hex');
const manifest=path.join(work,'authored-holdout');
const releaseBackend=path.join(product,'release/mis/win-unpacked/resources/app/backend');

function auditCohort(mode,series,hardware){
  const dir=path.join(series?path.join(work,'replications',series):work,'packaged-generate-'+mode);
  const files=fs.readdirSync(dir);
  const cohort=files.filter(n=>/^night-run-\d+-cohort\.json$/.test(n)).sort().map(n=>read(path.join(dir,n)))
    .filter(c=>c.complete && read(c.supervisorReceipt).passed).at(-1);
  assert(cohort,'A finished supervisor must account for '+dir);
  assert.deepEqual(cohort.hardware,hardware);assert.equal(cohort.seedSeries||'',series);
  assert.equal(cohort.planned,cohort.families.length*cohort.rounds*cohort.arms.length);
  assert.equal(cohort.measured+cohort.resumed,cohort.planned);
  assert.equal(files.filter(n=>/^\d+-\d+-\w+\.json$/.test(n)).length,cohort.planned);
  const games=read(path.join(manifest,'manifest.json')),seeds=new Set(),profiles=new Set();
  const summary={mode,series,supervisor:path.basename(cohort.supervisorReceipt),arms:cohort.arms,
    trials:cohort.planned,assignments:cohort.families.length*cohort.rounds,uncachedReplays:0,misses:0,
    restarts:0,privateProfiles:0,deviceSamples:0,deviceSampleErrors:0,wallTimedClicks:0,maxWallClockGapMs:null};
  for(const f of cohort.families){
    const game=games[f],sourceHash=hex(fs.readFileSync(path.join(manifest,'game'+f+'.txt')));
    for(let round=0;round<cohort.rounds;round++){
      const family='display/'+(mode==='capture'?'steady':mode)+(series?'/series/'+series:'');
      const seed=createHash('sha256').update(family+'/'+f+'/'+round).digest().readUInt32LE();
      for(let worker=0;worker<8;worker++){
        const ownerSeed=(seed+worker*7919)>>>0;assert(!seeds.has(ownerSeed));seeds.add(ownerSeed);
      }
      let level=game.jobs[0];
      if(mode==='holdout')level=game.jobs[round%game.jobs.length];
      if(mode==='steady' && round===1 && game.jobs.length>1){
        const effort=new Map(game.decisions.map(d=>[d.index,d.effort]));
        level=game.jobs.slice(1).reduce((a,b)=>effort.get(b.id)>effort.get(a.id)?b:a);
      }
      for(let pos=0;pos<cohort.arms.length;pos++){
        const arm=cohort.arms[(pos+f+round)%cohort.arms.length],r=read(path.join(dir,[f,round,arm].join('-')+'.json'));
        assert(r.passed && r.position===pos && r.arm===arm && r.f===f && r.round===round && r.game===game.file);
        assert(r.sha256===sourceHash && r.seed===seed && r.assignedSeed===seed && r.index===level.id && r.budget===cohort.budget);
        assert.deepEqual(r.hardware,hardware);
        assert(r.profile && path.dirname(r.profile)===dir && !profiles.has(r.profile));profiles.add(r.profile);
        assert(r.releaseValidation.backend===releaseBackend && r.releaseValidation.cacheHits===0 && r.releaseValidation.invalid===0);
        const n=r.replayed+(r.arrival?.rawReplayed||0)+(r.restart?.replayed||0)+(r.restart?.nativeReplayed||0)+(r.funnel?.nativeReplayed||0)+(r.snapshot?.witness?.length||0);
        assert.equal(n,r.releaseValidation.checked);summary.uncachedReplays+=n;
        if(r.simultaneousEditorFourthMs===null)summary.misses++;
        else assert(r.simultaneousEditorFourthMs>=0 && r.simultaneousEditorFourthMs<=r.budget);
        summary.editorBaselineDifferences=(summary.editorBaselineDifferences||0)+Number(r.baseEffort!==r.threshold-1);
        summary.yieldBaselineDifferences=(summary.yieldBaselineDifferences||0)+Number(r.harder!==r.harderThanEditorBase);
        const examples=r.displayedExamples;
        assert.equal(examples.length,r.earliestDistinctFourthMs===null?0:4);
        assert(examples.every(x=>x.effort>=r.threshold && Array.isArray(x.solution)));
        assert.equal(firstDisplayedQuartet(examples,r.threshold).fourth,r.earliestDistinctFourthMs);
        if(r.restart){
          assert(r.restart.backendCountStable && r.restart.pausedCardsStable && r.restart.secondRevision>r.restart.firstRevision);
          summary.restarts++;
        }
        if(r.funnel)assert.equal(r.funnel.uncredited+r.funnel.byRole.cpu.displayedHarder+r.funnel.byRole.gpu.displayedHarder,r.harder);
        if(r.device){summary.deviceSamples+=r.device.samples.length;summary.deviceSampleErrors+=r.device.errors.length;}
        if(mode==='capture'){
          assert(r.hidden && r.snapshot?.file && r.snapshot.windowVisibleAtCapture===false);
          const timed=read(path.join(work,'packaged-generate-steady',[f,round,arm].join('-')+'.json'));
          assert.equal(r.seed,timed.seed);assert.equal(r.index,timed.index);assert.equal(r.sha256,timed.sha256);
          assert.notEqual(r.profile,timed.profile);
        }
        if(r.snapshot?.file){
          assert.equal(path.dirname(r.snapshot.file),dir);
          assert.equal(hex(fs.readFileSync(r.snapshot.file)),r.snapshot.sha256);
          assert(r.snapshot.width>0 && r.snapshot.height>0);
          if(r.snapshot.witness.length)assert.equal(firstDisplayedQuartet(r.snapshot.witness,r.baseEffort+1).fourth,0);
          (summary.images??=[]).push({file:path.basename(r.snapshot.file),harder:r.snapshot.harder,
            verifiedPaths:r.snapshot.witness.length,visibleWindow:r.snapshot.windowVisibleAtCapture});
        }else if(r.snapshot?.error){
          (summary.imageErrors??=[]).push({f,round,arm,error:r.snapshot.error.split('\n')[0]});
        }
        if(mode==='steady'){
          const stages=['launchStarted','levelReady','clickReturned','diagnosticsStarted','diagnosticsFinished','closeStarted','closeFinished','replayStarted','replayFinished'];
          let previousStage=0;
          for(const name of stages){const at=Date.parse(r.lifecycle[name]);assert(at>=previousStage);previousStage=at;}
          const stageMs=(a,b)=>Date.parse(r.lifecycle[b])-Date.parse(r.lifecycle[a]);
          summary.maxCloseMs=Math.max(summary.maxCloseMs||0,stageMs('closeStarted','closeFinished'));
          summary.maxDiagnosticsMs=Math.max(summary.maxDiagnosticsMs||0,stageMs('diagnosticsStarted','diagnosticsFinished'));
          summary.lifecycleLogErrors=(summary.lifecycleLogErrors||0)+Number(!!r.lifecycle.logError);
          const slowFile=path.join(r.profile,'slow-service-requests.jsonl');
          if(fs.existsSync(slowFile)){
            const entries=fs.readFileSync(slowFile,'utf8').trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
            (summary.slowServiceRequests??=[]).push({f,round,arm,entries});
          }
        }
        if(mode==='steady'||mode==='capture'){
          const v=r.viewport;
          assert(v?.geometry && r.layoutChecks>0 && r.layoutMs>=0 && r.layoutMs<r.budget);
          assert(v.harderAt15<=v.harder && v.harder<=r.displayed && v.maxBoards<=8);
          assert.equal(v.thirds.reduce((sum,n)=>sum+n,0),v.harder);
          summary.viewportHits=(summary.viewportHits||0)+Number(v.fourthMs!==null);
          if(v.fourthMs===null){assert.equal(v.witness,null);}
          else{
            assert(v.fourthMs<=r.budget && r.simultaneousEditorFourthMs!==null && v.fourthMs>=r.simultaneousEditorFourthMs);
            assert.equal(v.witness.boards.length,4);
            assert.equal(firstDisplayedQuartet(v.witness.boards,r.baseEffort+1).fourth,v.fourthMs);
            const [left,top,right,bottom]=v.witness.clip;
            for(const b of v.witness.boards){
              const [x0,y0,x1,y1]=b.box;
              assert(x0>=left && y0>=top && x1<=right && y1<=bottom && x1>x0 && y1>y0);
            }
          }
        }
        if(Number.isFinite(r.wallElapsedMs)){
          summary.wallTimedClicks++;
          summary.maxWallClockGapMs=Math.max(summary.maxWallClockGapMs||0,Math.abs(r.wallElapsedMs-r.elapsedMs));
          const afterClick=Date.parse(r.finished)-Date.parse(r.clickStartedAt)-r.wallElapsedMs;
          summary.maxAfterClickMs=Math.max(summary.maxAfterClickMs||0,afterClick);
          summary.afterClickOver30s=(summary.afterClickOver30s||0)+Number(afterClick>30000);
        }
      }
    }
  }
  summary.privateProfiles=profiles.size;
  if(mode==='holdout'||mode==='pilot')assert.equal(summary.restarts,cohort.arms.length*cohort.families.filter(f=>f===0||f===5).length);
  return {summary,seeds};
}

function auditForwardQueue(hardware){
  const summaries=[];
  for(const [cap,wide] of [[256,false],[768,false],[768,true]]){
    const suffix=cap===256?'':'-'+cap;
    const dir=path.join(work,wide?'forward-portfolio-48':'forward-portfolio-queue'+suffix);
    const done=read(path.join(dir,'DONE.json'));assert(done.complete);assert.deepEqual(done.hardware,hardware);
    const completion=read(done.supervisorReceipt);assert(completion.passed);assert.deepEqual(completion.hardware,hardware);
    const totals={cap,boardsPerFixture:wide?48:16,fixtures:0,unsupported:[],assignedBoards:0,completedSearches:0,uncachedReplays:0,
      assistedGpuWins:0,cancellations:0,completedGpuReceipts:0,cancelledGpuReceipts:0};
    for(let f=0;f<6;f++){
      const r=read(path.join(dir,'game'+f+'.json'));
      const prior=read(path.join(work,'fixed-forward-bfs'+suffix,'game'+f+'.json'));
      assert(r.complete && r.game===prior.game);
      if(!wide)assert.equal(r.design,hex(JSON.stringify([prior.design,'opportunistic-back-eight-v1'])));
      assert.deepEqual(r.hardware,hardware);
      if(r.unsupported){assert.equal(r.unsupported,prior.unsupported);totals.unsupported.push(r.game);continue;}
      const modes=wide?['cpu8','assist32','gpu32']:['cpu8','assist8'];
      assert(r.cap===cap && r.rounds===6 && r.boards.length===totals.boardsPerFixture && r.trials.length===r.rounds*modes.length && !r.mismatches.length);
      if(wide){
        const source=hex(fs.readFileSync(path.join(manifest,'game'+f+'.txt')));
        const base=hex(JSON.stringify([source,cap,6,r.boards]));
        assert.equal(r.design,hex(JSON.stringify([base,'continuous-48-by-32-v1'])));
        assert.equal(new Set(r.boards.map(b=>b.key)).size,r.boards.length);
        assert.equal(r.wideReference.length,r.boards.length);
        for(const b of r.boards){
          const origin=read(path.join(work,'replications/pathFlow1/packaged-generate-funnel',b.file));
          assert(origin.sha256===source && origin.seed===b.seed && b.effort>=origin.threshold);
          assert(b.key===hex(JSON.stringify(b.board)) && origin.funnel.fixedBoards.some(x=>x.effort===b.effort && hex(JSON.stringify(x.board))===b.key));
        }
      }else assert.deepEqual(r.boards,prior.boards);
      assert(r.validation.cacheHits===0 && r.validation.invalid===0);
      const original=read(r.supervisorReceipt);
      const measurement=original.steps.find(s=>s.name===(wide?'queue-wide':'queue-'+cap));
      assert(measurement?.finished && measurement.code===0);assert.deepEqual(original.hardware,hardware);
      if(!original.passed)assert(r.supervisorReceipt!==done.supervisorReceipt && original.error?.startsWith('EPERM:'));
      totals.fixtures++;totals.uncachedReplays+=r.validation.checked;
      for(const [index,t] of r.trials.entries()){
        assert(t.round===Math.floor(index/modes.length) && t.position===index%modes.length && t.mode===modes[(t.round+t.position+f)%modes.length]);
        assert.equal(t.assist,t.mode!=='cpu8');
        assert.deepEqual(t.order,r.boards.map((_,i)=>(i+t.round*5)%r.boards.length));
        assert(t.readyMs>=0 && t.drainMs>=t.readyMs && t.cpuWins+t.gpuWins===r.boards.length);
        assert(t.submitted.cpu>=t.cpuWins && t.submitted.cpu<=r.boards.length);
        if(wide && t.assist){
          assert(t.peakGpuQueries===32 && t.submitted.gpu>=32 && t.submitted.gpu<=48);
          if(t.mode==='gpu32')assert(t.submitted.cpu===0 && t.gpuWins===48 && t.service.gpu_dispatches>0);
        }else assert.equal(t.submitted.gpu,t.assist?8:0);
        assert(t.gpuWins+t.cancellations<=t.submitted.gpu && t.completed+t.cancellations===t.submitted.gpu+t.submitted.cpu);
        assert(t.receipts>=t.gpuWins && t.cancelledReceipts>=0);
        totals.assignedBoards+=r.boards.length;totals.completedSearches+=t.completed;
        if(t.mode!=='gpu32')totals.assistedGpuWins+=t.gpuWins;
        totals.cancellations+=t.cancellations;
        totals.completedGpuReceipts+=t.receipts;totals.cancelledGpuReceipts+=t.cancelledReceipts;
      }
    }
    assert(totals.fixtures===4 && totals.unsupported.length===2);summaries.push(totals);
  }
  return summaries;
}
function main(){
  const hardware=verifyBenchmarkHost();
  for(const name of ['night-supervisor.json','gpu-owner.json','maintenance-request.json'])assert(!fs.existsSync(path.join(work,name)),name);
  const previous=new Set();
  for(const entry of fs.readdirSync(work,{withFileTypes:true}).filter(e=>e.isDirectory() && e.name.startsWith('editor-'))){
    const d=path.join(work,entry.name);
    for(const n of fs.readdirSync(d).filter(n=>/^\d+-\d+-\w+\.json$/.test(n)))
      for(const seed of read(path.join(d,n)).seeds||[])previous.add(seed>>>0);
  }
  const previousEditorSeeds=previous.size,cohorts=[];
  for(const [mode,series] of [['holdout',''],['pilot','cardTiming1'],['funnel','pathFlow1'],['holdout','finalCards1'],['steady','']]){
    const {summary,seeds}=auditCohort(mode,series,hardware);
    for(const seed of seeds){assert(!previous.has(seed),'Overlapping independent worker seeds');previous.add(seed);}
    cohorts.push(summary);
  }
  const captureDir=path.join(work,'packaged-generate-capture');
  const captured=fs.existsSync(captureDir) && fs.readdirSync(captureDir).filter(n=>/^night-run-\d+-cohort\.json$/.test(n))
    .map(n=>read(path.join(captureDir,n))).some(c=>c.complete && read(c.supervisorReceipt).passed);
  const capture=captured?auditCohort('capture','',hardware).summary:null;
  if(capture){
    assert.deepEqual(capture.arms,['released8']);assert.equal(capture.trials,2);assert.equal(capture.images.length,2);
  }
  const priority=require('./candidate-search-report.cjs').results();
  let candidateSearch=null;
  if(priority){
    assert.deepEqual(priority.hardware,hardware);
    for(const seed of priority.seeds)for(let worker=0;worker<8;worker++){
      const ownerSeed=(seed+worker*7919)>>>0;assert(!previous.has(ownerSeed));previous.add(ownerSeed);
    }
    candidateSearch={trials:priority.rows.length,assignments:priority.pairs.length,complete:priority.complete,
      uncachedReplays:priority.replays,images:priority.images,imageErrors:priority.imageErrors,supervisor:priority.supervisor};
  }
  const latestAudit=fs.readdirSync(work).filter(n=>/^windows-release-audit-\d{8}T\d+Z\.json$/.test(n)).sort().at(-1);
  const audit=read(path.join(work,latestAudit));assert(audit.passed && !audit.changedSinceFirstAudit.length);
  assert.equal(Object.keys(audit.releaseFiles).length,507);
  assert.equal(audit.manifestEntries,142);
  assert.equal(Object.keys(audit.previews).length,18);
  for(const p of Object.values(audit.previews))assert(p.expected && !p.changedSinceFirstPreview.length && !p.manifestMismatches.length);
  assert(Date.parse(audit.time)>=Date.parse(read(path.join(work,cohorts.at(-1).supervisor)).finished),'Repeat the release audit after the final cohort');
  if(capture)assert(Date.parse(audit.time)>=Date.parse(read(path.join(work,capture.supervisor)).finished),'Repeat the release audit after the image check');
  if(priority?.supervisor){
    const supervisor=read(priority.supervisor);
    assert(supervisor.passed && Date.parse(audit.time)>=Date.parse(supervisor.finished));
  }
  const portfolioPredictions=require('./portfolio-predictions.cjs').evaluate();
  assert(portfolioPredictions.groups[0].assignments===48 && portfolioPredictions.folds.length===6);
  const data={passed:true,time:new Date().toISOString(),hardware,previousEditorSeeds,portfolioPredictions,forwardQueue:auditForwardQueue(hardware),
    independentPackagedWorkerSeeds:previous.size-previousEditorSeeds,cohorts,capture,candidateSearch,releaseAudit:latestAudit};
  const file=path.join(work,'windows-completion-audit.json');
  fs.writeFileSync(file+'.tmp',JSON.stringify(data,null,2));replaceFile(file+'.tmp',file);
  console.log(file);
}
module.exports={auditCohort,auditForwardQueue};
if(require.main===module)main();
