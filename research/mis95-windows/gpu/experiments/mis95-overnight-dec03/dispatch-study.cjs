'use strict';
const assert = require('node:assert/strict');
const { fs, path, work, read } = require('./paths.cjs');
const { exclusive, run } = require('./reserve.cjs');
const deadline = Date.parse(process.argv[2] || process.env.MIS95_STUDY_UNTIL);

function outcome(control, candidate) {
  const wait = r => r.variety.fourth ?? r.budget;
  const yieldRatio = (candidate.harder + 1) / (control.harder + 1);
  const waitRatio = (wait(candidate) + 1) / (wait(control) + 1);
  // An engineering screen. Full confirmation still needs unseen games and seeds.
  const qualified = (candidate.qualifies + 1) / (control.qualifies + 1);
  return { yieldRatio, waitRatio, qualified,
    promising: candidate.harder >= 4 && qualified >= 0.8 &&
      ((yieldRatio >= 1.2 && waitRatio <= 1.2) || (waitRatio <= 0.8 && yieldRatio >= 0.9)) };
}
function compare(phase) {
  const folder = path.join(work, 'editor-' + phase);
  return [0,5].map(f => {
    const control = read(path.join(folder, f + '-0-released8.json'));
    const candidate = read(path.join(folder, f + '-0-gpu32.json'));
    assert(control.passed && candidate.passed && control.budget === candidate.budget);
    return { game: control.game, ...outcome(control, candidate) };
  });
}
async function trial(phase) {
  const done = path.join(work, 'editor-' + phase, 'DONE.json');
  if (!fs.existsSync(done) && Date.now() < deadline) {
    await run(process.execPath, [path.join(__dirname, 'editor-trials.cjs'), phase],
      path.join(work, phase + '-' + Date.now() + '.log'));
  }
  return fs.existsSync(done);
}
async function study(token) {
  const file = path.join(work, 'dispatch-decision.json');
  if (fs.existsSync(file) && read(file).finished) return;
  process.env.MIS95_STUDY_UNTIL = new Date(deadline).toISOString();
  process.env.MIS95_RESERVATION_TOKEN = token;
  if (!await trial('dispatch') || !await trial('dispatchRepeat')) return;
  const first = compare('dispatch'), repeat = compare('dispatchRepeat');
  const promote = first.some((row, i) => row.promising && repeat[i].promising);
  const decision = { first, repeat, promote, finished: false };
  const save = () => {
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(decision, null, 2)); fs.renameSync(tmp, file);
  };
  save();
  decision.finished = !promote || await trial('dispatchHoldout');
  save();
}
module.exports = { outcome };
if (require.main === module) {
  assert(Number.isFinite(deadline));
  exclusive('GPU concurrency and native worker screen', study, deadline)
    .catch(error => { console.error(error); process.exitCode = 1; });
}
