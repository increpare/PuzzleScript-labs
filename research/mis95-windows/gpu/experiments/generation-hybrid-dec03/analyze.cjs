'use strict';
const {fs,path,root,backend,native,shipped,work,read}=require('./paths.cjs');
const assert=require('node:assert/strict');
const median=values=>{const s=values.slice().sort((a,b)=>a-b);return s.length?(s[(s.length-1)>>1]+s[s.length>>1])/2:null;};
const sum=values=>values.reduce((a,b)=>a+b,0),avg=v=>sum(v)/v.length;
const thresholds=read(path.join(work,'thresholds.json')),groups={},names={},modes=['native-control','native-cache','hybrid-control','hybrid-cache','hybrid-compact','hybrid-both'];
const blank=()=>({coverage:0,distinct:0,qual:0,first:0,fourth:0,restricted1:0,restricted4:0,solvedGpu:0,boundedGpu:0,fallback:0,gpuExpanded:0,auxSolved:0,emitted:0});
function addStudy(study,modes,families){
 const runs=[],verification=[];
 for(const f of families){
  const cohort=study==='credit'?([0,2].includes(f)?'followup':'confirm'):study;
  const dir=path.join(work,cohort+'-f'+f);if(!fs.existsSync(path.join(dir,'summary.json')))continue;
  for(const name of ['verification','score-verification']){
   const file=path.join(dir,name+'.json');if(fs.existsSync(file)){const {passed,winning_claims,distinct_paths,gpu_queries,gpu_deferred_rejected,claims,unique_attempts}=read(file);verification.push({name,f,passed,winning_claims,distinct_paths,gpu_queries,gpu_deferred_rejected,claims,unique_attempts});}
  }
  for(const mode of modes)for(let t=0;t<3;t++){
   const baseDir=study==='credit'&&['native-cache','hybrid-control'].includes(mode)?path.join(work,'bulk-f'+f):dir;
   const sub=path.join(baseDir,'f'+f+'-'+mode+'-t'+t),r=read(path.join(sub,'result.json'));names[f]=r.game;
   const bases=thresholds[f].threshold.map(val=>({val,best:0,seen:new Set(),qual:new Set(),time:[]}));
   const lines=fs.readFileSync(path.join(sub,'candidates.jsonl'),'utf8').trim();
   const metrics=blank();
   for(const line of lines?lines.split('\n'):[]){const e=JSON.parse(line),b=bases[e.jobId];assert(e.observed_ms<=5000);b.best=Math.max(b.best,e.result.effort);b.seen.add(e.key);if(e.result.effort>=b.val&&!b.qual.has(e.key)){b.qual.add(e.key);b.time.push(e.observed_ms);}metrics.emitted++;}
   for(const b of bases){metrics.coverage+=+(b.seen.size>0);metrics.distinct+=b.seen.size;metrics.qual+=b.qual.size;metrics.first+=+(b.qual.size>0);metrics.fourth+=+(b.qual.size>=4);metrics.restricted1+=b.time[0]??5000;metrics.restricted4+=b.time[3]??5000;}
   assert.equal(metrics.coverage,r.outputs.filter(b=>b.top.length).length);
   Object.assign(metrics,{solvedGpu:r.stats.gpu_score?.gpu_solved||0,boundedGpu:r.stats.gpu_score?.gpu_bounded||0,fallback:r.stats.gpu_score?.cpu_fallbacks||0,gpuExpanded:r.stats.gpu?.gpu_expanded||0,auxSolved:r.stats.controller.aux_solved||0});
   runs.push({f,t,mode,metrics,best:bases.map(b=>b.best),setup:r.setup_ms,warm:r.warm_ms,peakDevice:r.stats.gpu?.gpu?.peak_device_bytes});
  }
 }
 if(!runs.length)return;
 const aggregate={},family={},matched={};
 function aggregates(input){
  const totals=[0,1,2].map(t=>Object.fromEntries(Object.keys(blank()).map(k=>[k,sum(input.filter(r=>r.t===t).map(r=>r.metrics[k]))])));
  return {trials:totals,median:Object.fromEntries(Object.keys(blank()).map(k=>[k,median(totals.map(a=>a[k]))]))};
 }
 for(const mode of modes){
  const a=runs.filter(r=>r.mode===mode);aggregate[mode]=aggregates(a);
  for(const f of families)(family[f]??={})[mode]=aggregates(a.filter(r=>r.f===f)).median;
  matched[mode]={};for(const base of modes){if(base===mode)continue;const log=[];
   for(const r of a){const b=runs.find(x=>x.mode===base&&x.t===r.t&&x.f===r.f);for(let i=0;i<r.best.length;i++)if(r.best[i]&&b.best[i])log.push(Math.log(r.best[i]/b.best[i]));}
   matched[mode][base]={common:log.length,bestEffortRatio:Math.exp(avg(log))};
  }
 }
 groups[study]={aggregate,family,matched,verification};
}
addStudy('bulk',modes,[0,1,2,3,4,5]);
addStudy('followup',['hybrid-both','hybrid-credit','hybrid-group','hybrid-native-score'],[0,2]);
addStudy('credit',['native-cache','hybrid-control','hybrid-both','hybrid-credit'],[0,1,2,3,4,5]);
const fixed={};
for(const name of ['cache-fixed','gpu-fixed','dispatch-fixed']){
 const file=path.join(work,name,'summary.json');if(!fs.existsSync(file))continue;const rows=read(file),test=row=>name==='cache-fixed'?row.mode==='on':name==='gpu-fixed'?row.compact:row.group;
 fixed[name]=[...new Set(rows.map(r=>r.f))].map(f=>{const a=rows.filter(r=>r.f===f),off=a.filter(r=>!test(r)),on=a.filter(test);return {f,off:median(off.map(r=>r.ms)),on:median(on.map(r=>r.ms)),beforeWords:off[0].words?.[0],afterWords:on[0].words?.[0],hits:name==='cache-fixed'?sum(fs.readFileSync(path.join(work,'cache-audit','native-'+f+'-0-on.log'),'utf8').split(/\r?\n/).filter(l=>l.startsWith('turn-cache ')).slice(1).map(l=>+l.split(' ')[1])):undefined};});
}
const live={};
for(const study of ['live','live-cold','live-saturated']){
 const file=path.join(work,study,'summary.json');if(!fs.existsSync(file))continue;
 const rows=read(file),by={};
 function stats(a){
  const m=a.flatMap(row=>row.metrics);
  return {jobs:m.length,qual:m.reduce((acc,r)=>acc+r.qual,0),first:m.filter(r=>r.first!==null).length,fourth:m.filter(r=>r.fourth!==null).length,restricted1:avg(m.map(r=>r.first??5000)),restricted4:avg(m.map(r=>r.fourth??5000)),best:median(m.map(r=>r.best)),loans:sum(a.map(r=>r.loans)),peakLoans:Math.max(...a.map(r=>r.peakLoans)),donors:sum(a.map(r=>r.donations)),cpuPeak:Math.max(...a.map(r=>r.cpuPeak)),replays:sum(a.map(r=>r.replayed)),setup:median(a.map(r=>r.setup))};
 }
 for(const mode of new Set(rows.map(r=>r.mode))){
  const a=rows.filter(r=>r.mode===mode);by[mode]={overall:stats(a),separate:{}};
  for(const f of [0,5])for(const count of new Set(a.map(r=>r.count))){const subset=a.filter(r=>r.f===f&&r.count===count);by[mode].separate[f+'-'+count]=stats(subset);}
 }
 live[study]=by;
}
const crypto=require('node:crypto'),os=require('node:os');
const executableFiles={shippedNative:shipped,shippedCuda:path.join(backend,'bin/win32-x64/puzzlescript-guided-service.exe'),experimentalNative:native,experimentalCuda:path.join(work,'gpu-build/puzzlescript-guided-service.exe'),dispatchCuda:path.join(work,'dispatch/gpu-build/puzzlescript-guided-service.exe')};
const sha256=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const provenance={cpu:os.cpus()[0].model,logicalProcessors:os.cpus().length,device:read(path.join(work,'bulk-f0/f0-hybrid-control-t0/identity.json')).gpu.device,executables:Object.fromEntries(Object.entries(executableFiles).filter(([,file])=>fs.existsSync(file)).map(([k,file])=>[k,sha256(file)])),frozenThresholds:sha256(path.join(work,'thresholds.json')),generationManifest:sha256(path.join(root,'gpu/mis/scoring/fixtures/generation/manifest.json'))};
const file=path.join(work,'analysis.json');fs.writeFileSync(file,JSON.stringify({provenance,names,fixed,groups,live},null,2));console.log('Analyzed',Object.keys(groups),Object.keys(live),file);
