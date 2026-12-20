'use strict';
const base=require('../gallery/common.cjs');
const {fs,path,assert,read,hash,root,out,sourceOf}=base;
const release=path.join(root,'build/mis95-rules/win-unpacked/resources/app');
const backend=path.join(release,'backend');
const native='bin/win32-x64/mis-native-worker.exe';
const cuda='bin/win32-x64/puzzlescript-guided-service.exe';
const origin=read(path.join(__dirname,'../rules/evidence/worker.json'));
const manifest=p=>read(path.join(p,'backend/assets-manifest.json')).files;
const before=manifest(release);
assert.equal(hash(JSON.stringify(before)),origin.identity);
function verify(app){
  const files=manifest(app);
  assert.equal(files[native],origin.after);
  assert.equal(files[cuda],origin.cuda);
  for(const [name,h] of Object.entries(files))assert.equal(hash(fs.readFileSync(path.join(app,'backend',name))),h,name);
  return hash(JSON.stringify(files));
}
const survey=label=>fs.readFileSync(path.join(out,'survey',label+'.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l));
const data=label=>path.join(out,'auto-'+label);
const get=(label,f)=>read(path.join(data(label),f+'.json'));
const gallery=read(path.join(out,'rules-live/plan.json')).map(p=>{
  const r=read(path.join(out,'fixed',p.f+'.json'));
  assert.equal(r.sha256,p.sha256);assert.equal(r.decision.index,p.level);
  return {...p,job:r.job,decision:r.decision};
});
const sourcePedro=file=>{
  assert(/^PEDROPSI_DATABASE_[a-z0-9_-]+\.txt$/i.test(file));
  return fs.readFileSync(path.join(process.env.MIS95_CORPUS||'D:/Projects/google_gist_scraper','dumpprocessed',file),'utf8');
};
const source=p=>{
  const s=p.file?sourcePedro(p.file):sourceOf(p.f);
  assert.equal(hash(s),p.sha256);return s;
};
async function supervise(label,minutes,fn){
  return base.supervise('auto-'+label,minutes,async ctx=>{
    ctx.log({previous:verify(release),worker:origin.after});
    return fn(ctx);
  });
}
const {WorkerClient}=require(path.join(backend,'mis/worker-client.cjs'));
const {NativeMisBackend}=require(path.join(backend,'mis/native-backend.cjs'));
const engineClient=()=>new WorkerClient(path.join(backend,'mis/engine-worker.cjs'),{engine:path.join(backend,'engine'),validationCache:false});
const fail=e=>{console.error(e);process.exitCode=1;};
module.exports={...base,release,backend,native,cuda,origin,manifest,verify,survey,data,get,gallery,sourcePedro,source,supervise,engineClient,NativeMisBackend,fail};
