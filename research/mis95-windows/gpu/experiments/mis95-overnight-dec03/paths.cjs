'use strict';
const fs=require('node:fs'),path=require('node:path');
const baseline=require('../generation-hybrid-dec03/paths.cjs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const work=path.join(baseline.root,'tmp/mis95-overnight-dec03');
const stage1=path.join(work,'stage1/gpu-build/puzzlescript-guided-service.exe');
const packageDir=path.join(baseline.root,'build/mis95-overnight/win-unpacked');
function verifyBenchmarkHost() {
  const platform = process.platform;
  const hostname = os.hostname();
  const requiredGpu = 'NVIDIA GeForce RTX 4080 SUPER';
  if (platform !== 'win32' || hostname.toUpperCase() !== 'DESKTOP-JGRH0EH') {
    throw new Error(`The MIS95 benchmark requires Windows on DESKTOP-JGRH0EH. Found ${platform} on ${hostname}.`);
  }

  const probe = spawnSync('nvidia-smi.exe', [
    '--query-gpu=name,driver_version', '--format=csv,noheader',
  ], { encoding: 'utf8', timeout: 5000, windowsHide: true });
  if (probe.error || probe.status !== 0) {
    const detail = probe.error?.message || probe.stderr?.trim() || `exit status ${probe.status}`;
    throw new Error(`Could not verify the RTX 4080 SUPER with nvidia-smi: ${detail}`);
  }
  const adapter = probe.stdout.trim().split(/\r?\n/)
    .map(line => line.split(',').map(field => field.trim()))
    .find(([name, driver]) => name === requiredGpu && driver);
  if (!adapter) {
    throw new Error(`The MIS95 benchmark requires ${requiredGpu}. Found ${probe.stdout.trim() || 'no NVIDIA GPU'}.`);
  }
  const [gpu, driver] = adapter;
  const cpu = os.cpus()[0].model.trim();
  return { os: os.version(), hostname, cpu, gpu, driver };
}

function verifyStudyOwner() {
  const expected=process.env.MIS95_SUPERVISOR_PID;
  if(!expected)return;
  const pid=Number(expected);
  const owner=baseline.read(path.join(work,'night-supervisor.json'));
  if(!Number.isSafeInteger(pid) || pid<=0 || owner.pid!==pid || owner.receipt!==process.env.MIS95_SUPERVISOR_RECEIPT)
    throw Error('The originating Windows supervisor no longer owns this study.');
  try { process.kill(pid,0); }
  catch(error) {
    if(error.code==='ESRCH')throw Error('The originating Windows supervisor exited. Saved measurements can be resumed here.');
    if(error.code!=='EPERM')throw error;
  }
}

module.exports={...baseline,previous:baseline.work,work,stage1,packageDir,fs,path,verifyBenchmarkHost,verifyStudyOwner};
