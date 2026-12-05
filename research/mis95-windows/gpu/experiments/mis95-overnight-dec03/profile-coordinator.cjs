'use strict';
const {Session} = require('node:inspector/promises');
const {performance} = require('node:perf_hooks');
const {fs,path} = require('./paths.cjs');

function summarizeProfile(profile) {
  const nodes = new Map(profile.nodes.map(node=>[node.id,node.callFrame]));
  const totals = new Map();
  for (let i=0; i<profile.samples.length; i++) {
    const frame = nodes.get(profile.samples[i]);
    const fileName = frame.url.split(/[\\/]/).pop() || '(runtime)';
    const key = fileName+' '+(frame.functionName||'(anonymous)')+' '+(frame.lineNumber+1);
    totals.set(key,(totals.get(key)||0)+profile.timeDeltas[i]);
  }
  const totalUs = profile.timeDeltas.reduce((sum,v)=>sum+v,0);
  return {totalUs,samples:profile.samples.length,
    top:[...totals].sort((a,b)=>b[1]-a[1]).slice(0,20).map(([frame,us])=>({frame,ms:us/1000,percent:100*us/totalUs}))};
}

async function profileCoordinator() {
  const session = new Session();
  session.connect();
  try {
    await session.post('Profiler.enable');
    await session.post('Profiler.setSamplingInterval',{interval:1000});
    await session.post('Profiler.start');
  } catch (error) { session.disconnect(); throw error; }
  const first = performance.eventLoopUtilization();
  return {
    close() { session.disconnect(); },
    async stop(directory) {
      const eventLoop = performance.eventLoopUtilization(first);
      const {profile} = await session.post('Profiler.stop');
      const file = path.join(directory,'generate-main.cpuprofile');
      fs.writeFileSync(file,JSON.stringify(profile));
      return {file,eventLoop,...summarizeProfile(profile)};
    },
  };
}
module.exports = {profileCoordinator,summarizeProfile};
