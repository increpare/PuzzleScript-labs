'use strict';
const {fs,path,host,engine,work,fixture,read,shipped,native}=require('./paths.cjs'),{WorkerClient}=require(path.join(host,'worker-client.cjs')),{NativeMisBackend}=require(path.join(host,'native-backend.cjs')),assert=require('node:assert/strict'),readline=require('node:readline');
const out=path.join(work,'cache-correctness');fs.mkdirSync(out);const rows=[];
async function compare(f,source,boards){
 const w=new WorkerClient(path.join(host,'engine-worker.cjs'),{engine});let a,b;
 try{const p=await w.request({op:'compile',source});
  const options={engineClient:w,prepared:p,source};
  process.env.PS_EXPERIMENT_CACHE='1';process.env.PS_EXPERIMENT_COUNTS='1';
  a=new NativeMisBackend({...options,exe:shipped,log:path.join(out,'reference-'+f+'.log')});b=new NativeMisBackend({...options,exe:native,log:path.join(out,'cached-'+f+'.log')});await Promise.all([a.initialize(),b.initialize()]);
  for(const board of boards)for(const cap of [1,32,1024]){
   const opts={timeMs:60000,refineTimeMs:60000,primaryMaxExpanded:cap,refineGate:0,deterministic:true};
   const [x,y]=await Promise.all([a.assess(board,opts),b.assess(board,opts)]);for(const k of ['status','solution','expanded','lanes','effort','refined'])assert.deepStrictEqual(x[k],y[k],JSON.stringify({f,cap,k,x,y}));
   if(y.status==='solved')assert((await w.request({op:'validate',revision:p.revision,board,solution:y.solution})).valid);
   rows.push({f,cap,status:y.status});
  }
 }finally{await Promise.all([a?.close(),b?.close()]);await w.close();}
}
(async()=>{for(let f=0;f<6;f++){
 const boards=[],seen=new Set(),file=path.join(work,'bulk-f'+f,'f'+f+'-hybrid-control-t0','evaluations.jsonl'),lines=readline.createInterface({input:fs.createReadStream(file),crlfDelay:Infinity});
 for await(const line of lines){const r=JSON.parse(line),k=JSON.stringify(r.board);if(r.board&&!seen.has(k)){seen.add(k);boards.push(r.board);if(boards.length===12)break;}}
 await compare(f,fs.readFileSync(path.join(fixture,'game'+f+'.txt'),'utf8'),boards);
 }
 for(const [idx,id] of [689,690,915].entries()){const dir=path.join(fixture,'../seed'),c=read(path.join(dir,'after-'+id+'.json'));await compare(6+idx,fs.readFileSync(path.join(dir,'game-'+(id===915?115:89)+'.txt'),'utf8'),[c.board]);}
 fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify({passed:true,rows}));console.log('Fixed-cap comparisons',rows.length);
})().catch(e=>{console.error(e);process.exitCode=1;});
