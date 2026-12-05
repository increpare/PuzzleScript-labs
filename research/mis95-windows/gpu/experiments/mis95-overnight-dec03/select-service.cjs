'use strict';
const {fs,path,packageDir,stage1,work,read}=require('./paths.cjs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
assert(read(path.join(work,'fixed-warp/summary.json')).passed);
const backend=path.join(packageDir,'resources/app/backend'),bin='bin/win32-x64/puzzlescript-guided-service.exe',assistant='mis/gpu-assistant.cjs';
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const dst=path.join(backend,bin),bridge=path.join(backend,assistant),old=hash(dst),next=hash(stage1);
const source=fs.readFileSync(bridge,'utf8'),pin="const SELECTED_SHA256='"+old+"';";assert(source.includes(pin));
fs.copyFileSync(stage1,dst);fs.writeFileSync(bridge,source.replace(pin,"const SELECTED_SHA256='"+next+"';"));
for(const [f,k] of [[path.join(backend,'assets-manifest.json'),'files'],[path.join(path.dirname(packageDir),'identity.json'),null]]){
 const manifest=read(f),files=k?manifest[k]:manifest;files[bin]=next;files[assistant]=hash(bridge);fs.writeFileSync(f,JSON.stringify(manifest,null,2)+'\n');
}
console.log('Verified package service',next);
