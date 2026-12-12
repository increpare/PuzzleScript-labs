'use strict';
const {fs,path,product,previous,packageDir,native}=require('./paths.cjs');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const original=path.join(product,'release/mis/win-unpacked');
assert(fs.existsSync(path.join(original,'mis95.exe')));assert(!fs.existsSync(packageDir),'Use a fresh private package directory');
fs.mkdirSync(path.dirname(packageDir),{recursive:true});fs.cpSync(original,packageDir,{recursive:true});
const backend=path.join(packageDir,'resources/app/backend'),changes=[];
function modify(relative,change){
 const file=path.join(backend,relative),source=fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
 fs.writeFileSync(file,change(source));changes.push(relative);
}
function once(source,old,replacement){assert.equal(source.split(old).length,2,old);return source.replace(old,()=>replacement);}
const helpers={'mis-native-worker.exe':native,'puzzlescript-guided-service.exe':path.join(previous,'dispatch/gpu-build/puzzlescript-guided-service.exe')};
for(const [name,source] of Object.entries(helpers)){const rel='bin/win32-x64/'+name;fs.copyFileSync(source,path.join(backend,rel));changes.push(rel);}
modify('mis/gpu-assistant.cjs',s=>once(s,"const SELECTED_SHA256='75456c484a53c35e14da859d6effd34603663d14d0e7265b66384bedc2ef22a1';",
 "const SELECTED_SHA256='"+hash(helpers['puzzlescript-guided-service.exe'])+"';"));
modify('tools/json-worker.cjs',s=>once(s,"spawn(exe,args,{stdio:","spawn(exe,args,{env:{...process.env,PS_EXPERIMENT_CACHE:process.env.MIS95_TURN_CACHE==='0'?'0':'1'},stdio:"));
modify('cuda/service-client.cjs',s=>once(s,"['--service'],{stdio:","['--service'],{env:{...process.env,PS_EXPERIMENT_COMPACT:process.env.MIS95_COMPACT_NODES==='0'?'0':'1',PS_EXPERIMENT_CREDIT:process.env.MIS95_GPU_POOL_CREDIT==='1'?'1':'0',PS_EXPERIMENT_GROUP:'0'},stdio:"));
modify('mis/fair-generation.cjs',s=>{
 s=once(s,"run:()=>this.scorer.request('assess'","run:()=>this.requestScore('assess'");
 return once(s,' scoreCandidate(job,board,options,context,key){',' requestScore(...args){return this.scorer.request(...args);}\n scoreCandidate(job,board,options,context,key){');
});
modify('mis/gpu-generation.cjs',s=>once(s,"run:()=>this.scorer.request('solve'","run:()=>this.requestScore('solve'"));
modify('mis/live-generation.cjs',s=>{
 s=once(s,'this.entries=new Map();','this.entries=new Map();this.scoreLoans={active:0,started:0,peak:0};');
 s=once(s,' kick(){',` spareProducerSlots(){
  return this.useGpu && this.entries.size && process.env.MIS95_SCORE_LOANS !== '0'
   ? Math.max(0,this.workers-this.entries.size) : 0;
 }
 requestScore(...args){
  const loans=this.scoreLoans;
  if(loans.active>=this.spareProducerSlots() || this.pool.queue.length ||
     this.scorer.slots.some(slot=>!slot.busy) || this.pool.slots.every(slot=>slot.busy))
   return super.requestScore(...args);
  loans.active++;loans.started++;loans.peak=Math.max(loans.peak,loans.active);
  try{return this.pool.request(...args).finally(()=>{loans.active--;});}
  catch(error){loans.active--;throw error;}
 }
 async statistics(){return {...await super.statistics(),scoreLoans:{...this.scoreLoans}};}
 kick(){`);
 return once(s,'\n }\n spareProducerSlots(){','\n  this.broker.slots=this.scoreWorkers+this.spareProducerSlots();this.broker.pump();\n }\n spareProducerSlots(){');
});
const manifestFile=path.join(backend,'assets-manifest.json'),manifest=JSON.parse(fs.readFileSync(manifestFile));
for(const file of changes)manifest.files[file]=hash(path.join(backend,file));
fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2)+'\n');
fs.writeFileSync(path.join(path.dirname(packageDir),'identity.json'),JSON.stringify(Object.fromEntries(changes.map(f=>[f,hash(path.join(backend,f))])),null,2));
console.log('Packaged',changes.length,'runtime changes at',packageDir);
