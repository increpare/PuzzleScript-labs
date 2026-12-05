'use strict';
const {createHash}=require('node:crypto');
const {fs,path}=require('./paths.cjs');
const {firstDisplayedQuartet}=require('./board-variety.cjs');

async function captureStoppedViewport(app,page,directory,stem,threshold) {
  function readPane(){
    const pane=document.getElementById('cards');
    const rows=[...pane.querySelectorAll('.card')].filter(n=>n.card && !n.card.specialLabel && !n.card.pinnedCard
      && n.card.result.status==='solved' && Array.isArray(n.card.result.solution));
    const {visible,...geometry}=window.__mis95VisibleCards(pane,rows.map((n,i)=>[i,n.card.result.effort,n]));
    return {running:!!misApp.gen?.running,geometry,boards:visible.map(([i,effort,...box])=>{
      const {board,result}=rows[i].card;
      return {ms:0,effort,box,board:{w:board.w,h:board.h,cells:Array.from(board.cells)},solution:result.solution};
    })};
  }
  for(let attempt=0;attempt<2;attempt++){
    const before=await page.evaluate(readPane);
    if(before.running)throw Error('Viewport capture requires the paused app');
    const capture=await app.evaluate(async({BrowserWindow})=>{
      const win=BrowserWindow.getAllWindows()[0];
      const visibleBefore=win.isVisible();
      let timer;
      try{
        const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Post-Stop image capture timed out')),3000);});
        const image=await Promise.race([win.webContents.capturePage(undefined,{stayHidden:true}),timeout]);
        if(image.isEmpty())throw Error('Electron returned an empty app capture');
        return {png:image.toPNG().toString('base64'),visibleBefore,visibleAfter:win.isVisible(),method:'Electron capturePage'};
      }catch(error){
        return {error:error.message,visibleBefore,visibleAfter:win.isVisible()};
      }finally{clearTimeout(timer);}
    });
    if(capture.error && capture.visibleBefore===capture.visibleAfter){
      const bytes=await page.screenshot({type:'png',timeout:3000});
      capture.png=bytes.toString('base64');capture.method='Playwright page screenshot';
      capture.visibleAfter=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isVisible());
    }
    const after=await page.evaluate(readPane);
    if(capture.visibleBefore!==capture.visibleAfter || JSON.stringify(before)!==JSON.stringify(after))continue;
    const file=path.join(directory,stem+'-viewport.png'),bytes=Buffer.from(capture.png,'base64');
    if(bytes.readUInt32BE(0)!==0x89504e47)throw Error('Invalid PNG in app capture');
    const quartet=firstDisplayedQuartet(after.boards,threshold);
    fs.writeFileSync(file+'.tmp',bytes);fs.renameSync(file+'.tmp',file);
    return {file,sha256:createHash('sha256').update(bytes).digest('hex'),
      width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20),geometry:after.geometry,
      method:capture.method,windowVisibleAtCapture:capture.visibleBefore,visible:after.boards.length,
      harder:after.boards.filter(b=>b.effort>=threshold).length,witness:quartet.examples};
  }
  throw Error('Paused board list or window visibility changed during both image captures');
}
module.exports={captureStoppedViewport};
