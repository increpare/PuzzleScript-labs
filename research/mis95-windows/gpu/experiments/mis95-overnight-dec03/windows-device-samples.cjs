'use strict';
const os=require('node:os');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {performance}=require('node:perf_hooks');
const query=promisify(execFile);

function cpuTimes() {
  let total=0,idle=0;
  for(const cpu of os.cpus()){
    idle+=cpu.times.idle;
    for(const time of Object.values(cpu.times))total+=time;
  }
  return {total,idle};
}

function parseAdapter(stdout,target) {
  const rows=stdout.trim().split(/\r?\n/).map(line=>line.split(',').map(field=>field.trim()));
  const row=rows.find(fields=>fields[0]===target);
  if(!row || row.length!==6)return null;
  const values=row.slice(1).map(s=>s!=='' && Number.isFinite(Number(s))?Number(s):null);
  return Object.fromEntries(['gpuBusyPct','memoryBusyPct','powerW','temperatureC','smMHz'].map((key,i)=>[key,values[i]]));
}
function electronTimes({app}){
  return app.getAppMetrics().filter(p=>Number.isFinite(p.cpu.cumulativeCPUUsage))
    .map(p=>({pid:p.pid,created:p.creationTime,type:p.type,cpuSeconds:p.cpu.cumulativeCPUUsage}));
}
function electronUsage(before,after){
  const first=new Map(before.map(process=>[process.pid+'/'+process.created,process]));
  const seconds={};
  for(const current of after){
    const old=first.get(current.pid+'/'+current.created);
    if(!old || current.type!==old.type || current.cpuSeconds<old.cpuSeconds)continue;
    seconds[current.type]=(seconds[current.type]||0)+current.cpuSeconds-old.cpuSeconds;
  }
  return seconds;
}

// Each nvidia-smi call exits after one reading. The 90-second comparison uses
// the same sampling cadence in every arm. CPU load includes other desktop work.
function sampleDevice(target,budget) {
  const start=performance.now();
  const samples=[],errors=[];
  let previous=cpuTimes(),finished=false,timer,pending;
  async function sample() {
    try {
      const {stdout}=await query('nvidia-smi.exe',[
        '--query-gpu=name,utilization.gpu,utilization.memory,power.draw,temperature.gpu,clocks.current.sm',
        '--format=csv,noheader,nounits',
      ],{timeout:3000,windowsHide:true,encoding:'utf8'});
      const gpu=parseAdapter(stdout,target);
      if(!gpu)throw Error('Target GPU missing from diagnostic sample');
      const current=cpuTimes(),ms=performance.now()-start,dt=current.total-previous.total;
      if(ms<=budget && dt>0)samples.push({ms,cpuBusyPct:100*(1-(current.idle-previous.idle)/dt),...gpu});
      previous=current;
    }catch(error){errors.push(error.message);}
    if(!finished && performance.now()-start+5000<budget)timer=setTimeout(begin,5000);
  }
  function begin(){pending=sample();}
  timer=setTimeout(begin,5000);
  return {async stop(){finished=true;clearTimeout(timer);await pending;return {samples,errors};}};
}
// Installed after Stop, in the private Electron main process. Record evidence
// if a control request takes several seconds during diagnostics or shutdown.
function observeGpuClose({app},profile){
  const path=process.getBuiltinModule('node:path');
  const fs=process.getBuiltinModule('node:fs');
  const load=process.getBuiltinModule('node:module').createRequire(path.join(app.getAppPath(),'main.cjs'));
  const {ServiceClient}=load('./backend/cuda/service-client.cjs');
  const original=ServiceClient.prototype.request,file=path.join(profile,'slow-service-requests.jsonl');
  let serial=0;
  ServiceClient.prototype.request=function(fields,...options){
    const task=original.call(this,fields,...options),start=Date.now(),id=++serial,op=fields.op;
    let slow=false;
    function record(state){
      try{fs.appendFileSync(file,JSON.stringify({id,op,state,start,elapsedMs:Date.now()-start})+'\n');}catch{}
    }
    const timer=setTimeout(()=>{slow=true;record('pending');},3000);timer.unref();
    const finish=state=>{clearTimeout(timer);if(slow)record(state);};
    task.then(()=>finish('resolved'),()=>finish('rejected'));
    return task;
  };
}
module.exports={sampleDevice,parseAdapter,electronTimes,electronUsage,observeGpuClose};
