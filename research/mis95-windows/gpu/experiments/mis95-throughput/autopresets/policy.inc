// Pool Auto evidence within a single live level and role. A GPU miss
// says little about CPU search, and retries must not reward a different
// transform. No data crosses games, edits, or generator sessions.
function presetPolicy(c) {
  const {job,role}=c, cohort=job.group;
  if (!cohort || job.programs.length<2 || !job.msg.transforms?.length) return;
  const byRole=cohort.presetStats ??= Object.create(null);
  const state=byRole[role] ??= {ticks:0,arms:new Map()};
  function arm(id) {
    if(!state.arms.has(id))state.arms.set(id,{work:0,good:0,raised:0,pulls:0,last:0});
    return state.arms.get(id);
  }
  let order;
  const distance=Math.max(2,Math.ceil(job.base.w*job.base.h*.02));
  return function next(groups,index,spent,reward,found,delta,duplicate,retry) {
    order ??= groups.map(g=>arm(g.id));
    if (retry) return index;
    const a=order[index];
    const t=++state.ticks;
    a.pulls++;a.last=t;
    // A rapid stream of duplicates should not hold the selector hostage.
    a.work+=Math.max(duplicate?3:0.6,Math.min(400,spent));
    if (found && found.result.effort>found.base) {
      a.good+=delta>=distance?1:.4;
      a.raised+=Math.min(4,reward);
    }
    const local=groups[index];
    if(duplicate && local.pulls%3!==0)return (index+1)%groups.length;
    // Briefly try the written order. Reserve periodic exploration, even
    // after a single expensive timeout or a lucky high score.
    if(t<groups.length*3 || t%7===0){
      let oldest=0;
      for(let j=1;j<order.length;j++)if(order[j].last<order[oldest].last)oldest=j;
      return oldest;
    }
    let best=0,score=-Infinity;
    for(let j=0;j<order.length;j++){
      const b=order[j];
      const quality=(b.good+.55*b.raised+.6)/(b.work+35);
      const bonus=Math.sqrt((t-b.last+1)/(b.pulls+1));
      const value=quality+.002*bonus;
      if(value>score){best=j;score=value;}
    }
    return best;
  };
}
module.exports.presetPolicy=presetPolicy;
