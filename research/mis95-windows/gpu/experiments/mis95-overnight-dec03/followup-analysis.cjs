'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { fs, path, work, read, verifyBenchmarkHost } = require('./paths.cjs');

const hardware = verifyBenchmarkHost();
const output = path.join(work, 'four-task-followup');
const games = read(path.join(work, 'authored-holdout', 'manifest.json'));
const arms = ['released8', 'cpu8'];
const cohorts = ['packaged-generate-holdout', 'replications/finalCards1/packaged-generate-holdout'];
const sum = values => values.reduce((a, b) => a + b, 0);
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  assert(sorted.length > 0);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

function receipt(cohort, game, round, arm) {
  const row = read(path.join(work, cohort, [game.f, round, arm].join('-') + '.json'));
  assert(row.passed && row.arm === arm && row.sha256 === game.sha256 && row.assignedSeed === row.seed);
  assert.deepEqual(row.hardware, hardware);
  assert(row.releaseValidation.checked > 0 && row.releaseValidation.invalid === 0);
  assert(row.releaseValidation.cacheHits === 0 && row.releaseValidation.checked >= row.replayed);
  return row;
}

// These are measured components of a relaunch, charged as a model for a mode change.
// Each fixed baseline starts in its configured mode. The learner starts in release CUDA.
function switchCosts(game) {
  const samples = arms.map(arm => [0, 1].map(round => receipt('packaged-generate-steady', game, round, arm).lifecycle));
  const span = (row, start, end) => {
    const ms = Date.parse(row[end]) - Date.parse(row[start]);
    assert(ms >= 0);
    return ms;
  };
  return samples.map((target, i) => median(samples[1-i].map(row => span(row, 'closeStarted', 'closeFinished'))) +
    median(target.map(row => span(row, 'launchStarted', 'levelReady'))));
}

function measureHistory() {
  const boards = new Map();
  for (const game of games) {
    const switchMs = switchCosts(game);
    for (const cohort of cohorts) {
      for (let round = 0; round < 8; round++) {
        const pair = arms.map(arm => receipt(cohort, game, round, arm));
        const first = pair[0];
        assert(pair.every(r => r.index === first.index && r.seed === first.seed && r.budget === 15000));
        const job = game.jobs.find(j => j.id === first.index);
        const key = createHash('sha256').update(JSON.stringify([game.sha256, job.base, job.transforms, job.frozen ?? null])).digest('hex');
        if (!boards.has(key)) boards.set(key, {game: game.file, level: first.index, switchMs, clicks: []});
        boards.get(key).clicks.push({cohort, round, seed: first.seed, timestamp: Math.max(...pair.map(r => Date.parse(r.finished))),
          ms: pair.map(r => r.simultaneousEditorFourthMs ?? r.budget), hit: pair.map(r => r.simultaneousEditorFourthMs != null)});
      }
    }
  }
  for (const board of boards.values()) {
    board.clicks.sort((a, b) => a.timestamp - b.timestamp);
    assert.equal(new Set(board.clicks.map(c => c.seed)).size, board.clicks.length);
    assert(board.clicks.length >= 2 && board.clicks.every(c => Number.isFinite(c.timestamp)));
    const seen = [[], []];
    let last = 0;
    for (const click of board.clicks) {
      let chosen = last;
      if (seen[0].length === 0) chosen = 0;
      else if (seen[1].length === 0) chosen = 1;
      else {
        const estimates = seen.map(times => sum(times) / times.length);
        if (estimates[0] !== estimates[1]) chosen = estimates[0] < estimates[1] ? 0 : 1;
      }
      click.chosen = arms[chosen];
      click.observedMs = click.ms[chosen];
      click.switchMs = chosen === last ? 0 : board.switchMs[chosen];
      click.hitChosen = click.hit[chosen];
      seen[chosen].push(click.observedMs);
      last = chosen;
    }
  }
  function summarize(clicks) {
    return { clicks: clicks.length, cudaMs: sum(clicks.map(c => c.ms[0])), cpuMs: sum(clicks.map(c => c.ms[1])),
      chosenMs: sum(clicks.map(c => c.observedMs)), switchMs: sum(clicks.map(c => c.switchMs)),
      switches: clicks.filter(c => c.switchMs > 0).length,
      misses: [0,1].map(i => clicks.filter(c => !c.hit[i]).length).concat(clicks.filter(c => !c.hitChosen).length) };
  }
  const rows = [...boards.values()];
  const prefixes = Array.from({length: Math.max(...rows.map(b => b.clicks.length))}, (_, i) => {
    const eligible = rows.filter(b => b.clicks.length > i);
    return {depth: i+1, boards: eligible.length, ...summarize(eligible.flatMap(b => b.clicks.slice(0, i+1)))};
  });
  return {hardware, endpoint:'simultaneous ranked quartet in 15 seconds', cohorts, arms, boards: rows, prefixes,
    all: summarize(rows.flatMap(b => b.clicks))};
}

function atlasTrace() {
  const {boardId} = require('./atlas-trace.cjs');
  return [0,1].map(round => {
    const row = receipt('packaged-generate-priority', games[2], round, 'firstCardsMix8');
    const candidate = receipt('packaged-generate-priority', games[2], round, 'priority8');
    assert(row.seed === candidate.seed && row.index === candidate.index && row.threshold === row.baseEffort+1);
    const witnesses = row.viewport.witness.boards;
    assert.equal(witnesses.length, 4);
    const boards = witnesses.map(w => {
      const id = boardId(w.board);
      const entry = row.displayedExamples.find(example => boardId(example.board) === id);
      assert(entry && entry.effort === w.effort && entry.effort > row.baseEffort && !entry.retainedAtStart);
      const attempts = row.candidateSearch.samples.filter(s => boardId(s.board) === id).flatMap(s => s.attempts);
      return {id, effort:w.effort, firstDomMs:entry.ms, togetherInPaneMs:w.ms, sampledAttempts: attempts};
    }).sort((a,b) => a.firstDomMs-b.firstDomMs);
    assert(new Set(boards.map(b => b.id)).size === 4 && boards.every(b => b.togetherInPaneMs >= b.firstDomMs));
    return {seed:row.seed, level:row.index, hardware, boards, firstDomQuartetMs:row.simultaneousEditorFourthMs,
      firstInPaneQuartetMs:row.viewport.fourthMs, candidateInPaneQuartetMs:candidate.viewport.fourthMs,
      samples:row.candidateSearch.samples.length, assessed:row.candidateSearch.assessed};
  });
}

fs.mkdirSync(output, {recursive:true});
for (const [file, result] of [['sequential-choice', measureHistory()], ['atlas-witnesses', atlasTrace()]]) {
  fs.writeFileSync(path.join(output, file + '.json'), JSON.stringify(result, null, 2));
}
