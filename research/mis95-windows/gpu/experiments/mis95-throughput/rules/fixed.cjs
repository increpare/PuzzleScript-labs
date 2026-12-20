'use strict';
const {fs,path,assert,read,hash,games,out,sourceOf,backends,programs,save,supervise}=require('../gallery/common.cjs');
const {WorkerClient}=require(path.join(backends.stock,'mis/worker-client.cjs'));
const {NativeMisBackend}=require(path.join(backends.stock,'mis/native-backend.cjs'));
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const [label,...arms]=process.argv.slice(2);
assert(arms.length&&[label,...arms].every(s=>/^[a-z0-9-]+$/.test(s)));
const generated=label==='generated';
if(generated)assert.deepEqual(arms,['stock','dualcheck']);
const exe=v=>programs[v]||path.join(out,'../rules',v,'mis-native-worker.exe');
const digest=Object.fromEntries(arms.map(v=>[v,hash(fs.readFileSync(exe(v)))]));
const options={deterministic:true,primaryMaxExpanded:1024,timeMs:60000,refineTimeMs:60000,refineGate:0};
function signature({status,expanded,effort,solution,refined,lanes}){return JSON.parse(JSON.stringify({status,expanded,effort,solution,refined,lanes}));}
supervise('rules-'+label,15,async({dir,log,until})=>{
  log({digest,options});
  let levels=0;
  const total={};
  for(const [f,g] of games.entries()){
    if(process.env.ONLY&&!process.env.ONLY.split(',').includes(String(f)))continue;
    const start=read(path.join(out,'fixed',f+'.json')),file=path.join(dir,f+'.json');
    if(!start.fixed.length)continue;
    const row={f,title:g.title,sha256:g.sha256,digest,results:[]};
    if(!fs.existsSync(file)){
      assert(Date.now()<until-65000);
      const source=sourceOf(f),prepared=require('node:v8').deserialize(fs.readFileSync(path.join(out,'rules-inputs',f+'.bin')));
      assert.equal(prepared.source_sha256,g.sha256);
      const clients={};
      let worker;
      const engineClient={async request(msg){
        if(!worker){
          worker=new WorkerClient(path.join(backends.stock,'mis/engine-worker.cjs'),{engine:path.join(backends.stock,'engine'),validationCache:false});
          const compile=await worker.request({op:'compile',source},60000);
          assert.equal(compile.revision,prepared.revision);
        }
        return worker.request(msg);
      }};
      try{
        for(const v of arms){
          const c=clients[v]=new NativeMisBackend({engineClient,prepared,exe:exe(v),source,log:path.join(dir,f+'-'+v+'.log')});
          await c.initialize();
        }
        const samples=generated?mutations(f):start.fixed;
        for(const [j,t] of samples.entries()){
          const b=generated?t.board:prepared.levels.find(l=>l.index===t.index).board;
          assert.equal(boardId(b),t.id);
          const order=arms.map((_,k)=>arms[(k+f+j)%arms.length]);
          for(const v of order)await clients[v].solve(b,{strategy:'bfs',maxExpanded:2,timeMs:1500,deterministic:true});
          const line={id:t.id,index:t.index,origin:t.origin,order,arms:{}};
          for(const v of order){
            const r=await clients[v].assess(b,options);
            line.arms[v]={ms:r.ms,native:r.transport.native_ms,answer:signature(r)};
            if(!generated)assert.deepEqual(line.arms[v].answer,t.arms.stock.answer,v+' '+f+' '+g.title+' '+t.index);
          }
          if(generated)assert.deepEqual(line.arms.stock.answer,line.arms.dualcheck.answer,g.title+' '+t.id);
          row.results.push(line);
        }
        save(file,row);
        log({f,levels:row.results.length,title:g.title});
      }catch(e){log({f,error:String(e)});console.error(f,g.title);throw e;}
      finally{for(const c of Object.values(clients))await c.close().catch(()=>{});if(worker)await worker.close();}
    }
    const r=read(file);assert.deepEqual(r.digest,digest);
    for(const [j,t] of r.results.entries()){
      levels++;
      for(const [v,x] of Object.entries(generated?t.arms:{...start.fixed[j].arms,...t.arms}))total[v]=(total[v]||0)+x.ms;
    }
    if(f%30===0)console.log(f,levels,Math.round(total[arms[0]]));
  }
  console.log({levels,total});log({levels,total});
}).catch(e=>{console.error(e);process.exitCode=1;});

// Test both generators' qualifying quartets on the same deterministic search.
// The live budget can differ, so compare to a fresh stock assessment here.
function mutations(f){
  const seen=new Set(),samples=[];
  for(const origin of ['stock','rules']){
    const name=path.join(out,'rules-live',f+'-'+origin+'.json');
    if(!fs.existsSync(name))continue;
    const live=read(name);
    for(const {board,id} of live.witnesses){
      if(seen.has(id))continue;
      seen.add(id);
      samples.push({board:{w:board.w,h:board.h,cells:Int32Array.from(board.cells)},index:live.index,id,origin});
    }
  }
  return samples;
}
