'use strict';
const assert=require('node:assert/strict');
const {fs,path,work,read}=require('./paths.cjs');

function sustainedResults(){
  const dir=path.join(work,'packaged-generate-steady');
  if(!fs.existsSync(dir))return;
  const files=fs.readdirSync(dir);
  const cohort=files.filter(n=>/^night-run-\d+-cohort\.json$/.test(n)).map(n=>read(path.join(dir,n))).find(c=>c.complete);
  if(!cohort)return;
  const rows=files.filter(n=>/^\d+-\d+-\w+\.json$/.test(n)).map(n=>read(path.join(dir,n)));
  assert.equal(rows.length,cohort.planned);
  const sum=(rows,fn)=>rows.reduce((total,row)=>total+fn(row),0);
  const mean=(rows,fn)=>sum(rows,fn)/rows.length;
  function summarize(rs){
    const samples=rs.flatMap(r=>r.device.samples);
    const average=field=>{
      const observed=samples.filter(s=>Number.isFinite(s[field]));
      return observed.length?mean(observed,s=>s[field]):null;
    };
    return {n:rs.length,hit15:rs.filter(r=>r.viewport.fourthMs!==null && r.viewport.fourthMs<=15000).length,
      hits:rs.filter(r=>r.viewport.fourthMs!==null).length,quartetMs:mean(rs,r=>r.viewport.fourthMs??r.budget),
      harder15:mean(rs,r=>r.viewport.harderAt15),harder90:mean(rs,r=>r.viewport.harder),
      thirds:[0,1,2].map(i=>sum(rs,r=>r.viewport.thirds[i])),samples:samples.length,
      readErrors:sum(rs,r=>r.device.errors.length),gpuBusy:average('gpuBusyPct'),watts:average('powerW'),cpuBusy:average('cpuBusyPct')};
  }
  const arms=cohort.arms;
  const byArm=Object.fromEntries(arms.map(arm=>[arm,summarize(rows.filter(r=>r.arm===arm))]));
  const byGame=new Map();
  for(const name of new Set(rows.map(r=>r.game))){
    const game=rows.filter(r=>r.game===name);
    const summary=Object.fromEntries(arms.map(arm=>[arm,summarize(game.filter(r=>r.arm===arm))]));
    assert(arms.every(arm=>summary[arm].n===cohort.rounds));
    byGame.set(name,summary);
  }
  const common=rows.filter(r=>r.viewport.fourthMs!==null);
  const gaps=common.map(r=>r.viewport.fourthMs-r.simultaneousEditorFourthMs).sort((a,b)=>a-b);
  return {arms,rows:rows.length,byArm,byGame,boardHistory:require('./portfolio-predictions.cjs').evaluateSustained(rows),
    domHits:rows.filter(r=>r.simultaneousEditorFourthMs!==null).length,
    viewportHits:common.length,medianGapMs:gaps.length?(gaps[(gaps.length-1)>>1]+gaps[gaps.length>>1])/2:null,
    gapsOver200:gaps.filter(ms=>ms>200).length,layoutMs:mean(rows,r=>r.layoutMs),
    screenSizes:[...new Set(rows.map(r=>r.viewport.geometry.screen.join(' × ')))],
    maximumBoards:[...new Set(rows.map(r=>r.viewport.maxBoards))].sort((a,b)=>a-b)};
}

function sustainedTable(gameNames,configuration){
  const result=sustainedResults();if(!result)return [];
  const {arms,byArm,byGame}=result;
  const lines=['## Sustained Generate inside the results pane','',
    'These 90-second clicks measure four complete harder board previews together without scrolling. Each cell gives mean seconds to four / mean distinct harder board previews fully inside the pane over 90 seconds. There were two assignments per game. A miss contributes 90 seconds and is marked in the relevant cell.','',
    '| Game | '+arms.map(configuration).join(' | ')+' |','|---|'+arms.map(()=>'---:').join('|')+'|'];
  for(const [name,title] of Object.entries(gameNames)){
    const g=byGame.get(name);if(!g)continue;
    lines.push('| '+[title,...arms.map(a=>{
      const s=g[a];
      return (s.quartetMs/1000).toFixed(2)+' / '+s.harder90.toFixed(1)+(s.hits<s.n?' ('+(s.n-s.hits)+' missed)':'');
    })].join(' | ')+' |');
  }
  lines.push('','| Configuration | Four by 15 s / 90 s | Mean seconds to four | Mean visible harder at 15 s / 90 s | New visible harder at 0–30 / 30–60 / 60–90 s, total | Mean Windows CPU busy | Mean GPU busy / watts |',
    '|---|---:|---:|---:|---:|---:|---:|');
  const format=n=>Number.isFinite(n)?n.toFixed(1):'—';
  for(const arm of arms){
    const s=byArm[arm];lines.push('| '+[configuration(arm),s.hit15+' / '+s.hits+' of '+s.n,(s.quartetMs/1000).toFixed(2),
      s.harder15.toFixed(1)+' / '+s.harder90.toFixed(1),s.thirds.join(' / '),format(s.cpuBusy)+'%',format(s.gpuBusy)+'% / '+format(s.watts)+' W'].join(' | ')+' |');
  }
  lines.push('','The ranked list reached four in '+result.domHits+' of '+result.rows+' clicks. Four complete qualifying board canvases appeared together in '+result.viewportHits+
    '. Among those hits, the median additional wait for four fully in the pane was '+format(result.medianGapMs)+' ms, and '+result.gapsOver200+
    ' clicks took over 200 ms longer. The renderer measured '+result.screenSizes.join(', ')+' CSS pixels. Windows CPU and GPU samples include other desktop processes.','');
  const history=result.boardHistory;
  if(history)lines.push('The earlier board-history choice selected CPU-only on '+history.cpu+' of '+history.n+' assignments. It selected the faster released mode on '+
    history.faster+' of '+history.nonTies+' non-tied in-pane comparisons. Its selected clicks averaged '+(history.ms/1000).toFixed(2)+' s to four ('+
    history.hits+' of '+history.n+' reached), with '+format(history.harder15)+' different harder boards fully visible by 15 s and '+format(history.harder90)+
    ' by 90 s. Both modes ran on every assignment. This offline comparison excludes the cost of measuring a new board and switching modes.','');
  return lines;
}
module.exports={sustainedResults,sustainedTable};
