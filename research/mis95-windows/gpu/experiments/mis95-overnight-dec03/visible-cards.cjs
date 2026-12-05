'use strict';

// Installed in the packaged renderer for the sustained comparison. Keep the
// normal ranking, scroll position and window size. A cropped canvas is excluded.
function installVisibleCards() {
  window.__mis95VisibleCards = (pane,nodes) => {
    const paneBox=pane.getBoundingClientRect();
    const left=Math.max(0,paneBox.left+pane.clientLeft);
    const top=Math.max(0,paneBox.top+pane.clientTop);
    const right=Math.min(innerWidth,paneBox.left+pane.clientLeft+pane.clientWidth);
    const bottom=Math.min(innerHeight,paneBox.top+pane.clientTop+pane.clientHeight);
    const visible=[];
    for (const [index,effort,node] of nodes) {
      const canvas=node.querySelector('canvas');
      if (!canvas) continue;
      const box=canvas.getBoundingClientRect();
      if (box.width<2 || box.height<2 || box.left<left || box.right>right || box.top<top || box.bottom>bottom) continue;
      const x0=box.left+1,x1=box.right-1,y0=box.top+1,y1=box.bottom-1;
      const points=[[x0,y0],[x1,y0],[x0,y1],[x1,y1],[(x0+x1)/2,(y0+y1)/2]];
      if (points.every(([x,y])=>document.elementFromPoint(x,y)===canvas))
        visible.push([index,effort,box.left,box.top,box.right,box.bottom]);
    }
    return {visible,clip:[left,top,right,bottom],screen:[innerWidth,innerHeight],scroll:[pane.scrollLeft,pane.scrollTop]};
  };
}
function summarizeViewport(frames,records,threshold,budget) {
  const {firstDisplayedQuartet}=require('./board-variety.cjs');
  const seen=new Map();
  let fourthMs=null,witness=null,at15=null,maxBoards=0,geometry;
  for (const {viewport,viewportMs} of frames) {
    if (!viewport || viewportMs>budget) continue;
    const {visible,...bounds}=viewport;
    geometry??=bounds;
    maxBoards=Math.max(maxBoards,visible.length);
    const boards=[];
    for (const [i,effort,...box] of visible) {
      if (effort<threshold) continue;
      if (!seen.has(i)) seen.set(i,viewportMs);
      boards.push({ms:viewportMs,board:records[i].board,solution:records[i].solution,effort,box});
    }
    if (fourthMs===null && boards.length>=4) {
      const quartet=firstDisplayedQuartet(boards,threshold);
      if (quartet.fourth!==null) {
        fourthMs=viewportMs;
        witness={...bounds,boards:quartet.examples};
      }
    }
    if (viewportMs<=15000) at15=seen.size;
  }
  return {fourthMs,harderAt15:at15??0,harder:seen.size,maxBoards,geometry,witness,
    thirds:[30000,60000,90000].map(end=>[...seen.values()].filter(ms=>ms>end-30000 && ms<=end).length)};
}
module.exports={installVisibleCards,summarizeViewport};
