'use strict';

// These run inside the actual packaged renderer during a diagnostic click.
// Follow board identities across the CPU/GPU IPC boundary and card ranking.
function install({threshold,budget}) {
  const stages=()=>({messages:0,distinct:0,harderMessages:0,distinctHarder:0,firstHarder:0,displayedHarder:0});
  const byRole={cpu:stages(),gpu:stages()},boards=new Map(),proofs=[];
  const sampled={cpu:0,gpu:0},key=b=>b.w+'x'+b.h+'|'+Int32Array.from(b.cells);
  let start,active=false,invalid=0,unexpected=0;
  const button=document.querySelector('#gen-btn');
  function click(){
    if(start===undefined){start=performance.now();active=true;}
    else active=false;
  }
  button.addEventListener('click',click,true);
  const unsubscribe=misNativeBackend.onEvent(({message:m})=>{
    if(!active || m.type!=='candidate' || performance.now()-start>budget)return;
    const stats=byRole[m.role];
    if(!stats){unexpected++;return;}
    stats.messages++;
    if(!m.result?.validated_original || m.result.status!=='solved'){invalid++;return;}
    const id=key(m.board),flag=m.role==='cpu'?1:2;
    let b=boards.get(id);
    if(!b){b={roles:0,harderRoles:0,first:null};boards.set(id,b);}
    if(!(b.roles&flag)){stats.distinct++;b.roles|=flag;}
    if(m.result.effort<threshold)return;
    stats.harderMessages++;
    if(!(b.harderRoles&flag)){stats.distinctHarder++;b.harderRoles|=flag;}
    if(!b.first){
      b.first=m.role;stats.firstHarder++;
      if(sampled[m.role]<4){
        proofs.push({board:m.board,solution:m.result.solution.slice()});sampled[m.role]++;
      }
    }
  });
  window.__mis95BoardFunnel=shown=>{
    unsubscribe();button.removeEventListener('click',click,true);
    let uncredited=0;
    for(const board of shown){
      const owner=boards.get(key(board))?.first;
      if(owner)byRole[owner].displayedHarder++;else uncredited++;
    }
    let sharedHarder=0;
    for(const board of boards.values())if(board.harderRoles===3)sharedHarder++;
    return {byRole,sharedHarder,uncredited,invalid,unexpected,distinctBoards:boards.size,proofs};
  };
}
function finish(shown){
  try{return window.__mis95BoardFunnel(shown);}
  finally{delete window.__mis95BoardFunnel;}
}
module.exports={install,finish};
