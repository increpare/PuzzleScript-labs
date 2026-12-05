'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { fs, path, root, read } = require('./paths.cjs');
const out=path.join(root,'build/mis95-parents'), stage=out+'.assembling-'+process.pid;
assert(!fs.existsSync(out));
fs.cpSync(path.join(root,'build/mis95-routing'),stage,{recursive:true});
const backend=path.join(stage,'win-unpacked/resources/app/backend');
const manifestFile=path.join(backend,'assets-manifest.json');
const manifest=read(manifestFile),identity=read(path.join(stage,'identity.json'));
function write(file, data) {
  fs.writeFileSync(path.join(backend,file),data);
  identity[file]=manifest.files[file]=crypto.createHash('sha256').update(data).digest('hex');
}
function edit(file, pairs) {
  let source=fs.readFileSync(path.join(backend,file),'utf8').replaceAll('\r\n','\n');
  for(const [a,b] of pairs){assert.equal(source.split(a).length,2,a);source=source.replace(a,()=>b);}
  write(file,source);
}
write('mis/parent-archive.cjs',fs.readFileSync(path.join(__dirname,'parent-archive.cjs')));
const pick=`if (opts.parentArchive && opts.parentArchive.entries.size && eliteParents) {
                if (rng() < seedShare) return base;
                if (!elite.length || rng() < 0.5) return opts.parentArchive.sample(rng);
                return elite[Math.floor(rng() * elite.length)].board;
            }
            if (!eliteParents || !elite.length || rng() < seedShare) return base;`;
const anchor=' if(options.incrementalWork)';
edit('tools/async-mis-generator.cjs',[[anchor,
  " if(options.sharedParents)replace('if (!eliteParents || !elite.length || rng() < seedShare) return base;',"+JSON.stringify(pick)+",1);\n"+anchor]]);
edit('mis/fair-generation.cjs',[
  ['{boundedDiscovery:this.boundedDiscovery,observeScoringState:',"{sharedParents:['best','diverse'].includes(process.env.MIS95_PARENT_ARCHIVE),boundedDiscovery:this.boundedDiscovery,observeScoringState:"],
  ['c.gen=this.adapted.generator.create({...msg,model:',`let parentArchive;
  if(msg.parents==='elite' && ['best','diverse'].includes(process.env.MIS95_PARENT_ARCHIVE)){
   const {ParentArchive}=require('./parent-archive.cjs');
   parentArchive=c.job.parentArchive??=new ParentArchive(c.job.base,process.env.MIS95_PARENT_ARCHIVE,msg.frozen);
  }
  c.gen=this.adapted.generator.create({...msg,parentArchive,model:`]
]);
edit('mis/live-generation.cjs',[
  ['if(job)this.policy?.observe(row,job.producerEffort);',`if(job&&!this.stopped(job)) {
    this.policy?.observe(row,job.producerEffort);
    job.parentArchive?.observe(row.board,row.result,row.key);
  }`]
]);
fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2));
fs.writeFileSync(path.join(stage,'identity.json'),JSON.stringify(identity,null,2));
for(const [file,hash] of Object.entries(manifest.files))
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(backend,file))).digest('hex'),hash,file);
fs.renameSync(stage,out);
