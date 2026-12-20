#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const solver = require('./run_solver_tests_js');
const { privateRandomGroup } = solver.__solverSearchInternals;
const corpus = path.join(__dirname, 'solver_tests');
const river = path.join(corpus, 'riverpuzzle.txt');
const source = fs.readFileSync(river, 'utf8').replace(/\r/g, '');
const water = '[ Water ] -> [ random Water ]';

// Use real compiler masks, including negative conditions, aliases and late rules.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solver-private-random-'));
try {
    const file = path.join(dir, 'fixture.txt');
    function checkBlocked(text) {
        assert.notEqual(text, source);
        fs.writeFileSync(file, text);
        solver.compileGameFile(file);
        assert.equal(privateRandomGroup(state), null);
    }
    for (const rule of [
        '[ Player no Water1 ] -> win',
        'late [ Water2 ] -> win',
        '[ Grass ] -> win',
        '[ Player ] -> [ Player Grass ]',
        '[ Player ] -> [ randomdir Player ]',
        'late [ Player ] -> [ Player random Bank ]',
        'random [ Player ] -> win',
        '[ Player ] -> again',
        'rigid [ Player ] -> [ > Player ]',
        '+ [ Player ] -> win',
    ]) checkBlocked(source.replace(water, water + '\n' + rule));
    checkBlocked(source.replace(water, 'startloop\n' + water + '\nendloop'));
    checkBlocked(source.replace(water, water + ' win'));
    checkBlocked(source.replace(water, '[ Water ] -> [ random Water Carrot ]'));
    checkBlocked(source.replace(water, '[ Water ] -> [ random Bank ]'));
    checkBlocked(source.replace('WINCONDITIONS\n==============', '$&\nSome Water1'));
    checkBlocked(source.replaceAll('Player', 'Person').replace('Water =', 'Player = Person or Water1\nWater ='));

    // Both versions should find a one-action command win even when no
    // gameplay object changes. This also covers both parity replay directions.
    fs.writeFileSync(file, source.replace(water, water + '\n[ action Player ] -> win'));
    const options = solver.parseArgs(['node', 'solver', dir, '--quiet', '--no-solutions',
        '--strategy', 'bfs', '--solver-private-random', '--solver-opt-parity']);
    const [result] = solver.runCorpus(options);
    assert.equal(result.solver_opt_parity.status, 'passed');
    assert.deepEqual(result.solution, ['action']);
    assert.ok(result.solver_private_random_line);
} finally {
    fs.rmSync(dir, { recursive: true, force: true });
}

const args = ['node', 'solver', corpus, '--game', 'riverpuzzle.txt', '--strategy', 'bfs',
    '--timeout-ms', '10000', '--quiet', '--no-solutions'];
assert.equal(solver.parseArgs(args).solverPrivateRandom, false);
const [solved] = solver.runCorpus(solver.parseArgs([...args, '--solver-private-random']));
assert.equal(solved.status, 'solved');
assert.equal(solved.solution.length, 33);
assert.ok(solved.solver_private_random_replay_ms >= 0);
assert.ok(privateRandomGroup(state), 'search must restore the original rule');
assert.equal(solver.replaySolutionOnGameFile(river, 0, solved.solution).status, 'solved');

// The water and random stream intentionally diverge. Every other object and
// the win transition must agree after each input, including a blocked move.
function trace(seed, project) {
    solver.compileGameFile(river);
    const group = privateRandomGroup(state);
    if (project) state.rules = state.rules.filter(g => g !== group);
    loadLevelFromState(state, 0, seed);
    const waterBits = state.objectMasks.water.data[0];
    return ['up', 'up', 'up', 'up', 'down', 'down', 'down', ...solved.solution].map(token => {
        processInput(['up', 'left', 'down', 'right', 'action'].indexOf(token));
        return { curlevel, titleScreen, textMode, againing, objects: Array.from(level.objects, w => w & ~waterBits) };
    });
}
for (const seed of ['river-a', 'river-b', 'river-c']) {
    const original = trace(seed, false);
    assert.deepEqual(original[2], original[3]);
    assert.ok(original.at(-1).titleScreen);
    assert.deepEqual(trace(seed, true), original);
}
console.log('solver_private_random_node passed');
