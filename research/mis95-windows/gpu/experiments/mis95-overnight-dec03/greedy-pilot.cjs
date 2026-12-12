'use strict';
const {fs,path,root,work,read}=require('./paths.cjs'),{exclusive,run}=require('./reserve.cjs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
exclusive('online greedy standalone pilot',async token=>{
 const pkg=path.join(root,'build/mis95-online'),backend=path.join(pkg,'win-unpacked/resources/app/backend'),rel='mis/gpu-generation.cjs',file=path.join(backend,rel);
 const src=fs.readFileSync(file,'utf8'),start=src.indexOf(' async finishGreedy('),end=src.indexOf(' async scoreCandidate(',start);assert(start>=0&&end>start);
 const s=src.slice(0,start)+fs.readFileSync(path.join(__dirname,'greedy-sidecar.inc'),'utf8').trimEnd()+'\n'+src.slice(end);
 const hash=crypto.createHash('sha256').update(s).digest('hex');
 fs.writeFileSync(file,s);
 for(const [f,k] of [[path.join(backend,'assets-manifest.json'),'files'],[path.join(pkg,'identity.json'),null]]){
  const m=read(f);(k?m[k]:m)[rel]=hash;fs.writeFileSync(f,JSON.stringify(m,null,2));}
 process.env.MIS95_RESERVATION_TOKEN=token;
 await run(process.execPath,[path.join(__dirname,'desktop-trials.cjs'),'greedyPilot'],path.join(work,'greedyPilot.log'));
 require('./analyze.cjs');
}).catch(e=>{console.error(e);process.exitCode=1;});

