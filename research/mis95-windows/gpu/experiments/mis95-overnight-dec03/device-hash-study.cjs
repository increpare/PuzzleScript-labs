'use strict';
const assert=require('node:assert/strict');
const {fs,path,work,root,read}=require('./paths.cjs');
const {exclusive,run}=require('./reserve.cjs');
const until=Date.parse(process.argv[2]);assert(Number.isFinite(until));
const out=path.join(work,'device-hash'),logdir=path.join(work,'device-hash-study-'+Date.now());
fs.mkdirSync(logdir);
async function study(){
  if(Date.now()>until-10*60*1000)return;
  await run(process.execPath,[path.join(__dirname,'prepare-device-hash.cjs')],path.join(logdir,'prepare.log'));
  await run('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(root,'gpu/experiments/generation-hybrid-dec03/build-gpu.ps1'),out],path.join(logdir,'build.log'));
  // Use the existing native BFS / original Labs replay oracle. The fixed work,
  // references and timing windows stay identical. Only the executable/modes vary.
  const file=path.join(__dirname,'fixed.cjs');
  let code=fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
  function once(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
  once("path.join(work,'fixed-warp'),modes=['scalar','warp','parallel-hash']",
    "path.join("+JSON.stringify(logdir)+",'fixed'),modes=['warp','parallel-hash','fused-board','root-delta']");
  once('stage1,fixture,read,shipped','fixture,read,shipped');
  once("const {WorkerClient}=","const stage1="+JSON.stringify(path.join(out,'gpu-build/puzzlescript-guided-service.exe'))+";\nconst {WorkerClient}=");
  once('modes.indexOf(mode)','modes.indexOf(mode)+1');
  once("mode:modes[(t+f+m)%3]","mode:modes[(t+f+m)%modes.length]");
  once('m<3;m++','m<modes.length;m++');
  once("if(f===0)await runMode({worker,prepared,source,samples,references,f,mode:'parallel-hash',t:3,bits:1});",
    "if(f===0)for(const mode of ['fused-board','root-delta'])await runMode({worker,prepared,source,samples,references,f,mode,t:3,bits:1});");
  // Run the fixture driver as a child: its completion/failure is the commit boundary.
  const driver=path.join(logdir,'fixed-driver.cjs');
  fs.writeFileSync(driver,"const Module=require('node:module');const file="+JSON.stringify(file)+
    ";const mod=new Module(file,module);mod.filename=file;mod.paths=Module._nodeModulePaths(require('node:path').dirname(file));mod._compile("+JSON.stringify(code)+",file);");
  await run(process.execPath,[driver],path.join(logdir,'fixed.log'));
  const result=read(path.join(logdir,'fixed/summary.json'));
  assert(result.passed && result.rows.length===74);
  const byMode={};
  for(const mode of ['warp','parallel-hash','fused-board','root-delta']){
    const totals=[0,1,2].map(t=>result.rows.filter(r=>r.t===t && r.mode===mode && r.bits===64).reduce((sum,r)=>sum+r.ms,0));
    byMode[mode]=totals.sort((a,b)=>a-b)[1];
  }
  fs.writeFileSync(path.join(work,'device-hash-verified.json'),JSON.stringify({passed:true,logdir,byMode,rows:result.rows},null,2));
}
if(!fs.existsSync(path.join(work,'device-hash-verified.json')))
  exclusive('GPU visited-state hash comparison',study,until).catch(error=>{console.error(error);process.exitCode=1;});
