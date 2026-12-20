#!/usr/bin/env node
'use strict';

const assert = require('assert');

const { analyzeSource } = require('./ps_static_analysis');
const { loadPuzzleScript, stripHTMLTags } = require('./js_oracle/lib/puzzlescript_node_env');
const {
    buildMergeAliasMap,
    cosmeticRuleSourceLines: optimizerCosmeticRuleSourceLines,
    createSolverOptimizationHook,
    mergeabilityCandidatePairs,
    mergeMutationObjectNames,
} = require('./solver_static_opt');

let runtimeLoaded = false;
// Corpus games such as robot arm can enter non-terminating animation cycles.
// Harness drains need a hard cap so randomized/static checks fail or skip
// instead of hanging forever.
const MAX_AGAIN_DRAIN_STEPS = 10000;
const RUNTIME_INPUT_TOKENS = Object.freeze({
    U: 0,
    UP: 0,
    L: 1,
    LEFT: 1,
    D: 2,
    DOWN: 2,
    R: 3,
    RIGHT: 3,
    A: 4,
    ACTION: 4,
    UNDO: 'undo',
    RESTART: 'restart',
    TICK: 'tick',
});

const ANALYSIS_UNAVAILABLE_TESTS = new Map([
    ['by your side', { status: 'compile_error', diagnostic: 'Object "TARGET" included in multiple collision layers' }],
    ['test testing starting at level N', { status: 'compile_error', diagnostic: 'Object "TARGET" included in multiple collision layers' }],
    ['collapse simple', { status: 'compile_error', diagnostic: 'YouTube support' }],
    ['collapse long', { status: 'compile_error', diagnostic: 'YouTube support' }],
    ['damn I\'m huge', { status: 'compile_error', diagnostic: 'YouTube support' }],
    ['rule application hat test', { status: 'compile_error', diagnostic: 'Object "WALL" included in multiple collision layers' }],
    ['too many rigid bodies', { status: 'compile_error', diagnostic: 'Name "1" already in use' }],
    ['dang I\'m huge', { status: 'compile_error', diagnostic: 'YouTube support' }],
    ['Drop Swap', { status: 'compile_error', diagnostic: 'Name "P" already in use' }],
    ['Drop Swap 2', { status: 'compile_error', diagnostic: 'Name "P" already in use' }],
    ['Drop Swap 3', { status: 'compile_error', diagnostic: 'Name "P" already in use' }],
    ['a = b and b #393', { status: 'compile_error', diagnostic: 'Trying to create an aggregate object' }],
    ['gallery:cyber-lasso', { status: 'compile_error', diagnostic: 'ELECTRICFLOOR occurs multiple times' }],
    ['Putting Bicycle Helmets on Young Children', { status: 'compile_error', diagnostic: 'strap occurs multiple times' }],
    ['[testing for recording through level-changes A]  Level-Change test', { status: 'compile_error', diagnostic: 'unexpected sound token "un"' }],
    ['parser rigid in strange place highlighting test', { status: 'compile_error', diagnostic: 'malformed cell rule' }],
]);

const LATE_MOVEMENT_ERROR = 'Movements cannot appear in late rules.';
const RECOVERY_DIAGNOSTICS = [
    ['#1207 rejected late randomdir ', LATE_MOVEMENT_ERROR],
    ['semantic: history/late-direction-carryover:', LATE_MOVEMENT_ERROR],
    ['semantic: movement/late-multiword-restore:', LATE_MOVEMENT_ERROR],
    ['semantic: movement/late-partial-word-restore:', LATE_MOVEMENT_ERROR],
    ['semantic: movement/opposing-carried-input:', LATE_MOVEMENT_ERROR],
    ['#1179 rejected randomdir ', 'RANDOMDIR cannot be matched on the left-hand side; it can only appear on the right'],
    ['#1179 rejected random ', 'RANDOM cannot be matched on the left-hand side; it can only appear on the right'],
];

function parseArgs(argv) {
    const options = { filter: null, help: false };
    for (let index = 2; index < argv.length; index++) {
        const arg = argv[index];
        if (arg === '--help' || arg === '-h') {
            options.help = true;
        } else if (arg === '--intra-turn') {
            options.intraTurn = true;
        } else if (arg === '--progress') {
            options.progress = true;
        } else if (arg === '--filter') {
            assert.ok(index + 1 < argv.length, '--filter requires a value');
            options.filter = argv[++index];
        } else if (!arg.startsWith('-') && options.filter === null) {
            options.filter = arg;
        } else {
            throw new Error(`Unexpected argument: ${arg}`);
        }
    }
    return options;
}

function usage() {
    return [
        'Usage: node src/tests/run_static_analysis_runtime_contracts_node.js [--filter NAME] [--intra-turn] [--progress]',
        '',
        'Replays src/tests/resources/testdata.js and checks static-analysis runtime contracts.',
    ].join('\n');
}

function ensureRuntimeLoaded() {
    if (!runtimeLoaded) {
        loadPuzzleScript({ includeTests: true, messageSink: [] });
        runtimeLoaded = true;
    }
}

function loadRuntimeContractFixtures(filter = null) {
    ensureRuntimeLoaded();
    assert.ok(Array.isArray(global.testdata), 'global.testdata should be loaded');
    return global.testdata
        .filter(entry => testMatchesFilter(entry[0], filter))
        .map(entry => {
            const dataarray = entry[1];
            return {
                testName: entry[0],
                source: dataarray[0],
                inputs: dataarray[1],
                expectedSerializedLevel: dataarray[2],
                targetLevel: dataarray[3] === undefined ? 0 : dataarray[3],
                randomSeed: dataarray[4] === undefined ? null : dataarray[4],
                expectedSounds: dataarray[5] === undefined ? null : dataarray[5],
            };
        });
}

function resetParserErrors() {
    if (typeof resetParserErrorState === 'function') {
        resetParserErrorState();
    } else {
        errorStrings = [];
        errorCount = 0;
    }
}

function diagnosticText(errors) {
    return (errors || []).map(stripHTMLTags).join('\n');
}

function drainAgain(context) {
    let stepCount = 0;
    while (againing) {
        stepCount++;
        if (stepCount > MAX_AGAIN_DRAIN_STEPS) {
            throw new Error(`${context}: exceeded ${MAX_AGAIN_DRAIN_STEPS} again-drain steps`);
        }
        againing = false;
        processInput(-1);
    }
    return stepCount;
}

function expectedAnalysisUnavailable(report, testName, sourcePath) {
    if (report.status === 'ok') return null;

    // Recovery replays intentionally exercise illegal LHS or late movement.
    // Accept only their one expected diagnostic. Still replay the inputs and
    // check the final level and sounds using the engine's recovered rules.
    const recovery = RECOVERY_DIAGNOSTICS.find(([prefix]) => testName.startsWith(prefix));
    if (recovery && report.status === 'compile_error' && report.errors.length === 1
        && diagnosticText(report.errors).endsWith(recovery[1])) {
        return `compile_error: ${recovery[1]}`;
    }
    const expected = ANALYSIS_UNAVAILABLE_TESTS.get(testName);
    if (!expected) {
        throw new Error(`${sourcePath}: static analysis status ${report.status}`);
    }
    if (report.status !== expected.status) {
        throw new Error(`${sourcePath}: static analysis status ${report.status}, expected ${expected.status}`);
    }
    const diagnostics = diagnosticText(report.errors);
    if (!diagnostics.includes(expected.diagnostic)) {
        throw new Error(`${sourcePath}: static analysis diagnostic changed; expected ${JSON.stringify(expected.diagnostic)}`);
    }
    return `${report.status}: ${expected.diagnostic}`;
}

function emptyStaticContract(unavailableReason) {
    return {
        objectNames: [],
        staticLayerIds: [],
        inertLayerIds: [],
        constantQuantityObjectNames: [],
        quantityContracts: [],
        groupQuantityContracts: [],
        cardinalityContracts: [],
        linearCountInvariants: [],
        temporaryObjectNames: [],
        neverAppearsObjectNames: [],
        perLevelObjectUniverseByLevel: new Map(),
        cosmeticObjectNames: [],
        cosmeticRuleSourceLines: [],
        optimizerCosmeticRuleSourceLines: [],
        inertCommandRuleSourceLines: [],
        mergeCandidatePairs: [],
        winflowFact: null,
        certifiedWakeMaskFacts: [],
        staticAnalysisReport: null,
        referencedObjectNames: [],
        actionUnnecessaryProved: false,
        actionUnnecessaryCandidate: false,
        tickNoopProved: false,
        noAgainProved: false,
        noRandomProved: false,
        unavailableReason,
    };
}

function perLevelObjectUniverseByLevel(report) {
    const byLevel = new Map();
    for (const fact of (report.facts && report.facts.per_level_object_universe) || []) {
        if (!fact || fact.status !== 'proved' || !fact.value) continue;
        if (!Number.isInteger(fact.value.level_index)) continue;
        byLevel.set(fact.value.level_index, (fact.value.unreachable_objects || []).slice());
    }
    return byLevel;
}

function linearCountInvariantContracts(report) {
    const contracts = [];
    for (const fact of (report.facts && report.facts.linear_count_invariants) || []) {
        if (!fact || fact.status !== 'proved' || !fact.value) continue;
        const terms = (fact.value.terms || [])
            .filter(term => term && typeof term.object === 'string' && Number.isInteger(term.coefficient))
            .map(term => ({ object: term.object, coefficient: term.coefficient }));
        if (terms.length === 0) continue;
        contracts.push({
            id: fact.id || `linear_count_invariant_${contracts.length}`,
            objects: (fact.value.objects || (fact.subjects && fact.subjects.objects) || terms.map(term => term.object)).slice(),
            terms,
        });
    }
    return contracts;
}

// Legend OR properties whose summed member count never rises or never falls.
function groupQuantityContracts(report) {
    return (((report.ps_tagged || {}).properties) || [])
        .filter(property => property.kind === 'property' && property.tags && property.tags.quantity)
        .map(property => ({
            id: `property ${property.name}`,
            name: property.name,
            objects: property.members.slice(),
            neverIncreases: property.tags.quantity.never_increases === true,
            neverDecreases: property.tags.quantity.never_decreases === true,
        }))
        .filter(contract => contract.neverIncreases || contract.neverDecreases);
}

// Objects and OR properties with a global lower or upper cardinality bound.
function cardinalityContracts(report) {
    const tagged = report.ps_tagged || {};
    const subjects = (tagged.objects || [])
        .map(object => ({ kind: 'object', name: object.name, objects: [object.name], tags: object.tags }))
        .concat((tagged.properties || [])
            .filter(property => property.kind === 'property')
            .map(property => ({ kind: 'property', name: property.name, objects: property.members.slice(), tags: property.tags })));
    return subjects
        .filter(subject => subject.tags?.quantity?.at_most_one || subject.tags?.quantity?.at_least_one)
        .map(subject => ({
            kind: subject.kind,
            name: subject.name,
            objects: subject.objects,
            exactlyOne: subject.tags.quantity.exactly_one === true,
            exactlyZero: subject.tags.quantity.exactly_zero === true,
            atMostOne: subject.tags.quantity.at_most_one === true,
            atLeastOne: subject.tags.quantity.at_least_one === true,
        }));
}

function addRuleTagObjects(rule, out) {
    if (!rule || !rule.tags) return;
    for (const key of [
        'objects_required',
        'objects_matched',
        'object_absences_matched',
        'objects_written',
        'objects_erased',
    ]) {
        for (const objectName of rule.tags[key] || []) {
            out.add(objectName);
        }
    }
}

function ruleReferencedObjectNames(psTagged) {
    const out = new Set();
    for (const section of (psTagged && psTagged.rule_sections) || []) {
        for (const group of section.groups || []) {
            for (const rule of group.rules || []) {
                addRuleTagObjects(rule, out);
            }
        }
    }
    return Array.from(out).sort((left, right) =>
        left.localeCompare(right, undefined, { numeric: true })
    );
}

function movementKeyObjectName(key) {
    const text = String(key);
    const separator = text.lastIndexOf(':');
    return separator === -1 ? text : text.slice(0, separator);
}

function movementTouchedObjectSet(rule) {
    const out = new Set();
    const tags = (rule && rule.tags) || {};
    for (const key of tags.movements_written || []) {
        out.add(movementKeyObjectName(key));
    }
    for (const key of tags.movements_removed || []) {
        out.add(movementKeyObjectName(key));
    }
    return out;
}

function isCosmeticRuleContractEligible(rule, cosmeticObjects) {
    const mutatedObjects = new Set([
        ...((rule && rule.tags && rule.tags.objects_written) || []),
        ...((rule && rule.tags && rule.tags.objects_erased) || []),
    ]);
    const mutatesOnlyCosmeticObjects = mutatedObjects.size > 0
        && [...mutatedObjects].every(objectName => cosmeticObjects.has(objectName));
    const movementOnlyTouchesMutatedObjects = [...movementTouchedObjectSet(rule || { tags: {} })]
        .every(objectName => mutatedObjects.has(objectName));
    return rule
        && rule.tags
        && rule.tags.cosmetic === true
        && rule.tags.object_mutating === true
        && rule.random_rule !== true
        && mutatesOnlyCosmeticObjects
        && movementOnlyTouchesMutatedObjects
        && (!rule.summary || (
            rule.summary.semantic_commands.length === 0
            && rule.summary.rhs_random_objects.length === 0
        ));
}

function ruleReadObjectSet(rule) {
    const out = new Set();
    const tags = (rule && rule.tags) || {};
    for (const objectName of tags.objects_required || []) out.add(objectName);
    for (const objectName of tags.objects_matched || []) out.add(objectName);
    for (const objectName of tags.object_absences_matched || []) out.add(objectName);
    for (const key of tags.movements_required || []) out.add(movementKeyObjectName(key));
    for (const key of tags.movements_matched || []) out.add(movementKeyObjectName(key));
    return out;
}

function ruleMutatedObjectSet(rule) {
    const out = new Set();
    const tags = (rule && rule.tags) || {};
    for (const objectName of tags.objects_written || []) out.add(objectName);
    for (const objectName of tags.objects_erased || []) out.add(objectName);
    for (const objectName of movementTouchedObjectSet(rule)) out.add(objectName);
    return out;
}

function cosmeticRuleSourceLines(psTagged) {
    const byLine = new Map();
    const allRules = [];
    const cosmeticObjects = new Set(((psTagged && psTagged.objects) || [])
        .filter(object => object.tags && object.tags.cosmetic === true)
        .map(object => object.name));
    for (const section of (psTagged && psTagged.rule_sections) || []) {
        for (const group of section.groups || []) {
            for (const rule of group.rules || []) {
                allRules.push(rule);
                if (!Number.isFinite(rule && rule.source_line)) continue;
                if (!byLine.has(rule.source_line)) {
                    byLine.set(rule.source_line, { total: 0, eligible: 0, mutatedObjects: new Set() });
                }
                const entry = byLine.get(rule.source_line);
                entry.total++;
                if (isCosmeticRuleContractEligible(rule, cosmeticObjects)) {
                    entry.eligible++;
                    for (const objectName of ruleMutatedObjectSet(rule)) {
                        if (cosmeticObjects.has(objectName)) entry.mutatedObjects.add(objectName);
                    }
                }
            }
        }
    }
    const candidateLines = new Set(Array.from(byLine.entries())
        .filter(([_line, entry]) => entry.total > 0 && entry.total === entry.eligible)
        .map(([line]) => line));
    let changed = true;
    while (changed) {
        changed = false;
        for (const rule of allRules) {
            if (candidateLines.has(rule && rule.source_line)) continue;
            const readObjects = ruleReadObjectSet(rule);
            const mutatedObjectsByKeptRule = ruleMutatedObjectSet(rule);
            if (readObjects.size === 0 && mutatedObjectsByKeptRule.size === 0) continue;
            for (const line of Array.from(candidateLines)) {
                const mutatedObjects = byLine.get(line).mutatedObjects;
                if ([...readObjects].some(objectName => mutatedObjects.has(objectName))
                    || [...mutatedObjectsByKeptRule].some(objectName => mutatedObjects.has(objectName))) {
                    candidateLines.delete(line);
                    changed = true;
                }
            }
        }
    }
    return Array.from(candidateLines)
        .sort((left, right) => left - right);
}

function isSfxCommand(command) {
    return /^sfx\d+$/.test(String(command));
}

function isInertCommandRuleContractEligible(rule) {
    const commandNames = ((rule && rule.commands) || []).map(command => command[0]);
    return rule
        && rule.tags
        && rule.tags.inert_command_only === true
        && rule.random_rule !== true
        && commandNames.length > 0
        && commandNames.every(isSfxCommand);
}

function inertCommandRuleSourceLines(psTagged) {
    const byLine = new Map();
    for (const section of (psTagged && psTagged.rule_sections) || []) {
        for (const group of section.groups || []) {
            for (const rule of group.rules || []) {
                if (!Number.isFinite(rule && rule.source_line)) continue;
                if (!byLine.has(rule.source_line)) {
                    byLine.set(rule.source_line, { total: 0, eligible: 0 });
                }
                const entry = byLine.get(rule.source_line);
                entry.total++;
                if (isInertCommandRuleContractEligible(rule)) entry.eligible++;
            }
        }
    }
    return Array.from(byLine.entries())
        .filter(([_line, entry]) => entry.total > 0 && entry.total === entry.eligible)
        .map(([line]) => line)
        .sort((left, right) => left - right);
}

function staticContractForSource(source, testName, options = {}) {
    const sourcePath = `testdata:${testName}`;
    const report = options.report || analyzeSource(source, {
        sourcePath,
        familyFilter: options.allFacts ? undefined : [
            'count_layer_invariants', 'linear_count_invariants', 'weighted_count_invariants',
            'modular_count_invariants', 'regional_count_invariants', 'transient_boundary',
            'movement_action', 'per_level_object_universe', 'level_invariants', 'mergeability',
            'winflow', 'certified_wake_masks',
        ],
    });
    const unavailableReason = expectedAnalysisUnavailable(report, testName, sourcePath);
    if (unavailableReason) {
        return emptyStaticContract(unavailableReason);
    }

    const objects = ((report.ps_tagged && report.ps_tagged.objects) || []);
    const layers = ((report.ps_tagged && report.ps_tagged.collision_layers) || []);
    const gameTags = (report.ps_tagged && report.ps_tagged.game && report.ps_tagged.game.tags) || {};
    const movementFacts = (report.facts && report.facts.movement_action) || [];
    const winflowFact = ((report.facts && report.facts.winflow) || [])
        .find(fact => fact && fact.id === 'winflow' && fact.status === 'proved') || null;
    const certifiedWakeMaskFacts = ((report.facts && report.facts.certified_wake_masks) || [])
        .filter(fact => fact && fact.status === 'proved');
    const referencedObjectNames = ruleReferencedObjectNames(report.ps_tagged);
    const contractCosmeticRuleLines = cosmeticRuleSourceLines(report.ps_tagged);
    const optimizerCosmeticRuleLines = Array.from(optimizerCosmeticRuleSourceLines(report))
        .sort((left, right) => left - right);
    const quantityContracts = objects
        .filter(object => object.tags && object.tags.quantity)
        .map(object => ({
            objectName: object.name,
            neverIncreases: object.tags.quantity.never_increases === true,
            neverDecreases: object.tags.quantity.never_decreases === true,
        }))
        .filter(contract => contract.neverIncreases || contract.neverDecreases);
    return {
        objectNames: objects
            .filter(object => object.tags && object.tags.static === true)
            .map(object => object.name),
        staticLayerIds: layers
            .filter(layer => layer.tags && layer.tags.static === true)
            .map(layer => layer.id),
        inertLayerIds: layers
            .filter(layer => layer.tags && layer.tags.inert === true)
            .map(layer => layer.id),
        constantQuantityObjectNames: quantityContracts
            .filter(contract => contract.neverIncreases && contract.neverDecreases)
            .map(contract => contract.objectName),
        quantityContracts,
        groupQuantityContracts: groupQuantityContracts(report),
        cardinalityContracts: cardinalityContracts(report),
        linearCountInvariants: linearCountInvariantContracts(report),
        temporaryObjectNames: objects
            .filter(object => object.tags && object.tags.temporary === true)
            .map(object => object.name),
        neverAppearsObjectNames: objects
            .filter(object => object.tags && object.tags.present_in_no_levels === true && object.tags.may_be_created === false)
            .map(object => object.name),
        perLevelObjectUniverseByLevel: perLevelObjectUniverseByLevel(report),
        cosmeticObjectNames: objects
            .filter(object => object.tags && object.tags.cosmetic === true)
            .map(object => object.name),
        cosmeticRuleSourceLines: contractCosmeticRuleLines,
        optimizerCosmeticRuleSourceLines: optimizerCosmeticRuleLines,
        inertCommandRuleSourceLines: inertCommandRuleSourceLines(report.ps_tagged),
        mergeCandidatePairs: mergeabilityCandidatePairs(report),
        winflowFact,
        certifiedWakeMaskFacts,
        staticAnalysisReport: report,
        referencedObjectNames,
        actionUnnecessaryProved: movementFacts.some(fact => fact.id === 'action_unnecessary' && fact.status === 'proved'),
        actionUnnecessaryCandidate: movementFacts.some(fact => fact.id === 'action_unnecessary' && fact.status === 'candidate'),
        tickNoopProved: gameTags.has_autonomous_tick_rules !== true,
        noAgainProved: gameTags.has_again !== true,
        noRandomProved: gameTags.has_random !== true,
        unavailableReason: null,
    };
}

function engineObjectName(displayName) {
    const target = String(displayName).toLowerCase();
    const match = Object.keys(state.objects || {}).find(name =>
        name === target
        || (state.original_case_names && state.original_case_names[name] === displayName)
    );
    if (!match) {
        const available = Object.keys(state.objects || {}).sort().join(', ');
        throw new Error(`runtime object not found for static analyser object ${JSON.stringify(displayName)}; available: ${available}`);
    }
    return match;
}

function canSnapshotBoard() {
    return level && Number.isInteger(level.n_tiles);
}

function boardIdentity() {
    if (!canSnapshotBoard()) {
        return {
            available: false,
            textMode: Boolean(textMode),
            titleScreen: Boolean(titleScreen),
        };
    }
    return {
        available: true,
        curlevel: typeof curlevel === 'number' ? curlevel : null,
        curlevelTarget: typeof curlevelTarget === 'number' ? curlevelTarget : null,
        width: level.width,
        height: level.height,
        nTiles: level.n_tiles,
        textMode: Boolean(textMode),
        titleScreen: Boolean(titleScreen),
    };
}

function sameBoardIdentity(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
}

function objectOccupancySnapshot(displayName) {
    if (!canSnapshotBoard()) {
        throw new Error(`cannot snapshot ${displayName}: no active board level`);
    }
    const runtimeName = engineObjectName(displayName);
    const object = state.objects[runtimeName];
    const cells = [];
    for (let cellIndex = 0; cellIndex < level.n_tiles; cellIndex++) {
        cells.push(level.getCell(cellIndex).get(object.id) ? 1 : 0);
    }
    return cells;
}

function snapshotStaticObjects(objectNames) {
    const snapshots = new Map();
    if (!canSnapshotBoard()) return snapshots;
    for (const objectName of objectNames) {
        snapshots.set(objectName, objectOccupancySnapshot(objectName));
    }
    return snapshots;
}

function layerOccupancySnapshot(layerId) {
    if (!canSnapshotBoard()) {
        throw new Error(`cannot snapshot layer ${layerId}: no active board level`);
    }
    const objectNames = Array.from(state.collisionLayers[layerId] || []);
    const snapshots = [];
    for (let cellIndex = 0; cellIndex < level.n_tiles; cellIndex++) {
        const cell = level.getCell(cellIndex);
        snapshots.push(objectNames
            .filter(objectName => cell.get(state.objects[objectName].id))
            .sort()
            .join('|'));
    }
    return snapshots;
}

function snapshotLayers(layerIds) {
    const snapshots = new Map();
    if (!canSnapshotBoard()) return snapshots;
    for (const layerId of layerIds) {
        snapshots.set(layerId, layerOccupancySnapshot(layerId));
    }
    return snapshots;
}

function objectCountSnapshot(displayName) {
    return objectOccupancySnapshot(displayName).reduce((sum, present) => sum + present, 0);
}

function snapshotObjectCounts(objectNames) {
    const snapshots = new Map();
    if (!canSnapshotBoard()) return snapshots;
    for (const objectName of objectNames) {
        snapshots.set(objectName, objectCountSnapshot(objectName));
    }
    return snapshots;
}

function linearCountInvariantValue(contract) {
    return (contract.terms || []).reduce((sum, term) =>
        sum + term.coefficient * objectCountSnapshot(term.object),
    0);
}

function snapshotLinearCountInvariants(contracts) {
    const snapshots = new Map();
    if (!canSnapshotBoard()) return snapshots;
    for (const contract of contracts) {
        snapshots.set(contract.id, linearCountInvariantValue(contract));
    }
    return snapshots;
}

function firstLinearCountInvariantDifference(beforeValues, contracts) {
    for (const contract of contracts) {
        const before = beforeValues.get(contract.id);
        if (before === undefined) continue;
        const after = linearCountInvariantValue(contract);
        if (after !== before) {
            return {
                id: contract.id,
                objects: contract.objects,
                terms: contract.terms,
                before,
                after,
            };
        }
    }
    return null;
}

function structuralObjectNames() {
    const names = new Set(['player']);
    if (!state || !state.objects) return names;
    if (state.objects.background) names.add('background');
    if (Number.isInteger(state.backgroundid) && state.idDict && state.idDict[state.backgroundid]) {
        names.add(state.idDict[state.backgroundid]);
    }
    if (Number.isInteger(state.backgroundlayer) && Array.isArray(state.collisionLayers)) {
        for (const name of state.collisionLayers[state.backgroundlayer] || []) {
            names.add(name);
        }
    }
    return names;
}

function isRuleObjectNameToken(name) {
    return typeof name === 'string' && name !== '' && name !== '...' && name !== 'random';
}

function addConcreteObjectNames(name, out, seen = new Set()) {
    if (!isRuleObjectNameToken(name) || seen.has(name)) return;
    seen.add(name);
    if (state.objects && state.objects[name]) {
        out.add(name);
        return;
    }
    if (state.synonymsDict && Object.prototype.hasOwnProperty.call(state.synonymsDict, name)) {
        addConcreteObjectNames(state.synonymsDict[name], out, seen);
    }
    if (state.propertiesDict && Object.prototype.hasOwnProperty.call(state.propertiesDict, name)) {
        for (const member of state.propertiesDict[name]) {
            addConcreteObjectNames(member, out, seen);
        }
    }
    if (state.aggregatesDict && Object.prototype.hasOwnProperty.call(state.aggregatesDict, name)) {
        for (const member of state.aggregatesDict[name]) {
            addConcreteObjectNames(member, out, seen);
        }
    }
}

function collectRuleReferencedObjectNames(rules, out) {
    if (!Array.isArray(rules)) return;
    for (const rule of rules) {
        for (const side of ['lhs', 'rhs']) {
            const rows = rule && rule[side];
            if (!Array.isArray(rows)) continue;
            for (const row of rows) {
                for (const cell of row) {
                    if (!Array.isArray(cell)) continue;
                    for (let index = 1; index < cell.length; index += 2) {
                        addConcreteObjectNames(cell[index], out);
                    }
                }
            }
        }
    }
}

function referencedObjectNames() {
    const out = new Set();
    collectRuleReferencedObjectNames(state.rules, out);
    collectRuleReferencedObjectNames(state.lateRules, out);
    for (const sound of state.sounds || []) {
        if (Array.isArray(sound) && Array.isArray(sound[0]) && typeof sound[0][0] === 'string') {
            addConcreteObjectNames(sound[0][0], out);
        }
    }
    return out;
}

function addRuntimeObjectName(displayName, out) {
    try {
        out.add(engineObjectName(displayName));
    } catch (_error) {
        // Static references can include names unavailable after a compile error path.
    }
}

function projectableCosmeticObjectNames(objectNames, staticReferencedObjectNames = []) {
    const structural = structuralObjectNames();
    const referenced = referencedObjectNames();
    for (const objectName of staticReferencedObjectNames) {
        addRuntimeObjectName(objectName, referenced);
    }
    const initial = objectNames.filter(objectName => {
        const runtimeName = engineObjectName(objectName);
        return !structural.has(runtimeName) && !referenced.has(runtimeName);
    });
    const projectableRuntimeNames = new Set(initial.map(objectName => engineObjectName(objectName)));
    return initial.filter(objectName => {
        const runtimeName = engineObjectName(objectName);
        const object = state.objects[runtimeName];
        const layerObjects = (object && state.collisionLayers && state.collisionLayers[object.layer]) || [];
        return layerObjects.every(layerObjectName => projectableRuntimeNames.has(layerObjectName));
    });
}

function cosmeticRuleProjectionObjectNames(objectNames) {
    return objectNames.filter(objectName => {
        engineObjectName(objectName);
        return true;
    });
}

function objectMaskForNames(objectNames) {
    const mask = new BitVec(STRIDE_OBJ);
    for (const objectName of objectNames) {
        const runtimeName = engineObjectName(objectName);
        mask.ibitset(state.objects[runtimeName].id);
    }
    return mask;
}

function movementMaskForObjectLayers(objectNames) {
    const mask = new BitVec(STRIDE_MOV);
    const layerIds = new Set();
    for (const objectName of objectNames) {
        const runtimeName = engineObjectName(objectName);
        layerIds.add(state.objects[runtimeName].layer);
    }
    for (const layerId of layerIds) {
        mask.ishiftor(0x1f, 5 * layerId);
    }
    return mask;
}

function clearMovementMaskFromRuntime(movementMask) {
    if (!level || !level.movements) return;
    for (let cellIndex = 0; cellIndex < level.n_tiles; cellIndex++) {
        const offset = cellIndex * STRIDE_MOV;
        for (let word = 0; word < STRIDE_MOV; word++) {
            level.movements[offset + word] &= ~movementMask.data[word];
        }
        if (state.rigid && Array.isArray(level.rigidGroupIndexMask)) {
            level.rigidGroupIndexMask[cellIndex].iclear(movementMask);
            level.rigidMovementAppliedMask[cellIndex].iclear(movementMask);
        }
    }
}

function projectStoredLevelState(storedLevel, objectMask) {
    if (!storedLevel || !storedLevel.dat) return;
    if (storedLevel.diff === true) {
        let index = 0;
        while (index + 1 < storedLevel.dat.length) {
            const start = storedLevel.dat[index];
            const length = storedLevel.dat[index + 1];
            if (length === 0) break;
            for (let wordOffset = 0; wordOffset < length; wordOffset++) {
                const dataIndex = index + 2 + wordOffset;
                if (dataIndex >= storedLevel.dat.length) break;
                storedLevel.dat[dataIndex] &= ~objectMask.data[(start + wordOffset) % STRIDE_OBJ];
            }
            index += 2 + length;
        }
        return;
    }
    const wordCount = storedLevel.width * storedLevel.height * STRIDE_OBJ;
    for (let wordIndex = 0; wordIndex < wordCount && wordIndex < storedLevel.dat.length; wordIndex++) {
        storedLevel.dat[wordIndex] &= ~objectMask.data[wordIndex % STRIDE_OBJ];
    }
}

function cloneStoredLevelState(storedLevel) {
    if (!storedLevel || !storedLevel.dat) return storedLevel;
    return {
        ...storedLevel,
        dat: new Int32Array(storedLevel.dat),
        oldflickscreendat: Array.isArray(storedLevel.oldflickscreendat)
            ? storedLevel.oldflickscreendat.concat([])
            : [],
    };
}

function cloneStoredLevelStateArray(storedLevels) {
    return (storedLevels || []).map(cloneStoredLevelState);
}

function cloneCurlevelTarget(target) {
    return target && target.dat ? cloneStoredLevelState(target) : target;
}

function cloneRestartTarget(target) {
    return target && target.dat ? cloneStoredLevelState(target) : target;
}

function cloneScalarRuntimeFlags() {
    return {
        loadedLevelSeed,
        titleMode,
        titleSelection,
        titleSelected,
        quittingTitleScreen,
        quittingMessageScreen,
        runrulesonlevelstart_phase,
    };
}

function restoreScalarRuntimeFlags(flags) {
    loadedLevelSeed = flags.loadedLevelSeed;
    titleMode = flags.titleMode;
    titleSelection = flags.titleSelection;
    titleSelected = flags.titleSelected;
    quittingTitleScreen = flags.quittingTitleScreen;
    quittingMessageScreen = flags.quittingMessageScreen;
    runrulesonlevelstart_phase = flags.runrulesonlevelstart_phase;
}

function applyCosmeticProjection(objectNames, options = {}) {
    if (!canSnapshotBoard() || objectNames.length === 0) return;

    const objectMask = objectMaskForNames(objectNames);
    const movementMask = movementMaskForObjectLayers(objectNames);
    for (let cellIndex = 0; cellIndex < level.n_tiles; cellIndex++) {
        const cell = level.getCell(cellIndex);
        cell.iclear(objectMask);
        level.setCell(cellIndex, cell);
    }
    clearMovementMaskFromRuntime(movementMask);
    if (typeof state.calculateRowColMasks === 'function') {
        state.calculateRowColMasks(level);
    }
    if (level.solverZobristRecompute) {
        level.solverZobristRecompute();
    }

    if (options.stored) {
        projectStoredLevelState(restartTarget, objectMask);
        for (const backup of backups || []) {
            projectStoredLevelState(backup, objectMask);
        }
    }
}

function cosmeticProjectionSnapshot(objectNames) {
    const runtimeState = captureRuntimeProbeState();
    try {
        applyCosmeticProjection(objectNames);
        return {
            available: canSnapshotBoard(),
            curlevel: typeof curlevel === 'number' ? curlevel : null,
            curlevelTarget: typeof curlevelTarget === 'number' ? curlevelTarget : null,
            width: canSnapshotBoard() ? level.width : null,
            height: canSnapshotBoard() ? level.height : null,
            nTiles: canSnapshotBoard() ? level.n_tiles : null,
            winning: Boolean(winning),
            againing: Boolean(againing),
            serializedLevel: canSnapshotBoard() ? convertLevelToString() : null,
        };
    } finally {
        restoreRuntimeProbeState(runtimeState);
    }
}

function runProjectedReplayFinalProjection(testName, source, inputs, targetLevel, randomSeed, objectNames) {
    compileSimulationSource(`${testName}: cosmetic projected`, source, targetLevel, randomSeed);
    applyCosmeticProjection(objectNames, { stored: true });
    for (let inputIndex = 0; inputIndex < inputs.length; inputIndex++) {
        const inputToken = inputs[inputIndex];
        executeInputToken(inputToken);
        drainAgain(`${testName}: cosmetic projected input ${inputIndex} ${tokenLabel(inputToken)}`);
    }
    return cosmeticProjectionSnapshot(objectNames);
}

function suppressRulesFromGroups(ruleGroups, sourceLines) {
    if (!Array.isArray(ruleGroups)) return 0;
    const sourceLineSet = new Set(sourceLines);
    let removed = 0;
    for (const group of ruleGroups) {
        if (!Array.isArray(group)) continue;
        for (const rule of group) {
            if (!sourceLineSet.has(rule && rule.lineNumber)) continue;
            rule.tryApply = () => false;
            rule.findMatches = () => [];
            rule.applyAt = () => false;
            rule.queueCommands = () => {};
            rule.commands = [];
            rule.hasReplacements = false;
            removed++;
        }
    }
    return removed;
}

function suppressRulesBySourceLine(sourceLines) {
    return suppressRulesFromGroups(state.rules, sourceLines)
        + suppressRulesFromGroups(state.lateRules, sourceLines);
}

function suppressCosmeticRulesBySourceLine(sourceLines) {
    return suppressRulesBySourceLine(sourceLines);
}

function suppressInertCommandRulesBySourceLine(sourceLines) {
    return suppressRulesBySourceLine(sourceLines);
}

function runCosmeticRuleSuppressedReplayFinalProjection(testName, source, inputs, targetLevel, randomSeed, sourceLines, objectNames) {
    compileSimulationSource(`${testName}: cosmetic rules suppressed`, source, targetLevel, randomSeed);
    suppressCosmeticRulesBySourceLine(sourceLines);
    for (let inputIndex = 0; inputIndex < inputs.length; inputIndex++) {
        const inputToken = inputs[inputIndex];
        executeInputToken(inputToken);
        drainAgain(`${testName}: cosmetic rules suppressed input ${inputIndex} ${tokenLabel(inputToken)}`);
    }
    return cosmeticRuleProjectionSnapshot(objectNames);
}

function runCosmeticRuleOptimizedReplayFinalProjection(testName, source, inputs, targetLevel, randomSeed, staticAnalysisReport, objectNames) {
    const hook = createSolverOptimizationHook(staticAnalysisReport, {
        inert: false,
        cosmetic: false,
        cosmeticRules: true,
        merge: false,
    });
    compileSimulationSource(`${testName}: cosmetic rules optimized`, source, targetLevel, randomSeed, hook);
    const telemetry = (state && state.solverOptimizationTelemetry) || {};
    for (let inputIndex = 0; inputIndex < inputs.length; inputIndex++) {
        const inputToken = inputs[inputIndex];
        executeInputToken(inputToken);
        drainAgain(`${testName}: cosmetic rules optimized input ${inputIndex} ${tokenLabel(inputToken)}`);
    }
    return {
        projection: cosmeticRuleProjectionSnapshot(objectNames),
        telemetry,
    };
}

function runInertCommandSuppressedReplayFinalState(testName, source, inputs, targetLevel, randomSeed, sourceLines) {
    compileSimulationSource(`${testName}: inert command rules suppressed`, source, targetLevel, randomSeed);
    suppressInertCommandRulesBySourceLine(sourceLines);
    for (let inputIndex = 0; inputIndex < inputs.length; inputIndex++) {
        const inputToken = inputs[inputIndex];
        executeInputToken(inputToken);
        drainAgain(`${testName}: inert command rules suppressed input ${inputIndex} ${tokenLabel(inputToken)}`);
    }
    return solverCoreStateSnapshot();
}

function runMergeOptimizedReplayFinalProjection(testName, source, inputs, targetLevel, randomSeed, staticAnalysisReport, aliasMap) {
    const hook = createSolverOptimizationHook(staticAnalysisReport, { inert: false, cosmetic: false, merge: true });
    compileSimulationSource(`${testName}: merge optimized`, source, targetLevel, randomSeed, hook);
    for (let inputIndex = 0; inputIndex < inputs.length; inputIndex++) {
        const inputToken = inputs[inputIndex];
        executeInputToken(inputToken);
        drainAgain(`${testName}: merge optimized input ${inputIndex} ${tokenLabel(inputToken)}`);
    }
    return {
        snapshot: mergeCanonicalStateSnapshot(aliasMap),
        telemetry: (state && state.solverOptimizationTelemetry) || {},
    };
}

function firstSnapshotDifference(beforeSnapshots, objectNames) {
    for (const objectName of objectNames) {
        const before = beforeSnapshots.get(objectName) || [];
        const after = objectOccupancySnapshot(objectName);
        const length = Math.max(before.length, after.length);
        for (let cellIndex = 0; cellIndex < length; cellIndex++) {
            const beforeValue = before[cellIndex] || 0;
            const afterValue = after[cellIndex] || 0;
            if (beforeValue !== afterValue) {
                return {
                    objectName,
                    cellIndex,
                    before: beforeValue,
                    after: afterValue,
                };
            }
        }
    }
    return null;
}

function firstLayerSnapshotDifference(beforeSnapshots, layerIds) {
    for (const layerId of layerIds) {
        const before = beforeSnapshots.get(layerId) || [];
        const after = layerOccupancySnapshot(layerId);
        const length = Math.max(before.length, after.length);
        for (let cellIndex = 0; cellIndex < length; cellIndex++) {
            const beforeValue = before[cellIndex] || '';
            const afterValue = after[cellIndex] || '';
            if (beforeValue !== afterValue) {
                return {
                    layerId,
                    cellIndex,
                    before: beforeValue,
                    after: afterValue,
                };
            }
        }
    }
    return null;
}

function firstQuantityDifference(beforeCounts, quantityContracts) {
    for (const contract of quantityContracts) {
        const before = beforeCounts.get(contract.objectName) || 0;
        const after = objectCountSnapshot(contract.objectName);
        if (contract.neverIncreases && after > before) {
            return {
                objectName: contract.objectName,
                before,
                after,
                claim: 'quantity.never_increases',
            };
        }
        if (contract.neverDecreases && after < before) {
            return {
                objectName: contract.objectName,
                before,
                after,
                claim: 'quantity.never_decreases',
            };
        }
    }
    return null;
}

function objectSumSnapshot(objectNames) {
    return objectNames.reduce((sum, objectName) => sum + objectCountSnapshot(objectName), 0);
}

function snapshotGroupCounts(contracts) {
    const snapshots = new Map();
    if (!canSnapshotBoard()) return snapshots;
    for (const contract of contracts) snapshots.set(contract.id, objectSumSnapshot(contract.objects));
    return snapshots;
}

function firstGroupQuantityDifference(beforeCounts, contracts) {
    for (const contract of contracts) {
        const before = beforeCounts.get(contract.id);
        if (before === undefined) continue;
        const after = objectSumSnapshot(contract.objects);
        if (contract.neverIncreases && after > before) {
            return { name: contract.name, objects: contract.objects, before, after, claim: 'quantity.never_increases' };
        }
        if (contract.neverDecreases && after < before) {
            return { name: contract.name, objects: contract.objects, before, after, claim: 'quantity.never_decreases' };
        }
    }
    return null;
}

// Cardinality holds on every board of a level, so check it on any stable
// playable board, level starts included. Message and title screens have none.
function cardinalityBoardAvailable() {
    const identity = boardIdentity();
    return identity.available && !identity.textMode && !identity.titleScreen;
}

function firstCardinalityViolation(contracts) {
    if (!cardinalityBoardAvailable()) return null;
    for (const contract of contracts) {
        const count = objectSumSnapshot(contract.objects);
        const claim = contract.exactlyZero && count !== 0 ? 'quantity.exactly_zero'
            : contract.exactlyOne && count !== 1 ? 'quantity.exactly_one'
                : contract.atLeastOne && count < 1 ? 'quantity.at_least_one'
                    : contract.atMostOne !== false && count > 1 ? 'quantity.at_most_one' : null;
        if (claim) return Object.assign({ count, claim }, contract);
    }
    return null;
}

function cardinalityViolationError(testName, boundary, diff) {
    return new Error([
        `${testName}: cardinality claim violated`,
        `  ${boundary}`,
        `  claim: ${diff.kind}.${diff.claim}`,
        `  ${diff.kind}: ${diff.name}`,
        `  objects: ${JSON.stringify(diff.objects)}`,
        `  count: ${diff.count}`,
    ].join('\n'));
}

function firstTemporaryPresence(objectNames) {
    for (const objectName of objectNames) {
        const count = objectCountSnapshot(objectName);
        if (count !== 0) {
            return { objectName, count };
        }
    }
    return null;
}

function perLevelObjectUniverseNames(perLevelObjectUniverseByLevel) {
    const identity = boardIdentity();
    // End-of-game returns curlevel to zero but retains the previous board.
    // Messages likewise need not have a board matching their current index.
    if (!identity.available || identity.textMode || identity.titleScreen || !Number.isInteger(identity.curlevel)) return [];
    return perLevelObjectUniverseByLevel.get(identity.curlevel) || [];
}

function firstPerLevelObjectUniversePresence(perLevelObjectUniverseByLevel) {
    const identity = boardIdentity();
    const diff = firstTemporaryPresence(perLevelObjectUniverseNames(perLevelObjectUniverseByLevel));
    if (!diff) return null;
    return Object.assign({ level: identity.curlevel }, diff);
}

function quantityClaimCount(quantityContracts) {
    let count = 0;
    for (const contract of quantityContracts) {
        if (contract.neverIncreases) count++;
        if (contract.neverDecreases) count++;
    }
    return count;
}

function quantityObjectNames(quantityContracts) {
    return quantityContracts.map(contract => contract.objectName);
}

function bitVecArraySnapshot(items) {
    return Array.from(items || [], item => {
        if (item && item.data) {
            return Array.from(item.data);
        }
        return item;
    });
}

function solverVisibleStateSnapshot() {
    // These noop facts are solver-state claims, not UI-message cleanup claims.
    return {
        board: boardIdentity(),
        curlevel: typeof curlevel === 'number' ? curlevel : null,
        curlevelTarget: curlevelTarget === null ? null : JSON.stringify(curlevelTarget),
        winning: Boolean(winning),
        againing: Boolean(againing),
        textMode: Boolean(textMode),
        titleScreen: Boolean(titleScreen),
        objects: Array.from(level.objects || []),
        movements: Array.from(level.movements || []),
        rigidGroupIndexMask: bitVecArraySnapshot(level.rigidGroupIndexMask),
        rigidMovementAppliedMask: bitVecArraySnapshot(level.rigidMovementAppliedMask),
    };
}

function projectedSolverVisibleStateSnapshot(objectNames) {
    if (!Array.isArray(objectNames) || objectNames.length === 0) {
        return solverVisibleStateSnapshot();
    }
    const runtimeState = captureRuntimeProbeState();
    try {
        applyCosmeticProjection(objectNames);
        return solverVisibleStateSnapshot();
    } finally {
        restoreRuntimeProbeState(runtimeState);
    }
}

function solverCoreBoardIdentity() {
    const identity = boardIdentity();
    return {
        available: identity.available,
        curlevel: identity.curlevel,
        curlevelTarget: identity.curlevelTarget,
        width: identity.width,
        height: identity.height,
        nTiles: identity.nTiles,
    };
}

function solverCoreStateSnapshot() {
    return {
        board: solverCoreBoardIdentity(),
        curlevel: typeof curlevel === 'number' ? curlevel : null,
        curlevelTarget: curlevelTarget === null ? null : JSON.stringify(curlevelTarget),
        winning: Boolean(winning),
        againing: Boolean(againing),
        objects: canSnapshotBoard() ? Array.from(level.objects || []) : [],
        movements: canSnapshotBoard() ? Array.from(level.movements || []) : [],
        rigidGroupIndexMask: canSnapshotBoard() ? bitVecArraySnapshot(level.rigidGroupIndexMask) : [],
        rigidMovementAppliedMask: canSnapshotBoard() ? bitVecArraySnapshot(level.rigidMovementAppliedMask) : [],
    };
}

function evaluateWincondition(wincondition) {
    const filter1 = wincondition[1];
    const filter2 = wincondition[2];
    const aggregate1 = wincondition[4];
    const aggregate2 = wincondition[5];
    const matchesFirst = aggregate1
        ? cell => filter1.bitsSetInArray(cell)
        : cell => !filter1.bitsClearInArray(cell);
    const matchesSecond = aggregate2
        ? cell => filter2.bitsSetInArray(cell)
        : cell => !filter2.bitsClearInArray(cell);

    switch (wincondition[0]) {
        case -1:
            for (let cellIndex = 0; cellIndex < level.n_tiles; cellIndex++) {
                const cell = level.getCell(cellIndex);
                if (matchesFirst(cell.data) && matchesSecond(cell.data)) return false;
            }
            return true;
        case 0:
            for (let cellIndex = 0; cellIndex < level.n_tiles; cellIndex++) {
                const cell = level.getCell(cellIndex);
                if (matchesFirst(cell.data) && matchesSecond(cell.data)) return true;
            }
            return false;
        case 1:
            for (let cellIndex = 0; cellIndex < level.n_tiles; cellIndex++) {
                const cell = level.getCell(cellIndex);
                if (matchesFirst(cell.data) && !matchesSecond(cell.data)) return false;
            }
            return true;
        default:
            throw new Error(`unknown wincondition quantifier ${JSON.stringify(wincondition[0])}`);
    }
}

function winconditionTruthSnapshot() {
    if (!canSnapshotBoard() || !state || !Array.isArray(state.winconditions)) return [];
    return state.winconditions.map(evaluateWincondition);
}

// Check the original runtime board, including starts, reloads and transitions.
// The tagged board is only the source of the claims being tested.
function levelInvariantChecker(report, testName) {
    const byLevel = new Map();
    const properties = new Map((report?.ps_tagged?.properties || [])
        .filter(p => p.kind === 'property').map(p => [p.name, p.members]));
    for (const fact of report?.facts?.level_invariants || []) {
        if (fact.status === 'proved') byLevel.set(fact.value.level_index, fact.value);
    }
    return function check(boundary) {
        if (!cardinalityBoardAvailable()) return 0;
        const claims = byLevel.get(curlevel);
        if (!claims) return 0;
        let checks = 0;
        function verify(key, condition, detail) {
            checks++;
            if (!condition) throw new Error(`${testName}: level invariant violated: ${key} on level ${curlevel} at ${boundary}, ${detail}`);
        }
        for (const q of claims.quantity) {
            const actual = objectSumSnapshot(properties.get(q.name) || [q.name]);
            if (q.min_count !== undefined) verify('min_count', actual >= q.min_count, `${q.name} ${actual} < ${q.min_count}`);
            if (q.max_count !== undefined) verify('max_count', actual <= q.max_count, `${q.name} ${actual} > ${q.max_count}`);
        }
        for (const clause of claims.constant_win_truth) {
            const wc = state.winconditions[Number(clause.id.slice(4))];
            verify('constant_win_truth', evaluateWincondition(wc) === clause.value, clause.id);
            if (clause.vacuous_all) {
                // NO subject (without a target) must hold, even if ALL would
                // also be satisfied by a nonempty subject on its target.
                const noSubject = Array.from({ length: level.n_tiles }, (_, i) => i).every(i => {
                    const bits = level.getCell(i).data;
                    return wc[4] ? !wc[1].bitsSetInArray(bits) : wc[1].bitsClearInArray(bits);
                });
                verify('vacuous_all', wc[0] === 1 && noSubject, clause.id);
            }
        }
        return checks;
    };
}

function emptyCountInvariantChecks() {
    return { weightedCountInvariantChecks: 0, modularCountInvariantChecks: 0, regionalCountInvariantChecks: 0 };
}

// Flood the runtime board independently. Verify each component label, allowing
// any numbering of the connected regions, before using it as a vector index.
function checkComponentMap(value, occupancy, fail) {
    const labels = value.component_by_cell;
    const barriers = value.barriers.map(occupancy);
    if (labels.length !== level.n_tiles) fail('wrong number of component labels');
    const visited = new Uint8Array(level.n_tiles);
    const regions = new Set();
    for (let i = 0; i < level.n_tiles; i++) {
        const blocked = barriers.some(cells => cells[i]);
        if (blocked !== (labels[i] === -1)) fail(`barrier mismatch at cell ${i}`);
        if (blocked || visited[i]) continue;
        const id = labels[i];
        if (!Number.isInteger(id) || id < 0 || id >= value.component_count || regions.has(id)) {
            fail(`invalid or disconnected component ${id} at cell ${i}`);
        }
        regions.add(id);
        const stack = [i];
        visited[i] = 1;
        function visit(next) {
            if (visited[next] || barriers.some(cells => cells[next])) return;
            if (labels[next] !== id) fail(`split component at cell ${next}`);
            visited[next] = 1;
            stack.push(next);
        }
        while (stack.length) {
            const cell = stack.pop();
            if (cell >= level.height) visit(cell - level.height);
            if (cell + level.height < level.n_tiles) visit(cell + level.height);
            if (cell % level.height > 0) visit(cell - 1);
            if (cell % level.height + 1 < level.height) visit(cell + 1);
        }
    }
    if (regions.size !== value.component_count) fail('wrong number of components');
}

function regionalCountSnapshot(fact, occupancy, fail) {
    const value = fact.value;
    const rows = value.invariant === 'row_count_preserved';
    const columns = value.invariant === 'column_count_preserved';
    if (!rows && !columns) {
        if (value.invariant !== 'component_count_preserved') fail('unknown regional count invariant');
        checkComponentMap(value, occupancy, fail);
    }
    const counts = Array(rows ? level.height : columns ? level.width : value.component_count).fill(0);
    for (const name of fact.subjects.objects) {
        const cells = occupancy(name);
        for (let i = 0; i < cells.length; i++) {
            if (!cells[i]) continue;
            const region = rows ? i % level.height : columns ? Math.floor(i / level.height) : value.component_by_cell[i];
            if (region === -1) fail(`${name} on barrier at cell ${i}`);
            counts[region]++;
        }
    }
    return counts;
}

// Compare with authored values on every stable board, including after
// restores. A snapshot of the previous turn would miss a bad starting value.
function countInvariantChecker(report, testName, checks) {
    const byLevel = new Map();
    for (const kind of ['weighted', 'modular', 'regional']) {
        for (const fact of report?.facts?.[`${kind}_count_invariants`] || []) {
            if (fact.status !== 'proved') continue;
            for (const expected of fact.value.levels) {
                if (!byLevel.has(expected.level_index)) byLevel.set(expected.level_index, []);
                byLevel.get(expected.level_index).push({ kind, fact, expected });
            }
        }
    }
    return function check(boundary) {
        if (!cardinalityBoardAvailable() || !byLevel.has(curlevel)) return;
        const snapshots = new Map();
        function occupancy(name) {
            if (!snapshots.has(name)) snapshots.set(name, objectOccupancySnapshot(name));
            return snapshots.get(name);
        }
        const totals = new Map();
        for (const { kind, fact, expected } of byLevel.get(curlevel)) {
            const fail = detail => {
                throw new Error(`${testName}: ${kind} count invariant violated: ${fact.id} on level ${curlevel} at ${boundary}, ${detail}`);
            };
            checks[`${kind}CountInvariantChecks`]++;
            if (kind === 'regional') {
                const actual = regionalCountSnapshot(fact, occupancy, fail);
                if (actual.length !== expected.counts.length || actual.some((count, i) => count !== expected.counts[i])) {
                    fail(`expected [${expected.counts}], got [${actual}]`);
                }
                continue;
            }
            // Exact arithmetic here is independent of the analyser's choice
            // of intermediate representation. Normalize negative residues.
            let actual = 0n;
            for (const { object, coefficient } of fact.value.terms) {
                if (!totals.has(object)) totals.set(object, occupancy(object).reduce((a, b) => a + b, 0));
                actual += BigInt(coefficient) * BigInt(totals.get(object));
            }
            if (kind === 'modular') {
                const modulus = BigInt(fact.value.modulus);
                if (modulus <= 0n) fail('nonpositive modulus');
                actual = ((actual % modulus) + modulus) % modulus;
            }
            if (actual !== BigInt(expected.value)) fail(`expected ${expected.value}, got ${actual}`);
        }
    };
}

function currentBoundaryIsTerminalWin() {
    const clauses = winconditionTruthSnapshot();
    return clauses.length > 0 && clauses.every(Boolean);
}

function winflowContractFromFact(fact) {
    const value = (fact && fact.value) || {};
    const winIds = Array.isArray(value.win_ids) ? value.win_ids.slice() : [];
    const ruleIds = new Set(Array.isArray(value.rule_ids) ? value.rule_ids : []);
    const wakeByRuleId = new Map();
    for (const ruleId of ruleIds) {
        wakeByRuleId.set(ruleId, new Set());
    }
    for (const edge of value.wake_edges || []) {
        if (!edge || typeof edge.from !== 'string' || typeof edge.to !== 'string') continue;
        if (!wakeByRuleId.has(edge.from)) wakeByRuleId.set(edge.from, new Set());
        wakeByRuleId.get(edge.from).add(edge.to);
    }
    return { winIds, ruleIds, wakeByRuleId };
}

function staticRuleGroupsByRuntimePhase(staticAnalysisReport) {
    const phases = { early: [], late: [] };
    const sections = staticAnalysisReport
        && staticAnalysisReport.ps_tagged
        && staticAnalysisReport.ps_tagged.rule_sections;
    for (const section of sections || []) {
        const target = section.name === 'late' ? phases.late : phases.early;
        for (const group of section.groups || []) {
            target.push(group.rules || []);
        }
    }
    return phases;
}

function wrapRuleApplyAtForWinflow(rule, ruleId, appliedRuleIds) {
    if (!rule || typeof rule.applyAt !== 'function') return false;
    if (rule.__staticAnalysisWinflowWrapped) return true;
    const originalApplyAt = rule.applyAt;
    rule.__staticAnalysisRuleId = ruleId;
    rule.__staticAnalysisWinflowWrapped = true;
    rule.applyAt = function (...args) {
        const modified = originalApplyAt.apply(this, args);
        if (modified) appliedRuleIds.add(ruleId);
        return modified;
    };
    // Isolated-cell tryApply replaces cells directly, bypassing applyAt.
    // Keep applyAt recording too: random groups call it without tryApply.
    const originalTryApply = rule.tryApply;
    rule.tryApply = function (...args) {
        const modified = originalTryApply.apply(this, args);
        if (modified) appliedRuleIds.add(ruleId);
        return modified;
    };
    return true;
}

function installWinflowRuleRecorder(staticAnalysisReport, appliedRuleIds) {
    const staticGroups = staticRuleGroupsByRuntimePhase(staticAnalysisReport);
    let runtimeRuleCount = 0;
    let staticRuleCount = 0;
    let mappedRuleCount = 0;

    function annotatePhase(runtimeGroups, phaseGroups) {
        runtimeRuleCount += (runtimeGroups || []).reduce((sum, group) => sum + group.length, 0);
        staticRuleCount += (phaseGroups || []).reduce((sum, group) => sum + group.length, 0);
        const groupCount = Math.min((runtimeGroups || []).length, (phaseGroups || []).length);
        for (let groupIndex = 0; groupIndex < groupCount; groupIndex++) {
            const runtimeGroup = runtimeGroups[groupIndex] || [];
            const staticGroup = phaseGroups[groupIndex] || [];
            const ruleCount = Math.min(runtimeGroup.length, staticGroup.length);
            for (let ruleIndex = 0; ruleIndex < ruleCount; ruleIndex++) {
                const staticRule = staticGroup[ruleIndex];
                if (staticRule && wrapRuleApplyAtForWinflow(runtimeGroup[ruleIndex], staticRule.id, appliedRuleIds)) {
                    mappedRuleCount++;
                }
            }
        }
    }

    annotatePhase(state.rules, staticGroups.early);
    annotatePhase(state.lateRules, staticGroups.late);
    return {
        mappedRuleCount,
        runtimeRuleCount,
        staticRuleCount,
        complete: runtimeRuleCount === staticRuleCount && mappedRuleCount === runtimeRuleCount,
    };
}

function certifiedWakeMaskFactsByRuleId(facts) {
    const byRuleId = new Map();
    for (const fact of facts || []) {
        const ruleId = fact && fact.subjects && fact.subjects.rules && fact.subjects.rules[0];
        if (ruleId) byRuleId.set(ruleId, fact);
    }
    return byRuleId;
}

function bitVecFromWords(words, stride) {
    const vec = new BitVec(stride);
    const source = Array.isArray(words) ? words : [];
    for (let index = 0; index < stride; index++) {
        vec.data[index] = source[index] | 0;
    }
    return vec;
}

function bitVecOr(left, right, stride) {
    const vec = new BitVec(stride);
    for (let index = 0; index < stride; index++) {
        vec.data[index] = ((left && left.data ? left.data[index] : 0) | (right && right.data ? right.data[index] : 0)) | 0;
    }
    return vec;
}

function bitVecSubsetOf(left, right) {
    const leftData = left && left.data ? left.data : [];
    const rightData = right && right.data ? right.data : [];
    const length = Math.max(leftData.length, rightData.length);
    for (let index = 0; index < length; index++) {
        const leftWord = (leftData[index] || 0) >>> 0;
        const rightWord = (rightData[index] || 0) >>> 0;
        if (((leftWord & ~rightWord) >>> 0) !== 0) return false;
    }
    return true;
}

function firstMissingBitIndices(left, right) {
    const missing = [];
    const length = Math.max(
        left && left.data ? left.data.length : 0,
        right && right.data ? right.data.length : 0
    );
    for (let wordIndex = 0; wordIndex < length; wordIndex++) {
        let word = (((left && left.data ? left.data[wordIndex] : 0) >>> 0)
            & ~((right && right.data ? right.data[wordIndex] : 0) >>> 0)) >>> 0;
        while (word !== 0 && missing.length < 8) {
            const bit = Math.clz32(word & -word) ^ 31;
            missing.push(wordIndex * 32 + bit);
            word &= word - 1;
        }
    }
    return missing;
}

function assertCertifiedMaskCovers(testName, ruleId, label, runtimeMask, certifiedMask) {
    if (bitVecSubsetOf(runtimeMask, certifiedMask)) return 1;
    throw new Error([
        `${testName}: certified wake mask under-covers runtime mask`,
        `  rule: ${ruleId}`,
        `  mask: ${label}`,
        `  missing bits: ${JSON.stringify(firstMissingBitIndices(runtimeMask, certifiedMask))}`,
        `  runtime: ${JSON.stringify(Array.from((runtimeMask && runtimeMask.data) || []))}`,
        `  certified: ${JSON.stringify(Array.from((certifiedMask && certifiedMask.data) || []))}`,
    ].join('\n'));
}

function validateCertifiedWakeMasks(testName, staticAnalysisReport, certifiedWakeMaskFacts) {
    const factsByRuleId = certifiedWakeMaskFactsByRuleId(certifiedWakeMaskFacts);
    const staticGroups = staticRuleGroupsByRuntimePhase(staticAnalysisReport);
    let runtimeRuleCount = 0;
    let staticRuleCount = 0;
    let mappedRuleCount = 0;
    let certifiedRuleCount = 0;
    let checks = 0;

    function validatePhase(runtimeGroups, phaseGroups) {
        runtimeRuleCount += (runtimeGroups || []).reduce((sum, group) => sum + group.length, 0);
        staticRuleCount += (phaseGroups || []).reduce((sum, group) => sum + group.length, 0);
        const groupCount = Math.min((runtimeGroups || []).length, (phaseGroups || []).length);
        for (let groupIndex = 0; groupIndex < groupCount; groupIndex++) {
            const runtimeGroup = runtimeGroups[groupIndex] || [];
            const staticGroup = phaseGroups[groupIndex] || [];
            const ruleCount = Math.min(runtimeGroup.length, staticGroup.length);
            for (let ruleIndex = 0; ruleIndex < ruleCount; ruleIndex++) {
                const runtimeRule = runtimeGroup[ruleIndex];
                const staticRule = staticGroup[ruleIndex];
                if (!runtimeRule || !staticRule) continue;
                mappedRuleCount++;
                const fact = factsByRuleId.get(staticRule.id);
                if (!fact) continue;
                const value = fact.value || {};
                const masks = value.masks || {};
                const format = value.bitvec_format || {};
                if (format.object_words !== STRIDE_OBJ || format.movement_words !== STRIDE_MOV) {
                    throw new Error([
                        `${testName}: certified wake mask word layout mismatch`,
                        `  rule: ${staticRule.id}`,
                        `  certified object_words=${format.object_words} movement_words=${format.movement_words}`,
                        `  runtime STRIDE_OBJ=${STRIDE_OBJ} STRIDE_MOV=${STRIDE_MOV}`,
                    ].join('\n'));
                }
                certifiedRuleCount++;
                const certifiedReadObjects = bitVecOr(
                    bitVecFromWords(masks.read_objects_present, STRIDE_OBJ),
                    bitVecFromWords(masks.read_objects_absent, STRIDE_OBJ),
                    STRIDE_OBJ
                );
                const certifiedWriteObjects = bitVecOr(
                    bitVecFromWords(masks.write_objects_set, STRIDE_OBJ),
                    bitVecFromWords(masks.write_objects_clear, STRIDE_OBJ),
                    STRIDE_OBJ
                );
                checks += assertCertifiedMaskCovers(testName, staticRule.id, 'readObjects', runtimeRule.readObjects, masks.read_objects_wake
                    ? bitVecFromWords(masks.read_objects_wake, STRIDE_OBJ)
                    : certifiedReadObjects);
                checks += assertCertifiedMaskCovers(testName, staticRule.id, 'readMovements', runtimeRule.readMovements, bitVecFromWords(masks.runtime_read_movements_wake || masks.read_movements_wake, STRIDE_MOV));
                checks += assertCertifiedMaskCovers(testName, staticRule.id, 'writeObjects', runtimeRule.writeObjects, masks.runtime_write_objects_wake
                    ? bitVecFromWords(masks.runtime_write_objects_wake, STRIDE_OBJ)
                    : masks.write_objects_wake
                    ? bitVecFromWords(masks.write_objects_wake, STRIDE_OBJ)
                    : certifiedWriteObjects);
                checks += assertCertifiedMaskCovers(testName, staticRule.id, 'writeMovements', runtimeRule.writeMovements, bitVecFromWords(masks.runtime_write_movements_wake || masks.write_movements_wake, STRIDE_MOV));
            }
        }
    }

    validatePhase(state.rules, staticGroups.early);
    validatePhase(state.lateRules, staticGroups.late);
    return {
        checks,
        certifiedRuleCount,
        mappedRuleCount,
        runtimeRuleCount,
        staticRuleCount,
        complete: runtimeRuleCount === staticRuleCount && mappedRuleCount === runtimeRuleCount,
    };
}

function inputMayMoveWithoutRule(inputToken) {
    const normalizedInputToken = normalizeRuntimeInputToken(inputToken);
    return Number.isInteger(normalizedInputToken)
        && normalizedInputToken >= 0
        && normalizedInputToken <= 4;
}

function checkWinflowCache(testName, label, contract, cache, appliedRuleIds, options = {}) {
    const actual = winconditionTruthSnapshot();
    if (actual.length === 0 || contract.winIds.length === 0) {
        return { cache: actual, cleanChecks: 0, diff: null };
    }
    if (actual.length !== contract.winIds.length) {
        throw new Error(`${testName}: winflow wincondition count changed at ${label}; static ${contract.winIds.length}, runtime ${actual.length}`);
    }
    if (!Array.isArray(cache) || cache.length !== actual.length) {
        cache = actual.slice();
    }

    const dirtyWinIds = new Set();
    if (options.dirtyAll) {
        for (const winId of contract.winIds) dirtyWinIds.add(winId);
    } else {
        for (const ruleId of appliedRuleIds) {
            const winIds = contract.wakeByRuleId.get(ruleId);
            for (const winId of winIds || []) dirtyWinIds.add(winId);
        }
    }

    let cleanChecks = 0;
    for (let index = 0; index < actual.length; index++) {
        const winId = contract.winIds[index] || `win_${index}`;
        if (dirtyWinIds.has(winId)) {
            cache[index] = actual[index];
            continue;
        }
        cleanChecks++;
        if (cache[index] !== actual[index]) {
            return {
                cache,
                cleanChecks,
                diff: {
                    winId,
                    index,
                    cached: cache[index],
                    actual: actual[index],
                    appliedRuleIds: Array.from(appliedRuleIds).sort(),
                    dirtyWinIds: Array.from(dirtyWinIds).sort(),
                },
            };
        }
    }
    return { cache, cleanChecks, diff: null };
}

function canonicalMergeName(runtimeName, aliasMap) {
    let name = runtimeName;
    const seen = new Set();
    while (aliasMap.has(name) && !seen.has(name)) {
        seen.add(name);
        name = aliasMap.get(name);
    }
    return name;
}

function mergeCanonicalStateSnapshot(aliasMap) {
    const snapshot = {
        board: solverCoreBoardIdentity(),
        curlevel: typeof curlevel === 'number' ? curlevel : null,
        curlevelTarget: curlevelTarget === null ? null : JSON.stringify(curlevelTarget),
        winning: Boolean(winning),
        againing: Boolean(againing),
        cells: [],
    };
    if (!canSnapshotBoard()) return snapshot;

    const objectEntries = Object.entries(state.objects || {})
        .filter(([_name, object]) => object && Number.isInteger(object.id))
        .sort((left, right) => left[1].id - right[1].id);
    for (let cellIndex = 0; cellIndex < level.n_tiles; cellIndex++) {
        const cell = level.getCell(cellIndex);
        const names = [];
        for (const [name, object] of objectEntries) {
            if (cell.get(object.id)) names.push(canonicalMergeName(name, aliasMap));
        }
        snapshot.cells.push(Array.from(new Set(names)).sort());
    }
    return snapshot;
}

function namedBoardStateSnapshot() {
    const snapshot = {
        board: solverCoreBoardIdentity(),
        curlevel: typeof curlevel === 'number' ? curlevel : null,
        curlevelTarget: curlevelTarget === null ? null : JSON.stringify(curlevelTarget),
        winning: Boolean(winning),
        againing: Boolean(againing),
        cells: [],
        movements: canSnapshotBoard() ? Array.from(level.movements || []) : [],
        rigidGroupIndexMask: canSnapshotBoard() ? bitVecArraySnapshot(level.rigidGroupIndexMask) : [],
        rigidMovementAppliedMask: canSnapshotBoard() ? bitVecArraySnapshot(level.rigidMovementAppliedMask) : [],
    };
    if (!canSnapshotBoard()) return snapshot;

    const objectEntries = Object.entries(state.objects || {})
        .filter(([_name, object]) => object && Number.isInteger(object.id))
        .sort((left, right) => left[0].localeCompare(right[0], undefined, { numeric: true }));
    for (let cellIndex = 0; cellIndex < level.n_tiles; cellIndex++) {
        const cell = level.getCell(cellIndex);
        const names = [];
        for (const [name, object] of objectEntries) {
            if (cell.get(object.id)) names.push(name);
        }
        snapshot.cells.push(names);
    }
    return snapshot;
}

function cosmeticRuleProjectionSnapshot(objectNames) {
    const runtimeState = captureRuntimeProbeState();
    try {
        applyCosmeticProjection(objectNames);
        return namedBoardStateSnapshot();
    } finally {
        restoreRuntimeProbeState(runtimeState);
    }
}

function cloneRandomGenerator(generator) {
    if (!generator) return generator;
    const clone = new RNG(generator.seed);
    clone._normal = generator._normal;
    if (generator._state) {
        clone._state = new RC4('');
        clone._state.s = generator._state.s.slice();
        clone._state.i = generator._state.i;
        clone._state.j = generator._state.j;
    } else {
        clone._state = null;
        clone.uniform = generator.uniform;
        clone.nextByte = generator.nextByte;
    }
    return clone;
}

function captureRuntimeProbeState() {
    return {
        levelState: backupLevel(),
        commandQueue: (level.commandQueue || []).slice(),
        commandQueueSourceRules: (level.commandQueueSourceRules || []).slice(),
        backups: cloneStoredLevelStateArray(backups),
        restartTarget: cloneRestartTarget(restartTarget),
        RandomGen: cloneRandomGenerator(RandomGen),
        curlevel,
        curlevelTarget: cloneCurlevelTarget(curlevelTarget),
        restartTargetIsCheckpoint,
        levelEditorOpened,
        ignoreNotJustPressedAction,
        textMode,
        winning,
        againing,
        timer,
        autotick,
        oldflickscreendat: oldflickscreendat.concat([]),
        restarting,
        messageselected,
        messagetext,
        titleScreen,
        scalarFlags: cloneScalarRuntimeFlags(),
        soundHistory: soundHistory.slice(),
    };
}

function restoreRuntimeProbeState(snapshot) {
    restoreLevel(snapshot.levelState);
    level.commandQueue = snapshot.commandQueue.slice();
    level.commandQueueSourceRules = snapshot.commandQueueSourceRules.slice();
    backups = cloneStoredLevelStateArray(snapshot.backups);
    restartTarget = cloneRestartTarget(snapshot.restartTarget);
    RandomGen = snapshot.RandomGen;
    curlevel = snapshot.curlevel;
    curlevelTarget = cloneCurlevelTarget(snapshot.curlevelTarget);
    restartTargetIsCheckpoint = snapshot.restartTargetIsCheckpoint;
    levelEditorOpened = snapshot.levelEditorOpened;
    ignoreNotJustPressedAction = snapshot.ignoreNotJustPressedAction;
    textMode = snapshot.textMode;
    winning = snapshot.winning;
    againing = snapshot.againing;
    timer = snapshot.timer;
    autotick = snapshot.autotick;
    oldflickscreendat = snapshot.oldflickscreendat.concat([]);
    restarting = snapshot.restarting;
    messageselected = snapshot.messageselected;
    messagetext = snapshot.messagetext;
    titleScreen = snapshot.titleScreen;
    restoreScalarRuntimeFlags(snapshot.scalarFlags);
    soundHistory = snapshot.soundHistory;
}

function firstArrayDifference(before, after) {
    if (!Array.isArray(before) || !Array.isArray(after)) return null;
    const length = Math.max(before.length, after.length);
    for (let index = 0; index < length; index++) {
        const beforeValue = before[index];
        const afterValue = after[index];
        if (JSON.stringify(beforeValue) !== JSON.stringify(afterValue)) {
            return { index, before: beforeValue, after: afterValue };
        }
    }
    return null;
}

function firstProbeDifference(before, after, modified, options = {}) {
    for (const key of Object.keys(before)) {
        if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
        const arrayDiff = firstArrayDifference(before[key], after[key]);
        if (arrayDiff) {
            return {
                field: key,
                index: arrayDiff.index,
                before: arrayDiff.before,
                after: arrayDiff.after,
            };
        }
        return {
            field: key,
            before: before[key],
            after: after[key],
        };
    }
    if (modified !== false && options.ignoreModifiedWhenStateEqual !== true) {
        return {
            field: 'modified',
            before: false,
            after: modified,
        };
    }
    return null;
}

function firstActionUnnecessaryProbeDifference(testName, label, projectionObjectNames = []) {
    if (state && state.metadata && Object.prototype.hasOwnProperty.call(state.metadata, 'noaction')) {
        return null;
    }
    const before = projectedSolverVisibleStateSnapshot(projectionObjectNames);
    const runtimeState = captureRuntimeProbeState();
    try {
        const actionRuntimeState = captureRuntimeProbeState();
        let actionModified;
        let actionAfter;
        try {
            actionModified = processInput(4);
            drainAgain(`${testName}: action-unnecessary probe ${label}`);
            actionAfter = projectedSolverVisibleStateSnapshot(projectionObjectNames);
        } finally {
            restoreRuntimeProbeState(actionRuntimeState);
        }
        const noopDiff = firstProbeDifference(
            before,
            actionAfter,
            actionModified,
            { ignoreModifiedWhenStateEqual: true }
        );
        if (noopDiff === null) return null;

        for (const directionInput of [0, 1, 2, 3]) {
            const directionRuntimeState = captureRuntimeProbeState();
            try {
                const directionModified = processInput(directionInput);
                drainAgain(`${testName}: action-unnecessary direction probe ${label}/${directionInput}`);
                const directionDiff = firstProbeDifference(
                    actionAfter,
                    projectedSolverVisibleStateSnapshot(projectionObjectNames),
                    directionModified,
                    { ignoreModifiedWhenStateEqual: true }
                );
                if (directionDiff === null) return null;
            } finally {
                restoreRuntimeProbeState(directionRuntimeState);
            }
        }
        return noopDiff;
    } finally {
        restoreRuntimeProbeState(runtimeState);
    }
}

function firstTickNoopProbeDifference(testName, label) {
    const before = solverVisibleStateSnapshot();
    const runtimeState = captureRuntimeProbeState();
    let modified;
    try {
        modified = processInput(-1);
        drainAgain(`${testName}: tick-noop probe ${label}`);
        return firstProbeDifference(before, solverVisibleStateSnapshot(), modified);
    } finally {
        restoreRuntimeProbeState(runtimeState);
    }
}

function replayBoundarySnapshot(boundary) {
    return {
        boundary,
        identity: boardIdentity(),
        serializedLevel: canSnapshotBoard() ? convertLevelToString() : null,
        sounds: soundHistory.join(';'),
    };
}

function alternateRandomSeed(testName) {
    return `static-analysis-no-random:${testName}`;
}

function replayBoundaryTrace(testName, source, inputs, targetLevel, randomSeed, label) {
    const trace = [];
    compileSimulationSource(`${testName}: ${label}`, source, targetLevel, randomSeed);
    trace.push(replayBoundarySnapshot('initial'));
    for (let inputIndex = 0; inputIndex < inputs.length; inputIndex++) {
        const inputToken = inputs[inputIndex];
        executeInputToken(inputToken);
        drainAgain(`${testName}: ${label} input ${inputIndex} ${tokenLabel(inputToken)}`);
        trace.push(replayBoundarySnapshot(`input ${inputIndex} ${tokenLabel(inputToken)}`));
    }
    return trace;
}

function replayInputSpecializationTrace(testName, source, inputs, options = {}) {
    ensureRuntimeLoaded();
    if (typeof setInputSpecializationActive !== 'function'
        || typeof getInputSpecializationActive !== 'function') {
        throw new Error('input-specialization runtime switch helpers are unavailable');
    }
    const enabled = options.enabled === true;
    const targetLevel = options.targetLevel === undefined ? 0 : options.targetLevel;
    // Unseeded fixtures still need the same RNG stream in both parity runs.
    const randomSeed = options.randomSeed == null
        ? `input-specialization:${testName}` : options.randomSeed;
    const label = enabled ? 'input specialization on' : 'input specialization off';
    const previousSwitch = getInputSpecializationActive();
    const previousUnitTesting = unitTesting;
    const previousLazyFunctionGeneration = lazyFunctionGeneration;
    const previousApplyRules = applyRules;
    const previousLoadLevel = loadLevelFromLevelDat;
    const trace = [];
    let boundary = 'initial';
    let rulePhase = 0;
    let unseededLevelLoads = 0;
    const snapshotBoundary = () => ({
        ...replayBoundarySnapshot(boundary),
        randomState: cloneRandomGenerator(RandomGen),
    });
    try {
        setInputSpecializationActive(enabled);
        unitTesting = true;
        lazyFunctionGeneration = false;
        // Level transitions otherwise reseed from wall-clock time and Math.random.
        loadLevelFromLevelDat = function(state, leveldat, seed, clearinputhistory, checkpoint) {
            return previousLoadLevel(state, leveldat,
                seed || `${randomSeed}:level-load:${unseededLevelLoads++}`, clearinputhistory, checkpoint);
        };
        // Commands may be consumed or discarded before the input boundary.
        // Capture them after both main and late rule phases, including probes.
        applyRules = function(rules, loopPoint, bannedGroup) {
            const changed = previousApplyRules(rules, loopPoint, bannedGroup);
            trace.push({
                boundary,
                rulePhase: rulePhase++,
                phase: rules === state.lateRules ? 'late' : 'main',
                commandQueue: level.commandQueue.slice(),
                randomState: cloneRandomGenerator(RandomGen),
            });
            return changed;
        };
        compileSimulationSource(`${testName}: ${label}`, source, targetLevel, randomSeed);
        trace.push(snapshotBoundary());
        for (let inputIndex = 0; inputIndex < inputs.length; inputIndex++) {
            const inputToken = inputs[inputIndex];
            boundary = `input ${inputIndex} ${tokenLabel(inputToken)}`;
            executeInputToken(inputToken);
            drainAgain(`${testName}: ${label} input ${inputIndex} ${tokenLabel(inputToken)}`);
            trace.push(snapshotBoundary());
        }
        return trace;
    } finally {
        applyRules = previousApplyRules;
        loadLevelFromLevelDat = previousLoadLevel;
        setInputSpecializationActive(previousSwitch);
        unitTesting = previousUnitTesting;
        lazyFunctionGeneration = previousLazyFunctionGeneration;
    }
}

function firstReplayTraceDifference(leftTrace, rightTrace) {
    const length = Math.max(leftTrace.length, rightTrace.length);
    for (let index = 0; index < length; index++) {
        const left = leftTrace[index] || null;
        const right = rightTrace[index] || null;
        if (JSON.stringify(left) !== JSON.stringify(right)) {
            return { index, left, right };
        }
    }
    return null;
}

function normalizeRuntimeInputToken(inputToken) {
    if (typeof inputToken !== 'string') {
        return inputToken;
    }
    const token = inputToken.trim().toUpperCase();
    if (Object.prototype.hasOwnProperty.call(RUNTIME_INPUT_TOKENS, token)) {
        return RUNTIME_INPUT_TOKENS[token];
    }
    throw new Error(`Unknown runtime input token ${JSON.stringify(inputToken)}`);
}

function executeInputToken(inputToken) {
    const normalizedInputToken = normalizeRuntimeInputToken(inputToken);
    if (normalizedInputToken === 'undo') {
        DoUndo(false, true);
        return { resetsSnapshot: true };
    }
    if (normalizedInputToken === 'restart') {
        DoRestart();
        return { resetsSnapshot: true };
    }
    if (normalizedInputToken === 'tick') {
        processInput(-1);
        return { resetsSnapshot: false };
    }
    if (!Number.isInteger(normalizedInputToken)) {
        throw new Error(`Runtime input must be an integer engine input or readable token, got ${JSON.stringify(inputToken)}`);
    }
    processInput(normalizedInputToken);
    return { resetsSnapshot: false };
}

function compileSimulationSource(testName, source, targetLevel, randomSeed, optimizationHook = null) {
    levelString = source;
    resetParserErrors();
    if (optimizationHook && typeof setPluginOptimizationHook !== 'function') {
        throw new Error(`${testName}: plugin optimization hooks are unavailable`);
    }
    if (optimizationHook) setPluginOptimizationHook(optimizationHook);
    try {
        compile(['loadLevel', targetLevel], source, randomSeed);
        return drainAgain(`${testName}: initial compile`);
    } finally {
        if (optimizationHook) setPluginOptimizationHook(null);
    }
}

function tokenLabel(inputToken) {
    return typeof inputToken === 'string' ? inputToken : String(inputToken);
}

function assertFinalReplayParity(testName, expectedSerializedLevel, expectedSounds) {
    const actualSerializedLevel = convertLevelToString();
    if (actualSerializedLevel !== expectedSerializedLevel) {
        throw new Error(`${testName}: final serialized level differs from simulation expectation`);
    }

    if (expectedSounds !== null) {
        const actualSounds = soundHistory.join(';');
        const expectedSoundText = expectedSounds.join(';');
        if (actualSounds !== expectedSoundText) {
            throw new Error(`${testName}: sound output expected ${JSON.stringify(expectedSoundText)}, got ${JSON.stringify(actualSounds)}`);
        }
    }
}

function replayFinalSerializedLevel(testName, source, inputs, options = {}) {
    ensureRuntimeLoaded();
    const targetLevel = options.targetLevel === undefined ? 0 : options.targetLevel;
    const randomSeed = options.randomSeed === undefined ? null : options.randomSeed;
    const previousUnitTesting = unitTesting;
    const previousLazyFunctionGeneration = lazyFunctionGeneration;
    unitTesting = true;
    lazyFunctionGeneration = false;
    try {
        compileSimulationSource(testName, source, targetLevel, randomSeed);
        for (let inputIndex = 0; inputIndex < inputs.length; inputIndex++) {
            const inputToken = inputs[inputIndex];
            executeInputToken(inputToken);
            drainAgain(`${testName}: fixture generation input ${inputIndex} ${tokenLabel(inputToken)}`);
        }
        return convertLevelToString();
    } finally {
        unitTesting = previousUnitTesting;
        lazyFunctionGeneration = previousLazyFunctionGeneration;
    }
}

function throwProbeError(testName, kind, inputIndex, inputToken, diff) {
    const location = diff.index === undefined ? '' : `  index: ${diff.index}\n`;
    const boundary = inputIndex === null
        ? `  boundary: ${tokenLabel(inputToken)}`
        : `  input ${inputIndex}: ${tokenLabel(inputToken)}`;
    throw new Error([
        `${testName}: ${kind} claim violated`,
        boundary,
        `  field: ${diff.field}`,
        location + `  before: ${JSON.stringify(diff.before)}`,
        `  after: ${JSON.stringify(diff.after)}`,
    ].join('\n'));
}

function runSimulationWithStaticChecks(testName, dataarray, options = {}) {
    ensureRuntimeLoaded();
    const source = dataarray[0];
    const inputs = dataarray[1];
    const expectedSerializedLevel = dataarray[2];
    const targetLevel = dataarray[3] === undefined ? 0 : dataarray[3];
    const randomSeed = dataarray[4] === undefined ? null : dataarray[4];
    const expectedSounds = dataarray[5] === undefined ? null : dataarray[5];
    const staticContract = options.staticContract || staticContractForSource(source, testName, { allFacts: Boolean(options.intraTurn) });
    const intraTurn = options.intraTurn && staticContract.staticAnalysisReport
        ? require('./lib/static_analysis_intra_turn_oracle').createIntraTurnOracle(
            staticContract.staticAnalysisReport, options.intraTurn === true ? {} : options.intraTurn)
        : null;
    let restoreIntraTurn = null;
    const probe = fn => intraTurn ? intraTurn.suspend(fn) : fn();
    const staticObjects = staticContract.objectNames;
    const staticLayers = staticContract.staticLayerIds;
    const inertLayers = staticContract.inertLayerIds;
    const constantQuantityObjects = staticContract.constantQuantityObjectNames;
    const quantityContracts = staticContract.quantityContracts;
    const groupQuantity = staticContract.groupQuantityContracts || [];
    const cardinality = staticContract.cardinalityContracts || [];
    const checkLevel = levelInvariantChecker(staticContract.staticAnalysisReport, testName);
    const countChecks = emptyCountInvariantChecks();
    const checkCounts = countInvariantChecker(staticContract.staticAnalysisReport, testName, countChecks);
    const linearCountInvariants = staticContract.linearCountInvariants;
    const temporaryObjects = staticContract.temporaryObjectNames;
    const neverAppearsObjects = staticContract.neverAppearsObjectNames;
    const perLevelObjectUniverse = staticContract.perLevelObjectUniverseByLevel;
    let cosmeticObjects = staticContract.cosmeticObjectNames;
    const cosmeticRuleSourceLines = staticContract.cosmeticRuleSourceLines;
    const optimizerCosmeticRuleSourceLines = staticContract.optimizerCosmeticRuleSourceLines;
    const inertCommandRuleSourceLines = staticContract.inertCommandRuleSourceLines;
    const mergeCandidatePairs = staticContract.mergeCandidatePairs;
    let cosmeticRuleProjectionObjects = [];
    let mergeAliasMap = new Map();
    let mergeGroupCount = 0;
    const winflowContract = winflowContractFromFact(staticContract.winflowFact);
    const winflowAppliedRuleIds = new Set();
    let winflowCache = [];
    let winflowRecorderComplete = false;
    let certifiedWakeMaskRuleCount = 0;
    let certifiedWakeMaskChecks = 0;
    let certifiedWakeMaskRecorderComplete = false;
    const countedObjects = quantityObjectNames(quantityContracts);
    const actionUnnecessaryProved = staticContract.actionUnnecessaryProved;
    const actionUnnecessaryCandidate = staticContract.actionUnnecessaryCandidate;
    const probeAction = actionUnnecessaryProved || (options.probeActionCandidates && actionUnnecessaryCandidate);
    const tickNoopProved = staticContract.tickNoopProved;
    const noAgainProved = staticContract.noAgainProved;
    const noRandomProved = staticContract.noRandomProved;
    const checkNoRandomReplay = noRandomProved && (randomSeed === null || options.checkExplicitSeed === true);
    const hasUndoInput = inputs.some(inputToken => normalizeRuntimeInputToken(inputToken) === 'undo');
    // Cosmetic object projection, cosmetic rule suppression, and object merging
    // are solver optimizations. Solver search never issues undo, and undo-stack
    // depth is observable only to runtime traces that do, so scope these replay
    // parity checks to undo-free inputs.
    const checkSolverProjectionReplays = !hasUndoInput && noRandomProved;

    const previousUnitTesting = unitTesting;
    const previousLazyFunctionGeneration = lazyFunctionGeneration;
    unitTesting = true;
    lazyFunctionGeneration = false;

    let objectBoundaryChecks = 0;
    let staticLayerBoundaryChecks = 0;
    let inertLayerBoundaryChecks = 0;
    let quantityBoundaryChecks = 0;
    let cardinalityBoundaryChecks = 0;
    let levelInvariantChecks = 0;
    let linearCountInvariantChecks = 0;
    let temporaryBoundaryChecks = 0;
    let neverAppearsBoundaryChecks = 0;
    let perLevelObjectUniverseChecks = 0;
    let actionUnnecessaryBoundaryChecks = 0;
    let tickNoopBoundaryChecks = 0;
    let noAgainBoundaryChecks = 0;
    let noRandomReplayChecks = 0;
    let cosmeticProjectionChecks = 0;
    let cosmeticRuleProjectionChecks = 0;
    let cosmeticRuleOptimizerProjectionChecks = 0;
    let inertCommandRuleSuppressionChecks = 0;
    let mergeProjectionChecks = 0;
    let winflowBoundaryChecks = 0;
    let winflowCleanWinconditionChecks = 0;
    let restartBoundaryTriggered = false;
    const previousDoRestart = global.DoRestart;
    if (typeof previousDoRestart === 'function') {
        global.DoRestart = function (...args) {
            restartBoundaryTriggered = true;
            return previousDoRestart.apply(this, args);
        };
    }
    try {
        if (intraTurn) restoreIntraTurn = intraTurn.install();
        const initialAgainSteps = compileSimulationSource(testName, source, targetLevel, randomSeed);
        if (intraTurn) intraTurn.boundary();
        cosmeticRuleProjectionObjects = cosmeticRuleProjectionObjectNames(cosmeticObjects);
        cosmeticObjects = projectableCosmeticObjectNames(cosmeticObjects, staticContract.referencedObjectNames);
        const mergeAliases = buildMergeAliasMap(mergeCandidatePairs, new Set(staticContract.cosmeticObjectNames), state, {
            excludedNames: mergeMutationObjectNames(staticContract.staticAnalysisReport),
        });
        mergeAliasMap = mergeAliases.alias;
        mergeGroupCount = mergeAliases.groups;
        const winflowRecorder = installWinflowRuleRecorder(staticContract.staticAnalysisReport, winflowAppliedRuleIds);
        winflowRecorderComplete = winflowRecorder.complete;
        const certifiedWakeMaskValidation = validateCertifiedWakeMasks(
            testName,
            staticContract.staticAnalysisReport,
            staticContract.certifiedWakeMaskFacts
        );
        certifiedWakeMaskRuleCount = certifiedWakeMaskValidation.certifiedRuleCount;
        certifiedWakeMaskChecks = certifiedWakeMaskValidation.checks;
        certifiedWakeMaskRecorderComplete = certifiedWakeMaskValidation.complete;
        winflowCache = winconditionTruthSnapshot();
        if (noAgainProved) {
            noAgainBoundaryChecks++;
            if (initialAgainSteps !== 0) {
                throw new Error([
                    `${testName}: no-again claim violated`,
                    '  boundary: initial compile',
                    `  again steps: ${initialAgainSteps}`,
                ].join('\n'));
            }
        }

        let currentIdentity = boardIdentity();
        let objectSnapshots = snapshotStaticObjects(staticObjects);
        let staticLayerSnapshots = snapshotLayers(staticLayers);
        let inertLayerSnapshots = snapshotLayers(inertLayers);
        let countSnapshots = snapshotObjectCounts(countedObjects);
        let groupCountSnapshots = snapshotGroupCounts(groupQuantity);
        let linearCountSnapshots = snapshotLinearCountInvariants(linearCountInvariants);
        const noRandomTrace = checkNoRandomReplay
            ? [replayBoundarySnapshot('initial')]
            : [];

        if (canSnapshotBoard()) {
            const initialTemporaryDiff = firstTemporaryPresence(temporaryObjects);
            if (initialTemporaryDiff) {
                throw new Error([
                    `${testName}: temporary object survived stable boundary`,
                    '  boundary: initial',
                    `  object: ${initialTemporaryDiff.objectName}`,
                    `  count: ${initialTemporaryDiff.count}`,
                ].join('\n'));
            }
            temporaryBoundaryChecks += temporaryObjects.length;
            const initialNeverAppearsDiff = firstTemporaryPresence(neverAppearsObjects);
            if (initialNeverAppearsDiff) {
                throw new Error([
                    `${testName}: never-appears object appeared at stable boundary`,
                    '  boundary: initial',
                    `  object: ${initialNeverAppearsDiff.objectName}`,
                    `  count: ${initialNeverAppearsDiff.count}`,
                ].join('\n'));
            }
            neverAppearsBoundaryChecks += neverAppearsObjects.length;
            const initialPerLevelUniverseDiff = firstPerLevelObjectUniversePresence(perLevelObjectUniverse);
            if (initialPerLevelUniverseDiff) {
                throw new Error([
                    `${testName}: per-level unreachable object appeared at stable boundary`,
                    '  boundary: initial',
                    `  level: ${initialPerLevelUniverseDiff.level}`,
                    `  object: ${initialPerLevelUniverseDiff.objectName}`,
                    `  count: ${initialPerLevelUniverseDiff.count}`,
                ].join('\n'));
            }
            perLevelObjectUniverseChecks += perLevelObjectUniverseNames(perLevelObjectUniverse).length;
        }
        const initialCardinalityDiff = firstCardinalityViolation(cardinality);
        if (initialCardinalityDiff) throw cardinalityViolationError(testName, 'boundary: initial', initialCardinalityDiff);
        if (cardinalityBoardAvailable()) cardinalityBoundaryChecks += cardinality.length;
        levelInvariantChecks += checkLevel('start');
        checkCounts('start');
        const initialBoundaryIsTerminalWin = currentBoundaryIsTerminalWin();
        if (!initialBoundaryIsTerminalWin && probeAction) {
            const restartBoundaryBeforeProbe = restartBoundaryTriggered;
            const actionDiff = probe(() => firstActionUnnecessaryProbeDifference(
                testName,
                'initial',
                cosmeticRuleProjectionObjects
            ));
            restartBoundaryTriggered = restartBoundaryBeforeProbe;
            if (actionDiff) {
                throwProbeError(testName, 'action-unnecessary', null, 'initial', actionDiff);
            }
            actionUnnecessaryBoundaryChecks++;
        }
        if (!initialBoundaryIsTerminalWin && tickNoopProved) {
            const restartBoundaryBeforeProbe = restartBoundaryTriggered;
            const tickDiff = probe(() => firstTickNoopProbeDifference(testName, 'initial'));
            restartBoundaryTriggered = restartBoundaryBeforeProbe;
            if (tickDiff) {
                throwProbeError(testName, 'tick-noop', null, 'initial', tickDiff);
            }
            tickNoopBoundaryChecks++;
        }

        for (let inputIndex = 0; inputIndex < inputs.length; inputIndex++) {
            const inputToken = inputs[inputIndex];
            restartBoundaryTriggered = false;
            winflowAppliedRuleIds.clear();
            const result = executeInputToken(inputToken);
            const againSteps = drainAgain(`${testName}: input ${inputIndex} ${tokenLabel(inputToken)}`);
            if (noAgainProved) {
                noAgainBoundaryChecks++;
                if (againSteps !== 0) {
                    throw new Error([
                        `${testName}: no-again claim violated`,
                        `  input ${inputIndex}: ${tokenLabel(inputToken)}`,
                        `  again steps: ${againSteps}`,
                    ].join('\n'));
                }
            }
            if (checkNoRandomReplay) {
                noRandomTrace.push(replayBoundarySnapshot(`input ${inputIndex} ${tokenLabel(inputToken)}`));
            }

            const nextIdentity = boardIdentity();
            const resetBoundary =
                result.resetsSnapshot
                || restartBoundaryTriggered
                || !sameBoardIdentity(currentIdentity, nextIdentity)
                || !canSnapshotBoard();

            if (canSnapshotBoard()) {
                const temporaryDiff = firstTemporaryPresence(temporaryObjects);
                if (temporaryDiff) {
                    throw new Error([
                        `${testName}: temporary object survived stable boundary`,
                        `  input ${inputIndex}: ${tokenLabel(inputToken)}`,
                        `  object: ${temporaryDiff.objectName}`,
                        `  count: ${temporaryDiff.count}`,
                    ].join('\n'));
                }
                temporaryBoundaryChecks += temporaryObjects.length;
                const neverAppearsDiff = firstTemporaryPresence(neverAppearsObjects);
                if (neverAppearsDiff) {
                    throw new Error([
                        `${testName}: never-appears object appeared at stable boundary`,
                        `  input ${inputIndex}: ${tokenLabel(inputToken)}`,
                        `  object: ${neverAppearsDiff.objectName}`,
                        `  count: ${neverAppearsDiff.count}`,
                    ].join('\n'));
                }
                neverAppearsBoundaryChecks += neverAppearsObjects.length;
                const perLevelUniverseDiff = firstPerLevelObjectUniversePresence(perLevelObjectUniverse);
                if (perLevelUniverseDiff) {
                    throw new Error([
                        `${testName}: per-level unreachable object appeared at stable boundary`,
                        `  input ${inputIndex}: ${tokenLabel(inputToken)}`,
                        `  level: ${perLevelUniverseDiff.level}`,
                        `  object: ${perLevelUniverseDiff.objectName}`,
                        `  count: ${perLevelUniverseDiff.count}`,
                    ].join('\n'));
                }
                perLevelObjectUniverseChecks += perLevelObjectUniverseNames(perLevelObjectUniverse).length;
            }
            const cardinalityDiff = firstCardinalityViolation(cardinality);
            if (cardinalityDiff) {
                throw cardinalityViolationError(testName, `input ${inputIndex}: ${tokenLabel(inputToken)}`, cardinalityDiff);
            }
            if (cardinalityBoardAvailable()) cardinalityBoundaryChecks += cardinality.length;
            levelInvariantChecks += checkLevel(`input ${inputIndex}`);
            checkCounts(`input ${inputIndex}`);

            if (resetBoundary) {
                currentIdentity = nextIdentity;
                objectSnapshots = snapshotStaticObjects(staticObjects);
                staticLayerSnapshots = snapshotLayers(staticLayers);
                inertLayerSnapshots = snapshotLayers(inertLayers);
                countSnapshots = snapshotObjectCounts(countedObjects);
                groupCountSnapshots = snapshotGroupCounts(groupQuantity);
                linearCountSnapshots = snapshotLinearCountInvariants(linearCountInvariants);
                winflowCache = winconditionTruthSnapshot();
                continue;
            }

            const diff = firstSnapshotDifference(objectSnapshots, staticObjects);
            if (diff) {
                throw new Error([
                    `${testName}: static object occupancy changed`,
                    `  input ${inputIndex}: ${tokenLabel(inputToken)}`,
                    `  object: ${diff.objectName}`,
                    `  cell: ${diff.cellIndex}`,
                    `  before: ${diff.before}`,
                    `  after: ${diff.after}`,
                ].join('\n'));
            }

            const staticLayerDiff = firstLayerSnapshotDifference(staticLayerSnapshots, staticLayers);
            if (staticLayerDiff) {
                throw new Error([
                    `${testName}: static layer occupancy changed`,
                    `  input ${inputIndex}: ${tokenLabel(inputToken)}`,
                    `  layer: ${staticLayerDiff.layerId}`,
                    `  cell: ${staticLayerDiff.cellIndex}`,
                    `  before: ${staticLayerDiff.before}`,
                    `  after: ${staticLayerDiff.after}`,
                ].join('\n'));
            }

            const inertLayerDiff = firstLayerSnapshotDifference(inertLayerSnapshots, inertLayers);
            if (inertLayerDiff) {
                throw new Error([
                    `${testName}: inert layer occupancy changed`,
                    `  input ${inputIndex}: ${tokenLabel(inputToken)}`,
                    `  layer: ${inertLayerDiff.layerId}`,
                    `  cell: ${inertLayerDiff.cellIndex}`,
                    `  before: ${inertLayerDiff.before}`,
                    `  after: ${inertLayerDiff.after}`,
                ].join('\n'));
            }

            const countDiff = firstQuantityDifference(countSnapshots, quantityContracts);
            if (countDiff) {
                throw new Error([
                    `${testName}: quantity monotonicity claim violated`,
                    `  input ${inputIndex}: ${tokenLabel(inputToken)}`,
                    `  claim: ${countDiff.claim}`,
                    `  object: ${countDiff.objectName}`,
                    `  before: ${countDiff.before}`,
                    `  after: ${countDiff.after}`,
                ].join('\n'));
            }

            const groupCountDiff = firstGroupQuantityDifference(groupCountSnapshots, groupQuantity);
            if (groupCountDiff) {
                throw new Error([
                    `${testName}: property quantity monotonicity claim violated`,
                    `  input ${inputIndex}: ${tokenLabel(inputToken)}`,
                    `  claim: ${groupCountDiff.claim}`,
                    `  property: ${groupCountDiff.name}`,
                    `  objects: ${JSON.stringify(groupCountDiff.objects)}`,
                    `  before: ${groupCountDiff.before}`,
                    `  after: ${groupCountDiff.after}`,
                ].join('\n'));
            }

            const linearCountDiff = firstLinearCountInvariantDifference(linearCountSnapshots, linearCountInvariants);
            if (linearCountDiff) {
                throw new Error([
                    `${testName}: linear count invariant violated`,
                    `  input ${inputIndex}: ${tokenLabel(inputToken)}`,
                    `  invariant: ${linearCountDiff.id}`,
                    `  objects: ${JSON.stringify(linearCountDiff.objects)}`,
                    `  terms: ${JSON.stringify(linearCountDiff.terms)}`,
                    `  before: ${linearCountDiff.before}`,
                    `  after: ${linearCountDiff.after}`,
                ].join('\n'));
            }

            const winflowCheck = checkWinflowCache(
                testName,
                `input ${inputIndex} ${tokenLabel(inputToken)}`,
                winflowContract,
                winflowCache,
                winflowAppliedRuleIds,
                { dirtyAll: !winflowRecorderComplete || inputMayMoveWithoutRule(inputToken) }
            );
            winflowCache = winflowCheck.cache;
            winflowCleanWinconditionChecks += winflowCheck.cleanChecks;
            if (winflowCheck.cleanChecks > 0) winflowBoundaryChecks++;
            if (winflowCheck.diff) {
                throw new Error([
                    `${testName}: winflow cache claim violated`,
                    `  input ${inputIndex}: ${tokenLabel(inputToken)}`,
                    `  win: ${winflowCheck.diff.winId}`,
                    `  cached: ${JSON.stringify(winflowCheck.diff.cached)}`,
                    `  actual: ${JSON.stringify(winflowCheck.diff.actual)}`,
                    `  applied rules: ${JSON.stringify(winflowCheck.diff.appliedRuleIds)}`,
                    `  dirty wins: ${JSON.stringify(winflowCheck.diff.dirtyWinIds)}`,
                ].join('\n'));
            }

            objectBoundaryChecks += staticObjects.length;
            staticLayerBoundaryChecks += staticLayers.length;
            inertLayerBoundaryChecks += inertLayers.length;
            quantityBoundaryChecks += quantityClaimCount(quantityContracts) + quantityClaimCount(groupQuantity);
            linearCountInvariantChecks += linearCountInvariants.length;
            const boundaryIsTerminalWin = currentBoundaryIsTerminalWin();
            if (!boundaryIsTerminalWin && probeAction) {
                const restartBoundaryBeforeProbe = restartBoundaryTriggered;
                const actionDiff = probe(() => firstActionUnnecessaryProbeDifference(
                    testName,
                    `input ${inputIndex} ${tokenLabel(inputToken)}`,
                    cosmeticRuleProjectionObjects
                ));
                restartBoundaryTriggered = restartBoundaryBeforeProbe;
                if (actionDiff) {
                    throwProbeError(testName, 'action-unnecessary', inputIndex, inputToken, actionDiff);
                }
                actionUnnecessaryBoundaryChecks++;
            }
            if (!boundaryIsTerminalWin && tickNoopProved) {
                const restartBoundaryBeforeProbe = restartBoundaryTriggered;
                const tickDiff = probe(() => firstTickNoopProbeDifference(testName, `input ${inputIndex} ${tokenLabel(inputToken)}`));
                restartBoundaryTriggered = restartBoundaryBeforeProbe;
                if (tickDiff) {
                    throwProbeError(testName, 'tick-noop', inputIndex, inputToken, tickDiff);
                }
                tickNoopBoundaryChecks++;
            }
            countSnapshots = snapshotObjectCounts(countedObjects);
            groupCountSnapshots = snapshotGroupCounts(groupQuantity);
            linearCountSnapshots = snapshotLinearCountInvariants(linearCountInvariants);
            currentIdentity = nextIdentity;
        }

        // The remaining replays deliberately mutate/remove rules. They are
        // separate counterfactual contracts, not observations of this program.
        if (restoreIntraTurn) { restoreIntraTurn(); restoreIntraTurn = null; }
        if (noRandomProved) {
            assertFinalReplayParity(testName, expectedSerializedLevel, expectedSounds);
        }

        const normalInertCommandCoreState = checkSolverProjectionReplays && inertCommandRuleSourceLines.length > 0
            ? solverCoreStateSnapshot()
            : null;
        const normalCosmeticProjection = checkSolverProjectionReplays && cosmeticObjects.length > 0
            ? cosmeticProjectionSnapshot(cosmeticObjects)
            : null;
        const normalCosmeticRuleProjection = checkSolverProjectionReplays && (cosmeticRuleSourceLines.length > 0 || optimizerCosmeticRuleSourceLines.length > 0)
            ? cosmeticRuleProjectionSnapshot(cosmeticRuleProjectionObjects)
            : null;
        const normalMergeProjection = checkSolverProjectionReplays && mergeAliasMap.size > 0
            ? mergeCanonicalStateSnapshot(mergeAliasMap)
            : null;

        if (checkSolverProjectionReplays && inertCommandRuleSourceLines.length > 0) {
            const suppressedCoreState = runInertCommandSuppressedReplayFinalState(
                testName,
                source,
                inputs,
                targetLevel,
                randomSeed,
                inertCommandRuleSourceLines
            );
            const coreStateDiff = firstReplayTraceDifference([normalInertCommandCoreState], [suppressedCoreState]);
            if (coreStateDiff) {
                throw new Error([
                    `${testName}: inert command rule suppression replay diverged`,
                    `  normal solver state: ${JSON.stringify(coreStateDiff.left)}`,
                    `  suppressed solver state: ${JSON.stringify(coreStateDiff.right)}`,
                ].join('\n'));
            }
            inertCommandRuleSuppressionChecks++;
        }

        if (checkSolverProjectionReplays && mergeAliasMap.size > 0) {
            const optimizedReplay = runMergeOptimizedReplayFinalProjection(
                testName,
                source,
                inputs,
                targetLevel,
                randomSeed,
                staticContract.staticAnalysisReport,
                mergeAliasMap
            );
            const telemetryAliases = optimizedReplay.telemetry.merged_object_aliases || 0;
            if (telemetryAliases !== mergeAliasMap.size) {
                throw new Error([
                    `${testName}: merge optimizer folded ${telemetryAliases} aliases, expected ${mergeAliasMap.size}`,
                ].join('\n'));
            }
            const mergeDiff = firstReplayTraceDifference([normalMergeProjection], [optimizedReplay.snapshot]);
            if (mergeDiff) {
                throw new Error([
                    `${testName}: merge-optimized replay diverged after canonical projection`,
                    `  normal projected: ${JSON.stringify(mergeDiff.left)}`,
                    `  optimized projected: ${JSON.stringify(mergeDiff.right)}`,
                ].join('\n'));
            }
            mergeProjectionChecks++;
        }

        if (checkSolverProjectionReplays && cosmeticObjects.length > 0) {
            const projectedReplayProjection = runProjectedReplayFinalProjection(
                testName,
                source,
                inputs,
                targetLevel,
                randomSeed,
                cosmeticObjects
            );
            const projectionDiff = firstReplayTraceDifference([normalCosmeticProjection], [projectedReplayProjection]);
            if (projectionDiff) {
                throw new Error([
                    `${testName}: cosmetic projection replay diverged`,
                    `  normal projected: ${JSON.stringify(projectionDiff.left)}`,
                    `  projected replay: ${JSON.stringify(projectionDiff.right)}`,
                ].join('\n'));
            }
            cosmeticProjectionChecks++;
        }

        if (checkSolverProjectionReplays && cosmeticRuleSourceLines.length > 0) {
            const suppressedReplayProjection = runCosmeticRuleSuppressedReplayFinalProjection(
                testName,
                source,
                inputs,
                targetLevel,
                randomSeed,
                cosmeticRuleSourceLines,
                cosmeticRuleProjectionObjects
            );
            const projectionDiff = firstReplayTraceDifference([normalCosmeticRuleProjection], [suppressedReplayProjection]);
            if (projectionDiff) {
                throw new Error([
                    `${testName}: cosmetic rule suppression replay diverged`,
                    `  normal projected: ${JSON.stringify(projectionDiff.left)}`,
                    `  suppressed projected: ${JSON.stringify(projectionDiff.right)}`,
                ].join('\n'));
            }
            cosmeticRuleProjectionChecks++;
        }

        if (checkSolverProjectionReplays && optimizerCosmeticRuleSourceLines.length > 0) {
            const optimizedReplay = runCosmeticRuleOptimizedReplayFinalProjection(
                testName,
                source,
                inputs,
                targetLevel,
                randomSeed,
                staticContract.staticAnalysisReport,
                cosmeticRuleProjectionObjects
            );
            const removedRules = optimizedReplay.telemetry.removed_cosmetic_rules || 0;
            if (removedRules <= 0) {
                throw new Error([
                    `${testName}: cosmetic rule optimizer removed no rules`,
                    `  optimizer source lines: ${JSON.stringify(optimizerCosmeticRuleSourceLines)}`,
                ].join('\n'));
            }
            const projectionDiff = firstReplayTraceDifference([normalCosmeticRuleProjection], [optimizedReplay.projection]);
            if (projectionDiff) {
                throw new Error([
                    `${testName}: cosmetic-rule-optimized replay diverged after projection`,
                    `  normal projected: ${JSON.stringify(projectionDiff.left)}`,
                    `  optimized projected: ${JSON.stringify(projectionDiff.right)}`,
                ].join('\n'));
            }
            cosmeticRuleOptimizerProjectionChecks++;
        }

        if (checkNoRandomReplay) {
            const alternateTrace = replayBoundaryTrace(
                testName,
                source,
                inputs,
                targetLevel,
                alternateRandomSeed(testName),
                'alternate'
            );
            const traceDiff = firstReplayTraceDifference(noRandomTrace, alternateTrace);
            if (traceDiff) {
                throw new Error([
                    `${testName}: no-random replay changed under alternate seed`,
                    `  boundary index: ${traceDiff.index}`,
                    `  primary: ${JSON.stringify(traceDiff.left)}`,
                    `  alternate: ${JSON.stringify(traceDiff.right)}`,
                ].join('\n'));
            }
            noRandomReplayChecks = noRandomTrace.length;
        }

        return {
            staticObjectCount: staticObjects.length,
            staticLayerCount: staticLayers.length,
            inertLayerCount: inertLayers.length,
            constantQuantityObjectCount: constantQuantityObjects.length,
            temporaryObjectCount: temporaryObjects.length,
            neverAppearsObjectCount: neverAppearsObjects.length,
            cosmeticRuleCount: cosmeticRuleSourceLines.length,
            inertCommandRuleCount: inertCommandRuleSourceLines.length,
            objectBoundaryChecks,
            staticLayerBoundaryChecks,
            layerBoundaryChecks: staticLayerBoundaryChecks,
            inertLayerBoundaryChecks,
            quantityBoundaryChecks,
            cardinalityBoundaryChecks,
            levelInvariantChecks,
            linearCountInvariantChecks,
            ...countChecks,
            temporaryBoundaryChecks,
            neverAppearsBoundaryChecks,
            perLevelObjectUniverseChecks,
            cosmeticObjectCount: cosmeticObjects.length,
            cosmeticProjectionChecks,
            cosmeticRuleProjectionChecks,
            cosmeticRuleOptimizerProjectionChecks,
            inertCommandRuleSuppressionChecks,
            mergeAliasCount: mergeAliasMap.size,
            mergeGroupCount,
            mergeProjectionChecks,
            actionUnnecessaryProved,
            actionUnnecessaryCandidate,
            actionUnnecessaryBoundaryChecks,
            tickNoopProved,
            tickNoopBoundaryChecks,
            noAgainProved,
            noAgainBoundaryChecks,
            noRandomProved,
            noRandomReplayChecks,
            winflowWinconditionCount: winflowContract.winIds.length,
            winflowBoundaryChecks,
            winflowCleanWinconditionChecks,
            certifiedWakeMaskRuleCount,
            certifiedWakeMaskChecks,
            certifiedWakeMaskRecorderComplete,
            analysisUnavailableReason: staticContract.unavailableReason,
            intraTurn: intraTurn ? intraTurn.stats() : null,
        };
    } catch (error) {
        const failureClaims = require('./static_analysis_dynamic_coverage').runtimeFailureClaims(error.message);
        if (!error.certificate && failureClaims.length) error.certificate = failureClaims[0];
        error.runtimeCoverage = {
            objectBoundaryChecks, staticLayerBoundaryChecks, inertLayerBoundaryChecks,
            quantityBoundaryChecks, cardinalityBoundaryChecks, levelInvariantChecks, linearCountInvariantChecks, temporaryBoundaryChecks,
            ...countChecks,
            neverAppearsBoundaryChecks, perLevelObjectUniverseChecks, cosmeticProjectionChecks,
            cosmeticRuleProjectionChecks, inertCommandRuleSuppressionChecks, mergeProjectionChecks,
            actionUnnecessaryBoundaryChecks, tickNoopBoundaryChecks, noAgainBoundaryChecks,
            noRandomReplayChecks, winflowCleanWinconditionChecks, certifiedWakeMaskChecks,
            intraTurn: intraTurn ? intraTurn.stats() : null,
            failureClaims,
        };
        throw error;
    } finally {
        if (restoreIntraTurn) restoreIntraTurn();
        if (typeof previousDoRestart === 'function') {
            global.DoRestart = previousDoRestart;
        }
        unitTesting = previousUnitTesting;
        lazyFunctionGeneration = previousLazyFunctionGeneration;
    }
}

function testMatchesFilter(testName, filter) {
    return !filter || testName.toLowerCase().includes(filter.toLowerCase());
}

function progressLog(options, message) {
    if (options.progress) {
        console.error(message);
    }
}

function runAll(options = {}) {
    ensureRuntimeLoaded();
    assert.ok(Array.isArray(global.testdata), 'global.testdata should be loaded');

    const failures = [];
    const intraTurn = { checks: {}, failures: {}, skipped: {} };
    function collectIntraTurn(stats) {
        for (const kind of ['checks', 'failures', 'skipped']) {
            for (const [key, value] of Object.entries((stats && stats[kind]) || {})) intraTurn[kind][key] = (intraTurn[kind][key] || 0) + value;
        }
    }
    let caseCount = 0;
    let casesWithStaticObjects = 0;
    let casesWithStaticLayers = 0;
    let casesWithInertLayers = 0;
    let casesWithConstantQuantityObjects = 0;
    let casesWithLinearCountInvariants = 0;
    const countChecks = emptyCountInvariantChecks();
    let casesWithTemporaryObjects = 0;
    let casesWithNeverAppearsObjects = 0;
    let casesWithPerLevelObjectUniverse = 0;
    let casesWithCosmeticObjects = 0;
    let casesWithCosmeticRules = 0;
    let casesWithInertCommandRules = 0;
    let casesWithMergeAliases = 0;
    let casesWithActionUnnecessary = 0;
    let casesWithTickNoop = 0;
    let casesWithNoAgain = 0;
    let casesWithNoRandomReplayChecks = 0;
    let casesWithWinflowCleanChecks = 0;
    let casesWithCertifiedWakeMasks = 0;
    let objectBoundaryChecks = 0;
    let staticLayerBoundaryChecks = 0;
    let inertLayerBoundaryChecks = 0;
    let quantityBoundaryChecks = 0;
    let cardinalityBoundaryChecks = 0;
    let levelInvariantChecks = 0;
    let linearCountInvariantChecks = 0;
    let temporaryBoundaryChecks = 0;
    let neverAppearsBoundaryChecks = 0;
    let perLevelObjectUniverseChecks = 0;
    let cosmeticProjectionChecks = 0;
    let cosmeticRuleProjectionChecks = 0;
    let cosmeticRuleOptimizerProjectionChecks = 0;
    let inertCommandRuleSuppressionChecks = 0;
    let mergeProjectionChecks = 0;
    let actionUnnecessaryBoundaryChecks = 0;
    let tickNoopBoundaryChecks = 0;
    let noAgainBoundaryChecks = 0;
    let noRandomReplayChecks = 0;
    let winflowBoundaryChecks = 0;
    let winflowCleanWinconditionChecks = 0;
    let certifiedWakeMaskChecks = 0;
    let analysisUnavailableCount = 0;
    const entries = global.testdata.filter(entry => testMatchesFilter(entry[0], options.filter || null));

    if (entries.length === 0) {
        throw new Error(options.filter
            ? `No simulation tests matched filter ${JSON.stringify(options.filter)}`
            : 'No simulation tests were loaded');
    }

    progressLog(options, `static_analysis_runtime_contracts: running ${entries.length} simulation cases`);

    for (const [entryIndex, entry] of entries.entries()) {
        const testName = entry[0];
        const dataarray = entry[1];

        caseCount++;
        progressLog(options, `static_analysis_runtime_contracts: [${entryIndex + 1}/${entries.length}] ${testName}`);
        try {
            const result = runSimulationWithStaticChecks(testName, dataarray, { intraTurn: options.intraTurn });
            collectIntraTurn(result.intraTurn);
            if (result.staticObjectCount > 0) {
                casesWithStaticObjects++;
            }
            if (result.staticLayerCount > 0) {
                casesWithStaticLayers++;
            }
            if (result.inertLayerCount > 0) {
                casesWithInertLayers++;
            }
            if (result.constantQuantityObjectCount > 0) {
                casesWithConstantQuantityObjects++;
            }
            if (result.linearCountInvariantChecks > 0) {
                casesWithLinearCountInvariants++;
            }
            if (result.temporaryObjectCount > 0) {
                casesWithTemporaryObjects++;
            }
            if (result.neverAppearsObjectCount > 0) {
                casesWithNeverAppearsObjects++;
            }
            if (result.perLevelObjectUniverseChecks > 0) {
                casesWithPerLevelObjectUniverse++;
            }
            if (result.cosmeticObjectCount > 0) {
                casesWithCosmeticObjects++;
            }
            if (result.cosmeticRuleCount > 0) {
                casesWithCosmeticRules++;
            }
            if (result.inertCommandRuleCount > 0) {
                casesWithInertCommandRules++;
            }
            if (result.mergeAliasCount > 0) {
                casesWithMergeAliases++;
            }
            if (result.actionUnnecessaryProved) {
                casesWithActionUnnecessary++;
            }
            if (result.tickNoopProved) {
                casesWithTickNoop++;
            }
            if (result.noAgainProved) {
                casesWithNoAgain++;
            }
            if (result.noRandomReplayChecks > 0) {
                casesWithNoRandomReplayChecks++;
            }
            if (result.winflowCleanWinconditionChecks > 0) {
                casesWithWinflowCleanChecks++;
            }
            if (result.certifiedWakeMaskRuleCount > 0) {
                casesWithCertifiedWakeMasks++;
            }
            objectBoundaryChecks += result.objectBoundaryChecks;
            staticLayerBoundaryChecks += result.staticLayerBoundaryChecks;
            inertLayerBoundaryChecks += result.inertLayerBoundaryChecks;
            quantityBoundaryChecks += result.quantityBoundaryChecks;
            cardinalityBoundaryChecks += result.cardinalityBoundaryChecks;
            levelInvariantChecks += result.levelInvariantChecks;
            linearCountInvariantChecks += result.linearCountInvariantChecks;
            for (const key of Object.keys(countChecks)) countChecks[key] += result[key];
            temporaryBoundaryChecks += result.temporaryBoundaryChecks;
            neverAppearsBoundaryChecks += result.neverAppearsBoundaryChecks;
            perLevelObjectUniverseChecks += result.perLevelObjectUniverseChecks;
            cosmeticProjectionChecks += result.cosmeticProjectionChecks;
            cosmeticRuleProjectionChecks += result.cosmeticRuleProjectionChecks;
            cosmeticRuleOptimizerProjectionChecks += result.cosmeticRuleOptimizerProjectionChecks;
            inertCommandRuleSuppressionChecks += result.inertCommandRuleSuppressionChecks;
            mergeProjectionChecks += result.mergeProjectionChecks;
            actionUnnecessaryBoundaryChecks += result.actionUnnecessaryBoundaryChecks;
            tickNoopBoundaryChecks += result.tickNoopBoundaryChecks;
            noAgainBoundaryChecks += result.noAgainBoundaryChecks;
            noRandomReplayChecks += result.noRandomReplayChecks;
            winflowBoundaryChecks += result.winflowBoundaryChecks;
            winflowCleanWinconditionChecks += result.winflowCleanWinconditionChecks;
            certifiedWakeMaskChecks += result.certifiedWakeMaskChecks;
            if (result.analysisUnavailableReason) {
                analysisUnavailableCount++;
                progressLog(options, `static_analysis_runtime_contracts:   static analysis unavailable: ${result.analysisUnavailableReason}`);
            }
        } catch (error) {
            collectIntraTurn(error.runtimeCoverage && error.runtimeCoverage.intraTurn);
            failures.push(`ERROR: ${testName}: ${error.message}`);
        }
    }

    return {
        ok: failures.length === 0,
        caseCount,
        casesWithStaticObjects,
        casesWithStaticLayers,
        casesWithInertLayers,
        casesWithConstantQuantityObjects,
        casesWithLinearCountInvariants,
        casesWithTemporaryObjects,
        casesWithNeverAppearsObjects,
        casesWithPerLevelObjectUniverse,
        casesWithCosmeticObjects,
        casesWithCosmeticRules,
        casesWithInertCommandRules,
        casesWithMergeAliases,
        casesWithActionUnnecessary,
        casesWithTickNoop,
        casesWithNoAgain,
        casesWithNoRandomReplayChecks,
        casesWithWinflowCleanChecks,
        casesWithCertifiedWakeMasks,
        intraTurn: options.intraTurn ? intraTurn : null,
        objectBoundaryChecks,
        staticLayerBoundaryChecks,
        layerBoundaryChecks: staticLayerBoundaryChecks,
        inertLayerBoundaryChecks,
        quantityBoundaryChecks,
        cardinalityBoundaryChecks,
        levelInvariantChecks,
        linearCountInvariantChecks,
        ...countChecks,
        temporaryBoundaryChecks,
        neverAppearsBoundaryChecks,
        perLevelObjectUniverseChecks,
        cosmeticProjectionChecks,
        cosmeticRuleProjectionChecks,
        cosmeticRuleOptimizerProjectionChecks,
        inertCommandRuleSuppressionChecks,
        mergeProjectionChecks,
        actionUnnecessaryBoundaryChecks,
        tickNoopBoundaryChecks,
        noAgainBoundaryChecks,
        noRandomReplayChecks,
        winflowBoundaryChecks,
        winflowCleanWinconditionChecks,
        certifiedWakeMaskChecks,
        analysisUnavailableCount,
        failures,
    };
}

function main() {
    const options = parseArgs(process.argv);
    if (options.help) {
        console.log(usage());
        return 0;
    }

    const result = runAll({ ...options, progress: true });
    if (result.intraTurn) console.log(`static_analysis_intra_turn: ${JSON.stringify(result.intraTurn)}`);
    if (!result.ok) {
        console.error('static_analysis_runtime_contracts: failed');
        for (const failure of result.failures) {
            console.error(failure);
        }
        return 1;
    }

    console.log(
        `static_analysis_runtime_contracts: ok (${result.caseCount} cases, ${result.analysisUnavailableCount} analysis-unavailable, ${result.casesWithStaticObjects} with static objects, ${result.casesWithStaticLayers} with static layers, ${result.casesWithInertLayers} with inert layers, ${result.casesWithConstantQuantityObjects} with constant-quantity objects, ${result.casesWithLinearCountInvariants} with linear count invariants, ${result.casesWithTemporaryObjects} with temporary objects, ${result.casesWithNeverAppearsObjects} with never-appears objects, ${result.casesWithPerLevelObjectUniverse} with per-level object universes, ${result.casesWithCosmeticObjects} with projectable cosmetic objects, ${result.casesWithCosmeticRules} with cosmetic rules, ${result.casesWithInertCommandRules} with inert command rules, ${result.casesWithMergeAliases} with merge aliases, ${result.casesWithActionUnnecessary} with action-unnecessary, ${result.casesWithTickNoop} with tick-noop, ${result.casesWithNoAgain} with no-again, ${result.casesWithNoRandomReplayChecks} with no-random replay checks, ${result.casesWithWinflowCleanChecks} with winflow clean checks, ${result.casesWithCertifiedWakeMasks} with certified wake masks, ${result.objectBoundaryChecks} object-boundary checks, ${result.staticLayerBoundaryChecks} static-layer-boundary checks, ${result.inertLayerBoundaryChecks} inert-layer-boundary checks, ${result.quantityBoundaryChecks} quantity-boundary checks, ${result.cardinalityBoundaryChecks} cardinality-boundary checks, ${result.levelInvariantChecks} level-invariant checks, ${result.linearCountInvariantChecks} linear-count-invariant checks, ${result.weightedCountInvariantChecks} weighted-count-invariant checks, ${result.modularCountInvariantChecks} modular-count-invariant checks, ${result.regionalCountInvariantChecks} regional-count-invariant checks, ${result.temporaryBoundaryChecks} temporary-boundary checks, ${result.neverAppearsBoundaryChecks} never-appears-boundary checks, ${result.perLevelObjectUniverseChecks} per-level object-universe checks, ${result.cosmeticProjectionChecks} cosmetic-projection checks, ${result.cosmeticRuleProjectionChecks} cosmetic-rule-projection checks, ${result.cosmeticRuleOptimizerProjectionChecks} cosmetic-rule-optimizer checks, ${result.inertCommandRuleSuppressionChecks} inert-command-rule-suppression checks, ${result.mergeProjectionChecks} merge-projection checks, ${result.winflowBoundaryChecks} winflow-boundary checks, ${result.winflowCleanWinconditionChecks} winflow-clean-wincondition checks, ${result.certifiedWakeMaskChecks} certified wake-mask checks, ${result.actionUnnecessaryBoundaryChecks} action-unnecessary-boundary checks, ${result.tickNoopBoundaryChecks} tick-noop-boundary checks, ${result.noAgainBoundaryChecks} no-again checks, ${result.noRandomReplayChecks} no-random replay checks)`
    );
    return 0;
}

if (require.main === module) {
    try {
        process.exitCode = main();
    } catch (error) {
        console.error(error.stack || error.message);
        process.exitCode = 1;
    }
}

module.exports = {
    ANALYSIS_UNAVAILABLE_TESTS,
    MAX_AGAIN_DRAIN_STEPS,
    boardIdentity,
    engineObjectName,
    firstLayerSnapshotDifference,
    firstProbeDifference,
    firstQuantityDifference,
    firstReplayTraceDifference,
    firstSnapshotDifference,
    firstTemporaryPresence,
    ensureRuntimeLoaded,
    layerOccupancySnapshot,
    loadRuntimeContractFixtures,
    objectCountSnapshot,
    parseArgs,
    projectStoredLevelState,
    replayInputSpecializationTrace,
    replayFinalSerializedLevel,
    runAll,
    runSimulationWithStaticChecks,
    snapshotLayers,
    snapshotObjectCounts,
    snapshotStaticObjects,
    staticContractForSource,
};
