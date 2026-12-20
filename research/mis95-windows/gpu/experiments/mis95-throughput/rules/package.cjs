'use strict';
const {fs,path,root,assert,hash,read,app,programs}=require('../gallery/common.cjs');
const variant=process.argv[2]||'dual';
assert(['dual','memo','release','wide'].includes(variant));
const tmp=path.join(root,'tmp/mis95-throughput');
const file=path.join(tmp,'rules',variant,'mis-native-worker.exe');
const digest=hash(fs.readFileSync(file));
const build=path.join(root,'build/mis95-rules');
const src=path.resolve(app.final,'../..'),dest=path.join(build,'win-unpacked');
const bin='bin/win32-x64/mis-native-worker.exe';
const manifest=read(path.join(app.final,'backend/assets-manifest.json'));
for(const [name,expected] of Object.entries(manifest.files))
  assert.equal(hash(fs.readFileSync(path.join(app.final,'backend',name))),expected,name);
assert.equal(hash(fs.readFileSync(programs.final)),manifest.files[bin]);
const check=variant==='dual'?'dualcheck':variant==='release'?'tunedcheck':variant==='memo'?'verify':'widecheck';
const verify=path.join(tmp,'gallery/rules-'+(variant==='dual'?'dual':check));
for(let f=0;f<142;++f){
  const n=read(path.join(tmp,'gallery/fixed',f+'.json')).fixed.length;
  if(n){
    const r=read(path.join(verify,f+'.json'));
    assert.equal(r.results.length,n);
    if(variant==='dual')assert.equal(r.digest.dual,digest);
    assert.equal(r.digest[check],hash(fs.readFileSync(path.join(tmp,'rules',check,'mis-native-worker.exe'))));
  }
}
const before=manifest.files[bin];
manifest.files[bin]=digest;
const provenance={variant,check,before,after:digest,identity:hash(JSON.stringify(manifest.files)),cuda:manifest.files['bin/win32-x64/puzzlescript-guided-service.exe']};
assert(!fs.existsSync(dest),'Package exists. Keep the measured build intact.');
fs.cpSync(src,dest,{recursive:true,errorOnExist:true,force:false});
const backend=path.join(dest,'resources/app/backend');
fs.copyFileSync(file,path.join(backend,bin));
fs.writeFileSync(path.join(backend,'assets-manifest.json'),JSON.stringify(manifest,null,2));
fs.writeFileSync(path.join(build,'provenance.json'),JSON.stringify(provenance,null,2));
console.log(dest,provenance);
