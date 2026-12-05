'use strict';
const {fs,path,host,cuda}=require('./paths.cjs');
const Module=require('node:module'),assert=require('node:assert/strict');
const {hash}=require(path.join(host,'../cuda/prepare.cjs'));
const {SharedClient}=require(path.join(host,'shared-client.cjs'));
const file=path.join(host,'gpu-assistant.cjs'),source=fs.readFileSync(file,'utf8');
const pattern=/const SELECTED_SHA256='[a-f0-9]{64}';/;
assert(pattern.test(source));
const mod=new Module(file,module);mod.filename=file;mod.paths=Module._nodeModulePaths(host);
mod._compile(source.replace(pattern,"const SELECTED_SHA256='"+hash(cuda)+"';"),file);
class ExperimentalAssistant {
 constructor(options){
  const shared=new SharedClient(cuda,options.directory);
  const a=new mod.exports.GpuAssistant({...options,exe:cuda,sharedClient:shared.view('greedy')});a.shared=shared;return a;
 }
}
function select(cache,compact){process.env.PS_EXPERIMENT_CACHE=cache?'1':'0';process.env.PS_EXPERIMENT_COMPACT=compact?'1':'0';}
module.exports={ExperimentalAssistant,select};
