'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {spreadOptions,nearerTransform}=require('./atlas-origin-study.cjs');
const {creditedPresets,installFeedback}=require('./atlas-preset-feedback.cjs');
const {path,root}=require('./paths.cjs');

test('spreading preserves all authored programs and leaves the original order available to other workers',()=>{
  const programs=Object.freeze(['a','b','c'].map(id=>Object.freeze({id,program:{id}})));
  const common={programs,program:programs[0].program,frozen:[1,0,1]};
  for(let epoch=1;epoch<=8;epoch++){
    const assigned=spreadOptions({...common,generationEpoch:epoch});
    assert.equal(assigned.program,programs[(epoch-1)%3].program);
    assert.equal(assigned.frozen,common.frozen);
    assert.deepEqual(new Set(assigned.programs),new Set(programs));
    assert.deepEqual(programs.map(p=>p.id),['a','b','c']);
  }
  const single={program:programs[0].program,programs:null};
  assert.equal(spreadOptions(single),single);
});

test('only mutually distinct validated harder choices earn credit, GPU choices can fill the quartet',()=>{
  const state=creditedPresets(10);
  const b=n=>({w:4,h:1,cells:[0,1,2,3].map(i=>(n>>i)&1)});
  const solved={status:'solved',validated_original:true,effort:11};
  assert.equal(state.consider(b(3),{...solved,effort:10},'x'),false);
  assert.equal(state.consider(b(3),{...solved,validated_original:false},'x'),false);
  assert.equal(state.consider(b(3),solved,'a'),true);
  assert.equal(state.consider(b(7),solved,'b'),false);
  assert.equal(state.consider(b(12),solved,'b'),true);
  assert.equal(state.preferred(),'a');
  assert.equal(state.consider(b(5),solved,'b'),true);
  assert.equal(state.preferred(),'b');
  assert.equal(state.consider(b(10),solved),true);
  assert.equal(state.preferred(),undefined);
  assert.equal(state.consider(b(0),solved,'c'),false);
});

test('near selection returns one actual draw with a nonzero edit, preserves ties and forwards the same parent and locks',()=>{
  const base={cells:[1,1,1,1]},locks=[1,0,0,0],model={stride:1},program={},rng=()=>0;
  for(const [a,b,winner] of [[[1,0,0,0],[1,1,1,0],1],[[1,1,1,0],[1,0,1,1],0],[[1,1,1,1],[1,1,0,1],1],[[1,0,1,1],[1,1,1,1],0]]){
    const draws=[{cells:a},{cells:b}], stats={extraDraws:0,secondChosen:0};
    let count=0;
    const core={runTransform(...args){assert.deepEqual(args,[model,program,base,locks,rng]);return draws[count++];},
      boardDiffCount:(x,y)=>x.cells.filter((cell,i)=>y.cells[i]!==cell).length};
    assert.equal(nearerTransform(core,stats,model,program,base,locks,rng),draws[winner]);
    assert.deepEqual(stats,{extraDraws:1,secondChosen:winner});
  }
});

test('before any qualifying result, the feedback hook preserves the packaged generator’s candidate stream',async()=>{
  const backend=path.join(root,'build/mis95-first-cards-combined/win-unpacked/resources/app/backend');
  const engine=path.join(backend,'engine/src/js/mis'), core=require(path.join(engine,'mis_core.js'));
  const fakeCore={...core,runTransform:(_m,program,_base,_locks,rng)=>({w:2,h:1,cells:Int32Array.of(1+Math.floor(rng()*100),program.tag)})};
  const {loadAsyncGenerator}=require(path.join(backend,'tools/async-mis-generator.cjs'));
  const adapted=loadAsyncGenerator(path.join(engine,'mis_generator.js'),fakeCore,performance,{boundedDiscovery:true});
  const live={adapted,core:fakeCore,entries:new Map([['job',{msg:{seed:2}}]]),onCandidate(){}};
  const programs=[{id:'one',program:{statements:[],tag:1}},{id:'two',program:{statements:[],tag:2}}];
  const opts={id:'job',seed:2,workClock:true,programs,program:programs[0].program,model:{stride:1},base:{w:2,h:1,cells:Int32Array.of(0,0)},
    baseEffort:10,backend:{assess:async()=>({status:'solved',validated_original:true,effort:5,expanded:9,refined:false})}};
  const control=adapted.generator.create(opts);
  installFeedback({live,decision:{effort:10}});
  const experimental=adapted.generator.create(opts);
  for(let i=0;i<32;i++) {
    const [a,b]=await Promise.all([control.step(),experimental.step()]);
    assert.deepEqual(a&&[...a.board.cells],b&&[...b.board.cells]);
    assert.equal(a?.result.effort,b?.result.effort);
  }
});
