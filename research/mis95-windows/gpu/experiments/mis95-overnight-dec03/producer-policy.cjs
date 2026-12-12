'use strict';
const {fs,path,packageDir,read}=require('./paths.cjs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const backend=path.join(packageDir,'resources/app/backend'),relative='mis/live-generation.cjs',file=path.join(backend,relative);
let s=fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
function replace(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
replace('this.entries=new Map();',`this.entries=new Map();
  const configured=Number(process.env.MIS95_NATIVE_PRODUCERS ?? 1);
  this.nativeProducers=Number.isInteger(configured)?Math.max(1,Math.min(this.workers,configured)):1;`);
replace('this.broker.slots=this.scoreWorkers+this.spareProducerSlots();',`if(count>0 && count<this.nativeProducers){
   // Replicas have independent mutation histories and share the compiled base.
   // Preserve dormant replicas across revisions of the assignment list.
   const extra=this.nativeProducers-count;
   for(const [index,job] of this.jobs.entries()){
    const n=Math.floor(extra/count)+(index<extra%count?1:0);
    const replicas=job.nativeReplicas??=[];
    while(replicas.length<n){
     const i=replicas.length+1,source=job.contexts[0];
     replicas.push({role:'cpu',index:i,job,seed:this.core.hashString('native-replica/'+job.msg.seed+'/'+i),
      maxSeen:source.maxSeen,steps:0,busy:false,gen:null});
    }
    this.contexts.cpu.push(...replicas.slice(0,n));
   }
  }
  this.broker.slots=this.scoreWorkers+this.spareProducerSlots();`);
replace('Math.max(0,this.workers-this.entries.size)','Math.max(0,this.workers-Math.max(this.nativeProducers,this.entries.size))');
replace('for(const c of job.contexts){if(!c.gen)continue;', 'for(const c of [...job.contexts,...(job.nativeReplicas||[])]){if(!c.gen)continue;');
fs.writeFileSync(file,s);
const hash=crypto.createHash('sha256').update(s).digest('hex');
for(const [p,key] of [[path.join(backend,'assets-manifest.json'),'files'],[path.join(path.dirname(packageDir),'identity.json'),null]]){
 const object=read(p);(key?object[key]:object)[relative]=hash;fs.writeFileSync(p,JSON.stringify(object,null,2)+'\n');
}
