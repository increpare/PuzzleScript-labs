'use strict';
const {fs,path,work}=require('./paths.cjs'),{exclusive}=require('./reserve.cjs'),assert=require('node:assert/strict');
function graph(file){
 const bytes=fs.readFileSync(file);let at=0;
 const num=()=>{const v=bytes.readInt32LE(at);at+=4;return v;};
 assert.equal(num(),0x3147534d);assert.equal(num(),1);assert.equal(num(),1);
 const w=num(),h=num(),count=num(),words=num();
 for(let lane=0;lane<2;lane++){
  at+=16;
  for(let seq=0;seq<3;seq++){const length=num();at+=length*4;}
 }
 const nodes=[];for(let i=0;i<count;i++){
  const ranks=[num(),num()],edges=Array.from({length:5},num),board=bytes.toString('base64',at,at+words*4);at+=words*4;
  nodes.push({board,edges,ranks});
 }
 assert.equal(at,bytes.length);return {nodes,w,h,words};
}
function study(f,order){
 const store=new Map(),reports=[],cacheSizes=[4096,32768,131072],lru=cacheSizes.map(()=>new Map()),hits=cacheSizes.map(()=>0);
 let requests=0,saved=0,conflicts=0,repeatRoots=0,rootEdges=0,rootHits=0;
 for(const i of order){
  const g=graph(path.join(work,'reference-graphs','f'+f+'-'+i+'.bin'));let localHits=0,seenRoot=false;
  for(const [index,n] of g.nodes.entries())for(let action=0;action<5;action++){
   const to=n.edges[action];if(to===-1)continue;
   const dest=to<0?to:g.nodes[to].board;
   const key=g.w+'x'+g.h+':'+n.board+'/'+action;
   requests++;if(index===0)rootEdges++;
   if(store.has(key)){saved++;localHits++;if(index===0){rootHits++;seenRoot=true;}if(store.get(key)!==dest)conflicts++;}else store.set(key,dest);
   for(const [k,c] of lru.entries()){
    if(c.delete(key))hits[k]++;c.set(key,true);if(c.size>cacheSizes[k])c.delete(c.keys().next().value);
   }
  }
  repeatRoots+=Number(seenRoot);reports.push({i,states:g.nodes.length,repeated:localHits});
 }
 return {f,requests,saved,conflicts,repeatRoots,rootEdges,rootHits,unique:store.size,hitsByCapacity:Object.fromEntries(cacheSizes.map((n,k)=>[n,hits[k]])),reports};
}
exclusive('cross-candidate turn reuse',async()=>{
 const order=Array.from({length:24},(_,i)=>i),rows=[];
 for(let f=0;f<6;f++){const a=study(f,order),b=study(f,order.slice().reverse());assert.equal(a.saved,b.saved);rows.push({forward:a,reverse:b});console.log(f,a.requests,a.saved,a.conflicts,a.rootHits);}
 fs.writeFileSync(path.join(work,'cross-root.json'),JSON.stringify(rows,null,2));
}).catch(e=>{console.error(e);process.exitCode=1;});

