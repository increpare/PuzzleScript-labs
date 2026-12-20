'use strict';
const assert=require('node:assert/strict');
const {fs,path,product,root}=require('../mis95-overnight-dec03/paths.cjs');
const mode=process.argv[2];
assert(['fast','check','control'].includes(mode));
const dir=path.join(root,'tmp/mis95-throughput',mode);
fs.mkdirSync(dir,{recursive:true});
const src=name=>fs.readFileSync(path.join(product,'native/src',name),'utf8').replaceAll('\r\n','\n');
const put=(name,data)=>fs.writeFileSync(path.join(dir,name),data);
function change(s,anchor,value) {
  assert.equal(s.split(anchor).length,2,anchor);
  return s.replace(anchor,()=>value);
}
let solver='#define PUZZLESCRIPT_SOLVER_NO_MAIN 1\n#define PUZZLESCRIPT_SOLVER_C_API 1\n#include <bit>\n'+src('solver/main.cpp');
let diff=src('search/difficulty.cpp');
if(mode!=='control'){
  diff=change(diff,'solveOptions.portfolio_jobs = 1;', 'solveOptions.portfolio_jobs = 1;\n    solveOptions.compact_node_storage = true;');
  solver=change(solver,'SolverEdgeStep stepSolverEdgeUninterrupted(', '#include "quick-turn.hpp"\nSolverEdgeStep stepSolverEdgeUninterrupted(');
  solver=change(solver,'    const FullState& parentSession,\n    ps_input input,','    const FullState& sourceSession,\n    ps_input input,');
  solver=change(solver,'    bool compactTurnSearch\n) {\n    constexpr puzzlescript::RuntimeStepOptions','    bool compactTurnSearch,\n    FullState* lazyParent = nullptr\n) {\n    constexpr puzzlescript::RuntimeStepOptions');
  function twice(from,to) {
    assert.equal(solver.split(from).length,3,from);
    solver=solver.replaceAll(from,()=>to);
  }
  twice('            if (parentSessionPtr == nullptr) {\n                {',
      '            if (!parentSessionPtr && !compactTurnOracle && mis_turn::machine.ready(game,searchWidth,searchHeight)) {\n'+
      '                parentSessionPtr=compactSessionBase.get();\n'+
      '            } else if (parentSessionPtr == nullptr) {\n                {');
  twice('\n                compactTurnSearch\n            );',
      '\n                compactTurnSearch,\n                parentSessionPtr==compactSessionBase.get()?parentScratch.get():nullptr\n            );');
  twice('persistentLevelStateKey(childState, result.timing, ignoredObjectBits);',
        'mis_turn::searchKey(childState,result.timing,ignoredObjectBits,exactStateKeys);');
  let first=0;
  solver=solver.replaceAll('persistentLevelStateKey(initialState, result.timing, ignoredObjectBits);',old=>
    ++first<=2?'mis_turn::searchKey(initialState,result.timing,ignoredObjectBits,exactStateKeys);':old);
  assert.equal(first,3);
  solver=change(solver,'    const bool useProjection =\n        ignoredObjectBits != nullptr\n        && !ignoredObjectBits->empty();\n    const size_t projectionStride = useProjection ? ignoredObjectBits->size() : 0;\n    for (size_t index = 0; index < lhs.size();',
    '    const bool useProjection = ignoredObjectBits && !ignoredObjectBits->empty();\n    if (!useProjection) return lhs==rhs;\n    const size_t projectionStride = ignoredObjectBits->size();\n    for (size_t index = 0; index < lhs.size();');
  const hook=fs.readFileSync(path.join(__dirname,'dispatch.inc'),'utf8');
  solver=change(solver,'    SolverEdgeStep edge;\n    if (compactNodeStorage', '    SolverEdgeStep edge;\n'+hook+'\n    if (compactNodeStorage');
}
put('solver.cpp',solver);
put('difficulty.cpp',diff);
