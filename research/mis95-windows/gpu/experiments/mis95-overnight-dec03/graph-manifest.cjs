'use strict';
const {fs,path,work,host,engine,fixture,read}=require('./paths.cjs');
const assert=require('node:assert/strict');
const {WorkerClient}=require(path.join(host,'worker-client.cjs'));
const out=path.join(work,'reference-graphs');
async function main(){
 const ids=read(path.join(out,'identities.json'));assert.equal(ids.length,144);
 const families=[];
 for(let f=0;f<6;f++){
  const source=fs.readFileSync(path.join(fixture,'game'+f+'.txt'),'utf8');
  const native=new WorkerClient(path.join(host,'engine-worker.cjs'),{engine});
  const compiler=new WorkerClient(path.join(host,'compiler-worker.cjs'),{reference:path.join(engine,'typescript')});
  try{
   const prepared=await native.request({op:'compile',source});
   const model=await compiler.request({op:'compile',source:prepared.source});
   const mapping=new Map(model.objects.filter(Boolean).map(o=>[o.name,o.id]));
   const full=Array(model.stride).fill(0);
   for(const id of mapping.values())full[id>>>5]=(full[id>>>5]|(1<<(id&31)))>>>0;
   const cases=ids.filter(x=>x.f===f);assert.equal(cases.length,24);
   const original=cases[0].original;
   const objects=original?prepared.original.objects:prepared.solver.objects;
   const map=Array.from(objects,(o,i)=>{
    const solver=original?prepared.solver.objects[prepared.idMap[i]]:o;
    return solver?mapping.get(solver.name)??0xffffffff:0xffffffff;
   });
   const shapes=new Map();
   for(const {i,original:nativeOriginal} of cases){
    assert.equal(nativeOriginal,original);const graph=path.join(out,'f'+f+'-'+i+'.bin');
    const header=Buffer.alloc(28);const fd=fs.openSync(graph,'r');
    try{assert.equal(fs.readSync(fd,header,0,28,0),28);}finally{fs.closeSync(fd);}
    assert.equal(header.readUInt32LE(0),0x3147534d);assert.equal(header.readUInt32LE(8),1,'history-dependent edges at '+f+'/'+i);
    const size=header.readUInt32LE(12)+'x'+header.readUInt32LE(16);
    const ir=path.join(work,'fixed-warp',f+'-scalar-0-64','score',size+'.json');assert(fs.existsSync(ir),ir);
    if(!shapes.has(size)){const entry={id:f,ir,map,full,cases:[]};shapes.set(size,entry);families.push(entry);}
    shapes.get(size).cases.push({index:i,graph,physical:false});
   }
  }finally{await Promise.all([native.close(),compiler.close()]);}
 }
 const write=(f,data)=>fs.writeFileSync(path.join(work,f),JSON.stringify({families:data}));
 write('graph-oracle.json',families);
 const count=Number(process.env.MIS95_GRAPH_PHYSICAL_COUNT??4);assert(Number.isInteger(count)&&count>=1&&count<=24);
 write('graph-physical.json',families.map(f=>({...f,cases:f.cases.filter(c=>c.index<count).map(c=>({...c,physical:true}))})).filter(f=>f.cases.length));
}
main().catch(e=>{console.error(e);process.exitCode=1;});

