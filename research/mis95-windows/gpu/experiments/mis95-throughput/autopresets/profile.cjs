'use strict';
// A stratified probe for diagnosis, independent of the live bandit's choices.
const {fs,path,assert,read,hash,out,release,backend,native,gallery,source,data,save,supervise,engineClient,NativeMisBackend,fail}=require('./common.cjs');
const variant=process.argv[2]||'before';
assert(/^[a-z0-9]+$/.test(variant));
const app=variant==='before'?release:path.join(out,'auto-build',variant);
const coreFile=path.join(app,'backend/engine/src/js/mis/mis_core.js');
const C=require(coreFile);
const getBin=f=>require('node:v8').deserialize(fs.readFileSync(f));
const digest=hash(fs.readFileSync(coreFile));
const prefix=id=>id.replace(/-.*/,'');
supervise('probe-'+variant,18,async({dir,log,until})=>{
  log({variant,digest});
  for(const [i,p] of gallery.entries()){
    const file=path.join(dir,p.f+'.json');
    if(fs.existsSync(file)){assert.equal(read(file).digest,digest);continue;}
    const {model,facts,sha256}=getBin(path.join(data('models'),p.f+'.bin'));
    assert.equal(p.sha256,sha256);
    const prepared=getBin(path.join(out,'rules-inputs',p.f+'.bin'));
    const s=source(p);
    const b={...p.job.base,cells:Int32Array.from(p.job.base.cells)};
    const presets=C.derivePresets(model,facts),list=variant==='before'?presets:C.autoPresets(model,b,presets);
    let worker;
    const engine={async request(msg){
      if(!worker){worker=engineClient();await worker.request({op:'compile',source:s},30000);}
      return worker.request(msg);
    }};
    const client=new NativeMisBackend({engineClient:engine,prepared,exe:path.join(backend,native),source:s,log:path.join(dir,p.f+'.log')});
    const rows=[],cache=new Map(),sample=variant==='before'?4:6;
    const cap=Math.min(4096,Math.max(192,4*p.effort));
    const prior=variant==='before'?null:read(path.join(data('probe-before'),p.f+'.json'));
    try{
      await client.initialize();
      for(const [index,t] of list.entries()){
        assert(Date.now()<until-30000);
        const program=C.parseTransform(t.text,model);
        if(program.errors.length||!program.statements.length){rows.push({index,id:t.id,errors:program.errors});continue;}
        const same=prior?.rows.find(r=>r.id===t.id&&r.text===hash(t.text));
        if(same){rows.push({...same,index});continue;}
        const rng=C.makeRng(parseInt(hash('MIS auto probe/'+sha256+'/'+t.id).slice(0,8),16));
        const pool=new Map(),trials=32;
        const row={index,id:t.id,type:prefix(t.id),text:hash(t.text),trials,noop:0,unique:0,distinct:0,drift:0,ms:0,scored:0,solved:0,hard:0,timeout:0,peak:0,edits:0,examples:[]};
        for(let k=0;k<trials;k++){
          const start=performance.now();
          const candidate=C.runTransform(model,program,b,null,rng);
          row.ms+=performance.now()-start;
          const d=C.boardDiffCount(candidate,b,model.stride);
          if(!d){row.noop++;continue;}
          const key=C.cellsKey(candidate.cells);
          if(!pool.has(key)){
            pool.set(key,candidate);row.unique++;row.drift+=d;
            if(d>=Math.max(2,Math.ceil(b.w*b.h*.02)))row.distinct++;
          }
        }
        for(const [key,board] of pool){
          if(row.scored>=sample)break;
          if(!cache.has(key)){
            const r=await client.assess({...board,cells:Array.from(board.cells)},{deterministic:true,primaryMaxExpanded:cap,timeMs:1500,refineTimeMs:1500,refineGate:0});
            cache.set(key,{status:r.status,effort:r.effort||0,ms:r.ms,expanded:r.expanded});
          }
          const r=cache.get(key);row.scored++;row.solved+=Number(r.status==='solved');row.timeout+=Number(r.status==='timeout');
          row.hard+=Number(r.status==='solved'&&r.effort>p.effort);
          row.peak=Math.max(row.peak,r.effort);row.edits+=r.ms;
          row.examples.push({...r,key:hash(key),drift:C.boardDiffCount(board,b,model.stride)});
        }
        rows.push(row);
      }
    }finally{await client.close();if(worker)await worker.close();}
    const result={f:p.f,title:p.title,effort:p.effort,digest,sha256,cap,rows};
    save(file,result);log({i,f:p.f,presets:rows.length,assessed:cache.size});
    if(!(i%10))console.log(i,p.title,rows.length,cache.size);
  }
}).catch(fail);
