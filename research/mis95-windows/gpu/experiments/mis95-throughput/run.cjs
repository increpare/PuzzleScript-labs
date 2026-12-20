'use strict';
const assert = require('node:assert/strict');
const {performance,monitorEventLoopDelay} = require('node:perf_hooks');
const {createHash} = require('node:crypto');
const os = require('node:os');
const {fs,path,product,root,work,read,verifyBenchmarkHost} = require('../mis95-overnight-dec03/paths.cjs');
const {exclusive} = require('../mis95-overnight-dec03/reserve.cjs');
const {cell} = require('../mis95-overnight-dec03/generator-followup.cjs');
const {firstDisplayedQuartet}=require('../mis95-overnight-dec03/board-variety.cjs');
const out = path.join(root,'tmp/mis95-throughput');
const resources = path.join(product,'release/mis/win-unpacked/resources/app');
const hash = data => createHash('sha256').update(data).digest('hex');
const games = read(path.join(work,'authored-holdout/manifest.json'));
function install({live,decision,events},trace=true) {
  const calls = {}, unique = new Set(), scored = new Set();
  const delay = monitorEventLoopDelay({resolution:10});
  const initial = performance.eventLoopUtilization();
  delay.enable();
  let stopped, snapshots;
  function observe(target,key,role) {
    const orig = target[key].bind(target);
    target[key] = async (...args) => {
      const t = performance.now(), native = key==='request';
      const board = args[native?1:0];
      const id = Buffer.from(Int32Array.from(board.cells).buffer).toString('base64');
      const name = native ? role+'_'+args[0] : role;
      const c = calls[name] ??= {started:0,repeat:0,finished:0,ms:0,expanded:0,nativeMs:0,primaryMs:0,validationMs:0,hard:0,status:{},latency:[]};
      c.started++;
      if (native) { c.repeat += Number(scored.has(id)); scored.add(id); }
      else { c.repeat += Number(unique.has(id)); unique.add(id); }
      const r = await orig(...args);
      if (!stopped) {
        const ms = performance.now()-t;
        c.finished++; c.ms+=ms; c.latency.push(ms);
        c.expanded+=r.expanded||0; c.primaryMs+=r.primaryMs||0;
        c.nativeMs+=r.transport?.native_ms||0; c.validationMs+=r.transport?.validation_ms||0;
        c.hard+=Number(r.effort>decision.effort);
        const s=c.status[r.status]??={n:0,ms:0,expanded:0};
        s.n++;s.ms+=ms;s.expanded+=r.expanded||0;
      }
      return r;
    };
  }
  if(trace){
    observe(live.pool,'request','cpu');
    observe(live.scorer,'request','scorer');
    observe(live.assistant,'assist','discovery');
    if (live.exactAvailable) observe(live.exact,'score','gpuBfs');
  }
  return {
    stop(){
      stopped = true;
      delay.disable();
      snapshots = {loop:performance.eventLoopUtilization(initial),delayP99:delay.percentile(99)/1e6,
        scoring:{...live.scoreStats},discovery:{...live.discoveryCache?.stats},jobs:live.jobs.map(j=>j.contexts[0].gen?.stats()),
        gpuQueries:live.assistant.cudaQueries,exactQueries:live.exact?.cudaQueries,
        cpu:{...live.pool.stats},scorer:{...live.scorer.stats}};
    },
    finish(start,duration){
      for(const c of Object.values(calls)){
        c.latency.sort((a,b)=>a-b);
        for(const p of [50,95,99])c['p'+p]=c.latency[Math.floor(c.latency.length*p/100)];
        delete c.latency;
      }
      const boards = new Map(), full = new Map();
      for(const {now,board,r,role} of events) if(now>=start && now<=start+duration && r.effort>decision.effort){
        const id=hash(Buffer.from(Int32Array.from(board.cells).buffer));
        const row={ms:now-start,id,effort:r.effort,role,length:r.solution.length,refined:!!r.refined};
        if(!boards.has(id))boards.set(id,row);
        if(r.refined && !r.bfsDeferred && !full.has(id))full.set(id,{...row,board});
      }
      const harder=[...boards.values()];
      const complete=[...full.values()];
      return {calls,...snapshots,harder,top8:harder.map(b=>b.effort).sort((a,b)=>b-a).slice(0,8),
        complete:complete.length,completeFourth:firstDisplayedQuartet(complete,decision.effort+1).fourth,
        completeTop:complete.map(b=>b.effort).sort((a,b)=>b-a).slice(0,8)};
    }
  };
}
async function main(){
  const [label,arm='stock',ms='5000',levels='0:0,5:2,2:6,1:7,3:5,4:0',rounds='0'] = process.argv.slice(2);
  assert(/^[a-z0-9][\w-]+$/.test(label) && /^[\w,-]+$/.test(arm));
  const confirm=ms==='confirm';
  assert(confirm || (Number.isInteger(+ms)&&+ms>=500&&+ms<=30000));
  const dir=path.join(out,label);
  fs.mkdirSync(dir,{recursive:true});
  const hardware={...verifyBenchmarkHost(),release:os.release(),node:process.version};
  const stamp=Date.now(), until=stamp+15*60*1000;
  const receipt=path.join(dir,stamp+'.log');
  function log(...items){const line=[new Date().toISOString(),...items].join(' ');fs.appendFileSync(receipt,line+'\n');console.log(line);}
  log('start',process.pid,JSON.stringify(hardware),process.argv.slice(2),new Date(until).toISOString());
  const owner=path.join(work,'night-supervisor.json');
  fs.writeFileSync(owner,JSON.stringify({pid:process.pid,receipt,until}),{flag:'wx'});
  const timer=setTimeout(()=>{log('cutoff');process.exit(2);},until-Date.now());
  try {
    assert(!fs.existsSync(path.join(work,'gpu-owner.json')));
    await exclusive(label,async()=>{
      for(const round of rounds.split(',').map(Number))for(const [i,pair] of levels.split(',').entries()){
        const [f,level]=pair.split(':').map(Number);
        const duration=confirm?(f===2 && level===6 ? 15000:5000):Number(ms);
        const presetFacts=confirm ? require('./presets.cjs')(resources,work,f) : undefined;
        assert(games[f].jobs.some(j=>j.id===level));
        const seed=parseInt(hash('MIS95_throughput/'+pair+'/'+round).slice(0,8),16);
        const arms=arm.split(',');
        if((round+i)%2)arms.reverse();
        for(const variant of arms){
          const name=[variant,f,level,round].join('-');
          const file=path.join(dir,name+'.json'), profile=path.join(dir,'profile-'+name);
          process.env.MIS95_USER_DATA=process.env.PUZZLESCRIPT_MIS_USER_DATA=profile;
          const backend=variant==='stock'?path.join(resources,'backend'):path.join(out,variant,'backend');
          const nativeExe=path.join(backend,'bin/win32-x64/mis-native-worker.exe');
          const identity=Object.fromEntries(['mis/generation-session.cjs','mis/live-generation.cjs','mis/gpu-generation.cjs','mis/fair-generation.cjs','tools/async-mis-generator.cjs','bin/win32-x64/mis-native-worker.exe','bin/win32-x64/puzzlescript-guided-service.exe'].map(fn=>[fn,hash(fs.readFileSync(path.join(backend,fn)))]));
          if(variant!=='stock')identity.cohort=hash(fs.readFileSync(path.join(backend,'mis/cohort.cjs')));
          log('cell',name,seed,hash(JSON.stringify(identity)));
          await cell('throughput',f,round,variant,hardware,until,{level,seed,duration,resources,backend,workers:7,nativeExe,receipt:file,rendererOptions:{presetFacts},install:opts=>{
            const probe=install(opts,!confirm);
            return {stop:probe.stop,finish:(...a)=>({...probe.finish(...a),identity,staticPresets:!!presetFacts})};
          }});
          const r=read(file);
          assert.deepEqual(r.inspection.identity,identity);
          log('saved',name,r.firstFourMs??'miss',r.harderTotal,r.inspection.top8.join(','),r.replay.checked);
        }
      }
      log('complete');
    },until);
  } catch(e){log('error',e.stack);throw e;}
  finally {clearTimeout(timer);if(read(owner).pid===process.pid)fs.unlinkSync(owner);}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={install};
