'use strict';
// Check every reported score, including repeated boards on different backends.
// Cache the independent native expectation to avoid interpreting it repeatedly.
const {fs,path,root}=require('./paths.cjs'),Module=require('node:module'),assert=require('node:assert/strict');
const file=path.join(root,'gpu/mis/scoring/score-verify.cjs');let source=fs.readFileSync(file,'utf8');
function one(a,b){assert.equal(source.split(a).length,2,a);source=source.replace(a,()=>b);}
one('let claims=0;','let claims=0,distinct=0;');
one('const seen=new Set();','const seen=new Set(),references=new Map();');
one('if(seen.has(key))continue;seen.add(key);','seen.add(key);');
one("const reference=await native.solve(r.board,{strategy:'bfs',maxExpanded:e.cap,timeMs:60000,deterministic:true});",
 "if(!references.has(key))references.set(key,await native.solve(r.board,{strategy:'bfs',maxExpanded:e.cap,timeMs:60000,deterministic:true}));const reference=references.get(key);");
one("console.log('Independent native BFS scoring audit'","distinct+=seen.size;console.log('Independent native BFS scoring audit'");
one('unique_attempts:rows.length','unique_attempts:distinct,checked_records:rows.length');
const mod=new Module(file,module);mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));mod._compile(source,file);

