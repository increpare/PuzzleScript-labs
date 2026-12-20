'use strict';
const {assert}=require('../search/common.cjs');
const {compile}=require('../hybrid/structure.cjs');
const {auditor}=require('../hybrid/audit.cjs');
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const {firstDisplayedQuartet}=require('../../mis95-overnight-dec03/board-variety.cjs');
const {collect}=require('./archive.cjs');
const {policy}=require('./policy.cjs');
const {channels}=require('./signature.cjs');
const {clearance}=require('./layout.cjs');

// Ordinary games have no shape spec. Enable the same reward hook in Search
// contexts, plus a small parent hook where cheap levels use plain Auto.
function ordinary(live,strategy){
  const context=live.context.bind(live);
  live.context=c=>{
    c.lane='guided';
    c.job.group.diversity=strategy;
    return context(c);
  };
  const make=live.adapted.generator.create;
  live.adapted.generator.create=opts=>{
    if(opts.search)return make(opts);
    let lastOrigin;
    const search={
      draw(program,parent,frozen,rng,seen,id){
        lastOrigin=id;
        const trace=strategy.parent(rng);
        const b=trace?.board??parent;
        return strategy.propose(id,program,b,trace,null,frozen,rng,seen)||
          live.core.runTransform(live.model,program,b,frozen,rng);
      },
      feedback(_,retry){if(retry)lastOrigin=null;},
      assess:(b,o,request)=>request(b,o)
    };
    const gen=make({...opts,search});
    return Object.defineProperty(gen,'lastOrigin',{get:()=>lastOrigin});
  };
}

function setup({live,events},p,spec,facts,feedback){
  const {model}=live,base=p.job.base;
  const shape=!!spec.shapes.length;
  if(shape)live.hybridSpec=spec;
  const rules=compile(model,base,spec),layout=clearance(model,facts,base,spec);
  assert.equal(rules.shapes.length,spec.shapes.length);
  const modes=channels(model,facts,spec);
  const enabled=modes.some(Boolean)&&!model.usesRandom;
  const strategy=feedback&&enabled?policy(live,rules,base):undefined;
  if(strategy){
    live.diversity=strategy;
    if(!shape)ordinary(live,strategy);
  }
  const archive=collect(live,rules,modes,p.effort,strategy);
  const accept=live.accept.bind(live);
  live.accept=(c,found)=>{
    accept(c,found);
    if(!found||!enabled||live.stopped(c.job)||!layout.accept(found.board))return;
    archive.offer(shape?c:{role:c.role,lane:c.lane??'search',guided:{lastOrigin:c.lastOrigin??c.gen.lastOrigin}},found);
  };
  return {
    stop:archive.stop,
    finish(start,duration,measurement){
      const res=archive.result(start,duration);
      const test=auditor(model,base,spec);
      const first=new Map(),full=new Map(),eligible=new Map();
      const selected=new Set(res.examples.map(r=>boardId(r.board)+'/'+r.solution.join(',')));
      const inputs=new Set();
      for(const {now,board,r,role} of events){
        if(now<start||now>start+duration||r.effort<=p.effort)continue;
        const id=boardId(board),ms=now-start;
        if(!first.has(id))first.set(id,ms);
        if(!r.refined||r.bfsDeferred)continue;
        const row={board,ms,effort:r.effort,role};
        if(!full.has(id))full.set(id,row);
        if(!layout.accept(board)||!test(board).faithful)continue;
        if(!eligible.has(id))eligible.set(id,row);
        selected.delete(id+'/'+r.solution.join(','));
        inputs.add(r.solution.join(','));
      }
      assert.equal(first.size,measurement.harderTotal);
      if(!res.late)assert.equal(selected.size,0);
      const available=[...eligible.values()];
      return {enabled,activeIds:Array.from(modes).flatMap((v,i)=>v?[i]:[]),layout:layout.tests,
        full:full.size,eligible:eligible.size,inputs:inputs.size,
        eligibleMs:firstDisplayedQuartet(available,p.effort+1).fourth,
        peak:available.reduce((m,r)=>Math.max(m,r.effort),0),res};
    }
  };
}
module.exports={setup};
