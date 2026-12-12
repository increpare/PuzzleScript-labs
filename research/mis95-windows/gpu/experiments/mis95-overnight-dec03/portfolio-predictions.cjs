'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {fs,path,work,read} = require('./paths.cjs');

const primary = path.join(work,'packaged-generate-holdout');
const confirmation = path.join(work,'replications','finalCards1','packaged-generate-holdout');
const frozen = path.join(work,'portfolio-choice-predictions.json');
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const boardKey = (game,job) => hash([game.sha256,job.base,job.transforms,job.frozen??null]);
const mean = xs => xs.reduce((sum,x) => sum+x,0)/xs.length;
const wait = row => row.simultaneousEditorFourthMs ?? row.budget;
const featureNames = ['cells','effort'];
function assignments(dir, training) {
  const games = read(path.join(work,'authored-holdout','manifest.json'));
  const rows = [];
  for (const game of games) for (let round=0; round<8; round++) {
    const load = arm => read(path.join(dir,[game.f,round,arm].join('-')+'.json'));
    const cpu = load('cpu8'), stock = load('released8');
    const controls = training ? [stock,load('releaseRepeat8')] : [stock];
    const job = game.jobs[round%game.jobs.length];
    for (const r of [cpu,...controls]) {
      assert(r.passed && r.round === round && r.f === game.f && r.index === job.id);
      assert(r.seed === cpu.seed && r.seedSeries === cpu.seedSeries && r.budget === 15000);
      assert.deepEqual(r.hardware,cpu.hardware);
      assert.equal(r.sha256,game.sha256);
      assert(r.releaseValidation.invalid === 0 && r.releaseValidation.cacheHits === 0);
    }
    const key = boardKey(game,job);
    rows.push({f:game.f,round,seed:cpu.seed,level:job.id,key,cells:job.base.w*job.base.h,
      effort:game.decisions.find(d=>d.index===job.id).effort,
      cpu:wait(cpu), hybrid:mean(controls.map(wait)), cpuYield:cpu.harder, hybridYield:mean(controls.map(r=>r.harder)),
      cpuMiss:cpu.simultaneousEditorFourthMs===null,hybridMiss:stock.simultaneousEditorFourthMs===null});
  }
  return rows;
}

function choose(rule, row) {
  return rule.feature ? (row[rule.feature]<=rule.threshold ? rule.low : rule.high) : rule.arm;
}
function fitRule(rows) {
  // A new game has two available inputs before this click. Do not isolate a
  // single training title on either side of a threshold.
  const rules = [{arm:'hybrid'},{arm:'cpu'}];
  for (const feature of featureNames) {
    const values = [...new Set(rows.map(r=>r[feature]))].sort((a,b)=>a-b);
    for (const threshold of values.slice(0,-1)) {
      const groups = [rows.filter(r=>r[feature]<=threshold),rows.filter(r=>r[feature]>threshold)];
      if (groups.some(group=>new Set(group.map(r=>r.f)).size<2)) continue;
      rules.push({feature,threshold,low:'hybrid',high:'cpu'},{feature,threshold,low:'cpu',high:'hybrid'});
    }
  }
  const cost = rule => rows.reduce((ms,r)=>ms+r[choose(rule,r)],0);
  return rules.reduce((best,next)=>cost(next)<cost(best)?next:best);
}
function fit() {
  const rows = assignments(primary,true);
  const folds = [], choices = [];
  for (let f=0; f<6; f++) {
    const other = rows.filter(r=>r.f!==f);
    assert.equal(new Set(other.map(r=>r.f)).size,5);
    const rule = fitRule(other);
    folds.push({f,trainingGames:[...new Set(other.map(r=>r.f))],rule});
    for (const row of rows.filter(r=>r.f===f)) {
      const previous = rows.filter(r=>r.key===row.key);
      const known = previous.reduce((total,r)=>total+r.cpu-r.hybrid,0)<0 ? 'cpu' : 'hybrid';
      choices.push({f,round:row.round,key:row.key,trialCount:previous.length,priorSeed:row.seed,
        unseen:choose(rule,row),known});
    }
  }
  return {version:1,trainingDigest:hash(rows),folds,choices};
}
function freeze() {
  const policy = fit();
  if (fs.existsSync(frozen)) assert.deepEqual(read(frozen).policy,policy,'Training choices changed');
  else fs.writeFileSync(frozen,JSON.stringify({created:new Date().toISOString(),policy},null,2),{flag:'wx'});
  return policy;
}
function evaluate() {
  if (!fs.existsSync(frozen)||!fs.existsSync(confirmation)) return;
  const cohorts = fs.readdirSync(confirmation).filter(n=>/^night-run-\d+-cohort\.json$/.test(n));
  if (!cohorts.some(n=>read(path.join(confirmation,n)).complete)) return;
  const {policy,created} = read(frozen);
  assert.deepEqual(policy,fit());
  const rows = assignments(confirmation,false);
  const oldSeeds = new Set(policy.choices.map(c=>c.priorSeed));
  for (const r of rows) {
    const p = policy.choices.find(c=>c.f===r.f && c.round===r.round);
    assert.equal(p.key,r.key);
    assert(!oldSeeds.has(r.seed));
    Object.assign(r,{known:p.known,unseen:p.unseen});
  }
  const summarize = (group,method) => {
    const arm = row => ['cpu','hybrid'].includes(method) ? method : row[method];
    return {cpu:group.filter(r=>arm(r)==='cpu').length,ms:mean(group.map(r=>r[arm(r)])),
      fasterChoices:group.filter(r=>r.cpu!==r.hybrid && r[arm(r)]===Math.min(r.cpu,r.hybrid)).length,
      meanRegretMs:mean(group.map(r=>r[arm(r)]-Math.min(r.cpu,r.hybrid))),
      yield:mean(group.map(r=>r[arm(r)+'Yield'])),misses:group.filter(r=>r[arm(r)+'Miss']).length};
  };
  const groups = ['all',0,1,2,3,4,5].map(f=>{
    const g = f==='all' ? rows : rows.filter(r=>r.f===f);
    return {f,assignments:g.length,nonTies:g.filter(r=>r.cpu!==r.hybrid).length,
      hindsightMs:mean(g.map(r=>Math.min(r.cpu,r.hybrid))),
      ...Object.fromEntries(['cpu','hybrid','unseen','known'].map(m=>[m,summarize(g,m)]))};
  });
  return {created,trainingDigest:policy.trainingDigest,folds:policy.folds,groups};
}
// Evaluate the already frozen release-mode choice against the stricter in-pane
// endpoint. Each time and yield comes directly from a measured Windows click.
function evaluateSustained(rows) {
  if (!fs.existsSync(frozen)) return;
  const {policy}=read(frozen);
  const games=read(path.join(work,'authored-holdout','manifest.json'));
  const selections=[];
  for (const stock of rows.filter(r=>r.arm==='released8')) {
    const cpu=rows.find(r=>r.arm==='cpu8' && r.f===stock.f && r.round===stock.round);
    if (!cpu) continue;
    for (const field of ['sha256','seed','index','budget']) assert.equal(stock[field],cpu[field]);
    const game=games[stock.f],job=game.jobs.find(j=>j.id===stock.index);
    assert.equal(game.sha256,stock.sha256);
    const key=boardKey(game,job);
    const matched=policy.choices.filter(c=>c.key===key);
    if (!matched.length) continue;
    assert(matched.every(c=>c.known===matched[0].known && c.priorSeed!==stock.seed));
    const selected=matched[0].known==='cpu'?cpu:stock;
    const cost=row=>row.viewport.fourthMs??row.budget;
    selections.push({cpu:selected===cpu,cost:cost(selected),best:Math.min(cost(cpu),cost(stock)),
      tie:cost(cpu)===cost(stock),hit:selected.viewport.fourthMs!==null,
      harder15:selected.viewport.harderAt15,harder90:selected.viewport.harder});
  }
  if (!selections.length) return;
  return {n:selections.length,cpu:selections.filter(x=>x.cpu).length,
    faster:selections.filter(x=>!x.tie && x.cost===x.best).length,nonTies:selections.filter(x=>!x.tie).length,
    ms:mean(selections.map(x=>x.cost)),hits:selections.filter(x=>x.hit).length,
    harder15:mean(selections.map(x=>x.harder15)),harder90:mean(selections.map(x=>x.harder90))};
}
module.exports = {freeze,evaluate,evaluateSustained};
if (require.main===module) console.log(process.argv[2]==='--fit' ? freeze().folds : evaluate());
