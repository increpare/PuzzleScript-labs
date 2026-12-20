'use strict';
// Load the same compiler globals used by mis_worker.js before timing Generate.
const vm=require('node:vm'),assert=require('node:assert/strict');
const {fs,path}=require('../mis95-overnight-dec03/paths.cjs');
const files=['mis/mis_shims','storagewrapper','bitvec','level','languageConstants','globalVariables','debug','plugin_header_on','font','rng','riffwave','sfxr','codemirror/stringstream','colorhelpers','colors','engine','parser','compiler','soundbar'];
module.exports=function presets(resources,work,f,gameSource){
  const read=name=>fs.readFileSync(path.join(resources,'backend/engine/src/js',name+'.js'),'utf8');
  const js=files.map(read).join('\n')+'\nmisAfterEngineLoaded();\n'+['mis/mis_core','semantic_compile','mis/mis_optimizer_bundle'].map(read).join('\n');
  const source=gameSource??fs.readFileSync(path.join(work,'authored-holdout/game'+f+'.txt'),'utf8');
  const facts=vm.runInNewContext(js+'\nmisCompile(source);MISOptimizer.presetFacts(source);',{console,performance,source,TextEncoder,TextDecoder,setTimeout,clearTimeout},{timeout:30000});
  assert(facts?.objects,'Missing static preset analysis');
  return structuredClone(facts);
};
