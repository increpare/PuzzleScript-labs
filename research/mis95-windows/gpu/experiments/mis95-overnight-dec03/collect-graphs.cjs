'use strict';
const {fs,path,root,work,host,engine,fixture,read}=require('./paths.cjs'),assert=require('node:assert/strict');
const {WorkerClient}=require(path.join(host,'worker-client.cjs')),{NativeMisBackend}=require(path.join(host,'native-backend.cjs'));
const out=path.join(work,'reference-graphs');fs.mkdirSync(out,{recursive:true});const identities=[];
(async()=>{for(let f=0;f<6;f++){
 const engineWorker=new WorkerClient(path.join(host,'engine-worker.cjs'),{engine});let native;
 try{const source=fs.readFileSync(path.join(fixture,'game'+f+'.txt'),'utf8'),prepared=await engineWorker.request({op:'compile',source});
  process.env.MIS95_GRAPH_PREFIX=path.join(out,'f'+f);process.env.PS_EXPERIMENT_CACHE='0';
  native=new NativeMisBackend({engineClient:engineWorker,prepared,source,exe:path.join(work,'graph/native/mis-turn-worker.exe'),log:path.join(out,'native-'+f+'.log')});await native.initialize();
  for(let i=0;i<24;i++){const c=read(path.join(root,'gpu/mis/scoring/out/lane-profile-r2/case-'+f+'-'+i+'.json'));
   const r=await native.assess(c.board,c.options);for(const k of ['status','solution','expanded','lanes','effort'])assert.deepStrictEqual(r[k],c.result[k]);
   assert(fs.statSync(path.join(out,'f'+f+'-'+i+'.bin')).size>28);
   identities.push({f,i,lanes:r.lanes,original:native.original});
  }console.log('captured',f,24);
 }finally{await native?.close();await engineWorker.close();}
}fs.writeFileSync(path.join(out,'identities.json'),JSON.stringify(identities));})().catch(e=>{console.error(e);process.exitCode=1;});
