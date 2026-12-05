'use strict';
const {fs,path,work,read,root}=require('./paths.cjs'),{spawn}=require('node:child_process'),crypto=require('node:crypto');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function exclusive(name,fn,until=Infinity){
 const marker=path.join(work,'maintenance-request.json'),owner=path.join(work,'gpu-owner.json'),pause=path.join(work,'timing-paused.json');
 const token=crypto.randomUUID();
 while(true){if(Date.now()>=until)return;try{fs.writeFileSync(marker,JSON.stringify({name,token,pid:process.pid,started:new Date().toISOString()}),{flag:'wx'});break;}
  catch(e){if(e.code!=='EEXIST')throw e;await sleep(750);}}
 try{
  while(fs.existsSync(owner)){if(Date.now()>=until)return;try{if(fs.existsSync(pause)&&read(pause).pid===read(owner).pid)break;}catch(e){if(e.code!=='ENOENT')throw e;}await sleep(500);}
  if(Date.now()<until)await fn(token);
 }finally{if(fs.existsSync(marker)&&read(marker).token===token)fs.unlinkSync(marker);}
}
async function run(command,args,log){
 const fd=fs.openSync(log,'w');
 try{await new Promise((resolve,reject)=>{
  const child=spawn(command,args,{cwd:root,windowsHide:true,stdio:['ignore',fd,fd]});child.on('error',reject);child.on('close',code=>code===0?resolve():reject(Error(command+' exited '+code+'; '+log)));
 });}finally{fs.closeSync(fd);}
}
module.exports={exclusive,run};

