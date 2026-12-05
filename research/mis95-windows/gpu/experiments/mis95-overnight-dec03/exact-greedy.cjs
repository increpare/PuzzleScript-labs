'use strict';
const {fs,path,host}=require('./paths.cjs'),Module=require('node:module'),assert=require('node:assert/strict');
// Keep the actual standalone board translator, cancellation and CUDA receipt checks.
const src=path.join(host,'exact-bfs.cjs'),mod=new Module(src,module);
let s=fs.readFileSync(src,'utf8').replaceAll('\r\n','\n');
for(const [a,b] of [['ExactBfs','ExactGreedy'],['parallel-bfs','mis-greedy'],['device-exact-bfs','device-exact-mis-greedy'],['GPU BFS','GPU MIS greedy'],["query='score-'","query='mis-greedy-'"]]){
 assert(s.includes(a));s=s.replaceAll(a,b);
}
mod.filename=src;mod.paths=Module._nodeModulePaths(path.dirname(src));mod._compile(s,src);module.exports=mod.exports;

