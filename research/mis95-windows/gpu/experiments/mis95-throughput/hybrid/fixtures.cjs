'use strict';
// Local fixtures pending the analyser export. Limit extraction to one player
// assembly, exact full overlays and equal-count moving parts on one layer.
// The numeric sum terms are trial data, never consulted by the mutator.
const {path,fs,out,read,hash,gallery,assert}=require('../search/common.cjs');
const {deserialize}=require('node:v8');
const {compile}=require('./structure.cjs');
const plan=require('./plan.json');

function fixture({model:m,facts},sums) {
  const starts=m.levels.filter(l=>l.board).map(l=>l.board);
  const name=id=>m.objects[id].display;
  const points=(b,id)=>{
    const coords=[];
    for(let i=0;i<b.w*b.h;i++)if(b.cells[i*m.stride+(id>>>5)]&(1<<(id&31)))
      coords.push([Math.floor(i/b.h),i%b.h]);
    return coords;
  };
  const movers=m.objects.filter(o=>facts.objects[o.name]?.moves&&starts.some(b=>points(b,o.id).length));
  const players=movers.filter(o=>m.playerIds.includes(o.id));
  const groups=new Map(),rest=movers.filter(o=>!players.includes(o));
  for(const o of rest){
    const covers=players.length>1&&starts.every(b=>{
      const all=new Set(players.flatMap(p=>points(b,p.id)).map(String)),at=points(b,o.id);
      return at.length===all.size&&at.every(pt=>all.has(String(pt)));
    });
    if(covers){players.push(o);continue;}
    const key=[o.layer,...starts.map(b=>points(b,o.id).length)].join('/');
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(o);
  }
  const shapes=[];
  for(const group of [players,...groups.values()]){
    if(group.length<2)continue;
    const positions=group.map(o=>points(starts[0],o.id));
    const count=Math.min(...positions.map(a=>a.length));
    if(!count||count>1&&positions.some(a=>a.length!==count))continue;
    const cells=new Map();
    positions.forEach((list,k)=>{
      for(const [x,y] of count===1?list:list.slice(0,1)){
        const key=x+','+y;
        if(!cells.has(key))cells.set(key,{dx:x,dy:y,objects:[]});
        cells.get(key).objects.push(name(group[k].id));
      }
    });
    if(cells.size<2)continue;
    const shape={cells:[...cells.values()]};
    for(const axis of ['dx','dy']){
      const min=Math.min(...shape.cells.map(c=>c[axis]));
      for(const c of shape.cells)c[axis]-=min;
    }
    const anchors=new Set();
    if(starts.every(b=>{
      const rules=compile(m,b,{shapes:[shape]});
      if(!rules.active)return false;
      for(const {anchor} of rules.locate(b))anchors.add([Math.floor(anchor/b.h),anchor%b.h].join(','));
      return true;
    })&&anchors.size>=2)shapes.push(shape);
  }
  return {shapes,sums:sums.map(row=>({terms:row.map(([id,coefficient])=>({object:name(id),coefficient}))}))};
}

function cases(importDir){
  return plan.cases.map(({f,round,sums,shapes},i)=>{
    const p=gallery.find(g=>g.f===f);
    const data=deserialize(fs.readFileSync(path.join(out,'auto-models',f+'.bin')));
    const {model}=data;
    const spec=importDir?read(path.join(importDir,f+'.json')):fixture(data,sums);
    assert.deepEqual(Array.from(model.levels.find(l=>l.index===p.level).board.cells),p.job.base.cells);
    if(!importDir)assert.equal(spec.shapes.length,shapes,p.title);
    const rules=compile(model,p.job.base,spec);
    assert(rules.active&&rules.shapes.length===spec.shapes.length,p.title+' fixture');
    const seed=round?parseInt(hash('search/replica/'+p.sha256).slice(0,8),16):p.seed;
    return {p,model,spec,seed,round,duration:plan.duration,
      arms:i%2?['hybrid','search']:['search','hybrid']};
  });
}
module.exports={cases};
