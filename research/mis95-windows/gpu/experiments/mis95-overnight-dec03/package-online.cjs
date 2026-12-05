'use strict';
const {fs,path,root,work,read}=require('./paths.cjs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
assert(read(path.join(work,'online-greedy-verified.json')).passed);assert(read(path.join(work,'online-native-verified.json')).passed);
const previous=path.join(root,'build/mis95-adaptive'),out=path.join(root,'build/mis95-online'),stage=out+'.assembling-'+process.pid;
assert(!fs.existsSync(out),'Promote from a fresh private directory');fs.cpSync(previous,stage,{recursive:true});
const backend=path.join(stage,'win-unpacked/resources/app/backend'),changes=[],hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function edit(file,pairs){
 const dest=path.join(backend,file);let s=fs.readFileSync(dest,'utf8').replaceAll('\r\n','\n');
 for(const [a,b] of pairs){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
 fs.writeFileSync(dest,s);changes.push(file);
}
for(const [name,file] of [['mis-native-worker.exe','online/native/mis-turn-worker.exe'],['puzzlescript-guided-service.exe','online/gpu-build/puzzlescript-guided-service.exe']]){
 const dst='bin/win32-x64/'+name;fs.copyFileSync(path.join(work,file),path.join(backend,dst));changes.push(dst);
}
const service='bin/win32-x64/puzzlescript-guided-service.exe';
const old=read(path.join(stage,'win-unpacked/resources/app/backend/assets-manifest.json')).files[service];
edit('mis/gpu-assistant.cjs',[["const SELECTED_SHA256='"+old+"';","const SELECTED_SHA256='"+hash(path.join(backend,service))+"';"]]);
let exact=fs.readFileSync(path.join(backend,'mis/exact-bfs.cjs'),'utf8');
for(const [a,b] of [['ExactBfs','ExactGreedy'],['parallel-bfs','mis-greedy'],['device-exact-bfs','device-exact-mis-greedy'],['GPU BFS','GPU MIS greedy'],["query='score-'","query='mis-greedy-'"]]){
 assert(exact.includes(a));exact=exact.replaceAll(a,b);
}
fs.writeFileSync(path.join(backend,'mis/exact-greedy.cjs'),exact);changes.push('mis/exact-greedy.cjs');
edit('mis/shared-client.cjs',[["mode==='parallel-bfs'?'device-exact-bfs':'device-guided'","mode==='parallel-bfs'?'device-exact-bfs':mode==='mis-greedy'?'device-exact-mis-greedy':'device-guided'"]]);
edit('mis/gpu-generation.cjs',[
 ['this.gpuAdmission=new FairBroker',`this.greedyMode=process.env.MIS95_OFFLOAD_GREEDY||'off';
  this.greedyStats={attempts:0,solved:0,bounded:0,fallbacks:0};this.gpuAdmission=new FairBroker`],
 ['this.exactAvailable=true;',`this.exactAvailable=true;
  if(this.greedyMode==='always'||this.greedyMode==='pressure'){
   const {ExactGreedy}=require('./exact-greedy.cjs');
   this.greedy=new ExactGreedy({engine:this.engine,engineClient:this.engineClient,prepared:this.prepared,directory:path.join(this.directory,'gpu-greedy'),
    client:this.assistant.shared.view('mis-greedy'),reference:this.gpuOptions.reference,exe:this.assistant.exe,capacity:32,contexts:2});
   await this.greedy.initialize(source);this.greedyReady=true;
  }`],
 [' async scoreCandidate(job,board,options,context,key){',fs.readFileSync(path.join(__dirname,'greedy-sidecar.inc'),'utf8')+'\n async scoreCandidate(job,board,options,context,key){'],
 ['{...options,skipBfs:true}',`{...options,skipBfs:true,skipGreedy:this.greedyReady &&
    (this.greedyMode==='always' || (this.broker.queue.length>0 && this.gpuAdmission.queue.length===0 && this.gpuAdmission.active.size<8))}`],
 ['  const gpu=await this.gpuAdmission.submit(',`  if(!(await this.finishGreedy(job,board,context,key,partial,timeout,options.deterministic)))return {status:'timeout',cancelled:true};
  const gpu=await this.gpuAdmission.submit(`],
 ['gpu_score:{...this.scoreStats,','gpu_score:{...this.scoreStats,misGreedy:{...this.greedyStats},'],
 ['await this.exact?.close();','await this.greedy?.close();await this.exact?.close();']
]);
const identity=read(path.join(stage,'identity.json')),fp=path.join(backend,'assets-manifest.json'),manifest=read(fp);
for(const rel of changes){identity[rel]=hash(path.join(backend,rel));manifest.files[rel]=identity[rel];}
fs.writeFileSync(fp,JSON.stringify(manifest,null,2));fs.writeFileSync(path.join(stage,'identity.json'),JSON.stringify(identity,null,2));
fs.renameSync(stage,out);console.log(out);

