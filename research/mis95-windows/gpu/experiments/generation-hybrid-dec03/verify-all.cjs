'use strict';
const {fs,path,root,work}=require('./paths.cjs');
const {spawn}=require('node:child_process');
async function verify(dir,script,name){
 const out=fs.openSync(path.join(dir,name+'.log'),'w');
 try{await new Promise((resolve,reject)=>{const file=script==='score-verify.cjs'?path.join(__dirname,'evidence-audit.cjs'):path.join(root,'gpu/mis/scoring',script);const child=spawn(process.execPath,[file,dir],{stdio:['ignore',out,out],windowsHide:true});child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error(script+' failed for '+dir+'; see '+name+'.log')));});}finally{fs.closeSync(out);}
}
(async()=>{const dirs=process.argv.includes('--confirm')?[1,3,4,5].map(f=>'confirm-f'+f):['bulk-f0','bulk-f1','bulk-f2','bulk-f3','bulk-f4','bulk-f5','followup-f0','followup-f2'];
 let index=0,errors=[];await Promise.all(Array.from({length:3},async()=>{while(index<dirs.length){const dir=path.join(work,dirs[index++]);for(const [file,out,expected] of [['verify.cjs','verify-original','verification.json'],['score-verify.cjs','verify-score','score-verification.json']]){
  if(fs.existsSync(path.join(dir,expected)))continue;
  try{await verify(dir,file,out);console.log('Verified',path.basename(dir),file);}catch(e){errors.push(e.message);console.error(e.message);}
 }}}));if(errors.length)throw Error(errors.join('\n'));})().catch(e=>{console.error(e.message);process.exitCode=1;});

