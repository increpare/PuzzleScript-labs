'use strict';
const {fs,path,product,read,assert,hash,games,out,sourceOf,backends,programs,save,error,supervise}=require('./common.cjs');
const {isDeepStrictEqual:same}=require('node:util');
const {WorkerClient}=require(path.join(backends.stock,'mis/worker-client.cjs'));
const {NativeMisBackend}=require(path.join(backends.stock,'mis/native-backend.cjs'));
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const demo=new Set(fs.readdirSync(path.join(product,'src/demo')).filter(n=>n.endsWith('.txt')).map(n=>hash(fs.readFileSync(path.join(product,'src/demo',n),'utf8').replaceAll('\r\n','\n').trim())));
const tuning=new Set(['icecrates','dungeonjanitor','atlasshrank','sokobanbasic','notsnake','lunarlockout']);
const cap=1024;
const retry=process.argv.includes('--retry-deadlines');
const options={deterministic:true,primaryMaxExpanded:cap,timeMs:1500,refineTimeMs:1500,refineGate:0};
function signature({status,expanded,effort,solution,refined,lanes}){return {status,expanded,effort,solution,refined,lanes};}
async function assess(row,source,dir,until){
  const engineClient=new WorkerClient(path.join(backends.stock,'mis/engine-worker.cjs'),{engine:path.join(backends.stock,'engine'),validationCache:false});
  const clients={},log=path.join(dir,row.f+'-check.log');
  try{
    row.stage='compile';
    const prepared=await engineClient.request({op:'compile',source},retry?30000:10000);
    row.levels=prepared.levels.length;
    const pool=prepared.levels.filter(l=>l.board.w*l.board.h<=512);
    row.inSize=pool.length;
    if(!pool.length){row.stage='size';return;}
    row.stage='initialize';
    for(const [role,exe] of Object.entries(programs)){
      const client=clients[role]=new NativeMisBackend({engineClient,prepared,exe,source,log:path.join(dir,row.f+'-'+role+'.log')});
      await client.initialize();
    }
    const candidates=[...new Set([pool[0],pool[Math.floor(pool.length/2)],pool[1]].filter(Boolean))];
    for(const [j,l] of candidates.entries()){
      if(j>=2 && row.job)break;
      assert(Date.now()<until-12000);
      const b=l.board,index=l.index,entry={index,w:b.w,h:b.h,id:boardId(b),arms:{}};
      row.fixed.push(entry);
      const order=(row.f+j)%2?['stock','final']:['final','stock'];
      row.stage='warm';
      for(const v of order)await clients[v].solve(b,{strategy:'bfs',maxExpanded:2,timeMs:1500,deterministic:true});
      row.stage='assess';
      // Paired cold assessments with warm workers. Repeat short measurements
      // in reverse order, keeping the first pair separate from warmed repeats.
      for(const v of order){
        const r=await clients[v].assess(b,options);
        entry.arms[v]={ms:r.ms,native:r.transport.native_ms,answer:signature(r)};
      }
      const {stock,final}=entry.arms;
      entry.match=same(stock.answer,final.answer);
      entry.wall=[stock,final].some(a=>a.answer.status==='timeout' && a.answer.expanded<cap);
      if(entry.match&&!entry.wall&&Math.max(stock.ms,final.ms)<25){
        for(const v of order.slice().reverse()){
          const r=await clients[v].assess(b,options);
          entry.arms[v].repeat=r.ms;
          if(!same(signature(r),entry.arms[v].answer))entry.unstable=true;
        }
      }
      row.stage='verification';
      const check=await clients.check.assess(b,options);
      entry.checkMatch=same(signature(check),stock.answer);
      entry.checkWall=check.status==='timeout'&&check.expanded<cap;
      if(!entry.checkMatch)entry.check=signature(check);
      const a=stock.answer;
      if(a.status==='solved'){
        row.stage='replay';
        const replay=await engineClient.request({op:'validate',revision:prepared.revision,board:b,solution:a.solution});
        entry.validated=replay.valid;
        if(!row.job && replay.valid && a.effort>0 && a.solution?.length){
          row.job={id:index,base:{w:b.w,h:b.h,cells:Array.from(b.cells)}};
          row.decision={index,status:'solved',effort:a.effort,usable:true};
        }
      }
    }
    row.stage=row.job?'eligible':'no solved start';
  }catch(e){row.error=error(e);}
  finally{
    for(const c of Object.values(clients))await c.close().catch(()=>{});
    await engineClient.close();
    if(fs.existsSync(log)){
      const s=fs.readFileSync(log,'utf8');
      row.fast=s.includes('checked ');
      if(s.includes('Mismatch'))row.mismatch=s.slice(-450);
    }
  }
}
supervise('fixed',18,async({dir,log,until})=>{
  const all=[];
  for(const [f,g] of games.entries()){
    if(Date.now()>until-30000)throw Error('Cutoff before next game');
    const file=path.join(dir,f+'.json'),source=sourceOf(f);
    if(fs.existsSync(file)){
      const r=read(file);assert.equal(r.sha256,g.sha256);
      if(!(retry && r.stage==='compile' && r.error?.includes('deadline: compile') && !r.retried)){
        all.push(r);continue;
      }
      log({f,previous:r.error,extendedCompileMs:30000});
    }
    const r={f,title:g.title,attribution:g.status,sha256:g.sha256,stage:'tuning',fixed:[],
      exactDemo:demo.has(hash(source.replaceAll('\r\n','\n').trim()))};
    if(!tuning.has(g.title.toLowerCase().replace(/[^a-z]/g,'')))await assess(r,source,dir,until);
    if(retry)r.retried=true;
    save(file,r);all.push(r);
    const progress={f,title:g.title,status:r.stage,selected:r.job?.id,fast:r.fast,matched:r.fixed.map(x=>x.match),error:r.error?.split('\n')[0]};
    log(progress);
    if(f%10===0||r.error||r.mismatch)console.log(f,r.title,r.stage,r.error?.slice(0,100)||'',r.mismatch||'');
  }
  console.log('stages',Object.entries(Object.groupBy(all,r=>r.stage)).map(([k,v])=>[k,v.length]));
}).catch(e=>{console.error(e);process.exitCode=1;});
