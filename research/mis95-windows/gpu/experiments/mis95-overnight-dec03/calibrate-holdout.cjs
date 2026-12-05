'use strict';
const {fs,path,product,host,engine,work,read,shipped}=require('./paths.cjs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {WorkerClient}=require(path.join(host,'worker-client.cjs')),{NativeMisBackend}=require(path.join(host,'native-backend.cjs'));
const {exclusive}=require('./reserve.cjs');
const files=['sokoban_basic','icecrates','atlas shrank','lunar_lockout','notsnake','dungeon janitor'];
const core=require(path.join(engine,'src/js/mis/mis_core.js'));
async function main(){
 const out=path.join(work,'authored-holdout');fs.mkdirSync(out,{recursive:true});
 for(const [f,file] of files.entries()){
  const dest=path.join(out,'calibration-'+f+'.json');if(fs.existsSync(dest))continue;
  const source=fs.readFileSync(path.join(product,'src/demo',file+'.txt'),'utf8'),client=new WorkerClient(path.join(host,'engine-worker.cjs'),{engine});
  let native;
  try{
   const prepared=await client.request({op:'compile',source}),{model}=await client.request({op:'generation_model',revision:prepared.revision});
   const transforms=core.derivePresets(model).slice(0,3).map(({id,text})=>({id,text}));
   const eligible=prepared.levels.filter(l=>l.board.w*l.board.h<=512);const decisions=[],jobs=[];
   native=new NativeMisBackend({engineClient:client,prepared,exe:shipped,source,log:path.join(out,'native-'+f+'.log')});await native.initialize();
   // Sample authored levels in source order. The cap and thresholds are independent of every compared configuration.
   for(const level of eligible.slice(0,12)){
    const r=await native.assess(level.board,{timeMs:120000,refineTimeMs:120000,primaryMaxExpanded:6000,refineGate:0,deterministic:true});
    const usable=transforms.length>0&&r.status==='solved'&&r.validated_original&&r.effort>0;
    decisions.push({index:level.index,status:r.status,effort:r.effort,usable});
    if(!usable)continue;
    const id=level.index;jobs.push({id,base:level.board,transforms,adaptive:true,parents:'elite',keep:8,threshold:Math.ceil(1.25*r.effort)});
    if(jobs.length>=4)break;
   }
   fs.writeFileSync(path.join(out,'game'+f+'.txt'),source);
   const report={f,file,sha256:crypto.createHash('sha256').update(source).digest('hex'),authored:prepared.levels.length,withinGpuCapacity:eligible.length,decisions,jobs};
   fs.writeFileSync(dest+'.tmp',JSON.stringify(report));fs.renameSync(dest+'.tmp',dest);console.log(file,jobs.length,eligible.length);
  }finally{await native?.close();await client.close();}
 }
 const calibration=files.map((_,f)=>read(path.join(out,'calibration-'+f+'.json')));
 assert(calibration.some(c=>c.jobs.length));fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(calibration));
}
exclusive('held-out game calibration',main).catch(e=>{console.error(e);process.exitCode=1;});

