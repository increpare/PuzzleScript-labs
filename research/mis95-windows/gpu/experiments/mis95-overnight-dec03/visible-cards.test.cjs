'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {installVisibleCards,summarizeViewport}=require('./visible-cards.cjs');

test('clipped, covered and zero-size board canvases are excluded',()=>{
  const bounds=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
  const boxes=[bounds(20,20,20,20),bounds(45,30,20,20),bounds(40,40,0,10),bounds(20,45,20,14)];
  const nodes=boxes.map(box=>{
    const canvas={getBoundingClientRect:()=>box};
    return {canvas,querySelector:()=>canvas};
  });
  const env={window:{},innerWidth:100,innerHeight:100,document:{
    elementFromPoint:(x,y)=>y>=45&&x>30?{}:nodes.find((n,i)=>x>=boxes[i].left&&x<=boxes[i].right&&y>=boxes[i].top&&y<=boxes[i].bottom)?.canvas}};
  vm.runInNewContext('('+installVisibleCards.toString()+')()',env);
  const pane={getBoundingClientRect:()=>bounds(10,10,52,52),clientLeft:1,clientTop:1,
    clientWidth:50,clientHeight:50,scrollLeft:0,scrollTop:0};
  const result=env.window.__mis95VisibleCards(pane,nodes.map((node,i)=>[i,4,node]));
  assert.deepEqual(Array.from(result.visible,row=>row[0]),[0]);
});

test('four boards must qualify in one viewport snapshot and misses stay misses',()=>{
  const records=[0,1,2,3,4].map(v=>({board:{w:2,h:1,cells:[v,v]},solution:[1]}));
  const snap=(time,indices)=>({viewportMs:time,viewport:{visible:indices.map(i=>[i,i===4?1:3,2,2,12,12]),
    clip:[0,0,20,20],scroll:[0,0],screen:[20,20]}});
  const frames=[snap(400,[0,1,4]),snap(800,[2,3])];
  assert.equal(summarizeViewport(frames,records,2,90000).fourthMs,null);
  frames.push(snap(16000,[0,1,2,3]),snap(90001,[4]));
  const r=summarizeViewport(frames,records,2,90000);
  assert.equal(r.fourthMs,16000);
  assert.equal(r.witness.boards.length,4);
  assert.equal(r.harderAt15,4);
  assert.deepEqual(r.thirds,[4,0,0]);
});
