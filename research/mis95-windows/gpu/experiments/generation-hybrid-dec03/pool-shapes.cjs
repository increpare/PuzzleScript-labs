'use strict';
const {fs,path,work}=require('./paths.cjs'),readline=require('node:readline');
(async()=>{const rows=[];
 for(let f=0;f<6;f++)for(const mode of ['hybrid-both','hybrid-credit']){
  const study=[0,2].includes(f)?'followup':'confirm',file=path.join(work,study+'-f'+f,'f'+f+'-'+mode+'-t0','evaluations.jsonl'),counts=new Map();
  for await(const line of readline.createInterface({input:fs.createReadStream(file),crlfDelay:Infinity})){
   const r=JSON.parse(line),q=r.result.bfs_evidence?.gpu??r.result.gpu;if(!q?.pool_slots||!['score','gpu'].includes(r.role))continue;
   const key=JSON.stringify([r.role,q.pool_slots,q.node_capacity,q.resident_key_words]);counts.set(key,1+(counts.get(key)||0));
  }
  for(const [k,count] of counts){const [role,slots,nodes,words]=JSON.parse(k);rows.push({f,mode,role,slots,nodes,words,count});}
 }
 fs.writeFileSync(path.join(work,'pool-shapes.json'),JSON.stringify(rows));})().catch(e=>{console.error(e);process.exitCode=1;});
