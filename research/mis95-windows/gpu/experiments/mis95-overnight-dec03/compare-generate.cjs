'use strict';
const assert = require('node:assert/strict');
const {fs,path,work,read} = require('./paths.cjs');
function fourthForPair(rows) {
  const exact=rows.every(r=>Object.hasOwn(r,'earliestDistinctFourthMs'));
  return r=>exact?r.earliestDistinctFourthMs:r.variety.fourth;
}

function pairs(phase, candidate, control, repeat) {
  for (const name of [phase,candidate,control]) assert(/^[a-zA-Z0-9]+$/.test(name));
  assert.notEqual(candidate,control);
  if(repeat)assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(repeat));
  const dir = path.join(repeat?path.join(work,'replications',repeat):work,'editor-'+phase);
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const name of fs.readdirSync(dir).filter(n=>/^\d+-\d+-\w+\.json$/.test(n))) {
    const [f,t,arm] = name.slice(0,-5).split('-');
    if (arm !== candidate) continue;
    const reference = path.join(dir,[f,t,control].join('-')+'.json');
    if (!fs.existsSync(reference)) continue;
    const a=read(path.join(dir,name)), b=read(reference);
    assert(a.passed && b.passed && a.arm === candidate && b.arm === control);
    for (const field of ['phase','f','game','t','budget','index','userBaseEffort','threshold'])
      assert.deepEqual(a[field],b[field],field);
    assert.deepEqual(a.seeds,b.seeds,'all editor owner seeds must match');
    assert.equal(a.certificateRepeated,b.certificateRepeated,'mutation modes must match');
    results.push({a,b});
  }
  return results;
}

function summarize(comparisons) {
  const games = new Map();
  for (const {a,b} of comparisons) {
    let game = games.get(a.game);
    if (!game) {
      game = {game:a.game, count:0,wins:0,losses:0, faster:0,slower:0,
        a:{harder:0,qualifies:0,fourths:0,restrictedMs:0,replayed:0},
        b:{harder:0,qualifies:0,fourths:0,restrictedMs:0,replayed:0}};
      games.set(a.game,game);
    }
    game.count++;
    game.wins += Number(a.harder>b.harder);
    game.losses += Number(a.harder<b.harder);
    const fourth=fourthForPair([a,b]);
    const wait = r => fourth(r) ?? r.budget;
    game.faster += Number(wait(a)<wait(b));
    game.slower += Number(wait(a)>wait(b));
    for (const [arm,r] of [['a',a],['b',b]]) {
      for (const key of ['harder','qualifies','replayed']) game[arm][key]+=r[key];
      game[arm].fourths+=Number(fourth(r)!==null);
      game[arm].restrictedMs+=wait(r);
    }
  }
  return [...games.values()];
}

function markdown(phase,candidate,control,repeat) {
  const games = summarize(pairs(phase,candidate,control,repeat));
  if (!games.length) return [];
  const lines = ['| Game | Paired runs | Harder, control → candidate | Candidate yield wins | Higher threshold, control → candidate | Mean seconds to four, control → candidate | Reached four, control → candidate | Candidate faster |',
    '|---|---:|---:|---:|---:|---:|---:|---:|'];
  for (const {game,count,wins,faster,a,b} of games) {
    const seconds = g => (g.restrictedMs/count/1000).toFixed(2);
    lines.push('| '+[game,count,b.harder+' → '+a.harder,wins+'/'+count,b.qualifies+' → '+a.qualifies,
      seconds(b)+' → '+seconds(a),b.fourths+'/'+count+' → '+a.fourths+'/'+count,faster+'/'+count].join(' | ')+' |');
  }
  return lines;
}
function repeatedControlTable(phase,candidate) {
  const first=pairs(phase,candidate,'released8');
  const second=new Map(pairs(phase,candidate,'releaseRepeat8').map(({a,b})=>[a.f+'/'+a.t,b]));
  const games=new Map();
  for(const {a,b} of first){
    const c=second.get(a.f+'/'+a.t);
    if(!c)continue;
    let g=games.get(a.game);
    if(!g){
      g={n:0,stockA:0,stockB:0,yield:0,above:0,below:0,wait:0,stockWait:0,faster:0,slower:0,change:[],stockGap:[]};
      games.set(a.game,g);
    }
    const fourth=fourthForPair([a,b,c]);
    const wait=r=>fourth(r)??r.budget;
    g.n++;g.stockA+=b.harder;g.stockB+=c.harder;g.yield+=a.harder;
    g.above+=Number(a.harder>Math.max(b.harder,c.harder));
    g.below+=Number(a.harder<Math.min(b.harder,c.harder));
    const midpoint=(b.harder+c.harder)/2;
    if(midpoint>0){
      g.change.push(100*(a.harder-midpoint)/midpoint);
      g.stockGap.push(100*Math.abs(b.harder-c.harder)/midpoint);
    }
    g.wait+=wait(a);g.stockWait+=(wait(b)+wait(c))/2;
    g.faster+=Number(wait(a)<Math.min(wait(b),wait(c)));
    g.slower+=Number(wait(a)>Math.max(wait(b),wait(c)));
  }
  if(!games.size)return [];
  function medianPercent(values){
    if(!values.length)return '—';
    const sorted=[...values].sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);
    return ((sorted[mid]+sorted[Math.floor((sorted.length-1)/2)])/2).toFixed(1)+'%';
  }
  const lines=['| Game | Paired seeds | Stock A / B yield | Candidate yield | Yield above / below both | Median paired change / stock gap | Mean seconds to four, stock → candidate | Faster / slower than both |',
    '|---|---:|---:|---:|---:|---:|---:|---:|'];
  for(const [name,g] of games)lines.push('| '+[name,g.n,g.stockA+' / '+g.stockB,g.yield,
    g.above+' / '+g.below,medianPercent(g.change)+' / '+medianPercent(g.stockGap),
    (g.stockWait/g.n/1000).toFixed(2)+' → '+(g.wait/g.n/1000).toFixed(2),g.faster+' / '+g.slower].join(' | ')+' |');
  return lines;
}
module.exports = {pairs,summarize,markdown,repeatedControlTable};
if (require.main===module) console.log(markdown(...process.argv.slice(2)).join('\n'));
