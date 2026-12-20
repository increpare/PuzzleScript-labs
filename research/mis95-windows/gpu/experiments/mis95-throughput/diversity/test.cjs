'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {channels,summarize,distance,separation}=require('./signature.cjs');
const {Graph}=require('./archive.cjs');
const {choose}=require('./portable.cjs');
const {goalPatches}=require('./policy.cjs');
const {compile}=require('../hybrid/structure.cjs');
const {clearance}=require('./layout.cjs');
const {chooseWithReplay}=require('./portable.cjs');

test('Lazy portable selection skips identical inputs, checks both directions and tolerates unknowns',async()=>{
  const rows=[0,0,2,3,4,5].map((s,board)=>({board,solution:[s]}));
  const calls=[];
  const {indices,replays}=await chooseWithReplay(rows,async(b,[s])=>{
    assert.notEqual(rows[b].solution[0],s);
    calls.push([b,s]);
    if(b===0)return null;
    return b===1&&s===2;
  },()=>true);
  assert.deepEqual(indices,[1,3,4,5]);
  assert.equal(replays,calls.length);
  for(const a of indices)for(const b of indices)if(a!==b)
    assert(calls.some(([x,s])=>x===a&&s===rows[b].solution[0]));
});
test('Cross-layer clearance exempts win tiles, cosmetics and authored overlaps',()=>{
  const base={w:2,h:1,cells:[1,2]};
  const objects=['left','right','post','goal','paint'].map((name,id)=>({id,name,layer:id<2?0:id}));
  const model={stride:1,objects,names:{goal:{ids:[3]}},levels:[{board:base},{board:base}],
    winText:[{a:'goal'}],backgroundLayer:1};
  const facts={objects:{post:{static:true},goal:{static:true},paint:{static:true,cosmetic:true}}};
  const spec={shapes:[{cells:[{objects:['left']},{objects:['right']}]}]};
  const check=clearance(model,facts,base,spec);
  assert(!check.accept({w:2,h:1,cells:[5,2]}));
  assert(check.accept({w:2,h:1,cells:[9,18]}));
  model.levels[1]={board:{w:2,h:1,cells:[1,6]}};
  assert(clearance(model,facts,base,spec).accept({w:2,h:1,cells:[5,2]}));
});

test('Portable selector treats missing cross-checks as unknown and rejects one-way substitutions',()=>{
  const rows=Array.from({length:5},(_,board)=>({board}));
  const wins=rows.map((_,i)=>rows.map((_,j)=>Number(i===j||i===0)));
  assert.deepEqual(choose(rows,wins,()=>true),[1,2,3,4]);
  wins[1][2]=undefined;
  assert.deepEqual(choose(rows,wins,()=>true),[1,3,4]);
  assert.deepEqual(choose(rows,[],()=>true),[0]);
});
test('A repeated goal footprint requires exact coverage and a matching win property',()=>{
  const {base:seed,model,spec}=require('../hybrid/layouts.json')[0];
  const rules=compile(model,seed,spec);
  const patches=goalPatches(model,rules,seed);
  assert.equal(patches.length,1);
  assert.equal(patches[0].patch.locate(seed).length,3);
  assert.equal(goalPatches({...model,winText:[]},rules,seed).length,0);
  const damaged=structuredClone(seed),{shape,anchor}=patches[0].patch.locate(seed)[0];
  const {offset,id}=shape.atoms[0];
  damaged.cells[(anchor+offset)*model.stride+(id>>>5)]^=1<<(id&31);
  assert.equal(goalPatches(model,rules,damaged).length,0);
});
test('A transient non-mover following the player cannot inflate interaction distance',()=>{
  const model={stride:1,playerIds:[0],backgroundLayer:3,objects:[{id:0,name:'actor'},{id:1,name:'flag'}]};
  const modes=channels(model,{objects:{flag:{created:true,destroyed:true,moves:false}}},{});
  const frames=[[3,0],[0,3]].map(cells=>({w:2,h:1,cells}));
  assert.deepEqual(summarize(model,frames,modes).tokens,[]);
});

test('Stable tokens ignore walking and cosmetic motion but retain push direction and changes of mass',()=>{
  const model={stride:2,playerIds:[0],backgroundLayer:3,objects:[]};
  const facts={objects:{}};
  for(const [id,name] of [[0,'a'],[1,'overlay'],[2,'fx'],[32,'b'],[63,'c']]){
    model.objects[id]={id,name,layer:0};
    facts.objects[name]={moves:true,cosmetic:id===2};
  }
  const spec={shapes:[{cells:[{objects:['A','overlay']}]}],sums:[{terms:[{object:'overlay'},{object:'c'}]}]};
  const modes=channels(model,facts,spec);
  const frame=(player,box,compressed=false)=>{
    const cells=new Int32Array(10);
    cells[player*2]=compressed?1:3;
    cells[((player+2)%5)*2]|=4;
    cells[box*2+1]|=1;
    if(compressed)cells[player*2+1]|=1<<31;
    return {w:5,h:1,cells};
  };
  const events=(...frames)=>summarize(model,frames,modes).tokens;
  assert.deepEqual(events(frame(0,2),frame(1,2)),[]);
  assert.deepEqual(events(frame(0,1),frame(1,2)),events(frame(0,3),frame(1,3),frame(2,3),frame(3,4)));
  assert.notDeepEqual(events(frame(0,1),frame(1,2)),events(frame(2,1),frame(1,0)));
  assert.deepEqual(events(frame(0,2),frame(1,2,true)),['1,-1/63,1']);
});
test('Reject near-identical routes or identical interactions',()=>{
  assert.equal(distance([1,2,3],[2,3,4]),2);
  assert.equal(distance([1,1,1],[]),3);
  const a={solution:[1,1,2],tokens:['a','b']};
  assert(!separation(a,{solution:[2,1,2],tokens:['c','d']}).apart);
  assert(!separation(a,{solution:[2,2,2],tokens:a.tokens}).apart);
  assert(separation(a,{solution:[2,2,2],tokens:['a','c']}).apart);
});
test('One-way wins delete an edge and the archive can replace an early choice',async()=>{
  const graph=new Graph(()=>true,async(a,b)=>a.board===0||b.board===0);
  for(let i=0;i<5;i++)await graph.add({board:i,solution:[i,i],tokens:[i]});
  assert.deepEqual(graph.best,[1,2,3,4]);
  assert(graph.stats.substitutions>0);
});
test('Lazy cross-replay agrees with exhaustive subsets after every insertion',async()=>{
  let seed=2989;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let trial=0;trial<40;trial++){
    const edges=Array.from({length:8},(_,i)=>Array.from({length:i},()=>rand()>.42));
    const graph=new Graph(()=>true,async(a,b)=>!edges[a.board][b.board]);
    for(let i=0;i<8;i++){
      await graph.add({board:i,solution:[i,i],tokens:[i]});
      let max=0;
      for(let bits=1;bits<2<<(i);bits++){
        const ids=Array.from({length:i+1},(_,k)=>k).filter(k=>bits&(1<<k));
        if(ids.every(k=>ids.every(j=>j>=k||edges[k][j])))max=Math.max(max,ids.length);
      }
      assert.equal(graph.best.length,max);
    }
  }
});
