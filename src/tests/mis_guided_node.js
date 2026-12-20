#!/usr/bin/env node
'use strict';

// Exercise the real compiled worker, the desktop async adapter and the same
// report used by the command-line exporter. No browser or user profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { analyzeSource } = require('./ps_static_analysis');
const { generationStructure } = require('../js/static_analysis');
const { buildBadges } = require('../js/static_analysis_badges');
const { createStructurePolicy } = require('../js/mis/mis_structures');
const { GenerationSession } = require('../../desktop/mis/backend/mis/generation-session.cjs');

const source = name => fs.readFileSync(path.join(__dirname, 'solver_tests', name + '.txt'), 'utf8');
const sponge = source('The sponge what lights up the seafloor');
const elephant = source('Put the logs in the water, elephant');
const transforms = [
    { id: 'break', text: 'choose 1 [ sponge_thin ] -> [ ]' },
    { id: 'wall', text: 'choose 1 [ Wall ] -> [ ]' },
];
function worker(source) {
    const dir = path.join(__dirname, '../js/mis');
    const messages = [];
    const scope = vm.createContext({ console, performance, setTimeout, clearTimeout,
        postMessage(m) { messages.push(m); },
        MessageChannel: function () { this.port1 = {}; this.port2 = { postMessage() {} }; },
    });
    scope.self = scope;
    scope.importScripts = (...files) => {
        for (const file of files) vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), scope, { filename: file });
    };
    scope.importScripts('mis_worker.js');
    scope.onmessage({ data: { type: 'init', source, backend: 'js' } });
    const ready = messages.find(m => m.type === 'ready');
    assert(ready?.ok && ready.presetFacts, JSON.stringify(messages).slice(0, 400));
    const structure = structuredClone(ready.presetFacts.structure);
    const report = analyzeSource(source, { familyFilter: ['authored_composites', 'weighted_count_invariants', 'modular_count_invariants'] });
    assert.deepEqual(structure, generationStructure(report));
    const { model, MISCore: core, backend, createGeneration } = vm.runInContext('({model,MISCore,backend,createGeneration})', scope);
    const starts = model.levels.filter(l => l.board).map(l => l.board);
    for (const start of starts) {
        const policy = createStructurePolicy(model, start, structure);
        assert.equal(policy.shapeCount, structure.shapes.length);
        assert(policy.accepts(start));
    }
    return { model, core, backend, createGeneration, structure, report, base: starts[0] };
}

function checkSampling() {
    const { model, core, backend, createGeneration, structure, report, base } = worker(sponge);
    assert.deepEqual(structure.shapes.map(s => s.cells.length), [4, 4]);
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
    assert.equal(edited.shapeCount, 1);
    assert(edited.accepts(partial) && !edited.accepts(base), 'rebind totals to the edited seed');
    const sumsOnly = sample({ structure: { shapes: [], sums: structure.sums } });
    assert.equal(sumsOnly.transforms()[0].id, 'Keep structure');
    assert(visits.length && visits.every(b => core.boardDiffCount(base, b, model.stride) === 1 && policy.accepts(b)));
    sample({ frozen: new Uint8Array(base.w * base.h).fill(1) });
    assert.equal(visits.length, 0);
    assert(core.boardsEqual(original, base));
    const e = worker(elephant);
    assert.deepEqual(e.structure.shapes.map(s => s.cells.length), [15]);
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
    return { base, structure };
}

async function checkDesktop({ base, structure }) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mis-guided-'));
    let session;
    try {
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
