'use strict';
const {fs,path,work,read,product,root} = require('./paths.cjs');
const assert = require('node:assert/strict');
const {replaceFile}=require('./replace-file.cjs');
const {markdown,pairs,repeatedControlTable} = require('./compare-generate.cjs');

const start = Date.parse('2026-12-04T06:31:41+01:00');
const end = Date.parse('2026-12-04T18:31:41+01:00');
const berlin = time => new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',
  dateStyle:'medium',timeStyle:'short'}).format(new Date(time));
const csv = n => n.toLocaleString('en-US');
const configurationNames={
  released8:'Released CUDA',releaseRepeat8:'Released CUDA repeat',cpu8:'Released CPU-only',
  seedControl8:'Independent GPU seeds',eight8:'Eight CPU producers with CUDA',
  word8:'One-word matcher with CUDA',wordCpu8:'One-word matcher on CPU',
  probe8:'Ten-second GPU pause',confirmed8:'Two-window GPU pause',ramp8:'Quarter-second GPU startup limit',
  probeRamp8:'Startup limit and GPU pause',renew8:'Renewable GPU pause',rate8:'GPU pause gated by native assessment rate',fullScore8:'Completed-score reuse',
  term8:'Single-object predicate',anchors8:'Starting-board matches with CUDA',anchorsCpu8:'Starting-board matches on CPU',
  eightSeed8:'Eight CPU producers and independent seeds',wordSeed8:'One-word matcher and independent seeds',
  wordEight8:'One-word matcher and eight CPU producers',wordEightSeed8:'One-word matcher, eight CPU producers and independent seeds',
  firstCards8:'Early card refresh with CUDA',firstCardsCpu8:'Early card refresh on CPU',
  firstCardsMix8:'Early card refresh and all three backend changes',firstCardsMixCpu8:'Early card refresh and combined preview on CPU',
};
const configuration=arm=>configurationNames[arm]||arm;
const gameNames={'sokoban_basic':'Sokoban Basic',icecrates:'IceCrates','atlas shrank':'Atlas Shrank',
  lunar_lockout:'Lunar Lockout',notsnake:'NotSnake','dungeon janitor':'Dungeon Janitor'};
function cells(phase) {
  const dir = path.join(work,'editor-'+phase);
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter(n=>/^\d+-\d+-\w+\.json$/.test(n)).map(n=>read(path.join(dir,n))) : [];
}
function matchedAssignments(phase,arms){
  const assignments=new Map();
  for(const row of cells(phase)){
    const key=row.f+'/'+row.t;
    if(!assignments.has(key))assignments.set(key,{});
    assignments.get(key)[row.arm]=row;
  }
  const groups=[...assignments.values()].filter(g=>arms.every(arm=>g[arm]));
  for(const group of groups){
    const ref=group[arms[0]];
    for(const arm of arms){
      const row=group[arm];
      assert(row.passed && row.certificateRepeated===false);
      for(const field of ['phase','f','game','t','budget','index','userBaseEffort','threshold'])assert.equal(row[field],ref[field]);
      assert.deepEqual(row.seeds,ref.seeds);
    }
  }
  return groups;
}
function meanYieldAndSeconds(groups,arms,exact=false){
  const rows=groups.flatMap(g=>arms.map(arm=>g[arm]));
  const mean=get=>rows.reduce((s,r)=>s+get(r),0)/rows.length;
  const ms=mean(r=>(exact?r.earliestDistinctFourthMs:r.variety.fourth)??r.budget);
  return mean(r=>r.harder).toFixed(1)+' / '+(ms/1000).toFixed(2);
}
function allocationOverview(){
  const arms=['released8','releaseRepeat8','cpu8','seedControl8','probe8','eight8','word8','wordCpu8'];
  const groups=matchedAssignments('allocationHoldout',arms);
  if(!groups.length)return [];
  const games=new Map(),levels=new Map();
  for(const group of groups){
    const ref=group.released8;
    const level=ref.f+'/'+ref.index;
    if(!games.has(ref.game))games.set(ref.game,[]);
    if(!levels.has(level))levels.set(level,[]);
    games.get(ref.game).push(group);
    levels.get(level).push(group);
  }
  const release=['released8','releaseRepeat8'];
  const lines=['## CPU, CUDA and independent GPU seeds','',
    'Each cell shows mean distinct harder boards per 24-second Generate run / mean seconds to four structurally different harder boards. Only assignments with all eight configurations finished are included. Released CUDA uses both identical stock observations for each seed. A missed fourth counts as 24 seconds. These timings end at backend candidate delivery.','',
    '| Game | Matched seeds | Released CPU-only | Released CUDA | Independent GPU seeds | Ten-second GPU pause |',
    '|---|---:|---:|---:|---:|---:|'];
  for(const [game,rows] of games)lines.push('| '+[game,rows.length,meanYieldAndSeconds(rows,['cpu8']),meanYieldAndSeconds(rows,release),
    meanYieldAndSeconds(rows,['seedControl8']),meanYieldAndSeconds(rows,['probe8'])].join(' | ')+' |');
  lines.push('','### Starting levels and the GPU pause','',
    'Authored level numbers are one-based. The pause count shows how many times the policy stopped admitting new GPU work across the matched runs on that level.','',
    '| Game | Level | Matched seeds | Released CPU-only | Released CUDA | Ten-second GPU pause | Pauses |',
    '|---|---:|---:|---:|---:|---:|---:|');
  for(const rows of levels.values()){
    const ref=rows[0].released8;
    const pauses=rows.reduce((s,r)=>s+r.probe8.pacing.reduce((n,p)=>n+p.reductions,0),0);
    lines.push('| '+[ref.game,ref.index+1,rows.length,meanYieldAndSeconds(rows,['cpu8']),meanYieldAndSeconds(rows,release),meanYieldAndSeconds(rows,['probe8']),pauses].join(' | ')+' |');
  }
  return [...lines,''];
}
function workerCounts(){
  const layouts=[['cpu7','gpu32','released8'],['cpu8','gpu32Cpu8','gpuCpu8']];
  const arms=layouts.flat(),groups=matchedAssignments('dispatchFactorial',arms);
  if(!groups.length)return [];
  const exact=groups.every(g=>arms.every(arm=>Object.hasOwn(g[arm],'earliestDistinctFourthMs')));
  const lines=['## CPU producers crossed with GPU stream counts','',
    'Each cell shows mean distinct harder boards per eight-second run / mean seconds to four structurally different boards. All six configurations used the same starting level, seeds and time budget within each comparison.','',
    '| Game | Native CPU producers | Paired seeds | CPU only | 32 GPU streams | 512 GPU streams |','|---|---:|---:|---:|---:|---:|'];
  for(const name of new Set(groups.map(g=>g.cpu7.game))){
    const rows=groups.filter(g=>g.cpu7.game===name);
    for(const layout of layouts){
      for(const row of rows)for(const [i,arm] of layout.entries()){
        assert.equal(row[arm].workerCount,row[layout[0]].workerCount);
        assert.equal(row[arm].streams,[0,32,512][i]);
      }
      lines.push('| '+[name,rows[0][layout[0]].workerCount,rows.length,...layout.map(arm=>meanYieldAndSeconds(rows,[arm],exact))].join(' | ')+' |');
    }
  }
  return [...lines,''];
}
function independentSeedOverlap(){
  const rows=pairs('allocationHoldout','seedControl8','released8');
  if(!rows.length)return [];
  const lines=['## What independent GPU seeds change','',
    'The ordinary eight-worker Generate click creates 512 GPU contexts. The release assigned 71 different starting seeds and the preview assigned 512. The repeat percentage counts candidate messages whose board had already arrived from a different renderer worker than the first one to supply it. The last column credits the first worker to find each harder board.','',
    '| Game | Seeds | All candidate messages, release → preview | Different boards, release → preview | Repeat from another worker, release → preview | Harder boards first supplied by GPU, release → preview |',
    '|---|---:|---:|---:|---:|---:|'];
  for(const name of new Set(rows.map(({a})=>a.game))){
    const game=rows.filter(({a})=>a.game===name);
    for(const {a,b} of game)assert(a.streams===512 && b.streams===512 && a.uniqueStreamSeeds===512 && b.uniqueStreamSeeds===71);
    const sides=['b','a'].map(side=>{
      const sum=get=>game.reduce((n,r)=>n+get(r[side]),0);
      const events=sum(r=>r.events);
      return {events:csv(events),boards:csv(sum(r=>r.distinct)),repeat:events?(100*sum(r=>r.emissionsWithEarlierOtherOwner)/events).toFixed(1)+'%':'—',gpu:csv(sum(r=>r.harderByRole.gpu))};
    });
    lines.push('| '+[name,game.length,...['events','boards','repeat','gpu'].map(key=>sides.map(side=>side[key]).join(' → '))].join(' | ')+' |');
  }
  return [...lines,''];
}
function combinationTable(){
  const layouts=[['released8','releaseRepeat8'],['seedControl8'],['eight8'],['eightSeed8'],['word8'],['wordSeed8'],['wordEight8'],['wordEightSeed8']];
  const groups=matchedAssignments('combinationScreen',layouts.flat());
  if(!groups.length)return [];
  const lines=['## Independent seeds, CPU producers and pattern matching together','',
    'All configurations use CUDA. A cell gives mean distinct harder boards in ten seconds / mean seconds to four structurally different harder boards. Stock combines the two identical release measurements. Each row includes only completed nine-way comparisons on the same board and seeds.','',
    '| Game | Seeds | Stock | Independent seeds | Eight CPU | Eight CPU + seeds | Word matcher | Word + seeds | Word + eight CPU | All three |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|'];
  for(const name of new Set(groups.map(g=>g.released8.game))){
    const game=groups.filter(g=>g.released8.game===name);
    for(const group of game)for(const arm of layouts.flat()){
      const independent=['seedControl8','eightSeed8','wordSeed8','wordEightSeed8'].includes(arm);
      const eight=['eight8','eightSeed8','wordEight8','wordEightSeed8'].includes(arm);
      assert.equal(group[arm].uniqueStreamSeeds,independent?512:71);
      assert.equal(group[arm].workerCount,eight?8:7);
    }
    lines.push('| '+[name,game.length,...layouts.map(arms=>meanYieldAndSeconds(game,arms,true))].join(' | ')+' |');
  }
  return [...lines,''];
}
function packagedMainProfiles(){
  const replications=path.join(work,'replications');
  const roots=[work,...(fs.existsSync(replications)?fs.readdirSync(replications,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>path.join(replications,e.name)):[])];
  const rows=[];
  for(const directory of roots){
    const profiles=path.join(directory,'packaged-generate-profile');
    if(!fs.existsSync(profiles))continue;
    for(const file of fs.readdirSync(profiles).filter(n=>/^\d+-\d+-\w+\.json$/.test(n))){
      const row=read(path.join(profiles,file));
      if(row.passed && row.mainProfile)rows.push(row);
    }
  }
  if(!rows.length)return [];
  const lines=['## Electron main process during Generate','',
    'These dedicated Windows runs profile the packaged main process and renderer together. Synchronous send time covers the call to send one backend message to the renderer. A group counts backend messages observed before the next setImmediate callback. Each profile links to its original V8 samples.','',
    '| Game | Configuration | Backend messages | Candidate messages | CPU / GPU candidates | Mean / largest group | Synchronous send time | Largest sampled main-process frame |',
    '|---|---|---:|---:|---:|---:|---:|---|'];
  for(const row of rows){
    const {ipc,top,file}=row.mainProfile;
    const link=path.relative(work,file).split(path.sep).map(encodeURIComponent).join('/');
    lines.push('| '+[row.game,configuration(row.arm),csv(ipc.messages),csv(ipc.candidates),csv(ipc.cpu)+' / '+csv(ipc.gpu),
      (ipc.groups?(ipc.messages/ipc.groups).toFixed(1):'0')+' / '+ipc.largestGroup,
      (ipc.sendMs/1000).toFixed(3)+' s','['+top[0].frame.replaceAll('|','\\|')+']('+link+') ('+top[0].percent.toFixed(1)+'%)'].join(' | ')+' |');
  }
  return [...lines,''];
}
function packagedHoldout(repeat,mode='holdout') {
  if(repeat)assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(repeat));
  assert(['pilot','holdout','steady','funnel'].includes(mode));
  const dir=path.join(repeat?path.join(work,'replications',repeat):work,'packaged-generate-'+mode);
  if(!fs.existsSync(dir))return [];
  const rows=fs.readdirSync(dir).filter(n=>/^\d+-\d+-\w+\.json$/.test(n)).map(n=>read(path.join(dir,n)));
  if(!rows.length)return [];
  const series=rows[0].seedSeries||'';
  assert(rows.every(r=>(r.seedSeries||'')===series));
  const groups=new Map();
  for(const row of rows){
    assert(row.passed && row.assignedSeed===row.seed && row.replayed>=row.displayed);
    assert(Object.hasOwn(row,'simultaneousEditorFourthMs'));
    assert(Object.hasOwn(row,'earliestDistinctFourthMs'));
    if(row.earliestDistinctFourthMs!==null){
      assert.equal(row.displayedExamples.length,4);
      assert.equal(row.displayedExamples.at(-1).ms,row.earliestDistinctFourthMs);
    }
    const key=row.f+'/'+row.round;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  const lines=['## '+(mode==='steady'?'Sustained Generate in the packaged app':mode==='funnel'?'Following GPU and CPU board identities through Generate':mode==='pilot'?'Short paired Generate-button trials':'Packaged six-game holdout')+(repeat?' · '+repeat:''),'',
    'These fresh-seed runs use the Windows app’s Generate and Stop buttons, Electron IPC, card ranking and card DOM updates. Timing starts on Generate after the authored level is ready. Every observed board/path pair, including a replacement path after background proof, is replayed with the original engine. The cumulative time measures the first four mutually different cards above the calibrated effort. The simultaneous time measures when four mutually different cards above the editor’s assessed starting effort were available to choose together. A miss contributes its full '+(mode==='steady'?90:mode==='pilot'?10:15)+'-second window to the mean.','',
    '| Game | Candidate vs release | Pairs | Harder displayed, release → candidate | Higher threshold displayed, release → candidate | Mean seconds to four cumulatively | Four reached | Mean seconds to four together | Four together |','|---|---|---:|---:|---:|---:|---:|---:|---:|'];
  if(series)lines.splice(2,0,'Independent seed series `'+series+'`. All configurations use the same assigned seed within each level and round.','');
  const summaries=new Map();
  for(const group of groups.values()){
    const stock=group.find(r=>r.arm==='released8');
    if(!stock)continue;
    for(const row of group.filter(r=>r!==stock)){
      for(const field of ['sha256','seed','index','threshold','budget','f','round'])assert.equal(row[field],stock[field]);
      assert.deepEqual(row.hardware,stock.hardware);
      const key=row.f+'/'+row.arm;
      if(!summaries.has(key))summaries.set(key,{game:row.game,arm:row.arm,pairs:0,yieldWins:0,yieldLosses:0,timeWins:0,timeLosses:0,
        release:{harder:0,high:0,wait:0,hits:0,together:0,togetherHits:0},candidate:{harder:0,high:0,wait:0,hits:0,together:0,togetherHits:0}});
      const s=summaries.get(key);s.pairs++;
      s.yieldWins+=Number(row.harder>stock.harder);
      s.yieldLosses+=Number(row.harder<stock.harder);
      const wait=r=>r.simultaneousEditorFourthMs??r.budget;
      s.timeWins+=Number(wait(row)<wait(stock));
      s.timeLosses+=Number(wait(row)>wait(stock));
      for(const [a,r] of [[s.release,stock],[s.candidate,row]]){
        a.harder+=r.harder;a.high+=r.higherThresholdDisplayed;a.wait+=(r.earliestDistinctFourthMs??r.budget);
        a.hits+=Number(r.earliestDistinctFourthMs!==null);
        a.together+=r.simultaneousEditorFourthMs??r.budget;
        a.togetherHits+=Number(r.simultaneousEditorFourthMs!==null);
      }
    }
  }
  for(const {game,arm,pairs,release:r,candidate:c} of summaries.values()){
    const seconds=field=>(r[field]/pairs/1000).toFixed(2)+' → '+(c[field]/pairs/1000).toFixed(2);
    const hits=field=>r[field]+'/'+pairs+' → '+c[field]+'/'+pairs;
    lines.push('| '+[game,configuration(arm),pairs,r.harder+' → '+c.harder,r.high+' → '+c.high,
      seconds('wait'),hits('hits'),seconds('together'),hits('togetherHits')].join(' | ')+' |');
  }
  if(summaries.size){
    lines.push('','The paired counts below compare each configuration with the released CUDA run on the same seed and starting board. Ties include runs where neither configuration displayed four cards together before the cutoff.','',
      '| Game | Configuration | Matched seeds | Higher / lower displayed yield | Faster / slower to four together |',
      '|---|---|---:|---:|---:|');
    for(const s of summaries.values())lines.push('| '+[s.game,configuration(s.arm),s.pairs,s.yieldWins+' / '+s.yieldLosses,s.timeWins+' / '+s.timeLosses].join(' | ')+' |');
  }
  const differentBase=rows.filter(r=>r.baseEffort+1!==r.threshold).length;
  lines.push('',differentBase+' of '+rows.length+' runs had an editor starting effort different from the common calibrated starting effort. The simultaneous four-card measure uses the effort shown by the editor in that run.','');
  lines.push('',csv(rows.length)+' completed packaged runs and '+csv(rows.reduce((n,r)=>n+r.replayed,0))+' displayed paths replayed. Each passing quartet has its four displayed boards, solutions and first-appearance times saved in the trial receipt.','');
  const wall=rows.filter(r=>Number.isFinite(r.wallElapsedMs));
  if(wall.length){
    const gap=Math.max(...wall.map(r=>Math.abs(r.wallElapsedMs-r.elapsedMs)));
    lines.push('The wall clock and renderer monotonic clock were both recorded around '+wall.length+' measured clicks. The largest elapsed-time difference was '+gap.toFixed(1)+' ms.','');
  }
  const restarts=rows.filter(r=>r.restart);
  if(restarts.length){
    for(const {restart:r} of restarts)assert(r.secondRevision>r.firstRevision && r.nativeCandidates>0 && r.replayed>0);
    lines.push('In '+restarts.length+' additional restart checks, the same packaged window drained all native jobs after Stop, then produced suggestions under a new revision. The original engine replayed another '+csv(restarts.reduce((n,r)=>n+r.restart.replayed,0))+' displayed paths from those restarts.','');
    if(restarts.every(r=>r.restart.backendCountStable && r.restart.pausedCardsStable))lines.push('Across these checks the renderer received '+csv(restarts.reduce((n,r)=>n+r.restart.deliveredAfterStop,0))+' candidate messages after the Stop click, including '+csv(restarts.reduce((n,r)=>n+r.restart.inFlightAfterDrain,0))+' after the backend reported zero jobs. The paused cards stayed fixed, as did the backend candidate counter after its jobs drained. No further candidate messages arrived during the 300 ms following a marker sent on that same IPC channel.','');
    if(restarts.every(r=>r.restart.nativeReplayed===1))lines.push('Each restart also replayed a path captured directly from its new revision. Across the restarts, '+csv(restarts.reduce((n,r)=>n+r.restart.newDisplayed,0))+' distinct displayed boards were absent from the editor’s retained cards when Generate restarted.','');
  }
  if(mode==='pilot' && rows.every(r=>r.arrival)){
    lines.push('### Time between a native suggestion and a displayed card','',
      'The short trials sampled the first 64 different harder boards, up to 1,024 candidate messages or three seconds. The arrival clock and card DOM clock both run in the renderer. The original engine separately replayed '+csv(rows.reduce((n,r)=>n+r.arrival.rawReplayed,0))+' sampled native paths. The delay column averages each click’s median only for identical boards seen by both observers. It includes ranking and rendering. The first- and fourth-card refresh changes the display timer on two milestones. All comparisons below keep the same backend.','',
      '| Game | Backend | Seeds | Mean ms to first harder native message, normal → early | Mean ms to first harder displayed, normal → early | Mean matched-board delay in ms, normal → early | Mean seconds to four together, normal → early | Distinct harder cards, normal → early |',
      '|---|---|---:|---:|---:|---:|---:|---:|');
    const firstLags=[];
    for(const [early,control] of [['firstCards8','released8'],['firstCardsCpu8','cpu8'],['firstCardsMix8','wordEightSeed8']]){
      for(const game of new Set(rows.map(r=>r.game))){
        const paired=[...groups.values()].map(g=>[g.find(r=>r.game===game && r.arm===control),g.find(r=>r.game===game && r.arm===early)]).filter(p=>p.every(Boolean));
        if(!paired.length)continue;
        const pairedDelay=paired.filter(p=>p.every(r=>Number.isFinite(r.arrival.medianDisplayDelayMs)));
        const pairedFirst=paired.filter(p=>p.every(r=>Number.isFinite(r.arrival.firstHarderMs)));
        for(const p of pairedFirst.filter(p=>p.every(r=>Number.isFinite(r.firstDisplayedHarderMs)))){
          firstLags.push(p.map(r=>r.firstDisplayedHarderMs-r.arrival.firstHarderMs));
        }
        const means=(pairs,get,scale,digits)=>[0,1].map(side=>pairs.length?(pairs.reduce((n,p)=>n+get(p[side]),0)/pairs.length/scale).toFixed(digits):'—').join(' → ');
        lines.push('| '+[gameNames[game]||game,configuration(control),paired.length,means(pairedFirst,r=>r.arrival.firstHarderMs,1,0),
          means(paired,r=>r.firstDisplayedHarderMs??r.budget,1,0),means(pairedDelay,r=>r.arrival.medianDisplayDelayMs,1,1),
          means(paired,r=>r.simultaneousEditorFourthMs??r.budget,1000,2),[0,1].map(side=>paired.reduce((n,p)=>n+p[side].harder,0)).join(' → ')].join(' | ')+' |');
      }
    }
    lines.push('','The first-native column includes matched clicks where both observers saw a qualifying native message before the sample limit. A missing first displayed card contributes the full click duration. The native and first-displayed cards can be different boards.','');
    if(firstLags.length){
      const median=side=>{
        const values=firstLags.map(p=>p[side]).sort((a,b)=>a-b);
        return (values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2;
      };
      lines.push('Across '+firstLags.length+' matched seed, level and backend comparisons, the median gap from the first qualifying native message to the first qualifying card was '+
        median(0).toFixed(0)+' ms with the normal timer and '+median(1).toFixed(0)+' ms with the early timer. The early timer reduced this gap on '+
        firstLags.filter(([normal,early])=>early<normal).length+' of these comparisons.','');
    }
    const focus=restarts.map(r=>r.restart.focusCheck).filter(Boolean);
    if(focus.length)lines.push('',focus.filter(c=>c.preserved).length+' of '+focus.length+' focused card actions retained keyboard focus and the same board during 900 ms of live generation. '+focus.filter(c=>c.nativeCandidates>0).length+' checks received native candidates while focused.','');
  }
  if(mode==='funnel'){
    lines.push('The extra receiver identifies every validated candidate by its complete grid. For each producer, the sequence counts candidate messages, different grids, different grids above the starting effort, grids where that producer first crossed the harder threshold, and those first-credited grids that appeared among the cards. The first three counts can include a board seen by both producers. Each harder board has at most one first producer. These diagnostic clicks use an additional observer.','',
      '| Game | Configuration | Clicks | CPU messages → different → harder → first → shown | GPU messages → different → harder → first → shown | Shown without a qualifying arrival |',
      '|---|---|---:|---|---|---:|');
    const cohorts=new Map();
    for(const r of rows){
      const key=r.f+'/'+r.arm;
      if(!cohorts.has(key))cohorts.set(key,[]);
      cohorts.get(key).push(r);
    }
    for(const group of cohorts.values()){
      const counts=role=>['messages','distinct','distinctHarder','firstHarder','displayedHarder'].map(k=>csv(group.reduce((n,r)=>n+r.funnel.byRole[role][k],0))).join(' → ');
      lines.push('| '+[gameNames[group[0].game],configuration(group[0].arm),group.length,counts('cpu'),counts('gpu'),
        group.reduce((n,r)=>n+r.funnel.uncredited,0)].join(' | ')+' |');
    }
    lines.push('','The service counters below include in-flight work during shutdown. GPU discovery attempts may reuse a previous result. A witness is a discovery result sent for difficulty scoring. Repeated candidates from different generation workers can share a discovery or assessment. The queue measurement averages wait per admitted scorer task.','',
      '| Game | Configuration | GPU attempts | Actual device discovery requests | Witnesses sent for scoring | Solved assessments | Mean scorer queue ms | Checked discovery kernel receipts | Peak concurrent GPU requests |',
      '|---|---|---:|---:|---:|---:|---:|---:|---:|');
    for(const group of cohorts.values()){
      const details=group.flatMap(r=>r.diagnostics.filter(d=>d.gpu).map(d=>d.stages));
      if(!details.length)continue;
      const sum=get=>details.reduce((n,s)=>n+(get(s)||0),0),started=sum(s=>s.admission.started);
      lines.push('| '+[gameNames[group[0].game],configuration(group[0].arm),csv(sum(s=>s.controller.gpu_attempts)),csv(sum(s=>s.deviceQueries)),
        csv(sum(s=>s.controller.gpu_witnesses)),csv(sum(s=>s.controller.aux_solved)),started?(sum(s=>s.admission.queue_ms)/started).toFixed(0):'—',
        csv(sum(s=>s.checkedGpuReceipts)),Math.max(...details.map(s=>s.peakGpuActive||0))].join(' | ')+' |');
    }
    lines.push('','In addition to displayed solutions, the original engine replayed '+csv(rows.reduce((n,r)=>n+r.funnel.nativeReplayed,0))+' native paths sampled at their first harder-board arrivals.','');
    const services=rows.flatMap(r=>r.diagnostics.filter(d=>d.gpu).map(d=>d.stages.service));
    if(services.length){
      const maximum=k=>Math.max(...services.map(s=>s[k]||0));
      const total=k=>services.reduce((n,s)=>n+(s[k]||0),0);
      lines.push('The shipped shared CUDA service reported up to '+maximum('max_pool_slots')+' query slots per pool, '+maximum('parents_per_query')+
        ' parents per query and '+maximum('peak_active')+' concurrent device queries. It recorded '+csv(total('gpu_dispatches'))+
        ' dispatches across the hybrid clicks, '+(total('gpu_metadata_readback_bytes')/2**30).toFixed(2)+' GiB of metadata readback and '+
        csv(total('ordinary_successor_readback_bytes'))+' bytes of ordinary successor readback. The greedy discovery and ordered breadth-first search paths use the same GPU owner.','');
    }
  }
  if(mode==='steady'){
    const measured=rows.filter(r=>r.viewport?.geometry);
    if(measured.length){
      lines.push('### Four board previews fully inside the results pane','',
        'Each refresh measured the board canvas against the scrollable pane and renderer viewport. All four corners and the center of each qualifying canvas had to hit the canvas in the renderer. The four previews must meet the same pairwise tile-distance rule in a single frame, without scrolling. The harness hid the window after loading. The release can show it again after ten seconds. These timings end in the renderer. A miss contributes 90 seconds to the mean.','',
        '| Game | Configuration | Trials | Full quartet by 15 s / 90 s | Mean seconds to four in pane / DOM | Distinct harder boards in pane at 15 s / 90 s (mean) |',
        '|---|---|---:|---:|---:|---:|');
      const groups=Map.groupBy(measured,r=>r.f+'/'+r.arm);
      for(const group of groups.values()){
        const n=group.length, mean=fn=>group.reduce((sum,r)=>sum+fn(r),0)/n;
        const hits=limit=>group.filter(r=>r.viewport.fourthMs!==null && r.viewport.fourthMs<=limit).length;
        lines.push('| '+[gameNames[group[0].game],configuration(group[0].arm),n,hits(15000)+' / '+hits(90000),
          (mean(r=>r.viewport.fourthMs??r.budget)/1000).toFixed(2)+' / '+(mean(r=>r.simultaneousEditorFourthMs??r.budget)/1000).toFixed(2),
          mean(r=>r.viewport.harderAt15).toFixed(1)+' / '+mean(r=>r.viewport.harder).toFixed(1)].join(' | ')+' |');
      }
      lines.push('','The layout checks occupied '+(measured.reduce((sum,r)=>sum+r.layoutMs,0)/measured.length).toFixed(1)+' ms per 90-second click on average. Each successful trial includes the four boards, their bounds and the pane clip in its receipt.','');
      for(const row of measured.filter(r=>r.snapshot)){
        const s=row.snapshot;
        if(s.file)lines.push('After Stop on '+gameNames[row.game]+', the paused app capture contained '+s.harder+' harder board previews fully inside the pane. An independent replay checked '+s.witness.length+' paths from that snapshot. ['+gameNames[row.game]+' app capture]('+path.relative(work,s.file).split(path.sep).join('/')+')','');
        else lines.push('The post-Stop app capture for '+gameNames[row.game]+' was unavailable. The recorder reported “'+s.error.split('\n')[0]+'”.','');
      }
    }
    lines.push('Each game uses its first authored study level and its highest-effort remaining starting level from the earlier calibration. Single-level games use two different seeds on the same board. The three intervals count first appearances of distinct harder cards. Windows CPU busy includes all logical processors and programs. GPU counters cover the whole RTX adapter. Samples are taken roughly every five seconds. The Electron main and renderer columns use process CPU counters at both ends of each click and exclude the external native helpers.','',
      '| Game | Configuration | Trials | New harder cards at 0–30 / 30–60 / 60–90 s | Samples | Mean CPU busy | Mean GPU busy | Mean GPU watts | Peak GPU °C | Mean main / renderer CPU seconds |',
      '|---|---|---:|---|---:|---:|---:|---:|---:|---:|');
    const groups=new Map();
    for(const row of rows){
      const key=row.f+'/'+row.arm;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(row);
    }
    for(const group of groups.values()){
      const samples=group.flatMap(r=>r.device?.samples||[]);
      const stat=(field,maximum=false)=>{
        const values=samples.map(s=>s[field]).filter(Number.isFinite);
        if(!values.length)return '—';
        const value=maximum?Math.max(...values):values.reduce((sum,n)=>sum+n,0)/values.length;
        return value.toFixed(1);
      };
      const intervals=[0,1,2].map(i=>group.reduce((n,r)=>n+r.thirds[i].newDistinctHarder,0)).join(' / ');
      const cpuTime=type=>{
        const values=group.map(r=>r.device?.electronCpuSeconds?.[type]).filter(Number.isFinite);
        return values.length?(values.reduce((sum,t)=>sum+t,0)/values.length).toFixed(1):'—';
      };
      lines.push('| '+[group[0].game,configuration(group[0].arm),group.length,intervals,samples.length,stat('cpuBusyPct'),stat('gpuBusyPct'),stat('powerW'),stat('temperatureC',true),cpuTime('Browser')+' / '+cpuTime('Tab')].join(' | ')+' |');
    }
    const failedSamples=rows.reduce((n,r)=>n+(r.device?.errors?.length||0),0);
    lines.push('','Windows device sampling recorded '+failedSamples+' failed reads across '+rows.length+' sustained clicks.','');
    lines.push('');
  }
  const cohorts=fs.readdirSync(dir).filter(n=>/^night-run-\d+-cohort\.json$/.test(n)).map(n=>read(path.join(dir,n)));
  const complete=cohorts.filter(c=>c.complete && c.planned===rows.length).at(-1);
  if(complete){
    const repetition=series?'--fresh-display '+series+' verification2':'--repeat-display verification2';
    lines.push('With the PowerShell study path and deadline set as below, this reproduces the completed arm rotation in a separate directory.','',
      '```powershell','node "$study/run-night.cjs" $until '+repetition+' --'+mode+' '+complete.arms.join(' '),'```','');
  }
  return lines;
}
function primaryCardResults(){
  const dir=path.join(work,'packaged-generate-holdout');
  if(!fs.existsSync(dir))return [];
  const arms=['cpu8','released8','releaseRepeat8','eightSeed8','wordEightSeed8'];
  const rows=fs.readdirSync(dir).filter(n=>/^\d+-\d+-\w+\.json$/.test(n)).map(n=>read(path.join(dir,n)));
  const groups=new Map();
  for(const row of rows){
    const key=row.f+'/'+row.round;
    if(!groups.has(key))groups.set(key,{});
    groups.get(key)[row.arm]=row;
  }
  const matched=[...groups.values()].filter(g=>arms.every(a=>g[a]));
  if(!matched.length)return [];
  const wait=r=>r.simultaneousEditorFourthMs??r.budget;
  const baseCount=new Set(matched.map(g=>g.cpu8.f+'/'+g.cpu8.index)).size;
  const lines=['## What appeared in the standalone app','',
    matched.length+' of 48 authored level and seed assignments have all five measurements in this comparison, covering '+baseCount+' authored starting levels. Each cell gives mean seconds until four structurally different harder cards appeared together / mean distinct harder cards shown during the 15-second click. A miss counts as 15 seconds. The Windows app window is hidden after loading. Timing ends when the card DOM changes. Stock CUDA combines two identical release runs for each seed. The two preview columns use independent GPU seeds and eight CPU producers. The last preview also uses one-word pattern matching.','',
    '| Game | Seeds | Released CPU-only | Stock CUDA | Eight CPU + seeds | With matcher | With matcher faster / slower than both stocks | With matcher higher / lower yield than both stocks |',
    '|---|---:|---:|---:|---:|---:|---:|---:|'];
  for(const name of Object.keys(gameNames)){
    const game=matched.filter(g=>g.cpu8.game===name);
    if(!game.length)continue;
    let faster=0,slower=0,higher=0,lower=0;
    for(const g of game){
      for(const arm of arms){
        assert(g[arm].passed && g[arm].budget===15000);
        for(const field of ['sha256','seed','index','threshold','f','round'])assert.equal(g[arm][field],g.released8[field]);
        assert.deepEqual(g[arm].hardware,g.released8.hardware);
      }
      const a=g.wordEightSeed8,b=g.released8,c=g.releaseRepeat8;
      faster+=Number(wait(a)<Math.min(wait(b),wait(c)));slower+=Number(wait(a)>Math.max(wait(b),wait(c)));
      higher+=Number(a.harder>Math.max(b.harder,c.harder));lower+=Number(a.harder<Math.min(b.harder,c.harder));
    }
    const format=selected=>{
      const samples=game.flatMap(g=>selected.map(a=>g[a]));
      const mean=get=>samples.reduce((n,r)=>n+get(r),0)/samples.length;
      return (mean(wait)/1000).toFixed(2)+' / '+mean(r=>r.harder).toFixed(1);
    };
    lines.push('| '+[gameNames[name],game.length,format(['cpu8']),format(['released8','releaseRepeat8']),format(['eightSeed8']),
      format(['wordEightSeed8']),faster+' / '+slower,higher+' / '+lower].join(' | ')+' |');
  }
  lines.push('','The two identical release runs also measure timing and yield variability on the same board and seed. Each preview change below is relative to that seed’s two-run stock average. Positive values mean earlier cards or more cards. Missed quartets use the full 15 seconds.','',
    '| Game | Median absolute stock time gap (ms) | Median time saved with all three changes (ms) | Median absolute stock card-count gap | Median extra harder cards with all three changes | Stock pairs reaching four in only one run |',
    '|---|---:|---:|---:|---:|---:|');
  for(const name of Object.keys(gameNames)){
    const game=matched.filter(g=>g.cpu8.game===name);
    if(!game.length)continue;
    const median=get=>{
      const sorted=game.map(g=>get(g.released8,g.releaseRepeat8,g.wordEightSeed8)).sort((a,b)=>a-b);
      return (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;
    };
    const discordant=game.filter(g=>(g.released8.simultaneousEditorFourthMs===null)!==(g.releaseRepeat8.simultaneousEditorFourthMs===null)).length;
    lines.push('| '+[gameNames[name],median((a,b)=>Math.abs(wait(a)-wait(b))).toFixed(0),
      median((a,b,c)=>(wait(a)+wait(b))/2-wait(c)).toFixed(0),median((a,b)=>Math.abs(a.harder-b.harder)).toFixed(1),
      median((a,b,c)=>c.harder-(a.harder+b.harder)/2).toFixed(1),discordant+' / '+game.length].join(' | ')+' |');
  }
  const winsBoth=matched.filter(({released8:a,releaseRepeat8:b,wordEightSeed8:c})=>
    wait(c)<Math.min(wait(a),wait(b)) && c.harder>Math.max(a.harder,b.harder)).length;
  const losesBoth=matched.filter(({released8:a,releaseRepeat8:b,wordEightSeed8:c})=>
    wait(c)>Math.max(wait(a),wait(b)) && c.harder<Math.min(a.harder,b.harder)).length;
  lines.push('','On '+winsBoth+' of '+matched.length+' matched assignments, the combined preview beat both stock runs on both four-card time and harder-card count. It fell below both stock runs on both measures on '+losesBoth+' assignments.');
  return [...lines,''];
}
function independentPackagedRuns(){
  const directory=path.join(work,'replications');
  if(!fs.existsSync(directory))return [];
  const lines=[];
  for(const item of fs.readdirSync(directory,{withFileTypes:true}).filter(e=>e.isDirectory())){
    for(const mode of ['pilot','holdout','steady','funnel']){
      const dir=path.join(directory,item.name,'packaged-generate-'+mode);
      if(!fs.existsSync(dir))continue;
      const first=fs.readdirSync(dir).find(n=>/^\d+-\d+-\w+\.json$/.test(n));
      if(first && read(path.join(dir,first)).seedSeries)lines.push(...packagedHoldout(item.name,mode));
    }
  }
  return lines;
}
function confirmedCardChoices(){
  const dir=path.join(work,'replications/finalCards1/packaged-generate-holdout');
  if(!fs.existsSync(dir))return [];
  const names=fs.readdirSync(dir);
  if(!names.filter(n=>/^night-run-\d+-cohort\.json$/.test(n)).some(n=>read(path.join(dir,n)).complete))return [];
  const arms=['released8','cpu8','wordEightSeed8','firstCards8','firstCardsMix8','rate8'];
  const rows=names.filter(n=>/^\d+-\d+-\w+\.json$/.test(n)).map(n=>read(path.join(dir,n)));
  assert.equal(rows.length,6*8*arms.length);
  const wait=r=>r.simultaneousEditorFourthMs??r.budget;
  const median=values=>{
    values.sort((a,b)=>a-b);
    return (values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2;
  };
  const lines=['## Independent six-game confirmation','',
    'These 288 fresh clicks use an independent seed family. Each result gives mean seconds to four harder choices together / mean distinct harder cards shown in 15 seconds. The stock and early-refresh columns share the same released generators. The combined backend uses independent GPU seeds, eight CPU producers and the one-word matcher. Its early-refresh version changes only the two display milestones. The rate-gated portfolio uses the separate native-throughput policy.','',
    '| Game | Stock CUDA | Released CPU-only | Combined backend | Stock with early refresh | Combined with early refresh | Rate-gated portfolio |',
    '|---|---:|---:|---:|---:|---:|---:|'];
  for(const name of Object.keys(gameNames)){
    const game=rows.filter(r=>r.game===name);
    const values=arms.map(arm=>{
      const rs=game.filter(r=>r.arm===arm);assert.equal(rs.length,8);
      return (rs.reduce((n,r)=>n+wait(r),0)/8000).toFixed(2)+' / '+(rs.reduce((n,r)=>n+r.harder,0)/8).toFixed(1);
    });
    lines.push('| '+[gameNames[name],...values].join(' | ')+' |');
  }
  lines.push('','| Candidate versus stock CUDA | Faster / slower to four | Median paired ms saved to four | Higher / lower 15-second yield | Median paired change in harder cards | Misses out of 48 |',
    '|---|---:|---:|---:|---:|---:|');
  for(const arm of arms.slice(1)){
    const pairs=rows.filter(r=>r.arm===arm).map(r=>[rows.find(s=>s.f===r.f && s.round===r.round && s.arm==='released8'),r]);
    const time=pairs.map(([stock,r])=>{assert.equal(stock.seed,r.seed);return wait(stock)-wait(r);});
    const yieldChange=pairs.map(([stock,r])=>r.harder-stock.harder);
    const counts=values=>values.filter(v=>v>0).length+' / '+values.filter(v=>v<0).length;
    lines.push('| '+[configuration(arm),counts(time),median(time).toFixed(0),counts(yieldChange),median(yieldChange).toFixed(1),
      pairs.filter(([,r])=>r.simultaneousEditorFourthMs===null).length].join(' | ')+' |');
  }
  const stockMisses=rows.filter(r=>r.arm==='released8' && r.simultaneousEditorFourthMs===null).length;
  lines.push('','Stock CUDA missed the simultaneous quartet on '+stockMisses+' of its 48 clicks. A miss contributes the full 15 seconds. The detailed matched comparisons include each game’s success count.','');
  lines.push('| Early refresh on the same backend | Faster / slower to first harder card | Median ms saved to first | Faster / slower to four together | Median ms saved to four | Median change in harder cards |',
    '|---|---:|---:|---:|---:|---:|');
  for(const [base,early] of [['released8','firstCards8'],['wordEightSeed8','firstCardsMix8']]){
    const groups=rows.filter(r=>r.arm===base).map(r=>[r,rows.find(s=>s.f===r.f && s.round===r.round && s.arm===early)]);
    const first=groups.map(([a,b])=>(a.firstDisplayedHarderMs??a.budget)-(b.firstDisplayedHarderMs??b.budget));
    const fourth=groups.map(([a,b])=>wait(a)-wait(b));
    const counts=values=>values.filter(x=>x>0).length+' / '+values.filter(x=>x<0).length;
    lines.push('| '+[configuration(base),counts(first),median(first).toFixed(0),counts(fourth),median(fourth).toFixed(0),
      median(groups.map(([a,b])=>b.harder-a.harder)).toFixed(1)].join(' | ')+' |');
  }
  lines.push('');
  return lines;
}
function earlyPortfolioSignal(){
  const groups=matchedAssignments('allocationHoldout',['cpu8','eight8']);
  if(!groups.length)return [];
  const lines=['## What happened to the eight native producers when CUDA was added?','',
    'Both arms used eight native producers. Each game had eight matched 24-second assignments. Native requests are calls issued by CPU producers. Native request latency is measured around the worker request and response, excluding grid conversion and the subsequent original-engine validation. The mean is summed worker time divided by completed operations. Request mixtures can change during generation. The scorer column counts separate native operations completed for GPU candidates.','',
    '| Game | Native requests, CPU → hybrid | Native round trip in ms, CPU → hybrid | Additional scorer completions | Different harder boards before ranking, CPU → hybrid |',
    '|---|---:|---:|---:|---:|'];
  for(const name of Object.keys(gameNames)){
    const game=groups.filter(g=>g.cpu8.game===name);
    if(!game.length)continue;
    const sum=(arm,fn)=>game.reduce((n,g)=>n+fn(g[arm]),0);
    const sides=fn=>['cpu8','eight8'].map(fn).join(' → ');
    const requests=sides(arm=>csv(sum(arm,r=>r.timing.controller.cpu_assessments)));
    const latency=sides(arm=>(sum(arm,r=>r.timing.native.native_ms)/sum(arm,r=>r.timing.native.completed)).toFixed(2));
    lines.push('| '+[gameNames[name],requests,latency,csv(sum('eight8',r=>r.timing.scorer.completed)),
      sides(arm=>csv(sum(arm,r=>r.harder)))].join(' | ')+' |');
  }
  lines.push('','## Can early discoveries identify the better portfolio?','',
    'This retrospective check uses the two controls that both had eight native producers. At each observation time, the hybrid’s own early arrivals predict CPU-only if CPU workers first supplied at least eight different harder boards per elapsed second and at least eight times as many as the GPU. Otherwise the prediction is hybrid. The observed winner is whichever continuously running control produced more additional distinct harder boards after the observation, through second 24. This compares predictions with observed controls. A real switch changes the search trajectory and was tested separately in the allocation preview.','',
    '| Game | Seeds | Better remaining yield predicted / tied at 1 s | Predicted / tied at 2 s | Predicted / tied at 5 s |',
    '|---|---:|---:|---:|---:|');
  for(const name of Object.keys(gameNames)){
    const game=groups.filter(g=>g.cpu8.game===name);
    if(!game.length)continue;
    const cells=[gameNames[name],game.length];
    for(const seconds of [1,2,5]){
      let correct=0,ties=0;
      for(const {cpu8:cpu,eight8:hybrid} of game){
        const signal=hybrid.harderTimeline.find(r=>r.ms===seconds*1000);
        const chooseCpu=signal.cpu>=8*seconds && signal.cpu>=8*Math.max(1,signal.gpu);
        const cpuLater=cpu.harder-cpu.earlyYield[seconds],hybridLater=hybrid.harder-hybrid.earlyYield[seconds];
        correct+=Number(chooseCpu?cpuLater>hybridLater:hybridLater>cpuLater);
        ties+=Number(cpuLater===hybridLater);
      }
      cells.push(correct+' / '+ties);
    }
    lines.push('| '+cells.join(' | ')+' |');
  }
  return [...lines,''];
}
function learnedChoiceTable(){
  const analysis=require('./portfolio-predictions.cjs').evaluate();
  if(!analysis)return [];
  const lines=['## Can observations select the faster configuration on fresh seeds?','',
    'Choices were written before the independent six-game cohort completed. The two options were the released CPU-only and released CUDA configurations. The training target was time to four harder cards together, capped at 15 seconds. The familiar-board choice used earlier matched clicks on the identical authored source, board and transforms, averaging both released CUDA controls. The unfamiliar-game rule could use grid area or starting effort. Each held-out game was excluded from its own training, and each side of a threshold had to include at least two other games. Every selected configuration actually ran on the independent seed. These offline estimates exclude the cost of collecting earlier observations.','',
    '| Game | Seeds | Always CUDA | Always CPU | Unfamiliar-game rule | Previously measured board | CPU selections, unfamiliar / measured |',
    '|---|---:|---:|---:|---:|---:|---:|'];
  const games=read(path.join(work,'authored-holdout','manifest.json'));
  const result=r=>(r.ms/1000).toFixed(2)+' / '+r.yield.toFixed(1);
  for(const g of analysis.groups)lines.push('| '+[g.f==='all'?'All six games':gameNames[games[g.f].file],g.assignments,
    result(g.hybrid),result(g.cpu),result(g.unseen),result(g.known),g.unseen.cpu+' / '+g.known.cpu].join(' | ')+' |');
  lines.push('','Cells give mean seconds to four / distinct harder boards shown in 15 seconds. The [frozen choices](portfolio-choice-predictions.json) include each five-game training set and its selected threshold.','');
  const all=analysis.groups[0];
  lines.push('Choosing the faster control after observing both fresh outcomes would give '+(all.hindsightMs/1000).toFixed(2)+' s. On '+all.nonTies+
    ' non-tied seeds, earlier measurements of the same board selected the faster control '+all.known.fasterChoices+' times. The rule trained on other games did so '+
    all.unseen.fasterChoices+' times. Their mean extra waits compared with that hindsight bound were '+all.known.meanRegretMs.toFixed(0)+' and '+all.unseen.meanRegretMs.toFixed(0)+' ms.','');
  return lines;
}
function forwardSearchTable(cap=256){
  const dir=path.join(work,cap===256?'fixed-forward-bfs':'fixed-forward-bfs-'+cap);
  if(!fs.existsSync(dir))return [];
  const rows=fs.readdirSync(dir).filter(n=>/^game\d+\.json$/.test(n)).map(n=>read(path.join(dir,n)));
  if(!rows.length)return [];
  const lines=['## Matched forward breadth-first search at '+cap+' expansions','',
    'These independent boards came from saved, validated Generate suggestions on the same first authored level of each game. All six modes search exactly the same boards under the same compiled game, deterministic breadth-first search and a limit of '+cap+' expansions per board. Both caps fit the device’s 4,096 states even with five newly discovered successors per expansion. Setup is warm, and CPU and GPU both include their per-board input conversion and service transport. Verification runs after timing. Each column gives median milliseconds for the whole board set across six rotated observations. The two split modes divide independent boards equally between CPU and GPU and swap each board’s assignment every round. They wait for all boards in each group to finish.','',
    '| Game | Boards | CPU 1 | CPU 8 | GPU 1 | GPU 8 | 4 CPU + 4 GPU | 8 CPU + 8 GPU | Status or expansion discrepancies | Original-engine solution replays |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|'];
  for(const r of rows){
    if(r.unsupported){lines.push('| '+gameNames[r.game]+' | — | — | — | — | — | — | — | Unsupported by the device compiler | — |');continue;}
    const med=(device,width)=>{
      const values=r.trials.filter(t=>t.device===device && t.width===width).map(t=>t.ms).sort((a,b)=>a-b);
      assert.equal(values.length,r.rounds);
      return ((values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2).toFixed(1);
    };
    lines.push('| '+[gameNames[r.game],r.boards.length,med('cpu',1),med('cpu',8),med('gpu',1),med('gpu',8),med('split',8),med('split',16),
      r.mismatches.length,r.validation.checked].join(' | ')+' |');
  }
  lines.push('','Per-board status, expansion count and solution length are checked against the first native width-one result. The GPU search must return hardware receipts with zero CPU expansions and zero CPU fallback. A timing result with a discrepancy does not establish equal work. These are service timings for one forward search stage. The Generate-button comparisons include transformations, scoring, validation and card ranking.','');
  lines.push('From this checkout, these two commands collect the board set and run the fixed-work comparison. The examples below use the study directory and deadline variables from the reproduction section.','',
    '```powershell','node "$study/run-night.cjs" $until --fresh-display pathFlow1 pathFlow1 --funnel released8 cpu8 eight8 wordEightSeed8',
    'node "$study/run-night.cjs" $until --repeat-fixed forwardVerify1 '+cap,'```','');
  return lines;
}
function portfolioQueueTable(repeat){
  if(repeat)assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(repeat));
  const base=repeat?path.join(work,'replications',repeat):work;
  const rows=[];
  for(const cap of [256,768]){
    const dir=path.join(base,'forward-portfolio-queue'+(cap===256?'':'-'+cap));
    if(!fs.existsSync(path.join(dir,'DONE.json')))return [];
    for(let f=0;f<6;f++)rows.push({cap,r:read(path.join(dir,'game'+f+'.json'))});
  }
  const lines=['## Optional GPU work alongside an unrestricted CPU queue','',
    'Eight native workers continuously take the next unfinished board in both arms. In the assisted arm the GPU also starts up to eight boards from the back of the queue. A native worker can still take any of those boards. The first valid answer wins and a CPU win cancels a GPU copy. Each pair uses the same 16 boards in the same order. Six rotations alternate which arm runs first. Ready time ends at the last answer. Drain time includes outstanding CPU work and cancellation acknowledgements. All latencies below are medians in milliseconds.','',
    '| Game | Expansion cap | CPU ready | Assisted ready | Assisted drain | Assisted faster / six | GPU-first / boards | Cancelled GPU queries | Replayed paths |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|'];
  const unsupported=new Set();
  for(const {cap,r} of rows){
    if(r.unsupported){unsupported.add(gameNames[r.game]+' ('+r.unsupported+')');continue;}
    assert(!r.mismatches.length && !r.validation.invalid && r.trials.length===2*r.rounds);
    const cpu=r.trials.filter(t=>!t.assist),hybrid=r.trials.filter(t=>t.assist);
    const median=(arms,field)=>{
      const values=arms.map(t=>t[field]).sort((a,b)=>a-b);
      return ((values[2]+values[3])/2).toFixed(1);
    };
    const faster=hybrid.filter(t=>t.readyMs<cpu.find(s=>s.round===t.round).readyMs).length;
    const totals=field=>hybrid.reduce((n,t)=>n+t[field],0);
    lines.push('| '+[gameNames[r.game],cap,median(cpu,'readyMs'),median(hybrid,'readyMs'),median(hybrid,'drainMs'),
      faster+' / '+r.rounds,totals('gpuWins')+' / '+(r.boards.length*r.rounds),totals('cancellations'),r.validation.checked].join(' | ')+' |');
  }
  lines.push('','All completed native and GPU answers, including losing copies, matched the saved single-worker status, expansion count and solution length for the same board. Every completed solution was independently replayed after timing. The paired study omitted '+[...unsupported].join(' and ')+' because the shipped exact GPU compiler declined those rules. Both games participated in the ordinary Generate comparisons.','',
    'To measure the same inputs again under the exclusive supervisor, run `node "$study/run-night.cjs" $until --repeat-queue portfolioVerify1`. Then use `node "$study/windows-report.cjs" --queue portfolioVerify1` for the new tables.','');
  const wide=path.join(base,'forward-portfolio-48');
  if(fs.existsSync(path.join(wide,'DONE.json'))){
    lines.push('### Filling all 32 exact GPU query slots','',
      'The larger cohort uses 48 distinct previously validated boards per game, 768 expansions per board, and all 32 query slots exposed by the shipped exact scoring wrapper. Six rotated trials compare the continuously refilling CPU queue, the continuously refilling GPU queue and both together. In the combined arm the CPU scans from the front and the GPU from the back. Either may finish any board. A separate single-worker native pass supplied the reference for all 48. Service statistics were sampled outside the timed interval.','',
      '| Game | Solved within cap / 48 | CPU 8 ready ms | GPU 32 ready ms | Both ready / drained ms | Both faster / six | GPU first in both / 288 | Native service peak active GPU queries | Replayed paths |',
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|');
    for(let f=0;f<6;f++){
      const r=read(path.join(wide,'game'+f+'.json'));if(r.unsupported)continue;
      assert(!r.mismatches.length && !r.validation.invalid && r.boards.length===48 && r.trials.length===18);
      const arms=Map.groupBy(r.trials,t=>t.mode);
      const med=(mode,field='readyMs')=>{
        const values=arms.get(mode).map(t=>t[field]).sort((a,b)=>a-b);
        return ((values[2]+values[3])/2).toFixed(1);
      };
      const both=arms.get('assist32'),wins=both.filter(t=>t.readyMs<arms.get('cpu8').find(s=>s.round===t.round).readyMs).length;
      const peak=Math.max(...r.trials.map(t=>t.service.peakActive??0));
      lines.push('| '+[gameNames[r.game],r.wideReference.filter(([status])=>status==='solved').length+' / 48',med('cpu8'),med('gpu32'),med('assist32')+' / '+med('assist32','drainMs'),
        wins+' / 6',both.reduce((n,t)=>n+t.gpuWins,0)+' / 288',peak,r.validation.checked].join(' | ')+' |');
    }
    lines.push('');
  }
  return lines;
}
function writeReport() {
  const runs=fs.readdirSync(work).filter(n=>/^night-run-\d+\.json$/.test(n)).map(n=>({file:n,data:read(path.join(work,n))}))
    .filter(({data:r})=>Date.parse(r.started)>=start && Date.parse(r.started)<end && r.hardware?.hostname==='DESKTOP-JGRH0EH')
    .sort((a,b)=>a.data.started.localeCompare(b.data.started));
  if(!runs.length) return;
  const h=runs[0].data.hardware;
  const audits=fs.readdirSync(work).filter(n=>/^windows-release-audit-\d{8}T\d+Z\.json$/.test(n)).sort();
  const lines=['# Ordinary Generate in standalone MIS95 on Windows','',
    'Study window '+berlin(start)+' to '+berlin(end)+' Berlin. Measurements updated '+berlin(Date.now())+'.','',
    [h.hostname,h.os,h.cpu,h.gpu,'NVIDIA driver '+h.driver].join(' · '),'',
    'The released control executable is `'+path.join(product,'release/mis/win-unpacked/mis95.exe')+'`. The study checkout is `'+root+'`. Packaged trials use a separate user profile for each Generate measurement.','',
    ...confirmedCardChoices(),...require('./sustained-results.cjs').sustainedTable(gameNames,configuration),
    ...require('./candidate-search-report.cjs').table(gameNames),...learnedChoiceTable(),...primaryCardResults(),
    '## What has been measured','',
    '| Comparison | Passed cells | Distinct board/solution pairs checked, summed over cells |',
    '|---|---:|---:|'];
  const phases = {dispatch:'Initial GPU and CPU worker counts',dispatchRepeat:'GPU count on a new seed',dispatchFactorial:'Seven and eight CPU producers crossed with zero, 32 and 512 GPU streams',
    seedHoldout:'CPU, released CUDA and earlier seed preview',presets:'Isolated seed and Auto preset controls',
    shareScreen:'GPU pacing, eight CPU producers, independent seeds and release controls',
    transportScreen:'Buffered native transport and rebuilt control',matchScreen:'Single-cell mask matching and per-base allocation',
    proofScreen:'Native original-game validation reuse and mask scanning',probeScreen:'GPU pause and recheck on two fixed boards',allocationHoldout:'CPU/GPU allocation, seed and matcher variants with repeated stock control',hostProfile:'Coordinator CPU sampling',
    cacheProfile:'Assessment and validation reuse observation',scoreScreen:'Sharing validated four-lane scores between replicas',
    rampScreen:'Quarter-second GPU startup limit with and without later pacing',persistenceScreen:'Two successive CPU-dominant windows before pausing CUDA',
    anchorScreen:'Reusing matches before the first change to the authored board',termScreen:'Single-object predicate against full pattern scanning and two releases',
    renewalScreen:'GPU pauses renewed only while the CPU supplies fresh harder boards',
    rateScreen:'Requiring 64 native assessment requests per second before reducing GPU work',
    combinationScreen:'GPU seed assignment, seven/eight producers and released/word pattern matching crossed'};
  let independentReplays=0;
  for(const [phase,label] of Object.entries(phases)){
    const rows=cells(phase).filter(r=>r.passed);
    for(const row of rows.filter(r=>r.releaseValidation)){
      assert.equal(row.releaseValidation.checked,row.replayed);
      assert(row.releaseValidation.cacheHits===0 && row.releaseValidation.invalid===0);
      independentReplays+=row.releaseValidation.checked;
    }
    if(rows.length)lines.push('| '+[label,rows.length,csv(rows.reduce((n,r)=>n+r.replayed,0))].join(' | ')+' |');
  }
  lines.push('','The input is one authored level with its ordinary transform and eight renderer workers. Timing begins at Generate after the backend services are warm. In the matched backend trials the packaged renderer and preload run against the desktop backend in process. Candidate arrival is counted before display ranking. Every distinct board and solution pair receives an original-game validity check. The earlier cohorts used the original validator with its normal cache. The follow-up cohorts recorded '+csv(independentReplays)+' actual replays in a separate worker loaded from the shipped release with that cache disabled. The Generate-button trials also use a separate uncached shipped worker.','',
    'A harder board exceeds its starting level’s assessed effort. The higher threshold is a second, fixed target from calibration. Two options must differ by at least two tiles or 2% of the grid, whichever is larger. The allocation holdout and early screens use the first four accepted in arrival order, which can overstate the earliest possible time. Later paired screens search for the first mutually separated quartet when all arms have that measurement. Each missed fourth contributes the full observation window to the mean. A win is one paired run with a strictly better value.','',
    '## Decisions to date','',
    'The fixed 32-stream cap failed its repeat. On Sokoban Basic, 32 versus 512 streams gave 111 versus 29 harder boards on the first seed, then 87 versus 100. On Dungeon Janitor the two pairs were 11 versus 27 and 9 versus 35. Keep the release cap as the comparison for adaptive allocation.','',
    'The previous independent-seed build contains eight additional resource-file differences compared with the isolated seed preview. The independent-seed results below use the isolated change against the release. Earlier-preview measurements provide context for the CPU and CUDA controls.','');
  if(fs.existsSync(path.join(work,'editor-transportScreen/DONE.json')))
    lines.push('Buffered native requests reduced fixed-work validation time on all six authored fixtures. With CUDA active, the buffered helper produced fewer harder boards than the unmodified rebuilt helper on all four short assignments. Keep the existing transport for ordinary Generate.','');
  if(fs.existsSync(path.join(work,'editor-proofScreen/DONE.json')))
    lines.push('Reject the native replay cache as a default optimization. It avoided repeated checks, but on the two fresh GPU seeds Sokoban Basic yield fell from 390 to 203 harder boards, and Dungeon Janitor from 86 to 65. The separate pattern matcher preserved authored transformations and improved fixed-work speed across all six games.','');
  if(fs.existsSync(path.join(work,'editor-allocationHoldout/DONE.json'))){
    lines.push('The 384-cell backend holdout supports different allocations by game. Across eight 24-second Sokoban Basic assignments, released CPU-only generated 18,307 distinct harder boards. Stock CUDA generated 5,774 and 5,985 in its two observations. CPU-only won on all eight seeds. On Dungeon Janitor, CUDA won on every seed, producing 378 and 334 harder boards versus 59 for CPU-only. Its average time to four was 0.24 seconds versus 1.17 seconds.','',
      'The one-word matcher beat both stock CUDA yields on all eight Sokoban Basic seeds. A ten-second GPU pause also helped Sokoban Basic, producing 10,956 boards, but reduced NotSnake yield to 477 versus 626 and 556. Keep the pause experimental.','');
    lines.push('With eight native producers on both sides, adding CUDA changed eight-click backend yield from 18,307 to 5,833 on Sokoban Basic and from 59 to 452 on Dungeon Janitor. Both configurations use the same authored transform and scoring criteria. The hybrid also schedules GPU discoveries on the host and sends successful discoveries to native difficulty scorers. The dedicated board-identity and fixed-work comparisons below test where those additional costs and discoveries matter.','');
  }else if(fs.existsSync(path.join(work,'editor-probeScreen/DONE.json')))
    lines.push('Advance the ten-second GPU pause to the six-game holdout. After CPU workers supplied at least eight distinct harder boards and outnumbered GPU discoveries by at least eight to one in a one-second observation, the preview paused new GPU work for that level. In two 15-second Sokoban Basic runs it yielded 2,363 harder boards against 361 and 492 from the two identical stock runs. On Dungeon Janitor the pause never triggered. The preview yielded 67 boards against 76 and 52 from stock.','');
  const studies=[
    ['Released CPU-only · eight producers against seven','dispatch','cpu8','cpu7'],
    ['CPU worker-count repeat · eight against seven without CUDA','dispatchFactorial','cpu8','cpu7'],
    ['CPU worker counts with 32 GPU streams · eight against seven','dispatchFactorial','gpu32Cpu8','gpu32'],
    ['CPU worker counts with 512 GPU streams · eight against seven','dispatchFactorial','gpuCpu8','released8'],
    ['Released CPU-only against released CUDA','seedHoldout','cpu8','released8'],
    ['Independent GPU seeds against released CUDA','presets','seedControl8','released8'],
    ['Staggered Auto presets against released CUDA','presets','presets8','released8'],
    ['Independent seeds and staggered presets against released CUDA','presets','seedPresets8','released8'],
    ['GPU pacing against released CUDA','shareScreen','share8','released8'],
    ['Eight CPU producers with CUDA against released CUDA','shareScreen','gpuCpu8','released8'],
    ['Independent GPU seeds on new seeds with the same base','shareScreen','seedControl8','released8'],
    ['Buffered native transport against released CUDA','transportScreen','buffered8','released8'],
    ['Buffered against rebuilt unmodified helper with CUDA','transportScreen','buffered8','transportControl8'],
    ['Buffered native transport against released CPU-only','transportScreen','bufferedCpu8','cpu8'],
    ['Single-cell mask matching against released CUDA','matchScreen','mask8','released8'],
    ['Single-cell mask matching against released CPU-only','matchScreen','maskCpu8','cpu8'],
    ['GPU pacing shared across one level’s workers','matchScreen','baseShare8','released8'],
    ['Native proof reuse against released CUDA','proofScreen','verified8','released8'],
    ['Native proof reuse against released CPU-only','proofScreen','verifiedCpu8','cpu8'],
    ['One-word pattern scanning against released CUDA','proofScreen','word8','released8'],
    ['One-word pattern scanning against released CPU-only','proofScreen','wordCpu8','cpu8'],
    ['Ten-second GPU pauses against released CUDA','probeScreen','probe8','released8'],
    ['Reuse of completed four-lane scores against released CUDA','scoreScreen','fullScore8','released8'],
    ['GPU startup ramp against released CUDA','rampScreen','ramp8','released8'],
    ['GPU startup ramp with later pacing against later pacing alone','rampScreen','probeRamp8','probe8'],
    ['Two CPU-dominant windows against a single window','persistenceScreen','confirmed8','probe8'],
    ['Two CPU-dominant windows against released CUDA','persistenceScreen','confirmed8','released8'],
    ['Renewable pauses against sustained two-window confirmation','renewalScreen','renew8','confirmed8'],
    ['Renewable pauses against released CUDA','renewalScreen','renew8','released8'],
    ['Native-rate gate against the same pause without a rate gate','rateScreen','rate8','renew8'],
    ['Native-rate gate against released CUDA','rateScreen','rate8','released8'],
    ['Reuse of starting-board matches against released CUDA','anchorScreen','anchors8','released8'],
    ['Reuse of starting-board matches against released CPU-only','anchorScreen','anchorsCpu8','cpu8'],
    ['Single-object predicate against released CUDA','termScreen','term8','released8'],
    ['Single-object predicate against one-word pattern scanning','termScreen','term8','word8'],
    ['Matched holdout · repeated identical release against itself','allocationHoldout','releaseRepeat8','released8'],
    ['Matched holdout · CUDA against CPU-only with eight native producers in both runs','allocationHoldout','eight8','cpu8'],
    ['Matched holdout · one-word pattern scanning against released CPU-only','allocationHoldout','wordCpu8','cpu8'],
  ];
  lines.push(...packagedHoldout(),...packagedHoldout(undefined,'steady'),...independentPackagedRuns(),...forwardSearchTable(),...forwardSearchTable(768),...portfolioQueueTable(),...earlyPortfolioSignal(),...allocationOverview(),...independentSeedOverlap(),...workerCounts(),...combinationTable(),...packagedMainProfiles());
  const scoreControls=repeatedControlTable('scoreScreen','fullScore8');
  if(scoreControls.length)lines.push('## Reusing four-lane scores against both stock controls','',...scoreControls,'');
  const termControls=repeatedControlTable('termScreen','term8');
  if(termControls.length)lines.push('## Single-object predicates against both stock controls','',...termControls,'');
  const renewalControls=repeatedControlTable('renewalScreen','renew8');
  if(renewalControls.length){
    lines.push('## Renewing the GPU pause while the CPU produces fresh harder boards','',...renewalControls,'',
      'A one-second CPU-dominant window can start a pause. Each additional second requires eight harder CPU boards absent from the previous window. CUDA resumes on a quiet window or after ten seconds. The GPU gets a timed wake even when neither producer delivers a candidate.','',
      '| Game | Seeds | Pauses started | One-second renewals | Early GPU resumes | Full ten-second pauses |','|---|---:|---:|---:|---:|---:|');
    const observations=cells('renewalScreen').filter(r=>r.passed && r.arm==='renew8');
    for(const name of new Set(observations.map(r=>r.game))){
      const rows=observations.filter(r=>r.game===name);
      lines.push('| '+[name,rows.length,...['reductions','renewals','earlyResumes','fullPauses'].map(key=>rows.reduce((n,r)=>n+r.pacing[0][key],0))].join(' | ')+' |');
    }
    lines.push('');
  }
  const rateControls=repeatedControlTable('rateScreen','rate8');
  if(rateControls.length){
    lines.push('## Keeping GPU work active on levels with expensive CPU assessments','',
      'On the earlier eight-seed holdout, native workers completed 702–756 requests per second on the first Sokoban Basic level, 11–22 on NotSnake and 19–28 on Dungeon Janitor under stock CUDA. That motivated an exploratory threshold of 64 native requests per second summed across the workers on the same level. These fresh seeds compare the otherwise identical renewable pause with and without that threshold. The threshold applies when starting and renewing a pause.','',
      ...rateControls,'','| Game | Seeds | Windows reaching 64 native requests/s | Productive CPU windows below 64/s | Pauses started | Renewals |',
      '|---|---:|---:|---:|---:|---:|');
    const observations=cells('rateScreen').filter(r=>r.passed && r.arm==='rate8');
    for(const game of new Set(observations.map(r=>r.game))){
      const rows=observations.filter(r=>r.game===game);
      lines.push('| '+[gameNames[game],rows.length,...['fastWindows','lowRateWindows','reductions','renewals'].map(k=>rows.reduce((n,r)=>n+r.pacing[0][k],0))].join(' | ')+' |');
    }
    lines.push('');
  }
  for(const [title,phase,a,b] of studies){
    const table=markdown(phase,a,b);
    if(table.length)lines.push('## '+title,'',...table,'');
  }
  for(const [arm,title] of [['probe8','ten-second GPU pauses with a fresh observation between pauses'],['seedControl8','isolated independent seeds'],
      ['eight8','eighth native producer with CUDA'],['cpu8','CPU-only against CUDA'],['word8','one-word pattern scanning with CUDA'],
      ['wordCpu8','one-word pattern scanning, CPU-only against released CUDA']]){
    const table=repeatedControlTable('allocationHoldout',arm);
    if(table.length)lines.push('## Six-game holdout · '+title,'',
      'Both stock runs use identical released code. Each assignment matches all eight renderer seeds, authored base, difficulty threshold and time budget. The above/below counts show how often the candidate lies beyond both stock observations. Paired percentage change uses the mean stock yield on each seed. The stock gap is the absolute difference between the two stock runs divided by their mean. Both medians omit seeds with zero stock yield.','',...table,'');
  }
  const display=path.join(work,'packaged-generate');
  if(fs.existsSync(display)){
    const views=fs.readdirSync(display).filter(n=>/^\d+-\d+-\w+\.json$/.test(n)).map(n=>read(path.join(display,n)));
    if(views.length){
      lines.push('## Suggestions shown by packaged MIS95','',
        'Each 10-second run launches the Windows executable with a fresh workspace profile, selects the authored level, and presses its actual Generate button. A DOM observer records the first appearance of each solved suggestion. The native window is hidden after loading. Timings end at the card’s DOM update. The observer retains the displayed path for independent original-engine replay after MIS95 closes.','',
        '| Game | Round | Configuration | Distinct displayed | Harder displayed | Seconds to four different harder cards | Replayed |','|---|---:|---|---:|---:|---:|---:|');
      for(const row of views){
        assert(row.passed && row.assignedSeed===row.seed && row.replayed===row.displayed);
        const peer=views.find(r=>r.f===row.f && r.round===row.round && r.arm==='released8');
        if(peer)for(const k of ['seed','threshold','index','budget','sha256'])assert.equal(peer[k],row[k]);
        const seconds=((row.variety.fourth??row.budget)/1000).toFixed(2)+(row.variety.fourth===null?' (miss)':'');
        lines.push('| '+[row.game,row.round+1,row.arm,row.displayed,row.harder,seconds,row.replayed].join(' | ')+' |');
      }
      lines.push('');
    }
  }
  const telemetry=cells('presets').filter(r=>r.arm==='released8' && r.t===0 && r.timing);
  if(telemetry.length){
    lines.push('## Where the released GPU configuration spends time','',
      'First 12-second run per authored game. The queue number averages completed queue waits at scorer admission. Validation share uses accumulated native-scorer execution and validation time across workers. The last two columns credit the first producer of each distinct harder board.','',
      '| Game | Mean wait before scoring | Scorer time in validation | CPU first | GPU first |','|---|---:|---:|---:|---:|');
    for(const r of telemetry){
      const {admission,scorer}=r.timing;
      lines.push('| '+[r.game,admission.started?(admission.queue_ms/admission.started).toFixed(0)+' ms':'—',
        (100*scorer.validation_ms/(scorer.native_ms+scorer.validation_ms)).toFixed(0)+'%',r.harderByRole.cpu,r.harderByRole.gpu].join(' | ')+' |');
    }
    lines.push('');
  }
  const reuse=cells('cacheProfile').filter(r=>r.passed && r.validationSnapshot);
  if(reuse.length){
    lines.push('## Repeated solver work','',
      'These dedicated six-second observations executed every request. A validation repeat means that the exact original grid and action sequence had already passed in the same game and were still retained by the bounded observer. A repeated assessment also requires matching options, a completed refined score, and a different worker owner. The CPU profile column comes from a separate run of the released coordinator with one-millisecond sampling.','',
      '| Game | Cross-owner assessment repeats | Repeated native producer validations | Repeated GPU scorer validations | Coordinator samples in applyRandomMatch |','|---|---:|---:|---:|---:|');
    const profiles=cells('hostProfile');
    for(const r of reuse){
      const {native,scorer}=r.validationSnapshot.byPool;
      const a=r.assessmentSnapshot;
      const p=profiles.find(n=>n.f===r.f && n.arm==='released8')?.coordinatorProfile?.top.find(s=>s.frame.includes(' applyRandomMatch '));
      lines.push('| '+[r.game,a.crossOwnerHits+'/'+a.requests,native.hits+'/'+native.calls,scorer.hits+'/'+scorer.calls,p?p.percent.toFixed(1)+'%':'—'].join(' | ')+' |');
    }
    const ticks={total:0,bit:0,terms:0,geometry:0};
    const stockProfiles=profiles.filter(r=>r.arm==='released8' && fs.existsSync(r.coordinatorProfile.file));
    for(const row of stockProfiles){
      for(const node of read(row.coordinatorProfile.file).nodes){
        if(node.callFrame.functionName!=='applyRandomMatch' || !node.callFrame.url.endsWith('/mis_core.js'))continue;
        for(const {line,ticks:count} of node.positionTicks||[]){
          ticks.total+=count;
          if(line===93)ticks.bit+=count;
          if(line>=640 && line<=652)ticks.terms+=count;
          if(line>=655 && line<=677)ticks.geometry+=count;
        }
      }
    }
    if(ticks.total)lines.push('','Across '+stockProfiles.length+' released coordinator profiles, V8 attributed '+csv(ticks.total)+
      ' source-line ticks to applyRandomMatch and its inlined work. Of those, '+csv(ticks.bit)+' fell on the object-bit lookup, '+
      csv(ticks.terms)+' on the term and cell tests, and '+csv(ticks.geometry)+' on pattern geometry and tile enumeration. These are sample counts. The single-object trial changes only the test for a term that contains exactly one object ID.');
    lines.push('');
  }
  const restartNames=fs.readdirSync(work).filter(n=>/^restart-mis95-.*\.json$/.test(n) && !n.endsWith('-active-pause.json'));
  for(const [filename,title] of [['matcher-contract.json','Single-cell mask matching'],['word-scan-contract.json','One-word pattern scanning'],['base-anchor-contract.json','Starting-board pattern matches'],['single-object-contract.json','Single-object term test']]){
    const file=path.join(work,filename);
    if(!fs.existsSync(file))continue;
    const contract=read(file);
    assert(contract.passed);
    const cases=contract.rows.reduce((sum,r)=>sum+r.cases,0);
    lines.push('## Transform equivalence · '+title,'',
      csv(contract.patterns)+' pattern comparisons matched in tile order. Across '+csv(cases)+' generated authored-game cases, the resulting board and the next random draw matched the release. The timings below sum four batches per preset, each covering the same 96 seeds with empty, partial and full frozen masks.','',
      '| Game | Transform cases | Released milliseconds | Preview milliseconds |','|---|---:|---:|---:|');
    for(const r of contract.rows){
      const batches=r.presets.flatMap(p=>p.batches);
      const ms=arm=>Math.round(batches.filter(b=>b.arm===arm).reduce((s,b)=>s+b.ms,0));
      lines.push('| '+[r.game,r.cases,ms('released'),ms('masks')].join(' | ')+' |');
    }
    lines.push('');
  }
  const activePause=path.join(work,'restart-mis95-gpu-probe-active-pause.json');
  if(fs.existsSync(activePause)){
    const receipt=read(activePause);
    assert(receipt.passed);
    const [stopped,restarted]=receipt.rows[0].rounds;
    assert(stopped.pauseRemainingMs>0 && restarted.gpuAttempts>stopped.gpuAttempts);
    lines.push('The ten-second pause preview also stopped with '+(stopped.pauseRemainingMs/1000).toFixed(2)+
      ' seconds left in an active pause. The prior revision ceased emitting candidates. Restart created fresh pacing state and admitted new GPU requests.','');
  }
  lines.push('## Run a study preview','',
    'These Windows previews use separate workspace profiles. From the checkout, run the launcher with an explicit mode. The patches target the standalone MIS95 product source.','',
    '| Trial | Launcher mode | Source patch |','|---|---|---|');
  for(const [label,mode,file] of [
    ['Ten-second GPU pause','GpuProbe','mis95-gpu-probe.patch'],
    ['Eight native producers with CUDA','EightProducers','mis95-eight-producers.patch'],
    ['Quarter-second startup limit and ten-second GPU pause','StartupGpuProbe','mis95-probe-ramp.patch'],
    ['Eight CPU producers and independent GPU seeds','EightIndependent','mis95-eight-independent.patch'],
    ['One-word matcher, eight CPU producers and independent GPU seeds','WordEightIndependent','mis95-word-eight-independent.patch'],
    ['General bitmask matcher','WordScan','mis95-word-scan.patch'],
    ['Independent GPU seeds','IndependentSeeds','mis95-independent-gpu-seeds.patch']]){
    const directory='../../gpu/experiments/mis95-overnight-dec03/';
    lines.push('| '+[label,'`'+mode+'`','['+file+']('+directory+file+')'].join(' | ')+' |');
  }
  lines.push('','The same launcher accepts `ReleasedCpu` and `ReleasedCuda` to open the shipped executable with the measured CPU-only or CPU+GPU setting in a private profile.','',
    '```powershell','./gpu/experiments/mis95-overnight-dec03/launch-trial.ps1 -Mode GpuProbe','```','');
  const transport=path.join(work,'native-transport/check.json');
  if(fs.existsSync(transport)){
    const check=read(transport);assert(check.passed);
    lines.push('## Native helper transport','',
      'The buffered and unmodified rebuilt helpers matched the released helper’s search status, expansions, scores and paths on the authored fixtures. All returned solutions passed independent original-engine replay. The tables show median wall milliseconds for 64 sequential validations of the same original board and path over three rotated trials.','',
      '| Game | Release | Rebuilt control | Buffered |','|---|---:|---:|---:|');
    for(const r of check.rows){
      const median=arm=>r.batches.filter(b=>b.name===arm).map(b=>b.ms).sort((a,b)=>a-b)[1].toFixed(2);
      lines.push('| '+[r.game,median('released'),median('control'),median('buffered')].join(' | ')+' |');
    }
    lines.push('');
  }
  if(restartNames.length){
    lines.push('## Stop, restart and CPU fallback','',
      'Each listed preview completed two Generate cycles with CUDA available and two with the CUDA executable unavailable. Checks require a solved, originally validated candidate in each cycle, release of all assignments on Stop, a new revision after restart, and CPU-only emissions with CUDA unavailable.','');
    for(const name of restartNames){
      const result=read(path.join(work,name));
      if(result.passed)lines.push('- '+name.slice(8,-5)+' · '+result.rows.reduce((n,r)=>n+r.rounds.length,0)+' checked cycles');
    }
    lines.push('');
  }
  if(audits.length){
    const audit=read(path.join(work,audits.at(-1)));
    lines.push('## Windows release identity','',
      'The latest read-only audit at '+berlin(audit.time)+' Berlin hashed '+Object.keys(audit.releaseFiles).length+
      ' shipped files. The backend asset manifest covers '+audit.manifestEntries+' files at revision `'+audit.assetsRevision+'`.','',
      'Manifest discrepancies: '+audit.manifestMismatches.length+'. Differences from the first observed release snapshot: '+
      audit.changedSinceFirstAudit.length+'. [Full hashes and preview comparisons]('+audits.at(-1)+').','',
      '| Preview | Files different from release | Exact expected paths |','|---|---:|---|',
      ...Object.entries(audit.previews).map(([name,value])=>'| '+name+' | '+Object.keys(value.differences).length+' | '+(value.expected?'yes':'inspect receipt')+' |'),'');
    const previews=Object.values(audit.previews);
    if(previews.length && previews.every(p=>Array.isArray(p.manifestMismatches)))lines.push(
      'The embedded asset manifest was also checked in each preview. The audit found '+previews.reduce((n,p)=>n+p.manifestMismatches.length,0)+
      ' preview asset discrepancies. '+previews.filter(p=>p.firstReceipt).length+' previews had earlier hashes available for comparison, with '+
      previews.reduce((n,p)=>n+p.changedSinceFirstPreview.length,0)+' changed paths since their first audit.','');
  }
  lines.push('## Reproduce a comparison on this desktop','',
    'From the Windows checkout, the commands below inspect the current supervisor and reproduce the five-arm preset cohort with identical seeds in a separate result directory. Use a new replication label for another independent timing. A busy supervisor keeps the same GPU reservation. The deadline must include enough time for the requested cohort.','',
    '```powershell',
    "$study = './gpu/experiments/mis95-overnight-dec03'",
    'Get-Content tmp/mis95-overnight-dec03/night-supervisor.json -ErrorAction SilentlyContinue',
    'node -p "require(\'./gpu/experiments/mis95-overnight-dec03/paths.cjs\').verifyBenchmarkHost()"',
    '$until = [DateTimeOffset]::Now.AddHours(1).ToString("o")',
    'node "$study/run-night.cjs" $until --repeat-editor presets verification1',
    'node "$study/compare-generate.cjs" presets seedControl8 released8 verification1',
    '```','',
    'The replication writes to `tmp/mis95-overnight-dec03/replications/verification1/editor-presets`. Omit the label from the comparison command to read the primary study receipts. Other phases include `dispatchFactorial`, `probeScreen`, `scoreScreen` and `allocationHoldout`. Allow at least four hours for the 384-cell allocation holdout.','',
    'For a fresh measurement of the actual Generate button, the following commands reuse the original eight seeds per game, select three configurations and write into a separate profile and results directory. Each 15-second cell starts after the authored level loads.','',
    '```powershell',
    '$until = [DateTimeOffset]::Now.AddHours(3).ToString("o")',
    'node "$study/run-night.cjs" $until --repeat-display uiVerification1 --holdout released8 cpu8 probe8',
    'node "$study/windows-report.cjs" --display uiVerification1',
    '```','',
    'For an independent seed set, use `--fresh-display confirmation1 observation1 --holdout released8 cpu8 probe8` with the same supervisor and deadline. The first name determines the seeds. The second names the result directory. Change only the second name to repeat those exact fresh seeds.','',
    '## Windows supervisor receipts','',
    ...runs.map(({file,data:r})=>'- ['+file+']('+file+') · PID '+r.pid+' · '+berlin(r.started)+' · '+(r.finished?
      'finished '+berlin(r.finished)+(r.error?' · stopped · '+r.error.replace(/\s+/g,' '):r.steps.some(s=>s.code!==0)?' · failed phase '+r.steps.filter(s=>s.code!==0).map(s=>s.name).join(', '):''):
      'last recorded phase '+(r.steps.at(-1)?.name||'starting'))),'');
  const file=path.join(work,'MIS95-Windows-Generate-2026-12-04.md');
  const tmp=file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,lines.join('\n'));replaceFile(tmp,file);
  return file;
}
module.exports={writeReport};
if(require.main===module){
  if(process.argv[2]==='--display')console.log(packagedHoldout(process.argv[3],process.argv[4]).join('\n'));
  else if(process.argv[2]==='--queue')console.log(portfolioQueueTable(process.argv[3]).join('\n'));
  else if(process.argv[2]==='--steady-summary')console.log(require('./sustained-results.cjs').sustainedTable(gameNames,configuration).join('\n'));
  else if(process.argv[2]==='--priority-summary')console.log(require('./candidate-search-report.cjs').table(gameNames,process.argv[3]).join('\n'));
  else console.log(writeReport());
}
