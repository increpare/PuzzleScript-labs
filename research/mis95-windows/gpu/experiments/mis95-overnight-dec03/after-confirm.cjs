'use strict';
const {fs,path,work,root,read}=require('./paths.cjs');
const {spawn}=require('node:child_process');
const state=path.join(work,'after-confirm.json');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function child(name,script,args=[]){
 const fd=fs.openSync(path.join(work,name+'.log'),'a');
 try{return await new Promise((resolve,reject)=>{
  const p=spawn(process.execPath,[path.join(__dirname,script),...args],{cwd:root,windowsHide:true,stdio:['ignore',fd,fd]});
  p.on('error',reject);p.on('close',code=>resolve(code??1));
 });}finally{fs.closeSync(fd);}
}
(async()=>{
 fs.writeFileSync(state,JSON.stringify({pid:process.pid,state:'waiting-for-confirm',started:new Date().toISOString()}),{flag:'wx'});
 try{
  while(!fs.existsSync(path.join(work,'desktop-confirm/DONE.json')))await sleep(5000);
  const lock=path.join(work,'gpu-owner.json');
  while(fs.existsSync(lock)||fs.existsSync(path.join(work,'maintenance-request.json')))await sleep(500);
  fs.writeFileSync(lock,JSON.stringify({pid:process.pid,phase:'lifecycle'}),{flag:'wx'});
  let lifecycle;
  try{lifecycle=await child('lifecycle','lifecycle.cjs');}finally{if(read(lock).pid===process.pid)fs.unlinkSync(lock);}
  const adaptive=await child('adaptive','desktop-trials.cjs',['adaptive']);
  if(adaptive===0)await child('analyze','analyze.cjs');
  fs.writeFileSync(path.join(work,'after-confirm-results.json'),JSON.stringify({lifecycle,adaptive}));
  process.exitCode=lifecycle||adaptive;
 }finally{fs.unlinkSync(state);}
})().catch(e=>{console.error(e);process.exitCode=1;});

