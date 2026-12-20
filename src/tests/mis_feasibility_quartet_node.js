#!/usr/bin/env node
'use strict';

// Single-worker Auto, before/after enabling the goal plan. The clock starts
// after compilation and seed scoring and includes job initialisation, every
// generator step, and all finalist replays. A timeout has no quartet time.
//   node src/tests/mis_feasibility_quartet_node.js
//   node src/tests/mis_feasibility_quartet_node.js --game Sponge --level 1 --ms 5000 --seed 41
//   node src/tests/mis_feasibility_quartet_node.js --game elephant --baseline-bundle /path/to/previous.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseArgs } = require('node:util');
const { createStructurePolicy } = require('../js/mis/mis_structures');
const solutionRank = require('../js/mis/mis_solution_rank');
const { solutionBias } = require('../js/mis/mis_solution_search');

const { values } = parseArgs({ options: {
    game: { type: 'string' }, level: { type: 'string', default: '1' },
    ms: { type: 'string', default: '1500' }, seed: { type: 'string', default: '41' },
    'baseline-bundle': { type: 'string' }, placements: { type: 'string' }, 'max-expanded': { type: 'string' },
    'fixed-player': { type: 'boolean' }, 'solution-feedback': { type: 'boolean' },
    js: { type: 'boolean' }, reverse: { type: 'boolean' }, help: { type: 'boolean' },
} });
if (values.help) {
    console.log('Usage: node src/tests/mis_feasibility_quartet_node.js [--game substring] [--level 1] [--ms 1500] [--seed 41] [--js] [--reverse]\n' +
        'One-based playable level, milliseconds per arm. Uses the local WASM worker unless --js is set. --reverse swaps run order.\n' +
        'With --baseline-bundle FILE, run a trusted local previous MIS optimizer bundle against the current one. Both retain goal guidance.\n' +
        'Add --placements N to compare N whole-piece draws per bundle (WASM). Set --max-expanded N for the primary cap (default 2500).\n' +
        'With --fixed-player, score only placements retaining every player part at its original location.\n' +
        'Use --solution-feedback with --placements instead of a baseline bundle to compare live replay feedback on/off.');
    process.exit(0);
}
function integer(name, min, max) {
    const n = Number(values[name]);
    assert(Number.isInteger(n) && n >= min && n <= max, 'Invalid --' + name);
    return n;
}
const settings = { level: integer('level', 1, 100000), seed: integer('seed', 0, 0xffffffff),
    ms: integer('ms', 1, 600000), backend: values.js ? 'js' : 'native', archiveLimit: 48,
    baselineBundle: values['baseline-bundle'] };
if (values.placements !== undefined) {
    settings.feedback = !!values['solution-feedback'];
    assert(!!settings.baselineBundle !== settings.feedback && !values.js, '--placements needs --baseline-bundle or --solution-feedback and the WASM backend');
    settings.placements = integer('placements', 1, 48);
    settings.maxExpanded = values['max-expanded'] === undefined ? 2500 : integer('max-expanded', 1, Number.MAX_SAFE_INTEGER);
    settings.fixedPlayer = !!values['fixed-player'];
    delete settings.ms;
    delete settings.archiveLimit;
}
assert(!values['fixed-player'] || settings.placements, '--fixed-player needs --placements');
assert(!values['solution-feedback'] || settings.placements, '--solution-feedback needs --placements');
assert(values['max-expanded'] === undefined || settings.placements, '--max-expanded needs --placements');
const games = ['demo/sokoban_basic', 'demo/sokoban_horizontal', 'demo/sokoban_sticky', 'demo/octat',
    'tests/solver_tests/All Green and Blue on Yellow', 'tests/solver_tests/The sponge what lights up the seafloor',
    'tests/solver_tests/Put the logs in the water, elephant', 'tests/solver_tests/big dog and little dog',
    'tests/solver_tests/heroes_of_sokoban', 'tests/solver_tests/autohurdler'];
const selected = values.game ? games.filter(g => g.toLowerCase().includes(values.game.toLowerCase())) : games.slice(0, 2);
assert(selected.length, 'Choose a game from ' + games.join(', '));

// Use a fresh realm and WASM instance per arm. The actual worker selects
// projection / native passthrough and constructs all generation contexts.
async function worker(source, baselineBundle) {
    const dir = path.join(__dirname, '../js/mis');
    let reply;
    const ready = new Promise(resolve => { reply = resolve; });
    const scope = vm.createContext({ console: new console.Console(process.stderr), performance, setTimeout, clearTimeout,
        postMessage: reply });
    scope.self = scope;
    scope.importScripts = (...files) => {
        for (const file of files) {
            if (file === 'wasm/mis_native.js') scope.createMisNative = () => require('../js/mis/wasm/mis_native.js')();
            else {
                const filename = file === 'mis_optimizer_bundle.js' && baselineBundle ? baselineBundle : path.join(dir, file);
                vm.runInContext(fs.readFileSync(filename, 'utf8'), scope, { filename });
            }
        }
    };
    scope.importScripts('mis_worker.js');
    scope.onmessage({ data: { type: 'init', source, backend: settings.backend } });
    const msg = await ready;
    if (!msg.ok || msg.backend !== settings.backend) return { unsupported: msg.note || msg.message || 'compile failed' };
    return { scope, ...vm.runInContext('({model, preparation, backend, createGeneration, core:MISCore, analysis:MISTransformAnalysis})', scope) };
}

// Previous edges are cached. A new quartet must contain the latest board
// and a mutually compatible triple among its neighbors. Do not greedily
// commit to a particular early pair.
function compatibleGroup(archive, item, wins) {
    if (!wins(item.board, item.solution)) throw new Error('Finalist failed original replay');
    const neighbors = new Set();
    for (const other of archive) {
        const forward = wins(other.board, item.solution);
        const backward = wins(item.board, other.solution);
        if (!forward && !backward) neighbors.add(other);
    }
    item.neighbors = neighbors;
    let best = neighbors.size ? 2 : 1;
    for (const a of neighbors) for (const b of a.neighbors) {
        if (!neighbors.has(b)) continue;
        best = 3;
        for (const c of b.neighbors) {
            if (neighbors.has(c) && a.neighbors.has(c)) return { best: 4, group: [c, b, a, item] };
        }
    }
    return { best };
}

function run(w, treatment, validationStructure) {
    if (w.unsupported) return { status: 'unsupported', reason: w.unsupported };
    const { model, preparation, core, analysis, backend, createGeneration, scope } = w;
    if (!settings.baselineBundle) assert('goalPlan' in preparation, 'Rebuild the MIS optimizer bundle before benchmarking');
    const { goalPlan, presetFacts } = preparation;
    const base = model.levels.filter(l => l.board)[settings.level - 1]?.board;
    if (!base || !presetFacts || !analysis.wellFormed(model, base).ok) {
        return { status: 'unsupported', reason: !base ? 'no such level' : !presetFacts ? 'no preset facts' : 'invalid start' };
    }
    const transforms = core.derivePresets(model, presetFacts).filter(p => {
        const program = core.parseTransform(p.text, model);
        return program.statements.length && !program.errors.length;
    });
    if (transforms.length < 2) return { status: 'unsupported', reason: 'Auto unavailable' };
    const structure = presetFacts.structure;
    // Both arms are judged by the current policy on the same starting board.
    const policy = createStructurePolicy(model, base, validationStructure);
    if (!goalPlan && !(settings.baselineBundle && policy)) return { status: 'unsupported', reason: 'no goal plan' };
    const plan = treatment || settings.baselineBundle ? goalPlan : null;
    const hybrid = !!policy || !!plan?.canRepair;
    const row = { status: 'timeout', quartetMs: null, hybrid, goalPlan: !!plan, shapes: policy?.shapeCount || 0, sums: policy?.sumCount || 0,
        steps: 0, best: 0, replays: 0, rescoreTimeouts: 0 };
    function wins(board, solution) {
        preparation.activateOriginal();
        row.replays++;
        return core.validateSolution(model, board, solution);
    }
    const scoring = { timeMs: 3000, maxExpanded: 400000, refineGate: 0 };
    const start = backend.assess(base, scoring);
    if (start.status !== 'solved') return { status: 'seed-' + start.status };
    assert(wins(base, start.solution), 'Seed failed original replay');
    row.baseEffort = start.effort;
    const archive = [], jobs = [], counts = [];
    w.finalists = { seed: { board: base, solution: start.solution }, archive };
    const seen = new Set([core.cellsKey(base.cells)]);
    const began = performance.now(), until = began + settings.ms;
    preparation.goalPlan = plan;
    scope.search = () => {
        while (performance.now() < until && archive.length < settings.archiveLimit) {
            const lane = hybrid ? row.steps % 2 : 0;
            if (!jobs[lane]) {
                const t = performance.now();
                jobs[lane] = createGeneration({ base, baseEffort: row.baseEffort, transforms, structure,
                    seed: (settings.seed + lane * 0x80000000) >>> 0, guided: !!lane, keep: 8 });
                counts[lane] = { guided: !!lane, initMs: +(performance.now() - t).toFixed(2),
                    faithful: 0, harder: 0, harderFaithful: 0, admitted: 0 };
            }
            const count = counts[lane];
            const found = jobs[lane].step();
            row.steps++;
            if (!found || performance.now() >= until) continue;
            const { board, result } = found;
            const faithful = !policy || policy.accepts(board);
            if (faithful) count.faithful++;
            if (result.effort <= row.baseEffort) continue;
            // Count only fully assessed improvements, without spending extra
            // solver time refining an ineligible or already archived board.
            if (result.refined) count.harder++;
            if (!faithful) continue;
            if (result.refined) count.harderFaithful++;
            const key = core.cellsKey(board.cells);
            if (seen.has(key)) continue;
            // A primary-only score is an upper bound. Reassess it before
            // counting a harder board and use its fully assessed solution.
            const r = result.refined ? result : backend.assess(board, scoring);
            if (r.status === 'timeout') { row.rescoreTimeouts++; continue; }
            assert.equal(r.status, 'solved');
            if (r.effort <= row.baseEffort || performance.now() >= until) continue;
            if (!result.refined) { count.harder++; count.harderFaithful++; }
            const item = { board, solution: r.solution, effort: r.effort, guided: !!lane };
            const { best, group } = compatibleGroup(archive, item, wins);
            const now = performance.now();
            if (now >= until) break;
            // Commit only after every replay and the group search has finished.
            archive.push(item);
            seen.add(key);
            count.admitted++;
            row.best = Math.max(row.best, best);
            if (group) {
                row.status = 'complete';
                row.quartetMs = +(now - began).toFixed(2);
                row.quartet = group.map(item => ({ effort: item.effort, length: item.solution.length, guided: item.guided }));
                w.quartet = group;
                return;
            }
        }
        if (archive.length === settings.archiveLimit && performance.now() < until) row.status = 'archive-limit';
    };
    try {
        // Interrupt an in-flight long solver call. The extra margin is for
        // stopping the VM only, never for admitting a late quartet.
        vm.runInContext('search()', scope, { timeout: settings.ms + 50 });
    } catch (e) {
        if (e.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw e;
    } finally {
        preparation.goalPlan = goalPlan;
    }
    row.elapsedMs = +(performance.now() - began).toFixed(2);
    row.finalists = archive.length;
    row.jobs = jobs.map((gen, lane) => {
        const { generated, solved, timeout, goalRejected = 0, gateFailed, duplicates, unchanged, budgetMs } = gen.stats();
        if (gateFailed) process.exitCode = 1;
        const stepMs = gen.transforms().reduce((total, t) => total + t.ms, 0);
        return { ...counts[lane], generated, solved, timeout, goalRejected, gateFailed, duplicates, unchanged, budgetMs, stepMs };
    });
    assert(!preparation.telemetry.replayRejected, 'Projected backend fell back during measurement');
    return row;
}

// Fixed-work diagnostic. Isolate the whole-piece sampler from scheduling,
// shortlists and wall-clock solver budgets. Score all distinct, eligible
// proposals, even if a quartet was found before the last draw.
function placements(w, validationStructure, treatment) {
    if (w.unsupported) return { status: 'unsupported', reason: w.unsupported };
    const { model, preparation, core, backend, scope } = w;
    const base = model.levels.filter(l => l.board)[settings.level - 1]?.board;
    const policy = base && createStructurePolicy(model, base, validationStructure);
    if (!policy?.shapeCount) return { status: 'unsupported', reason: 'no active shape' };
    const { presetFacts, goalPlan } = preparation;
    const programs = core.derivePresets(model, presetFacts)
        .map(p => ({ id: p.id, program: core.parseTransform(p.text, model) }))
        .filter(p => !p.program.errors.length && p.program.statements.length);
    const guided = vm.runInContext('MISOptimizer.guidedPrograms', scope);
    let bias = [];
    const move = guided(core, model, base, null, presetFacts.structure, programs, goalPlan, settings.feedback && treatment ? () => bias : undefined)
        .find(p => p.id === 'Move whole pieces');
    if (!move) return { status: 'unsupported', reason: 'no whole-piece sampler' };
    const assess = board => backend.assess(board, { timeMs: 120000, refineTimeMs: 120000,
        primaryMaxExpanded: settings.maxExpanded, deterministic: true, refineGate: 0 });
    const seed = assess(base);
    if (seed.status !== 'solved') return { status: 'seed-' + seed.status };
    const row = { status: 'sampled', baseEffort: seed.effort, distinct: 0, faithful: 0, solved: 0,
        timeout: 0, unsolvable: 0, movedPlayer: 0, harder: 0, best: 0, replays: 0, firstQuartetDraw: null };
    function movedPlayer(board) {
        for (const id of model.playerIds) for (let tile = 0; tile < board.w * board.h; tile++) {
            if (core.hasBit(board.cells, tile, id, model.stride) !== core.hasBit(base.cells, tile, id, model.stride)) return true;
        }
        return false;
    }
    function wins(board, solution) {
        preparation.activateOriginal();
        row.replays++;
        return core.validateSolution(model, board, solution);
    }
    assert(wins(base, seed.solution));
    const seen = new Set([core.cellsKey(base.cells)]), archive = [];
    w.finalists = { seed: { board: base, solution: seed.solution }, archive };
    const rank = solutionRank.create(model, core), solved = [];
    if (settings.feedback) row.primaryStates = 0;
    const rng = core.makeRng((settings.seed + 0x80000000) >>> 0);
    for (let draw = 1; draw <= settings.placements; draw++) {
        const board = core.runTransform(model, move.program, base, null, rng);
        const key = core.cellsKey(board.cells);
        if (seen.has(key)) continue;
        seen.add(key);
        row.distinct++;
        if (!policy.accepts(board)) continue;
        row.faithful++;
        if (settings.fixedPlayer && movedPlayer(board)) { row.movedPlayer++; continue; }
        const result = assess(board);
        if (settings.feedback) row.primaryStates += result.expanded || 0;
        assert(['solved', 'timeout', 'unsolvable'].includes(result.status));
        row[result.status]++;
        if (result.status !== 'solved') continue;
        if (settings.feedback) {
            // Same comparison in both arms. Deliver the reply synchronously
            // before the next draw only in the treatment.
            preparation.activateOriginal();
            solved.push({ board, solution: result.solution, effort: result.effort, draw });
            solved.sort((a, b) => b.effort - a.effort);
            const shelf = solved.slice(0, solutionRank.MAX_CARDS);
            const r = rank(shelf, w.finalists.seed, solutionBias);
            assert.equal(r.checked, shelf.length);
            if (shelf.length >= 2) bias = r.bias;
            row.shelf = { checked: r.checked, visits: r.visits.length, similar: r.similar.length, picks: r.indices.length };
            if (!row.firstDistinctFour && r.indices.length === 4) {
                row.firstDistinctFour = draw;
                row.primaryStatesToFour = row.primaryStates;
            }
        }
        if (result.effort <= seed.effort) {
            assert(wins(board, result.solution));
            continue;
        }
        row.harder++;
        const item = { board, solution: result.solution, effort: result.effort, draw };
        const { best, group } = compatibleGroup(archive, item, wins);
        archive.push(item);
        row.best = Math.max(row.best, best);
        if (group && !row.firstQuartetDraw) {
            row.firstQuartetDraw = draw;
            row.quartet = group.map(item => ({ draw: item.draw, effort: item.effort, solution: item.solution }));
            w.quartet = group;
        }
    }
    assert(!preparation.telemetry.replayRejected, 'Projected backend fell back during measurement');
    return row;
}

// Compare the actual additions and removals at each tile. Moving a static
// target can hide a long identical sequence of pushes from full-board
// comparison. Equal input strings alone wouldn't establish the same moves.
function changes(frames) {
    return frames.slice(1).map(({ cells }, i) => {
        const before = frames[i].cells, delta = [];
        for (let k = 0; k < cells.length; k++) {
            if (before[k] !== cells[k]) delta.push(k, before[k] & ~cells[k], cells[k] & ~before[k]);
        }
        return delta.join(',');
    });
}

function sharedRun(a, b) {
    const lengths = new Uint32Array(b.length + 1);
    let best = 0;
    for (const step of a) {
        for (let j = b.length; j > 0; j--) {
            // A wait with no visible board change supplies no evidence.
            lengths[j] = step && step === b[j - 1] ? 1 + lengths[j - 1] : 0;
            best = Math.max(best, lengths[j]);
        }
    }
    return best;
}

// Compare the original boards after each settled input. These diagnostics
// describe the saved paths only, including any return to the seed puzzle.
function compareRoutes({ core, model, preparation, quartet }) {
    preparation.activateOriginal();
    const base = model.levels.filter(l => l.board)[settings.level - 1].board;
    const [seed] = core.replayFrames(model, base, []);
    const paths = quartet.map(({ board, solution }) => {
        const frames = [];
        assert(core.validateSolution(model, board, solution, cells => {
            frames.push({ w: board.w, h: board.h, cells: cells.slice() });
        }));
        return frames;
    });
    const moves = paths.map(changes);
    const seedVisits = paths.map(path => {
        const at = path.findIndex(frame => core.boardsEqual(frame, seed));
        return at < 0 ? null : at;
    });
    const sharedEndings = [];
    for (let i = 0; i < paths.length; i++) for (let j = i + 1; j < paths.length; j++) {
        const a = paths[i], b = paths[j];
        let sharedFrames = 0;
        while (sharedFrames < Math.min(a.length, b.length) &&
            core.boardsEqual(a[a.length - 1 - sharedFrames], b[b.length - 1 - sharedFrames])) sharedFrames++;
        // A shared final board alone does not count as a shared move.
        const sharedTransitions = Math.max(0, sharedFrames - 1);
        sharedEndings.push({ pair: [i + 1, j + 1], sharedFrames, sharedTransitions,
            prefixLengths: [a.length - 1 - sharedTransitions, b.length - 1 - sharedTransitions],
            longestMatchingChanges: sharedRun(moves[i], moves[j]) });
    }
    return { seedVisits, sharedEndings };
}

// Keep the original time-to-four measurement comparable. Apply the UI's
// stronger comparison separately to the harder, structure-preserving archive
// collected up to that point, even when it contains fewer than four boards.
function rankFinalists({ core, model, preparation, finalists }) {
    preparation.activateOriginal();
    if (model.usesRandom || core.compiledRuleLines().random) return { status: 'random' };
    const cards = finalists.archive.slice().sort((a, b) => b.effort - a.effort).slice(0, solutionRank.MAX_CARDS);
    const rank = solutionRank.create(model, core)(cards, finalists.seed);
    return { checked: rank.checked, visits: rank.visits.length, similar: rank.similar.length,
        picks: rank.indices.map(i => ({ rank: i + 1, effort: cards[i].effort, draw: cards[i].draw })) };
}

async function main() {
    const rows = [];
    for (const [index, game] of selected.entries()) {
        const source = fs.readFileSync(path.join(__dirname, '..', game + '.txt'), 'utf8');
        const order = ['baseline', 'treatment'];
        if (!!(index % 2) !== !!values.reverse) order.reverse();
        const row = { game, order };
        const current = await worker(source);
        const validationStructure = current.preparation?.presetFacts?.structure;
        const completed = [];
        for (const arm of order) {
            const w = arm === 'baseline' ? await worker(source, settings.baselineBundle) : current;
            row[arm] = settings.placements ? placements(w, validationStructure, arm === 'treatment') : run(w, arm === 'treatment', validationStructure);
            if (w.finalists) completed.push([arm, w]);
        }
        // Replay only after both arms have finished. These comparisons do
        // not affect selection, the replay counters or the timed search.
        for (const [arm, w] of completed) {
            if (w.quartet) Object.assign(row[arm], compareRoutes(w));
            row[arm].differentSolutions = rankFinalists(w);
        }
        if (row.baseline.baseEffort !== row.treatment.baseEffort) row.incomparable = 'Seed scores differ';
        rows.push(row);
    }
    console.log(JSON.stringify({ settings, rows }, null, 2));
}
main().catch(e => { console.error(e); process.exitCode = 1; });
