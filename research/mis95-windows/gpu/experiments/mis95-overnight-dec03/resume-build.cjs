'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {spawnSync} = require('node:child_process');
const {fs,path,product,root,work} = require('./paths.cjs');
const dir = path.join(work,'refinement-resume-dec05');
const buildDir = path.join(dir,'native');
const exe = path.join(buildDir,'mis-native-worker.exe');
const packaged = path.join(root,'build/mis95-first-cards-combined/win-unpacked/resources/app/backend');
const controlExe = path.join(packaged,'bin/win32-x64/mis-native-worker.exe');
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function replace(source, anchor, value) {
  assert.equal(source.split(anchor).length,2,'Unexpected native source at '+anchor);
  return source.replace(anchor,()=>value);
}
function build(hardware) {
  const native = path.join(product,'native/src');
  const libraries = path.join(root,'gpu/mis/build-refresh-on-r1/native');
  assert.equal(hash(controlExe),hash(path.join(libraries,'mis-native-worker.exe')));
  const originals = {};
  function source(file) {
    const full = path.join(native,file);
    originals[file] = hash(full);
    return fs.readFileSync(full,'utf8').replace(/\r\n/g,'\n');
  }
  fs.mkdirSync(buildDir,{recursive:true});
  const write = (file,contents)=>fs.writeFileSync(path.join(buildDir,file),contents);
  // Compile the original supplemental section as a second entry point. The
  // normal assess operation continues to link to the packaged native library.
  let scorer = source('search/difficulty.cpp');
  const converters = scorer.indexOf('std::vector<int32_t> levelTemplateToLayerCellObjectIds');
  const assess = scorer.indexOf('DifficultyResult assessGeneratedLevelDifficulty(');
  assert(converters>0 && assess>converters);
  scorer = scorer.slice(0,converters)+scorer.slice(assess);
  scorer = replace(scorer,'DifficultyResult assessGeneratedLevelDifficulty(','DifficultyResult resumeGeneratedDifficulty(');
  scorer = replace(scorer,'DifficultyProgressCallback onProgress) {\n    DifficultyResult result;',
    'DifficultyResult result) {\n    const DifficultyProgressCallback onProgress{};');
  const primary = scorer.indexOf('    const SolveAttempt primary =');
  const supplemental = scorer.indexOf('    auto finishIfStopped',primary);
  assert(primary>0 && supplemental>primary);
  scorer = scorer.slice(0,primary)+scorer.slice(supplemental);
  assert(!scorer.includes('PS_SOLVE_STRATEGY_PORTFOLIO'));
  write('resume_difficulty.cpp',scorer);
  let wasm = source('wasm/mis_wasm.cpp');
  wasm = replace(wasm,'#include "search/difficulty.hpp"','#include "search/difficulty.hpp"\n'+
    'namespace puzzlescript::search { DifficultyResult resumeGeneratedDifficulty(const LoadedGame&, const LevelTemplate&, const DifficultyOptions&, DifficultyResult); }');
  wasm = replace(wasm,'int deterministic, bool deferBfs) {',
    'int deterministic, bool deferBfs, const puzzlescript::search::DifficultyResult* saved = nullptr) {');
  wasm = replace(wasm,'const auto assessed = puzzlescript::search::assessGeneratedLevelDifficulty(gGame->impl, level, options);',
    'const auto assessed = saved ? puzzlescript::search::resumeGeneratedDifficulty(gGame->impl, level, options, *saved)\n'+
    '            : puzzlescript::search::assessGeneratedLevelDifficulty(gGame->impl, level, options);');
  write('mis_wasm.cpp',wasm);
  let worker = source('desktop/mis_worker.cpp');
  worker = replace(worker,'int main(){','#include "resume-ticket.hpp"\nint main(){');
  worker = replace(worker,'const int count=original?', '(original ? originalDigest : compiledDigest) = digest(source);\n   const int count=original?');
  worker = replace(worker,'const int st=misw_assess_impl(',
    'const PrimaryContext context{w,h,checked,time,cap,det};\n'+
    '    const J* ticket=o.find("savedPrimary"); puzzlescript::search::DifficultyResult saved;\n'+
    '    if(ticket) saved=context.restore(*ticket);\n    const int st=misw_assess_impl(');
  worker = replace(worker,'flag(o,"skipBfs",false));auto row=result(st);',
    'flag(o,"skipBfs",false),ticket?&saved:nullptr);auto row=result(st);\n'+
    '    if(ticket) row["resumedPrimary"]=J(true);\n'+
    '    if(!ticket && st==0 && !misw_result_supplemental_ran() && o.find("captureFrom") && misw_result_expanded()>=number(o,"captureFrom",0,-1,1000000000)) row["primaryTicket"]=context.capture();\n    ');
  write('mis_worker.cpp',worker);
  fs.copyFileSync(path.join(__dirname,'resume-ticket.hpp'),path.join(buildDir,'resume-ticket.hpp'));
  const buildScript=path.join(__dirname,'build-resume.ps1');
  const invocation=spawnSync('pwsh.exe',['-NoProfile','-File',buildScript,'-Output',buildDir,'-Product',product,'-Libraries',libraries],
    {cwd:root,windowsHide:true,stdio:'inherit',timeout:85000});
  if(invocation.error) throw invocation.error;
  assert.equal(invocation.status,0,'Native continuation build failed');
  const hashes=Object.fromEntries(['mis_worker.cpp','mis_wasm.cpp','resume_difficulty.cpp','resume-ticket.hpp'].map(f=>[f,hash(path.join(buildDir,f))]));
  fs.writeFileSync(path.join(dir,'build.json'),JSON.stringify({hardware,originals,generated:hashes,buildScript:hash(buildScript),
    libraries:Object.fromEntries(['puzzlescript_native.lib','puzzlescript_compiler.lib'].map(f=>[f,hash(path.join(libraries,f))])),
    control:hash(controlExe),exe:hash(exe)},null,2));
}
module.exports={dir,exe,packaged,controlExe,hash,build};
