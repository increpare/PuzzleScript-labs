'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {fs,path,product,work,read,verifyBenchmarkHost,verifyStudyOwner}=require('./paths.cjs');
const {replayReleased}=require('./release-replay.cjs');
const {exclusive}=require('./reserve.cjs');
const {runQueue}=require('./portfolio-queue.cjs');
const shipped=path.join(product,'release/mis/win-unpacked/resources/app/backend');
const {DesktopBackend}=require(path.join(shipped,'mis/desktop-backend.cjs'));
const {boardGrid}=require(path.join(shipped,'mis/board-grid.cjs'));
const wide=process.argv[3]==='--wide';
const cap=Number(process.argv[2]||256),rounds=6,boardCount=wide?48:16;
assert([256,768].includes(cap));
const repeat=process.env.MIS95_FIXED_REPEAT;
if(repeat)assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(repeat));
const queue=wide || process.argv[3]==='--queue';
assert(process.argv.length<4 || queue);
if(wide)assert.equal(cap,768);
const suffix=cap===256?'':'-'+cap, baseline=path.join(work,'fixed-forward-bfs'+suffix);
const resultName=wide?'forward-portfolio-48':(queue?'forward-portfolio-queue':'fixed-forward-bfs')+suffix;
const out=path.join(repeat?path.join(work,'replications',repeat):work,resultName),engine=path.join(shipped,'engine');
const inputs=path.join(work,'authored-holdout');
const flow=path.join(work,'replications/pathFlow1/packaged-generate-funnel');
const hash=s=>createHash('sha256').update(s).digest('hex');
function save(name,data){
  fs.writeFileSync(name+'.tmp',JSON.stringify(data,null,2));fs.renameSync(name+'.tmp',name);
}
function boardsFor(f,game,sourceHash,hardware){
  const unique=new Map();
  const arms=wide?['released8','cpu8','eight8','wordEightSeed8']:['released8','cpu8'];
  for(let round=0;round<2;round++)for(const arm of arms){
    const file=[f,round,arm].join('-')+'.json',r=read(path.join(flow,file));
    assert(r.passed && r.releaseValidation.invalid===0 && r.index===game.jobs[0].id && r.seedSeries==='pathFlow1');
    assert.equal(r.sha256,sourceHash);assert.deepEqual(r.hardware,hardware);
    for(const example of r.funnel.fixedBoards){
      if(example.effort<r.threshold)continue;
      const key=hash(JSON.stringify(example.board));
      if(!unique.has(key))unique.set(key,{board:example.board,key,file,seed:r.seed,effort:example.effort});
      if(unique.size===boardCount)return [...unique.values()];
    }
  }
  assert(unique.size>=(wide?48:8));return [...unique.values()];
}
async function fixture(f,game,hardware,deadline){
  const file=path.join(out,'game'+f+'.json'),source=fs.readFileSync(path.join(inputs,'game'+f+'.txt'),'utf8');
  const sourceHash=hash(source),boards=boardsFor(f,game,sourceHash,hardware);
  const initialDesign=hash(JSON.stringify([sourceHash,cap,rounds,boards]));
  const design=queue?hash(JSON.stringify([initialDesign,wide?'continuous-48-by-32-v1':'opportunistic-back-eight-v1'])):initialDesign;
  const prior=queue?read(path.join(baseline,'game'+f+'.json')):null;
  if(prior){assert(prior.complete);if(!wide)assert.equal(prior.design,initialDesign);assert.deepEqual(prior.hardware,hardware);}
  if(fs.existsSync(file)){const old=read(file);assert.equal(old.design,design);assert.deepEqual(old.hardware,hardware);assert(!old.mismatches?.length);return;}
  const directory=path.join(out,'private-'+f+'-'+Date.now());
  const app=new DesktopBackend({engine,directory,workers:8,gpu:true,gpuOptions:{reference:path.join(engine,'typescript')}});
  const trials=[],proofs=[],mismatches=[];
  let wideReference;
  try{
    const handle=await app.open({source});assert(handle.available,handle.reason);
    const live=app.views.get(handle.handle).game.live,ready=await live.gpuReady;assert(ready.available,ready.reason);
    await live.exactReady;assert(live.exactAvailable,live.lastGpuError);
    const shape=await live.exact.shape(boards[0].board.w,boards[0].board.h);
    if(shape.unsupported){if(prior)assert.equal(shape.unsupported,prior.unsupported);save(file,{complete:true,game:game.file,f,design,hardware,unsupported:shape.unsupported});return;}
    async function solve(device,item,index,signal){
      const board=item.board;
      if(device==='cpu'){
        const client=live.pool.slots[index%8].client;
        const grid=boardGrid(live.prepared,board,client.original);
        const r=await client.request({op:'solve',...grid,options:{strategy:1,maxExpanded:cap,timeMs:60000,deterministic:true}});
        assert(['solved','unsolvable','timeout'].includes(r.status) && Number.isSafeInteger(r.expanded) && r.expanded>=0);
        return {status:r.status,expanded:r.expanded,solution:r.status==='solved'?r.solution:undefined};
      }
      const r=await live.exact.score(board,{maxExpanded:cap,timeoutMs:60000,validate:false,signal});
      const gpu=r.gpu;
      const terminal=['candidate_solution','exhausted','work_limit'].includes(gpu?.status);
      if(signal?.aborted && r.reason==='cancelled_or_deadline' && !terminal)
        return {cancelled:true,receipts:gpu?.gpu_receipts||0};
      assert(gpu && gpu.gpu_receipts>0 && gpu.cpu_expanded===0 && gpu.gpu_fallbacks===0,'Expected a checked device forward-search receipt');
      assert(Number.isSafeInteger(gpu.expanded) && gpu.expanded>=0);
      const solution=gpu.status==='candidate_solution'?(r.solution??gpu.solution.map(a=>['up','left','down','right','action'].indexOf(a))):undefined;
      if(solution)assert(solution.every(a=>Number.isInteger(a) && a>=0 && a<5));
      return {status:({candidate_solution:'solved',exhausted:'unsolvable',work_limit:'timeout'})[gpu.status]||gpu.status,
        expanded:gpu.expanded,receipts:gpu.gpu_receipts,solution};
    }
    // Prime the game, shape upload, CPU processes and GPU context before timing.
    for(const device of ['cpu','gpu'])await Promise.all(boards.slice(0,8).map((b,i)=>solve(device,b,i)));
    if(queue){
      assert(!prior.unsupported && !prior.mismatches.length && !prior.validation.invalid);
      const oldReference=prior.trials.find(t=>t.device==='cpu' && t.width===1).fingerprint;
      let reference=oldReference;
      if(wide){
        assert.equal(live.exact.capacity,32);
        assert.equal(boards.length,48);
        wideReference=[];
        for(const [i,b] of boards.entries()){
          const r=await solve('cpu',b,i);
          const answer=[r.status,r.expanded,r.solution?.length??null];
          const old=prior.boards.findIndex(p=>p.key===b.key);
          if(old>=0)assert.deepEqual(answer,oldReference[old]);
          wideReference.push(answer);
          if(r.solution)proofs.push({board:b.board,solution:r.solution});
        }
        reference=wideReference;
      }else assert.deepEqual(prior.boards,boards);
      const configurations=wide?['cpu8','assist32','gpu32']:['cpu8','assist8'];
      for(let round=0;round<rounds;round++){
        const order=boards.map((_,i)=>(i+round*5)%boards.length);
        for(let position=0;position<configurations.length;position++){
          verifyStudyOwner();
          if(Date.now()+90000>=deadline)throw Error('Insufficient time remaining for portfolio queue');
          const mode=configurations[(round+position+f)%configurations.length],assist=mode!=='cpu8';
          const options={cpuWidth:mode==='gpu32'?0:8,gpuWidth:wide?32:8,refill:wide};
          const before=wide?await live.exact.statistics():null;
          const {completed,...timing}=await runQueue(boards,order,assist,solve,options);
          let service;
          if(wide){
            const after=await live.exact.statistics();
            service={peakActive:after.peak_active};
            for(const field of ['gpu_dispatches','gpu_receipts','gpu_metadata_readback_bytes','ordinary_successor_readback_bytes'])
              if(Number.isFinite(before[field]) && Number.isFinite(after[field]))service[field]=after[field]-before[field];
          }
          let receipts=0;
          for(const {i,device,result:r} of completed){
            const observed=[r.status,r.expanded,r.solution?.length??null];
            if(reference[i].some((value,k)=>value!==observed[k]))
              mismatches.push({round,position,i,device,observed,expected:reference[i]});
            if(r.solution)proofs.push({board:boards[i].board,solution:r.solution});
            receipts+=r.receipts||0;
          }
          trials.push({round,position,order,mode,assist,...timing,completed:completed.length,receipts,service});
        }
      }
    }else{
      const modes=[['cpu',1],['gpu',1],['cpu',8],['gpu',8],['split',8],['split',16]];
      for(let round=0;round<rounds;round++)for(let pos=0;pos<modes.length;pos++){
        verifyStudyOwner();
        if(Date.now()+90000>=deadline)throw Error('Insufficient time remaining for the fixed-work fixture');
        const [device,width]=modes[(round+pos+f)%modes.length],results=[];
        const started=performance.now();
        for(let offset=0;offset<boards.length;offset+=width){
          const chunk=boards.slice(offset,offset+width);
          results.push(...await Promise.all(chunk.map((b,i)=>{
            const index=offset+i;
            if(device!=='split')return solve(device,b,index);
            const selected=(index+round)%2?'gpu':'cpu';
            return solve(selected,b,Math.floor(index/2));
          })));
        }
        const ms=performance.now()-started;
        const fingerprint=results.map(r=>[r.status,r.expanded,r.solution?.length??null]);
        for(let i=0;i<results.length;i++){
          const r=results[i];
          if(r.solution)proofs.push({board:boards[i].board,solution:r.solution});
        }
        trials.push({round,position:pos,device,width,ms,fingerprint,receipts:results.reduce((n,r)=>n+(r.receipts||0),0)});
      }
      const reference=trials.find(t=>t.device==='cpu' && t.width===1).fingerprint;
      for(const trial of trials)for(const [i,result] of trial.fingerprint.entries()){
        if(reference[i].some((value,k)=>value!==result[k]))mismatches.push({
          round:trial.round,device:trial.device,width:trial.width,i,expected:reference[i],observed:result});
      }
    }
  }finally{await app.close();}
  const validation=await replayReleased(source,proofs);
  save(file,{complete:true,game:game.file,f,design,hardware,cap,rounds,boards,wideReference,trials,mismatches,validation,supervisorReceipt:process.env.MIS95_SUPERVISOR_RECEIPT});
  console.log(game.file,boards.length,'boards',mismatches.length,'differences',validation.checked,'replays');
  assert.equal(mismatches.length,0);
}
async function main(){
  const hardware=verifyBenchmarkHost(),deadline=Date.parse(process.env.MIS95_STUDY_UNTIL);verifyStudyOwner();
  assert.equal(read(path.join(work,'night-supervisor.json')).pid,process.ppid);assert(Number.isFinite(deadline));
  fs.mkdirSync(out,{recursive:true});
  const games=read(path.join(inputs,'manifest.json'));
  await exclusive('matched generic forward BFS',async()=>{
    for(const f of [0,5,4,1,2,3]){verifyStudyOwner();if(Date.now()+120000>=deadline)return;await fixture(f,games[f],hardware,deadline);}
    save(path.join(out,'DONE.json'),{complete:true,hardware,finished:new Date().toISOString(),supervisorReceipt:process.env.MIS95_SUPERVISOR_RECEIPT});
  },deadline);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
