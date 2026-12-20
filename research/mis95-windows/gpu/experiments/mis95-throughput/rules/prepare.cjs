'use strict';
const {fs,path,assert,read,hash,games,out,sourceOf,backends,save,supervise}=require('../gallery/common.cjs');
const {WorkerClient}=require(path.join(backends.stock,'mis/worker-client.cjs'));
const v8=require('node:v8');
supervise('rules-inputs',12,async({dir,log,until})=>{
  for(const [f,g] of games.entries()){
    if(!read(path.join(out,'fixed',f+'.json')).fixed.length)continue;
    const dest=path.join(dir,f+'.bin');
    if(fs.existsSync(dest))continue;
    assert(Date.now()<until-65000);
    const worker=new WorkerClient(path.join(backends.stock,'mis/engine-worker.cjs'),{engine:path.join(backends.stock,'engine')});
    try{
      const data=await worker.request({op:'compile',source:sourceOf(f)},60000);
      assert.equal(data.source_sha256,g.sha256);
      const bytes=v8.serialize(data);
      fs.writeFileSync(dest+'.tmp',bytes);fs.renameSync(dest+'.tmp',dest);
      log({f,hash:hash(bytes)});
      if(!(f%20))console.log(f,g.title);
    }finally{await worker.close();}
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
