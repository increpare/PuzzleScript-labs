'use strict';
const assert=require('node:assert/strict');
const {fs,path,product,root,work,read,verifyBenchmarkHost}=require('../../mis95-overnight-dec03/paths.cjs');
const {exclusive}=require('../../mis95-overnight-dec03/reserve.cjs');
const {createHash}=require('node:crypto');
const hash=data=>createHash('sha256').update(data).digest('hex');
const out=path.join(root,'tmp/mis95-throughput/gallery');
const archive=process.env.MIS95_GALLERY||path.resolve(product,'../PuzzleScript/.local-ai/android-survey-2026-10-23/corpus/gallery_profiling');
const manifest=path.join(archive,'manifest.json');
const digest=hash(fs.readFileSync(manifest));
assert.equal(digest,'14ea19b290217fd6d90ade918daf91b32421e880759e504bb0695bcc29cc5937');
const games=read(manifest).entries;
assert.equal(games.length,142);
function sourceOf(f){
  const game=games[f],source=fs.readFileSync(path.join(archive,game.sourceFile),'utf8');
  assert.equal(hash(source),game.sha256);
  return source;
}
const app={stock:path.join(product,'release/mis/win-unpacked/resources/app'),
  final:path.join(root,'build/mis95-throughput/win-unpacked/resources/app')};
const backends={stock:path.join(app.stock,'backend'),final:path.join(app.final,'backend'),check:path.join(out,'../check/backend')};
const programs=Object.fromEntries(Object.entries(backends).map(([v,d])=>[v,path.join(d,'bin/win32-x64/mis-native-worker.exe')]));
const expected=JSON.parse(fs.readFileSync(path.join(__dirname,'../evidence/parity.jsonl'),'utf8').split('\n')[0]).programs;
const provenance=read(path.join(__dirname,'../evidence/provenance.json'));
function save(file,r){
  const tmp=file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(r));fs.renameSync(tmp,file);
}
function error(e){return String(e.stack||e).slice(0,800);}
async function supervise(label,minutes,run){
  const hardware={...verifyBenchmarkHost(),release:require('node:os').release(),node:process.version};
  const identity={};
  for(const [role,file] of Object.entries(programs)){
    assert.equal(hash(fs.readFileSync(file)),expected[role]);
    if(role==='check')continue;
    const d=backends[role];
    const files=read(path.join(d,'assets-manifest.json')).files;
    for(const [name,h] of Object.entries(files))assert.equal(hash(fs.readFileSync(path.join(d,name))),h,name);
    for(const [name,change] of Object.entries(provenance.changes)){
      const h=change[role==='stock'?'before':'after'];
      if(h)assert.equal(hash(fs.readFileSync(path.join(d,name))),h,name);
    }
    assert.equal(hash(fs.readFileSync(path.join(d,'bin/win32-x64/puzzlescript-guided-service.exe'))),provenance.cuda);
    identity[role]=hash(JSON.stringify(files));
  }
  const stamp=Date.now(),until=stamp+minutes*60000,dir=path.join(out,label);
  fs.mkdirSync(dir,{recursive:true});
  const owner=path.join(work,'night-supervisor.json'),receipt=path.join(dir,stamp+'.jsonl');
  const log=r=>{fs.appendFileSync(receipt,JSON.stringify({time:new Date().toISOString(),...r})+'\n');};
  const start={pid:process.pid,receipt,until,hardware,digest,programs:expected,cuda:provenance.cuda,identity};
  assert(!fs.existsSync(path.join(work,'gpu-owner.json')));
  fs.writeFileSync(owner,JSON.stringify(start),{flag:'wx'});
  log(start);console.log('start',receipt,hardware);
  const timer=setTimeout(()=>{log({cutoff:true});process.exit(2);},until-Date.now());
  try {
    await exclusive('MIS95 gallery '+label,async()=>{
      await run({dir,log,until,hardware,identity});
      log({complete:true});console.log('complete',label);
    },until);
  } catch(e){log({error:error(e)});throw e;}
  finally{clearTimeout(timer);if(read(owner).pid===process.pid)fs.unlinkSync(owner);}
}
module.exports={fs,path,root,product,read,assert,hash,games,out,sourceOf,app,backends,programs,save,error,supervise};
