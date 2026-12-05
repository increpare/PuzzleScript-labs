'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {createRequire} = require('node:module');
const {fs, path, product, root, work, read, verifyBenchmarkHost, verifyStudyOwner} = require('./paths.cjs');
const {varietyTracker,firstDisplayedQuartet} = require('./board-variety.cjs');
const {exclusive} = require('./reserve.cjs');
const {replaceFile}=require('./replace-file.cjs');
const {replayReleased} = require('./release-replay.cjs');

const release = path.join(product, 'release/mis/win-unpacked');
const arms = {
  released8: release,
  releaseRepeat8: release,
  cpu8: release,
  seedControl8: path.join(root, 'build/mis95-presets-seed-control/win-unpacked'),
  share8: path.join(root, 'build/mis95-gpu-share/win-unpacked'),
  baseShare8: path.join(root, 'build/mis95-base-share/win-unpacked'),
  eight8: path.join(root, 'build/mis95-eight-producers/win-unpacked'),
  mask8: path.join(root, 'build/mis95-single-cell-masks/win-unpacked'),
  verified8: path.join(root, 'build/mis95-verified-paths/win-unpacked'),
  word8: path.join(root, 'build/mis95-word-scan/win-unpacked'),
  wordCpu8: path.join(root, 'build/mis95-word-scan/win-unpacked'),
  probe8: path.join(root, 'build/mis95-gpu-probe/win-unpacked'),
  ramp8: path.join(root, 'build/mis95-startup-ramp/win-unpacked'),
  probeRamp8: path.join(root, 'build/mis95-probe-ramp/win-unpacked'),
  fullScore8: path.join(root, 'build/mis95-completed-assessments/win-unpacked'),
  confirmed8: path.join(root, 'build/mis95-confirmed-pause/win-unpacked'),
  anchors8: path.join(root, 'build/mis95-base-anchors/win-unpacked'),
  anchorsCpu8: path.join(root, 'build/mis95-base-anchors/win-unpacked'),
  term8: path.join(root, 'build/mis95-single-object/win-unpacked'),
  renew8: path.join(root, 'build/mis95-renewable-pause/win-unpacked'),
  rate8: path.join(root, 'build/mis95-rate-pause/win-unpacked'),
  firstCards8:path.join(root,'build/mis95-first-cards/win-unpacked'),
  firstCardsCpu8:path.join(root,'build/mis95-first-cards/win-unpacked'),
  firstCardsMix8:path.join(root,'build/mis95-first-cards-combined/win-unpacked'),
  priority8:path.join(root,'build/mis95-first-cards-combined/win-unpacked'),
  firstCardsMixCpu8:path.join(root,'build/mis95-first-cards-combined/win-unpacked'),
};
for(const [arm,config] of Object.entries(require('./combined-configurations.cjs')))
  arms[arm]=path.join(root,'build',config.packageName,'win-unpacked');
const inputs = path.join(work, 'authored-holdout');
const mode = process.argv[2]?.startsWith('--') ? process.argv[2] : '--screen';
const pairedPane = mode === '--paired-pane' || mode === '--paired-six';
const atlasStudy = mode === '--atlas-trace';
assert(pairedPane || atlasStudy || ['--screen','--profile','--pilot','--holdout','--steady','--funnel','--capture','--priority'].includes(mode));
const captureOnly=mode==='--capture';
const priorityStudy=mode==='--priority';
const priorityPolicyHash=priorityStudy?createHash('sha256').update(fs.readFileSync(require.resolve('./candidate-search.cjs'))).digest('hex'):undefined;
const measureViewport=mode==='--steady'||captureOnly||priorityStudy||pairedPane||atlasStudy;
const repeat=process.env.MIS95_DISPLAY_REPEAT;
const seedSeries=process.env.MIS95_DISPLAY_SEED_SERIES||'';
if(repeat)assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(repeat));
if(seedSeries)assert(repeat && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(seedSeries));
const out = path.join(repeat?path.join(work,'replications',repeat):work, 'packaged-generate'+(mode==='--screen'?'':'-'+mode.slice(2)));
const budget = mode==='--steady'?90000:pairedPane||atlasStudy||['--holdout','--funnel','--capture','--priority'].includes(mode)?15000:10000;
const detailedCards=pairedPane||atlasStudy||['--pilot','--holdout','--steady','--funnel','--capture','--priority'].includes(mode);

// This function executes in the packaged renderer. The only overridden input
// is the random seed at the pool boundary. Button, IPC, scoring, card ranking,
// rendering, background proof and Stop use the ordinary packaged code.
async function observeClick({seed, budget, holdout, rawThreshold, holdFocus, measureViewport}) {
  const pool = misApp.generationPool;
  const receiver = pool || MISGenerationPool;
  const method = pool ? 'start' : 'create';
  const previous = receiver[method];
  let assignedSeed,assignedRevision;
  function seededStart(start) {
    return function(id, payload) {
      assignedSeed = seed;
      assignedRevision=start.call(this, id, {...payload, seed});
      return assignedRevision;
    };
  }
  receiver[method] = pool ? seededStart(previous) : function(...args) {
    const newPool = previous.apply(this, args);
    const originalStart = newPool.start;
    newPool.start = function(...startArgs) {
      newPool.start = originalStart;
      return seededStart(originalStart).apply(this, startArgs);
    };
    return newPool;
  };
  const button = document.querySelector('#gen-btn');
  const cards = document.querySelector('#cards');
  const retained = new Set(misApp.cards.map(card=>card.key));
  const seen = new Map();
  const records = [];
  const additionalPaths = [];
  const frames = [];
  let layoutChecks=0,layoutMs=0;
  const started = performance.now();
  const wallStarted = Date.now();
  const rawBoards=new Map();
  let unsubscribeRaw,rawTimer,rawMessages=0;
  function endRaw(){
    if(unsubscribeRaw){unsubscribeRaw();unsubscribeRaw=null;}
    clearTimeout(rawTimer);
  }
  if(Number.isFinite(rawThreshold)){
    unsubscribeRaw=misNativeBackend.onEvent(({message})=>{
      if(message.type!=='candidate')return;
      const ms=performance.now()-started;
      if(ms>3000){endRaw();return;}
      rawMessages++;
      if(message.result?.validated_original && message.result.effort>=rawThreshold){
        const {w,h,cells}=message.board;
        const key=w+'x'+h+'|'+Int32Array.from(cells);
        if(!rawBoards.has(key))rawBoards.set(key,{ms,board:{w,h,cells:Array.from(cells)},solution:message.result.solution.slice(),effort:message.result.effort});
      }
      if(rawBoards.size>=64 || rawMessages>=1024)endRaw();
    });
    rawTimer=setTimeout(endRaw,3000);
  }
  function collect() {
    const ms = performance.now() - started;
    if (ms > budget) return;
    const displayed = [];
    const layoutNodes = measureViewport ? [] : null;
    for (const node of cards.querySelectorAll('.card')) {
      const card = node.card;
      if (!card || card.specialLabel || card.pinnedCard ||
          card.result.status !== 'solved' || !Array.isArray(card.result.solution)) continue;
      const key = node.dataset.cardKey;
      let entry = seen.get(key);
      if (!entry) {
        const {w,h,cells} = card.board;
        const solution = card.result.solution;
        entry = {index:records.length,lastPath:solution,paths:holdout ? new Set([JSON.stringify(solution)]) : null};
        records.push({ms,board:{w,h,cells:Array.from(cells)},effort:card.result.effort,solution:solution.slice(),retainedAtStart:retained.has(card.key)});
        seen.set(key,entry);
      } else if (holdout && entry.lastPath !== card.result.solution) {
        const path = JSON.stringify(card.result.solution);
        if (!entry.paths.has(path)) {
          additionalPaths.push({index:entry.index,solution:card.result.solution.slice()});
          entry.paths.add(path);
        }
        entry.lastPath = card.result.solution;
      }
      if (holdout) displayed.push([entry.index,card.result.effort]);
      if (layoutNodes) layoutNodes.push([entry.index,card.result.effort,node]);
    }
    if (holdout) {
      let viewport,viewportMs;
      if (layoutNodes) {
        const layoutStart=performance.now();
        viewport=window.__mis95VisibleCards(cards,layoutNodes);
        viewportMs=performance.now()-started;
        layoutMs+=performance.now()-layoutStart;
        layoutChecks++;
      }
      const key = viewport?JSON.stringify([displayed,viewport]):JSON.stringify(displayed);
      if (!frames.length || frames.at(-1).key !== key) frames.push({ms,displayed,key,viewport,viewportMs});
    }
  }
  const observer = new MutationObserver(collect);
  observer.observe(cards, {childList:true, subtree:true});
  try {
    try { button.click(); } finally { receiver[method] = previous; }
    if (!misApp.gen?.running || assignedSeed !== seed) throw Error('Generate input was not accepted');
    if(measureViewport)collect();
    const baseEffort = misApp.gen.baseEffort;
    const {w,h,cells} = misApp.gen.base;
    let focusCheck;
    if(holdFocus){
      const target=cards.querySelector('.card .add-level-card');
      if(!target)throw Error('The previous click must supply a focusable suggestion');
      const card=target.closest('.card'),key=card.dataset.cardKey,count=window.__mis95Restart.count;
      target.focus();
      await new Promise(resolve=>setTimeout(resolve,900));
      focusCheck={preserved:target.isConnected && document.activeElement===target && card.dataset.cardKey===key,
        nativeCandidates:window.__mis95Restart.count-count};
      target.blur();
      if(!focusCheck.preserved)throw Error('A generation update displaced the focused card action');
    }
    await new Promise(resolve => setTimeout(resolve, Math.max(0, budget - (performance.now() - started))));
    return {assignedSeed, assignedRevision, elapsedMs:performance.now()-started, clickStartedAt:new Date(wallStarted).toISOString(),
      wallElapsedMs:Date.now()-wallStarted, baseEffort, base:{w,h,cells:Array.from(cells)},
      visibility:document.visibilityState, interesting:misApp.gen.interesting, records, additionalPaths,
      frames:frames.map(({key,...frame})=>frame),rawBoards:[...rawBoards.values()],rawMessages,focusCheck,
      layoutChecks:measureViewport?layoutChecks:undefined,layoutMs:measureViewport?layoutMs:undefined};
  } finally {
    observer.disconnect();
    endRaw();
    if (misApp.gen?.running) button.click();
    if (misApp.gen?.running) throw Error('Stop did not pause the active level');
    const restartProbe=window.__mis95Restart;
    if(restartProbe){
      restartProbe.atStop=restartProbe.count;
      restartProbe.pausedCards=misApp.cards.map(c=>c.key).sort();
      restartProbe.pausedInteresting=misApp.gen.interesting;
    }
  }
}

async function checkPackagedRestart(app,page,first,cpuOnly,holdFocus) {
  async function drained(){
    const until=Date.now()+15000;
    for(;;){
      const state=await page.evaluate(async()=>{
        const info=await misNativeBackend.diagnostics();
        return {running:!!misApp.gen?.running,jobs:info.backends.map(b=>b.jobs)};
      });
      if(!state.running && state.jobs.length && state.jobs.every(n=>n===0))return;
      if(Date.now()>=until)throw Error('Native jobs failed to drain after Stop: '+JSON.stringify(state));
      await new Promise(resolve=>setTimeout(resolve,50));
    }
  }
  await drained();
  await page.evaluate(()=>{
    const observed={count:0,types:{},revisions:new Set(),roles:new Set(),first:null};
    observed.unsubscribe=misNativeBackend.onEvent(({message})=>{
      if(message.type==='mis95StudyBarrier'){
        observed.barrier=message.token;
        observed.atBarrier=observed.count;
        return;
      }
      observed.types[message.type]=(observed.types[message.type]||0)+1;
      if(message.type!=='candidate')return;
      observed.count++;
      observed.revisions.add(message.revision);
      observed.roles.add(message.role);
      if(!observed.first && message.result?.validated_original)
        observed.first={board:message.board,solution:message.result.solution};
    });
    window.__mis95Restart=observed;
  });
  let second,raw;
  try{
    const seed=(first.assignedSeed^0x85ebca6b)>>>0;
    second=await page.evaluate(observeClick,{seed,budget:2500,holdout:true,holdFocus});
    await drained();
    const before=await page.evaluate(async()=>{
      const state=await misNativeBackend.diagnostics();
      return {received:window.__mis95Restart.count,sent:state.backends.reduce((n,b)=>n+b.generation.controller.candidates,0),
        jobs:state.backends.map(b=>b.jobs)};
    });
    assert(before.jobs.length && before.jobs.every(n=>n===0),'Native jobs reappeared after the observed drain');
    const token='mis95-study-'+second.assignedRevision+'-'+Date.now();
    await app.evaluate(({BrowserWindow},token)=>{
      BrowserWindow.getAllWindows()[0].webContents.send('mis:backend-event',{handle:'mis95-study',message:{type:'mis95StudyBarrier',token}});
    },token);
    await page.waitForFunction(token=>window.__mis95Restart.barrier===token,token,{timeout:15000,polling:25});
    raw=await page.evaluate(async()=>{
      const observed=window.__mis95Restart;
      await new Promise(resolve=>setTimeout(resolve,300));
      const state=await misNativeBackend.diagnostics();
      const cards=misApp.cards.map(c=>c.key).sort();
      return {count:observed.atBarrier,atStop:observed.atStop,afterQuiet:observed.count,types:observed.types,revisions:[...observed.revisions],roles:[...observed.roles],first:observed.first,
        cardsStable:cards.length===observed.pausedCards.length && cards.every((key,i)=>key===observed.pausedCards[i]),
        interestingStable:misApp.gen.interesting===observed.pausedInteresting,running:misApp.gen.running,
        backends:state.backends.map(({jobs,generation})=>({jobs,candidates:generation.controller.candidates,gpuAttempts:generation.controller.gpu_attempts}))};
    });
    const detail=JSON.stringify({count:raw.count,afterQuiet:raw.afterQuiet,types:raw.types,revisions:raw.revisions,before,
      firstRevision:first.assignedRevision,secondRevision:second.assignedRevision,cards:second.records.length,interesting:second.interesting,backends:raw.backends,
      cardsStable:raw.cardsStable,interestingStable:raw.interestingStable});
    assert(raw.count>0,'Restart produced no observed native candidate. '+detail);
    assert.equal(raw.afterQuiet,raw.count,'New candidate traffic followed the FIFO drain marker. '+detail);
    assert(raw.backends.every(b=>b.jobs===0) && raw.backends.reduce((n,b)=>n+b.candidates,0)===before.sent,'The backend generated new candidates after its jobs drained. '+detail);
    assert(!raw.running && raw.cardsStable && raw.interestingStable,'Paused suggestions changed during IPC drain. '+detail);
    raw.inFlightAfterDrain=raw.count-before.received;
    raw.afterStop=raw.count-raw.atStop;
    assert(Number.isSafeInteger(first.assignedRevision) && second.assignedRevision>first.assignedRevision);
    assert(raw.revisions.length===1 && raw.revisions[0]===second.assignedRevision,'The restarted backend emitted a stale revision');
    assert(raw.first && Array.isArray(raw.first.solution),'The new revision must supply a validated path');
    if(cpuOnly)assert(raw.roles.length===1 && raw.roles[0]==='cpu');
    assert(second.records.length>0,'Restart must show a solved suggestion');
  }finally{
    await page.evaluate(()=>{window.__mis95Restart.unsubscribe();delete window.__mis95Restart;});
  }
  const shown=[...second.records,...second.additionalPaths.map(({index,solution})=>({board:second.records[index].board,solution}))];
  return {proofs:[...shown,raw.first],receipt:{firstRevision:first.assignedRevision,secondRevision:second.assignedRevision,
    secondSeed:second.assignedSeed,nativeCandidates:raw.count,roles:raw.roles,quietMs:300,replayed:shown.length,
    nativeReplayed:1,newDisplayed:second.records.filter(r=>!r.retainedAtStart).length,firstNativeProof:raw.first,
    inFlightAfterDrain:raw.inFlightAfterDrain,deliveredAfterStop:raw.afterStop,pausedCardsStable:raw.cardsStable,
    backendCountStable:true,focusCheck:second.focusCheck}};
}

async function runCell(hardware, game, f, round, arm, position, deadline) {
  const file = path.join(out, [f, round, arm].join('-') + '.json');
  let job = game.jobs[mode==='--holdout'||mode==='--paired-six'?round%game.jobs.length:0];
  if(priorityStudy||atlasStudy){
    const effort=new Map(game.decisions.map(d=>[d.index,d.effort]));
    job=game.jobs.reduce((best,next)=>effort.get(next.id)>effort.get(best.id)?next:best);
  }
  if(mode==='--steady' && round===1 && game.jobs.length>1){
    const effort=new Map(game.decisions.filter(d=>d.usable).map(d=>[d.index,d.effort]));
    job=game.jobs.slice(1).reduce((best,next)=>effort.get(next.id)>effort.get(best.id)?next:best);
  }
  const calibrated = game.decisions.find(item => item.index === job.id);
  assert(calibrated.usable);
  const seedFamily=(mode==='--screen'?'display':'display/'+(captureOnly?'steady':atlasStudy?'priority':mode.slice(2)))+(seedSeries?'/series/'+seedSeries:'');
  const seed = createHash('sha256').update(seedFamily+'/'+f+'/'+round).digest().readUInt32LE();
  const input = path.join(inputs, 'game'+f+'.txt');
  const source = fs.readFileSync(input, 'utf8');
  const sha256=createHash('sha256').update(source).digest('hex');
  if(fs.existsSync(file)){
    const saved=read(file);
    assert(saved.passed && saved.arm===arm && saved.f===f && saved.round===round && saved.budget===budget);
    if(detailedCards || Object.hasOwn(saved,'position'))assert.equal(saved.position,position,'This receipt used another arm rotation. Choose a separate results directory for another design.');
    assert(saved.index===job.id && saved.seed===seed && saved.assignedSeed===seed && saved.sha256===sha256);
    assert.deepEqual(saved.hardware,hardware);
    if(detailedCards)assert(Object.hasOwn(saved,'simultaneousEditorFourthMs') && Object.hasOwn(saved,'earliestDistinctFourthMs'));
    if(mode==='--pilot')assert(saved.arrival && Number.isSafeInteger(saved.arrival.rawReplayed));
    if(mode==='--steady')assert(saved.thirds?.length===3 && Array.isArray(saved.device?.samples) && saved.viewport?.geometry);
    if(captureOnly)assert(saved.snapshot?.file && fs.existsSync(saved.snapshot.file) && saved.snapshot.windowVisibleAtCapture===false);
    if(pairedPane||atlasStudy)assert(saved.viewport?.geometry);
    if(atlasStudy)assert(Array.isArray(saved.atlasTrace));
    if(priorityStudy)assert(saved.candidateSearch?.enabled===(arm==='priority8') && saved.candidateSearch.assessed>0 &&
      saved.candidateSearch.implementationSha256===priorityPolicyHash && saved.viewport?.geometry);
    if(mode==='--funnel')assert(saved.funnel?.byRole && Number.isSafeInteger(saved.funnel.nativeReplayed));
    if(saved.releaseValidation)assert(saved.releaseValidation.checked===saved.replayed+(saved.arrival?.rawReplayed||0)+(saved.restart?.replayed||0)+(saved.restart?.nativeReplayed||0)+(saved.funnel?.nativeReplayed||0)+(saved.snapshot?.witness?.length||0)+(saved.candidateSearch?.proofs?.length||0));
    return 'resumed';
  }
  const profile = fs.mkdtempSync(path.join(out, 'profile-'));
  const lifecycle=(mode==='--steady'||priorityStudy)?{}:undefined;
  function stage(name){
    if(!lifecycle)return;
    lifecycle[name]=new Date().toISOString();
    try{
      fs.appendFileSync(path.join(profile,'study-timing.jsonl'),JSON.stringify({arm,f,round,stage:name,time:lifecycle[name]})+'\n');
    }catch(error){lifecycle.logError=error.code||error.message;}
  }
  stage('launchStarted');
  const cpuOnly=['cpu8','wordCpu8','anchorsCpu8','firstCardsCpu8','firstCardsMixCpu8'].includes(arm);
  const env = {...process.env, MIS95_USER_DATA:profile, PUZZLESCRIPT_MIS_USER_DATA:profile,
    MIS95_DISABLE_NATIVE:'0',MIS95_DISABLE_CUDA:cpuOnly ? '1' : '0'};
  if(captureOnly||priorityStudy||pairedPane||atlasStudy)env.MIS95_TEST_HIDDEN='1';
  for(const key of ['ELECTRON_RUN_AS_NODE','MIS95_NATIVE_EXE','MIS95_EDITOR_ELITE','MIS95_PARENT_ARCHIVE',
    'MIS95_LOCAL_GPU_PROJECTION','MIS95_NATIVE_PRODUCERS','MIS95_SCORE_LOANS','MIS95_GPU_POOL_CREDIT',
    'MIS95_GPU_WARP_IO','MIS95_TURN_CACHE','MIS95_COMPACT_NODES','MIS95_ADAPTIVE_PRODUCERS','MIS95_INLINE_BFS_CAP'])delete env[key];
  const {_electron} = createRequire(path.join(product, 'package.json'))('playwright');
  const app = await _electron.launch({executablePath:path.join(arms[arm], 'mis95.exe'), env,
    args:['--user-data-dir='+profile, '--crash-dumps-dir='+profile, '--disable-crash-reporter', input], timeout:30000});
  let observed, diagnostics, rendererProfile, mainProfile, hidden, device, restart, funnel, snapshot,candidateSearch;
  let funnelProofs=[], atlasTrace;
  try {
    assert.equal(await app.evaluate(({app}) => app.getPath('userData')), profile);
    const page = await app.firstWindow({timeout:30000});
    if(atlasStudy)await app.evaluate(require('./atlas-trace.cjs').inApp,require.resolve('./atlas-trace.cjs'));
    if(priorityStudy)await app.evaluate(require('./candidate-search.cjs').installInApp,
      {file:require.resolve('./candidate-search.cjs'),enabled:arm==='priority8'});
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.waitForFunction(name => window.misApp?.fileName === name, path.basename(input), {timeout:60000});
    hidden=await app.evaluate(({BrowserWindow}) => {const win=BrowserWindow.getAllWindows()[0];win.hide();return !win.isVisible();});
    await page.locator('.level-item[data-level-index="'+job.id+'"]').evaluate(el => el.click());
    await page.waitForFunction(index => misApp.levelIndex === index && !document.querySelector('#gen-btn').disabled &&
      document.querySelector('.level-item.current .chip.good') &&
      document.querySelector('#status-text').textContent.includes('Solvable'), job.id, {timeout:60000,polling:100});
    assert(Date.now()+budget+5000 < deadline);
    let cdp;
    if(mode==='--profile'){
      cdp=await page.context().newCDPSession(page);
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval',{interval:1000});
      await cdp.send('Profiler.start');
      await app.evaluate(require('./profile-electron.cjs').startMainProfile);
    }
    const probe=mode==='--steady'?require('./windows-device-samples.cjs'):null;
    if(measureViewport)await page.evaluate(require('./visible-cards.cjs').installVisibleCards);
    stage('levelReady');
    const before=probe?await app.evaluate(probe.electronTimes):null;
    const sampler=probe?probe.sampleDevice(hardware.gpu,budget):null;
    if(mode==='--funnel')await page.evaluate(require('./click-funnel.cjs').install,{threshold:calibrated.effort+1,budget});
    try { observed = await page.evaluate(observeClick, {seed,budget,holdout:detailedCards,measureViewport,
      rawThreshold:mode==='--pilot'?calibrated.effort+1:undefined});stage('clickReturned'); }
    finally{
      if(sampler){
        let after;
        try{after=await app.evaluate(probe.electronTimes);}
        finally{device=await sampler.stop();}
        device.electronCpuSeconds=probe.electronUsage(before,after);
        if(device.errors.length || !device.samples.length)assert.deepEqual(verifyBenchmarkHost(),hardware,'Windows benchmark hardware changed during sustained Generate');
      }
      if(cdp){
        const main=await app.evaluate(require('./profile-electron.cjs').stopMainProfile);
        const mainFile=path.join(profile,'generate-main.cpuprofile');
        fs.writeFileSync(mainFile,JSON.stringify(main.profile));
        mainProfile={file:mainFile,ipc:main.counters,...require('./profile-coordinator.cjs').summarizeProfile(main.profile)};
        const {profile:sample}=await cdp.send('Profiler.stop');
        const file=path.join(profile,'generate-renderer.cpuprofile');
        fs.writeFileSync(file,JSON.stringify(sample));
        rendererProfile={file,...require('./profile-coordinator.cjs').summarizeProfile(sample)};
        await cdp.detach();
      }
    }
    if((probe || priorityStudy) && !cpuOnly)await app.evaluate(require('./windows-device-samples.cjs').observeGpuClose,profile);
    const capturePreview=priorityStudy && arm==='firstCardsMix8' && round===0 && (f===0||f===5);
    if(captureOnly || capturePreview || (mode==='--steady' && round===0 && arm==='released8' && (f===0||f===5))){
      try{
        snapshot=await require('./stopped-viewport.cjs').captureStoppedViewport(app,page,out,[f,round,arm].join('-'),observed.baseEffort+1);
      }catch(error){if(captureOnly)throw error;snapshot={error:error.message};}
      if(captureOnly)assert.equal(snapshot.windowVisibleAtCapture,false,'The capture trial requested a hidden app');
    }
    if(mode==='--funnel'){
      const shown=observed.records.filter(r=>r.effort>calibrated.effort).map(r=>r.board);
      const {proofs,...summary}=await page.evaluate(require('./click-funnel.cjs').finish,shown);
      funnelProofs=proofs;funnel={...summary,nativeReplayed:proofs.length};
      const sampleSize=Math.min(16,observed.records.length);
      funnel.fixedBoards=Array.from({length:sampleSize},(_,i)=>{
        const r=observed.records[Math.floor(i*observed.records.length/sampleSize)];
        return {board:r.board,solution:r.solution,effort:r.effort,ms:r.ms};
      });
      assert.equal(funnel.invalid+funnel.unexpected,0);
      assert.equal(funnel.uncredited+funnel.byRole.cpu.displayedHarder+funnel.byRole.gpu.displayedHarder,shown.length);
    }
    if(atlasStudy){
      const {boardId,getEvents}=require('./atlas-trace.cjs');
      const ranked=new Map();
      for(const frame of observed.frames)for(const [index, effort] of frame.displayed){
        if(effort>observed.baseEffort && !ranked.has(index))ranked.set(index,{ms:frame.ms,effort});
      }
      const events=await app.evaluate(getEvents,[...ranked.keys()].map(index=>observed.records[index].board));
      const origin=Date.parse(observed.clickStartedAt);
      atlasTrace=[...ranked].map(([index,firstHarder])=>{
        const r=observed.records[index];
        const id=boardId(r.board);
        const timing=events.filter(e=>e.id===id).map(e=>({...e,start:e.start-origin,end:e.end===undefined?undefined:e.end-origin}));
        assert(timing.some(e=>e.method==='emit'),'Missing producer timing for displayed Atlas board');
        return {id,firstDomMs:r.ms,firstHarderMs:firstHarder.ms,effort:firstHarder.effort,timing};
      });
    }
    stage('diagnosticsStarted');
    diagnostics = await page.evaluate(async detailed => {
      const data = await misNativeBackend.diagnostics();
      return data.backends.map(({generation,foreground}) => ({gpu:!!generation.gpu,foreground,
        stages:detailed?{controller:generation.controller,admission:generation.admission,discovery:generation.discovery_cache,
          scorer:generation.scorer,gpuScore:generation.gpu_score?.native_full_fallbacks,
          checkedGpuReceipts:generation.gpu?.gpu_receipts,deviceQueries:generation.gpu?.submitted,
          peakGpuActive:generation.gpu?.peak_active,
          service:Object.fromEntries(Object.entries(generation.gpu?.gpu||{}).filter(([,v])=>typeof v==='number'||typeof v==='string')),
          sharedAdmission:generation.gpu?.gpu?.shared_admission}:undefined,
        gpuAttempts:generation.controller.gpu_attempts, cpuAssessments:generation.controller.cpu_assessments,
        candidates:generation.controller.candidates,lateCandidates:generation.controller.late_candidates}));
    },mode==='--funnel');
    stage('diagnosticsFinished');
    if(priorityStudy){
      candidateSearch=await app.evaluate(require('./candidate-search.cjs').readInApp);
      candidateSearch.implementationSha256=priorityPolicyHash;
      assert.equal(candidateSearch.enabled,arm==='priority8');assert(candidateSearch.assessed>0);
      assert(candidateSearch.extraGrantedMs<=candidateSearch.creditEarnedMs);
    }
    assert(diagnostics.some(row => row.cpuAssessments > 0), 'Native Generate must run');
    assert.equal(diagnostics.some(row => row.gpu && row.gpuAttempts > 0), !cpuOnly);
    if((mode==='--holdout'||mode==='--pilot') && round===0 && (f===0 || f===5))restart=await checkPackagedRestart(app,page,observed,cpuOnly,mode==='--pilot');
    assert.deepEqual(errors, []);
  } finally { stage('closeStarted');await app.close();stage('closeFinished'); }
  assert.deepEqual(observed.base.cells.map(v=>v>>>0), job.base.cells.map(v=>v>>>0));
  assert.equal(observed.base.w, job.base.w);
  assert.equal(observed.base.h, job.base.h);
  assert(observed.baseEffort > 0);
  const {records,base,additionalPaths,frames,rawBoards,rawMessages,...metrics} = observed;
  assert(records.every(r=>!r.retainedAtStart),'A fresh profile must start with an empty suggestion list');
  const proofs = [...records,...additionalPaths.map(({index,solution})=>({board:records[index].board,solution}))];
  stage('replayStarted');
  const releaseValidation=await replayReleased(source,[...proofs,...rawBoards,...funnelProofs,...(restart?.proofs||[]),...(snapshot?.witness||[]),...(candidateSearch?.proofs||[])]);
  stage('replayFinished');
  const threshold = calibrated.effort + 1;
  const tracker = varietyTracker([{id:'level',threshold}]);
  for (const {ms,board,effort} of observed.records) tracker.add({id:'level',ms,board,r:{effort}});
  const harder=records.filter(r=>r.effort>=threshold);
  const ranked=[...harder].sort((a,b)=>b.effort-a.effort);
  const quartet=firstDisplayedQuartet(records,threshold);
  const viewport=measureViewport?require('./visible-cards.cjs').summarizeViewport(frames,records,metrics.baseEffort+1,budget):undefined;
  let arrival;
  if(mode==='--pilot'){
    const rawQuartet=firstDisplayedQuartet(rawBoards,threshold);
    const key=board=>board.w+'x'+board.h+'|'+Int32Array.from(board.cells);
    const native=new Map(rawBoards.map(r=>[key(r.board),r.ms]));
    const delays=harder.filter(r=>native.has(key(r.board))).map(r=>r.ms-native.get(key(r.board))).sort((a,b)=>a-b);
    // The normal card debounce and the diagnostic subscriber share the renderer's clock.
    // A native event and a same-task DOM change can differ by less than a millisecond.
    arrival={nativeMessagesObserved:rawMessages,rawReplayed:rawBoards.length,firstHarderMs:rawBoards[0]?.ms??null,
      rawFourthMs:rawQuartet.fourth,matchingDisplayed:delays.length,medianDisplayDelayMs:delays.length?
      (delays[Math.floor((delays.length-1)/2)]+delays[Math.floor(delays.length/2)])/2:null};
  }
  const thirds=mode==='--steady'?[30000,60000,90000].map(end=>{
    const seen=records.filter(r=>r.ms<=end && r.effort>=threshold);
    return {endMs:end,newDistinctHarder:seen.filter(r=>r.ms>end-30000).length,
      peakDisplayedEffort:seen.length?Math.max(...seen.map(r=>r.effort)):null};
  }):undefined;
  let together = null;
  for (const {ms,displayed} of frames) {
    if (displayed.length < 4) continue;
    const shown = displayed.map(([index,effort])=>({...records[index],effort}));
    if (firstDisplayedQuartet(shown,metrics.baseEffort+1).fourth !== null) { together=ms; break; }
  }
  const result = {passed:true, hardware, arm, game:game.file, f, round, index:job.id, seed,seedSeries,budget,
    sha256,position,threshold, ...metrics, diagnostics,
    displayed:records.length, harder:harder.length, harderThanEditorBase:records.filter(r=>r.effort>metrics.baseEffort).length,
    firstDisplayedHarderMs:harder[0]?.ms??null, earliestDistinctFourthMs:quartet.fourth,
    simultaneousEditorFourthMs:detailedCards?together:undefined,viewport,thirds,device,snapshot,lifecycle,arrival,funnel,candidateSearch,atlasTrace,restart:restart?.receipt,
    bestDisplayedEffort:ranked[0]?.effort??null, fourthBestDisplayedEffort:ranked[3]?.effort??null,
    higherThresholdDisplayed:records.filter(r=>r.effort>=job.threshold).length,
    displayedExamples:detailedCards?quartet.examples:undefined, supervisorReceipt:process.env.MIS95_SUPERVISOR_RECEIPT,
    replayed:proofs.length,releaseValidation,variety:tracker.results()[0], profile, hidden, rendererProfile,mainProfile,finished:new Date().toISOString()};
  const tmp = file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp, JSON.stringify(result,null,2));
  replaceFile(tmp,file);
  console.log(game.file, round, arm, 'displayed', result.displayed, 'harder', result.harder, 'fourth', result.variety.fourth);
  return 'measured';
}

async function main() {
  const hardware = verifyBenchmarkHost();
  const deadline = Date.parse(process.env.MIS95_STUDY_UNTIL);
  assert(Number.isFinite(deadline));
  const owner = read(path.join(work,'night-supervisor.json'));
  assert.equal(owner.pid, process.ppid, 'Launch through the exclusive Windows supervisor');
  const selected = process.argv.slice(process.argv[2]?.startsWith('--')?3:2);
  assert(selected.length && new Set(selected).size===selected.length && selected.every(arm=>Object.hasOwn(arms,arm)));
  if(pairedPane){
    assert(seedSeries && repeat,'Paired cohorts require a named fresh seed series');
    assert.deepEqual(selected,['firstCardsMix8','firstCardsMixCpu8']);
  }
  if(atlasStudy){
    assert(repeat && !seedSeries,'Atlas tracing uses the two original priority seeds');
    assert.deepEqual(selected,['firstCardsMix8']);
  }
  if(priorityStudy)assert.deepEqual(selected,['firstCardsMix8','priority8']);
  else assert(!selected.includes('priority8'));
  const games = read(path.join(inputs,'manifest.json'));
  fs.mkdirSync(out,{recursive:true});
  const prior=fs.readdirSync(out).find(n=>/^\d+-\d+-\w+\.json$/.test(n));
  if(prior)assert.equal(read(path.join(out,prior)).seedSeries||'',seedSeries,'This results directory belongs to another seed series');
  const rounds=pairedPane?4:(mode==='--profile'||captureOnly)?1:mode==='--holdout'?8:mode==='--pilot'?3:2;
  const families=atlasStudy?[2]:mode==='--paired-pane'?[0,5]:priorityStudy?[2,5,0,1,3,4]:captureOnly?[0,5]:mode==='--pilot'?[0,5,1,4]:detailedCards?[1,3,4,2,5,0]:[0,5];
  const assignments=priorityStudy?[[2,0],[2,1],...families.slice(1).map(f=>[f,0])]:
    Array.from({length:rounds},(_,round)=>families.map(f=>[f,round])).flat();
  const cohort={mode,seedSeries,arms:selected,families,rounds,budget,hardware,planned:assignments.length*selected.length,
    assignments:priorityStudy?assignments:undefined,
    measured:0,resumed:0,complete:false,supervisorReceipt:owner.receipt};
  const file=path.join(out,path.parse(owner.receipt).name+'-cohort.json');
  await exclusive('standalone packaged Generate', async () => {
    for (const [f,round] of assignments) {
      for (let i=0; i<selected.length; i++) {
        verifyStudyOwner();
        const remainingTime=priorityStudy?(selected.length-i)*(budget+3000)+90000:Math.max(150000,budget+120000);
        if (Date.now()+remainingTime >= deadline) return;
        const status=await runCell(hardware, games[f], f, round, selected[(i+f+round)%selected.length],i,deadline);
        cohort[status]++;
      }
      if(detailedCards && !repeat && !priorityStudy)require('./windows-report.cjs').writeReport();
    }
  }, deadline);
  cohort.complete=cohort.measured+cohort.resumed===cohort.planned;
  cohort.finished=new Date().toISOString();
  fs.writeFileSync(file+'.tmp',JSON.stringify(cohort,null,2));
  replaceFile(file+'.tmp',file);
  console.log('Packaged study',cohort.complete?'complete':'stopped at cutoff',cohort.measured,'new,',cohort.resumed,'reused,',cohort.planned,'planned');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
