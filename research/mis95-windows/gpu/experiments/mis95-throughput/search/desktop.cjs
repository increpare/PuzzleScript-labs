'use strict';
// Preserve the measurement package byte for byte. Only the renderer's
// informational meter needs to mirror the backend's conservative bounds.
const {fs,path,assert,read,hash,root,preview,verify}=require('./common.cjs');
const frozen=require('./freeze.json');
const parent=path.join(root,'build/mis95-search-desktop');
const target=path.join(parent,'win-unpacked'),app=path.join(target,'resources/app');
assert.equal(verify(preview),frozen.builds.after);
assert(!fs.existsSync(target),'Keep an existing deployment intact');
const menu='web/js/mis/mis_app.js';
const source=fs.readFileSync(path.join(preview,menu),'utf8');
const anchor=': [prog], base, { ruleQuantity: app.ruleQuantity }),';
assert.equal(source.split(anchor).length,2);
const updated=source.replace(anchor,': [prog], base, { ruleQuantity: app.ruleQuantity, repeated: !!programs }),');
fs.cpSync(path.resolve(preview,'../..'),target,{recursive:true,errorOnExist:true,force:false});
fs.writeFileSync(path.join(app,menu),updated);
const backend=verify(app);
assert.equal(backend,frozen.builds.after);
const proof={backend,file:menu,before:hash(source),after:hash(updated)};
fs.writeFileSync(path.join(parent,'provenance.json'),JSON.stringify(proof,null,2)+'\n');
console.log(proof);
