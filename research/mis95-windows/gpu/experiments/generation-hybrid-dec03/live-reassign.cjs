'use strict';
const {fs,path,engine,native,cuda,work,fixture,read}=require('./paths.cjs'),{ExperimentLive}=require('./live-session.cjs'),{ExperimentalAssistant,select}=require('./backend.cjs'),assert=require('node:assert/strict');
const out=path.join(work,'reassign'),base=read(path.join(fixture,'live-0.json')).jobs[0],source=fs.readFileSync(path.join(fixture,'game0.txt'),'utf8'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{select(true,true);const events=[],errors=[];let phase=0;
 const s=new ExperimentLive({engine,directory:out,nativeExe:native,gpuOptions:{exe:cuda},gpu:true,workers:7,scoreWorkers:2,assistantClass:ExperimentalAssistant,loan:true,onEvent:e=>{if(e.type==='genError')errors.push(e.message);if(e.type==='candidate')events.push({...e,phase});}});
 const msg=(id,revision)=>({...base,jobId:id,revision,generationEpoch:revision,seed:base.seed+id+revision});
 try{await s.initialize(source);await s.assign('live',[msg(0,1)]);for(let n=0;n<100&&!s.loans;n++)await sleep(50);assert(s.loans>0);
  await s.assign('live',Array.from({length:7},(_,i)=>msg(i,1)));const issued=s.loans;assert.equal(s.broker.slots,2);
  phase=1;await sleep(750);assert.equal(s.loans,issued);
  await s.assign('live',[msg(0,2)]);phase=2;assert.equal(s.broker.slots,8);await sleep(1000);
  await s.assign('live',[]);phase=3;assert.equal(s.pending.size,0);assert.equal(s.loaned,0);assert.equal(s.pool.stats.completed,s.pool.stats.submitted);assert.equal(s.scorer.stats.completed,s.scorer.stats.submitted);
  assert.deepEqual(errors,[]);const late=events.filter(e=>e.phase===2&&(e.revision!==2||e.jobId!==0)||e.phase===3);assert.equal(late.length,0);
  const seen=new Set();for(const e of events){const key=JSON.stringify([e.board,e.result.solution]);if(seen.has(key))continue;seen.add(key);assert((await s.engineClient.request({op:'validate',revision:s.prepared.revision,board:e.board,solution:e.result.solution})).valid);}
  fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify({passed:true,loans:s.loans,peak:s.peakLoans,issuedBeforeSeven:issued,stale:late.length,replayed:seen.size}));
 }finally{await s.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
