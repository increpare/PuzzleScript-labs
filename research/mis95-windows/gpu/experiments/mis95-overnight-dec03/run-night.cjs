'use strict';
const { fs, path, root, work, read, verifyBenchmarkHost } = require('./paths.cjs');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const {replaceFile}=require('./replace-file.cjs');
const combinations=require('./combined-configurations.cjs');

const until = Date.parse(process.argv[2]);
assert(Number.isFinite(until), 'Supply an ISO end time including its timezone');
const mode = process.argv[3] || '--full';
const args = process.argv.slice(4);
const freshDisplay=mode==='--fresh-display';
const displayArgs = freshDisplay?args.slice(2):mode==='--repeat-display' ? args.slice(1) : mode==='--display-screen' ? args : null;
const displayRepeat = freshDisplay?args[1]:mode==='--repeat-display' ? args[0] : '';
const seedSeries=freshDisplay?args[0]:'';
if (mode==='--repeat-display' || freshDisplay) assert(typeof displayRepeat==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(displayRepeat));
if(freshDisplay)assert(typeof seedSeries==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(seedSeries));
const repeatArgs = mode==='--repeat-editor' ? args : null;
const fixedRepeat=mode==='--repeat-fixed'||mode==='--repeat-queue'?args[0]:'';
if(mode==='--repeat-fixed')assert((args.length===1 || args.length===2 && ['256','768'].includes(args[1])) && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(fixedRepeat));
if(mode==='--repeat-queue')assert(args.length===1 && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(fixedRepeat));
const batches = {
  '--refinement-resume':['resume-build','resume-check','resume-hard','resume-transfer'],
  '--refinement-bound':['bound-check','bound-hard','bound-transfer'],
  '--atlas-origin-trace':['origin-trace'],
  '--atlas-origin-screen':['origin-screen','origin-holdout'],
  '--atlas-origin-feedback':['origin-feedback','origin-transfer'],
  '--generator-followup':['generator-pairs','generator-atlas','generator-confirm'],
  '--full':['editor-pilot','dispatch','editor-confirm','editor-presets','editor-witness','greedyPilot','routingPreflight','projection','routingPilot','parentsPilot','lifecycle','confirm','routingAuthored',
    'parentsAuthored','routingConfirm','adaptive','bulk','authored','routingBulk','greedyConfirm'],
  '--editor-only':['dispatch','editor-seedHoldout','editor-presets','editor-witness'],
  '--share-screen':['editor-shareScreen','editor-cacheProfile','editor-hostProfile','restart-mis95-gpu-share','restart-mis95-presets-seed-control'],
  '--transport-build':['native-transport-build'],
  '--transport-screen':['native-transport-build','native-transport-check','editor-transportScreen'],
  '--match-screen':['matcher-contract','editor-matchScreen','restart-mis95-base-share','restart-mis95-single-cell-masks'],
  '--proof-screen':['proof-contract','word-scan-contract','editor-proofScreen','restart-mis95-verified-paths','restart-mis95-word-scan'],
  '--probe-screen':['editor-probeScreen','restart-mis95-gpu-probe'],
  '--allocation-holdout':['restart-mis95-eight-producers','editor-allocationHoldout'],
  '--worker-counts':['editor-dispatchFactorial','restart-mis95-gpu-probe-active-pause'],
  '--score-screen':['editor-scoreScreen','restart-mis95-completed-assessments'],
  '--startup-screen':['editor-rampScreen','restart-mis95-startup-ramp','restart-mis95-probe-ramp'],
  '--confirm-pause':['editor-persistenceScreen','restart-mis95-confirmed-pause','restart-mis95-confirmed-pause-active-pause'],
  '--anchor-screen':['base-anchor-contract','editor-anchorScreen','restart-mis95-base-anchors'],
  '--term-screen':['single-object-contract','editor-termScreen','restart-mis95-single-object'],
  '--renewal-screen':['renewal-contract','editor-renewalScreen','restart-mis95-renewable-pause','restart-mis95-renewable-pause-active-pause'],
  '--rate-screen':['rate-contract','editor-rateScreen','restart-mis95-rate-pause','restart-mis95-rate-pause-active-pause'],
  '--first-cards-lifecycle':['restart-mis95-first-cards','restart-mis95-first-cards-combined'],
  '--fixed-forward':['fixed-forward'],
  '--fixed-forward-deeper':['fixed-forward'],
  '--repeat-fixed':['fixed-forward'],
  '--portfolio-queue':['queue-256','queue-768','queue-wide'],
  '--combination-screen':['editor-combinationScreen',...Object.values(combinations).map(c=>'restart-'+c.packageName)],
};
batches['--followup-screens']=['--confirm-pause','--worker-counts','--startup-screen','--score-screen','--anchor-screen','--term-screen'].flatMap(name=>batches[name]);
batches['--candidate-checks']=[...batches['--first-cards-lifecycle'],...batches['--rate-screen']];
batches['--repeat-queue']=batches['--portfolio-queue'];
assert(displayArgs || repeatArgs || Object.hasOwn(batches, mode), 'Unknown study mode '+mode);
if (!displayArgs && !repeatArgs && !fixedRepeat) assert.equal(args.length,0,'Choose one local study batch');
if (repeatArgs) {
  const [phase,label] = repeatArgs;
  assert(repeatArgs.length===2 && ['dispatch','dispatchRepeat','dispatchFactorial','seedHoldout','presets','shareScreen','transportScreen','matchScreen','proofScreen','probeScreen','scoreScreen','rampScreen','persistenceScreen','anchorScreen','termScreen','renewalScreen','rateScreen','combinationScreen','allocationHoldout','cacheProfile','hostProfile','witness'].includes(phase));
  assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(label));
}
if (displayArgs) {
  const arms=displayArgs[0]?.startsWith('--')?displayArgs.slice(1):displayArgs;
  assert(arms.length);
  if(arms!==displayArgs)assert(['--profile','--pilot','--holdout','--steady','--funnel','--capture','--priority','--paired-pane','--paired-six','--atlas-trace'].includes(displayArgs[0]));
  assert(arms.every(arm => Object.hasOwn(combinations,arm) || ['released8','releaseRepeat8','cpu8','seedControl8','share8','baseShare8','eight8','mask8','verified8','word8','wordCpu8','probe8','ramp8','probeRamp8','fullScore8','confirmed8','anchors8','anchorsCpu8','term8','renew8','rate8','firstCards8','firstCardsCpu8','firstCardsMix8','firstCardsMixCpu8','priority8'].includes(arm)));
}
const lock = path.join(work,'night-supervisor.json');
const receipt = path.join(work,'night-run-'+Date.now()+'.json');
const state = {pid:process.pid, mode, args, end:new Date(until).toISOString(), started:new Date().toISOString(), steps:[]};
const save = () => {
  const tmp=receipt+'.tmp'; fs.writeFileSync(tmp,JSON.stringify(state,null,2));
  replaceFile(tmp,receipt);
};
const finished = phase=>fs.existsSync(path.join(work,'desktop-'+phase,'DONE.json'));
function alive(pid) {
  try { process.kill(pid,0); return true; } catch(error) {
    if(error.code==='ESRCH')return false;
    if(error.code==='EPERM')return true;
    throw error;
  }
}
function releaseStale(file) {
  try {
    const old=read(file);
    if (Number.isSafeInteger(old.pid) && old.pid>0 && !alive(old.pid)) {
      if(file===lock && old.receipt){
        const receiptPath=path.resolve(old.receipt);
        assert(path.dirname(receiptPath)===path.resolve(work) && /^night-run-\d+\.json$/.test(path.basename(receiptPath)));
        const run=fs.existsSync(receiptPath)?read(receiptPath):null;
        const child=run?.steps?.find(s=>!s.finished && Number.isSafeInteger(s.pid) && s.pid>0 && alive(s.pid));
        if(child)throw Error('The previous supervisor exited with a live '+child.name+' process, PID '+child.pid+'. '+receiptPath);
      }
      fs.renameSync(file,file+'.interrupted-'+Date.now());
    }
  } catch(error) { if(error.code!=='ENOENT')throw error; }
}
async function idle() {
  for (;;) {
    const markers=['gpu-owner.json','maintenance-request.json'];
    for (const name of markers) releaseStale(path.join(work,name));
    if (markers.every(name=>!fs.existsSync(path.join(work,name))))return true;
    if(Date.now()>=until)return false;
    await new Promise(resolve=>setTimeout(resolve,3000));
  }
}
async function script(name,file,args=[]) {
  const log = path.join(work,'night-'+name+'-'+Date.now()+'.log');
  const fd = fs.openSync(log,'wx');
  const step = {name,log,started:new Date().toISOString()};
  state.steps.push(step); save();
  try {
    const code = await new Promise((resolve,reject)=>{
      const child=spawn(process.execPath,[path.join(__dirname,file),...args],{cwd:root,windowsHide:true,
        stdio:['ignore',fd,fd],env:{...process.env,MIS95_STUDY_UNTIL:state.end,MIS95_EDITOR_REPEAT:repeatArgs?.[1]||'',
        MIS95_DISPLAY_REPEAT:displayRepeat,MIS95_DISPLAY_SEED_SERIES:seedSeries,MIS95_FIXED_REPEAT:fixedRepeat,MIS95_SUPERVISOR_PID:String(process.pid),MIS95_SUPERVISOR_RECEIPT:receipt}});
      step.pid=child.pid; save(); child.once('error',reject);child.once('close',resolve);
    });
    step.code=code;return code===0;
  } finally {fs.closeSync(fd);step.finished=new Date().toISOString();save();}
}
async function main() {
  if(Date.now()>=until)return;
  state.hardware = verifyBenchmarkHost();
  releaseStale(lock);
  try {
    fs.writeFileSync(lock,JSON.stringify({pid:process.pid,receipt,end:state.end}),{flag:'wx'});
  } catch(error) {
    if(error.code!=='EEXIST')throw error;
    console.log('An exclusive Windows supervisor already owns this study. '+lock);
    return;
  }
  try {
    save();
    const fixed=read(path.join(work,'routing-verified.json'));assert(fixed.passed);
    const phases=repeatArgs ? ['editor-'+repeatArgs[0]] : displayArgs ? ['packaged-generate'] : batches[mode];
    for(const phase of phases) {
      if(state.steps.some(step=>step.finished && step.code!==0))break;
      if(Date.now()>=until || !(await idle()))break;
      assert.deepEqual(verifyBenchmarkHost(),state.hardware,'The verified Windows benchmark hardware changed during this batch');
      if(phase.startsWith('resume-')){
        await script(phase,'refinement-resume.cjs',[phase.slice('resume-'.length)]);
        continue;
      }
      if(phase.startsWith('bound-')){
        await script(phase,'refinement-bound.cjs',[phase.slice('bound-'.length)]);
        continue;
      }
      if(phase.startsWith('origin-')){
        await script(phase,'atlas-origin-study.cjs',[phase.slice('origin-'.length)]);
        continue;
      }
      if(phase.startsWith('generator-')){
        await script(phase,'generator-followup.cjs',[phase.slice('generator-'.length)]);
        continue;
      }
      if(phase==='packaged-generate'){
        await script(phase,'packaged-generate.cjs',displayArgs);
        continue;
      }
      if(phase==='fixed-forward'){
        const cap=mode==='--fixed-forward-deeper'?'768':fixedRepeat?args[1]||'256':'256';
        await script(phase,'fixed-forward.cjs',[cap]);continue;
      }
      if(phase==='queue-256'||phase==='queue-768'){
        await script(phase,'fixed-forward.cjs',[phase.slice(6),'--queue']);continue;
      }
      if(phase==='queue-wide'){
        await script(phase,'fixed-forward.cjs',['768','--wide']);continue;
      }
      if(['matcher-contract','proof-contract','renewal-contract','rate-contract'].includes(phase)){
        const output=path.join(work,phase+'.json');
        const file=phase==='rate-contract'?'renewal-contract.cjs':phase+'.cjs';
        if(!fs.existsSync(output) && !(await script(phase,file,phase==='rate-contract'?['--native-rate']:[])))break;
        assert(read(output).passed);
        continue;
      }
      if(['word-scan-contract','base-anchor-contract','single-object-contract'].includes(phase)){
        const output=path.join(work,phase+'.json');
        const flag={'word-scan-contract':'--all-patterns','base-anchor-contract':'--base-anchors','single-object-contract':'--single-object'}[phase];
        if(!fs.existsSync(output) && !(await script(phase,'matcher-contract.cjs',[flag])))break;
        assert(read(output).passed);
        continue;
      }
      if(phase.startsWith('native-transport-')){
        const file=phase.endsWith('build')?'build.json':'check.json';
        const output=path.join(work,'native-transport',file);
        if(!fs.existsSync(output) && !(await script(phase,phase+'.cjs')))break;
        if(file==='check.json')assert(read(output).passed);
        continue;
      }
      if(phase.startsWith('restart-')){
        const output=path.join(work,phase+'.json');
        const args=phase.endsWith('-active-pause')?[phase.slice(8,-'-active-pause'.length),'--active-pause']:[phase.slice(8)];
        if(!fs.existsSync(output)||!read(output).passed)await script(phase,'editor-restart.cjs',args);
        continue;
      }
      if(phase==='dispatch'){
        const decision=path.join(work,'dispatch-decision.json');
        if(!fs.existsSync(decision)||!read(decision).finished)await script(phase,'dispatch-study.cjs',[state.end]);
        continue;
      }
      if(phase.startsWith('editor-')){
        const base=repeatArgs ? path.join(work,'replications',repeatArgs[1]) : work;
        if(!fs.existsSync(path.join(base,phase,'DONE.json')))await script(phase,'editor-trials.cjs',[phase.slice(7)]);
        continue;
      }
      if(phase==='projection' || phase==='lifecycle'){
        const file=phase==='projection'?'projection-timing':'lifecycle-results';
        if(!fs.existsSync(path.join(work,file+'.json')))await script(phase,phase==='projection'?'projection-timing.cjs':'lifecycle.cjs');
        continue;
      }
      if(finished(phase))continue;
      if(/^routing/.test(phase) && phase!=='routingPreflight' && !finished('routingPreflight'))continue;
      if(['routingAuthored','routingConfirm','routingBulk'].includes(phase) && !finished('routingPilot'))continue;
      await script(phase,'desktop-trials.cjs',[phase]);
      await script('analysis','analyze.cjs');
    }
    const failed=state.steps.find(step=>step.finished && step.code!==0);
    if(failed){state.stoppedAfterFailure=failed.name;save();}
    await script('analysis-final','study-report.cjs');
    state.finished=new Date().toISOString();state.passed=state.steps.every(step=>step.code===0);save();
    require('./windows-report.cjs').writeReport();
    if(!state.passed)process.exitCode=1;
  } catch(error) {
    state.finished=new Date().toISOString();state.passed=false;state.error=error.message;save();
    throw error;
  } finally {if(fs.existsSync(lock) && read(lock).pid===process.pid)fs.unlinkSync(lock);}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
