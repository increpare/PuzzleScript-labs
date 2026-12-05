'use strict';
const {fs,path,work,root}=require('./paths.cjs'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
const [before,next]=process.argv.slice(2);
assert((before==='adaptive' && next==='bulk')||(before==='bulk' && next==='authored'));
const state=path.join(work,'queued-'+next+'.json'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 fs.writeFileSync(state,JSON.stringify({pid:process.pid,before,next,started:new Date().toISOString()}),{flag:'wx'});
 try{
  while(!fs.existsSync(path.join(work,'desktop-'+before,'DONE.json'))||
    fs.existsSync(path.join(work,'gpu-owner.json'))||fs.existsSync(path.join(work,'maintenance-request.json')))await sleep(3000);
  const fd=fs.openSync(path.join(work,next+'.log'),'a');try{
   const code=await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[path.join(__dirname,'desktop-trials.cjs'),next],{cwd:root,windowsHide:true,stdio:['ignore',fd,fd]});
    child.on('error',reject);child.on('close',code=>resolve(code??1));
   });
   require('./analyze.cjs');process.exitCode=code;
  }finally{fs.closeSync(fd);}
 }finally{fs.unlinkSync(state);}
})().catch(e=>{console.error(e);process.exitCode=1;});

