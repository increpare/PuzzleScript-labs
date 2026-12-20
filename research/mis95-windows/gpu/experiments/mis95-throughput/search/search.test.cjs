'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createSearch}=require('./search.cjs');
const mode={focus:true,path:true,breed:true,ladder:true};
function fixture(){
  const group={primary:100,controller:new AbortController()};
  const base={w:10,h:10,cells:new Int32Array(100)},programs=[{id:'add-1',program:{}}];
  const msg={transforms:programs,frozen:Array(100).fill(0)};msg.frozen[7]=1;
  const job={msg,group,ordinal:1,base,programs};
  const calls=[];
  const request=async r=>{calls.push(r);return {heat:Uint16Array.from(base.cells,(_,i)=>+(i===5)),actors:[2,2],steps:1,lines:1};};
  const core={
    runTransform(model,program,parent,frozen){
      const cells=parent.cells.slice();
      for(const i of [5,7,9,10,11,12])if(!frozen[i]&&!cells[i]){cells[i]=2;break;}
      return {...parent,cells};
    },
    cellsKey:xs=>xs.join(),boardsEqual:(x,y)=>x.cells.every((v,i)=>y.cells[i]===v),
    boardDiffCount:(x,y)=>x.cells.reduce((s,v,i)=>s+(y.cells[i]!==v),0)
  };
  const session={core,engineClient:{request},stopped:()=>false,model:{stride:1},prepared:{revision:1}};
  const baseline={baseEffort:100,result:{solution:[1]}};
  const make=(role='cpu')=>createSearch(session,{job,role},baseline,mode);
  return {base,group,job,calls,make,session,baseline};
}
test('trace runs once, path protection adds to manual locks, and the original stays immutable',async()=>{
  const {base,job,calls,group,make}=fixture(),cpu=make(),gpu=make('gpu');
  await Promise.resolve();
  assert.equal(calls.length,1);assert.equal(calls[0].op,'search_route');
  const draw=x=>x.draw({},base,job.msg.frozen,()=>.1,new Set(),'add-1');
  const candidate=draw(cpu);
  assert.equal(candidate.cells[5]+candidate.cells[7],0);assert.equal(candidate.cells[9],2);
  assert.equal(base.cells[9],0);
  assert.equal(job.msg.frozen[5],0);
  const win=(board,effort,extra={})=>cpu.feedback({board,result:{validated_original:true,refined:true,solution:[0],effort,...extra}},false);
  win(candidate,101,{validated_original:false});win(candidate,110,{bfsDeferred:true});
  assert.equal(group.search.pool.length,0);
  win(candidate,110);win(candidate,102);
  assert.equal(group.search.pool.length,1);
  const next=draw(gpu);
  assert(next.cells[9]&&next.cells[10]);assert.equal(next.cells[5]+next.cells[7],0);
  assert.equal(candidate.cells[10],0);
  assert.equal(group.search.stats.children,1);
  assert.equal(fixture().group.search,undefined);
});
test('leave manual, rule goals, sharded, explicit parents, and cheap seed runs alone',()=>{
  for(const override of [{transforms:null},{goals:{ban:[10]}},{goals:{need:[12]}},{shardCount:2},{parents:'elite'},{adaptive:true}]){
    const {make,job}=fixture();Object.assign(job.msg,override);assert.equal(make(),undefined);
  }
  const {make,baseline}=fixture();baseline.baseEffort=1;assert.equal(make(),undefined);
});
test('scout promotes a promising timeout once, never a proof or a cancelled job',async()=>{
  const {make,job,base,group,session}=fixture(),s=make();
  const caps=[],opts={refineGate:7,timeMs:200};
  const request=async(b,o)=>{
    assert.equal(b,base);assert.equal(o.refineGate,7);
    caps.push(o.primaryMaxExpanded);
    return {status:'timeout',expanded:o.primaryMaxExpanded};
  };
  group.search.quality.set(undefined,2);
  const final=await s.assess(base,opts,request);
  assert.deepEqual(caps,[135,675]);assert.equal(final.status,'timeout');
  assert.equal(group.search.stats.promotions,1);
  let count=0;
  const proof=await s.assess(base,opts,async()=>{count++;return {status:'unsolvable'};});
  assert.equal(proof.status,'unsolvable');assert.equal(count,1);
  job.ordinal=0;await s.assess(base,opts,request);
  job.ordinal=1;await s.assess(base,{...opts,primaryMaxExpanded:11},request);
  session.stopped=()=>true;await s.assess(base,opts,request);
  assert.deepEqual(caps.slice(2),[undefined,11,135]);
  assert.deepEqual(opts,{refineGate:7,timeMs:200});
});
test('a random game or untrusted solution cannot supply route facts',async()=>{
  const {session,calls,make,group}=fixture();
  session.model.usesRandom=true;make();assert.equal(calls.length,0);
  session.model.usesRandom=false;session.engineClient.request=async()=>null;
  make();await Promise.resolve();assert.equal(group.search.route,undefined);
});
