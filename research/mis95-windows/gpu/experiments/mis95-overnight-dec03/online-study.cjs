'use strict';
const {fs,path,root,work}=require('./paths.cjs'),{exclusive,run}=require('./reserve.cjs');
const dir=path.join(work,'online-study-'+Date.now());fs.mkdirSync(dir);
exclusive('online exact greedy',async()=>{
 await run(process.execPath,[path.join(__dirname,'prepare-online.cjs')],path.join(dir,'prepare.log'));
 await run('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(root,'gpu/experiments/generation-hybrid-dec03/build-gpu.ps1'),path.join(work,'online')],path.join(dir,'build.log'));
 await run(process.execPath,[path.join(__dirname,'online-fixed.cjs')],path.join(dir,'fixed.log'));
}).catch(e=>{console.error(e);process.exitCode=1;});

