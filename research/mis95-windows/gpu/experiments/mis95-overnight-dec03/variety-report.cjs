'use strict';
const assert = require('node:assert/strict');
const readline = require('node:readline');
const {createGunzip} = require('node:zlib');
const {fs,path,work,read} = require('./paths.cjs');
const {varietyTracker}=require('./board-variety.cjs');
const list=process.argv.slice(2);
assert(list.length && list.every(p=>/^[A-Za-z]+$/.test(p)),'Supply the measured phases');
(async()=>{
  for(const phase of list){
    const dir=path.join(work,'desktop-'+phase);if(!fs.existsSync(dir))continue;
    const out=path.join(work,'variety',phase);fs.mkdirSync(out,{recursive:true});
    for(const file of fs.readdirSync(dir).filter(f=>/^\d+-\d+-\d+-\w+\.json$/.test(f))){
      if(fs.existsSync(path.join(out,file)))continue;
      const row=read(path.join(dir,file));assert(row.passed);const tracker=varietyTracker(row.bases);
      const stream=fs.createReadStream(path.join(row.dir,'candidates.jsonl.gz')).pipe(createGunzip());
      let n=0;
      for await(const line of readline.createInterface({input:stream,crlfDelay:Infinity})) {
        if(line){tracker.add(JSON.parse(line));n++;}
      }
      assert.equal(n,row.events);
      const boards=tracker.results();
      boards.forEach((b,i)=>{assert(b.shown<=row.bases[i].qual);if(b.fourth!==null)assert(b.fourth>=row.bases[i].fourth);});
      const tmp=path.join(out,file+'.'+process.pid+'.tmp');
      fs.writeFileSync(tmp,JSON.stringify(boards));fs.renameSync(tmp,path.join(out,file));
    }
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
