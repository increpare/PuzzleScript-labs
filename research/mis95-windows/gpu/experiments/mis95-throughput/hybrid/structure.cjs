'use strict';
// This is a starting-board preference only. No facts are sent to the solver.
const assert=require('node:assert/strict');

function compile(model,seed,spec) {
  const {w,h}=seed,{stride,objects,layerObjects}=model;
  const n=w*h;
  const word=(tile,id)=>tile*stride+(id>>>5);
  const bit=id=>1<<(id&31);
  const has=(b,t,id)=>b.cells[word(t,id)]&bit(id);
  const names=new Map();
  for(const o of objects)if(o)names.set(o.display??o.name,o.id);
  function resolve(name) {
    const id=names.get(name)??model.names?.[String(name).toLowerCase()]?.ids?.[0];
    const obj=objects[id];
    assert(obj&&typeof name==='string'&&obj.name.toLowerCase()===name.toLowerCase(),
      'Expected a concrete model object '+name);
    return id;
  }
  function index(board,ids) {
    const map=new Map();
    for(const id of ids){
      const tiles=new Set();
      for(let t=0;t<n;t++)if(has(board,t,id))tiles.add(t);
      map.set(id,tiles);
    }
    return map;
  }
  function shapeOf({cells}) {
    const atoms=[],layers=new Set(),ids=new Set();
    for(const {dx,dy,objects:labels} of cells){
      assert(Number.isInteger(dx)&&dx>=0&&Number.isInteger(dy)&&dy>=0&&labels.length);
      for(const label of labels){
        const id=resolve(label),layer=objects[id].layer,key=[dx,dy,layer].join('/');
        assert(!layers.has(key),'Shape has a collision');
        layers.add(key);
        atoms.push({dx,dy,id,layer,offset:dx*h+dy});
        ids.add(id);
      }
    }
    assert(atoms.length&&atoms.some(a=>a.dx===0)&&atoms.some(a=>a.dy===0));
    atoms.sort((a,b)=>a.dx-b.dx||a.dy-b.dy);
    return {atoms,ids,width:1+Math.max(...atoms.map(a=>a.dx)),height:1+Math.max(...atoms.map(a=>a.dy))};
  }
  // With fixed translations the least remaining occurrence of the first
  // atom determines the next anchor, even when its ID occurs several times.
  function tile(shape,positions) {
    const {atoms,ids,width,height}=shape;
    const remaining=new Map();
    for(const id of ids)remaining.set(id,new Set(positions.get(id)));
    const anchors=[],pivot=atoms[0];
    for(const t of remaining.get(pivot.id)){
      const x=Math.floor(t/h)-pivot.dx,y=t%h-pivot.dy;
      if(x<0||y<0||x+width>w||y+height>h)return null;
      const anchor=x*h+y;
      for(const a of atoms)if(!remaining.get(a.id).delete(anchor+a.offset))return null;
      anchors.push(anchor);
    }
    for(const rest of remaining.values())if(rest.size)return null;
    return anchors;
  }
  const shapes=[];
  for(const item of spec.shapes??[]){
    const shape=shapeOf(item);
    const starts=tile(shape,index(seed,shape.ids));
    if(starts?.length)shapes.push({...shape,count:starts.length});
  }
  const sums=(spec.sums??[]).map(({terms,modulus})=>{
    assert(terms.length&&(modulus==null||Number.isSafeInteger(modulus)&&modulus>0));
    const weights=terms.map(({object,coefficient})=>{
      assert(Number.isSafeInteger(coefficient));
      return [resolve(object),coefficient];
    });
    assert(weights.reduce((total,[,c])=>total+Math.abs(c)*n,0)<=Number.MAX_SAFE_INTEGER);
    function value(positions){
      const sum=weights.reduce((v,[id,c])=>v+c*positions.get(id).size,0);
      if(!modulus)return sum;
      const r=sum%modulus;
      return r<0?r+modulus:r;
    }
    const ids=weights.map(([id])=>id);
    return {ids,value,target:value(index(seed,ids))};
  });
  const ids=new Set([...shapes.flatMap(s=>[...s.ids]),...sums.flatMap(s=>s.ids)]);
  function locate(board){
    if(board.w!==w||board.h!==h||board.cells.length!==n*stride)return null;
    const pos=index(board,ids);
    for(const sum of sums)if(sum.value(pos)!==sum.target)return null;
    const copies=[];
    for(const shape of shapes){
      const anchors=tile(shape,pos);
      if(anchors?.length!==shape.count)return null;
      for(const anchor of anchors)copies.push({shape,anchor});
    }
    return copies;
  }
  function move(board,{shape,anchor},x,y,frozen){
    if(x<0||y<0||x+shape.width>w||y+shape.height>h)return null;
    const dest=x*h+y;
    if(dest===anchor)return null;
    const result={w,h,cells:new Int32Array(board.cells)};
    for(const {offset,id} of shape.atoms){
      if(frozen?.[anchor+offset]||frozen?.[dest+offset])return null;
      result.cells[word(anchor+offset,id)]&=~bit(id);
    }
    // Clear the entire source first to allow translations over its old cells.
    for(const {offset,id,layer} of shape.atoms){
      const t=dest+offset;
      for(const other of layerObjects[layer])if(has(result,t,other))return null;
      result.cells[word(t,id)]|=bit(id);
    }
    return result;
  }
  function translate(board,frozen,rng,seen,key) {
    const copies=locate(board);
    if(!copies?.length)return null;
    const start=Math.floor(rng()*copies.length);
    for(let i=0;i<Math.min(4,copies.length);i++){
      const copy=copies[(i+start)%copies.length];
      const cols=w-copy.shape.width+1,rows=h-copy.shape.height+1;
      const count=cols*rows,first=Math.floor(rng()*count);
      for(let j=0;j<Math.min(24,count);j++){
        const t=(first+j)%count;
        const candidate=move(board,copy,Math.floor(t/rows),t%rows,frozen);
        if(candidate&&!seen.has(key(candidate.cells))&&locate(candidate))return candidate;
      }
    }
    return null;
  }
  return {active:!!(shapes.length||sums.length),shapes,sums,locate,move,translate};
}
module.exports={compile};
