'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {fs,path,work,read,verifyStudyOwner,verifyBenchmarkHost} = require('./paths.cjs');
const {dir,exe,packaged,controlExe,hash,build} = require('./resume-build.cjs');
const {exclusive} = require('./reserve.cjs');
const {recoveredGrids,install} = require('./refinement-bound.cjs');
const {cell} = require('./generator-followup.cjs');
const {replayReleased} = require('./release-replay.cjs');
const inputs = path.join(work,'authored-holdout');
const games = read(path.join(inputs,'manifest.json'));
const receipt = (phase,f,t,arm)=>path.join(dir,[phase,f,t,arm].join('-')+'.json');
const permutations = [
  ['control','defer','resume'],['defer','resume','control'],['resume','control','defer'],
  ['control','resume','defer'],['resume','defer','control'],['defer','control','resume'],
];

async function fixed(hardware,until) {
  const {WorkerClient} = require(path.join(packaged,'mis/worker-client.cjs'));
  const {NativeMisBackend} = require(path.join(packaged,'mis/native-backend.cjs'));
  const source = fs.readFileSync(path.join(inputs,'game2.txt'),'utf8');
  const engineClient = new WorkerClient(path.join(packaged,'mis/engine-worker.cjs'),{engine:path.join(packaged,'engine')});
  const instances=[], cases=[], proofs=[], negatives=[];
  try {
    const prepared=await engineClient.request({op:'compile',source});
    for (const [i,file] of [controlExe,exe,exe].entries()) {
      const native=new NativeMisBackend({engineClient,prepared,exe:file,source,log:path.join(dir,'check-'+i+'.log')});
      instances.push(native);
      await native.initialize();
    }
    const [stock,first,second]=instances;
    const boards=[...recoveredGrids()];
    assert.equal(boards.length,11);
    const opts={timeMs:120000,refineTimeMs:120000,primaryMaxExpanded:18000,deterministic:true,refineGate:0};
    async function timed(worker,board,options) {
      const start=performance.now();
      const r=await worker.assess(board,options);
      assert(r.validated_original && r.status==='solved');
      proofs.push({board,solution:r.solution});
      return {r,ms:performance.now()-start};
    }
    const exact=r=>[r.status,r.expanded,r.refined,r.effort,r.solution,r.lanes,r.bfsDeferred,r.optimal];
    async function reject(name,board,options) {
      await assert.rejects(second.assess(board,options),/Primary continuation mismatch/);
      negatives.push(name);
    }
    for (const [i,[id,board]] of boards.entries()) {
      verifyStudyOwner();
      assert(Date.now()+6000<until);
      let reference,split,finish;
      async function runSplit() {
        split=await timed(first,board,{...opts,refineGate:3844,captureFrom:0});
        assert(split.r.primaryTicket && !split.r.refined);
        finish=await timed(second,board,{...opts,savedPrimary:split.r.primaryTicket});
      }
      if(i%2) await runSplit();
      reference=await timed(stock,board,opts);
      if(!(i%2)) await runSplit();
      assert(finish.r.resumedPrimary && finish.r.refined);
      assert.deepEqual(exact(finish.r),exact(reference.r));
      assert.equal(split.r.primaryMs,finish.r.primaryMs);
      assert.deepEqual(split.r.solution,finish.r.solution);
      cases.push({id,expanded:finish.r.expanded,effort:finish.r.effort,lanes:finish.r.lanes,
        fullMs:reference.ms,primaryRequestMs:split.ms,supplementalRequestMs:finish.ms});
      if(i===0) {
        const ticket=split.r.primaryTicket, restore={...opts,savedPrimary:ticket};
        await reject('different board',boards[1][1],restore);
        await reject('different primary budget',board,{...restore,primaryMaxExpanded:17000});
        for(const [field,value] of [['expanded',ticket.primary.expanded+1],['moves',[]]]) {
          await reject('changed '+field,board,{...opts,savedPrimary:{...ticket,primary:{...ticket.primary,[field]:value}}});
        }
        await second.request({op:'compile_original',source:source+'\n(continuation revision check)\n'});
        await reject('different compiled original',board,restore);
        await second.initialize();
        const skip=await timed(second,board,{...restore,skipBfs:true});
        const skipFull=await timed(stock,board,{...opts,skipBfs:true});
        assert.deepEqual(exact(skip.r),exact(skipFull.r));
      }
    }
    const replay=await replayReleased(source,proofs);
    fs.writeFileSync(path.join(dir,'contract.json'),JSON.stringify({hardware,exe:hash(exe),cases,negatives,replay,passed:true},null,2));
  } finally {await Promise.allSettled(instances.map(n=>n.close()));await engineClient.close();}
}
async function main() {
  const phase=process.argv[2], until=Date.parse(process.env.MIS95_STUDY_UNTIL);
  assert(Number.isFinite(until) && Number(process.env.MIS95_SUPERVISOR_PID)===process.ppid);
  verifyStudyOwner();
  const hardware=verifyBenchmarkHost();
  await exclusive('refinement continuation '+phase,async()=>{
    if(phase==='build') return build(hardware);
    const provenance=read(path.join(dir,'build.json'));
    assert.equal(provenance.exe,hash(exe));
    assert.equal(provenance.control,hash(controlExe));
    if(phase==='check') return fixed(hardware,until);
    const contract=read(path.join(dir,'contract.json'));
    assert(contract.passed && contract.exe===provenance.exe);
    const plan=[];
    if(phase==='hard') {
      for (const [t,arms] of permutations.entries()) plan.push({f:2,t,level:6,arms});
    } else {
      assert.equal(phase,'transfer');
      for(const f of [0,5,1,3,4,2]) for(let t=0;t<2;t++) {
        const g=games[f], hardest=g.decisions.filter(d=>d.usable).sort((a,b)=>b.effort-a.effort)[0].index;
        plan.push({f,t,level:f===2?g.jobs[t].id:t?hardest:g.jobs[0].id,
          arms:(f+t)%2?['resume','control']:['control','resume']});
      }
    }
    for(const {f,t,level,arms} of plan) {
      const seed=createHash('sha256').update('native-resume-dec05/'+phase+'/'+f+'/'+t).digest().readUInt32LE();
      for(const arm of arms) {
        await cell('resume-'+phase,f,t,arm,hardware,until,{
          level,seed,duration:15000,receipt:receipt(phase,f,t,arm),install:install(arm),
          nativeExe:arm==='control'?controlExe:exe});
      }
    }
  },until);
}
module.exports={dir,receipt,permutations};
if(require.main===module) main().catch(e=>{console.error(e);process.exitCode=1;});
