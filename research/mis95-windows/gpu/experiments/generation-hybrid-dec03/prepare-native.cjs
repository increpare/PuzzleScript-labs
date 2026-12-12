'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.env.PS_ENGINE || path.join(process.env.USERPROFILE,'Documents/GitHub/PuzzleScript-labs/native').replace(/[/\\]native$/,'');
const dir=path.resolve(process.argv[2],'native');
fs.mkdirSync(dir,{recursive:true});
function source(name){return fs.readFileSync(path.join(root,'native/src',name),'utf8').replaceAll('\r\n','\n');}
function one(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let solver=source('solver/main.cpp');
solver=one(solver,'SolverEdgeStep stepSolverEdgeUninterrupted(',fs.readFileSync(path.join(__dirname,'turn-cache.inc'),'utf8')+'\nSolverEdgeStep stepSolverEdgeUninterrupted(');
solver=one(solver,'edge.stepResult = puzzlescript::turn(*edge.child, input, solverStepOptions);','edge.stepResult = currentTurns ? cachedTurn(*edge.child,input,solverStepOptions) : puzzlescript::turn(*edge.child,input,solverStepOptions);');
fs.writeFileSync(path.join(dir,'turns.cpp'),'#define PUZZLESCRIPT_SOLVER_NO_MAIN 1\n#define PUZZLESCRIPT_SOLVER_C_API 1\n'+solver);
let difficulty=source('search/difficulty.cpp');
difficulty=one(difficulty,'namespace puzzlescript::search {','extern "C" void experimentBeginTurns(const puzzlescript::Game*);\nextern "C" void experimentEndTurns();\nnamespace puzzlescript::search {');
difficulty=one(difficulty,'    const SolveAttempt primary = runStrategy(', '    experimentBeginTurns(loadedGame.information.get());\n    struct Cleanup { ~Cleanup(){ experimentEndTurns(); } } cleanup;\n    const SolveAttempt primary = runStrategy(');
fs.writeFileSync(path.join(dir,'difficulty.cpp'),difficulty);
