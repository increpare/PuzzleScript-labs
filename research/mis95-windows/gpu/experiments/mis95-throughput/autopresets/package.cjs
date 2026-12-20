'use strict';
// A single immutable artifact is used for both live cohorts.
const {fs,path,assert,read,hash,root,out,release,verify,origin}=require('./common.cjs');
const variant=process.argv[2];assert(['rank','combo','guided','tuned'].includes(variant));
const app=path.join(out,'auto-build',variant);
const staged=read(app+'.json'),build=path.join(root,'build/mis95-auto');
const dest=path.join(build,'win-unpacked'),target=path.join(dest,'resources/app');
const record=path.join(__dirname,'freeze.json');
assert(!fs.existsSync(record)&&!fs.existsSync(dest),'Keep the measured release intact');
const builds={before:verify(release),after:verify(app)};
assert.equal(staged.baseline,builds.before);assert.equal(staged.identity,builds.after);
fs.cpSync(path.resolve(release,'../..'),dest,{recursive:true,errorOnExist:true,force:false});
for(const [file,after] of Object.entries(staged.files)){
  assert.equal(hash(fs.readFileSync(path.join(app,file))),after);
  fs.copyFileSync(path.join(app,file),path.join(target,file));
}
const manifest='backend/assets-manifest.json';
fs.copyFileSync(path.join(app,manifest),path.join(target,manifest));
assert.equal(verify(target),builds.after);
const proof={frozen:new Date().toISOString(),variant,builds,split:hash(JSON.stringify(require('./holdout.json'))),
  worker:origin.after,cuda:origin.cuda,files:staged.files,
  scripts:Object.fromEntries(['live.cjs','starts.cjs','common.cjs','split.cjs'].map(n=>[n,hash(fs.readFileSync(path.join(__dirname,n)))]))};
for(const file of [record,path.join(build,'provenance.json')])fs.writeFileSync(file,JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
console.log(dest,proof);
