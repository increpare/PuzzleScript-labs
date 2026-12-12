'use strict';
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {fs,path,product,work,read,verifyBenchmarkHost} = require('./paths.cjs');
const release = path.join(product,'release/mis/win-unpacked/resources/app/backend');
const {NativeMisBackend} = require(path.join(release,'mis/native-backend.cjs'));
const {WorkerClient} = require(path.join(release,'mis/worker-client.cjs'));
const {boardGrid} = require(path.join(release,'mis/board-grid.cjs'));
const engine = path.join(release,'engine');
const directory = path.join(work,'native-transport');
const executables = {
  released:path.join(release,'bin/win32-x64/mis-native-worker.exe'),
  control:path.join(directory,'control/mis-native-worker.exe'),
  buffered:path.join(directory,'buffered/mis-native-worker.exe'),
};

function checkFraming(exe) {
  const limit = 1024*1024;
  const stop = JSON.stringify({op:'shutdown',id:'framing'});
  const run = input => {
    const r = spawnSync(exe, [], {input, encoding:'utf8', windowsHide:true, timeout:30000});
    if (r.error) throw r.error;
    assert.equal(r.status,0,r.stderr);
    return r.stdout.trim() ? r.stdout.trim().split(/\r?\n/).map(x=>JSON.parse(x)) : [];
  };
  assert.deepEqual(run(''),[]);
  for (const delimiter of ['','\n']) {
    const [max] = run(stop.padEnd(limit)+delimiter);
    assert(max.ok && max.id==='framing');
  }
  for (const excess of [1,11]) {
    const [oversized,next] = run(stop.padEnd(limit+excess)+'\n'+stop+'\n');
    assert(!oversized.ok && oversized.error.includes('exceeds1MiB'));
    assert(next.ok && next.id==='framing');
  }
}

function semantics(report) {
  const fields = ['status','solution','expanded','length','effort','refined','lanes','optimal',
    'bfsDeferred','validated_original','validation_engine'];
  return Object.fromEntries(fields.filter(key=>Object.hasOwn(report,key)).map(key=>[key,report[key]]));
}

async function main() {
  const hardware = verifyBenchmarkHost();
  assert.equal(read(path.join(work,'night-supervisor.json')).pid, process.ppid);
  const until = Date.parse(process.env.MIS95_STUDY_UNTIL);
  assert(Date.now()+120000 < until);
  const provenance = read(path.join(directory,'build.json'));
  const rows = [];
  for (const exe of Object.values(executables)) checkFraming(exe);
  const inputs = path.join(work,'authored-holdout');
  const games = read(path.join(inputs,'manifest.json'));
  for (let f=0; f<games.length; f++) {
    assert(Date.now()+60000 < until);
    const game = games[f], board = game.jobs[0].base;
    const source = fs.readFileSync(path.join(inputs,'game'+f+'.txt'),'utf8');
    const original = new WorkerClient(path.join(release,'mis/engine-worker.cjs'),{engine,validationCache:false});
    const clients = new Map(), expected = {};
    try {
      const prepared = await original.request({op:'compile',source});
      const grid = boardGrid(prepared,board,true);
      for (const [label,exe] of Object.entries(executables)) {
        const client = new NativeMisBackend({engineClient:original, prepared, source, exe,
          log:path.join(directory,'framing-'+f+'-'+label+'.log')});
        clients.set(label,client);
        await client.initialize();
        const assessments = {
          assess:await client.assess(board,{timeMs:120000,refineTimeMs:120000,primaryMaxExpanded:6000,refineGate:0,deterministic:true}),
          solve:await client.solve(board,{strategy:'bfs',maxExpanded:64,timeMs:60000,deterministic:true}),
        };
        for (const [method,value] of Object.entries(assessments)) {
          const result = semantics(value);
          if (label==='released') expected[method]=result;
          else assert.deepEqual(result,expected[method]);
          if (value.status==='solved') {
            const check = await original.request({op:'validate', revision:prepared.revision, board, solution:value.solution});
            assert(check.valid);
          }
        }
      }
      const solution = expected.assess.solution;
      assert(solution?.length);
      const q = {op:'validate_original',...grid,solution};
      const batches = [];
      const names = [...clients.keys()];
      // Rotate the order so every helper runs first, second and third once.
      for (let trial=0; trial<3; trial++) for (let j=0; j<names.length; j++) {
        const name = names[(j+f+trial)%names.length], client = clients.get(name);
        for (let i=0;i<4;i++) assert((await client.request(q)).valid);
        const start = performance.now();
        for (let i=0;i<64;i++) assert((await client.request(q)).valid);
        batches.push({name,trial,requests:64,ms:performance.now()-start});
      }
      rows.push({f,game:game.file,base:game.jobs[0].id,requestBytes:Buffer.byteLength(JSON.stringify(q)),
        parity:expected,batches});
      console.log(game.file,'protocol and engine parity passed');
    } finally {
      for (const client of clients.values()) await client.close();
      await original.close();
    }
  }
  const file = path.join(directory,'check.json');
  fs.writeFileSync(file+'.tmp',JSON.stringify({passed:true,hardware,provenance,rows},null,2));
  fs.renameSync(file+'.tmp',file);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
