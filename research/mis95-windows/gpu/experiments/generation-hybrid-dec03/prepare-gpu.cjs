'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const engine = process.env.PS_ENGINE || path.join(process.env.USERPROFILE, 'Documents/GitHub/PuzzleScript-labs');
const out = path.resolve(process.argv[2]);
const reference = path.resolve('gpu/mis/scoring/generated-gpu-r2');
const target = path.join(out, 'cuda');
fs.cpSync(path.join(engine,'native/gpu/cpp'),path.join(out,'cpp'),{recursive:true});
fs.cpSync(path.join(engine,'native/gpu/cuda'),target,{recursive:true});
for (const name of ['device-search.cuh','device-runner.cu']) fs.copyFileSync(path.join(reference,name),path.join(target,name));
fs.copyFileSync(path.join(reference,'scoring-service.cu'),path.join(target,'production-service.cu'));
fs.writeFileSync(path.join(out,'CMakeLists.txt'),fs.readFileSync(path.join(engine,'native/gpu/CMakeLists.txt'),'utf8').replace(/get_filename_component\(ENGINE_ROOT[^\n]+/,'set(ENGINE_ROOT "'+engine.replaceAll('\\','/')+'")'));
function edit(name,fn){const file=path.join(target,name);fs.writeFileSync(file,fn(fs.readFileSync(file,'utf8').replaceAll('\r\n','\n')));}
function one(t,a,b){assert.equal(t.split(a).length,2,a);return t.replace(a,()=>b);}
edit('core.cuh',s=>one(s,'struct Layout {','struct Layout {\n u32 compact_nodes=0;'));
edit('device-search.cuh',s=>{
 const warpHelpers=fs.readFileSync(path.join(__dirname,'packed-nodes.cuh'),'utf8');
 s=one(s,'__global__ void finish_warp(',warpHelpers+'\n__global__ void finish_warp(Layout layout,');
 s=one(s,'u32 qi=blockIdx.x;if(qi>=count)return;auto& q=queries[qi];u32 lane_id=', 'const u32 stride=layout.compact_nodes?8+layout.CELL_CAP*layout.OBJ_WORDS:kw;\n u32 qi=blockIdx.x;if(qi>=count)return;auto& q=queries[qi];u32 lane_id=');
 const lo=s.indexOf('__global__ void finish_warp('),hi=s.indexOf('#ifdef PS_PRODUCTION_SEARCH',lo);let part=s.slice(lo,hi);part=replaceAccess(part);s=s.slice(0,lo)+part+s.slice(hi);
 s=s.replaceAll('finish_warp<<<n,32,0,stream>>>(queries','finish_warp<<<n,32,0,stream>>>(g.l,queries');
 for(const name of ['production_settle','production_insert'])s=s.replace(name+'<<<'+(name==='production_settle'?'n':'lanes')+',32,0,stream>>>(queries',name+'<<<'+(name==='production_settle'?'n':'lanes')+',32,0,stream>>>(g.l,queries');
 const needle='restore_key(l,states+size_t(i)*l.STATE_WORDS,key);lane.fresh=0;';
 s=one(s,needle,'if(l.compact_nodes && lane.fresh!=2 && q.stage!=Root){\n'+
 'const u32 stride=8+l.CELL_CAP*l.OBJ_WORDS; const u32* node=keys+(size_t(qi)*capacity+search_parent(q,a))*stride;\n'+
 'restore_node(l,states+size_t(i)*l.STATE_WORDS,node,pristine+size_t(qi)*kw);\n}else restore_key(l,states+size_t(i)*l.STATE_WORDS,key);lane.fresh=0;');
 // Use the ordinary source layout for all transient keys, including AGAIN.
 s=one(s,'__global__ void restore_lanes(',fs.readFileSync(path.join(__dirname,'restore-node.cuh'),'utf8')+'\n__global__ void restore_lanes(');
 s=one(s,'n*c.capacity*kw*4,n*c.table_size','n*c.capacity*(g.l.compact_nodes?8+g.l.CELL_CAP*g.l.OBJ_WORDS:kw)*4,n*c.table_size');
 s=one(s,'keys(size_t(n)*capacity*kw,arena)','keys(size_t(n)*capacity*(g.l.compact_nodes?8+g.l.CELL_CAP*g.l.OBJ_WORDS:kw),arena)');
 // Reject incorrect compact results before they can enter the graph. Includes level-start and settled late rules.
 s=one(s,'__global__ void pack_active(Layout l,const u32* states,const u32* ops,const u32* status,','__global__ void pack_active(Layout l,const u32* pristine,u32 slots,const u32* states,const u32* ops,u32* status,');
 s=one(s,'hashes[i]=hash_key(key,kw,mask);','if(l.compact_nodes&&!key[0]&&!key[1]){ const u32* root=pristine+size_t(i/slots)*kw; const u32 os=l.CELL_CAP*l.OBJ_WORDS,ms=l.CELL_CAP*l.MOV_WORDS; bool ok=true; for(u32 j=8;j<72;j++)ok &= key[j]==root[j]; for(u32 j=0;j<ms;j++)ok &= key[72+os+j]==0; for(u32 j=0;j<os;j++)ok &= key[72+os+ms+j]==root[72+os+ms+j]; if(!ok){status[i]=2;return;} } hashes[i]=hash_key(key,kw,mask);');
 s=one(s,'pack_active<<<(lanes+31)/32,32,0,stream>>>(g.l,gpu.s','pack_active<<<(lanes+31)/32,32,0,stream>>>(g.l,pristine.p,slots,gpu.s');
 return s;
});
function replaceAccess(t){
 return t.replaceAll('copy_key_warp(keys+size_t(qi)*capacity*kw,key,kw)','store_node(keys+size_t(qi)*capacity*stride,key,stride,kw)')
 .replaceAll('copy_key_warp(keys+index*kw,key,kw)','store_node(keys+index*stride,key,stride,kw)')
 .replaceAll('equal_key_warp(keys+index*kw,key,kw)','matches_node(keys+index*stride,key,stride,kw)');
}
edit('production-search.cuh',s=>{
 for(const func of ['production_settle','production_insert'])s=one(s,'void '+func+'(Query*','void '+func+'(Layout layout,Query*');

 s=s.replace('const u32 qi=blockIdx.x,slots=parents*5;auto& q=queries[qi];','const u32 stride=layout.compact_nodes?8+layout.CELL_CAP*layout.OBJ_WORDS:kw;const u32 qi=blockIdx.x,slots=parents*5;auto& q=queries[qi];');
 s=one(s,'const u32 slots=parents*5,qi=blockIdx.x/slots,a=blockIdx.x%slots,tid=threadIdx.x;','const u32 stride=layout.compact_nodes?8+layout.CELL_CAP*layout.OBJ_WORDS:kw;const u32 slots=parents*5,qi=blockIdx.x/slots,a=blockIdx.x%slots,tid=threadIdx.x;');
 return replaceAccess(s);
});
edit('production-priority.cuh',s=>s.replaceAll('keys+index*kw+72','keys+index*(l.compact_nodes?8+l.CELL_CAP*l.OBJ_WORDS:kw)+(l.compact_nodes?8:72)'));
edit('production-service.cu',s=>{
 s=one(s,'try{canonical_guard(*c->game);',`auto& layout=c->game->l; const auto& ir=c->game->g;
   bool eligible=true;
   for(u32 i=0;i<ir[7];i++)eligible &= ir[ir[13]+i*4+2]==0;
   for(u32 i=0;i<ir[9];i++)eligible &= (ir[ir[14]+i*8+3]&~20u)==0;
   for(u32 i=0;i<ir[10];i++){u32 p=ir[16]+i*18;if(ir[p+17])continue;
    for(u32 j=0;j<ir[23];j++)eligible &= ir[ir[p+15]+j]==0;
    for(u32 j=0;j<ir[24];j++)eligible &= ir[ir[p+16]+j]==0;}
   layout.compact_nodes=eligible && std::getenv("PS_EXPERIMENT_COMPACT") && std::string(std::getenv("PS_EXPERIMENT_COMPACT"))=="1";
   try{canonical_guard(*c->game);`);
 s=one(s,'if(j->debug){','if(j->debug){require(!g.l.compact_nodes,"Full graph debug export requires the full layout");');
 s=one(s,'{"node_capacity",ji(p.config.capacity)}','{"resident_key_words",ji(p.context->game->l.compact_nodes?8+p.context->game->l.CELL_CAP*p.context->game->l.OBJ_WORDS:p.config.kw)},{"node_capacity",ji(p.config.capacity)}');
 return s;
});
