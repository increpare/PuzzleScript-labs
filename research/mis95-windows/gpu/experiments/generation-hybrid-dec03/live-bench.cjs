'use strict';
const {fs,path,host,engine,work,fixture,read,native,cuda}=require('./paths.cjs');
const {ExperimentalAssistant,select}=require('./backend.cjs'),{ExperimentLive}=require('./live-session.cjs'),assert=require('node:assert/strict');
const cold=process.argv.includes('--cold'),saturated=process.argv.includes('--saturated'),out=path.join(work,saturated?'live-saturated':cold?'live-cold':'live');fs.mkdirSync(out);const thresholds=read(path.join(work,'thresholds.json')),rows=[];
const modes=saturated?['cpu-saturated','combined']:cold?['cpu-cache','combined']:['cpu-cache','hybrid-control','loan','parents','combined'];
(async()=>{for(const f of [0,5])for(const count of (cold?[1]:[1,2]))for(let t=0;t<(cold?2:3);t++)for(let m=0;m<modes.length;m++){
 const mode=modes[(m+t+(count-1)*2+(f===5?1:0))%modes.length],gpu=!mode.startsWith('cpu-'),all=mode==='combined';
 select(all||!gpu,all);
 const dir=path.join(out,[f,count,t,mode].join('-')),baseJobs=read(path.join(fixture,'live-'+f+'.json')).jobs.slice(0,count);
 const source=fs.readFileSync(path.join(fixture,'game'+f+'.txt'),'utf8'),events=[],errors=[];let start;
 const began=performance.now(),s=new ExperimentLive({engine,directory:dir,workers:gpu?7:9,scoreWorkers:2,validation:'native',gridMode:'local',gpu,nativeExe:native,assistantClass:ExperimentalAssistant,gpuOptions:{exe:cuda},loan:all||mode==='loan',nativeReplicas:mode==='cpu-saturated',share:mode==='parents',onEvent:e=>{
  if(start!==undefined && e.type==='candidate')events.push({...e,ms:performance.now()-start});if(e.type==='genError')errors.push(e.message);
 }});
 try{await s.initialize(source);
  const options={strategy:'bfs',timeMs:60000,maxExpanded:32,deterministic:true},warm=baseJobs[0].base;
  if(!cold){await Promise.all(s.pool.slots.map(()=>s.pool.request('solve',warm,options)));
   if(gpu){await Promise.all(s.scorer.slots.map(()=>s.scorer.request('solve',warm,options)));await s.assistant.assist(warm,{timeoutMs:60000,maxExpanded:32,deferValidation:true});await s.exact.score(warm,{maxExpanded:32,validate:false});}
  }
  s.pool.stats.peak_active=0;if(gpu)s.scorer.stats.peak_active=0;
  const jobs=baseJobs.map(j=>({...j,jobId:j.id,revision:1,generationEpoch:1,seed:s.core.hashString('dec03-live/'+t+'/'+j.seed)}));
  start=performance.now();const setup=start-began,budget=5000,deadline=start+budget-(cold?setup:0);
  await s.assign('experiments',jobs);await new Promise(r=>setTimeout(r,Math.max(0,deadline-performance.now())));
  await s.assign('experiments',[]);assert.equal(s.pending.size,0);assert.equal(s.loaned,0);assert.equal(s.pool.stats.submitted,s.pool.stats.completed);if(gpu)assert.equal(s.scorer.stats.submitted,s.scorer.stats.completed);
  assert.deepEqual(errors,[]);const data=jobs.map(j=>({id:j.id,best:0,seen:new Set(),qualifiedKeys:new Set(),qualified:[],all:0}));const verified=new Set();
  for(const e of events){assert(e.result.validated_original);const k=JSON.stringify([e.board,e.result.solution]);if(!verified.has(k)){const v=await s.engineClient.request({op:'validate',revision:s.prepared.revision,board:e.board,solution:e.result.solution});assert(v.valid);verified.add(k);}
   const time=e.ms+(cold?setup:0);if(time>budget)continue;
   const d=data.find(x=>x.id===e.jobId),key=JSON.stringify(e.board);d.best=Math.max(d.best,e.result.effort);
   if(!d.seen.has(key)){d.seen.add(key);d.all++;}
   if(e.result.effort>=thresholds[f].threshold[d.id]&&!d.qualifiedKeys.has(key)){d.qualifiedKeys.add(key);d.qualified.push(time);}
  }
  const metrics=data.map(({id,best,all,qualified})=>({id,best,all,qual:qualified.length,first:qualified[0]??null,fourth:qualified[3]??null}));
  rows.push({f,count,t,mode,cold,budget,setup,metrics,loans:s.loans,peakLoans:s.peakLoans,donations:s.donations,cpuPeak:s.pool.stats.peak_active,replayed:verified.size});
  fs.writeFileSync(path.join(dir,'candidates.jsonl'),events.map(e=>JSON.stringify(e)).join('\n'));
  fs.writeFileSync(path.join(out,'rows.json'),JSON.stringify(rows));console.log('live',f,count,t,mode,...metrics.map(b=>b.qual),'loans',s.loans,'donors',s.donations);
 }finally{await s.close();}
}fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(rows));})().catch(e=>{console.error(e);process.exitCode=1;});
