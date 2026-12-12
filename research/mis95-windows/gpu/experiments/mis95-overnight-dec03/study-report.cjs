'use strict';
const {fs,path,work,read} = require('./paths.cjs');
require('./analyze.cjs');
const data=read(path.join(work,'live-analysis.json'));
const verified=read(path.join(work,'routing-verified.json'));
const times=read(path.join(work,'projection-timing.json')).summary;
const labels={
  released:'Released standalone CPU+GPU',cpu9:'Nine native producers',loan:'Earlier hybrid',
  warp:'Cooperative GPU transfers',splitWarp:'Four native producers + cooperative GPU',
  wideWarp:'Wider GPU pool',selected:'Per-game selection from screen',
  idleWarp:'Adaptive split from utilization',yieldWarp:'Adaptive split from utilization and yield',
  balanceWarp:'Five dedicated scorers',scoreWarp:'Seven dedicated scorers',hashWarp:'Parallel GPU hashing',
  greedyAlways:'Always offload greedy scoring',greedyPressure:'Offload greedy under pressure',
  localWarp:'Direct board projection',inline32:'Native BFS up to 32 expansions',inline128:'Native BFS up to 128 expansions',
  route32:'Direct projection + native BFS up to 32',route128:'Direct projection + native BFS up to 128',
  routeSelected:'Routing choice from screen',sharedBest:'Shared highest-effort parents',
  sharedDiverse:'Shared parents by edits and solution length',sharedLocal:'Shared highest-effort parents + direct projection',
  stockBest:'Released helpers + shared parents',stockLocal:'Released helpers + direct projection',stockBoth:'Released helpers + both JS changes'
};
const phases={
  parentsPilot:'Shared mutation parents, six-game screen',parentsAuthored:'Shared parents on held-out authored games',
  routingConfirm:'CPU/GPU routing on fresh base assignments',routingAuthored:'CPU/GPU routing on held-out authored games',
  routingBulk:'Bulk generation with 16 and 129 bases',routingPilot:'Board preparation and small-search routing',
  greedyPilot:'GPU greedy scoring, six-game pilot',greedyConfirm:'GPU greedy scoring, further seeds',
  confirm:'Worker allocation on fresh bases',adaptive:'Adaptive worker allocation',bulk:'Bulk worker allocation',
  authored:'Worker allocation on held-out authored games',screen:'Earlier six-game scheduling screen',
  routingPreflight:'Four-second packaged-backend preflight'
};
const date=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',dateStyle:'long',timeStyle:'short'}).format(new Date(data.created));
const out=['# Standalone MIS95 level generation','',`Measurement checkpoint · ${date} Berlin · RTX 4080 SUPER and Ryzen 7 7800X3D`,'',
  'The interactive comparisons count distinct boards per base that meet a frozen MIS difficulty threshold. Each published solution is replayed with the original game after the timing window. The tests use the desktop application’s packaged generation backend. Interactive rendering and subjective puzzle quality are outside these timings.','',
  'A comparison enters the tables only after every configuration has finished on the same game, base assignments, seed and clock budget. Each missing fourth board contributes the full budget to the mean waiting time. The difficulty column is the geometric mean of one plus the highest MIS effort per base assignment, minus one. A base with no output contributes zero effort.','',
  'The worker-allocation, routing and shared-parent sections below the Generate-button tests use one desktop backend owner, adaptive transforms and explicitly enabled elite parents. The ordinary editor in a new project selects Auto when several presets are available and applies each sampled transform to the starting level. Its default pool on this PC has eight owners.','',
  'The pilot, confirmation and fresh-seed comparisons use the earlier independent-seed preview, which includes additional experimental source changes. The Auto preset comparison includes a release copy with only the GPU seed expression changed. Use that comparison to attribute gains to the seed change.','',
  ...['pilot','confirm','dispatch','dispatchRepeat','dispatchFactorial','dispatchHoldout','shareScreen','transportScreen','matchScreen','proofScreen','probeScreen','scoreScreen','rampScreen','persistenceScreen','anchorScreen','allocationHoldout','seedHoldout','presets','witness'].flatMap(require('./editor-report.cjs').report),
  '','## What changed','',
  '- The released renderer-worker and GPU-stream seed calculations both advance by 7,919. For one base with eight workers, 512 steady-state GPU contexts receive 71 distinct seeds. The independent-seed patch uses separate strides and preserves all 512 distinct seeds across 32-bit wraparound. It is tested separately with the shipped native and CUDA helpers.',
  '- GPU discovery streams can take mutation parents from the same base’s shared collection. One policy keeps the highest-scoring boards. The other keeps a high scorer in each bin of edit distance and solution length. Both preserve the requested seed-parent probability and frozen cells. Each descendant receives its own MIS assessment.',
  '- Direct board projection composes the two compiler object maps once and prepares the CUDA upload beside the request. The small-search option runs a bounded breadth-first search in the native scoring request while its previous turns remain cached.',
  '- The greedy-scoring experiment moves an exact MIS scoring lane to CUDA. Its reference tests cover action order, expansion counts and paths. The live comparison below measures whether the extra device work pays for itself.','',
  '## Fixed-work checks','',
  `GPU input arrays agreed with the original worker on ${verified.rows.reduce((n,r)=>n+r.boards,0)} boards across twelve games. The native small-search policy agreed with the reference on 144 scoring fixtures and replayed all 144 winning paths. At a cutoff of 64, ${verified.rows.reduce((n,r)=>n+r.inlined,0)} searches finished on the CPU and ${verified.rows.reduce((n,r)=>n+r.deferred,0)} were deferred.`,'',
  '| Requests in flight | Boards per trial | Worker projection | Direct projection | Preparation speedup |','|---:|---:|---:|---:|---:|'];
for(const t of times)out.push(`| ${t.width} | ${t.boards} | ${t.worker_ms.toFixed(2)} ms | ${t.local_ms.toFixed(2)} ms | ${(t.worker_ms/t.local_ms).toFixed(1)}× |`);
out.push('','Projection timings are medians across five order-rotated repetitions of the same six-game workload. They cover only conversion to upload words.');
const graphFile=path.join(work,'cross-root.json');
if(fs.existsSync(graphFile)){
  const games=['Cake Monsters','Pushy-V Pully-H','Castle Mouse','Bicycle-Kick Football','Smother','Cucumber Surprise'];
  const rows=read(graphFile).map(r=>r.forward);
  out.push('','## Reusing turns between candidate boards','',
    'Replaying the recorded native search graphs in forward and reverse board order exposed how often a later candidate requested an identical state and action. The 24 roots in each game share a rule set. These are potential avoided turns, measured before lookup and storage costs.','',
    '| Game | Requested transitions | Repeats with room for 4,096 entries | Repeats with room for 32,768 entries |','|---|---:|---:|---:|');
  for(const r of rows)out.push(`| ${games[r.f]} | ${r.requests.toLocaleString('en-US')} | ${r.hitsByCapacity['4096'].toLocaleString('en-US')} | ${r.hitsByCapacity['32768'].toLocaleString('en-US')} |`);
}
const hashFile=path.join(work,'device-hash-verified.json');
if(fs.existsSync(hashFile)){
  const h=read(hashFile);
  out.push('','## CUDA visited-state hashing','',
    'Each trial runs the same 24 board searches in each of six games. The table gives the median of three six-game sums. Both hash variants also ran under deliberately forced collisions and matched the independent native BFS reference.','',
    '| Hash and transfer mode | Six-game fixed search time |','|---|---:|');
  for(const [key,value] of Object.entries(h.byMode))out.push(`| ${key} | ${value.toFixed(2)} ms |`);
}
for(const [id,title] of Object.entries(phases)){
  const phase=data.phases[id];if(!phase?.matchedGroups)continue;
  out.push('','## '+title,'',`${phase.finished?'Complete':'In progress'}. ${phase.matchedGroups} matched groups. ${phase.cells} verified runs written.`,'',
    '| Configuration | Qualifying boards | Bases reaching four | Mean time to fourth | Best effort | Replayed paths |',
    '|---|---:|---:|---:|---:|---:|');
  for(const [key,r] of Object.entries(phase.totals))out.push(`| ${labels[key]||key} | ${r.qual.toLocaleString('en-US')} | ${r.hit4}/${r.bases} | ${r.restrictedFourthSec.toFixed(3)} s | ${r.bestEffortGeometric.toFixed(1)} | ${r.replayed.toLocaleString('en-US')} |`);
  const arms=Object.keys(phase.totals);
  if(arms.every(k=>phase.totals[k].variedFour!==null)){
    out.push('','Four structurally different boards must each meet the difficulty threshold and differ from every earlier selection in at least two tiles or 2% of the grid, whichever is larger. Each base is followed in emission order. Misses contribute the full time budget.','',
      '| Configuration | Bases with four different options | Mean time to fourth different option |','|---|---:|---:|');
    for(const k of arms){const r=phase.totals[k];out.push(`| ${labels[k]||k} | ${r.variedFour}/${r.bases} | ${r.variedFourthSec.toFixed(3)} s |`);}
  }
  out.push('','Qualifying boards by game.','','| Game | '+arms.map(k=>labels[k]||k).join(' | ')+' |','|---|'+arms.map(()=>'---:').join('|')+'|');
  for(const [game,results] of Object.entries(phase.perGame))out.push('| '+game+' | '+arms.map(k=>results[k].qual.toLocaleString('en-US')).join(' | ')+' |');
}
out.push('','## Reproducing the comparisons','',
  'To try ordinary Generate with independent GPU seeds, launch the preview below. Use StaggeredPresets to spread the first Auto transforms across GPU streams or SeedsAndPresets to combine the two changes. These modes use the released native and CUDA helpers.','',
  '```powershell','./gpu/experiments/mis95-overnight-dec03/launch-trial.ps1 -Mode IndependentSeeds','```','',
  'Launch the standalone preview with the command below, select the native backend and press Generate. This launch explicitly enables repeated mutation. Use -Mode Private for repeated mutation with private parents, or -Mode SeedOnly for the ordinary starting-board transform. Each policy has a separate preview profile. Append a game filename with the -Game option.','',
  '```powershell','./gpu/experiments/mis95-overnight-dec03/launch-trial.ps1 -Mode SharedBest','```','',
  'The Windows project contains the experimental package builders, frozen inputs and replay receipts. From its root, the following commands regenerate this report and inspect the active run.','',
  '```powershell','node gpu/experiments/mis95-overnight-dec03/study-report.cjs','Get-Content tmp/mis95-overnight-dec03/night-supervisor.json','```','',
  'The packaged variants live in build/mis95-parents, build/mis95-routing and build/mis95-online. The runner records the selected configuration and emits a compressed stream of boards and solutions for each verified cell. The six search fixtures and the six additional authored games cover this machine and the sampled seeds.','');
const file=path.join(work,'MIS95-generation-study-2026-12-04.md');
const temporary=file+'.'+process.pid+'.tmp';fs.writeFileSync(temporary,out.join('\n'));fs.renameSync(temporary,file);
console.log(file);
console.log(require('./windows-report.cjs').writeReport());
