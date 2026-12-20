'use strict';
// Assemble a relocatable app with the tested worker. Do not write to the
// source checkout, its packaged control or a user's installed copy.
const {fs,path,product,root,read}=require('../mis95-overnight-dec03/paths.cjs');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const primary=path.join(root,'build/mis95-throughput');
// Keep the build referenced by the benchmark and launcher intact on rebuild.
const build=fs.existsSync(path.join(primary,'win-unpacked')) ? primary+'-'+Date.now() : primary;
const dest=path.join(build,'win-unpacked');
const variant=process.argv[2]||'final';
assert(/^[a-z0-9]+$/.test(variant));
const from=path.join(root,'tmp/mis95-throughput',variant,'backend');
const src=path.join(product,'release/mis/win-unpacked');
const installed=path.join(dest,'resources/app/backend');
const record=path.join(build,'provenance.json');
assert(!fs.existsSync(dest),'Output already exists. Keep each tested package intact.');
const source=path.join(src,'resources/app/backend');
const manifest=read(path.join(source,'assets-manifest.json'));
for(const [file,expected] of Object.entries(manifest.files))
  assert.equal(hash(path.join(source,file)),expected,file);
const changed=['mis/cohort.cjs','mis/live-generation.cjs','mis/generation-session.cjs',
  'mis/fair-generation.cjs','tools/async-mis-generator.cjs','bin/win32-x64/mis-native-worker.exe'];
const cuda='bin/win32-x64/puzzlescript-guided-service.exe';
assert.equal(hash(path.join(from,cuda)),manifest.files[cuda]);
const report={variant,app:dest,original:src,cuda:manifest.files[cuda],changes:{}};
for(const name of changed) {
  const item=path.join(source,name);
  report.changes[name]={before:fs.existsSync(item)?hash(item):null,after:hash(path.join(from,name))};
}
fs.cpSync(src,dest,{recursive:true,errorOnExist:true,force:false});
for(const name of changed) {
  fs.copyFileSync(path.join(from,name),path.join(installed,name));
  assert.equal(hash(path.join(installed,name)),report.changes[name].after);
  manifest.files[name]=report.changes[name].after;
}
fs.writeFileSync(path.join(installed,'assets-manifest.json'),JSON.stringify(manifest,null,2));
fs.writeFileSync(record,JSON.stringify(report,null,2));
console.log(dest);
