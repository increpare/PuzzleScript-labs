'use strict';

// Ignore graphics, background and the player's own walking. For assemblies
// attached to the player record count changes only (e.g. compression).
function channels(model,facts,spec){
  const players=new Set(model.playerIds),attached=new Set();
  const names=new Map(model.objects.filter(Boolean).map(o=>[o.name.toLowerCase(),o.id]));
  for(const s of spec.shapes??[]){
    const ids=s.cells.flatMap(c=>c.objects.map(n=>names.get(n.toLowerCase())));
    if(ids.some(id=>players.has(id)))for(const id of ids)attached.add(id);
  }
  for(const s of spec.sums??[]){
    const ids=s.terms.map(t=>names.get(t.object.toLowerCase()));
    if(ids.some(id=>attached.has(id)))for(const id of ids)attached.add(id);
  }
  const modes=new Uint8Array(model.objects.length);
  for(const o of model.objects)if(o&&!players.has(o.id)&&o.layer!==model.backgroundLayer){
    const f=facts.objects[o.name];
    // A created/destroyed flag may follow a player without being a mover.
    // Its position is bookkeeping. Count changes can still mark an event.
    if(f&&!f.cosmetic&&(f.moves||f.created||f.destroyed))modes[o.id]=attached.has(o.id)||!f.moves?1:2;
  }
  return modes;
}

// A token represents one turn affecting tracked puzzle objects. Net motion
// and count changes are invariant to absolute position and walking delays.
function summarize(model,frames,modes){
  const {w,h}=frames[0],{stride}=model;
  const tokens=[],touch=new Uint8Array(w*h),mechanic=new Uint8Array(w*h);
  for(let i=1;i<frames.length;i++){
    const prev=frames[i-1].cells,next=frames[i].cells;
    const changes=new Map();
    for(let k=0;k<prev.length;k++){
      let bits=prev[k]^next[k];
      if(!bits)continue;
      const tile=Math.floor(k/stride);
      while(bits){
        const mask=bits&-bits,id=(k%stride)*32+31-Math.clz32(mask);
        bits^=mask;
        if(!modes[id]){
          if(model.playerIds.includes(id))touch[tile]=1;
          continue;
        }
        let d=changes.get(id);
        if(!d){d=[0,0,0,0];changes.set(id,d);}
        const sign=(next[k]&mask)?1:-1;
        d[0]+=sign;d[1]+=sign*Math.floor(tile/h);d[2]+=sign*(tile%h);d[3]++;
        if(modes[id]===2)mechanic[tile]=1;
      }
    }
    const turn=[];
    for(const id of [...changes.keys()].sort((a,b)=>a-b)){
      const [n,x,y,count]=changes.get(id);
      if(n)turn.push([id,n]);
      else if(modes[id]===2)turn.push([id,0,x,y,count]);
    }
    if(turn.length)tokens.push(turn.map(a=>a.join(',')).join('/'));
  }
  return {tokens,touch,mechanic};
}

// Levenshtein distance. Both inputs are capped at 256 for the live archive.
function distance(a,b){
  const row=Uint16Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    let diagonal=row[0];
    row[0]=i;
    for(let j=1;j<=b.length;j++){
      const old=row[j];
      row[j]=Math.min(old+1,row[j-1]+1,diagonal+Number(a[i-1]!==b[j-1]));
      diagonal=old;
    }
  }
  return row[b.length];
}

function separation(a,b){
  const inputs=distance(a.solution,b.solution),events=distance(a.tokens,b.tokens);
  const inputMax=Math.max(a.solution.length,b.solution.length);
  const eventMax=Math.max(a.tokens.length,b.tokens.length);
  return {inputs,events,apart:inputs>=Math.max(2,Math.ceil(.15*inputMax))&&
    events>=Math.max(1,Math.ceil(.20*eventMax))};
}
module.exports={channels,summarize,distance,separation};
