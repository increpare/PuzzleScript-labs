'use strict';
const {fs,path,assert,read,hash,out,release,manifest,verify,save}=require('./common.cjs');
const variant=process.argv[2];
assert(['rank','combo','guided','tuned'].includes(variant));
const dest=path.join(out,'auto-build',variant);
const code=n=>fs.readFileSync(path.join(__dirname,n+'.inc'),'utf8').trim();
const get=name=>fs.readFileSync(path.join(release,name),'utf8').replaceAll('\r\n','\n');
const changes={};
function change(s,anchor,value) {
  assert.equal(s.split(anchor).length,2,anchor);
  return s.replace(anchor,()=>value);
}
const engine='backend/engine/src/js/mis/',web='web/js/mis/';
let core=get(engine+'mis_core.js'),app=get(web+'mis_app.js');
assert.equal(core,get(web+'mis_core.js'));
assert.equal(app,get(engine+'mis_app.js'));
core=change(core,'function findPatternMatches(board, pattern, dirs, stride) {','function findPatternMatches(board, pattern, dirs, stride, firstOnly) {');
core=change(core,'if (ok) out.push(tiles);','if (ok) { out.push(tiles); if (firstOnly) return out; }');
core=change(core,'function analysedPresets(model, facts) {',code('selection')+'\n\n\tfunction analysedPresets(model, facts) {');
core=change(core,'derivePresets: derivePresets,','derivePresets: derivePresets,\n\t\tautoPresets: autoPresets,');
const originalAuto=app.match(/\tfunction autoPrograms\(\) \{[\s\S]*?\n\t\}/)[0];
app=change(app,originalAuto,'\tfunction autoPrograms(board) {\n\t\treturn C.autoPresets(app.model, board || app.board, app.presets || []);\n\t}');
app=change(app,"ws.presetId === 'auto' ? autoPrograms() : null","ws.presetId === 'auto' ? autoPrograms(index === app.levelIndex ? app.board : lv.board) : null");
app=change(app,'Try every transform below and favour whichever finds harder levels on this level.','Try transforms that match this level and favour those that find harder levels.');
if(variant!=='rank'){
  const anchor='\t\treturn presets;\n\t}';
  const at=core.indexOf(anchor,core.indexOf('function analysedPresets('));
  assert(at>0);
  core=core.slice(0,at)+'\t\t'+code('combined')+'\n'+core.slice(at);
  const old="if (presets.length > 1 && text === autoText(presets)) return 'auto';";
  app=change(app,old,old+"\n\t\t// Recognize the exact, unedited Auto block saved by the preceding version.\n"+
    "\t\tif (presets.some(function (p) { return p.combined; }) && text === autoText(presets.filter(function (p) { return !p.combined; }))) return 'auto';");
  const upgrade='if (oldAuto !== null && text === oldAuto)';
  app=change(app,upgrade,"if (oldAuto !== null && (text === oldAuto || (next.some(function (p) { return p.combined; }) && text === autoText(next.filter(function (p) { return !p.combined; })))))");
}
for(const prefix of [engine,web]){
  changes[prefix+'mis_core.js']=core;changes[prefix+'mis_app.js']=app;
}
if(variant==='guided' || variant==='tuned'){
  const cohort='backend/mis/cohort.cjs';
  changes[cohort]=get(cohort)+'\n'+code('policy')+'\n';
  for(const name of ['generation-session','fair-generation']){
    const file='backend/mis/'+name+'.cjs';
    changes[file]=change(get(file),'programs:rotated(c),',"programs:rotated(c),presetPolicy:require('./cohort.cjs').presetPolicy(c),");
  }
  const adapter='backend/tools/async-mis-generator.cjs';
  const original='groupIndex = opts.seen && streak >= 3 ? (groupIndex + 1) % groups.length : pickArm(groups);';
  const select='groupIndex = opts.presetPolicy ? opts.presetPolicy(groups,groupIndex,spent,reward,found && {result:found.result,base:baseEffort},found?C.boardDiffCount(base,found.board,model.stride):0,streak>0,retrying) : '+original.slice(13);
  changes[adapter]=change(get(adapter),original,select);
  changes[adapter]=change(changes[adapter],' if(options.incrementalWork)replace(',
    ' replace("let streak = 0;", "let streak = 0, retrying = false;",1);\n'+
    ' replace("if (!board) {\\n\\t\\t\\t\\tprof.samples++;", "retrying = retried; if (!board) {\\n\\t\\t\\t\\tprof.samples++;",1);\n'+
    ' if(options.incrementalWork)replace(');
}
const baseline=verify(release);
if(!fs.existsSync(dest))fs.cpSync(release,dest,{recursive:true});
const m=read(path.join(release,'backend/assets-manifest.json'));
const files={};
for(const [file,text] of Object.entries(changes)){
  fs.writeFileSync(path.join(dest,file),text);
  files[file]=hash(text);
  if(file.startsWith('backend/'))m.files[file.slice(8)]=hash(text);
}
save(path.join(dest,'backend/assets-manifest.json'),m);
const identity=verify(dest);
save(dest+'.json',{variant,baseline,files,identity});
console.log(variant,identity);
