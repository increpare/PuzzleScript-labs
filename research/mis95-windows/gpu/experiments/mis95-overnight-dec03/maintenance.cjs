'use strict';
const {fs,path,product,root,work,read}=require('./paths.cjs');
const {spawn}=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const marker=path.join(work,'maintenance-request.json'),owner=path.join(work,'gpu-owner.json'),pause=path.join(work,'timing-paused.json');
const token=crypto.randomUUID(),out=path.join(work,'maintenance-'+Date.now()),steps=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function persist(){fs.writeFileSync(path.join(out,'steps.json'),JSON.stringify(steps,null,2));}
async function run(name,command,args,{cwd=root,env={},timeout=900000}={}){
 const log=fs.openSync(path.join(out,name+'.log'),'w');const start=Date.now();let child,expire;
 try{
  const result=await new Promise(resolve=>{
   child=spawn(command,args,{cwd,env:{...process.env,...env},windowsHide:true,stdio:['ignore',log,log]});
   child.on('error',e=>resolve(String(e)));child.on('close',(code,signal)=>resolve(code??signal??'unknown'));
   expire=setTimeout(()=>child.kill(),timeout);
  });steps.push({name,result,ms:Date.now()-start});persist();console.log(name,result);
  return result===0;
 }finally{clearTimeout(expire);fs.closeSync(log);}
}
async function main(){
 fs.mkdirSync(out,{recursive:true});
 fs.writeFileSync(marker,JSON.stringify({token,pid:process.pid,out,started:new Date().toISOString()}),{flag:'wx'});
 console.log('Reserved maintenance at the next available cell boundary',out);
 try{
  while(fs.existsSync(owner)){
   const current=read(owner);
   if(fs.existsSync(pause)&&read(pause).pid===current.pid)break;
   try{process.kill(current.pid,0);}catch(e){if(e.code==='ESRCH')break;if(e.code!=='EPERM')throw e;}
   await sleep(1000);
  }
  const node=(name,script)=>run(name,process.execPath,[path.join(__dirname,script)]);
  const build=(name,tool,dir)=>run(name,'powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(root,'gpu/experiments/generation-hybrid-dec03',tool),path.join(work,dir)]);
  const prep=await node('prepare-graph','prepare-graph.cjs');
  const native=prep&&await build('build-native','build-native.ps1','graph');
  const devicePrep=await node('prepare-device','prepare-device.cjs');
  const gpu=devicePrep&&await build('build-device','build-gpu.ps1','graph-gpu');
  const captured=native&&await node('collect-graphs','collect-graphs.cjs');
  const manifests=captured&&await node('graph-manifests','graph-manifest.cjs');
  if(manifests && gpu){
   for(const name of ['oracle','physical']){
    const result=path.join(out,'graph-'+name+'-results.json');
    if(await run('graph-'+name,path.join(work,'graph-gpu/gpu-build/puzzlescript-guided-service.exe'),[path.join(work,'graph-'+name+'.json'),result])){
     const expected=read(path.join(work,'graph-'+name+'.json')).families.reduce((n,f)=>n+f.cases.length,0);
     assert.equal(read(result).length,expected);fs.copyFileSync(result,path.join(work,'graph-'+name+'-results.json'));
    }
   }
  }
  const systemTests=['--test desktop/mis/files.test.cjs','src/tests/mis_board_node.js','src/tests/mis_generation_pool_node.js','--test src/tests/mis_recovery_node.cjs','src/tests/mis_core_node.js','src/tests/mis_transform_analysis_node.js','src/tests/portable_semantics_node.js','src/tests/aggregate_win_semantics_node.js','src/tests/mis_optimization_node.js','src/tests/mis_tools_node.js','src/tests/mis_rule_goals_node.js'];
  for(const entry of systemTests){
   const args=entry.split(' ');await run('test-'+path.basename(args.at(-1)),process.execPath,args,{cwd:product});
  }
  await run('packaged-smoke',process.execPath,[path.join(__dirname,'packaged-smoke.cjs')],{env:{DEBUG:'pw:browser*,pw:api'},timeout:180000});
  fs.writeFileSync(path.join(work,'maintenance-latest.json'),JSON.stringify({out,steps},null,2));
 }finally{if(fs.existsSync(marker)&&read(marker).token===token)fs.unlinkSync(marker);}
 process.exitCode=steps.every(x=>x.result===0)?0:1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});

