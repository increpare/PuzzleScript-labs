'use strict';
const assert = require('node:assert/strict');

// Count visually different qualifying options in arrival order. Tile distance
// is a structural measure. Two different boards may still play identically.
function differsBy(a,b,minimum) {
  if(a.w!==b.w || a.h!==b.h) return true;
  const stride=a.cells.length/(a.w*a.h);assert.equal(a.cells.length,b.cells.length);
  let different=0;
  for(let i=0;i<a.cells.length;i+=stride) {
    for(let w=0;w<stride;w++)if((a.cells[i+w]|0)!==(b.cells[i+w]|0)){
      if(++different>=minimum)return true;
      break;
    }
  }
  return false;
}
function varietyTracker(bases) {
  const byId=new Map(bases.map(b=>[b.id,{threshold:b.threshold,boards:[],fourth:null}]));
  return {
    add(e) {
      const state=byId.get(e.id);assert(state);
      if(state.boards.length===4 || e.r.effort<state.threshold)return;
      const board=e.board;
      const min=Math.max(2,Math.ceil(board.w*board.h*0.02));
      if(state.boards.every(old=>differsBy(old,board,min))) {
        state.boards.push(board);
        if(state.boards.length===4)state.fourth=e.ms;
      }
    },
    results() { return Array.from(byId,([id,s])=>({id,shown:s.boards.length,fourth:s.fourth})); }
  };
}
// Displayed cards are few enough to test every mutually different quartet.
// As each card arrives, look for a triangle among its earlier different cards.
function firstDisplayedQuartet(records,threshold) {
  const prior = [], links = [];
  for (const record of records) {
    if(record.effort<threshold)continue;
    const min=Math.max(2,Math.ceil(record.board.w*record.board.h*0.02));
    const neighbors=new Set();
    for(let i=0;i<prior.length;i++)if(differsBy(prior[i].board,record.board,min))neighbors.add(i);
    for(const c of neighbors)for(const b of links[c]){
      if(!neighbors.has(b))continue;
      for(const a of links[b])if(neighbors.has(a) && links[c].has(a))
        return {fourth:record.ms,examples:[prior[a],prior[b],prior[c],record]};
    }
    prior.push(record);
    links.push(neighbors);
  }
  return {fourth:null,examples:[]};
}
module.exports={differsBy,varietyTracker,firstDisplayedQuartet};
