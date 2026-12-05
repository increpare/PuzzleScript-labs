'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const script=fs.readFileSync(path.join(__dirname,'paths.cjs'),'utf8');

// Keep negative guard tests in memory. No real process launches or signals.
function fixture({platform='win32',hostname='DESKTOP-JGRH0EH',probe,owner,alive=true}={}){
  const calls={probes:0,signals:0};
  const deps={
    'node:fs':{},'node:path':path,
    '../generation-hybrid-dec03/paths.cjs':{root:__dirname,work:__dirname,read:()=>owner},
    'node:os':{hostname:()=>hostname,version:()=>'Windows 11 Pro',cpus:()=>[{model:'Test CPU'}]},
    'node:child_process':{spawnSync:(exe,args,options)=>{
      calls.probes++;assert.equal(exe,'nvidia-smi.exe');
      assert(args.includes('--query-gpu=name,driver_version') && options.windowsHide);
      return probe??{status:0,stdout:'NVIDIA GeForce RTX 4080 SUPER, 617.42'};
    }}
  };
  const env=owner?{MIS95_SUPERVISOR_PID:'42',MIS95_SUPERVISOR_RECEIPT:'this-receipt'}:{};
  const fakeProcess={platform,env,kill:(pid,signal)=>{
    calls.signals++;assert.equal(pid,42);assert.equal(signal,0);
    if(!alive)throw Object.assign(Error('no such process'),{code:'ESRCH'});
  }};
  const module={exports:{}};
  vm.runInNewContext(script,{module,require:key=>deps[key],process:fakeProcess});
  return {...module.exports,calls};
}

test('a different computer or OS stops before any GPU command',()=>{
  for(const settings of [{hostname:'ANOTHER-DESKTOP'},{platform:'darwin'}]){
    const f=fixture(settings);
    assert.throws(f.verifyBenchmarkHost,/requires Windows on DESKTOP-JGRH0EH/);
    assert.equal(f.calls.probes,0);
  }
});

test('missing adapter, missing driver or failed NVIDIA query stops the study',()=>{
  for(const probe of [{status:0,stdout:'Another adapter, 617.42'},
    {status:0,stdout:'NVIDIA GeForce RTX 4080 SUPER, '},{status:1,stderr:'probe failed'}]){
    const f=fixture({probe});
    assert.throws(f.verifyBenchmarkHost,/RTX 4080 SUPER/);
    assert.equal(f.calls.probes,1);
  }
  const f=fixture();assert.equal(f.verifyBenchmarkHost().driver,'617.42');
});

test('a child must retain the originating supervisor and receipt',()=>{
  for(const owner of [{pid:43,receipt:'this-receipt'},{pid:42,receipt:'another-receipt'}]){
    const f=fixture({owner});
    assert.throws(f.verifyStudyOwner,/no longer owns/);assert.equal(f.calls.signals,0);
  }
  const owner={pid:42,receipt:'this-receipt'};
  assert.throws(fixture({owner,alive:false}).verifyStudyOwner,/supervisor exited/);
  const f=fixture({owner});f.verifyStudyOwner();assert.equal(f.calls.signals,1);
});
