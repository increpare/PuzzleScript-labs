#!/usr/bin/env node
'use strict';

// Opt-in sample of the actual Auto presets, independent of generator rewards.
// Run with a current MIS optimizer bundle. Writes JSON only to stdout.
//   node src/tests/mis_feasibility_bench_node.js --samples 2 --max-expanded 256
//   node src/tests/mis_feasibility_bench_node.js --game 'All Green' --seed 41
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { workerFixture } = require('./mis_worker_fixture');
const { parseArgs } = require('node:util');

const { values } = parseArgs({ options: {
    game: { type: 'string', default: '' },
    samples: { type: 'string', default: '2' },
    seed: { type: 'string', default: '41' },
    'max-expanded': { type: 'string', default: '256' },
    help: { type: 'boolean' },
} });
if (values.help) {
    console.log('Usage: node src/tests/mis_feasibility_bench_node.js [--game substring] [--seed 41] [--samples 2] [--max-expanded 256]\n' +
        'Samples per Auto preset per playable start (0 for starts only). Each rejection gets a bounded original-game BFS.');
    process.exit(0);
}
function integer(name, min = 0) {
    const n = Number(values[name]);
    assert(Number.isInteger(n) && n >= min && n <= 0xffffffff, 'Invalid --' + name);
    return n;
}
const settings = { seed: integer('seed'), samplesPerPreset: integer('samples'), maxExpanded: integer('max-expanded', 1) };
const games = [
    'demo/sokoban_basic', 'demo/sokoban_horizontal', 'demo/sokoban_sticky',
    'demo/octat', 'tests/solver_tests/All Green and Blue on Yellow',
    'tests/solver_tests/heroes_of_sokoban', 'tests/solver_tests/sokobansokobansokoban',
    // Controls with crate destruction, explicit WIN, and random groups.
    'demo/sokoban_match3', 'demo/coincounter', 'tests/solver_tests/autohurdler',
].filter(game => game.toLowerCase().includes(values.game.toLowerCase()));
assert(games.length, 'No benchmark game matches --game');

function worker(game) {
    const source = fs.readFileSync(path.join(__dirname, '..', game + '.txt'), 'utf8');
    const w = workerFixture(source);
    w.preparation.activateOriginal();
    return w;
}

function counters() {
    return { starts: 0, draws: 0, distinctEdits: 0, bypassed: 0, checks: 0, checkMs: 0, rejected: 0, rejectedStarts: 0,
        byKind: {}, solverMs: 0, unsolvable: 0, unknown: 0, errors: 0, solved: 0 };
}
const failures = [];
function measure(game) {
    const { model, preparation, core, check } = worker(game);
    const { goalPlan, presetFacts } = preparation;
    const presets = core.derivePresets(model, presetFacts)
        .map(p => ({ id: p.id, program: core.parseTransform(p.text, model) }))
        .filter(p => !p.program.errors.length && p.program.statements.length);
    assert(presets.length, game + ' has no usable Auto presets');
    const row = { game, enabled: !!goalPlan, presets: presets.length, ...counters(), startRejections: [] };
    function inspect(board, level, preset, draw) {
        if (!goalPlan) {
            assert.equal(check(model, goalPlan, board), null, 'Disabled plan must pass every board');
            row.bypassed++;
            return;
        }
        const start = performance.now();
        const verdict = check(model, goalPlan, board);
        row.checkMs += performance.now() - start;
        row.checks++;
        if (!verdict) return;
        row.rejected++;
        if (!preset) row.rejectedStarts++;
        row.byKind[verdict.kind] = (row.byKind[verdict.kind] || 0) + 1;
        // No projection, generator gate, or wall-clock cutoff. A search that
        // hits its expansion cap cannot confirm the rejection.
        const t = performance.now();
        let result;
        try {
            result = core.solve(model, board, { strategy: 'bfs', timeMs: -1, maxExpanded: settings.maxExpanded });
        } catch (e) {
            result = { status: 'error', error: String(e) };
        }
        row.solverMs += performance.now() - t;
        if (!preset) row.startRejections.push({ level, verdict, status: result.status, expanded: result.expanded });
        if (result.status === 'unsolvable') row.unsolvable++;
        else if (result.status === 'timeout' || result.status === 'unknown') row.unknown++;
        else {
            if (result.status === 'solved') row.solved++;
            else row.errors++;
            failures.push({ game, level, preset, draw, verdict, result });
        }
    }
    for (const { index, board } of model.levels) {
        if (!board) continue;
        row.starts++;
        inspect(board, index, null, null);
        const seen = new Set([core.cellsKey(board.cells)]);
        for (const { id, program } of presets) {
            // Separate streams keep each prefix stable under --game and --samples.
            const rng = core.makeRng(core.hashString(JSON.stringify([settings.seed, game, index, id])));
            for (let draw = 0; draw < settings.samplesPerPreset; draw++) {
                row.draws++;
                const candidate = core.runTransform(model, program, board, null, rng);
                const key = core.cellsKey(candidate.cells);
                if (seen.has(key)) continue;
                seen.add(key);
                row.distinctEdits++;
                inspect(candidate, index, id, draw);
            }
        }
    }
    assert(row.starts > 0, game + ' has no starts');
    return row;
}

const rows = games.map(measure);
const total = counters();
for (const row of rows) {
    for (const key of Object.keys(total)) if (key !== 'byKind') total[key] += row[key];
    for (const [kind, n] of Object.entries(row.byKind)) total.byKind[kind] = (total.byKind[kind] || 0) + n;
}
for (const row of [total, ...rows]) {
    row.microsecondsPerCheck = row.checks ? +(row.checkMs * 1000 / row.checks).toFixed(2) : null;
    row.checkMs = +row.checkMs.toFixed(3);
    row.solverMs = +row.solverMs.toFixed(3);
}
console.log(JSON.stringify({ settings, total, rows, failures }, null, 2));
if (failures.length) process.exitCode = 1;
