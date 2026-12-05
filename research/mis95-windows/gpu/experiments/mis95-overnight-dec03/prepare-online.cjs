'use strict';
const {fs,path,work}=require('./paths.cjs'),assert=require('node:assert/strict');
const stage=path.join(work,'stage1/gpu'),out=path.join(work,'online/gpu');
fs.mkdirSync(out,{recursive:true});fs.cpSync(stage,out,{recursive:true});
for(const f of ['mis-greedy.cuh','online-rank.cuh'])fs.copyFileSync(path.join(__dirname,f),path.join(out,'cuda',f));
function edit(f,changes){
 const file=path.join(out,'cuda',f);let s=fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
 for(const [a,b] of changes){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
 fs.writeFileSync(file,s);
}
edit('device-search.cuh',[
 ['#include "production-priority.cuh"','#include "production-priority.cuh"\n#include "online-rank.cuh"'],
 ['require(policy=="parallel-bfs"||','require(policy=="mis-greedy"||policy=="parallel-bfs"||'],
 ['c.guided=policy=="greedy"?1:', 'c.guided=policy=="mis-greedy"?5:policy=="greedy"?1:'],
 ['if(c.guided>=3)sizes', 'if(c.guided==3||c.guided==4)sizes'],
 ['novelty_seen(cfg.guided>=3?', 'novelty_seen((cfg.guided==3||cfg.guided==4)?'],
 ['if(settings.guided){\n  production_settle<<<','if(settings.guided && settings.guided!=5){\n  production_settle<<<'],
 ['if(settings.guided)production_rank<<<', 'if(settings.guided==5)production_mis_rank<<<lanes,32,0,stream>>>(gpu.g.p,g.l,queries.p,keys.p,heuristic_values.p,priority_values.p,capacity,kw,slots);\n  else if(settings.guided)production_rank<<<'],
 ['q.guided==4?"novelty-tie":"parallel-bfs"', 'q.guided==4?"novelty-tie":q.guided==5?"mis-greedy":"parallel-bfs"'],
 ['q.guided>=3?novelty_buckets','(q.guided==3||q.guided==4)?novelty_buckets'],
 ['q.guided>=3?novelty_words','(q.guided==3||q.guided==4)?novelty_words']
]);
edit('production-service.cu',[
 ['j->context->policy=="parallel-bfs"?"device-exact-bfs":"device-guided"', 'j->context->policy=="parallel-bfs"?"device-exact-bfs":j->context->policy=="mis-greedy"?"device-exact-mis-greedy":"device-guided"'],
 ['c->policy=="parallel-bfs"?1:parents','c->policy=="greedy"?parents:1'],
 ['require(c->policy=="greedy"||','require(c->policy=="mis-greedy"||c->policy=="greedy"||'],
 ['try{canonical_guard(*c->game);','try{if(c->policy=="mis-greedy")require(eligible,"MIS greedy requires deterministic settled boards");canonical_guard(*c->game);']
]);

