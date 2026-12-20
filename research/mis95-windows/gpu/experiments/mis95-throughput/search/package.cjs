'use strict';
const {fs,path,assert,read,hash,root,out,release,verify,previous,preview,stage}=require('./common.cjs');
const variant=process.argv[2];assert(/^[a-z]+$/.test(variant));
const app=stage(variant);
const staged=read(app+'.json'),build=path.join(root,'build/mis95-search');
const dest=path.join(build,'win-unpacked');
const record=path.join(__dirname,'freeze.json');
assert(!fs.existsSync(record)&&!fs.existsSync(dest),'Keep the measured release intact');
const builds={before:verify(release),after:verify(app)};
assert.equal(previous.builds.after,builds.before);
assert.equal(staged.identity,builds.after);
fs.cpSync(path.resolve(release,'../..'),dest,{recursive:true,errorOnExist:true,force:false});
for(const [file,after] of Object.entries(staged.files)){
  assert.equal(hash(fs.readFileSync(path.join(app,file))),after);
  fs.copyFileSync(path.join(app,file),path.join(preview,file));
}
const manifest='backend/assets-manifest.json';
fs.copyFileSync(path.join(app,manifest),path.join(preview,manifest));
assert.equal(verify(preview),builds.after);
const proof={frozen:new Date().toISOString(),variant,mode:staged.mode,builds,plan:hash(JSON.stringify(require('./plan.json'))),
  worker:previous.worker,cuda:previous.cuda,files:staged.files,
  scripts:Object.fromEntries(['live.cjs','starts.cjs','common.cjs','split.cjs','stage.cjs','route.inc','search.cjs',
    '../../mis95-overnight-dec03/generator-followup.cjs','../run.cjs','../presets.cjs']
    .map(n=>[n,hash(fs.readFileSync(path.join(__dirname,n)))]))};
for(const file of [record,path.join(build,'provenance.json')])fs.writeFileSync(file,JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
console.log(dest,proof.variant,builds);
