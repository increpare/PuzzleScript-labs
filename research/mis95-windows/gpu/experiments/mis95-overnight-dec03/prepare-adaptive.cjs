'use strict';
const {fs,path,packageDir,root,read}=require('./paths.cjs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const out=path.join(root,'build/mis95-adaptive/win-unpacked'),stage=out+'.assembling-'+process.pid;
assert(!fs.existsSync(out),'Adaptive package already exists');
const clone=(from,to)=>{
 fs.mkdirSync(to,{recursive:true});
 for(const d of fs.readdirSync(from,{withFileTypes:true})){
  const src=path.join(from,d.name),dst=path.join(to,d.name);
  if(d.isDirectory())clone(src,dst);else if(d.isFile()){
   try{fs.linkSync(src,dst);}catch(e){if(!['EXDEV','EPERM','EACCES','EMLINK'].includes(e.code))throw e;fs.copyFileSync(src,dst);}
  }else throw Error('Unexpected packaged entry '+src);
 }
};
clone(packageDir,stage);
const backend=path.join(stage,'resources/app/backend'),changes={};
function write(file,data){const temporary=file+'.new-'+process.pid;fs.writeFileSync(temporary,data);fs.renameSync(temporary,file);}
function edit(name,pairs){
 const file=path.join(backend,name);let s=fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
 for(const [a,b] of pairs){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
 write(file,s);changes[name]=s;
}
const file='mis/adaptive-policy.cjs';changes[file]=fs.readFileSync(path.join(__dirname,'adaptive-policy.cjs'),'utf8');write(path.join(backend,file),changes[file]);
edit('mis/generation-session.cjs',[
 ['job.baselineNotify(r);return r;','job.producerEffort=r.baseEffort;job.baselineNotify(r);return r;'],
 ["return this.pool.request(method,packed(board),options,", "return this.producerRequest(method,packed(board),options,"],
 [' async context(c){',' producerRequest(...args){return this.pool.request(...args);}\n async context(c){']
]);
const augment=` producerRequest(...args){
  const pool=this.policy?.producerPool(this);
  if(!pool||pool===this.pool)return super.producerRequest(...args);
  this.policy.reverseLoans++;this.policy.stats.reverse++;
  try{return pool.request(...args).finally(()=>{this.policy.reverseLoans--;});}
  catch(error){this.policy.reverseLoans--;throw error;}
 }
`;
edit('mis/live-generation.cjs',[
 ["const configured=Number(process.env.MIS95_NATIVE_PRODUCERS ?? 1);",`const mode=process.env.MIS95_ADAPTIVE_PRODUCERS;
  if(this.useGpu && (mode==='idle'||mode==='yield'))this.policy=new (require('./adaptive-policy.cjs').ProducerPolicy)(mode);
  const configured=Number(process.env.MIS95_NATIVE_PRODUCERS ?? 1);`],
 ['const job=this.entries.get(row.jobId);if(job', 'const job=this.entries.get(row.jobId);if(job)this.policy?.observe(row,job.producerEffort);if(job'],
 [' spareProducerSlots(){',augment+' spareProducerSlots(){'],
 ['scoreLoans:{...this.scoreLoans}', 'scoreLoans:{...this.scoreLoans},producerPolicy:this.policy?{...this.policy.stats,reverseActive:this.policy.reverseLoans}:null'],
 ['pump(){if(this.closed)return;for(const role', 'pump(){if(this.closed)return;this.policy?.update(this);for(const role'],
 ["limit=role==='cpu'?this.workers:512","limit=role==='cpu'?(this.policy?Math.max(this.workers,this.nativeProducers):this.workers):512"]
]);
const manifestPath=path.join(backend,'assets-manifest.json'),manifest=read(manifestPath);
const identity=read(path.join(path.dirname(packageDir),'identity.json'));
for(const [name,data] of Object.entries(changes)){
 const hash=crypto.createHash('sha256').update(data).digest('hex');manifest.files[name]=hash;identity[name]=hash;
}
write(manifestPath,JSON.stringify(manifest,null,2)+'\n');
fs.renameSync(stage,out);write(path.join(path.dirname(out),'identity.json'),JSON.stringify(identity,null,2)+'\n');
console.log(out);

