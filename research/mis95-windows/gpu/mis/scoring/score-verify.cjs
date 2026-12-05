'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),readline=require('node:readline'),{WorkerClient}=require('../worker-client.cjs'),{NativeMisBackend}=require('../native-backend.cjs'),{hash}=require('../../cuda/prepare.cjs');
const root=path.resolve(process.argv[2]),summary=JSON.parse(fs.readFileSync(path.join(root,'summary.json'))),engine=path.join(process.env.USERPROFILE,'Documents/GitHub/PuzzleScript-labs'),directory=path.join(root,process.argv[3]||'score-audit');assert(!fs.existsSync(directory));fs.mkdirSync(directory);
(async()=>{const rows=[];let claims=0;for(const family of summary.families){const worker=new WorkerClient(path.join(__dirname,'../engine-worker.cjs'),{engine}),source=fs.readFileSync(path.join(root,'game'+family+'.txt'),'utf8');let native;
 try{const prepared=await worker.request({op:'compile',source});native=new NativeMisBackend({engineClient:worker,prepared,source,exe:path.join(__dirname,'../build-refresh-on-r1/native/mis-native-worker.exe'),log:path.join(directory,'native'+family+'.log')});await native.initialize();const seen=new Set();
  for(const run of summary.rows.filter(r=>r.family===family&&r.configuration.gpuScore)){
   const file=path.join(root,`f${family}-${run.mode}-t${run.trial}/evaluations.jsonl`);
   for await(const line of readline.createInterface({input:fs.createReadStream(file),crlfDelay:Infinity})){
    const r=JSON.parse(line),e=r.result.bfs_evidence,q=e?.gpu;if(!q||r.result.status!=='solved')continue;claims++;
    const key=JSON.stringify([r.board,e.cap]);if(seen.has(key))continue;seen.add(key);
    assert(q.gpu_receipts>0&&q.search_engine==='device-exact-bfs');for(const k of ['cpu_expanded','cpu_interpreter_invocations','gpu_fallbacks','ordinary_successor_readback_bytes'])assert.equal(q[k],0);
    const reference=await native.solve(r.board,{strategy:'bfs',maxExpanded:e.cap,timeMs:60000,deterministic:true});
    // A capacity/deadline outcome is explicitly unknown; the controller runs
    // the native BFS fallback. Its stopped GPU work need not equal completed
    // native work. Check the resulting lane instead of promoting it to proof.
    if(!['candidate_solution','work_limit','exhausted'].includes(q.status)){
     if(reference.status==='solved')assert.equal(r.result.lanes.bfs,reference.expanded);else assert(!('bfs'in r.result.lanes));
     rows.push({family,job:r.jobId,cap:e.cap,gpu_status:q.status,expanded:q.expanded,reference_status:reference.status,native_fallback:true});continue;
    }
    if(q.expanded!==reference.expanded)fs.writeFileSync(path.join(directory,'mismatch.json'),JSON.stringify({record:r,reference},null,2));
    assert.equal(q.expanded,reference.expanded,'GPU/native scoring work differs: '+q.status);
    if(q.status==='candidate_solution'){assert.equal(reference.status,'solved');const solution=q.solution.map(a=>['up','left','down','right','action'].indexOf(a));assert.deepEqual(solution,reference.solution,'GPU/native ordered path differs');const check=await worker.request({op:'validate',revision:prepared.revision,board:r.board,solution});assert(check.valid);assert.equal(r.result.lanes.bfs,q.expanded);}
    else if(q.status==='work_limit'){assert.equal(reference.status,'timeout');assert.equal(q.expanded,e.cap);assert(!('bfs'in r.result.lanes));}
    else if(q.status==='exhausted'){assert.equal(reference.status,'unsolvable');assert(!('bfs'in r.result.lanes));}
    else continue;
    rows.push({family,job:r.jobId,cap:e.cap,gpu_status:q.status,expanded:q.expanded,reference_status:reference.status});
   }
  }
  console.log('Independent native BFS scoring audit',family,seen.size,'unique board/cap attempts');
 }finally{await native?.close();await worker.close();}
 }
 assert(rows.some(r=>!r.native_fallback),'No exact GPU BFS cases executed; a CPU-only fallback cannot pass GPU scoring validation');
 fs.writeFileSync(path.join(root,'score-verification.json'),JSON.stringify({passed:true,claims,unique_attempts:rows.length,scope:'Fresh native BFS with identical cap/order and deterministic work, plus independent original-JS replay of every distinct GPU winning path. All score-bearing attempts are checked after timing. No cutoff pruning is enabled.',summary_sha256:hash(path.join(root,'summary.json')),rows},null,2));
})().catch(e=>{fs.writeFileSync(path.join(root,'SCORE-VERIFICATION-FAILED.txt'),e.stack);console.error(e);process.exitCode=1;});
