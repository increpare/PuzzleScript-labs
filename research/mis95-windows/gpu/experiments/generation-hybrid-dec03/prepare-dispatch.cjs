'use strict';
const {fs,path,work}=require('./paths.cjs'),assert=require('node:assert/strict');
const out=path.join(work,'dispatch/gpu'),source=path.join(work,'gpu');
fs.cpSync(source,out,{recursive:true});
function edit(file,fn){const name=path.join(out,'cuda',file);fs.writeFileSync(name,fn(fs.readFileSync(name,'utf8').replaceAll('\r\n','\n')));}
function one(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
edit('core.cuh',s=>one(s,'u32 compact_nodes=0;','u32 compact_nodes=0,group_actions=0;'));
edit('cooperative.cuh',s=>one(s,'u32 board=blockIdx.x,lane=threadIdx.x;if(board>=n)return;','u32 board=blockIdx.x,lane=threadIdx.x;if(board>=n)return;\n if(l.group_actions && n%5==0)board=(board%(n/5))*5+board/(n/5);'));
edit('production-service.cu',s=>{
 s=one(s,'layout.compact_nodes=eligible','layout.group_actions=std::getenv("PS_EXPERIMENT_GROUP") && std::string(std::getenv("PS_EXPERIMENT_GROUP"))=="1";\n   layout.compact_nodes=eligible');
 s=one(s,'p->keys=uint64_t(slots)*p->config.capacity*p->config.kw*4;',`const bool credit=c->game->l.compact_nodes && std::getenv("PS_EXPERIMENT_CREDIT") && std::string(std::getenv("PS_EXPERIMENT_CREDIT"))=="1";
   const u32 resident_words=credit?8+c->game->l.CELL_CAP*c->game->l.OBJ_WORDS:p->config.kw;
   p->keys=uint64_t(slots)*p->config.capacity*resident_words*4;`);
 return s;
});
edit('device-search.cuh',s=>{
 const expr='const u32* key=lane.fresh==2?packed+size_t(i)*kw:q.stage==Root?pristine+size_t(qi)*kw:keys+(size_t(qi)*capacity+search_parent(q,a))*kw;';
 s=one(s,expr+'if(l.compact_nodes','if(l.compact_nodes');
 return one(s,'}else restore_key(l,states+size_t(i)*l.STATE_WORDS,key);','}else {'+expr+'restore_key(l,states+size_t(i)*l.STATE_WORDS,key);}');
});

