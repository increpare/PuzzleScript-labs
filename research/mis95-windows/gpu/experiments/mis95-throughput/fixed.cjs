'use strict';
// Each arm gets the same authored and archived boards, solver seed, expansion
// limit and lane policy. Replay and helper startup are outside the timed span.
const assert=require('node:assert/strict');
const {fs,path,product,root,work,read,verifyBenchmarkHost}=require('../mis95-overnight-dec03/paths.cjs');
const {exclusive}=require('../mis95-overnight-dec03/reserve.cjs');
const {createHash}=require('node:crypto');
const {replayReleased}=require('../mis95-overnight-dec03/release-replay.cjs');
const backend=path.join(product,'release/mis/win-unpacked/resources/app/backend');
const {WorkerClient}=require(path.join(backend,'mis/worker-client.cjs'));
const {NativeMisBackend}=require(path.join(backend,'mis/native-backend.cjs'));
const out=path.join(root,'tmp/mis95-throughput');
const games=read(path.join(work,'authored-holdout/manifest.json'));
const [label,list,iterations='1']=process.argv.slice(2);
const variants=list.split(',');
assert(variants[0]==='stock' && /^[a-z0-9-]+$/.test(label) && /^[a-z0-9,]+$/.test(list));
const dir=path.join(out,label);
fs.mkdirSync(dir,{recursive:true});
const hardware={...verifyBenchmarkHost(),release:require('node:os').release()};
const until=Date.now()+600000;
const lock=path.join(work,'night-supervisor.json');
const receipt=path.join(dir,Date.now()+'.jsonl');
const record=r=>fs.appendFileSync(receipt,JSON.stringify(r)+'\n');
const digest=data=>createHash('sha256').update(data).digest('hex');
const programs=Object.fromEntries(variants.map(v=>[v,path.join(v==='stock'?backend:path.join(out,v,'backend'),'bin/win32-x64/mis-native-worker.exe')]));
async function family(f){
  const source=fs.readFileSync(path.join(work,'authored-holdout/game'+f+'.txt'),'utf8');
  assert.equal(digest(source),games[f].sha256);
  const engineClient=new WorkerClient(path.join(backend,'mis/engine-worker.cjs'),{engine:path.join(backend,'engine')});
  const clients={}, proofs=[];
  try {
    const prepared=await engineClient.request({op:'compile',source});
    for(const variant of variants) {
      const client=clients[variant]=new NativeMisBackend({engineClient,prepared,source,
        exe:programs[variant],log:path.join(dir,variant+'-'+f+'.log')});
      await client.initialize();
      await client.solve(games[f].jobs[0].base,{strategy:'bfs',maxExpanded:2,timeMs:60000});
    }
    const rows=[];
    for(const [j,job] of games[f].jobs.entries()){
      const archive=read(path.join(work,'abstract-generator-dec05','confirm-'+f+'-'+j+'-cuda.json'));
      assert.equal(archive.index,job.id);
      for(const [k,board] of [job.base,...archive.witnesses.map(w=>w.board)].entries()){
        const answers={}, measures={};
        for(let i=0;i<Number(iterations);i++) {
          const order=[...variants];
          if((j+k+i+f)%2)order.reverse();
          for(const variant of order) {
            assert(Date.now()<until);
            const started=performance.now();
            const r=await clients[variant].assess(board,{deterministic:true,primaryMaxExpanded:60000,timeMs:60000,refineGate:0,refineTimeMs:60000});
            const elapsed=performance.now()-started;
            const {status,expanded,effort,solution,lanes,refined}=r;
            const answer={status,expanded,effort,solution,lanes,refined};
            assert(!['timeout','error'].includes(status),JSON.stringify(r));
            if(answers[variant])assert.deepEqual(answer,answers[variant]);
            answers[variant]=answer;
            (measures[variant]??=[]).push(elapsed);
          }
        }
        for(const v of variants)assert.deepEqual(answers[v],answers.stock,'Different assessment '+[f,j,k,v]);
        if(answers.stock.solution)proofs.push({board,solution:answers.stock.solution});
        const row={f,level:job.id,k,board: digest(JSON.stringify(board)),measures,answer:answers.stock};
        record(row);rows.push(row);
      }
    }
    const replay=await replayReleased(source,proofs);
    const totals=Object.fromEntries(variants.map(v=>[v,rows.reduce((s,r)=>s+r.measures[v].reduce((a,b)=>a+b)/r.measures[v].length,0)]));
    record({f,totals,replay});
    console.log(games[f].file,rows.length,totals);
  } finally {for(const c of Object.values(clients))await c.close();await engineClient.close();}
}
async function main(){
  const stamp={pid:process.pid,hardware,receipt,until,programs:Object.fromEntries(variants.map(v=>[v,digest(fs.readFileSync(programs[v]))]))};
  fs.writeFileSync(lock,JSON.stringify(stamp),{flag:'wx'});
  record(stamp);
  try {
    assert(!fs.existsSync(path.join(work,'gpu-owner.json')));
    await exclusive(label,async()=>{
      for(const f of [0,1,2,3,4,5])await family(f);
      record({passed:true});
    },until);
  } finally {if(read(lock).pid===process.pid)fs.unlinkSync(lock);}
}
main().catch(e=>{record({error:e.stack});console.error(e);process.exitCode=1;});
