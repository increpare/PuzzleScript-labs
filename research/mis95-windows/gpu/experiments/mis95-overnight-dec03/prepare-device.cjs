'use strict';
const {fs,path,work}=require('./paths.cjs');
const assert=require('node:assert/strict');
const src=path.join(work,'stage1/gpu'),out=path.join(work,'graph-gpu/gpu');
fs.mkdirSync(out,{recursive:true});
for(const directory of ['cuda','cpp'])fs.cpSync(path.join(src,directory),path.join(out,directory),{recursive:true});
for(const f of ['frontiers.cuh','mis-greedy.cuh','graph-device.cu'])fs.copyFileSync(path.join(__dirname,f),path.join(out,'cuda',f));
const cmake=fs.readFileSync(path.join(src,'CMakeLists.txt'),'utf8');
assert.equal(cmake.split('cuda/production-service.cu').length,2);
fs.writeFileSync(path.join(out,'CMakeLists.txt'),cmake.replace('cuda/production-service.cu','cuda/graph-device.cu'));

