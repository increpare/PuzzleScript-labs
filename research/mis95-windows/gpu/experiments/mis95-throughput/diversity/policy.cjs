'use strict';
const {separation}=require('./signature.cjs');
const {compile}=require('../hybrid/structure.cjs');
const translate='@hybrid/translate';

// For "all A on B", a multi-cell B can sometimes explain an exact tiling
// of single-object A goals. Only use such complete goal patches as edits.
function goalPatches(model,rules,seed){
  const patches=[];
  for(const win of model.winText??[]){
    const goal=model.names[win.a],actors=model.names[win.b]?.ids;
    if(win.quant!=='all'||goal?.kind!=='object'||!actors?.length)continue;
    const marker=model.objects[goal.ids[0]];
    if(marker.layer===model.backgroundLayer||actors.includes(marker.id))continue;
    for(const shape of rules.shapes){
      const atoms=shape.atoms.filter(a=>actors.includes(a.id));
      if(atoms.length<2||atoms.length!==shape.atoms.length||!atoms.every(a=>a.layer===atoms[0].layer))continue;
      const layer=atoms[0].layer;
      if(layer===marker.layer)continue;
      const cells=atoms.map(({dx,dy})=>({dx,dy,objects:[marker.display??marker.name]}));
      const patch=compile(model,seed,{shapes:[{cells}]});
      if(!patch.active)continue;
      const blockers=model.layerObjects[layer].filter(id=>!actors.includes(id)&&!model.movers?.[model.objects[id].name]);
      patches.push({patch,blockers});
    }
  }
  return patches;
}

function policy(live,rules,seed){
  const {core,model}=live;
  const patches=goalPatches(model,rules,seed);
  const pool=[],credits=[];
  const stats={novel:0,reused:0,translated:0,intercept:0,credited:0,repeat:0,patches:patches.length,goalMoves:0};
  const pick=(a,rng)=>a[Math.floor(rng()*a.length)];
  let active=true;
  function reward(row,improved){
    if(row.lane!=='guided')return;
    const similar=pool.findIndex(prev=>!separation(prev,row).apart);
    if(similar>=0&&!improved){
      stats.repeat++;
      if(row.effort>pool[similar].effort)pool[similar]=row;
      return;
    }
    stats.novel++;
    if(similar>=0)pool.splice(similar,1);
    pool.unshift(row);
    if(pool.length>12)pool.pop();
    if(row.origin){
      credits.push(row.origin);
      if(credits.length>8)credits.shift();
    }
  }
  function select(groups,tick){
    if(!active)return -1;
    // Keep an explicit share for the rigid translation arm, even if early
    // wall edits dominate the regular effort-based hit list.
    if(rules.shapes.length&&tick%6===1)return groups.findIndex(g=>g.id===translate);
    if(credits.length&&tick%4===0){
      stats.credited++;
      return groups.findIndex(g=>g.id===credits[(tick/4)%credits.length]);
    }
    return -1;
  }
  function parent(rng){
    if(!active||!pool.length||rng()>=.54)return;
    stats.reused++;
    return pick(pool,rng);
  }
  function propose(id,program,parent,trace,route,frozen,rng,seen){
    if(!active)return null;
    if(id===translate){
      if(patches.length&&rng()<.45){
        const {patch,blockers}=pick(patches,rng);
        const groups=patch.locate(parent);
        for(let i=0;i<16&&groups?.length;i++){
          const copy=pick(groups,rng);
          const x=Math.floor(copy.anchor/parent.h)+Math.floor(rng()*5)-2;
          const y=copy.anchor%parent.h+Math.floor(rng()*5)-2;
          const b=patch.move(parent,copy,x,y,frozen);
          if(!b||seen.has(core.cellsKey(b.cells)))continue;
          if(copy.shape.atoms.some(a=>blockers.some(id=>
            b.cells[(x*b.h+y+a.offset)*model.stride+(id>>>5)]&(1<<(id&31)))))continue;
          if(patch.locate(b)&&rules.locate(b)){stats.goalMoves++;return b;}
        }
      }
      // Try short translations as well as unconstrained relocations.
      if(rng()<.72){
        const copies=rules.locate(parent);
        for(let i=0;i<12&&copies?.length;i++){
          const copy=pick(copies,rng);
          const x=Math.floor(copy.anchor/parent.h),y=copy.anchor%parent.h;
          const dx=Math.floor(rng()*5)-2,dy=Math.floor(rng()*5)-2;
          const b=rules.move(parent,copy,x+dx,y+dy,frozen);
          if(b&&!seen.has(core.cellsKey(b.cells))&&rules.locate(b)){
            stats.translated++;return b;
          }
        }
      }
      return null;
    }
    if(!/^(walls-|add-|remove-|mover-|swap-)/.test(id)||(!trace&&!route)||rng()>.72)return null;
    const heat=trace?.touch??route.heat;
    let best=null,score=0;
    for(let i=0;i<4;i++){
      const board=core.runTransform(model,program,parent,frozen,rng);
      if(seen.has(core.cellsKey(board.cells))||!rules.locate(board))continue;
      let touches=0;
      for(let t=0;t<heat.length;t++)for(let j=0;j<model.stride;j++){
        const k=t*model.stride+j;
        if(parent.cells[k]!==board.cells[k]){
          if(heat[t])touches++;
          if(trace?.mechanic[t])touches+=2;
          break;
        }
      }
      if(touches>score){best=board;score=touches;}
    }
    if(best)stats.intercept++;
    return best;
  }
  return {reward,select,parent,propose,finish(){active=false;},
    snapshot:()=>({...stats,slots:pool.length,credits:credits.slice()})};
}
module.exports={goalPatches,policy};
