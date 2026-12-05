'use strict';
const assert = require('node:assert/strict');
const { fs, path, work, root, read, verifyBenchmarkHost } = require('./paths.cjs');
const { renderer } = require('./editor-trials.cjs');
const pausePolicies=['mis95-gpu-probe','mis95-confirmed-pause','mis95-probe-ramp','mis95-renewable-pause','mis95-rate-pause'];

async function validatePackage(packageName, missingGpu, deadline, activePause) {
  const resources = path.join(root, 'build', packageName, 'win-unpacked/resources/app');
  const backend = path.join(resources, 'backend');
  const { DesktopBackend } = require(path.join(backend, 'mis/desktop-backend.cjs'));
  const engine = path.join(backend, 'engine');
  const inputs = path.join(work, 'authored-holdout');
  const game = read(path.join(inputs, 'manifest.json'))[0];
  const job = game.jobs[0];
  const decision = game.decisions.find(item => item.index === job.id);
  const source = fs.readFileSync(path.join(inputs, 'game0.txt'), 'utf8');
  const directory = path.join(work, 'restart-' + packageName + '-' + Date.now());
  const events = [], errors = [];
  let ui;
  const gpuOptions = { reference: path.join(engine, 'typescript') };
  if (missingGpu) gpuOptions.exe = path.join(directory, 'missing-gpu.exe');
  const host = new DesktopBackend({ engine, directory, gpu: true, gpuOptions,
    onEvent: event => ui?.dispatch(event) });
  try {
    const handle = await host.open({source});
    assert(handle.available, handle.reason);
    const live = host.views.get(handle.handle).game.live;
    const info = await live.gpuReady;
    assert.equal(info.available, !missingGpu, info.reason);
    ui = renderer(resources, live, host, source, {}, events, errors, job, decision, 12345);
    const rounds = [];
    let previousShare;
    for (let round = 0; round < 2; round++) {
      const start = events.length;
      const uncached = round===1 && ['mis95-base-share',...pausePolicies].includes(packageName);
      if(uncached)ui.clearBaseCache();
      ui.start();
      const until = Math.min(deadline, Date.now() + 30000);
      while (events.length === start && Date.now() < until && !errors.length) {
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.deepEqual(errors, []);
      assert(events.length > start, 'Generate must emit a candidate before the deadline');
      let pauseRemainingMs, gpuAttempts;
      if (activePause) {
        const currentShare=()=>[...live.entries.values()].find(job=>job.gpuShare)?.gpuShare;
        if (round===0) {
          while (!(currentShare()?.reducedUntil > performance.now()+500) && Date.now()<until && !errors.length) {
            await new Promise(resolve=>setTimeout(resolve,25));
          }
          previousShare=currentShare();
          pauseRemainingMs=(previousShare?.reducedUntil??0)-performance.now();
          assert(pauseRemainingMs>0,'Stop should run during a real ten-second GPU pause');
        } else {
          assert(currentShare() && currentShare()!==previousShare,'Restart must allocate fresh pacing state');
          const before=rounds[0].gpuAttempts;
          while (live.stats.gpu_attempts<=before && Date.now()<until && !errors.length) {
            await new Promise(resolve=>setTimeout(resolve,25));
          }
          assert(live.stats.gpu_attempts>before,'Restart must admit fresh GPU work after a paused revision');
        }
        assert.deepEqual(errors,[]);
      }
      if(uncached)assert([...live.entries.values()].some(job=>!job.msg.baseEffort && job.shareEffort>0),
        'The policy must observe the original base effort when Generate starts with an empty assessment cache');
      ui.stop();
      await ui.drain();
      assert.equal(live.entries.size, 0, 'Stop must release all generation assignments');
      if(['mis95-renewable-pause','mis95-rate-pause'].includes(packageName))assert(!live.gpuRecheck,'Stop must retire the GPU wake timer');
      if (activePause) {
        const count=events.length;
        await new Promise(resolve=>setTimeout(resolve,200));
        assert.equal(events.length,count,'Stopped revision must stop emitting');
        gpuAttempts=live.stats.gpu_attempts;
        assert(Number.isSafeInteger(gpuAttempts) && gpuAttempts>0);
      }
      const rows = events.slice(start);
      const revision = rows[0].revision;
      assert(Number.isSafeInteger(revision));
      assert(rows.every(e => e.revision === revision));
      assert(rows.every(e => e.r.validated_original && e.r.status === 'solved'));
      if (missingGpu) assert(rows.every(e => e.role === 'cpu'));
      const sample = rows[0];
      const proof = await live.engineClient.request({op:'validate', revision:live.prepared.revision,
        board:sample.board, solution:sample.r.solution});
      assert(proof.valid);
      rounds.push({revision, count:rows.length, replayed:true, uncached, pauseRemainingMs, gpuAttempts});
    }
    assert(rounds[1].revision > rounds[0].revision);
    assert.deepEqual(errors, []);
    return {packageName, missingGpu, gpuAvailable:info.available, reason:info.reason, rounds};
  } finally {
    ui?.pool.destroy();
    await host.close();
  }
}

async function main() {
  const hardware = verifyBenchmarkHost();
  const deadline = Date.parse(process.env.MIS95_STUDY_UNTIL);
  assert(Number.isFinite(deadline));
  const packageName = process.argv[2];
  const activePause=process.argv[3]==='--active-pause';
  assert(!process.argv[3] || activePause && pausePolicies.includes(packageName));
  const combinations=Object.values(require('./combined-configurations.cjs')).map(c=>c.packageName);
  assert([...combinations,...pausePolicies,'mis95-presets-seed-control','mis95-presets','mis95-seeds-presets','mis95-gpu-share','mis95-base-share','mis95-single-cell-masks','mis95-verified-paths','mis95-word-scan','mis95-eight-producers','mis95-completed-assessments','mis95-startup-ramp','mis95-base-anchors','mis95-single-object','mis95-first-cards','mis95-first-cards-combined'].includes(packageName));
  const rows = [];
  for (const missing of activePause?[false]:[true, false]) {
    assert(Date.now() < deadline);
    rows.push(await validatePackage(packageName, missing, deadline, activePause));
  }
  const output = path.join(work, 'restart-' + packageName + (activePause?'-active-pause':'') + '.json');
  const tmp = output + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({passed:true, hardware, rows}, null, 2));
  fs.renameSync(tmp, output);
  console.log(output);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
