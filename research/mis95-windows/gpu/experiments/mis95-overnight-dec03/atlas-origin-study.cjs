'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {fs,path,work,read,verifyBenchmarkHost,verifyStudyOwner} = require('./paths.cjs');
const {exclusive} = require('./reserve.cjs');
const {cell} = require('./generator-followup.cjs');
const {boardId} = require('./atlas-trace.cjs');
const directory = path.join(work,'atlas-candidate-origin-dec05');
const originalSeeds = [1770595547,123735290];
const games = read(path.join(work,'authored-holdout/manifest.json'));

function isCpu(live,options) {
  const job=live.entries.get(options.id);
  assert(job);
  return options.seed===job.msg.seed;
}

function traceCpu({live,engine,backend,job}) {
  const records=[], baselines=[], owners=[], generated=new WeakMap(), programs=new WeakMap();
  const core=live.core;
  const adapter=require(path.join(backend,'tools/async-mis-generator.cjs'));
  const tracedCore={...core,runTransform(model,program,parent,frozen,rng) {
    const board=core.runTransform(model,program,parent,frozen,rng);
    generated.set(board,{program:programs.get(program),sample:performance.now(),attempts:0});
    return board;
  }};
  const traced=adapter.loadAsyncGenerator(path.join(engine,'src/js/mis/mis_generator.js'),tracedCore,performance,{boundedDiscovery:true});
  const original=live.adapted.generator.create;
  live.adapted.generator.create=opts=>{
    if(!isCpu(live,opts)) return original(opts);
    assert(!opts.adaptive);
    for(const entry of opts.programs||[{program:opts.program,id:'transform'}]) programs.set(entry.program,entry.id);
    owners.push({seed:opts.seed,programs:(opts.programs||[]).map(p=>p.id)});
    const assess=async(board,options)=>{
      const meta=generated.get(board);
      assert(meta?.program,'Missing source transform for an assessed grid');
      const row={board,seed:opts.seed,program:meta.program,sample:meta.sample,attempt:++meta.attempts,start:performance.now(),limitMs:options.timeMs};
      records.push(row);
      try {
        const r=await opts.backend.assess(board,options);
        Object.assign(row,{status:r.status,cancelled:!!r.cancelled,effort:r.effort,expanded:r.expanded,primaryMs:r.primaryMs,refined:r.refined,nativeMs:r.transport?.native_ms});
        return r;
      } finally {row.end=performance.now();}
    };
    return traced.generator.create({...opts,backend:{...opts.backend,assess}});
  };
  const request=live.pool.request.bind(live.pool);
  live.pool.request=async(method,board,options,control)=>{
    if(options.refine!==false || method!=='assess') return request(method,board,options,control);
    const start=performance.now();
    const result=await request(method,board,options,control);
    baselines.push({id:boardId(board),start,end:performance.now(),status:result.status});
    return result;
  };
  return {finish(start,duration) {
    assert.equal(owners.length,8);
    assert.equal(baselines.length,8);
    return {owners,baselines:baselines.map(r=>({...r,start:r.start-start,end:r.end-start})),
      requests:records.filter(r=>r.start<=start+duration).map(({board,...r})=>({...r,id:boardId(board),tiles:core.boardDiffCount(job.base,board,live.model.stride),
        sample:r.sample-start,start:r.start-start,end:r.end-start}))};
  }};
}

function seedFor(series,f,t) {
  return createHash('sha256').update('mis95/origin/'+series+'/'+f+'/'+t).digest().readUInt32LE();
}

function spreadOptions(opts) {
  const list=opts.programs;
  if(!list?.length) return opts;
  const offset=(opts.generationEpoch-1)%list.length;
  assert(Number.isInteger(offset) && offset>=0);
  if(!offset) return opts;
  const programs=list.slice(offset).concat(list.slice(0,offset));
  return {...opts,program:programs[0].program,programs};
}

function nearerTransform(core,stats,model,program,parent,frozen,rng) {
  const first=core.runTransform(model,program,parent,frozen,rng);
  const second=core.runTransform(model,program,parent,frozen,rng);
  const a=core.boardDiffCount(first,parent,model.stride), b=core.boardDiffCount(second,parent,model.stride);
  stats.extraDraws++;
  if(b>0 && (a===0 || b<a)) {stats.secondChosen++;return second;}
  return first;
}

function policy(arm) {
  return ({live,backend,engine})=>{
    const stats={owners:[],extraDraws:0,secondChosen:0};
    const create=live.adapted.generator.create;
    let near;
    if(arm==='near') {
      const {loadAsyncGenerator}=require(path.join(backend,'tools/async-mis-generator.cjs'));
      const core={...live.core,runTransform:(...args)=>nearerTransform(live.core,stats,...args)};
      near=loadAsyncGenerator(path.join(engine,'src/js/mis/mis_generator.js'),core,performance,{boundedDiscovery:true}).generator;
    }
    live.adapted.generator.create=opts=>{
      if(!isCpu(live,opts)) return create(opts);
      const assigned=arm==='spread'?spreadOptions(opts):opts;
      const twoDraws=arm==='near' && opts.seed%2===0;
      stats.owners.push({seed:opts.seed,epoch:opts.generationEpoch,first:assigned.programs?.[0].id??'transform',twoDraws});
      return twoDraws?near.create(assigned):create(assigned);
    };
    return {finish() {
      assert.equal(stats.owners.length,8);
      if(arm==='near') assert(stats.owners.filter(o=>o.twoDraws).length===4 && stats.extraDraws>0);
      return stats;
    }};
  };
}

const receiptName=(phase,f,t,arm)=>path.join(directory,[phase,f,t,arm].join('-')+'.json');
function selectPolicy() {
  const arms=['spread','near'].map(arm=>{
    const pairs=Array.from({length:4},(_,t)=>{
      const r=read(receiptName('screen',2,t,arm)), c=read(receiptName('screen',2,t,'control'));
      assert.equal(r.seed,c.seed);
      assert.deepEqual(r.audit.seeds,c.audit.seeds);
      return {delta:(r.firstFourMs??15000)-(c.firstFourMs??15000),yield:r.harder15-c.harder15};
    });
    return {arm,sumMs:pairs.reduce((s,p)=>s+p.delta,0),yieldGain:pairs.reduce((s,p)=>s+p.yield,0)};
  });
  arms.sort((a,b)=>a.sumMs-b.sumMs || b.yieldGain-a.yieldGain);
  return arms;
}
function feedbackGate() {
  const pairs=Array.from({length:6},(_,t)=>{
    const c=read(receiptName('feedback',2,t,'control')), v=read(receiptName('feedback',2,t,'follow'));
    assert.equal(c.seed,v.seed);
    return {delta:(v.firstFourMs??15000)-(c.firstFourMs??15000),miss:Number(v.firstFourMs===null)-Number(c.firstFourMs===null),yield:v.harder15-c.harder15};
  });
  return pairs.filter(p=>p.delta<0).length>=4 && pairs.reduce((s,p)=>s+p.delta,0)<0 &&
    pairs.reduce((s,p)=>s+p.miss,0)<=0 && pairs.reduce((s,p)=>s+p.yield,0)>=0;
}
async function comparison(phase,hardware,until) {
  let arms, assignments=[];
  if(phase==='feedback' || phase==='transfer') {
    arms=['control','follow'];
    if(phase==='feedback') for(let t=0;t<6;t++) assignments.push({f:2,t,level:6,seed:seedFor(phase,2,t)});
    else {
      if(!feedbackGate()) {console.log('Feedback did not meet the hard-level transfer threshold');return;}
      for(const f of [0,5,1,3,4,2]) for(let t=0;t<2;t++) {
        const g=games[f], level=f===2?g.jobs[t].id:t?g.decisions.filter(d=>d.usable).sort((a,b)=>b.effort-a.effort)[0].index:g.jobs[0].id;
        assignments.push({f,t,level,seed:seedFor(phase,f,t)});
      }
    }
  } else if(phase==='screen') {
    arms=['control','spread','near'];
    for(let t=0;t<4;t++) assignments.push({f:2,t,level:6,seed:originalSeeds[t]??seedFor('screen',2,t)});
  } else {
    const selection=selectPolicy();
    console.log('Screen selection',JSON.stringify(selection));
    arms=['control',selection[0].arm];
    for(let t=0;t<6;t++) assignments.push({f:2,t,level:6,seed:seedFor('holdout',2,t)});
    for(const f of [0,5,1,3,4,2]) {
      const g=games[f], hardest=g.decisions.filter(d=>d.usable).sort((a,b)=>b.effort-a.effort)[0].index;
      for(let i=0;i<2;i++) {
        const t=f===2?6+i:i;
        const level=f===2?g.jobs[i].id:i?hardest:g.jobs[0].id;
        assignments.push({f,t,level,seed:seedFor('holdout',f,t)});
      }
    }
  }
  for(const [index,{f,t,level,seed}] of assignments.entries()) {
    const offset=index%arms.length;
    for(const arm of arms.slice(offset).concat(arms.slice(0,offset))) {
      const install=arm==='follow'?require('./atlas-preset-feedback.cjs').installFeedback:policy(arm);
      await cell('origin'+phase,f,t,arm,hardware,until,{level,seed,duration:15000,receipt:receiptName(phase,f,t,arm),install});
    }
  }
}
async function main() {
  const phase=process.argv[2], until=Date.parse(process.env.MIS95_STUDY_UNTIL);
  assert(Number.isFinite(until) && Number(process.env.MIS95_SUPERVISOR_PID)===process.ppid);
  verifyStudyOwner();
  const hardware=verifyBenchmarkHost();
  fs.mkdirSync(directory,{recursive:true});
  await exclusive('candidate origin '+phase,async()=>{
    if(['screen','holdout','feedback','transfer'].includes(phase)) return comparison(phase,hardware,until);
    assert.equal(phase,'trace');
    for(const [t,seed] of originalSeeds.entries()) {
      const receipt=path.join(directory,'trace-'+t+'.json');
      await cell('originTrace',2,t,'control',hardware,until,{level:6,seed,duration:30000,receipt,install:traceCpu});
    }
  },until);
}
if(require.main===module) main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={spreadOptions,nearerTransform,selectPolicy,feedbackGate};
