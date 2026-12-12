'use strict';
const {fs,path,root,host,engine,work,fixture,read,native,shipped}=require('./paths.cjs');
const assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const {WorkerClient}=require(path.join(host,'worker-client.cjs')),{NativeMisBackend}=require(path.join(host,'native-backend.cjs'));
const audit=process.argv.includes('--audit'),out=path.join(work,audit?'cache-audit':'cache-fixed');
fs.mkdirSync(out);const rows=[];
(async()=>{for(let f=0;f<6;f++){
 const worker=new WorkerClient(path.join(host,'engine-worker.cjs'),{engine}), source=fs.readFileSync(path.join(fixture,'game'+f+'.txt'),'utf8'),p=await worker.request({op:'compile',source});
 const cases=Array.from({length:24},(_,i)=>read(path.join(root,'gpu/mis/scoring/out/lane-profile-r2/case-'+f+'-'+i+'.json')));
 try{for(let t=0;t<(audit?1:3);t++)for(const mode of (audit?['on']:t%2?['on','off']:['off','on'])){
  process.env.PS_EXPERIMENT_CACHE=mode==='on'?'1':'0';
  if(audit)process.env.PS_EXPERIMENT_COUNTS='1';
  const client=new NativeMisBackend({engineClient:worker,prepared:p,source,exe:native,log:path.join(out,'native-'+f+'-'+t+'-'+mode+'.log')});await client.initialize();
  try{await client.assess(cases[0].board,cases[0].options);
   const started=performance.now(),results=[];for(const c of cases)results.push(await client.assess(c.board,c.options));const ms=performance.now()-started;
   for(let i=0;i<cases.length;i++){const a=results[i],b=cases[i].result;for(const k of ['status','solution','expanded','lanes','effort'])assert.deepStrictEqual(a[k],b[k],JSON.stringify({f,i,mode,k}));
    assert((await worker.request({op:'validate',revision:p.revision,board:cases[i].board,solution:a.solution})).valid);}
   rows.push({f,t,mode,ms});console.log('fixed',f,t,mode,ms.toFixed(1));
  }finally{await client.close();}
 }}finally{await worker.close();}
}fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(rows));})().catch(e=>{console.error(e);process.exitCode=1;});
