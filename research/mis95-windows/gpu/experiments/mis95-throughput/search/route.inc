// Run once per Auto cohort, on the engine worker. Only send the sparse
// activity measurements back, never the replay frame stack.
if(r.op==='search_route'){
 const b=board(r.board),path=r.solution;
 assert(Array.isArray(path)&&path.length&&path.length<=256&&(path.length+1)*b.cells.length<=524288);
 prepared.activateOriginal();
 if(!originalValidate(model,b,path))return null;
 const n=b.w*b.h,stride=model.stride;
 const heat=new Uint16Array(n),actors=new Uint16Array(model.objectCount);
 const frames=MISCore.replayFrames(model,b,path);
 const lines=MISCore.traceRules(model,b,path);
 const used=new Set();
 for(let t=1;t<frames.length;t++){
   const prev=frames[t-1].cells,next=frames[t].cells;
   const fresh=lines[t].some(line=>!used.has(line));
   for(const line of lines[t])used.add(line);
   for(let i=0;i<n;i++)for(let j=0;j<stride;j++){
     const k=i*stride+j;
     let word=(prev[k]^next[k])>>>0;
     if(!word)continue;
     heat[i]+=fresh?3:1;
     while(word){
       const id=j*32+31-Math.clz32(word&-word);
       actors[id]++;word&=word-1;
     }
   }
 }
 return {heat,actors,steps:path.length,lines:used.size};
}
