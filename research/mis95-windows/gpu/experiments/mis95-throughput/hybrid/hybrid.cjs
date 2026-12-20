'use strict';
const {compile}=require('./structure.cjs');
const translateId='@hybrid/translate';

function wrap(createSearch) {
  return function create(session,c,baseline,mode) {
    const {job}=c,{group,ordinal,msg,base}=job;
    const spec=session.hybridSpec;
    if(!spec||!group||!msg.transforms?.length||msg.parents==='elite'||msg.goals?.need?.length||
       msg.goals?.ban?.length||msg.shardCount>1||msg.adaptive||!baseline.baseEffort||
       base.w*base.h>2048||job.programs.some(p=>p.id===translateId))
      return createSearch(session,c,baseline,mode);
    const rules=group.structure??=compile(session.model,base,spec);
    if(!rules.active)return createSearch(session,c,baseline,mode);

    // Divide the two full-budget workers and each pair of scouts evenly.
    // Auto gets its original rotation, policy and seed parents.
    if([0,2,5,7].includes(ordinal%8)){
      c.lane='auto';
      return;
    }
    c.lane='guided';
    // Share only the baseline, cancellation and per-role attempted-board
    // windows. Parent pool, recent successes and arm rewards stay local.
    const lane=group.guided??={
      controller:group.controller,primary:group.primary,
      counts:{rejected:0,translated:0,translationMiss:0,translatedHard:0}
    };
    const stats=lane.counts;
    const programs=job.programs.slice();
    if(rules.shapes.length)programs.unshift({id:translateId,program:{statements:[]}});
    const ctx=c.guided={...c,job:{...job,group:lane,programs},translateId,
      translate(parent,frozen,rng,seen){
        const board=rules.translate(parent,frozen,rng,seen,session.core.cellsKey);
        if(board){stats.translated++;return board;}
        stats.translationMiss++;
        return base;
      }};
    // Even on inexpensive levels keep the small parent population.
    const focus=baseline.baseEffort>=64||base.w*base.h>=160;
    const search=createSearch(session,ctx,baseline,{...mode,breed:true,focus});
    let translating=false;
    return {
      draw(program,parent,frozen,rng,seen,id){
        translating=id===translateId;
        for(let attempt=0;attempt<3;attempt++){
          const b=search.draw(program,parent,frozen,rng,seen,id);
          if(b===base||rules.locate(b))return b;
          stats.rejected++;
        }
        // The generator skips the unchanged seed before assessment.
        return base;
      },
      assess:search.assess,
      feedback(found,retry){
        if(!retry&&found&&translating&&found.result.effort>baseline.baseEffort)stats.translatedHard++;
        search.feedback(found,retry);
      }
    };
  };
}
module.exports={wrap};
