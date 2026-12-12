'use strict';
const {fs,path,work,previous}=require('./paths.cjs'),assert=require('node:assert/strict');
const out=path.join(work,'graph/native');fs.mkdirSync(out,{recursive:true});
const src=path.join(previous,'native');
function one(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let code=fs.readFileSync(path.join(src,'turns.cpp'),'utf8').replaceAll('\r\n','\n');
code=one(code,'Result runSearch(\n',fs.readFileSync(path.join(__dirname,'reference-graph.inc'),'utf8')+'\nResult runSearch(\n');
const start=code.indexOf('Result runSearch(\n'),end=code.indexOf('Result runShared',start);
const next=code.indexOf('\nResult ',start+20);assert(next>start);let body=code.slice(start,next);
body=one(body,'result.actionInputPruned =',`if(graphTrace){
        auto& g=*graphTrace;auto& lane=g.lanes[g.active];g.width=searchWidth;g.height=searchHeight;
        lane.cap=uint32_t(maxExpanded);lane.weight=astarWeight;lane.actions.assign(inputs.begin(),inputs.end());
        const auto root=g.id(nodes[0].state.board.objects);
        if(root!=0)g.valid=false;
        g.nodes[root].heuristic[g.active]=initialHeuristic;
    }
    result.actionInputPruned =`);
body=one(body,'++result.expanded;',`++result.expanded;
        uint32_t traceParent=0;
        if(graphTrace){traceParent=graphTrace->id(parentSession.levelState.board.objects);graphTrace->lanes[graphTrace->active].pops.push_back(traceParent);}`);
body=one(body,'if ((edge.compactTurn.handled && edge.compactTurn.discard) || stepResult.restarted) {',
 'if ((edge.compactTurn.handled && edge.compactTurn.discard) || stepResult.restarted) {\n                if(graphTrace)graphTrace->edge(traceParent,input,-3);');
body=one(body,'if (solved) {\n                result.status', 'if (solved) {\n                if(graphTrace)graphTrace->edge(traceParent,input,-2);\n                result.status');
body=one(body,'if (!stepResult.changed) {','if (!stepResult.changed) {\n                if(graphTrace)graphTrace->edge(traceParent,input,-3);');
body=one(body,'const uint32_t childDepth', 'if(graphTrace){const auto dest=graphTrace->id(childState.board.objects);graphTrace->edge(traceParent,input,int32_t(dest));}\n            const uint32_t childDepth');
body=one(body,'frontier.push(QueueEntry{\n                    priorityFor(mode, childDepth','if(graphTrace){auto id=graphTrace->id(nodes[childIndex].state.board.objects);graphTrace->nodes[id].heuristic[graphTrace->active]=childHeuristic;}\n                frontier.push(QueueEntry{\n                    priorityFor(mode, childDepth');
code=code.slice(0,start)+body+code.slice(next);
fs.writeFileSync(path.join(out,'turns.cpp'),'#include <fstream>\n'+code);
let d=fs.readFileSync(path.join(src,'difficulty.cpp'),'utf8').replaceAll('\r\n','\n');
d=one(d,'namespace puzzlescript::search {','extern "C" void traceGraphBegin(const puzzlescript::Game*);\nextern "C" void traceGraphLane(int);\nextern "C" void traceGraphResult(int,bool,int64_t,const ps_input*,size_t);\nextern "C" void traceGraphWrite();\nnamespace puzzlescript::search {');
d=one(d,'    const SolveAttempt greedy =','    traceGraphBegin(loadedGame.information.get());\n    const SolveAttempt greedy =');
d=one(d,'    if (greedy.solved)', '    traceGraphResult(0,greedy.solved,greedy.expanded,greedy.solution.data(),greedy.solution.size());\n    if (greedy.solved)');
d=one(d,'    const SolveAttempt weighted =','    traceGraphLane(1);\n    const SolveAttempt weighted =');
d=one(d,'    if (weighted.solved)','    traceGraphResult(1,weighted.solved,weighted.expanded,weighted.solution.data(),weighted.solution.size());\n    traceGraphWrite();\n    if (weighted.solved)');
fs.writeFileSync(path.join(out,'difficulty.cpp'),d);
