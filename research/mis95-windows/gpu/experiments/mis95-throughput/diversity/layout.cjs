'use strict';
// A conservative preference on starting layouts. Leave win tiles, graphics,
// and any combination seen in an authored start available to the generator.
function clearance(model,facts,base,spec){
  const starts=model.levels.filter(l=>l.board).map(l=>l.board);
  const names=new Map(model.objects.filter(Boolean).map(o=>[o.name.toLowerCase(),o.id]));
  const goals=new Set(model.winText.flatMap(w=>[w.a,w.b].flatMap(k=>model.names[k]?.ids??[])));
  const has=(b,t,id)=>b.cells[t*model.stride+(id>>>5)]&(1<<(id&31));
  function overlap(b,parts,terrain){
    for(let i=0;i<b.w*b.h;i++)if(has(b,i,terrain)&&parts.some(id=>has(b,i,id)))return true;
    return false;
  }
  const tests=[];
  if(starts.length>=2)for(const shape of spec.shapes){
    const ids=[...new Set(shape.cells.flatMap(c=>c.objects.map(name=>names.get(name.toLowerCase()))))];
    for(const o of model.objects.filter(Boolean)){
      const f=facts.objects[o.name];
      if(!f?.static||f.cosmetic||goals.has(o.id)||o.layer===model.backgroundLayer)continue;
      const parts=ids.filter(id=>model.objects[id].layer!==o.layer);
      if(!parts.length||[base,...starts].some(b=>overlap(b,parts,o.id)))continue;
      tests.push({parts,terrain:o.id});
    }
  }
  return {tests,accept:b=>tests.every(({parts,terrain})=>!overlap(b,parts,terrain))};
}
module.exports={clearance};
