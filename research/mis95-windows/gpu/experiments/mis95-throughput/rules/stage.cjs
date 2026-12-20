'use strict';
const {fs,path,product,root,assert}=require('../gallery/common.cjs');
const variant=process.argv[2];
assert(/^[a-z0-9-]+$/.test(variant));
const tmp=path.join(root,'tmp/mis95-throughput'),dir=path.join(tmp,'rules',variant);
fs.mkdirSync(dir,{recursive:true});
const load=(...p)=>fs.readFileSync(path.join(...p),'utf8').replaceAll('\r\n','\n');
const put=(name,data)=>fs.writeFileSync(path.join(dir,name),data);
function change(s,anchor,value) {
  assert.equal(s.split(anchor).length,2,anchor);
  return s.replace(anchor,()=>value);
}
let solver=load(tmp,'fast/solver.cpp');
let core='#include <bit>\n#include "predicate.hpp"\n'+load(product,'native/src/runtime/core.cpp');
const entry='bool ruleCanPossiblyMatch(const FullState& session, const Rule& rule) {';
core=change(core,entry,'#include "indexed.inc"\n'+entry);
core=change(core,'++rulesVisitedThisPass;', '++rulesVisitedThisPass;\n            if(indexed::enabled) MIS_COUNT(visited);');
core=change(core,'const RuleApplyOutcome outcome = tryApplySimpleRule(session, rule, commands, true);',
  'RuleApplyOutcome outcome{};\n'+
  '            if (!indexed::enabled || !indexed::run(session,rule,commands,outcome)) {\n'+
  '                outcome=tryApplySimpleRule(session,rule,commands,true);\n'+
  '            }');
core+='\nnamespace puzzlescript {\n'+
'ps_step_result indexedTurn(FullState& s,ps_input in,RuntimeStepOptions opts) {\n'+
'    struct Active {bool old=indexed::enabled;Active(){indexed::enabled=true;}~Active(){indexed::enabled=old;}};\n'+
'    MIS_COUNT(edges);\n'+
'    Active scope;return turn(s,in,opts);\n'+
'}}\n';
solver='#include "predicate.hpp"\nnamespace puzzlescript { ps_step_result indexedTurn(FullState&,ps_input,RuntimeStepOptions); }\n'+solver;
solver=change(solver,'edge.stepResult = puzzlescript::turn(*edge.child, input, solverStepOptions);',
  load(__dirname,'verify.inc'));
let difficulty=load(tmp,'fast/difficulty.cpp');
if(/^(memo|release|verify|tuned|dual)/.test(variant)){
  if(/^(release|tuned|dual)/.test(variant)){
    put('sieve.inc',load(__dirname,'sieve.inc'));
    core='#define MIS_SIEVE 1\n'+core;
    const before='    addCounter(gRuntimeCounters.ruleGroupInvocations);';
    core=change(core,before,'    const auto* sieve=indexed::forGroup(session,group);\n'+before);
    core=change(core,'            if (!ruleCanPossiblyMatch(session, rule)) {',
      '            if (!(sieve ? sieve->possible(session,&rule-group.data()) : ruleCanPossiblyMatch(session,rule))) {');
  }
  put('scope.hpp',load(__dirname,'scope.hpp'));
  put('memo.inc',load(__dirname,'memo.inc'));
  core='#define MIS_PACKED 1\n'+core;
  difficulty='#include "scope.hpp"\n'+change(difficulty,'    const SolveAttempt primary = runStrategy(',
    '    mis_rules::Assessment scope;\n    const SolveAttempt primary = runStrategy(');
  solver='#include "scope.hpp"\n'+change(solver,'#include "quick-turn.hpp"','#include "quick-turn.hpp"\n#include "memo.inc"');
  solver=change(solver,'    SolverEdgeStep edge;\n    if (compactNodeStorage',
    '    SolverEdgeStep edge;\n    mis_turn::NodeMemo* memo=nullptr;\n    bool compact=false;\n    if (compactNodeStorage');
  solver=change(solver,'if (mis_turn::machine.tryStep(game,width,height,parentState,input,edge.compactTurn)) {',
    'compact=mis_turn::machine.tryStep(game,width,height,parentState,input,edge.compactTurn);\n'+
    '        if(!compact && !copyRestartSnapshot && trimSolverMeta && !game->specializedCompactTurn && !game->specializedFullTurn){\n'+
    '            memo=mis_turn::memo.find(sourceSession,width,height,parentState,input);\n'+
    '            if(memo && (memo->valid&(1u<<input)))memo->apply(input,edge.compactTurn);\n'+
    '        }\n        if(edge.compactTurn.handled){');
  solver=change(solver,'static thread_local uint64_t checked=0;',
    'if(!compact && reference.changed!=edge.stepResult.changed)std::abort();\n'+
    '            static thread_local uint64_t checked=0;');
  solver=change(solver,'if(++checked==1 || checked%100000==0)','if(compact && (++checked==1 || checked%100000==0))');
  if(variant.startsWith('dual')){
    put('narrow.hpp',load(__dirname,'../quick-turn.hpp').replaceAll('namespace mis_turn','namespace mis_narrow'));
    solver=change(solver,'#include "quick-turn.hpp"','#include "narrow.hpp"\n#include "quick-turn.hpp"');
    const ready='mis_turn::machine.ready(game,searchWidth,searchHeight)';
    assert.equal(solver.split(ready).length,3);
    solver=solver.replaceAll(ready,'(mis_narrow::machine.ready(game,searchWidth,searchHeight)||'+ready+')');
    solver=change(solver,'compact=mis_turn::machine.tryStep(game,width,height,parentState,input,edge.compactTurn);',
      'if(width*height<=mis_narrow::MaxTiles && game->wordCount==1 && game->movementWordCount==1)\n'+
      '            compact=mis_narrow::machine.tryStep(game,width,height,parentState,input,edge.compactTurn);\n'+
      '        if(!compact)compact=mis_turn::machine.tryStep(game,width,height,parentState,input,edge.compactTurn);');
  }
  const step='edge.stepResult=puzzlescript::indexedTurn(*edge.child,input,solverStepOptions);';
  solver=change(solver,step,step+'\n        if(memo)memo->remember(input,*edge.child,edge.stepResult,sourceSession.meta.currentLevelIndex);');
}
put('difficulty.cpp',difficulty);
put('solver.cpp',solver);
put('core.cpp',core);
put('indexed.inc',load(__dirname,'indexed.inc'));
put('predicate.hpp',load(__dirname,'predicate.hpp'));
put('quick-turn.hpp',load(__dirname,variant==='index'?'../quick-turn.hpp':'wide.hpp'));
