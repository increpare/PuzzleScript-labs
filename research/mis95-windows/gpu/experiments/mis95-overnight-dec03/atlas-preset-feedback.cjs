'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const {fs}=require('./paths.cjs');
const {differsBy}=require('./board-variety.cjs');

// Each installation serves one authored assignment in the private experiment.
function creditedPresets(baseEffort) {
  const examples=[], credits=new Map();
  let best;
  return {
    consider(board,result,preset) {
      if(examples.length===4 || result.status!=='solved' || !result.validated_original || !(result.effort>baseEffort)) return false;
      const minimum=Math.max(2,Math.ceil(board.w*board.h*.02));
      if(!examples.every(old=>differsBy(board,old,minimum))) return false;
      examples.push(board);
      if(preset!==undefined) {
        credits.set(preset,(credits.get(preset)||0)+1);
        if(best===undefined || credits.get(preset)>credits.get(best)) best=preset;
      }
      return true;
    },
    preferred(){return examples.length<4?best:undefined;}
  };
}
function checkedAdaptedSource(live) {
  const identity=live.adapted.identity;
  const digest=s=>createHash('sha256').update(s).digest('hex');
  let source=fs.readFileSync(identity.source,'utf8');
  assert.equal(digest(source),identity.originalSha256);
  for(const {from,to,count} of identity.edits) {
    assert.equal(source.split(from).length-1,count);
    source=source.split(from).join(to);
  }
  assert.equal(digest(source),identity.adaptedSha256);
  return source;
}
function feedbackFactory(live) {
  let source=checkedAdaptedSource(live);
  function extend(anchor,addition,before=false) {
    assert.equal(source.split(anchor).length,2);
    source=source.replace(anchor,before?addition+'\n'+anchor:anchor+'\n'+addition);
  }
  extend('const group = groups[groupIndex];',
    'if (!parked.some(p => p.budget * retryGrowth < budget || (retryGrowth > 1 && budget >= maxBudget && p.budget < budget))) groupIndex = opts.selectPreset(groupIndex);',true);
  extend('board = C.runTransform(model, program, pickParent(), frozen, rng);','opts.rememberPreset(board, groups[groupIndex].id);');
  extend('const found = await stepWith(arm.program);','if (found) opts.observeResult(found);');
  const sandbox={module:{exports:{}},MISCore:live.core,performance,console};
  vm.runInNewContext(source,sandbox,{filename:'study-preset-feedback.js',timeout:10000});
  return sandbox.module.exports;
}
function installFeedback({live,decision}) {
  const factory=feedbackFactory(live), create=live.adapted.generator.create;
  const state=creditedPresets(decision.effort), origins=new WeakMap(), credits=[];
  let redirects=0, opportunities=0;
  const owners=[];
  const observe=(board,result,preset)=>{
    if(state.consider(board,result,preset)) credits.push({preset:preset??null,effort:result.effort,at:performance.now()});
  };
  const originalCandidate=live.onCandidate;
  live.onCandidate=r=>{
    if(r.role==='gpu') observe(r.board,r.result);
    return originalCandidate(r);
  };
  live.adapted.generator.create=opts=>{
    if(live.entries.get(opts.id).msg.seed!==opts.seed) return create(opts);
    const ids=(opts.programs||[{id:'transform'}]).map(p=>p.id);
    const follows=opts.seed%2===0;
    owners.push({seed:opts.seed,follows});
    return factory.create({...opts,selectPreset(ordinary) {
      const best=state.preferred();
      if(!follows || best===undefined) return ordinary;
      const next=ids.indexOf(best);
      if(next===-1) return ordinary;
      opportunities++;
      if(next!==ordinary) redirects++;
      return next;
    },rememberPreset:(board,id)=>origins.set(board,id),observeResult:({board,result})=>{
      assert(origins.has(board));
      observe(board,result,origins.get(board));
    }});
  };
  return {finish(start){
    assert.equal(owners.length,8);
    assert.equal(owners.filter(o=>o.follows).length,4);
    return {owners,redirects,opportunities,credits:credits.map(c=>({...c,ms:c.at-start,at:undefined}))};
  }};
}
module.exports={creditedPresets,installFeedback,checkedAdaptedSource};
