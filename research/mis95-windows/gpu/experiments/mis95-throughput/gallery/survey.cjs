'use strict';
// Run separately after all live timings. Static IR coverage only, no solver
// measurements. The original source archives are read-only throughout.
const {fs,path,assert,read,hash,games,out,sourceOf,backends,programs,save,error,supervise}=require('./common.cjs');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const {WorkerClient}=require(path.join(backends.stock,'mis/worker-client.cjs'));
const {NativeMisBackend}=require(path.join(backends.stock,'mis/native-backend.cjs'));
const corpus=process.env.MIS95_CORPUS||'D:/Projects/google_gist_scraper';
const exe=path.join(out,'survey/survey.exe');
const text=f=>fs.readFileSync(f,'utf8');
const digest=source=>hash(source.replaceAll('\r\n','\n').trim());
const readRows=f=>fs.existsSync(f)?text(f).trim().split('\n').filter(Boolean).map(s=>JSON.parse(s)):[];
const append=(file,r)=>fs.appendFileSync(file,JSON.stringify(r)+'\n');
const inputs=(folder,filter)=>fs.readdirSync(path.join(corpus,folder)).filter(filter).sort();

class Scanner {
  constructor(){this.proc=null;}
  start(){
    const proc=spawn(exe,[],{windowsHide:true,stdio:['pipe','pipe','ignore']});
    proc.stdin.on('error',()=>{});
    const line=readline.createInterface({input:proc.stdout,crlfDelay:Infinity});
    this.proc=proc;
    this.lines=line[Symbol.asyncIterator]();
    this.done=new Promise((resolve,reject)=>{proc.once('close',resolve);proc.once('error',reject);});
  }
  async inspect(source,limit=15000){
    if(!this.proc)this.start();
    const timeout=setTimeout(()=>this.proc?.kill(),limit);
    try{
      const data=Buffer.from(source);
      const n=Buffer.alloc(4);n.writeUInt32LE(data.length);
      this.proc.stdin.write(Buffer.concat([n,data]));
      const {done,value}=await this.lines.next();
      if(done){
        const code=await this.done;
        this.proc=null;
        return {ok:false,exit:code};
      }
      const result=JSON.parse(value);
      if(result.ok)assert.equal(result.plan===1,result.flags.length===0);
      return result;
    }finally{clearTimeout(timeout);}
  }
  async close(){
    if(!this.proc)return;
    this.proc.stdin.end();
    await this.done;this.proc=null;
  }
}
async function desktopSource(source,f,dir){
  // Let the packaged backend pick the original or reduced source as usual.
  const engineClient=new WorkerClient(path.join(backends.stock,'mis/engine-worker.cjs'),{engine:path.join(backends.stock,'engine')});
  let backend;
  try{
    const prepared=await engineClient.request({op:'compile',source});
    backend=new NativeMisBackend({engineClient,prepared,source,exe:programs.stock,log:path.join(dir,'source-'+f+'.log')});
    await backend.initialize();
    return {selected:backend.original?'original':'prepared',code:backend.original?source:prepared.source};
  }finally{if(backend)await backend.close().catch(()=>{});await engineClient.close();}
}
function classify(){
  const groups=new Map();
  const base=path.join(corpus,'dumpprocessed_classified');
  const folders=fs.readdirSync(base,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name).sort();
  for(const [id,folder] of folders.entries()){
    const originals=fs.readdirSync(path.join(base,folder,'originals')).filter(n=>n.endsWith('.txt'));
    for(const n of originals){
      assert(!groups.has(n),n);
      groups.set(n,id);
    }
  }
  return groups;
}
async function batch(scanner,dir,log,until,tag,files,folder,groups){
  const dest=path.join(dir,tag+'.jsonl'),prior=readRows(dest);
  for(const [i,row] of prior.entries())assert.equal(row.file,files[i]);
  let failures=0;
  for(let i=prior.length;i<files.length;i++){
    assert(Date.now()<until-20000);
    const file=files[i],source=text(path.join(corpus,folder,file));
    const stats=await scanner.inspect(source);
    if('exit' in stats && ++failures>20)throw Error('Repeated compiler exits');
    append(dest,{i,file,group:groups.get(file),source:digest(source),...stats});
    if(i===0||(i+1)%2000===0){log({tag,i});console.log(tag,i);}
  }
  log({tag,count:files.length,failures});
}
async function gallery(scanner,dir,log,until){
  const dest=path.join(dir,'gallery.jsonl'),previous=readRows(dest);
  for(const [f,g] of games.entries()){
    if(f<previous.length){assert.equal(previous[f].sha256,g.sha256);continue;}
    assert(Date.now()<until-45000);
    const source=sourceOf(f),bench=read(path.join(out,'fixed',f+'.json'));
    const record={f,sha256:g.sha256,raw:await scanner.inspect(source)};
    if(bench.fixed.length){
      let selected;
      try{selected=await desktopSource(source,f,dir);}
      catch(e){record.error=error(e);}
      if(selected){
        record.selected=selected.selected;
        record.solver=await scanner.inspect(selected.code);
        record.selectedHash=hash(selected.code);
        record.sizes=bench.fixed.map(l=>l.w*l.h);
        record.observed=bench.fast;
        record.predicted=!!record.solver.plan && record.sizes.some(x=>x<=256);
      }
    }
    append(dest,record);
    if(f%20===0||record.error||record.observed!==record.predicted){
      log({f,error:record.error,observed:record.observed,predicted:record.predicted});console.log(f,g.title,record.observed,record.predicted);
    }
  }
}
supervise('survey',30,async({dir,log,until})=>{
  const scanner=new Scanner();
  const meta={compiler:hash(fs.readFileSync(exe)),header:hash(fs.readFileSync(path.join(__dirname,'../quick-turn.hpp'))),
    corpus:read(path.join(corpus,'dumpprocessed_compiles/.puzzlescript_corpus_manifest.json')).content_signature,
    families:read(path.join(corpus,'dumpprocessed_classified/.puzzlescript_tree_manifest.json')).content_signature};
  const info=path.join(dir,'inputs.json');
  if(fs.existsSync(info))assert.deepEqual(read(info),meta);else save(info,meta);
  const pedro=inputs('dumpprocessed',n=>/^PEDROPSI_DATABASE_.*\.txt$/.test(n));
  const large=inputs('dumpprocessed_compiles',n=>n.endsWith('.txt'));
  try{
    if(process.argv.includes('--retry')){
      const retries=path.join(dir,'retry.jsonl');
      const saved=new Set(readRows(retries).map(r=>r.source));
      for(const row of readRows(path.join(dir,'wild.jsonl')).filter(r=>'exit' in r&&!saved.has(r.source))){
        const code=text(path.join(corpus,'dumpprocessed_compiles',row.file));
        assert.equal(digest(code),row.source);
        const stats=await scanner.inspect(code,60000);
        append(retries,{i:row.i,source:row.source,limit:60000,...stats});
        log({retry:row.i,ok:stats.ok});
        console.log('retried',row.i,stats);
      }
      return;
    }
    const test=await scanner.inspect(sourceOf(9));
    assert(test.ok&&test.levels>0);
    await gallery(scanner,dir,log,until);
    await batch(scanner,dir,log,until,'pedro',pedro,'dumpprocessed',new Map());
    const groups=classify();
    const missing=large.filter(n=>!groups.has(n));
    log({pedro:pedro.length,large:large.length,classified:groups.size,missing:missing.length});
    assert.equal(missing.length,0);
    await batch(scanner,dir,log,until,'wild',large,'dumpprocessed_compiles',groups);
  }finally{await scanner.close();}
}).catch(e=>{console.error(e);process.exitCode=1;});
