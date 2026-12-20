'use strict';

// Bundled for classic Web Workers by scripts/build-mis-optimizer.mjs. The
// compiler-global semantic prefix is loaded alongside the normal JS engine.
const { createCanonicalizer } = require('../canonicalize_core');
const { analyzeCompiledState, generationStructure, generationBounds } = require('../static_analysis');
const { decanonicalizeSemantic } = require('../decanonicalize_core');
const { guidedPrograms } = require('./mis_guided');
const { solutionBias } = require('./mis_solution_search');
const { goalShapes, roomRoles } = require('./mis_goal_shapes');
const { compileGoalPlan, checkFeasibility, createCheckedGenerator } = require('./mis_feasibility');
const optimizer = require('../../tests/solver_static_opt');
const canonicalizer = createCanonicalizer();

function activate(runtime, force) {
    if (force || state !== runtime || STRIDE_OBJ !== runtime.STRIDE_OBJ || STRIDE_MOV !== runtime.STRIDE_MOV) {
        setGameState(runtime, ['rebuild'], 'mis');
    }
}

// The analysis every worker runs on its game (arbitrary boards).
// count_layer_invariants last: it only adds tags the optimizer passes don't
// read, for the generator's session certificate and the preset buttons.
function analyze(semanticState) {
    return analyzeCompiledState(semanticState, {
        arbitraryBoards: true,
        familyFilter: ['mergeability', 'win_relevance', 'count_layer_invariants'],
    });
}

// Preset facts on their own, without building a solver ruleset (benchmarks
// that compare preset lists): the same analysis and table prepare() gives.
// Returns null when the source doesn't compile. Leaves the engine on the game
// it had.
function presetFacts(source) {
    const originalState = state;
    try {
        const semantic = psCompileSemantic(source, true);
        if (semantic.errorCount || !semantic.state || semantic.state.invalid) return null;
        const report = analyze(semantic.state);
        return report.status === 'ok' ? presetFactsTable(report, semantic.state) : null;
    } catch (error) {
        return null;
    } finally {
        if (originalState) activate(originalState, true);
    }
}

function prepare(source, originalModel, options = {}) {
    const start = performance.now();
    const originalState = state;
    let solverState = originalState, solverModel = originalModel, solverSource = source;
    let idMap = Int32Array.from({ length: originalModel.objectCount }, (_, id) => id);
    const telemetry = { enabled: false, scope: 'arbitrary_boards', replayChecks: 0, replayRejected: 0 };
    let ruleTags = null, ruleQuantity = null, presetFacts = null, goalPlan = null;
    try {
        if (options.enabled === false) throw new Error('disabled');
        if (options.hasErrors) throw new Error('source has compile errors');
        const semantic = psCompileSemantic(source, true);
        if (semantic.errorCount || !semantic.state || semantic.state.invalid) throw new Error('semantic compile failed');
        const report = analyze(semantic.state);
        if (report.status !== 'ok') throw new Error('static analysis failed');
        ruleQuantity = ruleQuantityTable(report);
        presetFacts = presetFactsTable(report, semantic.state);
        // Cosmetic/merge projection is only replay-validated for deterministic
        // forward search. Preserve the existing random-game backend unchanged.
        if (report.ps_tagged.game.tags.has_random) throw new Error('random mechanics');
        goalPlan = compileGoalPlan(originalModel, originalState, report, generationBounds(report), presetFacts.structure.sums);
        const goals = goalShapes(originalModel, presetFacts.structure, goalPlan);
        if (goals.length) presetFacts.structure.goals = goals;
        const room = !goals.length && roomRoles(originalModel, originalState, presetFacts);
        if (room) presetFacts.structure.room = room;
        ruleTags = ruleLineTags(report);
        const passes = optimizer.effectiveSolverPassesForHook(report, optimizer.parseSolverOptPassList('all'));
        const optimized = psCompileSemantic(source, true, { staticAnalysisReport: report, passes }, optimizer);
        if (optimized.errorCount || !optimized.state || optimized.state.invalid) throw new Error('optimized semantic compile failed');
        const reduced = canonicalizer.canonicalizeSemanticStateWithObjectMap(optimized.state, {
            includeLevels: false,
            // The static optimizer already merges only eligible, immutable
            // objects. Corpus/dedup equivalence is a broader operation.
            collapseEquivalentObjects: false,
        });
        // Only the ruleset is prepared. Each actual board is injected later,
        // so the compiler receives a small valid placeholder level.
        const cell = [...new Set([reduced.canonical.backgroundObjects[0], reduced.canonical.playerObjects[0]].filter(Boolean))];
        reduced.canonical.levels = [{ type: 'map', rows: [[cell]] }];
        const canonicalSource = decanonicalizeSemantic(reduced.canonical);
        const compiled = misCompile(canonicalSource);
        if (!compiled.ok || compiled.hasErrors) throw new Error('canonical source compile failed');
        const canonicalModel = MISCore.extractModel(canonicalSource);
        const mapping = new Int32Array(originalModel.objectCount).fill(-1);
        for (const object of originalModel.objects) {
            if (!object) continue;
            const surviving = optimized.state.solverOptimizationObjectMap.get(object.name);
            if (surviving === null) continue;
            const canonicalName = reduced.objectMap.get(surviving);
            const target = canonicalName && canonicalModel.names[canonicalName];
            if (!target || target.ids.length !== 1) throw new Error('incomplete object provenance: ' + object.name);
            mapping[object.id] = target.ids[0];
        }
        solverState = state;
        solverModel = canonicalModel;
        solverSource = canonicalSource;
        idMap = mapping;
        Object.assign(telemetry, optimized.state.solverOptimizationTelemetry, {
            enabled: true,
            originalObjects: originalModel.objectCount,
            solverObjects: solverModel.objectCount,
            originalLayers: originalModel.layerCount,
            solverLayers: solverModel.layerCount,
            analysisFamilies: Object.keys(report.facts),
        });
    } catch (error) {
        telemetry.reason = error.message || String(error);
    } finally {
        activate(originalState, true);
        telemetry.prepareMs = performance.now() - start;
    }

    function project(board) {
        const cells = new Int32Array(board.w * board.h * solverModel.stride);
        for (let tile = 0; tile < board.w * board.h; tile++) {
            for (let word = 0; word < originalModel.stride; word++) {
                let bits = board.cells[tile * originalModel.stride + word] | 0;
                while (bits) {
                    const bit = 31 - Math.clz32(bits & -bits);
                    const mapped = idMap[(word << 5) + bit];
                    if (mapped >= 0) cells[tile * solverModel.stride + (mapped >> 5)] |= 1 << (mapped & 31);
                    bits &= bits - 1;
                }
            }
        }
        return { w: board.w, h: board.h, cells };
    }

    return {
        source: solverSource, model: solverModel, originalModel, idMap, telemetry, project, ruleTags, ruleQuantity, presetFacts, goalPlan,
        activateOriginal() { activate(originalState); },
        activateSolver() { activate(solverState); },
    };
}

// Source lines whose rules can't affect play: { line: 'cosmetic' | 'inert' }.
// Cosmetic lines are exactly those the solver drops (every rule on the line
// only touches cosmetic objects, and nothing kept reads them); inert lines
// only issue commands such as sfx, on every rule compiled from the line.
function ruleLineTags(report) {
    const tags = {};
    for (const line of optimizer.cosmeticRuleSourceLines(report)) tags[line] = 'cosmetic';
    const inert = new Map();
    for (const section of report.ps_tagged.rule_sections) {
        for (const group of section.groups) {
            for (const rule of group.rules) {
                const line = rule.source_line;
                inert.set(line, (inert.has(line) ? inert.get(line) : true) && rule.tags.inert_command_only === true);
            }
        }
    }
    for (const [line, all] of inert) if (all) tags[line] = 'inert';
    return tags;
}

// Whether the game's rules may raise or lower each object's count, and each
// legend property's summed count when the analyzer tags it, for
// MISTransformAnalysis.ruleQuantityFor. Names are lower case.
function ruleQuantityTable(report) {
    const objects = {}, properties = [];
    for (const object of report.ps_tagged.objects) {
        const q = object.tags.quantity;
        if (q) objects[String(object.canonical_name || object.name).toLowerCase()] = [q.never_increases === true, q.never_decreases === true];
    }
    for (const property of report.ps_tagged.properties) {
        const q = property.tags && property.tags.quantity;
        if (property.kind !== 'property' || !q) continue;
        properties.push({
            members: property.members.map(name => String(name).toLowerCase()),
            never_increases: q.never_increases === true, never_decreases: q.never_decreases === true,
        });
    }
    return { objects, properties };
}

// What the transform presets need to know about each object, for
// MISCore.derivePresets (names are lower case):
//   objects[name]: moves (rules or input may move it), static (no rule writes
//     or moves it), created / destroyed (some rule may add / remove one) and
//     cosmetic (no rule that matters reads it);
//   interchangeable: groups of objects on one layer that rules only ever see
//     through the same legend properties (mergeability candidates), so one
//     can stand in for another.
function presetFactsTable(report, authoredState) {
    const lower = name => String(name).toLowerCase();
    const staticFacts = new Map((report.facts.count_layer_invariants || []).map(f => [f.id, f]));
    const objects = {};
    for (const object of report.ps_tagged.objects) {
        const tags = object.tags, staticFact = staticFacts.get(`object_${object.name}_static`);
        objects[lower(object.canonical_name || object.name)] = {
            moves: !!(staticFact && staticFact.blockers.includes('object_may_receive_movement')),
            static: tags.static === true,
            created: tags.may_be_created === true,
            destroyed: tags.may_be_destroyed === true,
            cosmetic: tags.cosmetic === true,
        };
    }
    const parent = new Map();
    const find = name => { while (parent.get(name) !== name) name = parent.get(name); return name; };
    for (const fact of report.facts.mergeability || []) {
        if (fact.status !== 'candidate' && fact.status !== 'proved') continue;
        const [a, b] = fact.subjects.objects.map(lower);
        if (!parent.has(a)) parent.set(a, a);
        if (!parent.has(b)) parent.set(b, b);
        parent.set(find(a), find(b));
    }
    const groups = new Map();
    for (const name of parent.keys()) {
        const root = find(name);
        if (!groups.has(root)) groups.set(root, []);
        groups.get(root).push(name);
    }
    const structure = generationStructure(report, authoredState);
    return { objects, interchangeable: Array.from(groups.values()).filter(group => group.length > 1), structure };
}

function hasRuleReductions(prepared) {
    return ['removed_inert_rules', 'removed_cosmetic_objects', 'removed_collision_layers',
        'removed_cosmetic_rules', 'removed_win_irrelevant_rules', 'merged_object_aliases']
        .some(key => prepared.telemetry[key] > 0);
}

function createBackend(prepared, native, options = {}) {
    let activeNative = native || null;
    // If the original native solver proves the sole reduction redundant, keep
    // its existing validated path and avoid canonical projection/replay work.
    let projected = prepared.telemetry.enabled && !options.originalNative;
    prepared.telemetry.nativePassthrough = !!options.originalNative;
    function run(method, board, options) {
        const started = performance.now();
        const input = projected ? prepared.project(board) : board;
        if (projected) prepared.activateSolver();
        else prepared.activateOriginal();
        const model = projected ? prepared.model : prepared.originalModel;
        let result = activeNative ? activeNative[method](input, options)
            : MISCore[method](model, input, options);
        if (result.status === 'solved' && projected) {
            prepared.telemetry.replayChecks++;
            let valid = activeNative && activeNative.validateOriginalSolution
                ? activeNative.validateOriginalSolution(board, result.solution) : null;
            if (valid === null || (valid && options.verifyOriginalJS !== false)) {
                prepared.activateOriginal();
                valid = MISCore.validateSolution(prepared.originalModel, board, result.solution);
            }
            if (!valid) {
                prepared.telemetry.replayRejected++;
                prepared.telemetry.enabled = false;
                prepared.telemetry.reason = 'original-game replay failed; using original rules';
                projected = false;
                activeNative = null;
                prepared.activateOriginal();
                result = MISCore[method](prepared.originalModel, board, options);
            }
        }
        result.ms = performance.now() - started;
        return result;
    }
    const backend = {
        solve(board, options) { return run('solve', board, options || {}); },
        assess(board, options) { return run('assess', board, options || {}); },
        simplify(board, options) {
            // Keep edits in original IDs, including distinctions folded by the
            // solver. Each removal/addition is assessed through the same map.
            prepared.activateOriginal();
            return MISCore.simplify(prepared.originalModel, board, Object.assign({}, options, {
                solve: (trial, limits) => backend.solve(trial, Object.assign({}, limits, { verifyOriginalJS: true })),
            }));
        },
    };
    return backend;
}

module.exports = { prepare, presetFacts, createBackend, hasRuleReductions, guidedPrograms, solutionBias, checkFeasibility, createCheckedGenerator };
