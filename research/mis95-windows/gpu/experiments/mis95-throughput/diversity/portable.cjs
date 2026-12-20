'use strict';
// For a ranked shelf of at most eight validated candidates. wins[i][j]
// means the saved inputs from j win board i. A missing replay is unknown.
// Return indices in shelf order, breaking ties in favour of earlier entries.
function choose(rows,wins,different,limit=4){
  if(rows.length>8)throw new RangeError('Use at most eight finalists');
  let best=[];
  const lost=value=>value===0||value===false;
  function compatible(i,j){
    return different(rows[i].board,rows[j].board)&&
      lost(wins[i]?.[j])&&lost(wins[j]?.[i]);
  }
  function visit(chosen,start){
    if(chosen.length>best.length)best=chosen;
    if(best.length>=limit)return;
    for(let i=start;i<rows.length;i++){
      if(chosen.length+rows.length-i<=best.length)return;
      if(chosen.every(j=>compatible(i,j)))visit([...chosen,i],i+1);
    }
  }
  visit([],0);
  return best;
}
// Try the highest-ranked still-possible quartet. One positive substitution
// permanently removes an edge. A pair is returned only after two explicit
// negatives. Reuse answers across retries, never across level edits.
async function chooseWithReplay(rows,validate,different,limit=4){
  if(rows.length>8)throw new RangeError('Use at most eight finalists');
  const paths=rows.map(row=>JSON.stringify(row.solution));
  const wins=paths.map(key=>paths.map(other=>Number(key===other)));
  const known=new Set();
  let replays=0;
  for(;;){
    const indices=choose(rows,wins,different,limit);
    let retry=false;
    outer:for(let i=1;i<indices.length;i++)for(let j=0;j<i;j++){
      const a=indices[i],b=indices[j],key=a*8+b;
      if(known.has(key))continue;
      for(const [x,y] of [[a,b],[b,a]]){
        const valid=await validate(rows[x].board,rows[y].solution);
        replays++;
        if(valid!==false){
          // A timeout or unknown result also disqualifies this pair.
          wins[x][y]=1;retry=true;break outer;
        }
      }
      known.add(key);
    }
    if(!retry)return {indices,replays};
  }
}
module.exports={choose,chooseWithReplay};
