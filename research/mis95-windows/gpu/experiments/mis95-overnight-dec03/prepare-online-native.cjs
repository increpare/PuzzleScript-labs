'use strict';
const {fs,path,product,previous,work}=require('./paths.cjs'),assert=require('node:assert/strict');
const out=path.join(work,'online/native');fs.mkdirSync(out,{recursive:true});
const one=(s,a,b)=>{assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);};
fs.copyFileSync(path.join(previous,'native/turns.cpp'),path.join(out,'turns.cpp'));
let difficulty=fs.readFileSync(path.join(previous,'native/difficulty.cpp'),'utf8').replaceAll('\r\n','\n');
difficulty=one(difficulty,'namespace puzzlescript::search {',`namespace {
thread_local bool requestGpuGreedy=false;
thread_local int64_t deferredGreedyCap=0;
}
extern "C" void requestMisGreedyDeferral(bool enable){requestGpuGreedy=enable;deferredGreedyCap=0;}
extern "C" int64_t requestedMisGreedyCap(){return deferredGreedyCap;}
namespace puzzlescript::search {`);
difficulty=one(difficulty,'    const SolveAttempt greedy = runStrategy(',`    if(requestGpuGreedy){deferredGreedyCap=static_cast<int64_t>(cap);}
    const SolveAttempt greedy = requestGpuGreedy ? SolveAttempt{} : runStrategy(`);
fs.writeFileSync(path.join(out,'difficulty.cpp'),difficulty);
let worker=fs.readFileSync(path.join(product,'native/src/desktop/mis_worker.cpp'),'utf8').replaceAll('\r\n','\n');
let wasm=fs.readFileSync(path.join(product,'native/src/wasm/mis_wasm.cpp'),'utf8').replaceAll('\r\n','\n');
wasm=one(wasm,'options.strategy = static_cast<ps_solve_strategy>(strategy);',
 'options.strategy = static_cast<ps_solve_strategy>(strategy);\n    if(misLaneOracle && options.strategy==PS_SOLVE_STRATEGY_GREEDY)options.solver_heuristic="mis-cost-estimate";');
fs.writeFileSync(path.join(out,'mis_wasm.cpp'),'static thread_local bool misLaneOracle=false;\n'+wasm);
worker=one(worker,'if(op=="solve"){const int strategy=','if(op=="solve"){struct ResetMisLane {~ResetMisLane(){misLaneOracle=false;}} reset;misLaneOracle=flag(o,"misCostEstimate",false);const int strategy=');
worker=one(worker,'using J=puzzlescript::json::Value;',`extern "C" void requestMisGreedyDeferral(bool);
extern "C" int64_t requestedMisGreedyCap();
struct MisGreedyScope {
 explicit MisGreedyScope(bool enable){requestMisGreedyDeferral(enable);}
 ~MisGreedyScope(){requestMisGreedyDeferral(false);}
};
using J=puzzlescript::json::Value;`);
worker=one(worker,'const int st=misw_assess_impl(',`const MisGreedyScope gpuGreedy(flag(o,"skipGreedy",false));const int st=misw_assess_impl(`);
worker=one(worker,'row["bfsDeferred"]=J(gLast.bfsDeferred);',`row["bfsDeferred"]=J(gLast.bfsDeferred);if(requestedMisGreedyCap()>0)row["deferredGreedyCap"]=ji(requestedMisGreedyCap());`);
fs.writeFileSync(path.join(out,'mis_worker.cpp'),worker);

