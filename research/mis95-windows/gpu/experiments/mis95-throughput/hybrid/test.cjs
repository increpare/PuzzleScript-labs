'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {compile}=require('./structure.cjs');
const {auditor}=require('./audit.cjs');
const {wrap}=require('./hybrid.cjs');

const objects=[];
for(const [id,name,layer] of [[31,'A',0],[33,'B',0],[0,'Skin',1],[35,'Heavy',1],[34,'Stop',0],[1,'Goal',2]])
  objects[id]={id,display:name,name:name.toLowerCase(),layer};
const model={stride:2,objects,layerObjects:[[31,33,34],[0,35],[1]]};
const shape={cells:[{dx:0,dy:0,objects:['A','Skin']},{dx:1,dy:0,objects:['B','Skin']}]};
const sum={terms:[{object:'Skin',coefficient:1},{object:'Heavy',coefficient:2}]};
const spec={shapes:[shape],sums:[sum]};
function edit(b,t,id,on=true){
  const k=t*2+(id>>>5);
  if(on)b.cells[k]|=1<<(id&31);
  else b.cells[k]&=~(1<<(id&31));
  return b;
}
const seed={w:5,h:2,cells:new Int32Array(20)};
for(const [t,id] of [[0,31],[0,0],[2,33],[2,0],[4,1],[6,34]])edit(seed,t,id);
const rules=compile(model,seed,spec),copy=rules.locate(seed)[0];
const check=auditor(model,seed,spec);

test('Overlapping whole translations retain other layers and leave parent untouched',()=>{
  const before=structuredClone(seed);
  const next=rules.move(seed,copy,1,0);
  assert(check(next).faithful&&rules.locate(next).length===1);
  assert(next.cells[8]&2);
  assert.equal(next.cells[0],0);
  assert.deepEqual(seed,before);
  assert(!rules.move(seed,copy,4,0));
  assert(!rules.move(seed,copy,2,0));
  for(const t of [0,2,4]){
    const frozen=new Uint8Array(10);
    frozen[t]=1;
    assert(!rules.move(seed,copy,1,0,frozen));
  }
});
test('Reject fragments, extra copies, swapped components, missing overlays and row wrap',()=>{
  const variants=[edit(structuredClone(seed),9,31),edit(structuredClone(seed),2,0,false)];
  const extra=structuredClone(seed);
  for(const [t,id] of [[1,31],[1,0],[3,33],[3,0]])edit(extra,t,id);
  variants.push(extra);
  const swapped=structuredClone(seed);
  for(const [t,id] of [[0,31],[2,33]])edit(swapped,t,id,false);
  edit(edit(swapped,2,31),0,33);
  variants.push(swapped);
  for(const b of variants){
    assert(!rules.locate(b)&&!check(b).faithful);
    // Two complete copies are a valid *new seed* but change this seed's multiplicity.
    assert.equal(compile(model,b,{shapes:[shape]}).active,b===extra);
  }
  const vertical={cells:[{dx:0,dy:0,objects:['A']},{dx:0,dy:1,objects:['B']}]};
  const wrap=edit(edit(structuredClone(seed),0,31,false),1,31);
  assert(!compile(model,wrap,{shapes:[vertical]}).active);
});
test('Weighted and modular sums derive targets from the seed and allow different representations',()=>{
  const sums=compile(model,seed,{sums:[sum]});
  const b=edit(edit(structuredClone(seed),0,0,false),2,0,false);
  assert(!sums.locate(b));
  assert(sums.locate(edit(b,2,35)));
  const mod={sums:[{terms:[{object:'Skin',coefficient:-1}],modulus:3}]};
  const parity=compile(model,seed,mod);
  const many=structuredClone(seed);
  for(const t of [3,4,5])edit(many,t,0);
  assert(parity.locate(many)&&auditor(model,seed,mod)(many).faithful);
  assert(!parity.locate(edit(many,5,0,false)));
  assert.throws(()=>compile(model,seed,{sums:[{...sum,modulus:0}]}));
  assert.throws(()=>compile(model,seed,{sums:[{terms:[{object:'missing',coefficient:1}]}]}));
});
test('Repeated pivot IDs tile without reusing shared pieces',()=>{
  const repeat={shapes:[{cells:shape.cells.map(c=>({...c,objects:['Skin']}))}]};
  const b=edit(edit(structuredClone(seed),4,0),6,0);
  const r=compile(model,b,repeat);
  assert.equal(r.locate(b).length,2);
  assert(!r.locate(edit(b,8,0)));
});
test('No spec or mismatched shape falls back. Guided state never shares Auto rewards',()=>{
  const job={base:seed,ordinal:0,group:{presetStats:{}},programs:[{id:'one'}],msg:{transforms:[1]}};
  const create=wrap((s,c)=>c.guided?'bad':{draw:()=>edit(structuredClone(seed),2,0,false),feedback(){},tag:true});
  const session={model},c={job},baseline={baseEffort:15};
  assert(create(session,c,baseline,{}).tag);
  session.hybridSpec={shapes:[{cells:[{dx:0,dy:0,objects:['Heavy']}]}]};
  assert(create(session,c,baseline,{}).tag);
  session.hybridSpec=spec;
  job.group={presetStats:{}};
  assert.equal(create(session,c,baseline,{}),undefined);
  assert.equal(c.lane,'auto');
  const g={job:{...job,ordinal:1}};
  const hooks=create(session,g,baseline,{});
  assert.equal(g.lane,'guided');
  assert.notEqual(g.guided.job.group,job.group);
  assert(!g.guided.job.group.presetStats);
  assert.equal(hooks.draw(null,seed,null,null,null,'one'),seed);
  assert.equal(job.group.guided.counts.rejected,3);
});
test('Cached authored layouts and exhaustive single-bit perturbations agree with the independent audit',()=>{
  // The archived fixtures contain the same starting grids and object IDs
  // without requiring a Windows preview build or the full gallery cache.
  for(const {model,base:original,spec} of require('./layouts.json')){
    const base=structuredClone(original);
    const rules=compile(model,base,spec),check=auditor(model,base,spec);
    assert(check(base).faithful);
    for(const obj of model.objects.filter(Boolean))for(let t=0;t<base.w*base.h;t++){
      const k=t*model.stride+(obj.id>>>5),saved=base.cells[k];
      base.cells[k]^=1<<(obj.id&31);
      assert.equal(!!rules.locate(base),check(base).faithful);
      base.cells[k]=saved;
    }
  }
});
