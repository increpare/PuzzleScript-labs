'use strict';
// Local checks on the measured package and the 65 cached engine models.
// No native workers or CUDA launches.
const test=require('node:test');
const assert=require('node:assert/strict');
const {deserialize}=require('node:v8');
const {fs,path,preview,verify,gallery,hash,release}=require('./common.cjs');
const models=require('../autopresets/common.cjs').data('models');
const manifest=require('./freeze.json');
const backend=path.join(preview,'backend');
const C=require(path.join(backend,'engine/src/js/mis/mis_core.js'));
const A=require(path.join(backend,'engine/src/js/mis/mis_transform_analysis.js'));
const {createSearch}=require(path.join(backend,'mis/search.cjs'));
test('only the intended backend files changed and the frozen implementation is deployed',()=>{
  assert.equal(verify(release),manifest.builds.before);
  assert.equal(verify(preview),manifest.builds.after);
  const old=require(path.join(release,'backend/assets-manifest.json')).files;
  const current=require(path.join(backend,'assets-manifest.json')).files;
  const edited=Object.fromEntries(Object.entries(current).filter(([f,h])=>old[f]!==h).map(([f,h])=>['backend/'+f,h]));
  assert.deepEqual(edited,manifest.files);
  assert.equal(hash(fs.readFileSync(path.join(__dirname,'search.cjs'))),edited['backend/mis/search.cjs']);
  for(const name of Object.keys(old))assert(name in current);
});
test('all gallery models respect manual locks, repeated bounds, layers and the immutable seed',async()=>{
  for(const p of gallery){
    const {model,facts}=deserialize(fs.readFileSync(path.join(models,p.f+'.bin')));
    const {stride}=model;
    const base={...p.job.base,cells:Int32Array.from(p.job.base.cells)};
    const programs=C.autoPresets(model,base,C.derivePresets(model,facts));
    const cert=A.sessionCertificate(model,programs.map(p=>p.program),base,{repeated:true,chooseScale:1});
    const gate=A.gate(model,cert);
    const n=base.w*base.h;
    const frozen=Uint8Array.from({length:n},(_,i)=>+(i%4===0));
    const group={controller:new AbortController()};
    const job={group,base,programs,msg:{transforms:programs,frozen}};
    // A synthetic activity mask exercises both locked and unlocked locations.
    const route={heat:Uint16Array.from(frozen,(_,i)=>+(i%3===0)),actors:new Uint16Array(model.objectCount)};
    const session={core:C,model,prepared:{revision:1},engineClient:{request:async()=>route}};
    const search=createSearch(session,{job,role:'cpu'},{baseEffort:128,result:{solution:[0]}},manifest.mode);
    await Promise.resolve();
    const rng=C.makeRng(p.seed),seen=new Set();
    for(const entry of programs){
      const b=search.draw(entry.program,base,frozen,rng,seen,entry.id);
      if(gate)assert(gate.check(b),p.title+' '+entry.id);
      for(let i=0;i<n;i++){
        if(frozen[i])for(let w=0;w<stride;w++)assert.equal(b.cells[i*stride+w],p.job.base.cells[i*stride+w]|0);
        for(const layer of model.layerObjects){
          let count=0;
          for(const id of layer)count+=Number(C.hasBit(b.cells,i,id,stride));
          assert(count<=1);
        }
      }
      seen.add(C.cellsKey(b.cells));
      // Exercise mixed parent chains. These fake scores exist only in this test.
      search.feedback({board:b,result:{effort:129,refined:true,validated_original:true,solution:[0]}},false);
    }
    const pool=group.search.pool;
    assert(pool.length<=10);
    for(let i=0;i<pool.length;i++)for(let j=0;j<i;j++)
      assert(C.boardDiffCount(pool[i].board,pool[j].board,stride)>=Math.max(2,Math.ceil(n*.02)));
    assert.deepEqual(base.cells,Int32Array.from(p.job.base.cells));
  }
});
