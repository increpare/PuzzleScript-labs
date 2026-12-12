'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..'),work=path.join(root,'tmp/mis95-overnight-dec03');
const src=path.join(root,'tmp/generation-hybrid-dec03/dispatch/gpu'),out=path.join(work,'stage1/gpu');
fs.mkdirSync(work,{recursive:true});fs.cpSync(src,out,{recursive:true});
function edit(file,fn){const p=path.join(out,'cuda',file);fs.writeFileSync(p,fn(fs.readFileSync(p,'utf8').replaceAll('\r\n','\n')));}
function one(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
edit('core.cuh',s=>one(s,'u32 compact_nodes=0,group_actions=0;','u32 compact_nodes=0,group_actions=0,parallel_io=0;'));
edit('device-search.cuh',s=>{
 s=one(s,'__global__ void restore_lanes(',fs.readFileSync(path.join(__dirname,'warp-state.cuh'),'utf8')+'\n__global__ void restore_lanes(');
 for(const [oldName,newName] of [['restore_lanes','restore_warp'],['pack_active','pack_warp']]){
  const pattern=new RegExp(oldName+'<<<\\(lanes\\+31\\)/32,32,0,stream>>>\\([^;]+;','g'),matches=s.match(pattern);assert.equal(matches?.length,1);
  const old=matches[0],and=old.replace(oldName+'<<<(lanes+31)/32',newName+'<<<lanes');
  s=one(s,old,'if(g.l.parallel_io){'+and+'}else{'+old+'}');
 }return s;
});
edit('production-service.cu',s=>{
 s=one(s,'layout.group_actions=','const char* io=std::getenv("MIS95_GPU_WARP_IO");layout.parallel_io=io && std::string(io)=="parallel-hash"?2u:io && std::string(io)=="warp"?1u:0u;\n   layout.group_actions=');
 return one(s,'{"resident_key_words",','{"parallel_io",ji(p.context->game->l.parallel_io)},{"resident_key_words",');
});
