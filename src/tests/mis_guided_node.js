#!/usr/bin/env node
'use strict';

// Exercise the real compiled worker, the desktop async adapter and the same
// report used by the command-line exporter. No browser or user profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { workerFixture } = require('./mis_worker_fixture');
const { analyzeSource } = require('./ps_static_analysis');
const { generationStructure } = require('../js/static_analysis');
const { buildBadges } = require('../js/static_analysis_badges');
const { createStructurePolicy } = require('../js/mis/mis_structures');
const { guidedPrograms } = require('../js/mis/mis_guided');
const analysis = require('../js/mis/mis_transform_analysis');
const { GenerationSession } = require('../../desktop/mis/backend/mis/generation-session.cjs');
const { LiveGeneration } = require('../../desktop/mis/backend/mis/live-generation.cjs');

const source = name => fs.readFileSync(path.join(__dirname, 'solver_tests', name + '.txt'), 'utf8');
const sponge = source('The sponge what lights up the seafloor');
const elephant = source('Put the logs in the water, elephant');
const transforms = [
    { id: 'break', text: 'choose 1 [ sponge_thin ] -> [ ]' },
    { id: 'wall', text: 'choose 1 [ Wall ] -> [ ]' },
];
function worker(source) {
    const { ready, model, core, backend, createGeneration, preparation } = workerFixture(source);
    const structure = structuredClone(ready.presetFacts.structure);
    const report = analyzeSource(source, { familyFilter: ['authored_composites', 'weighted_count_invariants', 'modular_count_invariants'] });
    const { goals = [], room, ...patterns } = structure;
    assert.deepEqual(patterns, generationStructure(report));
    const starts = model.levels.filter(l => l.board).map(l => l.board);
    for (const start of starts) {
        const policy = createStructurePolicy(model, start, structure);
        assert.equal(policy.shapeCount, structure.shapes.length + goals.length);
        assert(policy.accepts(start));
    }
    return { model, core, backend, createGeneration, structure, report, base: starts[0], starts, plan: preparation.goalPlan };
}

function checkElephantRoom({ model, core, structure, starts, plan }, level) {
    const base = starts[level - 1], original = core.cloneBoard(base);
    assert.deepEqual(structure.room, { marker: 'water', mover: 'log', blockers: ['wall'] });
    assert.equal(model.stride, 1);
    const [water, log, wall] = ['water', 'log', 'wall'].map(n => 1 << model.names[n].ids[0]);
    const player = model.playerIds.reduce((mask, id) => mask | (1 << id), 0);
    // A no-op fallback isolates the batch and makes the certificate demand
    // identical counts for every object and property, even after many moves.
    const program = core.parseTransform('choose 1 [ log ] -> [ log ]', model);
    assert.equal(program.errors.length, 0);
    const cert = analysis.sessionCertificate(model, [program], base);
    assert(cert.ok && cert.classes.every(c => c.candidates.exact_count === c.start));
    function batch(frozen) {
        const policy = createStructurePolicy(model, base, structure, frozen);
        const [move] = guidedPrograms(core, model, base, frozen, structure, [{ id: 'noop', program }], plan);
        assert.equal(move.id, 'Move whole pieces');
        const sample = rng => core.runTransform(model, move.program, base, frozen, rng);
        // Desktop producers share the program, but each must see its own sequence.
        const a = core.makeRng(31), b = core.makeRng(31), seen = new Set();
        const shifts = new Set();
        let stationary = 0;
        for (let i = 0; i < 512; i++) {
            const next = sample(a);
            assert(core.boardsEqual(next, sample(b)));
            assert(core.boardsEqual(base, original));
            if (core.boardsEqual(next, base)) {
                assert(core.boardsEqual(sample(a), base), 'an exhausted seed batch stays exhausted');
                return { size: seen.size, stationary, shifts };
            }
            seen.add(core.cellsKey(next.cells));
            assert(policy.accepts(next));
            assert.deepEqual(analysis.checkBoard(model, cert, next), []);
            let changed = 0, displaced = 0;
            const walls = [];
            for (let t = 0; t < base.cells.length; t++) {
                const delta = next.cells[t] ^ base.cells[t];
                if (!delta) continue;
                const x = Math.floor(t / base.h), y = t % base.h;
                assert(x > 2 && x < 8 && y > 2 && y < 9, 'exterior, shell and OOB stay put');
                assert(!frozen?.[t] && !(delta & ~(player | water | log | wall)));
                if (delta & wall) walls.push(t);
                if ((next.cells[t] & player) && (base.cells[t] & (log | water))) displaced++;
                changed |= delta;
            }
            if (walls.length) {
                assert.equal(walls.length, 2);
                assert([1, base.h].includes(walls[1] - walls[0]), 'the interior wall moves one cell');
            }
            if (!(changed & player)) stationary |= changed;
            else shifts.add(displaced);
        }
        assert.fail('the seed batch did not finish');
    }
    const open = batch();
    assert(open.size >= 12, 'varied room edits');
    assert.deepEqual(open.shifts, new Set(level === 6 ? [1, 2] : [1]), 'clear space for the elephant');
    assert.equal(open.stationary & (water | log | wall), water | log | (level === 8 ? wall : 0));
    const locks = new Uint8Array(base.w * base.h);
    locks[base.cells.findIndex(bits => bits & log)] = 1;
    locks[3 * base.h + 4] = 1; // A free destination on both levels.
    assert(batch(locks).size > 0);
    assert.equal(batch(locks.fill(1)).size, 0);

    // Seed translations alone cannot move either player here. An elite
    // parent with a different layout needs its own room and cursor.
    const [{ program: sampler }] = guidedPrograms(core, model, base, null, structure, [], plan);
    const rng = core.makeRng(41);
    const parent = core.runTransform(model, sampler, base, null, rng);
    const snapshot = core.cloneBoard(parent);
    const policy = createStructurePolicy(model, base, structure);
    let children = 0;
    for (let i = 0; i < 16; i++) {
        const child = core.runTransform(model, sampler, parent, null, rng);
        assert(policy.accepts(child));
        assert.deepEqual(analysis.checkBoard(model, cert, child), []);
        if (!core.boardsEqual(child, base) && !core.boardsEqual(child, parent)) children++;
    }
    assert(children > 4);
    assert(core.boardsEqual(parent, snapshot));
}

function checkSampling() {
    const { model, core, backend, createGeneration, structure, report, base } = worker(sponge);
    assert.deepEqual(structure.shapes.map(s => s.cells.length), [4, 4]);
    assert.deepEqual(structure.goals.map(s => s.cells.length), [4]);
    assert.deepEqual(structure.sums.map(s => s.modulus || 0), [0, 2]);
    const info = { nameLines: { player_tl: 51 }, sourceText: sponge };
    const pieces = info => buildBadges(report, info).lines.flatMap(([, labels]) => labels.filter(l => l.t.includes('possible 2×2 piece')));
    assert.equal(pieces(info)[0].k, 'candidate');
    assert.equal(pieces({ ...info, anyBoard: true }).length, 0);
    const policy = createStructurePolicy(model, base, structure);
    const original = core.cloneBoard(base);
    // Inspect the boards entering assessment, including any subsequently
    // rejected by the solver. Never count the fake solver as replay evidence.
    let visits = [];
    backend.assess = board => {
        if (!core.boardsEqual(base, board)) visits.push(core.cloneBoard(board));
        return { status: 'solved', effort: visits.length + 1, solution: [0], length: 1, primaryMs: 1 };
    };
    const sample = opts => {
        visits = [];
        const gen = createGeneration({ base, seed: 223, transforms, guided: true, ...opts });
        for (let i = 0; i < 128; i++) gen.step();
        assert.equal(gen.stats().gateFailed, 0);
        return gen;
    };
    const guided = sample({ parents: 'elite' });
    assert(guided.stats().gatePassed > 0);
    assert(visits.length > 4 && visits.every(b => policy.accepts(b)));
    assert(visits.some(b => core.boardDiffCount(base, b, model.stride) >= 4), 'a whole assembly moved');
    sample({ guided: false });
    assert(visits.some(b => !policy.accepts(b)), 'ordinary Auto can still break a shape');
    sample({ transforms: undefined, transform: transforms[0].text });
    assert(visits.length && visits.every(b => !policy.accepts(b)), 'explicit transforms stay literal');
    const partial = visits[0];
    const edited = createStructurePolicy(model, partial, structure);
    assert.equal(edited.shapeCount, 2);
    assert(edited.accepts(partial) && !edited.accepts(base), 'rebind totals to the edited seed');
    const sumsOnly = sample({ structure: { shapes: [], sums: structure.sums } });
    assert.equal(sumsOnly.transforms()[0].id, 'Keep structure');
    assert(visits.length && visits.every(b => core.boardDiffCount(base, b, model.stride) === 1 && policy.accepts(b)));
    sample({ frozen: new Uint8Array(base.w * base.h).fill(1) });
    assert.equal(visits.length, 0);
    assert(core.boardsEqual(original, base));
    const e = worker(elephant);
    assert.deepEqual(e.structure.shapes.map(s => s.cells.length), [15]);
    for (const level of [6, 8]) checkElephantRoom(e, level);
    const wall = e.model.names.wall.ids[0];
    const playerTile = Array.from({ length: e.base.w * e.base.h }, (_, i) => i)
        .find(i => e.model.playerIds.some(id => e.core.hasBit(e.base.cells, i, id, e.model.stride)));
    assert.notEqual(playerTile, undefined);
    const blocked = e.core.cloneBoard(e.base);
    e.core.placeObject(e.model, blocked.cells, playerTile, wall);
    const ePolicy = createStructurePolicy(e.model, e.base, e.structure);
    assert(!ePolicy.accepts(blocked), 'an intact elephant must not acquire a wall on another layer');
    const rng = e.core.makeRng(31);
    for (let i = 0; i < 32; i++) {
        const move = ePolicy.move(e.base, rng);
        if (move) assert(ePolicy.accepts(move));
    }
    return { base, structure, elephantWorker: e };
}

async function checkLiveFeedback({ starts, model, core, backend, createGeneration }, dir) {
    const base = starts[7], seed = (41 + 0x80000000) >>> 0;
    const job = { base, seed, jobId: 'elephant', revision: 1, generationEpoch: 2, guided: true,
        transforms: [{ id: 'noop', text: 'choose 1 [ log ] -> [ log ]' }] };
    // Capture the actual inputs to assessment without solving or retrying them.
    const original = [], web = [], cpu = [], gpu = [];
    function record(list, board) {
        if (!core.boardsEqual(board, base)) list.push(core.cloneBoard(board));
        return { status: 'unsolvable', expanded: 1 };
    }
    backend.assess = board => record(original, board);
    const control = createGeneration({ ...job });
    for (let i = 0; i < 12; i++) control.step();
    assert.equal(original.length, 12);
    const log = 1 << model.names.log.ids[0];
    const logOnly = b => b.cells.every((word, i) => !((word ^ base.cells[i]) & ~log));
    const at = original.findIndex(logOnly);
    const next = original.findIndex((b, i) => i > at && !logOnly(b));
    assert(at > 0 && next > at && next <= at + 3);

    const live = new LiveGeneration({ engine: path.resolve(__dirname, '../..'), directory: path.join(dir, 'live'),
        workers: 1, auxStreams: 1, backend: 'wasm' });
    try {
        live.kick = () => {}; // Step producers by hand, including a simulated GPU stream.
        await live.initialize(elephant);
        live.useGpu = true;
        live.pool.request = async (_, board) => record(cpu, board);
        live.auxiliary = async (_, board) => record(gpu, board);
        await live.assign('owner', [job]);
        live.contexts.gpu[0].seed = seed;
        const cpuGen = await live.context(live.contexts.cpu[0]);
        const gpuGen = await live.context(live.contexts.gpu[0]);
        backend.assess = board => record(web, board);
        const msg = { ...job }, workerGen = createGeneration(msg);
        for (let i = 0; i < original.length; i++) {
            if (i === at || i === at + 1) {
                msg.solutionBias = i === at ? [String(log)] : null;
                await live.assign('owner', [msg]);
                assert.equal(live.contexts.cpu[0].gen, cpuGen);
                assert.equal(live.contexts.gpu[0].gen, gpuGen);
            }
            workerGen.step();
            await cpuGen.step();
            await gpuGen.step();
        }
        // One turn of feedback brings the next different edit forward.
        // Clearing it must return the deferred log placements in order.
        const expected = original.slice();
        const [promoted] = expected.splice(next, 1);
        expected.splice(at, 0, promoted);
        for (const stream of [web, cpu, gpu]) assert.deepEqual(stream, expected);
    } finally {
        await live.close();
    }
}

async function checkDesktop({ base, structure, elephantWorker }) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mis-guided-'));
    let session;
    try {
        await checkLiveFeedback(elephantWorker, dir);
        session = new GenerationSession({ engine: path.resolve(__dirname, '../..'), directory: path.join(dir, 'job'), workers: 1, backend: 'wasm' });
        await session.initialize(sponge);
        assert.deepEqual(session.structure, structure);
        const job = { base, transforms, frozen: [], seed: 223, guided: true, id: 'guided' };
        await session.configure([job]);
        const policy = createStructurePolicy(session.model, base, structure);
        const gen = await session.context(session.contexts.cpu[0]);
        assert.equal(gen.transforms()[0].id, 'Move whole pieces');
        let solved = 0;
        for (let i = 0; i < 20 && !solved; i++) {
            const found = await gen.step();
            if (!found) continue;
            assert(policy.accepts(found.board));
            assert.equal(found.result.status, 'solved');
            // Validate independently of the WASM worker in the session's
            // original engine. Each worker maintains its own replay stats.
            const replay = await session.engineClient.request({ op: 'validate', revision: session.prepared.revision,
                board: { ...found.board, cells: Array.from(found.board.cells) }, solution: found.result.solution });
            assert(replay.valid);
            solved++;
        }
        assert(solved > 0, 'real WASM assessment and original JS replay');
        assert.equal(gen.stats().gateFailed, 0);
        const stats = await session.statistics();
        assert(stats.validation.replays > 0 && !stats.validation.invalid);
        await assert.rejects(session.createJob({ ...job, frozen: [1] }), /mask dimensions/);
    } finally {
        if (session) await session.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
}
checkDesktop(checkSampling()).then(() => console.log('mis_guided_node: ok')).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
