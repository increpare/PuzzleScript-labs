#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const {
    ensureRuntimeLoaded,
    projectStoredLevelState,
    replayFinalSerializedLevel,
    runSimulationWithStaticChecks,
    staticContractForSource,
} = require('./run_static_analysis_runtime_contracts_node');

ensureRuntimeLoaded();

let certifiedWakePrune = {};
try {
    certifiedWakePrune = require('./lib/certified_wake_prune');
} catch (_error) {
    certifiedWakePrune = {};
}

function loadStaticAnalysisFixtureSource(...parts) {
    return fs.readFileSync(path.join(__dirname, 'static_analysis_testdata', ...parts), 'utf8');
}

function loadStaticAnalysisFixtureJson(...parts) {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'static_analysis_testdata', ...parts), 'utf8'));
}

function runRuntimeContractFixture(testName, stem) {
    const source = loadStaticAnalysisFixtureSource('runtime_contracts', `${stem}.txt`);
    const payload = loadStaticAnalysisFixtureJson('runtime_contracts', `${stem}.json`);
    return runSimulationWithStaticChecks(testName, [
        source,
        payload.inputs,
        payload.expectedFinalLevel,
        payload.targetLevel === undefined ? 0 : payload.targetLevel,
        payload.randomSeed === undefined ? null : payload.randomSeed,
        payload.expectedSounds === undefined ? null : payload.expectedSounds,
    ]);
}

const sokoban = global.testdata.find(entry => entry[0] === 'sokoban with win condition');
assert.ok(sokoban, 'sokoban fixture should be available');
const autowin = global.testdata.find(entry => entry[0] === 'Autowin');
assert.ok(autowin, 'Autowin fixture should be available');

const result = runSimulationWithStaticChecks(sokoban[0], sokoban[1], { probeActionCandidates: true });

assert.strictEqual(result.staticObjectCount, 3, 'sokoban should have three static objects');
assert.strictEqual(result.staticLayerCount, 2, 'sokoban should have two static layers');
assert.strictEqual(result.inertLayerCount, 1, 'sokoban should have one inert collision layer');
assert.strictEqual(result.constantQuantityObjectCount, 5, 'sokoban should have five constant-quantity objects');
assert.strictEqual(result.actionUnnecessaryProved, false);
assert.strictEqual(result.actionUnnecessaryCandidate, true);
assert.strictEqual(result.tickNoopProved, true, 'sokoban should have no autonomous tick rules');
assert.strictEqual(result.noAgainProved, true, 'sokoban should have no AGAIN rules');
assert.strictEqual(result.noRandomProved, true, 'sokoban should have no random rules or random RHS objects');
assert.ok(result.certifiedWakeMaskRuleCount > 0, 'sokoban should expose certified wake-mask rule contracts');
assert.ok(
    result.certifiedWakeMaskChecks >= result.certifiedWakeMaskRuleCount * 4,
    'certified wake-mask checks should cover runtime read/write masks'
);
assert.ok(
    result.quantityBoundaryChecks > result.objectBoundaryChecks,
    'quantity checks should include movable constant-quantity objects'
);
assert.ok(
    result.staticLayerBoundaryChecks > 0,
    'static layer checks should include stable replay boundaries'
);
assert.ok(
    result.inertLayerBoundaryChecks > 0,
    'inert layer checks should include stable replay boundaries'
);
assert.ok(
    result.actionUnnecessaryBoundaryChecks > 0,
    'action-unnecessary checks should probe action at stable replay boundaries'
);
assert.ok(
    result.tickNoopBoundaryChecks > 0,
    'tick-noop checks should probe no-input ticks at stable replay boundaries'
);
assert.ok(
    result.noAgainBoundaryChecks > 0,
    'no-again checks should include replay boundaries'
);
assert.ok(
    result.noRandomReplayChecks > 0,
    'no-random checks should compare replay boundaries under an alternate seed'
);

const karamellSource = loadStaticAnalysisFixtureSource('..', 'solver_tests', 'karamell.txt');
const karamellContract = staticContractForSource(karamellSource, 'karamell certified wake prune');
if (typeof resetParserErrorState === 'function') {
    resetParserErrorState();
}
compile(['loadLevel', 0], karamellSource, 'solver:karamell-certified-wake-prune:0');
assert.strictEqual(
    typeof certifiedWakePrune.attachCertifiedWakeMasksToRuntimeRules,
    'function',
    'certified wake-mask pruning should expose a runtime attachment helper'
);
const karamellAttach = certifiedWakePrune.attachCertifiedWakeMasksToRuntimeRules(
    state,
    karamellContract.staticAnalysisReport,
    karamellContract.certifiedWakeMaskFacts
);
assert.ok(karamellAttach.complete, 'karamell certified wake-mask attachment should map every runtime rule');
assert.ok(karamellAttach.attachedRuleCount > 0, 'karamell certified wake-mask attachment should attach runtime rules');
assert.ok(
    state.rules[21][0].certifiedReadMovements.anyBitsInCommon(state.rules[21][4].certifiedWriteMovements),
    'karamell line 444 moving reader should be woken by line 448 directional propagation'
);
assert.ok(
    state.rules[21][2].certifiedReadMovements.anyBitsInCommon(state.rules[21][4].certifiedWriteMovements),
    'karamell line 446 moving reader should be woken by line 448 directional propagation'
);

const initialProbeSource = [
    'title Initial Probe Coverage',
    '',
    '========',
    'OBJECTS',
    '========',
    '',
    'Background',
    'Black',
    '',
    'Player',
    'White',
    '',
    'Goal',
    'Yellow',
    '',
    '=======',
    'LEGEND',
    '=======',
    '',
    '. = Background',
    'P = Player',
    'G = Goal',
    '',
    '=======',
    'SOUNDS',
    '=======',
    '',
    '================',
    'COLLISIONLAYERS',
    '================',
    '',
    'Background',
    'Goal',
    'Player',
    '',
    '======',
    'RULES',
    '======',
    '',
    '==============',
    'WINCONDITIONS',
    '==============',
    '',
    'Some Player On Goal',
    '',
    '=======',
    'LEVELS',
    '=======',
    '',
    'P',
].join('\n');
const initialProbeExpected = replayFinalSerializedLevel('initial probe coverage', initialProbeSource, []);
const initialProbe = runSimulationWithStaticChecks('initial probe coverage', [
    initialProbeSource,
    [],
    initialProbeExpected,
], { probeActionCandidates: true });

assert.strictEqual(initialProbe.actionUnnecessaryProved, false);
assert.strictEqual(initialProbe.actionUnnecessaryCandidate, true);
// One true clause does not make the initial board terminal. Force a probe
// of the direction-coverage hypothesis that used to pass unchecked.
const partialWin = require('../../docs/solver-forensics/2026-12-20-static-analysis-audit.json').cases.partial;
assert.throws(() => runSimulationWithStaticChecks('partial win', [
    partialWin.source, [], partialWin.probe.final_board, 0, partialWin.probe.seed,
], { probeActionCandidates: true }), /action-unnecessary claim violated/);
assert.strictEqual(initialProbe.tickNoopProved, true, 'empty fixture should prove tick noop');
assert.strictEqual(
    initialProbe.actionUnnecessaryBoundaryChecks,
    1,
    'action-unnecessary probes should include the freshly loaded initial boundary'
);
assert.strictEqual(
    initialProbe.tickNoopBoundaryChecks,
    1,
    'tick-noop probes should include the freshly loaded initial boundary'
);

const cosmeticDependencyLines = [
    'title Cosmetic Rule Dependency',
    '',
    '========',
    'OBJECTS',
    '========',
    '',
    'Background',
    'Black',
    '',
    'Player',
    'White',
    '',
    'Hole',
    'Gray',
    '',
    'HoleTop',
    'Blue',
    '',
    'HoleTopGrass1',
    'Green',
    '',
    'HoleTopGrass2',
    'LightGreen',
    '',
    'DustSpawn',
    'Red',
    '',
    '=======',
    'LEGEND',
    '=======',
    '',
    '. = Background',
    'P = Player',
    'H = Hole',
    'd = DustSpawn',
    'HoleTopGrass = HoleTopGrass1 or HoleTopGrass2',
    '',
    '=======',
    'SOUNDS',
    '=======',
    '',
    '================',
    'COLLISIONLAYERS',
    '================',
    '',
    'Background',
    'Player',
    'Hole',
    'HoleTop, HoleTopGrass',
    'DustSpawn',
    '',
    '======',
    'RULES',
    '======',
    '',
    'late up [ Hole | no Hole ] -> [ Hole HoleTop | ]',
    'late up [ HoleTop | DustSpawn ] -> [ random HoleTopGrass | DustSpawn ]',
    '',
    '==============',
    'WINCONDITIONS',
    '==============',
    '',
    'Some Player',
    '',
    '=======',
    'LEVELS',
    '=======',
    '',
    'PHd',
];
const cosmeticDependencySource = cosmeticDependencyLines.join('\n');
const cosmeticDependencyContract = staticContractForSource(cosmeticDependencySource, 'cosmetic dependency');
const cosmeticWriterLine = cosmeticDependencyLines.indexOf('late up [ Hole | no Hole ] -> [ Hole HoleTop | ]') + 1;
assert.ok(
    !cosmeticDependencyContract.cosmeticRuleSourceLines.includes(cosmeticWriterLine),
    'cosmetic rules whose writes are read by kept rules should not be independently suppressed'
);

const cosmeticWallProjectionSource = [
    'title Cosmetic Wall Projection',
    '',
    '========',
    'OBJECTS',
    '========',
    '',
    'Background',
    'LightGreen',
    '',
    'Wall',
    'Brown',
    '',
    'Sally',
    'Red',
    '',
    'Jad',
    'White',
    '',
    'Player',
    'Yellow',
    '',
    'Love',
    'Pink',
    '',
    '=======',
    'LEGEND',
    '=======',
    '',
    '. = Background',
    '# = Wall',
    'S = Sally',
    'J = Jad',
    'P = Player',
    '',
    '=======',
    'SOUNDS',
    '=======',
    '',
    '================',
    'COLLISIONLAYERS',
    '================',
    '',
    'Background',
    'Sally, Wall, Jad',
    'Player',
    'Love',
    '',
    '======',
    'RULES',
    '======',
    '',
    '[ Sally | ... | Player ] -> [ > Sally | ... | Player ]',
    '[ Sally | | Jad ] -> [ Sally | Love | Jad ]',
    'right [ > Sally ] [ Jad ] -> [ > Sally ] [ < Jad ]',
    'right [ > Sally | Jad ] -> [ > Sally | > Jad ]',
    'vertical [ > Sally ] [ Jad ] -> [ > Sally ] [ > Jad ]',
    '',
    '==============',
    'WINCONDITIONS',
    '==============',
    '',
    '=======',
    'LEVELS',
    '=======',
    '',
    '########',
    '#......#',
    '#..P...#',
    '#.S..J.#',
    '#......#',
    '#......#',
    '########',
].join('\n');
const cosmeticWallProjectionInputs = [
    3, 0, 0, 2, 3, 3, 'restart', 2, 3, 1,
    4, 4, 2, 3, 2, 1, 2, 1, 1, 3,
    2, 0, 2, 4, 1, 2, 4, 0, 2, 4,
];
const cosmeticWallProjectionExpected = replayFinalSerializedLevel(
    'cosmetic wall projection',
    cosmeticWallProjectionSource,
    cosmeticWallProjectionInputs
);
assert.doesNotThrow(() => runSimulationWithStaticChecks('cosmetic wall projection', [
    cosmeticWallProjectionSource,
    cosmeticWallProjectionInputs,
    cosmeticWallProjectionExpected,
]));

const textModeGuardSource = [
    'title Text Mode ProcessInput Guard',
    '',
    '========',
    'OBJECTS',
    '========',
    '',
    'Background',
    'Black',
    '',
    'Player',
    'White',
    '',
    'Wall',
    'Gray',
    '',
    '=======',
    'LEGEND',
    '=======',
    '',
    '. = Background',
    'P = Player',
    '# = Wall',
    '',
    '=======',
    'SOUNDS',
    '=======',
    '',
    '================',
    'COLLISIONLAYERS',
    '================',
    '',
    'Background',
    'Player, Wall',
    '',
    '======',
    'RULES',
    '======',
    '',
    'rigid [ > Player | Wall ] -> [ > Player | > Wall ]',
    '',
    '==============',
    'WINCONDITIONS',
    '==============',
    '',
    'Some Player',
    'No Alias',
    '',
    '=======',
    'LEVELS',
    '=======',
    '',
    'message hello',
    '',
    'P#.',
].join('\n');

levelString = textModeGuardSource;
compile(['loadLevel', 0], textModeGuardSource, 'text-mode-guard');
assert.strictEqual(textMode, true, 'message level should leave the engine in text mode');
assert.strictEqual(titleScreen, false, 'message level should not be the title screen');
assert.doesNotThrow(() => {
    assert.strictEqual(processInput(3), false, 'processInput should ignore message-level input');
});
assert.strictEqual(textMode, true, 'message-level input should leave text mode untouched');

levelString = textModeGuardSource;
compile(['restart'], textModeGuardSource, 'title-screen-guard');
assert.strictEqual(titleScreen, true, 'restart should leave the title screen showing');
assert.strictEqual(textMode, true, 'title screen is text mode');
assert.doesNotThrow(() => {
    assert.strictEqual(processInput(4), false, 'processInput should ignore title-screen input');
});
assert.strictEqual(titleScreen, true, 'title-screen input should leave the title screen untouched');

const autowinResult = runSimulationWithStaticChecks(autowin[0], autowin[1]);
assert.strictEqual(autowinResult.actionUnnecessaryProved, true, 'Autowin should prove action-unnecessary');
assert.ok(
    autowinResult.actionUnnecessaryBoundaryChecks > 0,
    'action-unnecessary checks should ignore pre-existing message text while probing solver state'
);

const noactionActionRuleSource = loadStaticAnalysisFixtureSource(
    'movement_action',
    'action-noop-noaction-metadata.txt'
);

const noactionActionRule = runSimulationWithStaticChecks('noaction action rule', [
    noactionActionRuleSource,
    ['TICK'],
    'background player:0,background:1,\n',
]);

assert.strictEqual(
    noactionActionRule.actionUnnecessaryProved,
    true,
    'noaction metadata should prove user action input is unnecessary even when action rules exist'
);

const restartBoundary = runRuntimeContractFixture(
    'quantity semantic restart boundary',
    'quantity-semantic-restart-boundary'
);

assert.ok(
    restartBoundary.quantityBoundaryChecks > 0,
    'semantic restart regression should exercise quantity contract checks before restart'
);

const temporaryBoundary = runRuntimeContractFixture('temporary boundary', 'temporary-boundary');

assert.strictEqual(temporaryBoundary.temporaryObjectCount, 1, 'temporary fixture should have one temporary object');
assert.ok(
    temporaryBoundary.temporaryBoundaryChecks > 0,
    'temporary checks should run for temporary objects'
);

const cosmeticProjection = runRuntimeContractFixture('cosmetic projection', 'cosmetic-projection');

assert.strictEqual(cosmeticProjection.cosmeticObjectCount, 1, 'cosmetic fixture should have one cosmetic object');
assert.strictEqual(
    cosmeticProjection.cosmeticProjectionChecks,
    1,
    'cosmetic checks should compare final projected replay states'
);

const neverAppears = runRuntimeContractFixture('never appears', 'never-appears');

assert.strictEqual(neverAppears.neverAppearsObjectCount, 1, 'never-appears fixture should have one never-appearing object');
assert.ok(
    neverAppears.neverAppearsBoundaryChecks > 0,
    'never-appears checks should run for absent uncreated objects'
);

const cosmeticRuleProjection = runRuntimeContractFixture(
    'cosmetic rule projection',
    'cosmetic-rule-projection'
);

assert.ok(
    cosmeticRuleProjection.cosmeticRuleCount > 0,
    'cosmetic rule fixture should have at least one cosmetic rule'
);
assert.strictEqual(
    cosmeticRuleProjection.cosmeticRuleProjectionChecks,
    1,
    'cosmetic rule checks should compare final projections after suppressing cosmetic rules'
);

const inertCommandRule = runRuntimeContractFixture('inert command rule', 'inert-command-rule');

assert.ok(
    inertCommandRule.inertCommandRuleCount > 0,
    'inert command fixture should have at least one inert command-only rule'
);
assert.strictEqual(
    inertCommandRule.inertCommandRuleSuppressionChecks,
    1,
    'inert command checks should compare final solver state after suppressing inert command-only rules'
);

const winflowCache = runRuntimeContractFixture('winflow cache', 'winflow-cache');

assert.strictEqual(
    winflowCache.winflowWinconditionCount,
    2,
    'winflow fixture should expose both winconditions to the runtime contract'
);
assert.strictEqual(
    winflowCache.winflowCleanWinconditionChecks,
    1,
    'winflow checks should keep unrelated winconditions cached across a rule application'
);

const winflowReadableMovementSource = [
    'title Winflow Readable Movement Token',
    '',
    '========',
    'OBJECTS',
    '========',
    '',
    'Background',
    'Black',
    '',
    'Player',
    'White',
    '',
    'Goal',
    'Green',
    '',
    '=======',
    'LEGEND',
    '=======',
    '',
    '. = Background',
    'P = Player',
    'G = Goal',
    '',
    '=======',
    'SOUNDS',
    '=======',
    '',
    '================',
    'COLLISIONLAYERS',
    '================',
    '',
    'Background',
    'Goal',
    'Player',
    '',
    '======',
    'RULES',
    '======',
    '',
    '==============',
    'WINCONDITIONS',
    '==============',
    '',
    'No Player On Goal',
    '',
    '=======',
    'LEVELS',
    '=======',
    '',
    'PG',
].join('\n');
const winflowReadableMovementExpected = replayFinalSerializedLevel(
    'winflow readable movement token expected',
    winflowReadableMovementSource,
    ['R']
);
const winflowReadableMovement = runSimulationWithStaticChecks('winflow readable movement token', [
    winflowReadableMovementSource,
    ['R'],
    winflowReadableMovementExpected,
]);
assert.strictEqual(
    winflowReadableMovement.winflowCleanWinconditionChecks,
    0,
    'readable movement tokens should dirty all winflow cache entries like numeric movement tokens'
);

const mergeProjection = runRuntimeContractFixture('merge projection', 'merge-projection');

assert.ok(
    mergeProjection.mergeAliasCount > 0,
    'merge fixture should have at least one object alias folded by the optimizer'
);
assert.strictEqual(
    mergeProjection.mergeProjectionChecks,
    1,
    'merge checks should compare final canonical snapshots after optimizer alias folding'
);

const cosmeticRuleLocalContractLines = [
    'title Cosmetic Rule Local Contract',
    '',
    '========',
    'OBJECTS',
    '========',
    '',
    'Background',
    'Black',
    '',
    'Player',
    'White',
    '',
    'DustA',
    'Red',
    '',
    'DustB',
    'Blue',
    '',
    '=======',
    'LEGEND',
    '=======',
    '',
    '. = Background',
    'P = Player',
    '',
    '=======',
    'SOUNDS',
    '=======',
    '',
    '================',
    'COLLISIONLAYERS',
    '================',
    '',
    'Background',
    'Player',
    'DustA, DustB',
    '',
    '======',
    'RULES',
    '======',
    '',
    '[ Player ] -> [ Player ] again',
    '[ DustA ] -> [ DustB ]',
    '',
    '==============',
    'WINCONDITIONS',
    '==============',
    '',
    '=======',
    'LEVELS',
    '=======',
    '',
    'P',
];
const cosmeticRuleLocalContract = staticContractForSource(
    cosmeticRuleLocalContractLines.join('\n'),
    'cosmetic rule local contract'
);
const cosmeticOnlyRuleLine = cosmeticRuleLocalContractLines.indexOf('[ DustA ] -> [ DustB ]') + 1;
assert.deepStrictEqual(
    cosmeticRuleLocalContract.cosmeticRuleSourceLines,
    [cosmeticOnlyRuleLine],
    'runtime cosmetic-rule suppression should use the local contract oracle even when optimizer gating rejects the pass'
);
assert.deepStrictEqual(
    cosmeticRuleLocalContract.optimizerCosmeticRuleSourceLines,
    [],
    'optimizer cosmetic-rule source lines should still reflect optimizer gating'
);

const probeRestoreSource = [
    'title Probe Restore Seed',
    '',
    '========',
    'OBJECTS',
    '========',
    '',
    'Background',
    'Black',
    '',
    'Player',
    'White',
    '',
    'Goal',
    'Green',
    '',
    '=======',
    'LEGEND',
    '=======',
    '',
    '. = Background',
    'P = Player',
    'G = Goal',
    '',
    '=======',
    'SOUNDS',
    '=======',
    '',
    '================',
    'COLLISIONLAYERS',
    '================',
    '',
    'Background',
    'Goal',
    'Player',
    '',
    '======',
    'RULES',
    '======',
    '',
    '[ ACTION Player ] -> [ RIGHT Player ]',
    '',
    '==============',
    'WINCONDITIONS',
    '==============',
    '',
    'All Player On Goal',
    '',
    '=======',
    'LEVELS',
    '=======',
    '',
    'PG',
    '',
    'P.',
].join('\n');
const probeRestoreExpected = replayFinalSerializedLevel('probe restore seed expected', probeRestoreSource, [], {
    randomSeed: 'probe-seed',
});
runSimulationWithStaticChecks('probe restore seed', [
    probeRestoreSource,
    [],
    probeRestoreExpected,
    0,
    'probe-seed',
    null,
]);
assert.strictEqual(
    loadedLevelSeed,
    'probe-seed',
    'speculative action probes should restore loadedLevelSeed after loading another level'
);

assert.strictEqual(
    typeof projectStoredLevelState,
    'function',
    'stored-level projection helper should be available to test diff-backed undo entries'
);
const storedProjectionSource = [
    'title Stored Projection Diff',
    '',
    '========',
    'OBJECTS',
    '========',
    '',
    'Background',
    'Black',
    '',
    'Player',
    'White',
    '',
    'Dust',
    'Red',
    '',
    '=======',
    'LEGEND',
    '=======',
    '',
    '. = Background',
    'P = Player',
    '',
    '=======',
    'SOUNDS',
    '=======',
    '',
    '================',
    'COLLISIONLAYERS',
    '================',
    '',
    'Background',
    'Player',
    'Dust',
    '',
    '======',
    'RULES',
    '======',
    '',
    '==============',
    'WINCONDITIONS',
    '==============',
    '',
    '=======',
    'LEVELS',
    '=======',
    '',
    'P',
].join('\n');
levelString = storedProjectionSource;
compile(['loadLevel', 0], storedProjectionSource, 'stored-projection-diff');
const dustMask = new BitVec(STRIDE_OBJ);
dustMask.ibitset(state.objects.dust.id);
const largeBefore = {
    dat: new Int32Array(1056 * STRIDE_OBJ),
    width: 33,
    height: 32,
    oldflickscreendat: [],
};
const largeAfter = {
    dat: new Int32Array(1056 * STRIDE_OBJ),
    width: 33,
    height: 32,
    oldflickscreendat: [],
};
largeBefore.dat[5] = dustMask.data[0];
const diffStoredLevel = consolidateDiff(largeBefore, largeAfter);
assert.strictEqual(diffStoredLevel.diff, true, 'large stored level should use compact diff encoding');
assert.strictEqual(diffStoredLevel.dat[0], 5, 'test fixture should place diff payload after a header with mask-overlapping bits');
projectStoredLevelState(diffStoredLevel, dustMask);
assert.strictEqual(diffStoredLevel.dat[0], 5, 'projecting a diff must not corrupt its start-index header');
assert.strictEqual(diffStoredLevel.dat[2], 0, 'projecting a diff should clear projected objects from diff payload words');

const randomFinalParitySkipSource = [
    'title Random Final Parity Skip',
    '',
    '========',
    'OBJECTS',
    '========',
    '',
    'Background',
    'Black',
    '',
    'Player',
    'White',
    '',
    'Alpha',
    'Red',
    '',
    'Beta',
    'Blue',
    '',
    '=======',
    'LEGEND',
    '=======',
    '',
    '. = Background',
    'P = Player',
    '',
    '=======',
    'SOUNDS',
    '=======',
    '',
    '================',
    'COLLISIONLAYERS',
    '================',
    '',
    'Background',
    'Player',
    'Alpha, Beta',
    '',
    '======',
    'RULES',
    '======',
    '',
    'random [ Player ] -> [ Player Alpha ]',
    '',
    '==============',
    'WINCONDITIONS',
    '==============',
    '',
    'Some Player',
    '',
    '=======',
    'LEVELS',
    '=======',
    '',
    'P',
].join('\n');
const randomFinalParitySkip = runSimulationWithStaticChecks('random final parity skip', [
    randomFinalParitySkipSource,
    [4],
    'intentionally stale expected final level\n',
    0,
    123,
    null,
]);
assert.strictEqual(
    randomFinalParitySkip.noRandomProved,
    false,
    'random fixture should disable final replay parity checks'
);

const randomSolverProjectionSkipSource = [
    'title Random Solver Projection Skip',
    '',
    '========',
    'OBJECTS',
    '========',
    '',
    'Background',
    'Black',
    '',
    'Player',
    'White',
    '',
    'AliasA',
    'Red',
    '',
    'AliasB',
    'Blue',
    '',
    'Noise1',
    'Green',
    '',
    'Noise2',
    'Yellow',
    '',
    '=======',
    'LEGEND',
    '=======',
    '',
    '. = Background',
    'P = Player',
    'n = Noise1',
    'Alias = AliasA or AliasB',
    '',
    '=======',
    'SOUNDS',
    '=======',
    '',
    'sfx0 123456',
    '',
    '================',
    'COLLISIONLAYERS',
    '================',
    '',
    'Background',
    'Player',
    'AliasA, AliasB',
    'Noise1, Noise2',
    '',
    '======',
    'RULES',
    '======',
    '',
    '[ Player ] -> sfx0',
    'random [ Noise1 ] -> [ Noise2 ]',
    '',
    '==============',
    'WINCONDITIONS',
    '==============',
    '',
    'Some Player',
    'No Alias',
    '',
    '=======',
    'LEVELS',
    '=======',
    '',
    'Pn',
].join('\n');
const randomSolverProjectionSkip = runSimulationWithStaticChecks('random solver projection skip', [
    randomSolverProjectionSkipSource,
    [4],
    'intentionally stale expected final level\n',
    0,
    123,
    null,
]);
assert.strictEqual(
    randomSolverProjectionSkip.noRandomProved,
    false,
    'random solver-projection fixture should not prove no-random'
);
assert.ok(
    randomSolverProjectionSkip.inertCommandRuleCount > 0,
    'random solver-projection fixture should still report inert command-only rules'
);
assert.ok(
    randomSolverProjectionSkip.mergeAliasCount > 0,
    'random solver-projection fixture should still report merge aliases'
);
assert.strictEqual(
    randomSolverProjectionSkip.inertCommandRuleSuppressionChecks,
    0,
    'random games should skip inert-command replay projection checks'
);
assert.strictEqual(
    randomSolverProjectionSkip.mergeProjectionChecks,
    0,
    'random games should skip merge replay projection checks'
);

// Cardinality and property-quantity checks must reject false claims.
{
    const { runtimeFailureClaims } = require('./static_analysis_dynamic_coverage');
    const source = loadStaticAnalysisFixtureSource('runtime_contracts', 'cardinality.txt');
    const payload = loadStaticAnalysisFixtureJson('runtime_contracts', 'cardinality.json');
    const data = [source, payload.inputs, payload.expectedFinalLevel, 0, null, null];
    const contract = staticContractForSource(source, 'cardinality');
    assert.deepStrictEqual(
        contract.cardinalityContracts.map(item => `${item.kind}:${item.name}:${item.exactlyOne}`).sort(),
        ['object:Background:false', 'object:Wall:true', 'property:Player:true'],
        'cardinality covers the positive background count, the Player property and the lone Wall'
    );
    const falseMinimum = Object.assign({}, contract, {
        cardinalityContracts: [{ kind: 'object', name: 'PlayerR', objects: ['PlayerR'], atLeastOne: true, atMostOne: false }],
    });
    assert.throws(
        () => runSimulationWithStaticChecks('false minimum', data, { staticContract: falseMinimum }),
        error => runtimeFailureClaims(error.message)[0] === 'object.quantity.at_least_one'
    );
    for (const [claim, mutate] of [
        ['min_count', v => { v.quantity.find(q => q.name === 'Wall').min_count = 2; }],
        ['max_count', v => { v.quantity.find(q => q.name === 'Wall').max_count = 0; }],
        ['constant_win_truth', v => { v.constant_win_truth[0].value = true; }],
        ['vacuous_all', v => { v.constant_win_truth[0].vacuous_all = true; }],
    ]) {
        const altered = staticContractForSource(source, 'bad level facts');
        mutate(altered.staticAnalysisReport.facts.level_invariants[0].value);
        assert.throws(() => runSimulationWithStaticChecks('bad level facts', data, { staticContract: altered }),
            new RegExp('level invariant violated: ' + claim));
    }
    const falseCardinality = Object.assign({}, contract, {
        cardinalityContracts: [{ kind: 'property', name: 'PlayerOrWall', objects: ['PlayerL', 'PlayerR', 'Wall'], exactlyOne: false }],
    });
    assert.throws(
        () => runSimulationWithStaticChecks('false cardinality', data, { staticContract: falseCardinality }),
        error => /cardinality claim violated/.test(error.message)
            && runtimeFailureClaims(error.message)[0] === 'property.quantity.at_most_one',
        'a group holding two objects must fail its at-most-one claim'
    );
    const falseZero = Object.assign({}, contract, {
        cardinalityContracts: [{ kind: 'object', name: 'Wall', objects: ['Wall'], exactlyOne: false, exactlyZero: true }],
    });
    assert.throws(
        () => runSimulationWithStaticChecks('false exactly zero', data, { staticContract: falseZero }),
        error => /cardinality claim violated/.test(error.message)
            && runtimeFailureClaims(error.message)[0] === 'object.quantity.exactly_zero',
        'a wall on the board must fail an exactly-zero claim'
    );
    const falseGroupQuantity = Object.assign({}, contract, {
        groupQuantityContracts: [{ id: 'property LeftOnly', name: 'LeftOnly', objects: ['PlayerL'], neverIncreases: false, neverDecreases: true }],
    });
    assert.throws(
        () => runSimulationWithStaticChecks('false group quantity', data, { staticContract: falseGroupQuantity }),
        error => /property quantity monotonicity claim violated/.test(error.message)
            && runtimeFailureClaims(error.message)[0] === 'property.quantity.never_decreases',
        'turning right removes the only PlayerL, so never-decreases must fail'
    );
}

// Supply claims independently of the analyser. Moving right converts Amber to
// Blue. The different-sized boards have different wall counts and a message
// between them, so using the wrong level or transposing cells is observable.
{
    const { inventoryClaims, addRuntimeCoverage } = require('./static_analysis_dynamic_coverage');
    const source = `title Runtime count probes

objects

Background
black

Player
white

Wall
grey

Amber
yellow

Blue
blue

legend
. = Background
# = Wall
P = Player and Amber
Q = Player and Blue

sounds

collisionlayers
Background
Player, Wall
Amber, Blue

rules
[ right Player Amber ] -> [ right Player Blue ]

winconditions
No Wall

levels
P.#.
..#.

message Next

.#..
.#.Q
.#..
`;
    // The default runtime filter must request all three analyses. Splitting
    // one Amber into two Blues preserves 2*Amber+Blue and Blue modulo 2.
    // The Wall column separates the Player's connected component.
    const split = source.replace('[ right Player Amber ] -> [ right Player Blue ]',
        'right [ Amber | no Amber no Blue ] -> [ Blue | Blue ]');
    const moves = ['right', 'right', 'undo', 'restart'];
    const end = replayFinalSerializedLevel('split', split, moves, { randomSeed: 35 });
    const generated = runSimulationWithStaticChecks('split', [split, moves, end, 0, 35]);
    for (const kind of ['weighted', 'modular', 'regional']) {
        assert.ok(generated[`${kind}CountInvariantChecks`] >= moves.length + 1, `${kind} facts checked by default`);
    }

    const contract = staticContractForSource(source, 'count probes');
    const facts = contract.staticAnalysisReport.facts;
    const levels = (first, last) => [{ level_index: 0, value: first }, { level_index: 2, value: last }];
    const terms = (amber, blue, wall) => [
        { object: 'Amber', coefficient: amber }, { object: 'Blue', coefficient: blue },
        { object: 'Wall', coefficient: wall },
    ];
    const weighted = {
        id: 'weighted', status: 'proved',
        value: { invariant: 'weighted_count', terms: terms(-2, -2, 3), levels: levels(4, 7) },
    };
    const modular = {
        id: 'modular', status: 'proved',
        value: { invariant: 'count_modulo', terms: terms(-1, 4, -1), modulus: 5, levels: levels(2, 1) },
    };
    const rows = {
        id: 'rows', status: 'proved', subjects: { objects: ['Player'], layers: [1] },
        value: { invariant: 'row_count_preserved', levels: [
            { level_index: 0, counts: [1, 0] }, { level_index: 2, counts: [0, 1, 0] },
        ] },
    };
    const columns = {
        id: 'columns', status: 'proved', subjects: { objects: ['Wall'], layers: [1] },
        value: { invariant: 'column_count_preserved', levels: [
            { level_index: 0, counts: [0, 0, 2, 0] }, { level_index: 2, counts: [0, 3, 0, 0] },
        ] },
    };
    const components = {
        id: 'components', status: 'proved', subjects: { objects: ['Player'], layers: [1], levels: [0] },
        value: {
            invariant: 'component_count_preserved', barriers: ['Wall'], component_count: 2,
            component_by_cell: [0, 0, 0, 0, -1, -1, 1, 1], levels: [{ level_index: 0, counts: [1, 0] }],
        },
    };
    facts.weighted_count_invariants = [weighted, { ...weighted, status: 'candidate' }];
    facts.modular_count_invariants = [modular, { ...modular, status: 'rejected' }];
    facts.regional_count_invariants = [rows, columns, components];
    function run(targetLevel, inputs) {
        const expected = replayFinalSerializedLevel('count probes', source, inputs, { targetLevel, randomSeed: 35 });
        return runSimulationWithStaticChecks('count probes', [source, inputs, expected, targetLevel, 35],
            { staticContract: contract });
    }
    const first = run(0, ['right', 'undo', 'right', 'restart']);
    const last = run(2, ['left']);
    weighted.value.levels.push({ level_index: 1, value: 100 }); // A message can leave a stale board visible.
    const message = run(1, []);
    weighted.value.levels.pop();
    const coverage = addRuntimeCoverage(inventoryClaims(contract.staticAnalysisReport), first);
    for (const [kind, firstChecks, lastChecks] of [['weighted', 5, 2], ['modular', 5, 2], ['regional', 15, 4]]) {
        const key = `${kind}CountInvariantChecks`;
        assert.strictEqual(first[key], firstChecks);
        assert.strictEqual(last[key], lastChecks);
        assert.strictEqual(message[key], 0);
        assert.strictEqual(coverage.find(row => row.id === `fact.${kind}_count_invariants`).checks, firstChecks);
    }
    function expectViolation(kind, inputs, where) {
        const id = `fact.${kind}_count_invariants`;
        assert.throws(() => run(0, inputs), error =>
            error.certificate === id && error.message.includes(where)
            && error.runtimeCoverage.failureClaims.includes(id)
            && error.runtimeCoverage[`${kind}CountInvariantChecks`] > 0);
    }
    for (const [kind, fact] of [['weighted', weighted], ['modular', modular]]) {
        fact.value.levels[0].value++;
        expectViolation(kind, [], 'at start');
        fact.value.levels[0].value--;
        fact.value.terms[1].coefficient++;
        expectViolation(kind, ['right'], 'at input 0');
        fact.value.terms[1].coefficient--;
    }
    expectViolation('regional', ['down'], 'rows on level 0 at input 0');
    columns.value.levels[0].counts.reverse();
    expectViolation('regional', [], 'columns on level 0 at start');
    columns.value.levels[0].counts.reverse();
    components.value.levels[0].counts.reverse();
    expectViolation('regional', [], 'components on level 0 at start');
    components.value.levels[0].counts.reverse();
    components.value.component_by_cell[2] = 1;
    expectViolation('regional', [], 'split component');

    // Winning loads a new board during the same input. A bad value on that
    // board must be checked before discarding the previous board's snapshots.
    const transition = source.replace('No Wall', 'Some Blue').replace('message Next\n\n', '');
    const reload = staticContractForSource(transition, 'count reload');
    reload.staticAnalysisReport.facts.weighted_count_invariants = [{
        ...weighted, value: { ...weighted.value, levels: [{ level_index: 0, value: 4 }, { level_index: 1, value: 8 }] },
    }];
    const final = replayFinalSerializedLevel('count reload', transition, ['right']);
    assert.throws(() => runSimulationWithStaticChecks('count reload', [transition, ['right'], final],
        { staticContract: reload }), /weighted count invariant violated: weighted on level 1 at input 0, expected 8, got 7/);

    // Arbitrary-board reports have no authored values to check.
    for (const fact of [weighted, modular, rows, columns, components]) fact.value.levels = [];
    const arbitrary = run(0, ['right']);
    assert.strictEqual(arbitrary.weightedCountInvariantChecks, 0);
    assert.strictEqual(arbitrary.modularCountInvariantChecks, 0);
    assert.strictEqual(arbitrary.regionalCountInvariantChecks, 0);
}

console.log('run_static_analysis_runtime_contracts_node_test: ok');
