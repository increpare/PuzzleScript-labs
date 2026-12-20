'use strict';
const assert=require('node:assert/strict');
const {fs,path,product,root,work,read,verifyBenchmarkHost}=require('../mis95-overnight-dec03/paths.cjs');
const {exclusive}=require('../mis95-overnight-dec03/reserve.cjs');
const backend=path.join(product,'release/mis/win-unpacked/resources/app/backend');
const {WorkerClient}=require(path.join(backend,'mis/worker-client.cjs'));
const {NativeMisBackend}=require(path.join(backend,'mis/native-backend.cjs'));
const out=path.join(root,'tmp/mis95-throughput');
const dir=path.join(out,'corpus-'+Date.now());
const owner=path.join(work,'night-supervisor.json');
const receipt=path.join(dir,'cases.jsonl');
const until=Date.now()+600000;
const append=item=>fs.appendFileSync(receipt,JSON.stringify(item)+'\n');
const variants=['stock','final','check'];
const signature=({status,expanded,effort,solution,lanes,refined})=>({status,expanded,effort,solution,lanes,refined});
async function compare(file,engineClient){
  const source=fs.readFileSync(path.join(product,'src/demo',file),'utf8');
  const clients={}, rows=[];
  try {
    let prepared;
    try {
      prepared=await engineClient.request({op:'compile',source});
      assert(prepared.levels.length);
    } catch(e) {append({file,skipped:'compile',reason:e.message.slice(0,250)});return;}
    for(const variant of variants){
      const exe=path.join(variant==='stock'?backend:path.join(out,variant,'backend'),'bin/win32-x64/mis-native-worker.exe');
      const log=path.join(dir,variant+'-'+file+'.log');
      const client=clients[variant]=new NativeMisBackend({engineClient,prepared,source,exe,log});
      await client.initialize();
    }
    const levels=prepared.levels;
    for(const level of new Set([levels[0],levels[Math.floor(levels.length/2)],levels.at(-1)])){
      const answer={};
      for(const variant of variants){
        assert(Date.now()<until);
        const r=await clients[variant].assess(level.board,{deterministic:true,primaryMaxExpanded:512,timeMs:60000,refineGate:0,refineTimeMs:60000});
        answer[variant]=signature(r);
        if(variant!=='stock')assert.deepEqual(answer[variant],answer.stock,file+' level '+level.index+' '+variant);
      }
      rows.push({level:level.index,...answer.stock});
    }
    const checked=fs.readFileSync(path.join(dir,'check-'+file+'.log'),'utf8').includes('checked ');
    append({file,checked,rows});
  } finally {for(const client of Object.values(clients))await client.close().catch(()=>{});}
}
async function main(){
  const stamp={hardware:verifyBenchmarkHost(),pid:process.pid,until,receipt};
  fs.mkdirSync(dir);
  fs.writeFileSync(owner,JSON.stringify(stamp),{flag:'wx'});
  append(stamp);
  try{
    assert(!fs.existsSync(path.join(work,'gpu-owner.json')));
    await exclusive('MIS95 deterministic demo validation',async()=>{
      const engineClient=new WorkerClient(path.join(backend,'mis/engine-worker.cjs'),{engine:path.join(backend,'engine')});
      try{
        for(const file of fs.readdirSync(path.join(product,'src/demo')).filter(n=>n.endsWith('.txt'))){
          assert(Date.now()<until);
          try{await compare(file,engineClient);}
          catch(e){append({file,error:e.stack});console.error(file,e.message);}
        }
      }finally{await engineClient.close();}
      const all=fs.readFileSync(receipt,'utf8').trim().split('\n').map(s=>JSON.parse(s));
      const rows=all.flatMap(r=>r.rows||[]);
      const summary={files:all.length-1,checked:all.filter(r=>r.checked).length,levels:rows.length,
        skipped:all.filter(r=>r.skipped).length,errors:all.filter(r=>r.error).length,
        solved:rows.filter(r=>r.status==='solved').length};
      append(summary);
      console.log(receipt,summary);
      assert.equal(summary.errors,0);
    },until);
  }finally{if(read(owner).pid===process.pid)fs.unlinkSync(owner);}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
