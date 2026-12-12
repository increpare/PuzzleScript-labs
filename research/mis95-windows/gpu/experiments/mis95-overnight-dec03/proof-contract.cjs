'use strict';
const assert = require('node:assert/strict');
const {fs,path,root,work,read,verifyBenchmarkHost} = require('./paths.cjs');
const preview = path.join(root,'build/mis95-verified-paths/win-unpacked/resources/app/backend/mis');
const {verifiedPathsFor} = require(path.join(preview,'verified-paths.cjs'));
const {NativeMisBackend} = require(path.join(preview,'native-backend.cjs'));

async function main() {
  const hardware=verifyBenchmarkHost();
  assert.equal(read(path.join(work,'night-supervisor.json')).pid,process.ppid);
  const original={stride:1,layerCount:1,objects:[{id:0,layer:0}]};
  const prepared={original,solver:original,idMap:[0],revision:1};
  const paths=verifiedPathsFor(prepared,'game source','worker');
  assert.equal(paths,verifiedPathsFor(prepared,'game source','worker'));
  assert.notEqual(paths,verifiedPathsFor({...prepared},'game source','worker'));
  assert.notEqual(paths,verifiedPathsFor(prepared,'different game','worker'));
  assert.notEqual(paths,verifiedPathsFor(prepared,'game source','other worker'));
  const typed = new Int32Array([0,1,1,0]).subarray(1,3);
  const board={w:2,h:1,cells:[1,1]};
  assert.equal(paths.key({...board,cells:typed},[1]),paths.key(board,[1]));
  assert.notEqual(paths.key({...board,w:1,h:2},[1]),paths.key(board,[1]));
  assert.notEqual(paths.key({...board,cells:[1,0]},[1]),paths.key(board,[1]));
  assert.notEqual(paths.key(board,[0,1]),paths.key(board,[1,0]));
  assert.equal(paths.key(board,[257]),null);
  let receives=0, nativeValidations=0, jsValidations=0;
  let solution=[1,2], nativeOK=true, jsOK=true;
  const backend = {original:true,gridMode:'local',prepared,validation:'native',verifiedPaths:paths,
    async request(request) {
      if(request.op==='assess'){receives++;return {status:'solved',solution};}
      assert.equal(request.op,'validate_original');nativeValidations++;
      return {valid:nativeOK,engine:'native-original-ordinary-runtime'};
    },
    engineClient:{async request(request){assert.equal(request.op,'validate');jsValidations++;return {valid:jsOK};}}};
  const run = (b=board) => NativeMisBackend.prototype.run.call(backend,'assess',b);
  assert.equal((await run()).transport.validation_kind,'native');
  assert.equal((await run()).transport.validation_kind,'native-cache');
  assert.equal((await run({...board,cells:[1,0]})).transport.validation_kind,'native');
  solution=[1,3];nativeOK=false;
  assert.equal((await run()).transport.validation_kind,'js-fallback');
  assert.equal((await run()).transport.validation_kind,'js-fallback');
  jsOK=false;
  await assert.rejects(run(),/rejected by original game/);
  assert.deepEqual([receives,nativeValidations,jsValidations],[6,5,3]);
  // Bounded entries and precise solution keys continue to hold under eviction.
  const first=paths.key(board,[1,2]);
  for(let i=0;i<4200;i++)paths.remember(paths.key({...board,cells:[i,0]},[0]),{valid:true,engine:'original'});
  assert(paths.entries.size<=4096 && paths.bytes<=8*1024*1024 && paths.evictions>0);
  assert.equal(paths.lookup(first),undefined);
  const target=path.join(work,'proof-contract.json');
  fs.writeFileSync(target+'.tmp',JSON.stringify({passed:true,hardware,receives,nativeValidations,jsValidations}));
  fs.renameSync(target+'.tmp',target);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
