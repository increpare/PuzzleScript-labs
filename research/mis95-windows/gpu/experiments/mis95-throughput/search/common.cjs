'use strict';
const base=require('../autopresets/common.cjs');
const {fs,path,assert,hash,read,verify,root,out}=base;
const release=path.join(root,'build/mis95-auto/win-unpacked/resources/app');
const backend=path.join(release,'backend');
const previous=require('../autopresets/freeze.json');
const data=label=>base.data('search-'+label);
const get=(label,name)=>read(path.join(data(label),name+'.json'));
const stage=v=>path.join(out,'search-build',v);
const preview=path.join(root,'build/mis95-search/win-unpacked/resources/app');
const {WorkerClient}=require(path.join(backend,'mis/worker-client.cjs'));
const {NativeMisBackend}=require(path.join(backend,'mis/native-backend.cjs'));
const engineClient=()=>new WorkerClient(path.join(backend,'mis/engine-worker.cjs'),{engine:path.join(backend,'engine'),validationCache:false});
async function supervise(label,minutes,fn){
  return base.supervise('search-'+label,minutes,async ctx=>{
    assert.equal(verify(release),previous.builds.after);
    ctx.log({control:previous.builds.after,worker:previous.worker,cuda:previous.cuda});
    return fn(ctx);
  });
}
module.exports={...base,release,backend,previous,data,get,stage,preview,supervise,engineClient,NativeMisBackend};
