#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { workerFixture } = require('./mis_worker_fixture');
const { createCheckedGenerator } = require('../js/mis/mis_feasibility');
const { repairRegion } = require('../js/mis/mis_guided');
const { FairGeneration } = require('../../desktop/mis/backend/mis/fair-generation.cjs');

const push = '[ > Player | Crate ] -> [ > Player | > Crate ]';
const remove = 'choose 1 [ Crate ] -> [ ]';
function game(goal = 'all Target on Crate', rules = push) {
    return `title Goal feasibility

objects
Background
black

Player
white

Wall
grey

Crate
red

Target
green

legend
. = Background
P = Player
# = Wall
C = Crate
T = Target
X = Target and Crate
Marked = Target and Crate
Either = Target or Crate

sounds

collisionlayers
Background
Target
Player, Wall, Crate

rules
${rules}

winconditions
${goal}

levels
PC.T

PC..#T

PC.TT

PCC.T

PC..
...T

PX..

PC.#T
.....
`;
}

function inspect(goal, rules) {
    const { model, preparation, core, check, ready } = workerFixture(game(goal, rules));
    const plan = preparation.goalPlan;
    assert.deepEqual(ready.goalPlan, plan);
    const boards = model.levels.map(l => l.board);
    preparation.activateOriginal();
    function verdict(board, expected, status) {
        const issue = check(model, plan, board);
        assert.equal(issue?.kind ?? null, expected, goal);
        if (status || expected) {
            const result = core.solve(model, board, { strategy: 'bfs', timeMs: -1, maxExpanded: 10000 });
            assert.equal(result.status, status || 'unsolvable');
        }
        return issue;
    }
    return { model, core, plan, boards, verdict };
}

function checkRegions() {
    const { model, core, plan, boards, verdict } = inspect();
    const [base, blocked, short, spare, lower] = boards;
    verdict(base, null, 'solved');
    verdict(short, 'count');
    verdict(spare, null);
    verdict(lower, null);
    const gap = verdict(blocked, 'region');
    assert.match(gap.message, /\(6, 1\)/);
    assert(plan.canRepair);
    const open = core.cloneBoard(blocked);
    core.clearBit(open.cells, 4, model.names.wall.ids[0], model.stride);
    verdict(open, null, 'solved');
    verdict(blocked, 'region');

    const repair = (frozen, policy) => repairRegion(model, plan, blocked, gap, frozen, policy, () => 0);
    const fixed = repair();
    assert(fixed);
    verdict(fixed, null, 'solved');
    assert(core.hasBit(fixed.cells, 2, model.names.target.ids[0], model.stride));
    assert.equal(repair([0, 0, 0, 0, 0, 1]), null);
    assert.equal(repair([0, 0, 1, 1, 0, 0]), null);
    assert.equal(repair(null, { accepts: () => false }), null);
    verdict(blocked, 'region');

    // Bad board representations must fall back, even with a real shortage.
    for (const mutate of [
        b => b.w++,
        b => { b.cells[0] = 0; },
        b => { b.cells[0] |= 1 << 30; },
        b => { b.cells[0] |= 1 << model.names.wall.ids[0]; },
    ]) {
        const bad = core.cloneBoard(short);
        mutate(bad);
        verdict(bad, null);
    }
    const reverse = inspect('all Crate on Target');
    reverse.verdict(reverse.boards[1], 'region');
    reverse.verdict(reverse.boards[2], null, 'solved');
    reverse.verdict(reverse.boards[3], 'count');
    const horizontal = inspect(undefined, 'horizontal ' + push);
    horizontal.verdict(horizontal.boards[4], 'region');
    horizontal.verdict(horizontal.boards[6], 'region');
    verdict(boards[6], null);
    const either = inspect('all Either on Target');
    either.verdict(either.boards[0], null, 'solved'); // OR can share one tile
    const both = inspect('all Marked on Wall');
    both.verdict(both.boards[0], null, 'solved'); // empty AND subject
    const created = inspect(undefined, push + '\n[ Player ] -> [ Player Target ]');
    assert.equal(created.plan, null, 'the permanent background alone cannot bound the goal');
    created.verdict(created.boards[1], null);
    const win = inspect(undefined, push + '\nlate [ Player ] -> win');
    assert.equal(win.plan, null);
    win.verdict(win.boards[1], null, 'solved');
}

function checkWideMasks() {
    const extras = Array.from({ length: 30 }, (_, i) => 'Extra' + i);
    const source = game().replace('\nlegend', extras.map(name => name + '\nblue\n').join('\n') + '\nlegend')
        .replace('collisionlayers\nBackground\nTarget', 'collisionlayers\nBackground\n' + extras.join(', ') + '\nTarget');
    const { model, preparation, check } = workerFixture(source);
    assert.equal(model.names.target.ids[0], 31);
    assert(model.names.crate.ids[0] >= 32);
    const [base, blocked] = model.levels;
    assert.equal(check(model, preparation.goalPlan, base.board), null);
    assert.equal(check(model, preparation.goalPlan, blocked.board).kind, 'region');
}

function checkGuidance() {
    const { model, preparation, core, createGeneration } = workerFixture(game().replace('PC..#T', 'PC...T'));
    const base = model.levels[1].board;
    const transforms = [{ id: 'wall', text: 'choose 1 [ no Crate no Player no Wall no Target ] -> [ Wall ]' }];
    const ordinary = createGeneration({ base, transforms, seed: 2 });
    ordinary.step();
    assert.equal(ordinary.stats().goalRejected, 1);
    const guided = createGeneration({ base, transforms, seed: 2, guided: true });
    assert.equal(guided.transforms()[0].id, 'Fit goals');
    const { board, result } = guided.step();
    assert(core.hasBit(board.cells, 4, model.names.wall.ids[0], model.stride));
    assert(core.hasBit(board.cells, 2, model.names.target.ids[0], model.stride));
    assert(core.hasBit(base.cells, 5, model.names.target.ids[0], model.stride));
    preparation.activateOriginal();
    assert(core.validateSolution(model, board, result.solution));
}

function checkWorker() {
    const { model, createGeneration, backend } = workerFixture(game());
    const base = model.levels[0].board;
    let calls = 0;
    const assess = backend.assess;
    backend.assess = (...args) => { calls++; return assess(...args); };
    for (const pipeline of ['lazy', 'legacy']) {
        const gen = createGeneration({ base, transform: remove, seed: 1, pipeline, goalPlan: null });
        calls = 0;
        gen.step();
        const stats = gen.stats();
        assert.equal(stats.generated, 1);
        assert.equal(stats.goalRejected, 1);
        assert.equal(stats.unsolvable, 1);
        assert.equal(stats.gateFailed, 0);
        assert.match(stats.goalReason, /Target.*Crate/);
        assert.equal(calls, 0);
        const good = createGeneration({ base: model.levels[1].board, transform: 'choose 1 [ Wall ] -> [ ]', seed: 1, pipeline });
        calls = 0;
        good.step();
        assert(calls > 0);
        assert.equal(good.stats().goalRejected, 0);
    }
    // Simulate the transform gate withdrawing its facts. No further board
    // may use the checked path after a violation, even a well-formed one.
    const options = { model, gate: {}, backend: { assess: () => 'forwarded' } };
    const mock = { create: opts => ({ stats: () => ({}), step: () => opts.backend.assess(model.levels[2].board, {}) }) };
    const withdrawn = createCheckedGenerator(mock, options, {});
    assert.equal(withdrawn.step(), 'forwarded');
    assert.equal(withdrawn.stats().goalChecked, 0);
    return structuredClone(base);
}

async function checkDesktop(base) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mis-feasibility-'));
    let session;
    try {
        session = new FairGeneration({ engine: path.resolve(__dirname, '../..'), directory: path.join(dir, 'job'), workers: 1, backend: 'wasm' });
        await session.initialize(game());
        await session.configure([{ id: 'remove', base, frozen: [], seed: 1, transform: remove }]);
        await session.prepare();
        session.controller = new AbortController();
        session.auxiliary = () => assert.fail('an impossible candidate reached GPU discovery');
        // Real desktop CPU adapter and GPU producer, without a GPU device.
        for (const context of [session.contexts.cpu[0], { job: session.jobs[0], role: 'gpu', index: 0, seed: 1 }]) {
            const gen = await session.context(context);
            await gen.step();
            assert.equal(gen.stats().goalRejected, 1);
        }
        assert.equal(session.stats.cpu_assessments, 0);
        assert.equal(session.stats.gpu_attempts, 0);
    } finally {
        if (session) await session.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
}
checkRegions();
checkWideMasks();
checkGuidance();
checkDesktop(checkWorker()).then(() => console.log('mis_feasibility_node: ok')).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
