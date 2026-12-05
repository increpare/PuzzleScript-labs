'use strict';
const {fs,path,work,read}=require('./paths.cjs');
const assert = require('node:assert/strict');
const labels={released8:'Release',seed8:'Independent GPU seeds',local8:'Direct board projection',
  hybrid8:'Four-producer build, eight editor workers',hybrid1:'Four-producer build, one editor worker',
  private8:'Private parents, eight workers',shared8:'Shared parents, eight workers',shared1:'Shared parents, one worker',
  witness8:'Completed witness reuse',seedWitness8:'Independent seeds and witness reuse',cpu8:'Released CPU only',
  seedControl8:'Independent seeds',presets8:'Staggered Auto presets',seedPresets8:'Independent seeds and staggered Auto presets',
  cpu7:'Seven native workers, CPU only',gpu32:'Release with 32 GPU streams',gpu32Cpu8:'Eight native producers and 32 GPU streams',gpuCpu8:'Release with eight native producers and CUDA',share8:'GPU pacing by harder-board yield',
  transportControl8:'Unmodified rebuilt native helper with CUDA',buffered8:'Buffered native helper with CUDA',bufferedCpu8:'Buffered native helper on CPU only',
  mask8:'Single-cell mask matching with CUDA',maskCpu8:'Single-cell mask matching on CPU only',baseShare8:'GPU pacing by starting level',
  verified8:'Native proof reuse with CUDA',verifiedCpu8:'Native proof reuse on CPU only',
  word8:'One-word pattern scanning with CUDA',wordCpu8:'One-word pattern scanning on CPU only',
  eight8:'Eight native producers with CUDA',releaseRepeat8:'Identical release repeat',probe8:'Ten-second GPU pauses after CPU-dominant yield',
  fullScore8:'Reuse validated four-lane scores from another replica',
  ramp8:'32 GPU admissions for the first 250 ms',probeRamp8:'Quarter-second GPU ramp and later CPU-yield pacing',
  confirmed8:'GPU pauses after two consecutive CPU-dominant windows',anchors8:'Reuse of starting-board pattern matches with CUDA',
  anchorsCpu8:'Reuse of starting-board pattern matches on CPU only'};
function report(phase){
  const dir=path.join(work,'editor-'+phase);if(!fs.existsSync(dir))return [];
  const rows=fs.readdirSync(dir).filter(n=>/^\d.*\.json$/.test(n)).map(n=>read(path.join(dir,n)));
  if(!rows.length)return [];
  const out=['','## Generate-button '+({pilot:'pilot',confirm:'confirmation',seedHoldout:'fresh-seed comparison with the earlier preview',shareScreen:'adaptive GPU pacing screen',witness:'completed GPU witness comparison',presets:'Auto preset and isolated independent-seed comparison',
    dispatch:'GPU concurrency screen',dispatchRepeat:'GPU concurrency repeat',dispatchFactorial:'seven and eight producers with zero, 32 or 512 GPU streams',dispatchHoldout:'GPU concurrency on four held-out games',transportScreen:'native request transport screen',matchScreen:'pattern matching and per-level GPU pacing',proofScreen:'native validation reuse',allocationHoldout:'six-game ordinary Generate holdout',probeScreen:'GPU pause and recheck screen',scoreScreen:'sharing completed four-lane scores',rampScreen:'limiting GPU admission for the first quarter-second',persistenceScreen:'requiring two CPU-dominant windows before pausing',anchorScreen:'exact starting-board pattern matches'})[phase],'',
    'These runs execute the packaged Generate handler, preload API, renderer worker transport and generation pool. Electron IPC is connected in process. Timing starts at Generate with the compiled game and native and CUDA services warmed. One authored base is active per run. Boards count once per base across all workers. The browser canvas is outside the measurement.'];
  const dispatchArms={dispatch:['released8','gpu32','cpu7','cpu8'],dispatchRepeat:['released8','gpu32'],
    dispatchFactorial:['cpu7','cpu8','gpu32','gpu32Cpu8','released8','gpuCpu8'],dispatchHoldout:['released8','gpu32','cpu8']};
  const comparisons=dispatchArms[phase]?[['GPU streams and native producers',dispatchArms[phase]]]:
    phase==='presets'?[['Initial transform selection',['cpu8','released8','seedControl8','presets8','seedPresets8']]]:
    phase==='shareScreen'?[['Starting-board mutation',['released8','share8','cpu8','gpuCpu8','seedControl8']]]:
    phase==='transportScreen'?[['Starting-board mutation',['released8','transportControl8','buffered8','cpu8','bufferedCpu8']]]:
    phase==='matchScreen'?[['Starting-board mutation',['released8','mask8','baseShare8','cpu8','maskCpu8']]]:
    phase==='proofScreen'?[['Starting-board mutation',['released8','verified8','word8','cpu8','verifiedCpu8','wordCpu8']]]:
    phase==='allocationHoldout'?[['Starting-board mutation',['released8','releaseRepeat8','cpu8','eight8','seedControl8','probe8','word8','wordCpu8']]]:
    phase==='probeScreen'?[['Starting-board mutation',['released8','releaseRepeat8','cpu8','baseShare8','probe8']]]:
    phase==='scoreScreen'?[['Starting-board mutation',['released8','fullScore8','releaseRepeat8']]]:
    phase==='rampScreen'?[['Starting-board mutation',['released8','ramp8','probe8','probeRamp8','cpu8','releaseRepeat8']]]:
    phase==='persistenceScreen'?[['Starting-board mutation',['released8','confirmed8','releaseRepeat8','probe8','cpu8']]]:
    phase==='anchorScreen'?[['Starting-board mutation',['released8','releaseRepeat8','anchors8','cpu8','anchorsCpu8']]]:
    phase==='witness'?[['Starting-board mutation',['released8','seed8','witness8','seedWitness8']]]:
    phase==='seedHoldout'?[['Starting-board mutation',['cpu8','released8','seed8']]]:
    [['Starting-board mutation',[...(phase==='confirm'?['cpu8']:[]),'released8','seed8','local8','hybrid8','hybrid1']],['Repeated mutation',['private8','shared8','shared1']]];
  for(const [title,arms] of comparisons){
    const groups=new Map();
    for(const r of rows.filter(r=>arms.includes(r.arm))){const k=[r.f,r.t].join('/');if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
    const matched=[...groups.values()].filter(g=>g.length===arms.length);
    if(!matched.length)continue;
    for (const group of matched) {
      assert.equal(new Set(group.map(row => row.arm)).size, arms.length);
      for (const row of group) {
        assert(row.passed, 'A failed trial cannot enter a matched comparison');
        for (const key of ['index','userBaseEffort','threshold','budget']) assert.equal(row[key], group[0][key]);
        assert.equal(row.seeds[0], group[0].seeds[0], 'Compare equal starting seeds');
      }
    }
    out.push('','### '+title,'',matched.length+' comparable game and seed assignments per configuration. Harder boards exceed the starting level’s assessed MIS effort. Misses contribute the full time budget to waiting times.','',
      '| Configuration | Harder boards | Higher threshold | Four harder boards | Mean time to fourth | Four structurally different | Mean time to fourth different |',
      '|---|---:|---:|---:|---:|---:|---:|');
    for(const a of arms){const cells=matched.map(g=>g.find(r=>r.arm===a)),sum=fn=>cells.reduce((v,r)=>v+fn(r),0);
      out.push('| '+[labels[a],sum(r=>r.harder),sum(r=>r.qualifies),sum(r=>r.fourth!==null)+'/'+cells.length,
        (sum(r=>r.fourth??r.budget)/cells.length/1000).toFixed(2)+' s',sum(r=>r.variety.fourth!==null)+'/'+cells.length,
        (sum(r=>r.variety.fourth??r.budget)/cells.length/1000).toFixed(2)+' s'].join(' | ')+' |');}
    out.push('','Each game entry gives the distinct harder-board count and seconds to four structurally different harder boards. A miss shows the full observation window.','',
      '| Game and round | '+arms.map(a=>labels[a]).join(' | ')+' |','|---|'+arms.map(()=>'---:').join('|')+'|');
    for(const g of matched)out.push('| '+g[0].game+' '+(g[0].t+1)+' | '+arms.map(a=>{
      const row=g.find(r=>r.arm===a), fourth=row.variety.fourth;
      return row.harder+' / '+((fourth??row.budget)/1000).toFixed(2)+' s'+(fourth===null?' (miss)':'');
    }).join(' | ')+' |');
    const replayed = matched.flat().reduce((sum, row) => sum + row.replayed, 0);
    out.push('', `The original engine replayed ${replayed.toLocaleString('en-US')} distinct board/solution pairs summed across these matched runs.`);
  }
  return out;
}
module.exports={report};
