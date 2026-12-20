#!/usr/bin/env node
'use strict';

// Inner-loop rule pruning helps sim/editor workloads but regresses the solver
// corpus at 250ms (see COALESCING_PERF.md §2026-06-12). Disable by default here.
if (process.env.PUZZLESCRIPT_INCREMENTAL_PRUNE === undefined) {
    process.env.PUZZLESCRIPT_INCREMENTAL_PRUNE = '0';
}
// PUZZLESCRIPT_INPUT_SPECIALIZATION=0 disables per-input rule-set specialization
// for comparison and emergency opt-out runs.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
    appendRunRecord,
    createRunRecord,
} = require('./solver_bench_store');

const { loadPuzzleScript } = require('./js_oracle/lib/puzzlescript_node_env');
const staticAnalysis = require('./lib/solver_static_analysis');
const {
    attachCertifiedWakeMasksToRuntimeRules,
} = require('./lib/certified_wake_prune');
const { analyzeSource } = require('./ps_static_analysis');
const {
    resolveSolverPasses,
    createSolverOptimizationHook,
    solverPassesNeedFullStaticReport,
    effectiveSolverPassesForHook,
    formatSolverOptimizationHumanSuffixFromTotals,
    buildSolverOptimizationJsonTotals,
    inertCommandOnlyRuleSourceLines,
    parseSolverOptPassList,
    runtimeObjectNameForStaticName,
} = require('./solver_static_opt');
const {
    createDistanceTable,
    createPsPlusGetScore,
    runNaiveSolver,
} = require('./solver_naive');

// Set to 0 for paired measurements of dominated frontier entries.
const SKIP_STALE_FRONTIER = process.env.PUZZLESCRIPT_SOLVER_SKIP_STALE !== '0';
const DEFAULT_STRATEGY = 'weighted-astar';
const DEFAULT_SOLVER_HEURISTIC = 'auto';
const WAKE_PRUNE_COUNTER_FIELDS = [
    'apply_rule_group_calls',
    'apply_rule_group_loops',
    'rule_checks',
    'certified_rule_checks',
    'uncertified_rule_checks',
    'movement_zero_checks',
    'certified_movement_overlap_checks',
    'certified_movement_overlap_hits',
    'object_overlap_checks',
    'object_overlap_hits',
    'try_apply_calls',
    'certified_try_apply_calls',
    'rule_changes',
    'certified_rule_changes',
    'skips',
    'certified_skips',
    'skip_loop_breaks',
    'try_fail_loop_breaks',
    'certified_write_updates',
    'uncertified_write_updates',
];
const SOLVER_HEURISTICS = new Set([
    'zero',
    'winconditions',
    'all-on-count',
    'all-on-rowcol-tiebreak',
    'all-on-line-distance',
    'all-on-clear-path',
    'all-on-goal-coverage',
    'all-on-rowcol-matching',
    'all-on-player-nearest-tiebreak',
    'all-on-push-access',
    'all-on-dead-position',
    'all-on-dead-isolated',
    'all-on-player-tiebreak',
    'all-on-min-matching',
    'all-on-matching',
    'all-on-obstacle',
    'all-on-player',
    'all-on-deadlock',
    'some-on-rowcol-tiebreak',
    'some-on-line-distance',
    'some-on-clear-path',
    'some-on-min',
    'some-on-player',
    'some-on-obstacle',
    'some-on-static-blockers',
    'some-on-static-blockers-tiebreak',
    'some-on-role-static',
    'no-on-count',
    'no-on-escape',
    'no-on-player',
    'some-plain-exists',
    'some-plain-player',
    'no-plain-count',
    'no-plain-cluster',
    'no-plain-player',
    'auto',
]);
const SOLVER_NOVELTY_MODES = new Set(['off', 'tiebreak']);
const DIRECTION_ACTIONS = [
    { token: 'right', input: 3 },
    { token: 'up', input: 0 },
    { token: 'down', input: 2 },
    { token: 'left', input: 1 },
];
const DIRECTION_TOKEN_DELTAS = {
    right: [1, 0],
    up: [0, -1],
    down: [0, 1],
    left: [-1, 0],
};
const ACTIONS_WITH_ACTION = DIRECTION_ACTIONS.concat([{ token: 'action', input: 4 }]);
const PUSH_ACCESS_DIRECTIONS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
];

/** Some-on heuristics with no reachable target cells are degenerate, not nearly solved; use a finite penalty so A* can keep ordering states without mistaking missing target geometry for mild distance. */
const SOME_ON_NO_TARGET_PENALTY = 64;

/** `bestManhattan` with no target tiles: stronger than `distanceOrFallback(Infinity)` (64) so degenerate geometry is not confused with mild distance. */
const BEST_MANHATTAN_EMPTY_TARGETS_PENALTY = 128;

/** When `PUZZLESCRIPT_SOLVER_DETAIL_TIMING=0`, skip `performance.now()` in the search hot loop (timing breakdown is zeroed; portfolio auto-lock uses step timing only when enabled). */
const SOLVER_DETAIL_TIMING = process.env.PUZZLESCRIPT_SOLVER_DETAIL_TIMING !== '0';
const SOLVER_STEP_PROFILE = process.env.PUZZLESCRIPT_SOLVER_STEP_PROFILE === '1';
const SOLVER_RULE_HOTSPOTS = process.env.PUZZLESCRIPT_SOLVER_RULE_HOTSPOTS === '1';
const SOLVER_AGAIN_PROFILE = process.env.PUZZLESCRIPT_SOLVER_AGAIN_PROFILE === '1';
/** Reject search wins whose reconstructed input sequence does not replay from a fresh level load. */
const VERIFY_SOLUTION_REPLAY = process.env.PUZZLESCRIPT_VERIFY_SOLUTION_REPLAY !== '0';

let solverStepProfilingInstalled = false;
let solverRuleMatchApplyInstalled = false;
let currentSolverStepProfile = null;
let currentSolverRuleHotspots = null;
let solverTryApplyMatchMs = 0;
let solverInTryApply = false;
let solverRuleHotspotNextId = 1;

function solverRuleDirectionName(direction) {
    if (typeof dirMaskName !== 'undefined' && dirMaskName && Object.prototype.hasOwnProperty.call(dirMaskName, direction)) {
        return dirMaskName[direction];
    }
    return String(direction);
}

function solverRuleHotspotKey(rule) {
    if (!rule) {
        return 'unknown';
    }
    if (rule._solverRuleHotspotKey) {
        return rule._solverRuleHotspotKey;
    }
    const line = Number.isFinite(rule.lineNumber) ? rule.lineNumber : 'unknown';
    const group = Number.isFinite(rule.groupNumber) ? rule.groupNumber : 'unknown';
    const direction = solverRuleDirectionName(rule.direction);
    const key = `line:${line}|group:${group}|direction:${direction}|rule:${solverRuleHotspotNextId++}`;
    Object.defineProperty(rule, '_solverRuleHotspotKey', {
        value: key,
        configurable: true,
    });
    return key;
}

function solverRuleHotspotFor(rule) {
    if (!SOLVER_RULE_HOTSPOTS || !currentSolverRuleHotspots || !rule) {
        return null;
    }
    const key = solverRuleHotspotKey(rule);
    let hotspot = currentSolverRuleHotspots.get(key);
    if (!hotspot) {
        hotspot = {
            key,
            line: Number.isFinite(rule.lineNumber) ? rule.lineNumber : null,
            group: Number.isFinite(rule.groupNumber) ? rule.groupNumber : null,
            direction: solverRuleDirectionName(rule.direction),
            try_apply_calls: 0,
            changed: 0,
            match_ms: 0,
            apply_ms: 0,
        };
        currentSolverRuleHotspots.set(key, hotspot);
    }
    return hotspot;
}

function zeroWakePruneCounterFields(target) {
    for (const field of WAKE_PRUNE_COUNTER_FIELDS) {
        target[field] = 0;
    }
    return target;
}

function solverWakePruneCountersEnabled() {
    return typeof process !== 'undefined' && process.env
        && process.env.PUZZLESCRIPT_WAKE_PRUNE_COUNTERS === '1';
}

function resetSolverWakePruneCountersForMode() {
    if (!solverWakePruneCountersEnabled()) {
        return;
    }
    if (typeof resetWakePruneCounters === 'function') {
        resetWakePruneCounters();
    }
}

function attachWakePruneCounters(modeResult) {
    if (modeResult._wakePruneCountersAttached === true) {
        return modeResult;
    }
    zeroWakePruneCounterFields(modeResult);
    if (!solverWakePruneCountersEnabled() || typeof getWakePruneCounters !== 'function') {
        Object.defineProperty(modeResult, '_wakePruneCountersAttached', {
            value: true,
            configurable: true,
        });
        return modeResult;
    }
    const counters = getWakePruneCounters();
    for (const field of WAKE_PRUNE_COUNTER_FIELDS) {
        modeResult[field] = counters[field] || 0;
    }
    Object.defineProperty(modeResult, '_wakePruneCountersAttached', {
        value: true,
        configurable: true,
    });
    return modeResult;
}

function finalizeRuleHotspots(modeResult) {
    if (!modeResult) {
        return modeResult;
    }
    attachWakePruneCounters(modeResult);
    if (!(modeResult._ruleHotspots instanceof Map)) {
        if (!Array.isArray(modeResult.rule_hotspots)) {
            modeResult.rule_hotspots = [];
        }
        delete modeResult._ruleHotspots;
        return modeResult;
    }
    modeResult.rule_hotspots = Array.from(modeResult._ruleHotspots.values())
        .sort((left, right) => {
            const leftMs = left.match_ms + left.apply_ms;
            const rightMs = right.match_ms + right.apply_ms;
            if (rightMs !== leftMs) return rightMs - leftMs;
            if (right.try_apply_calls !== left.try_apply_calls) return right.try_apply_calls - left.try_apply_calls;
            return left.key < right.key ? -1 : (left.key > right.key ? 1 : 0);
        })
        .slice(0, 25)
        .map((hotspot) => ({
            key: hotspot.key,
            line: hotspot.line,
            group: hotspot.group,
            direction: hotspot.direction,
            try_apply_calls: hotspot.try_apply_calls,
            changed: hotspot.changed,
            match_ms: hotspot.match_ms,
            apply_ms: hotspot.apply_ms,
        }));
    delete modeResult._ruleHotspots;
    return modeResult;
}

function recordSolverStepPhase(field, fn) {
    if (!SOLVER_STEP_PROFILE || !currentSolverStepProfile) {
        return fn();
    }
    const t0 = performance.now();
    try {
        return fn();
    } finally {
        currentSolverStepProfile[field] += performance.now() - t0;
    }
}

function installSolverStepProfiler() {
    if (!SOLVER_STEP_PROFILE && !SOLVER_RULE_HOTSPOTS) {
        return;
    }
    if (SOLVER_STEP_PROFILE && !solverStepProfilingInstalled) {
        solverStepProfilingInstalled = true;
        const originalApplyRules = applyRules;
        applyRules = function profiledApplyRules(rules, loopPoint, bannedGroup) {
            let field = 'step_profile_other_rules_ms';
            if (state && rules === state.rules) {
                field = 'step_profile_early_rules_ms';
            } else if (state && rules === state.lateRules) {
                field = 'step_profile_late_rules_ms';
            }
            return recordSolverStepPhase(field, () => originalApplyRules(rules, loopPoint, bannedGroup));
        };
        const originalProcessCommandQueue = processCommandQueue;
        processCommandQueue = function profiledProcessCommandQueue(...args) {
            return recordSolverStepPhase('step_profile_command_ms', () => originalProcessCommandQueue.apply(this, args));
        };
        const originalCheckWin = checkWin;
        checkWin = function profiledCheckWin(...args) {
            return recordSolverStepPhase('step_profile_win_ms', () => originalCheckWin.apply(this, args));
        };
    }
    installSolverRuleMatchApplyProfiler();
}

function installSolverRuleMatchApplyProfiler() {
    if ((!SOLVER_STEP_PROFILE && !SOLVER_RULE_HOTSPOTS) || solverRuleMatchApplyInstalled || typeof Rule === 'undefined') {
        return;
    }
    solverRuleMatchApplyInstalled = true;
    const originalGenerateFindMatches = Rule.prototype.generateFindMatchesFunction;
    Rule.prototype.generateFindMatchesFunction = function () {
        const rule = this;
        const fn = originalGenerateFindMatches.call(this);
        return function solverProfiledFindMatches() {
            const hotspot = solverRuleHotspotFor(rule);
            if (!currentSolverStepProfile && !hotspot) {
                return fn.apply(this, arguments);
            }
            const t0 = performance.now();
            try {
                return fn.apply(this, arguments);
            } finally {
                const elapsed = performance.now() - t0;
                if (currentSolverStepProfile) {
                    currentSolverStepProfile.step_profile_rule_match_ms += elapsed;
                }
                if (hotspot) {
                    hotspot.match_ms += elapsed;
                }
                if (solverInTryApply) {
                    solverTryApplyMatchMs += elapsed;
                }
            }
        };
    };
    const originalTryApply = Rule.prototype.tryApply;
    Rule.prototype.tryApply = function (level) {
        const hotspot = solverRuleHotspotFor(this);
        if (!currentSolverStepProfile && !hotspot) {
            return originalTryApply.call(this, level);
        }
        if (hotspot) {
            hotspot.try_apply_calls++;
        }
        solverTryApplyMatchMs = 0;
        solverInTryApply = true;
        const t0 = performance.now();
        let changed = false;
        try {
            const result = originalTryApply.call(this, level);
            changed = Boolean(result);
            return result;
        } finally {
            solverInTryApply = false;
            const total = performance.now() - t0;
            const applyMs = Math.max(0, total - solverTryApplyMatchMs);
            if (currentSolverStepProfile) {
                currentSolverStepProfile.step_profile_rule_apply_ms += applyMs;
            }
            if (hotspot) {
                hotspot.apply_ms += applyMs;
                if (changed) {
                    hotspot.changed++;
                }
            }
        }
    };
}

function recordHeuristicScoreMs(timingAcc, fn) {
    if (!timingAcc || !SOLVER_DETAIL_TIMING) {
        return fn();
    }
    const t0 = performance.now();
    try {
        return fn();
    } finally {
        timingAcc.heuristic_score_ms += performance.now() - t0;
    }
}

function recordHeuristicClassifyMs(timingAcc, fn) {
    if (!timingAcc || !SOLVER_DETAIL_TIMING) {
        return fn();
    }
    const t0 = performance.now();
    try {
        return fn();
    } finally {
        timingAcc.heuristic_classify_ms += performance.now() - t0;
    }
}

function invokeHeuristic(solverOps, modeResult) {
    if (SOLVER_DETAIL_TIMING) {
        const t0 = performance.now();
        const ret = solverOps.heuristic(modeResult);
        modeResult.heuristic_ms += performance.now() - t0;
        return ret;
    }
    return solverOps.heuristic(null);
}

function installSolverResolveMovementProfiler(compiledState) {
    if (!SOLVER_STEP_PROFILE || !compiledState || typeof compiledState.resolveMovements !== 'function') {
        return;
    }
    if (compiledState.__solverStepProfileResolveMovements) {
        return;
    }
    const originalResolveMovements = compiledState.resolveMovements;
    compiledState.resolveMovements = function profiledResolveMovements(...args) {
        return recordSolverStepPhase('step_profile_movement_ms', () => originalResolveMovements.apply(this, args));
    };
    compiledState.__solverStepProfileResolveMovements = true;
}

let _solverActionsNoActionFlag = null;
let _solverActionsResolved = null;
function solverActionsForGame() {
    const noAction = Boolean(
        state && state.metadata && Object.prototype.hasOwnProperty.call(state.metadata, 'noaction')
    );
    if (_solverActionsNoActionFlag === noAction && _solverActionsResolved) {
        return _solverActionsResolved;
    }
    _solverActionsNoActionFlag = noAction;
    _solverActionsResolved = noAction ? DIRECTION_ACTIONS : ACTIONS_WITH_ACTION;
    return _solverActionsResolved;
}

function parseArgs(argv) {
    const options = {
        corpusPath: null,
        solutionsDir: path.resolve('build/solver-solutions/js'),
        timeoutMs: 5000,
        strategy: DEFAULT_STRATEGY,
        astarWeight: 2,
        solverHeuristic: DEFAULT_SOLVER_HEURISTIC,
        solverNovelty: 'off',
        portfolioBfsMs: null,
        portfolioHeuristics: null,
        progressEvery: 25,
        writeSolutions: true,
        progressPerGame: false,
        json: false,
        quiet: false,
        summaryOnly: false,
        gameFilter: null,
        levelFilter: null,
        solverFocusManifest: null,
        solverFocusLevelSet: null,
        solverStaticHash: false,
        solverHashProjection: false,
        solverHashProjectionParity: false,
        solverCertifiedWakePrune: false,
        solverWakePruneCounters: false,
        solverOptimizeStatic: false,
        solverPrivateRandom: false,
        solverOptPasses: null,
        solverOptParity: false,
        forceNoaction: false,
        adaptiveStepCost: false,
        jobs: 1,
        shardIndex: null,
        shardCount: null,
        benchStorePath: null,
        benchSlice: null,
        benchVariant: null,
        benchPairId: null,
        benchArtifactPath: null,
    };
    const args = argv.slice(2);
    for (let index = 0; index < args.length; index++) {
        const arg = args[index];
        if (arg === '--jobs') {
            options.jobs = Math.max(1, Number.parseInt(args[++index], 10) || 1);
        } else if (arg === '--shard') {
            const parts = String(args[++index]).split('/');
            options.shardIndex = Number.parseInt(parts[0], 10);
            options.shardCount = Math.max(1, Number.parseInt(parts[1], 10) || 1);
        } else if (arg === '--timeout-ms') {
            options.timeoutMs = Math.max(1, Number.parseInt(args[++index], 10));
        } else if (arg === '--no-timeout') {
            options.timeoutMs = null;
        } else if (arg === '--strategy') {
            options.strategy = args[++index];
            if (!['portfolio', 'bfs', 'weighted-astar', 'greedy', 'phase-split', 'naive', 'push-space'].includes(options.strategy)) {
                throw new Error(`Unsupported strategy: ${options.strategy}`);
            }
        } else if (arg === '--astar-weight') {
            options.astarWeight = Math.max(1, Number.parseInt(args[++index], 10));
        } else if (arg === '--solver-heuristic') {
            options.solverHeuristic = args[++index];
            if (!SOLVER_HEURISTICS.has(options.solverHeuristic)) {
                throw new Error(`Unsupported solver heuristic: ${options.solverHeuristic}`);
            }
        } else if (arg === '--solver-novelty') {
            options.solverNovelty = args[++index];
            if (!SOLVER_NOVELTY_MODES.has(options.solverNovelty)) {
                throw new Error(`Unsupported solver novelty mode: ${options.solverNovelty}`);
            }
        } else if (arg === '--portfolio-bfs-ms') {
            options.portfolioBfsMs = Math.max(1, Number.parseInt(args[++index], 10));
        } else if (arg === '--portfolio-heuristics') {
            const list = args[++index].split(',').map((s) => s.trim()).filter(Boolean);
            for (const name of list) {
                if (!SOLVER_HEURISTICS.has(name)) {
                    throw new Error(`Unsupported portfolio heuristic: ${name}`);
                }
            }
            if (list.length === 0) {
                throw new Error('--portfolio-heuristics requires at least one heuristic name');
            }
            options.portfolioHeuristics = list;
        } else if (arg === '--solutions-dir') {
            options.solutionsDir = path.resolve(args[++index]);
            options.writeSolutions = true;
        } else if (arg === '--no-solutions') {
            options.writeSolutions = false;
        } else if (arg === '--json') {
            options.json = true;
        } else if (arg === '--summary-only') {
            options.summaryOnly = true;
        } else if (arg === '--quiet') {
            options.quiet = true;
            options.progressEvery = 0;
        } else if (arg === '--progress-every') {
            options.progressEvery = Math.max(0, Number.parseInt(args[++index], 10));
        } else if (arg === '--progress-per-game') {
            options.progressPerGame = true;
        } else if (arg === '--game') {
            options.gameFilter = args[++index];
        } else if (arg === '--level') {
            options.levelFilter = Math.max(0, Number.parseInt(args[++index], 10));
        } else if (arg === '--solver-focus-manifest') {
            options.solverFocusManifest = path.resolve(args[++index]);
        } else if (arg === '--solver-static-hash') {
            options.solverStaticHash = true;
        } else if (arg === '--solver-hash-projection') {
            options.solverHashProjection = true;
        } else if (arg === '--solver-hash-projection-parity') {
            options.solverHashProjectionParity = true;
        } else if (arg === '--solver-certified-wake-prune') {
            options.solverCertifiedWakePrune = true;
        } else if (arg === '--solver-wake-prune-counters' || arg === '--solver-certified-wake-prune-counters') {
            options.solverWakePruneCounters = true;
        } else if (arg === '--solver-optimize-static') {
            options.solverOptimizeStatic = true;
        } else if (arg === '--solver-private-random') {
            options.solverPrivateRandom = true;
        } else if (arg === '--solver-opt') {
            options.solverOptPasses = parseSolverOptPassList(args[++index]);
        } else if (arg === '--solver-opt-parity') {
            options.solverOptParity = true;
        } else if (arg === '--force-noaction') {
            options.forceNoaction = true;
        } else if (arg === '--adaptive-step-cost') {
            options.adaptiveStepCost = true;
        } else if (arg === '--bench-store') {
            options.benchStorePath = path.resolve(args[++index]);
        } else if (arg === '--bench-slice') {
            options.benchSlice = args[++index];
        } else if (arg === '--bench-variant') {
            options.benchVariant = args[++index];
        } else if (arg === '--bench-pair-id') {
            options.benchPairId = args[++index];
        } else if (arg === '--bench-artifact') {
            options.benchArtifactPath = path.resolve(args[++index]);
        } else if (arg === '--help' || arg === '-h') {
            usage(0);
        } else if (options.corpusPath === null) {
            options.corpusPath = path.resolve(arg);
        } else {
            throw new Error(`Unsupported argument: ${arg}`);
        }
    }
    if (!options.corpusPath) {
        usage(1);
    }
    if (options.benchStorePath !== null && (!options.benchSlice || !options.benchVariant)) {
        throw new Error('--bench-store requires --bench-slice and --bench-variant');
    }
    if (options.benchArtifactPath !== null && options.benchStorePath === null) {
        throw new Error('--bench-artifact requires --bench-store');
    }
    if (options.solverHashProjectionParity) {
        options.solverHashProjection = true;
    }
    return options;
}

function usage(exitCode) {
    const message =
        'Usage: node src/tests/run_solver_tests_js.js <solver_tests_dir> [--timeout-ms N|--no-timeout] [--strategy portfolio|bfs|weighted-astar|greedy|phase-split|naive|push-space] [--astar-weight N] [--solver-heuristic NAME] [--solver-novelty off|tiebreak] [--portfolio-bfs-ms N] [--portfolio-heuristics NAME[,NAME...]] [--solutions-dir DIR] [--no-solutions] [--progress-every N] [--progress-per-game] [--game NAME] [--level N] [--solver-focus-manifest PATH] [--solver-static-hash] [--solver-hash-projection] [--solver-hash-projection-parity] [--solver-certified-wake-prune] [--solver-wake-prune-counters] [--solver-optimize-static] [--solver-private-random] [--solver-opt inert,cosmetic,cosmetic-rules,merge,action,win-relevance|all] [--solver-opt-parity] [--force-noaction] [--adaptive-step-cost] [--bench-store PATH --bench-slice NAME --bench-variant NAME [--bench-pair-id ID] [--bench-artifact PATH]] [--summary-only] [--quiet] [--json]\n' +
        '  --strategy naive: PuzzleScriptPlus-style best-first search (wincondition distance score, objects-only snapshots).\n' +
        '  --strategy push-space: experimental push macro BFS for manually certified walking-inert pusher games.\n' +
        '  --astar-weight N (default 2): weighted-astar and portfolio; portfolio wa8 uses 4xN (default 8).\n' +
        '  --solver-novelty tiebreak: prefer states containing never-before-seen object/cell atoms when primary priorities tie.\n' +
        '  --adaptive-step-cost: after a small timing probe, bias expensive-step levels toward greedy search.\n' +
        '  --portfolio-heuristics: comma-separated heuristic list for portfolio and phase-split strategies.\n' +
        '  --solver-focus-manifest: only run (game, level) pairs listed in the JSON manifest targets (corpus dir must contain those .txt files). Ignores --game/--level when set.\n' +
        '  --solver-hash-projection: project certified solver_hash_projection object bits out of visited-state hashes. --solver-hash-projection-parity pairs each run with a baseline solve and replay check.\n' +
        '  --solver-certified-wake-prune: opt into certified movement wake-mask pruning from static analysis facts.\n' +
        '  --solver-wake-prune-counters: copy opt-in incremental/certified wake-prune counters into solver JSON and bench-store rows.\n' +
        '  Static solver optimizations (off by default): --solver-optimize-static enables inert-command-only rule pruning. --solver-opt selects passes (inert, cosmetic, cosmetic-rules, merge, win-relevance, or all). The legacy action pass is disabled and accepted for compatibility.\n' +
        '  --solver-private-random omits a proven isolated random animation during search, then replays wins with the original rules. Experimental, standalone only.\n' +
        '  --solver-opt-parity compares completed outcomes and BFS lengths against the unoptimized game, including before --force-noaction. Both parity modes cross-replay solutions and mark timeouts inconclusive.\n' +
        '  --force-noaction injects noaction metadata before compiling, for A/B candidate vetting.\n' +
        '  --adaptive-step-cost: after a small timing probe, bias expensive-step levels toward greedy search.\n';
    (exitCode === 0 ? process.stdout : process.stderr).write(message);
    process.exit(exitCode);
}

function isHiddenRelativePath(relativePath) {
    return relativePath.split(path.sep).some((part) => part.startsWith('.'));
}

function discoverGames(root) {
    const stat = fs.statSync(root);
    if (stat.isFile()) {
        return [root];
    }
    const result = [];
    const walk = (dir) => {
        for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
            const name = dirent.name;
            const full = path.join(dir, name);
            const rel = path.relative(root, full);
            if (isHiddenRelativePath(rel)) {
                continue;
            }
            if (dirent.isDirectory()) {
                walk(full);
            } else if (dirent.isFile() && path.extname(name).toLowerCase() === '.txt') {
                result.push(full);
            }
        }
    };
    walk(root);
    return result.sort();
}

function gameName(root, file) {
    const stat = fs.statSync(root);
    return stat.isDirectory() ? path.relative(root, file).split(path.sep).join('/') : path.basename(file);
}

function formatGameFilterMiss(gameFilter, names) {
    const lower = gameFilter.toLowerCase();
    const suggestions = names
        .filter(name => name.toLowerCase().includes(lower) || path.basename(name, path.extname(name)).toLowerCase() === lower)
        .slice(0, 5);
    const hint = suggestions.length > 0
        ? ` Did you mean ${suggestions.map(name => `"${name}"`).join(', ')}?`
        : '';
    return `No solver games matched --game "${gameFilter}". --game expects an exact relative filename.${hint}`;
}

function cloneLevelState(value) {
    if (value == null) {
        return value;
    }
    const clone = {
        width: value.width,
        height: value.height,
        oldflickscreendat: Array.isArray(value.oldflickscreendat) ? value.oldflickscreendat.slice() : [],
        dat: new Int32Array(value.dat),
    };
    if (value.diff) {
        clone.diff = true;
    }
    return clone;
}

function cloneBackups(values) {
    return Array.isArray(values) ? values.map(cloneLevelState) : [];
}

function cloneRandomState(rng) {
    return {
        seed: rng ? rng.seed : null,
        normal: rng ? rng._normal : null,
        state: rng && rng._state
            ? { i: rng._state.i, j: rng._state.j, s: rng._state.s.slice() }
            : null,
    };
}

function restoreRandomState(snapshot) {
    const rng = new RNG(snapshot.seed);
    rng._normal = snapshot.normal;
    if (snapshot.state) {
        const state = new RC4();
        state.i = snapshot.state.i;
        state.j = snapshot.state.j;
        state.s = snapshot.state.s.slice();
        rng._state = state;
    } else {
        rng._state = null;
    }
    RandomGen = rng;
}

function captureSnapshot() {
    return {
        levelState: cloneLevelState(backupLevel()),
        backups: cloneBackups(backups),
        restartTarget: cloneLevelState(restartTarget),
        random: cloneRandomState(RandomGen),
        curlevel,
        curlevelTarget: cloneLevelState(curlevelTarget),
        titleScreen,
        textMode,
        titleMode,
        titleSelection,
        titleSelected,
        messageselected,
        messagetext,
        winning,
        againing,
        loadedLevelSeed,
        restartTargetIsCheckpoint,
    };
}

function restoreSnapshot(snapshot) {
    restoreLevel(snapshot.levelState);
    backups = cloneBackups(snapshot.backups);
    restartTarget = cloneLevelState(snapshot.restartTarget);
    //specialized snapshots store random: null for games that never use the RNG
    //(mirroring the fast restore path's usesRandom guard); leave RandomGen alone.
    if (snapshot.random) {
        restoreRandomState(snapshot.random);
    }
    curlevel = snapshot.curlevel;
    curlevelTarget = cloneLevelState(snapshot.curlevelTarget);
    titleScreen = snapshot.titleScreen;
    textMode = snapshot.textMode;
    titleMode = snapshot.titleMode;
    titleSelection = snapshot.titleSelection;
    titleSelected = snapshot.titleSelected;
    messageselected = snapshot.messageselected;
    messagetext = snapshot.messagetext;
    winning = snapshot.winning;
    againing = snapshot.againing;
    loadedLevelSeed = snapshot.loadedLevelSeed;
    restartTargetIsCheckpoint = snapshot.restartTargetIsCheckpoint;
    if (level) {
        level.commandQueue = [];
        level.commandQueueSourceRules = [];
    }
}

function cloneLevelData(value) {
    if (value == null) {
        return value;
    }
    const cells = value.dat ?? value.objects;
    return {
        dat: cells ? new Int32Array(cells) : new Int32Array(0),
        width: value.width,
        height: value.height,
        oldflickscreendat: Array.isArray(value.oldflickscreendat) ? value.oldflickscreendat.slice() : [],
    };
}

/** Hot path: level `objects` / snapshot buffers. Kept separate from `arraysEqual` (number[] RNG state, etc.) to avoid polymorphic loops. */
function int32ArraysEqual(left, right) {
    if (left === right) {
        return true;
    }
    if (!left || !right || left.length !== right.length) {
        return false;
    }
    for (let index = 0; index < left.length; index++) {
        if ((left[index] | 0) !== (right[index] | 0)) {
            return false;
        }
    }
    return true;
}

function arraysEqual(left, right) {
    if (left === right) {
        return true;
    }
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
        return false;
    }
    for (let index = 0; index < left.length; index++) {
        if (left[index] !== right[index]) {
            return false;
        }
    }
    return true;
}

function randomStateEqual(left, right) {
    if (left === right) {
        return true;
    }
    if (!left || !right || left.i !== right.i || left.j !== right.j) {
        return false;
    }
    return arraysEqual(left.s, right.s);
}

function zeroBitVecArray(values) {
    if (!Array.isArray(values)) {
        return;
    }
    for (const value of values) {
        if (value && typeof value.setZero === 'function') {
            value.setZero();
        }
    }
}

function createZobristStateHasher(usesRandom) {
    const lines = [
        '"use strict";',
        'let h1 = Math.imul((lo ^ flags) | 0, 16777619);',
        'let h2 = Math.imul((hi + flags) | 0, 1597334677);',
    ];
    if (usesRandom) {
        lines.push('if (randomState) {');
        lines.push('  h1 = Math.imul(h1 ^ (randomState.i | 0), 16777619);');
        lines.push('  h2 = Math.imul(h2 ^ (randomState.j | 0), 1597334677);');
        lines.push('  const s = randomState.s;');
        lines.push('  for (let i = 0; i < s.length; i++) {');
        lines.push('    const v = s[i] | 0;');
        lines.push('    h1 = Math.imul(h1 ^ v, 16777619);');
        lines.push('    h2 = Math.imul(h2 ^ (v + i), 1597334677);');
        lines.push('  }');
        lines.push('}');
    }
    lines.push('return (h1 >>> 0).toString(36) + ":" + (h2 >>> 0).toString(36);');
    lines.push('//# sourceURL=puzzlescript/generated/solverZobristHasher.js');
    return new Function('lo', 'hi', 'flags', 'randomState', lines.join('\n'));
}

/** Writes next mixed seed to `out[0]` and 32-bit table value to `out[1]` (no per-step object alloc). */
function nextZobristSeedInto(out, seed) {
    seed = (seed + 0x9e3779b9) | 0;
    let value = seed;
    value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
    value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
    out[0] = seed;
    out[1] = (value ^ (value >>> 16)) | 0;
}

const ZOBRIST_TABLE_CACHE = new Map();

function createZobristTables(wordCount) {
    const cached = ZOBRIST_TABLE_CACHE.get(wordCount);
    if (cached) {
        return cached;
    }
    const tableLength = wordCount * 32;
    const lo = new Int32Array(tableLength);
    const hi = new Int32Array(tableLength);
    const seedScratch = new Int32Array(2);
    let seed = Math.imul(wordCount + 1, 0x45d9f3b) | 0;
    for (let index = 0; index < tableLength; index++) {
        nextZobristSeedInto(seedScratch, seed);
        seed = seedScratch[0];
        lo[index] = seedScratch[1];
        nextZobristSeedInto(seedScratch, seed);
        seed = seedScratch[0];
        hi[index] = seedScratch[1];
    }
    const tables = { lo, hi };
    ZOBRIST_TABLE_CACHE.set(wordCount, tables);
    return tables;
}

function computeZobristBoardHash(objects, tableLo, tableHi, ignoredObjectWords = null) {
    let lo = 0;
    let hi = 0;
    for (let wordIndex = 0; wordIndex < objects.length; wordIndex++) {
        let bits = objects[wordIndex] >>> 0;
        if (ignoredObjectWords) {
            bits = (bits & ~(ignoredObjectWords[wordIndex % ignoredObjectWords.length] | 0)) >>> 0;
        }
        const tableOffset = wordIndex * 32;
        while (bits !== 0) {
            const lowBit = bits & -bits;
            const bit = 31 - Math.clz32(lowBit);
            const tableIndex = tableOffset + bit;
            lo ^= tableLo[tableIndex];
            hi ^= tableHi[tableIndex];
            bits = (bits ^ lowBit) >>> 0;
        }
    }
    return { lo: lo | 0, hi: hi | 0 };
}

function createStaticHashObjectWords(report) {
    const words = new Int32Array(STRIDE_OBJ);
    if (!report || report.status !== 'ok' || !report.ps_tagged || !Array.isArray(report.ps_tagged.objects)) {
        return { words, count: 0 };
    }
    let count = 0;
    for (const taggedObject of report.ps_tagged.objects) {
        if (!taggedObject.tags || taggedObject.tags.static !== true) {
            continue;
        }
        const canonicalName = taggedObject.canonical_name || (taggedObject.name && taggedObject.name.toLowerCase());
        const runtimeObject = (canonicalName && state.objects && state.objects[canonicalName])
            || (taggedObject.name && state.objects && state.objects[taggedObject.name]);
        if (!runtimeObject || !Number.isInteger(runtimeObject.id)) {
            continue;
        }
        words[runtimeObject.id >> 5] |= 1 << (runtimeObject.id & 31);
        count++;
    }
    return { words, count };
}

function solverHashProjectionFact(report) {
    return ((report && report.facts && report.facts.solver_hash_projection) || [])
        .find(item => item && item.id === 'solver_hash_projection') || null;
}

function createSolverHashProjectionObjectWords(report, compiledState = state, strideObj = STRIDE_OBJ) {
    const words = new Int32Array(strideObj);
    const out = {
        words,
        count: 0,
        blockers: [],
    };
    if (!report || report.status !== 'ok') return out;
    const fact = solverHashProjectionFact(report);
    const value = fact && fact.value;
    if (!value || value.scope !== 'solver_hash_only') return out;
    const blockers = Array.isArray(value.blockers) ? value.blockers.slice()
        : (Array.isArray(fact.blockers) ? fact.blockers.slice() : []);
    out.blockers = blockers;
    if (blockers.length > 0) return out;
    const names = new Set([
        ...((Array.isArray(value.projected_objects) && value.projected_objects) || []),
        ...((Array.isArray(value.transient_objects) && value.transient_objects) || []),
    ]);
    for (const staticName of names) {
        const runtimeName = runtimeObjectNameForStaticName(compiledState, staticName);
        const runtimeObject = runtimeName && compiledState.objects && compiledState.objects[runtimeName];
        if (!runtimeObject || !Number.isInteger(runtimeObject.id)) continue;
        const word = runtimeObject.id >> 5;
        if (word < 0 || word >= words.length) continue;
        const bit = 1 << (runtimeObject.id & 31);
        if ((words[word] & bit) === 0) {
            words[word] |= bit;
            out.count++;
        }
    }
    return out;
}

function combineIgnoredHashObjectWords(masks) {
    const active = masks.filter(mask => mask && mask.count > 0 && mask.words);
    if (active.length === 0) return null;
    if (active.length === 1) return active[0].words;
    const words = new Int32Array(active[0].words.length);
    for (const mask of active) {
        for (let index = 0; index < words.length; index++) {
            words[index] |= mask.words[index] | 0;
        }
    }
    return words;
}

function ruleUsesRandom(rule) {
    if (!rule) {
        return false;
    }
    if (rule.isRandom) {
        return true;
    }
    for (const rows of [rule.cells, rule.patterns]) {
        if (!rows) {
            continue;
        }
        for (const row of rows) {
            for (const cell of row || []) {
                const replacement = cell && cell.replacement;
                if (replacement && (
                    (replacement.randomEntityMask && !replacement.randomEntityMask.iszero()) ||
                    (replacement.randomDirMask && !replacement.randomDirMask.iszero())
                )) {
                    return true;
                }
            }
        }
    }
    return false;
}

function ruleGroupsUseRandom(groups) {
    for (const group of groups || []) {
        for (const rule of group || []) {
            if (ruleUsesRandom(rule)) {
                return true;
            }
        }
    }
    return false;
}

// A single [Property] -> [random Property] on a private collision layer
// cannot change the gameplay projection. The entire layer is disjoint from
// player input and all remaining rules, and nothing else can draw from the
// RNG. A turn that changes only this layer is a self-loop. In particular,
// AGAIN or an enclosing loop could observe that change, so reject both.
function privateRandomGroup(game) {
    if (game.STRIDE_OBJ !== 1 || game.STRIDE_MOV !== 1 || game.LAYER_COUNT > 6 ||
        game.rigid || game.winconditions.length || Object.keys(game.loopPoint).length ||
        Object.keys(game.lateLoopPoint).length || 'run_rules_on_level_start' in game.metadata ||
        'realtime_interval' in game.metadata || 'require_player_movement' in game.metadata) return null;

    const groups = game.rules.concat(game.lateRules);
    const consumers = groups.filter(group => group.some(ruleUsesRandom));
    if (consumers.length !== 1 || consumers[0].length !== 1 || !game.rules.includes(consumers[0])) return null;
    const [group] = consumers;
    const [animation] = group;
    if (animation.isRandom || animation.commands.length ||
        animation.patterns.length !== 1 || animation.patterns[0].length !== 1) return null;
    const cell = animation.patterns[0][0];
    const replace = cell.replacement;
    if (!replace || !replace.randomDirMask.iszero() || !replace.objectsSet.iszero() ||
        !replace.movementsSet.iszero() || !cell.objectsPresent.iszero() || !cell.objectsMissing.iszero() ||
        !cell.movementsPresent.iszero() || !cell.movementsMissing.iszero() || cell.anyMovementsPresent.length ||
        cell.anyObjectsPresent.length !== 1) return null;
    const choices = replace.randomEntityMask.data[0];
    if (!choices || cell.anyObjectsPresent[0].data[0] !== choices) return null;
    const layer = game.layerMasks.findIndex(mask => (mask.data[0] & choices) === choices);
    if (layer < 0) return null;
    const objects = game.layerMasks[layer].data[0];
    const movements = 31 << (5 * layer);
    if ((game.playerMask[1].data[0] & objects) || replace.objectsClear.data[0] !== objects ||
        animation.writeObjects.data[0] !== objects || (animation.writeMovements.data[0] & ~movements)) return null;

    // The compiler includes negative tests and property disjunctions in
    // readObjects. Reject dynamic captures and coupled tests independently.
    for (const rules of groups) {
        for (const rule of rules) {
            if (rule.aggregateBindingsArr || rule.propertyBindingsArr ||
                rule.commands.some(([name]) => !/^(win|message|sfx[0-9]+)$/.test(name))) return null;
            for (const row of rule.patterns) {
                for (const pattern of row) {
                    if (pattern.layerCoupledMovementMasks?.length ||
                        pattern.replacement?.layerCoupledMovementReplacements.length) return null;
                }
            }
            if (rule === animation) continue;
            if (((rule.readObjects.data[0] | rule.writeObjects.data[0]) & objects) ||
                ((rule.readMovements.data[0] | rule.writeMovements.data[0]) & movements)) return null;
        }
    }
    return group;
}

function ruleGroupsUseCommand(groups, commandName) {
    for (const group of groups || []) {
        for (const rule of group || []) {
            for (const command of (rule && rule.commands) || []) {
                const name = Array.isArray(command) ? command[0] : command;
                if (name === commandName) {
                    return true;
                }
            }
        }
    }
    return false;
}

function distanceOrFallback(distance) {
    return distance === Infinity ? 64 : distance;
}

function priorityForMode(mode, depth, heuristic, astarWeight) {
    if (mode === 'weighted-astar') {
        return depth + heuristic * astarWeight;
    }
    if (mode === 'greedy') {
        return heuristic;
    }
    return depth;
}

function priorityForPortfolioMode(mode, depth, heuristic, astarWeight) {
    const w = astarWeight != null && astarWeight > 0 ? astarWeight : 2;
    if (mode === 'wa2') {
        return depth + heuristic * w;
    }
    if (mode === 'wa8') {
        return depth + heuristic * (w * 4);
    }
    if (mode === 'greedy') {
        return heuristic;
    }
    return depth;
}

function queueNoveltyRank(item) {
    return item && item.novelty === 0 ? 0 : 1;
}

function compareSolverQueueItems(a, b) {
    if (a.priority !== b.priority) {
        return a.priority < b.priority ? -1 : 1;
    }
    const noveltyDelta = queueNoveltyRank(a) - queueNoveltyRank(b);
    if (noveltyDelta !== 0) {
        return noveltyDelta;
    }
    if (a.tie !== b.tie) {
        return a.tie < b.tie ? -1 : 1;
    }
    return 0;
}

function solverQueueLess(a, b) {
    return compareSolverQueueItems(a, b) < 0;
}

function createObjectNoveltyTracker(initialObjects) {
    const seen = new Uint32Array(initialObjects.length);
    seen.set(initialObjects);
    return {
        testAndRecord(objects) {
            let hasNovelAtom = false;
            for (let index = 0; index < objects.length; index++) {
                const word = objects[index];
                if ((word & ~seen[index]) !== 0) {
                    hasNovelAtom = true;
                }
                seen[index] |= word;
            }
            return hasNovelAtom;
        },
    };
}

function createSolverNoveltyTracker(options) {
    return options && options.solverNovelty === 'tiebreak'
        ? createObjectNoveltyTracker(level.objects)
        : null;
}

function wordsTouchMaskAt(objects, stride, tileIndex, maskWords) {
    const offset = tileIndex * stride;
    for (let word = 0; word < stride; word++) {
        if ((objects[offset + word] & maskWords[word]) !== 0) {
            return true;
        }
    }
    return false;
}

function movementBitsForLayer(movementMask, layer) {
    if (!movementMask || !movementMask.data) {
        return 0;
    }
    const bitOffset = 5 * layer;
    const wordIndex = bitOffset >> 5;
    const bitShift = bitOffset & 31;
    if (wordIndex >= movementMask.data.length) {
        return 0;
    }
    let bits = (movementMask.data[wordIndex] >>> bitShift) & 0x1f;
    if (bitShift > 27 && wordIndex + 1 < movementMask.data.length) {
        bits |= (movementMask.data[wordIndex + 1] << (32 - bitShift)) & 0x1f;
    }
    return bits & 0x1f;
}

function maskIntersectsWords(mask, words) {
    if (!mask || !mask.data || !words) {
        return false;
    }
    const length = Math.min(mask.data.length, words.length);
    for (let word = 0; word < length; word++) {
        if ((mask.data[word] & words[word]) !== 0) {
            return true;
        }
    }
    return false;
}

function clearMaskWords(words, mask) {
    if (!mask || !mask.data) {
        return;
    }
    const length = Math.min(words.length, mask.data.length);
    for (let word = 0; word < length; word++) {
        words[word] &= ~(mask.data[word] | 0);
    }
}

function collectMovementWrittenObjectWords(pushState, strideObj) {
    const words = new Int32Array(strideObj);
    const layerMasks = pushState.layerMasks || [];
    const groups = [
        ...(pushState.rules || []),
        ...(pushState.lateRules || []),
    ];
    for (const group of groups) {
        for (const rule of group || []) {
            const movementMask = rule && rule.writeMovements;
            if (!movementMask || !movementMask.data) {
                continue;
            }
            for (let layer = 0; layer < layerMasks.length; layer++) {
                if (movementBitsForLayer(movementMask, layer) === 0) {
                    continue;
                }
                const layerMask = layerMasks[layer];
                if (!layerMask || !layerMask.data) {
                    continue;
                }
                const length = Math.min(strideObj, layerMask.data.length);
                for (let word = 0; word < length; word++) {
                    words[word] |= layerMask.data[word] | 0;
                }
            }
        }
    }
    return words;
}

function createPushSpaceBlockingWords(pushState, strideObj) {
    const blockingWords = new Int32Array(strideObj);
    const allObjectsMask = pushState.objectMasks && pushState.objectMasks["\nall\n"];
    if (allObjectsMask && allObjectsMask.data) {
        const length = Math.min(strideObj, allObjectsMask.data.length);
        for (let word = 0; word < length; word++) {
            blockingWords[word] = allObjectsMask.data[word] | 0;
        }
    }

    if (Number.isInteger(pushState.backgroundlayer) && pushState.layerMasks && pushState.layerMasks[pushState.backgroundlayer]) {
        clearMaskWords(blockingWords, pushState.layerMasks[pushState.backgroundlayer]);
    }
    const playerMask = pushState.playerMask && pushState.playerMask[1];
    clearMaskWords(blockingWords, playerMask);

    const movementWrittenWords = collectMovementWrittenObjectWords(pushState, strideObj);
    const clearStaticWinconditionMask = (mask) => {
        if (!maskIntersectsWords(mask, movementWrittenWords)) {
            clearMaskWords(blockingWords, mask);
        }
    };
    for (const condition of pushState.winconditions || []) {
        clearStaticWinconditionMask(condition[1]);
        clearStaticWinconditionMask(condition[2]);
    }

    return blockingWords;
}

function computePushSpaceReachability({ objects, width, height, stride, startTiles, blockingLayerWords }) {
    const tileCount = width * height;
    const reachable = new Uint8Array(tileCount);
    const parent = new Int32Array(tileCount);
    const parentAction = new Int8Array(tileCount);
    parent.fill(-1);
    parentAction.fill(-1);

    const queue = new Int32Array(tileCount);
    let head = 0;
    let tail = 0;
    for (const start of startTiles || []) {
        if (start < 0 || start >= tileCount || reachable[start]) {
            continue;
        }
        reachable[start] = 1;
        parent[start] = start;
        queue[tail++] = start;
    }

    const actions = DIRECTION_ACTIONS;

    while (head < tail) {
        const current = queue[head++];
        const x = (current / height) | 0;
        const y = current % height;
        for (let actionIndex = 0; actionIndex < actions.length; actionIndex++) {
            const action = actions[actionIndex];
            const delta = DIRECTION_TOKEN_DELTAS[action.token];
            const nx = x + delta[0];
            const ny = y + delta[1];
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
                continue;
            }
            const next = nx * height + ny;
            if (reachable[next]) {
                continue;
            }
            if (wordsTouchMaskAt(objects, stride, next, blockingLayerWords)) {
                continue;
            }
            reachable[next] = 1;
            parent[next] = current;
            parentAction[next] = actionIndex;
            queue[tail++] = next;
        }
    }

    return {
        reachable,
        pathTo(tileIndex) {
            if (tileIndex < 0 || tileIndex >= tileCount || !reachable[tileIndex]) {
                return null;
            }
            const reversed = [];
            let cursor = tileIndex;
            while (parent[cursor] !== cursor) {
                const actionIndex = parentAction[cursor];
                if (actionIndex < 0) {
                    return null;
                }
                reversed.push(actions[actionIndex].token);
                cursor = parent[cursor];
            }
            return reversed.reverse();
        },
    };
}

//Target-set versions for the distance-field caches live at module scope, NOT
//inside the specialization closure: portfolio mode creates several
//specializations for the same level but only one write hook is installed on
//the level object, so per-closure versions would silently go stale for the
//other specializations. The counter is monotonic across levels (a fresh
//level's caches simply miss once).
let targetVersionCounter = 1;
let filter1TargetVersion = 1;
let filter2TargetVersion = 1;
let playerTargetVersion = 1;

//getPlayerPositions does a full-grid scan and runs at least once per solver
//step; its result depends only on the set of player-matching tiles, so the
//active specialization caches it under playerTargetVersion (bumped by the
//write hook when a write flips a cell's player match, restored from snapshots
//like the other versions). Callers treat the array as read-only.
let activePlayerPositionsCache = null;
function installPlayerPositionsCache() {
    if (typeof getPlayerPositions !== 'function' || getPlayerPositions.__solverCached) {
        return;
    }
    const baseGetPlayerPositions = getPlayerPositions;
    const cached = function () {
        const cache = activePlayerPositionsCache;
        if (cache) {
            if (cache.version === playerTargetVersion && cache.positions) {
                return cache.positions;
            }
            const positions = baseGetPlayerPositions();
            cache.version = playerTargetVersion;
            cache.positions = positions;
            return positions;
        }
        return baseGetPlayerPositions();
    };
    cached.__solverCached = true;
    getPlayerPositions = cached;
}

//generated fused restore: copy snapshot objects into level.objects while
//rebuilding the row/col/map object masks in the same pass, and zero the
//movement masks (the caller zeroes level.movements). Row masks accumulate in
//the flat rowAcc scratch (length height*OBJECT_SIZE, zeroed on entry and left
//zeroed) to avoid per-cell BitVec indirection.
const CACHE_SOLVER_RESTOREMASKS = {};
function generate_solverRestoreObjectsAndMasks(OBJECT_SIZE, MOVEMENT_SIZE) {
    const key = OBJECT_SIZE + ',' + MOVEMENT_SIZE;
    if (CACHE_SOLVER_RESTOREMASKS[key]) {
        return CACHE_SOLVER_RESTOREMASKS[key];
    }
    const fn = `'use strict';
    const objects = level.objects;
    const rowCellContents = level.rowCellContents;
    const colCellContents = level.colCellContents;
    const mapCC = level.mapCellContents.data;
    ${FOR(0, MOVEMENT_SIZE, w => `level.mapCellContents_Movements.data[${w}] = 0;\n`)}
    ${FOR(0, OBJECT_SIZE, w => `let map${w} = 0;\n`)}
    let index = 0;
    for (let x = 0; x < width; x++) {
        const colCC = colCellContents[x].data;
        ${MOVEMENT_SIZE > 0 ? `const colCCM = level.colCellContents_Movements[x].data;` : ''}
        ${FOR(0, MOVEMENT_SIZE, w => `colCCM[${w}] = 0;\n`)}
        ${FOR(0, OBJECT_SIZE, w => `let col${w} = 0;\n`)}
        let rowBase = 0;
        for (let y = 0; y < height; y++) {
            ${FOR(0, OBJECT_SIZE, w => `{
                const v = snapshotObjects[index];
                objects[index] = v;
                col${w} |= v;
                rowAcc[rowBase${w ? '+' + w : ''}] |= v;
                index++;
            }`)}
            rowBase += ${OBJECT_SIZE};
        }
        ${FOR(0, OBJECT_SIZE, w => `colCC[${w}] = col${w};\nmap${w} |= col${w};\n`)}
    }
    ${FOR(0, OBJECT_SIZE, w => `mapCC[${w}] = map${w};\n`)}
    let rowBase = 0;
    for (let y = 0; y < height; y++) {
        const rcc = rowCellContents[y].data;
        ${MOVEMENT_SIZE > 0 ? `const rccM = level.rowCellContents_Movements[y].data;` : ''}
        ${FOR(0, MOVEMENT_SIZE, w => `rccM[${w}] = 0;\n`)}
        ${FOR(0, OBJECT_SIZE, w => `rcc[${w}] = rowAcc[rowBase${w ? '+' + w : ''}];\nrowAcc[rowBase${w ? '+' + w : ''}] = 0;\n`)}
        rowBase += ${OBJECT_SIZE};
    }
    level.rowColMasksValid = true;`;
    return CACHE_SOLVER_RESTOREMASKS[key] = new Function('level', 'snapshotObjects', 'width', 'height', 'rowAcc', generatedFunctionSource('solverRestoreObjectsAndMasks', fn));
}

function createSolverLevelSpecialization(options = {}) {
    const objectWordCount = level && level.objects ? level.objects.length : 0;
    const turnBackupScratch = objectWordCount > 0 ? new Int32Array(objectWordCount) : null;
    const movementWordCount = level && level.movements ? level.movements.length : 0;
    const width = level && level.width;
    const height = level && level.height;
    const ruleGroups = [...(state.rules || []), ...(state.lateRules || [])];
    const usesRandom = ruleGroupsUseRandom(ruleGroups);
    const usesCheckpoint = ruleGroupsUseCommand(ruleGroups, 'checkpoint');
    const heuristicName = options.solverHeuristic || DEFAULT_SOLVER_HEURISTIC;
    const zobristHasher = createZobristStateHasher(usesRandom);
    const zobristTables = createZobristTables(objectWordCount);
    const zobristTableId = zobristTables;
    const staticHash = options.solverStaticHash
        ? createStaticHashObjectWords(options.staticAnalysisReport)
        : { words: null, count: 0 };
    const hashProjection = options.solverHashProjection
        ? createSolverHashProjectionObjectWords(options.staticAnalysisReport)
        : { words: null, count: 0, blockers: [] };
    const ignoredHashObjectWords = combineIgnoredHashObjectWords([staticHash, hashProjection]);
    const heuristicDistances = new Float64Array(level.n_tiles);
    const obstacleDistances = new Float64Array(level.n_tiles);
    const obstacleQueue = new Int32Array(level.n_tiles);
    const targetRowPresence = new Uint8Array(height || 0);
    const targetColPresence = new Uint8Array(width || 0);
    const conditionDistances = [];
    const staticBlockerMasks = new Map();
    const someOnRoleAnalyses = new Map();
    /** Per-condition static deadlock geometry: { corner: Uint8Array, edge: Uint8Array } keyed by `conditionStaticKey`. Built once per level using `inferStaticBlockerMask` + map boundaries; replaces the per-call neighbor-blocker scan in dead-position heuristics. */
    const staticDeadCellsCache = new Map();
    const allObjectsMask = state.objectMasks && state.objectMasks["\nall\n"];
    const playerAggregate = Array.isArray(state.playerMask) ? state.playerMask[0] : false;
    const playerMask = Array.isArray(state.playerMask) ? state.playerMask[1] : state.playerMask;
    const backgroundMask = state.layerMasks && Number.isInteger(state.backgroundlayer)
        ? state.layerMasks[state.backgroundlayer]
        : null;
    const nonBackgroundWords = new Int32Array(STRIDE_OBJ);
    for (let word = 0; word < STRIDE_OBJ; word++) {
        nonBackgroundWords[word] = backgroundMask && backgroundMask.data ? ~backgroundMask.data[word] : -1;
    }
    const verifyZobrist = process.env.PUZZLESCRIPT_VERIFY_ZOBRIST === '1';
    const verifyDistanceFields = process.env.PUZZLESCRIPT_VERIFY_DISTANCE_FIELDS === '1';

    // --- Exact target-set versioning for distance-field caching -------------
    // winconditionDistanceHeuristic's chamfer fields depend only on the set of
    // tiles matching a condition's filter; track a monotonic version per filter
    // group (filter1 = sources, filter2 = ON-targets) that bumps whenever a cell
    // write flips any condition filter's match status at that cell. Snapshots
    // capture/restore the versions exactly like the incremental Zobrist hash,
    // and recomputeZobrist (every wholesale board replacement funnels through
    // it) conservatively bumps both. A cached field tagged with the current
    // version is therefore byte-identical to a recompute: search order cannot
    // change.
    const _changedCellWords = new Int32Array(STRIDE_OBJ);
    const trackedConditionFilters = [];
    if (state.winconditions) {
        for (let ci = 0; ci < state.winconditions.length; ci++) {
            const condition = state.winconditions[ci];
            if (condition[1] && condition[1].data) {
                trackedConditionFilters.push({ mask: condition[1], aggregate: Boolean(condition[4]), group: 1 });
            }
            if (condition[2] && condition[2].data) {
                trackedConditionFilters.push({ mask: condition[2], aggregate: Boolean(condition[5]), group: 2 });
            }
        }
    }
    if (playerMask && playerMask.data) {
        trackedConditionFilters.push({ mask: playerMask, aggregate: playerAggregate, group: 3 });
    }

    function maskMatchesWordsAt(mask, aggregate, words, offset) {
        if (aggregate) {
            for (let word = 0; word < STRIDE_OBJ; word++) {
                const required = mask.data[word] | 0;
                if ((words[offset + word] & required) !== required) {
                    return false;
                }
            }
            return true;
        }
        for (let word = 0; word < STRIDE_OBJ; word++) {
            if ((words[offset + word] & mask.data[word]) !== 0) {
                return true;
            }
        }
        return false;
    }

    //called with the old cell words still in level.objects and the new value in
    //vec (same pre-write contract as updateZobristCell); _changedCellWords holds
    //old^new per word.
    function updateTargetVersions(tileIndex, vec) {
        let f1Changed = false;
        let f2Changed = false;
        let playerChanged = false;
        const offset = tileIndex * STRIDE_OBJ;
        for (let i = 0; i < trackedConditionFilters.length; i++) {
            const tracked = trackedConditionFilters[i];
            if (tracked.group === 1 ? f1Changed : (tracked.group === 2 ? f2Changed : playerChanged)) {
                continue;
            }
            let touches = false;
            for (let word = 0; word < STRIDE_OBJ; word++) {
                if (_changedCellWords[word] & (tracked.mask.data[word] | 0)) {
                    touches = true;
                    break;
                }
            }
            if (!touches) {
                continue;
            }
            const oldMatch = maskMatchesWordsAt(tracked.mask, tracked.aggregate, level.objects, offset);
            const newMatch = maskMatchesWordsAt(tracked.mask, tracked.aggregate, vec.data, 0);
            if (oldMatch !== newMatch) {
                if (tracked.group === 1) {
                    f1Changed = true;
                } else if (tracked.group === 2) {
                    f2Changed = true;
                } else {
                    playerChanged = true;
                }
            }
        }
        if (f1Changed) {
            filter1TargetVersion = ++targetVersionCounter;
        }
        if (f2Changed) {
            filter2TargetVersion = ++targetVersionCounter;
        }
        if (playerChanged) {
            playerTargetVersion = ++targetVersionCounter;
        }
    }

    function installZobristHash() {
        if (!level || !level.objects || level.objects.length !== objectWordCount) {
            throw new Error(
                `installZobristHash: level not ready (objectWordCount=${objectWordCount}, hasObjects=${Boolean(level && level.objects)}, length=${level && level.objects ? level.objects.length : 'n/a'})`
            );
        }
        level.solverZobristTableLo = zobristTables.lo;
        level.solverZobristTableHi = zobristTables.hi;
        level.solverZobristTableId = zobristTableId;
        level.solverZobristUpdateCell = updateZobristCell;
        level.solverZobristRecompute = recomputeZobrist;
        recomputeZobrist();
    }

    function recomputeZobrist() {
        const hash = computeZobristBoardHash(level.objects, zobristTables.lo, zobristTables.hi, ignoredHashObjectWords);
        level.solverZobristLo = hash.lo;
        level.solverZobristHi = hash.hi;
        //every wholesale board replacement (restoreLevel, rigid trackback, init)
        //funnels through here - the target sets may have changed arbitrarily.
        filter1TargetVersion = ++targetVersionCounter;
        filter2TargetVersion = ++targetVersionCounter;
        playerTargetVersion = ++targetVersionCounter;
    }

    function updateZobristCell(tileIndex, vec) {
        let lo = level.solverZobristLo | 0;
        let hi = level.solverZobristHi | 0;
        const offset = tileIndex * STRIDE_OBJ;
        if (verifyZobrist) {
            const expectedStart = computeZobristBoardHash(level.objects, zobristTables.lo, zobristTables.hi, ignoredHashObjectWords);
            if (lo !== expectedStart.lo || hi !== expectedStart.hi) {
                throw new Error(`Incremental Zobrist hash already drifted before tile ${tileIndex}: ${lo}:${hi} !== ${expectedStart.lo}:${expectedStart.hi}`);
            }
        }
        let anyChanged = 0;
        for (let word = 0; word < STRIDE_OBJ; word++) {
            const oldWord = level.objects[offset + word] | 0;
            const newWord = vec.data[word] | 0;
            //note: recorded before the ignored-words mask - the target-version
            //tracking must see every change, not just hash-relevant ones.
            _changedCellWords[word] = oldWord ^ newWord;
            anyChanged |= _changedCellWords[word];
            let changed = (oldWord ^ newWord) >>> 0;
            if (ignoredHashObjectWords) {
                changed = (changed & ~(ignoredHashObjectWords[word] | 0)) >>> 0;
            }
            const tableOffset = (offset + word) * 32;
            while (changed !== 0) {
                const lowBit = changed & -changed;
                const bit = 31 - Math.clz32(lowBit);
                const tableIndex = tableOffset + bit;
                lo ^= zobristTables.lo[tableIndex];
                hi ^= zobristTables.hi[tableIndex];
                changed = (changed ^ lowBit) >>> 0;
            }
        }
        level.solverZobristLo = lo | 0;
        level.solverZobristHi = hi | 0;
        if (anyChanged !== 0 && trackedConditionFilters.length > 0) {
            updateTargetVersions(tileIndex, vec);
        }
        if (verifyZobrist) {
            const expected = computeZobristBoardHash(level.objects, zobristTables.lo, zobristTables.hi, ignoredHashObjectWords);
            // updateZobristCell runs before the caller writes vec into level.objects, so
            // compare against the board with this one cell patched in.
            const oldWords = [];
            for (let word = 0; word < STRIDE_OBJ; word++) {
                oldWords[word] = level.objects[offset + word];
                level.objects[offset + word] = vec.data[word];
            }
            const patched = computeZobristBoardHash(level.objects, zobristTables.lo, zobristTables.hi, ignoredHashObjectWords);
            for (let word = 0; word < STRIDE_OBJ; word++) {
                level.objects[offset + word] = oldWords[word];
            }
            if ((level.solverZobristLo | 0) !== patched.lo || (level.solverZobristHi | 0) !== patched.hi) {
                throw new Error(`Incremental Zobrist update drifted at tile ${tileIndex}: ${level.solverZobristLo}:${level.solverZobristHi} !== ${patched.lo}:${patched.hi}; old board ${expected.lo}:${expected.hi}`);
            }
        }
    }

    installZobristHash();
    installPlayerPositionsCache();
    activePlayerPositionsCache = { version: 0, positions: null };

    function matchesMask(mask, aggregate, tileIndex) {
        if (!mask || !mask.data) {
            return false;
        }
        const offset = tileIndex * STRIDE_OBJ;
        if (aggregate) {
            for (let word = 0; word < STRIDE_OBJ; word++) {
                const required = mask.data[word] | 0;
                if ((level.objects[offset + word] & required) !== required) {
                    return false;
                }
            }
            return true;
        }
        for (let word = 0; word < STRIDE_OBJ; word++) {
            if ((level.objects[offset + word] & mask.data[word]) !== 0) {
                return true;
            }
        }
        return false;
    }

    function masksEqual(left, right) {
        if (left === right) {
            return true;
        }
        if (!left || !right || !left.data || !right.data || left.data.length !== right.data.length) {
            return false;
        }
        for (let word = 0; word < left.data.length; word++) {
            if ((left.data[word] | 0) !== (right.data[word] | 0)) {
                return false;
            }
        }
        return true;
    }

    function masksIntersect(left, right) {
        if (!left || !right || !left.data || !right.data) {
            return false;
        }
        const length = Math.min(left.data.length, right.data.length);
        for (let word = 0; word < length; word++) {
            if ((left.data[word] & right.data[word]) !== 0) {
                return true;
            }
        }
        return false;
    }

    function maskHasBits(mask) {
        return Boolean(mask && mask.data && !mask.iszero());
    }

    function cloneObjectMask(mask) {
        const result = new BitVec(STRIDE_OBJ);
        if (mask && mask.data) {
            result.ior(mask);
        }
        return result;
    }

    function movementsHaveBits(mask) {
        return Boolean(mask && mask.data && !mask.iszero());
    }

    // Phase 7B-1a+: cells may carry aggregate-direction match bits in
    // anyMovementsPresent rather than movementsPresent. cellMatchesMovement
    // is the analyzer-side "this cell requires any movement bit" predicate.
    function cellMatchesMovement(cell) {
        if (!cell) return false;
        if (movementsHaveBits(cell.movementsPresent)) return true;
        const anyMov = cell.anyMovementsPresent;
        if (anyMov && anyMov.length > 0) {
            for (let i = 0; i < anyMov.length; i++) {
                if (anyMov[i] && !anyMov[i].iszero()) return true;
            }
        }
        return false;
    }

    function objectPresenceMask(cell) {
        const mask = new BitVec(STRIDE_OBJ);
        if (!cell || !cell.objectsPresent || !cell.objectsPresent.data) {
            return mask;
        }
        mask.ior(cell.objectsPresent);
        for (const anyMask of cell.anyObjectsPresent || []) {
            mask.ior(anyMask);
        }
        return mask;
    }

    function movementMaskTouchesObjectMask(movementMask, objectMask) {
        if (!movementMask || !movementMask.data || !objectMask || !objectMask.data) {
            return false;
        }
        for (const objectName of state.idDict || []) {
            const object = state.objects && state.objects[objectName];
            if (!object || !objectMask.get(object.id)) {
                continue;
            }
            if (movementMask.getshiftor(0x1f, 5 * object.layer) !== 0) {
                return true;
            }
        }
        return false;
    }

    function cellChangesObjectMask(cell, objectMask) {
        if (!cell || !cell.replacement || !objectMask || !objectMask.data) {
            return false;
        }
        const present = objectPresenceMask(cell);
        if (masksIntersect(cell.replacement.objectsSet, objectMask)) {
            return true;
        }
        if (masksIntersect(present, objectMask) && masksIntersect(cell.replacement.objectsClear, objectMask)) {
            return true;
        }
        if (masksIntersect(present, objectMask) &&
            (movementMaskTouchesObjectMask(cell.replacement.movementsSet, objectMask) ||
                movementMaskTouchesObjectMask(cell.replacement.movementsClear, objectMask))) {
            return true;
        }
        // Phase 7B-2b: inferred aggregate-direction sinks write movement bits
        // at runtime from the rule's captured concrete direction. Conservatively
        // treat the sink's layer as touched.
        if (masksIntersect(present, objectMask)) {
            const sinks = cell.replacement.inferredAggregateBindings;
            if (sinks && sinks.length > 0) {
                for (const objectName of state.idDict || []) {
                    const object = state.objects && state.objects[objectName];
                    if (!object || !objectMask.get(object.id)) continue;
                    for (let si = 0; si < sinks.length; si++) {
                        if (sinks[si].layerIndex === (object.layer | 0)) return true;
                    }
                }
            }
        }
        return false;
    }

    function foreignSetMask(cell, excludedMask) {
        const mask = new BitVec(STRIDE_OBJ);
        if (!cell || !cell.replacement || !cell.replacement.objectsSet) {
            return mask;
        }
        mask.ior(cell.replacement.objectsSet);
        mask.iclear(objectPresenceMask(cell));
        mask.iclear(excludedMask);
        return mask;
    }

    function rowObjectsSetMask(row) {
        const mask = new BitVec(STRIDE_OBJ);
        for (const cell of row) {
            if (cell && cell.replacement && cell.replacement.objectsSet) {
                mask.ior(cell.replacement.objectsSet);
            }
        }
        return mask;
    }

    function cellChangesObjects(cell) {
        return Boolean(cell && cell.replacement &&
            ((!cell.replacement.objectsSet.iszero()) || (!cell.replacement.objectsClear.iszero())));
    }

    function iorIntersection(target, left, right) {
        if (!left || !right || !left.data || !right.data) {
            return;
        }
        const length = Math.min(target.data.length, left.data.length, right.data.length);
        for (let word = 0; word < length; word++) {
            target.data[word] |= left.data[word] & right.data[word];
        }
    }

    function conditionStaticKey(condition) {
        const parts = [condition[0], condition[4] ? 1 : 0, condition[5] ? 1 : 0];
        for (let word = 0; word < STRIDE_OBJ; word++) {
            parts.push(condition[1].data[word] | 0, condition[2].data[word] | 0);
        }
        return parts.join(':');
    }

    function actorMaskForCondition(condition) {
        const actorMask = new BitVec(STRIDE_OBJ);
        actorMask.ior(condition[1]);
        if (playerMask && playerMask.data && masksIntersect(condition[1], playerMask)) {
            actorMask.ior(playerMask);
        }
        return actorMask;
    }

    function isCancelRule(rule) {
        return (rule.commands || []).some((command) => command && command[0] === 'cancel');
    }

    function inferStaticBlockerMask(condition) {
        const key = conditionStaticKey(condition);
        if (staticBlockerMasks.has(key)) {
            return staticBlockerMasks.get(key);
        }

        const blockers = new BitVec(STRIDE_OBJ);
        const consumed = new BitVec(STRIDE_OBJ);
        const actorMask = actorMaskForCondition(condition);
        const groups = [...(state.rules || []), ...(state.lateRules || [])];

        for (const group of groups) {
            for (const rule of group || []) {
                const cancelRule = isCancelRule(rule);
                for (const row of rule.patterns || []) {
                    const rowSet = rowObjectsSetMask(row);
                    for (let cellIndex = 0; cellIndex < row.length; cellIndex++) {
                        const cell = row[cellIndex];
                        if (!cell || !cell.objectsPresent) {
                            continue;
                        }
                        const cellPresent = objectPresenceMask(cell);
                        const actorCell = masksIntersect(cellPresent, actorMask);
                        if (!actorCell) {
                            continue;
                        }
                        const actorMoves = cellMatchesMovement(cell);
                        const actorChanges = cellChangesObjects(cell);
                        if (!actorMoves && !actorChanges && !cancelRule) {
                            continue;
                        }

                        for (const neighborIndex of [cellIndex - 1, cellIndex + 1]) {
                            if (neighborIndex < 0 || neighborIndex >= row.length) {
                                continue;
                            }
                            const neighbor = row[neighborIndex];
                            if (!neighbor || !neighbor.objectsPresent) {
                                continue;
                            }

                            if ((actorMoves || actorChanges) && maskHasBits(neighbor.objectsMissing)) {
                                blockers.ior(neighbor.objectsMissing);
                            }

                            const neighborPresent = objectPresenceMask(neighbor);
                            if (neighbor.replacement && maskHasBits(neighborPresent)) {
                                const cleared = new BitVec(STRIDE_OBJ);
                                iorIntersection(cleared, neighborPresent, neighbor.replacement.objectsClear);
                                cleared.iclear(rowSet);
                                if (!cleared.iszero()) {
                                    consumed.ior(cleared);
                                }
                            }

                            if (!maskHasBits(neighborPresent)) {
                                continue;
                            }
                            if (cancelRule) {
                                blockers.ior(neighborPresent);
                            } else if (actorChanges && !cellChangesObjects(neighbor)) {
                                blockers.ior(neighborPresent);
                            }
                        }
                    }
                }
            }
        }

        blockers.iclear(consumed);
        blockers.iclear(condition[1]);
        blockers.iclear(condition[2]);
        if (playerMask && playerMask.data) {
            blockers.iclear(playerMask);
        }

        const result = blockers.iszero() ? null : blockers;
        staticBlockerMasks.set(key, result);
        return result;
    }

    function inferSomeOnRoleAnalysis(condition) {
        const key = conditionStaticKey(condition);
        if (someOnRoleAnalyses.has(key)) {
            return someOnRoleAnalyses.get(key);
        }

        const trailMask = new BitVec(STRIDE_OBJ);
        const excludedTrailMask = cloneObjectMask(condition[1]);
        excludedTrailMask.ior(condition[2]);
        if (playerMask && playerMask.data) {
            excludedTrailMask.ior(playerMask);
        }
        if (backgroundMask && backgroundMask.data) {
            excludedTrailMask.ior(backgroundMask);
        }

        let sourceTrailRules = 0;
        let targetChangedRules = 0;
        for (const group of [...(state.rules || []), ...(state.lateRules || [])]) {
            for (const rule of group || []) {
                for (const row of rule.patterns || []) {
                    for (const cell of row) {
                        if (!cell || !cell.objectsPresent) {
                            continue;
                        }
                        if (cellChangesObjectMask(cell, condition[2])) {
                            targetChangedRules++;
                        }
                        const present = objectPresenceMask(cell);
                        if (masksIntersect(present, condition[1]) && cellMatchesMovement(cell)) {
                            const foreign = foreignSetMask(cell, excludedTrailMask);
                            if (!foreign.iszero()) {
                                sourceTrailRules++;
                                trailMask.ior(foreign);
                            }
                        }
                    }
                }
            }
        }

        const analysis = {
            sourceIntersectsPlayer: Boolean(playerMask && playerMask.data && masksIntersect(condition[1], playerMask)),
            targetIntersectsPlayer: Boolean(playerMask && playerMask.data && masksIntersect(condition[2], playerMask)),
            targetChangedRules,
            sourceTrailRules,
            trailMask,
            staticBlockerMask: inferStaticBlockerMask(condition),
        };
        someOnRoleAnalyses.set(key, analysis);
        return analysis;
    }

    function isPlainCondition(condition) {
        return Boolean(condition && allObjectsMask && masksEqual(condition[2], allObjectsMask));
    }

    function singleCondition() {
        return state.winconditions && state.winconditions.length === 1 ? state.winconditions[0] : null;
    }

    function singleAllOnCondition() {
        const condition = singleCondition();
        return condition && condition[0] === 1 && !isPlainCondition(condition) ? condition : null;
    }

    function singleSomeOnCondition() {
        const condition = singleCondition();
        return condition && condition[0] === 0 && !isPlainCondition(condition) ? condition : null;
    }

    function collectMatchingTiles(mask, aggregate) {
        const tiles = [];
        for (let tile = 0; tile < level.n_tiles; tile++) {
            if (matchesMask(mask, aggregate, tile)) {
                tiles.push(tile);
            }
        }
        return tiles;
    }

    function collectUnsatisfiedAllOnTiles(condition) {
        const tiles = [];
        for (let tile = 0; tile < level.n_tiles; tile++) {
            if (matchesMask(condition[1], condition[4], tile) && !matchesMask(condition[2], condition[5], tile)) {
                tiles.push(tile);
            }
        }
        return tiles;
    }

    function collectOverlapTiles(condition) {
        const tiles = [];
        for (let tile = 0; tile < level.n_tiles; tile++) {
            if (matchesMask(condition[1], condition[4], tile) && matchesMask(condition[2], condition[5], tile)) {
                tiles.push(tile);
            }
        }
        return tiles;
    }

    function manhattan(left, right) {
        const leftX = (left / level.height) | 0;
        const leftY = left % level.height;
        const rightX = (right / level.height) | 0;
        const rightY = right % level.height;
        return Math.abs(leftX - rightX) + Math.abs(leftY - rightY);
    }

    function tileX(tile) {
        return (tile / level.height) | 0;
    }

    function tileY(tile) {
        return tile % level.height;
    }

    function tileIndexAt(x, y) {
        return x * level.height + y;
    }

    function inBounds(x, y) {
        return x >= 0 && y >= 0 && x < level.width && y < level.height;
    }

    function bestManhattan(tile, targets) {
        if (targets.length === 0) {
            return BEST_MANHATTAN_EMPTY_TARGETS_PENALTY;
        }
        let best = Infinity;
        for (const target of targets) {
            best = Math.min(best, manhattan(tile, target));
        }
        return distanceOrFallback(best);
    }

    function minPlayerDistanceToTiles(tiles) {
        if (!playerMask || !playerMask.data || tiles.length === 0) {
            return 0;
        }
        const players = collectMatchingTiles(playerMask, playerAggregate);
        if (players.length === 0) {
            return 0;
        }
        let best = Infinity;
        for (const playerTile of players) {
            for (const tile of tiles) {
                best = Math.min(best, manhattan(playerTile, tile));
            }
        }
        return distanceOrFallback(best);
    }

    function minAssignmentDistance(sources, targets) {
        if (sources.length === 0) {
            return 0;
        }
        if (targets.length === 0) {
            return sources.length * 64;
        }
        if (targets.length >= sources.length && sources.length <= 10 && targets.length <= 20) {
            const memo = new Map();
            const targetCountBits = targets.length;
            const dfs = (sourceIndex, usedMask) => {
                if (sourceIndex >= sources.length) {
                    return 0;
                }
                const key = (sourceIndex << targetCountBits) | usedMask;
                const cached = memo.get(key);
                if (cached !== undefined) {
                    return cached;
                }
                let best = Infinity;
                for (let targetIndex = 0; targetIndex < targets.length; targetIndex++) {
                    const targetBit = 1 << targetIndex;
                    if ((usedMask & targetBit) !== 0) {
                        continue;
                    }
                    best = Math.min(
                        best,
                        manhattan(sources[sourceIndex], targets[targetIndex]) + dfs(sourceIndex + 1, usedMask | targetBit)
                    );
                }
                const result = distanceOrFallback(best);
                memo.set(key, result);
                return result;
            };
            return dfs(0, 0);
        }

        const pairs = [];
        for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
            for (let targetIndex = 0; targetIndex < targets.length; targetIndex++) {
                pairs.push({
                    sourceIndex,
                    targetIndex,
                    distance: manhattan(sources[sourceIndex], targets[targetIndex]),
                });
            }
        }
        pairs.sort((left, right) => left.distance - right.distance);
        const usedSources = new Set();
        const usedTargets = new Set();
        let total = 0;
        for (const pair of pairs) {
            if (usedSources.has(pair.sourceIndex) || usedTargets.has(pair.targetIndex)) {
                continue;
            }
            usedSources.add(pair.sourceIndex);
            usedTargets.add(pair.targetIndex);
            total += pair.distance;
            if (usedSources.size === sources.length) {
                break;
            }
        }
        return total + (sources.length - usedSources.size) * 64;
    }

    const allowedMaskCache = new Map();
    function getAllowedMask(condition) {
        let allowed = allowedMaskCache.get(condition);
        if (allowed) {
            return allowed;
        }
        allowed = new Int32Array(STRIDE_OBJ);
        for (let word = 0; word < STRIDE_OBJ; word++) {
            let bits = 0;
            if (condition && condition[1] && condition[1].data) {
                bits |= condition[1].data[word] | 0;
            }
            if (condition && condition[2] && condition[2].data) {
                bits |= condition[2].data[word] | 0;
            }
            if (playerMask && playerMask.data) {
                bits |= playerMask.data[word] | 0;
            }
            allowed[word] = bits;
        }
        allowedMaskCache.set(condition, allowed);
        return allowed;
    }

    function cellHasBlockingObject(tile, condition) {
        const offset = tile * STRIDE_OBJ;
        const allowed = getAllowedMask(condition);
        const objects = level.objects;
        for (let word = 0; word < STRIDE_OBJ; word++) {
            if ((objects[offset + word] & nonBackgroundWords[word] & ~allowed[word]) !== 0) {
                return true;
            }
        }
        return false;
    }

    function cellHasStaticBlockingObject(tile, condition, blockerMask) {
        const offset = tile * STRIDE_OBJ;
        const allowed = getAllowedMask(condition);
        const objects = level.objects;
        const blockerData = blockerMask.data;
        for (let word = 0; word < STRIDE_OBJ; word++) {
            if ((objects[offset + word] & blockerData[word] & ~allowed[word]) !== 0) {
                return true;
            }
        }
        return false;
    }

    function buildTargetLinePresence(condition) {
        targetRowPresence.fill(0);
        targetColPresence.fill(0);
        let targetCount = 0;
        for (let tile = 0; tile < level.n_tiles; tile++) {
            if (!matchesMask(condition[2], condition[5], tile)) {
                continue;
            }
            targetRowPresence[tileY(tile)] = 1;
            targetColPresence[tileX(tile)] = 1;
            targetCount++;
        }
        return targetCount;
    }

    function rowColAlignmentPenalty(unsatisfied, condition) {
        buildTargetLinePresence(condition);
        let penalty = 0;
        for (const tile of unsatisfied) {
            const rowHasTarget = targetRowPresence[tileY(tile)] !== 0;
            const colHasTarget = targetColPresence[tileX(tile)] !== 0;
            if (!rowHasTarget && !colHasTarget) {
                penalty += 2;
            } else if (!rowHasTarget || !colHasTarget) {
                penalty += 1;
            }
        }
        return penalty;
    }

    function nearestTargetLineDistance(tile, targetCount) {
        if (targetCount === 0) {
            return 64;
        }
        const x = tileX(tile);
        const y = tileY(tile);
        if (targetRowPresence[y] !== 0 || targetColPresence[x] !== 0) {
            return 0;
        }
        let best = 64;
        for (let row = 0; row < level.height; row++) {
            if (targetRowPresence[row] !== 0) {
                best = Math.min(best, Math.abs(y - row));
            }
        }
        for (let col = 0; col < level.width; col++) {
            if (targetColPresence[col] !== 0) {
                best = Math.min(best, Math.abs(x - col));
            }
        }
        return best;
    }

    function targetLineDistancePenalty(unsatisfied, condition) {
        const targetCount = buildTargetLinePresence(condition);
        let penalty = 0;
        for (const tile of unsatisfied) {
            penalty += nearestTargetLineDistance(tile, targetCount);
        }
        return penalty;
    }

    function clearPathBetween(left, right, condition) {
        const leftX = tileX(left);
        const leftY = tileY(left);
        const rightX = tileX(right);
        const rightY = tileY(right);
        const dx = Math.sign(rightX - leftX);
        const dy = Math.sign(rightY - leftY);
        let x = leftX + dx;
        let y = leftY + dy;
        while (x !== rightX || y !== rightY) {
            if (cellHasBlockingObject(tileIndexAt(x, y), condition)) {
                return false;
            }
            x += dx;
            y += dy;
        }
        return true;
    }

    function hasClearAlignedTarget(tile, targets, condition) {
        const x = tileX(tile);
        const y = tileY(tile);
        for (const target of targets) {
            if ((tileX(target) === x || tileY(target) === y) && clearPathBetween(tile, target, condition)) {
                return true;
            }
        }
        return false;
    }

    function clearPathPenalty(unsatisfied, targets, condition) {
        if (targets.length === 0) {
            return unsatisfied.length * 16;
        }
        let penalty = 0;
        buildTargetLinePresence(condition);
        for (const tile of unsatisfied) {
            const aligned = targetRowPresence[tileY(tile)] !== 0 || targetColPresence[tileX(tile)] !== 0;
            if (!aligned) {
                penalty += 4;
            } else if (!hasClearAlignedTarget(tile, targets, condition)) {
                penalty += 2;
            }
        }
        return penalty;
    }

    function someOnRowColPenalty(sources, condition) {
        if (buildTargetLinePresence(condition) === 0) {
            return SOME_ON_NO_TARGET_PENALTY;
        }
        let best = 16;
        for (const source of sources) {
            if (matchesMask(condition[2], condition[5], source)) {
                return 0;
            }
            best = Math.min(best, targetRowPresence[tileY(source)] !== 0 || targetColPresence[tileX(source)] !== 0 ? 0 : 1);
        }
        return best;
    }

    function someOnLineDistancePenalty(sources, condition) {
        const targetCount = buildTargetLinePresence(condition);
        if (targetCount === 0) {
            return SOME_ON_NO_TARGET_PENALTY;
        }
        let best = 16;
        for (const source of sources) {
            if (matchesMask(condition[2], condition[5], source)) {
                return 0;
            }
            best = Math.min(best, nearestTargetLineDistance(source, targetCount));
        }
        return best;
    }

    function someOnClearPathPenalty(sources, targets, condition) {
        if (targets.length === 0) {
            return SOME_ON_NO_TARGET_PENALTY;
        }
        let best = 16;
        buildTargetLinePresence(condition);
        for (const source of sources) {
            if (matchesMask(condition[2], condition[5], source)) {
                return 0;
            }
            const aligned = targetRowPresence[tileY(source)] !== 0 || targetColPresence[tileX(source)] !== 0;
            if (!aligned) {
                best = Math.min(best, 4);
            } else if (hasClearAlignedTarget(source, targets, condition)) {
                return 0;
            } else {
                best = Math.min(best, 2);
            }
        }
        return best;
    }

    function plausibleTargetCount(targets, condition) {
        let count = 0;
        for (const target of targets) {
            if (!cellHasBlockingObject(target, condition)) {
                count++;
            }
        }
        return count;
    }

    function rowColGreedyAssignmentDistance(sources, targets) {
        if (sources.length === 0) {
            return 0;
        }
        if (targets.length === 0) {
            return sources.length * 64;
        }
        const pairs = [];
        for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
            const source = sources[sourceIndex];
            const sourceX = tileX(source);
            const sourceY = tileY(source);
            for (let targetIndex = 0; targetIndex < targets.length; targetIndex++) {
                const target = targets[targetIndex];
                if (tileX(target) !== sourceX && tileY(target) !== sourceY) {
                    continue;
                }
                pairs.push({
                    sourceIndex,
                    targetIndex,
                    distance: manhattan(source, target),
                });
            }
        }
        pairs.sort((left, right) => left.distance - right.distance);
        const usedSources = new Set();
        const usedTargets = new Set();
        let total = 0;
        for (const pair of pairs) {
            if (usedSources.has(pair.sourceIndex) || usedTargets.has(pair.targetIndex)) {
                continue;
            }
            usedSources.add(pair.sourceIndex);
            usedTargets.add(pair.targetIndex);
            total += pair.distance;
        }
        for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
            if (usedSources.has(sourceIndex)) {
                continue;
            }
            total += bestManhattan(sources[sourceIndex], targets);
        }
        return total;
    }

    function pushAccessPenalty(unsatisfied, targets, condition) {
        if (targets.length === 0) {
            return unsatisfied.length * 16;
        }
        let penalty = 0;
        for (const tile of unsatisfied) {
            const x = tileX(tile);
            const y = tileY(tile);
            const currentDistance = bestManhattan(tile, targets);
            let anyPush = false;
            let usefulPush = false;
            for (const [dx, dy] of PUSH_ACCESS_DIRECTIONS) {
                const fromX = x - dx;
                const fromY = y - dy;
                const toX = x + dx;
                const toY = y + dy;
                if (!inBounds(fromX, fromY) || !inBounds(toX, toY)) {
                    continue;
                }
                const fromTile = tileIndexAt(fromX, fromY);
                const toTile = tileIndexAt(toX, toY);
                if (cellHasBlockingObject(fromTile, condition) || cellHasBlockingObject(toTile, condition)) {
                    continue;
                }
                anyPush = true;
                if (bestManhattan(toTile, targets) < currentDistance) {
                    usefulPush = true;
                    break;
                }
            }
            if (!anyPush) {
                penalty += 12;
            } else if (!usefulPush) {
                penalty += 4;
            }
        }
        return penalty;
    }

    function getStaticDeadCells(condition) {
        const key = conditionStaticKey(condition);
        let entry = staticDeadCellsCache.get(key);
        if (entry !== undefined) {
            return entry;
        }
        const n = level.n_tiles;
        const W = level.width;
        const H = level.height;
        const blockerMask = inferStaticBlockerMask(condition);
        const blocked = new Uint8Array(n);
        if (blockerMask) {
            for (let tile = 0; tile < n; tile++) {
                if (cellHasStaticBlockingObject(tile, condition, blockerMask)) {
                    blocked[tile] = 1;
                }
            }
        }
        const corner = new Uint8Array(n);
        const edge = new Uint8Array(n);
        for (let x = 0; x < W; x++) {
            for (let y = 0; y < H; y++) {
                const tile = x * H + y;
                const left = x === 0 || blocked[(x - 1) * H + y] !== 0;
                const right = x === W - 1 || blocked[(x + 1) * H + y] !== 0;
                const up = y === 0 || blocked[x * H + (y - 1)] !== 0;
                const down = y === H - 1 || blocked[x * H + (y + 1)] !== 0;
                const horiz = left || right;
                const vert = up || down;
                if (horiz && vert) {
                    corner[tile] = 1;
                } else if (horiz || vert) {
                    edge[tile] = 1;
                }
            }
        }
        // Connected components of non-blocked cells (4-neighbour).
        // componentId[tile] = -1 for blocked cells, otherwise the 0..componentCount-1 id.
        // Used by `regionIsolationPenalty` to detect targets unreachable through static blockers.
        const componentId = new Int32Array(n);
        componentId.fill(-1);
        const queue = new Int32Array(n);
        let componentCount = 0;
        for (let start = 0; start < n; start++) {
            if (blocked[start] || componentId[start] !== -1) continue;
            const id = componentCount++;
            componentId[start] = id;
            let head = 0;
            let tail = 0;
            queue[tail++] = start;
            while (head < tail) {
                const cur = queue[head++];
                const cx = (cur / H) | 0;
                const cy = cur - cx * H;
                if (cx > 0) {
                    const nb = (cx - 1) * H + cy;
                    if (!blocked[nb] && componentId[nb] === -1) { componentId[nb] = id; queue[tail++] = nb; }
                }
                if (cx < W - 1) {
                    const nb = (cx + 1) * H + cy;
                    if (!blocked[nb] && componentId[nb] === -1) { componentId[nb] = id; queue[tail++] = nb; }
                }
                if (cy > 0) {
                    const nb = cx * H + (cy - 1);
                    if (!blocked[nb] && componentId[nb] === -1) { componentId[nb] = id; queue[tail++] = nb; }
                }
                if (cy < H - 1) {
                    const nb = cx * H + (cy + 1);
                    if (!blocked[nb] && componentId[nb] === -1) { componentId[nb] = id; queue[tail++] = nb; }
                }
            }
        }
        entry = { corner, edge, componentId, componentCount };
        staticDeadCellsCache.set(key, entry);
        return entry;
    }

    function deadPositionPenalty(unsatisfied, condition) {
        let penalty = 0;
        buildTargetLinePresence(condition);
        const { corner, edge } = getStaticDeadCells(condition);
        for (const tile of unsatisfied) {
            if (corner[tile]) {
                penalty += 32;
            } else if (edge[tile] &&
                targetRowPresence[tileY(tile)] === 0 &&
                targetColPresence[tileX(tile)] === 0) {
                penalty += 8;
            }
        }
        return penalty;
    }

    /**
     * Counts unsatisfied tiles that sit in a static-blocker-bounded connected
     * component containing no current target tile. Such tiles can never reach
     * a target through pushes, so they're a strict-superset deadlock signal
     * vs the cornered-tile check (every corner is also isolated, but not every
     * isolated tile is a corner). Component IDs are cached per-condition; the
     * per-call cost is one pass over current targets + one pass over unsatisfied.
     */
    function regionIsolationPenalty(unsatisfied, condition) {
        const { componentId, componentCount } = getStaticDeadCells(condition);
        if (componentCount <= 1) {
            return 0;
        }
        const targets = collectMatchingTiles(condition[2], condition[5]);
        if (targets.length === 0) {
            return 0;
        }
        const liveComponent = new Uint8Array(componentCount);
        for (let i = 0; i < targets.length; i++) {
            const cid = componentId[targets[i]];
            if (cid >= 0) {
                liveComponent[cid] = 1;
            }
        }
        let isolated = 0;
        for (let i = 0; i < unsatisfied.length; i++) {
            const cid = componentId[unsatisfied[i]];
            if (cid >= 0 && liveComponent[cid] === 0) {
                isolated++;
            }
        }
        return isolated * 256;
    }

    function obstacleDistanceField(mask, aggregate, condition, distances, blockerMask = null) {
        let head = 0;
        let tail = 0;
        for (let tile = 0; tile < level.n_tiles; tile++) {
            if (matchesMask(mask, aggregate, tile)) {
                distances[tile] = 0;
                obstacleQueue[tail++] = tile;
            } else {
                distances[tile] = Infinity;
            }
        }
        const isBlocked = blockerMask
            ? (next) => cellHasStaticBlockingObject(next, condition, blockerMask)
            : (next) => cellHasBlockingObject(next, condition);
        const levelHeight = level.height;
        const levelWidth = level.width;
        while (head < tail) {
            const tile = obstacleQueue[head++];
            const nextDistance = distances[tile] + 1;
            const x = (tile / levelHeight) | 0;
            const y = tile % levelHeight;
            if (x > 0) {
                const next = (x - 1) * levelHeight + y;
                if (distances[next] === Infinity && !isBlocked(next)) {
                    distances[next] = nextDistance;
                    obstacleQueue[tail++] = next;
                }
            }
            if (x + 1 < levelWidth) {
                const next = (x + 1) * levelHeight + y;
                if (distances[next] === Infinity && !isBlocked(next)) {
                    distances[next] = nextDistance;
                    obstacleQueue[tail++] = next;
                }
            }
            if (y > 0) {
                const next = x * levelHeight + y - 1;
                if (distances[next] === Infinity && !isBlocked(next)) {
                    distances[next] = nextDistance;
                    obstacleQueue[tail++] = next;
                }
            }
            if (y + 1 < levelHeight) {
                const next = x * levelHeight + y + 1;
                if (distances[next] === Infinity && !isBlocked(next)) {
                    distances[next] = nextDistance;
                    obstacleQueue[tail++] = next;
                }
            }
        }
    }

    function matchingDistanceField(mask, aggregate, distances) {
        for (let tile = 0; tile < level.n_tiles; tile++) {
            distances[tile] = matchesMask(mask, aggregate, tile) ? 0 : Infinity;
        }
        for (let x = 0; x < level.width; x++) {
            for (let y = 0; y < level.height; y++) {
                const tile = x * level.height + y;
                let best = distances[tile];
                if (x > 0) best = Math.min(best, distances[(x - 1) * level.height + y] + 1);
                if (y > 0) best = Math.min(best, distances[x * level.height + y - 1] + 1);
                distances[tile] = best;
            }
        }
        for (let x = level.width - 1; x >= 0; x--) {
            for (let y = level.height - 1; y >= 0; y--) {
                const tile = x * level.height + y;
                let best = distances[tile];
                if (x + 1 < level.width) best = Math.min(best, distances[(x + 1) * level.height + y] + 1);
                if (y + 1 < level.height) best = Math.min(best, distances[x * level.height + y + 1] + 1);
                distances[tile] = best;
            }
        }
    }

    //version-tagged chamfer-field cache; valid iff the tagged version equals the
    //current filter-group target version (see updateTargetVersions). A hit is
    //byte-identical to a recompute, so search behaviour cannot change.
    function cachedDistanceField(cacheArray, conditionIndex, mask, aggregate, currentVersion) {
        let cache = cacheArray[conditionIndex];
        if (!cache) {
            cache = cacheArray[conditionIndex] = { version: 0, field: new Float64Array(level.n_tiles) };
        }
        if (cache.version !== currentVersion) {
            matchingDistanceField(mask, aggregate, cache.field);
            cache.version = currentVersion;
        } else if (verifyDistanceFields) {
            matchingDistanceField(mask, aggregate, heuristicDistances);
            for (let tile = 0; tile < level.n_tiles; tile++) {
                if (heuristicDistances[tile] !== cache.field[tile]) {
                    throw new Error(`Cached distance field drifted (condition ${conditionIndex}, tile ${tile}): ${cache.field[tile]} !== ${heuristicDistances[tile]}`);
                }
            }
        }
        return cache.field;
    }
    const filter2FieldCache = [];
    const filter1FieldCache = [];

    // Informative but not admissible for general PuzzleScript (rules can create/destroy/transform;
    // weighted A* uses this for ordering only). See native/src/solver/HEURISTICS_IMPLEMENTATION.md.
    function winconditionDistanceHeuristic() {
        if (!state.winconditions || state.winconditions.length === 0) {
            return 0;
        }
        let score = 0;
        for (let conditionIndex = 0; conditionIndex < state.winconditions.length; conditionIndex++) {
            const condition = state.winconditions[conditionIndex];
            const quantifier = condition[0];
            const filter1 = condition[1];
            const filter2 = condition[2];
            const aggregate1 = condition[4];
            const aggregate2 = condition[5];
            const targetDistances = cachedDistanceField(filter2FieldCache, conditionIndex, filter2, aggregate2, filter2TargetVersion);
            if (quantifier === 1) {
                for (let tile = 0; tile < level.n_tiles; tile++) {
                    if (!matchesMask(filter1, aggregate1, tile)) {
                        continue;
                    }
                    // After matchingDistanceField, distance 0 iff filter2 matches at this tile.
                    if (targetDistances[tile] === 0) {
                        continue;
                    }
                    score += 10 + distanceOrFallback(targetDistances[tile]);
                }
            } else if (quantifier === 0) {
                let passed = false;
                let best = 64;
                for (let tile = 0; tile < level.n_tiles; tile++) {
                    if (!matchesMask(filter1, aggregate1, tile)) {
                        continue;
                    }
                    if (targetDistances[tile] === 0) {
                        passed = true;
                        break;
                    }
                    best = Math.min(best, distanceOrFallback(targetDistances[tile]));
                }
                score += passed ? 0 : best;
            } else if (quantifier === -1) {
                for (let tile = 0; tile < level.n_tiles; tile++) {
                    if (matchesMask(filter1, aggregate1, tile) && targetDistances[tile] === 0) {
                        score += 10;
                    }
                }
            }
        }

        if (score > 0 && playerMask && playerMask.data) {
            let hasPlayer = false;
            let best = 64;
            for (let conditionIndex = 0; conditionIndex < state.winconditions.length; conditionIndex++) {
                const condition = state.winconditions[conditionIndex];
                conditionDistances[conditionIndex] = cachedDistanceField(filter1FieldCache, conditionIndex, condition[1], condition[4], filter1TargetVersion);
            }
            for (let tile = 0; tile < level.n_tiles; tile++) {
                if (!matchesMask(playerMask, playerAggregate, tile)) {
                    continue;
                }
                hasPlayer = true;
                for (const distances of conditionDistances) {
                    best = Math.min(best, distanceOrFallback(distances[tile]));
                }
            }
            if (hasPlayer) {
                score += Math.min(best, 16);
            }
        }
        return score;
    }

    /** Shared prelude for all-on heuristics that extend the wincondition score (one `winconditionDistanceHeuristic` + unsatisfied scan). */
    function withAllOnWinconditionExtra(extra) {
        const base = winconditionDistanceHeuristic();
        const condition = singleAllOnCondition();
        if (base <= 0 || !condition) {
            return base;
        }
        const unsatisfied = collectUnsatisfiedAllOnTiles(condition);
        return extra(base, unsatisfied, condition);
    }

    function allOnCountHeuristic() {
        const condition = singleAllOnCondition();
        if (!condition) {
            return winconditionDistanceHeuristic();
        }
        const unsatisfied = collectUnsatisfiedAllOnTiles(condition);
        return unsatisfied.length * 10;
    }

    function allOnRowColTiebreakHeuristic() {
        return withAllOnWinconditionExtra((base, unsatisfied, condition) =>
            base + rowColAlignmentPenalty(unsatisfied, condition) / 1024);
    }

    function allOnLineDistanceHeuristic() {
        return withAllOnWinconditionExtra((base, unsatisfied, condition) =>
            base + targetLineDistancePenalty(unsatisfied, condition));
    }

    function allOnClearPathHeuristic() {
        return withAllOnWinconditionExtra((base, unsatisfied, condition) => {
            const targets = collectMatchingTiles(condition[2], condition[5]);
            return base + clearPathPenalty(unsatisfied, targets, condition);
        });
    }

    function allOnGoalCoverageHeuristic() {
        return withAllOnWinconditionExtra((base, unsatisfied, condition) => {
            const targets = collectMatchingTiles(condition[2], condition[5]);
            const usableTargets = plausibleTargetCount(targets, condition);
            const shortage = Math.max(0, unsatisfied.length - usableTargets);
            return base + shortage * 32;
        });
    }

    function allOnRowColMatchingHeuristic() {
        const condition = singleAllOnCondition();
        if (!condition) {
            return winconditionDistanceHeuristic();
        }
        const unsatisfied = collectUnsatisfiedAllOnTiles(condition);
        const targets = collectMatchingTiles(condition[2], condition[5]);
        return unsatisfied.length * 10 + rowColGreedyAssignmentDistance(unsatisfied, targets);
    }

    function allOnPlayerNearestTiebreakHeuristic() {
        return withAllOnWinconditionExtra((base, unsatisfied) =>
            base + Math.min(minPlayerDistanceToTiles(unsatisfied), 16) / 1024);
    }

    function allOnPushAccessHeuristic() {
        return withAllOnWinconditionExtra((base, unsatisfied, condition) => {
            const targets = collectMatchingTiles(condition[2], condition[5]);
            return base + pushAccessPenalty(unsatisfied, targets, condition);
        });
    }

    function allOnDeadPositionHeuristic() {
        return withAllOnWinconditionExtra((base, unsatisfied, condition) =>
            base + deadPositionPenalty(unsatisfied, condition));
    }

    function allOnDeadIsolatedHeuristic() {
        return withAllOnWinconditionExtra((base, unsatisfied, condition) =>
            base + deadPositionPenalty(unsatisfied, condition) + regionIsolationPenalty(unsatisfied, condition));
    }

    function allOnMatchingScore(unsatisfied, targets) {
        return unsatisfied.length * 10 + minAssignmentDistance(unsatisfied, targets);
    }

    function allOnMatchingHeuristic() {
        const condition = singleAllOnCondition();
        if (!condition) {
            return winconditionDistanceHeuristic();
        }
        const unsatisfied = collectUnsatisfiedAllOnTiles(condition);
        const targets = collectMatchingTiles(condition[2], condition[5]);
        return allOnMatchingScore(unsatisfied, targets);
    }

    function allOnPlayerTiebreakHeuristic() {
        return withAllOnWinconditionExtra((base, unsatisfied, condition) => {
            const targets = collectMatchingTiles(condition[2], condition[5]);
            const assignment = minAssignmentDistance(unsatisfied, targets);
            const player = minPlayerDistanceToTiles(unsatisfied);
            return base + Math.min(assignment, 255) / 1024 + Math.min(player, 16) / 65536;
        });
    }

    function allOnMinMatchingHeuristic() {
        const base = winconditionDistanceHeuristic();
        const condition = singleAllOnCondition();
        if (!condition) {
            return base;
        }
        return Math.min(base, allOnMatchingHeuristic());
    }

    function allOnObstacleHeuristic() {
        const condition = singleAllOnCondition();
        if (!condition) {
            return winconditionDistanceHeuristic();
        }
        obstacleDistanceField(condition[2], condition[5], condition, obstacleDistances);
        let score = 0;
        for (const tile of collectUnsatisfiedAllOnTiles(condition)) {
            score += 10 + distanceOrFallback(obstacleDistances[tile]);
        }
        return score;
    }

    function allOnPlayerHeuristic() {
        const condition = singleAllOnCondition();
        if (!condition) {
            return winconditionDistanceHeuristic();
        }
        const unsatisfied = collectUnsatisfiedAllOnTiles(condition);
        const targets = collectMatchingTiles(condition[2], condition[5]);
        return unsatisfied.length * 10 +
            minAssignmentDistance(unsatisfied, targets) +
            Math.min(minPlayerDistanceToTiles(unsatisfied), 16);
    }

    function allOnDeadlockHeuristic() {
        const condition = singleAllOnCondition();
        if (!condition) {
            return winconditionDistanceHeuristic();
        }
        const unsatisfied = collectUnsatisfiedAllOnTiles(condition);
        const targets = collectMatchingTiles(condition[2], condition[5]);
        const { corner } = getStaticDeadCells(condition);
        let deadlocks = 0;
        for (const tile of unsatisfied) {
            if (corner[tile]) {
                deadlocks++;
            }
        }
        return allOnMatchingScore(unsatisfied, targets) + deadlocks * 32;
    }

    function someOnMinHeuristic() {
        const condition = singleSomeOnCondition();
        if (!condition) {
            return winconditionDistanceHeuristic();
        }
        const sources = collectMatchingTiles(condition[1], condition[4]);
        const targets = collectMatchingTiles(condition[2], condition[5]);
        let best = Infinity;
        for (const source of sources) {
            if (matchesMask(condition[2], condition[5], source)) {
                return 0;
            }
            best = Math.min(best, bestManhattan(source, targets));
        }
        return distanceOrFallback(best);
    }

    function someOnRowColTiebreakHeuristic() {
        const base = winconditionDistanceHeuristic();
        const condition = singleSomeOnCondition();
        if (base <= 0 || !condition) {
            return base;
        }
        const sources = collectMatchingTiles(condition[1], condition[4]);
        return base + someOnRowColPenalty(sources, condition) / 1024;
    }

    function someOnLineDistanceHeuristic() {
        const base = winconditionDistanceHeuristic();
        const condition = singleSomeOnCondition();
        if (base <= 0 || !condition) {
            return base;
        }
        const sources = collectMatchingTiles(condition[1], condition[4]);
        return base + someOnLineDistancePenalty(sources, condition);
    }

    function someOnClearPathHeuristic() {
        const base = winconditionDistanceHeuristic();
        const condition = singleSomeOnCondition();
        if (base <= 0 || !condition) {
            return base;
        }
        const sources = collectMatchingTiles(condition[1], condition[4]);
        const targets = collectMatchingTiles(condition[2], condition[5]);
        return base + someOnClearPathPenalty(sources, targets, condition);
    }

    function someOnPlayerHeuristic() {
        const condition = singleSomeOnCondition();
        if (!condition) {
            return winconditionDistanceHeuristic();
        }
        const sources = collectMatchingTiles(condition[1], condition[4]);
        const targets = collectMatchingTiles(condition[2], condition[5]);
        const players = playerMask && playerMask.data ? collectMatchingTiles(playerMask, playerAggregate) : [];
        let best = Infinity;
        for (const source of sources) {
            if (matchesMask(condition[2], condition[5], source)) {
                return 0;
            }
            const sourceToTarget = bestManhattan(source, targets);
            if (players.length === 0) {
                best = Math.min(best, sourceToTarget);
                continue;
            }
            for (const playerTile of players) {
                best = Math.min(best, manhattan(playerTile, source) + sourceToTarget);
            }
        }
        return distanceOrFallback(best);
    }

    function someOnObstacleHeuristic() {
        const condition = singleSomeOnCondition();
        if (!condition) {
            return winconditionDistanceHeuristic();
        }
        obstacleDistanceField(condition[2], condition[5], condition, obstacleDistances);
        let best = Infinity;
        for (const source of collectMatchingTiles(condition[1], condition[4])) {
            if (matchesMask(condition[2], condition[5], source)) {
                return 0;
            }
            best = Math.min(best, obstacleDistances[source]);
        }
        return distanceOrFallback(best);
    }

    function someOnStaticBlockersHeuristic() {
        const condition = singleSomeOnCondition();
        if (!condition) {
            return winconditionDistanceHeuristic();
        }
        const blockerMask = inferStaticBlockerMask(condition);
        if (!blockerMask) {
            return winconditionDistanceHeuristic();
        }
        obstacleDistanceField(condition[2], condition[5], condition, obstacleDistances, blockerMask);
        let best = Infinity;
        for (const source of collectMatchingTiles(condition[1], condition[4])) {
            if (matchesMask(condition[2], condition[5], source)) {
                return 0;
            }
            best = Math.min(best, obstacleDistances[source]);
        }
        return distanceOrFallback(best);
    }

    function someOnStaticBlockersTiebreakHeuristic() {
        const base = winconditionDistanceHeuristic();
        const condition = singleSomeOnCondition();
        if (base <= 0 || !condition) {
            return base;
        }
        const blockerMask = inferStaticBlockerMask(condition);
        if (!blockerMask) {
            return base;
        }
        obstacleDistanceField(condition[2], condition[5], condition, obstacleDistances, blockerMask);
        let best = Infinity;
        for (const source of collectMatchingTiles(condition[1], condition[4])) {
            if (matchesMask(condition[2], condition[5], source)) {
                return 0;
            }
            best = Math.min(best, obstacleDistances[source]);
        }
        return base + Math.min(distanceOrFallback(best), 64) / 1024;
    }

    function someOnRoleStaticHeuristic() {
        const condition = singleSomeOnCondition();
        if (!condition) {
            return winconditionDistanceHeuristic();
        }
        const analysis = inferSomeOnRoleAnalysis(condition);
        if (!analysis.sourceIntersectsPlayer) {
            return someOnMinHeuristic();
        }
        if (analysis.targetChangedRules > 0) {
            return winconditionDistanceHeuristic();
        }
        if (analysis.sourceTrailRules > 0) {
            return someOnStaticBlockersTiebreakHeuristic();
        }
        if (analysis.staticBlockerMask) {
            return someOnStaticBlockersHeuristic();
        }
        return winconditionDistanceHeuristic();
    }

    function noOnCountHeuristic() {
        const condition = singleCondition();
        if (!condition || condition[0] !== -1 || isPlainCondition(condition)) {
            return winconditionDistanceHeuristic();
        }
        return collectOverlapTiles(condition).length * 10;
    }

    function computeNoOnEscapeScore(condition, offenders) {
        const escapeTiles = [];
        for (let tile = 0; tile < level.n_tiles; tile++) {
            if (!matchesMask(condition[2], condition[5], tile)) {
                escapeTiles.push(tile);
            }
        }
        let score = 0;
        for (const offender of offenders) {
            score += 10 + bestManhattan(offender, escapeTiles);
        }
        return score;
    }

    function noOnEscapeHeuristic() {
        const condition = singleCondition();
        if (!condition || condition[0] !== -1 || isPlainCondition(condition)) {
            return winconditionDistanceHeuristic();
        }
        return computeNoOnEscapeScore(condition, collectOverlapTiles(condition));
    }

    function noOnPlayerHeuristic() {
        const condition = singleCondition();
        if (!condition || condition[0] !== -1 || isPlainCondition(condition)) {
            return winconditionDistanceHeuristic();
        }
        const offenders = collectOverlapTiles(condition);
        // Tiebreak scale matches all-on player tiebreaks (not added at full Manhattan magnitude).
        return computeNoOnEscapeScore(condition, offenders) + Math.min(minPlayerDistanceToTiles(offenders), 16) / 1024;
    }

    function somePlainExistsHeuristic() {
        const condition = singleCondition();
        if (!condition || condition[0] !== 0 || !isPlainCondition(condition)) {
            return winconditionDistanceHeuristic();
        }
        return collectMatchingTiles(condition[1], condition[4]).length > 0 ? 0 : 64;
    }

    function somePlainPlayerHeuristic() {
        const condition = singleCondition();
        if (!condition || condition[0] !== 0 || !isPlainCondition(condition)) {
            return winconditionDistanceHeuristic();
        }
        const sources = collectMatchingTiles(condition[1], condition[4]);
        if (sources.length === 0) {
            return 64;
        }
        return Math.min(minPlayerDistanceToTiles(sources), 16);
    }

    function noPlainCountHeuristic() {
        const condition = singleCondition();
        if (!condition || condition[0] !== -1 || !isPlainCondition(condition)) {
            return winconditionDistanceHeuristic();
        }
        return collectMatchingTiles(condition[1], condition[4]).length * 10;
    }

    function noPlainClusterHeuristic() {
        const condition = singleCondition();
        if (!condition || condition[0] !== -1 || !isPlainCondition(condition)) {
            return winconditionDistanceHeuristic();
        }
        let count = 0;
        let adjacentPairs = 0;
        for (let tile = 0; tile < level.n_tiles; tile++) {
            if (!matchesMask(condition[1], condition[4], tile)) {
                continue;
            }
            count++;
            const x = (tile / level.height) | 0;
            const y = tile % level.height;
            if (x + 1 < level.width && matchesMask(condition[1], condition[4], (x + 1) * level.height + y)) {
                adjacentPairs++;
            }
            if (y + 1 < level.height && matchesMask(condition[1], condition[4], x * level.height + y + 1)) {
                adjacentPairs++;
            }
        }
        return Math.max(0, count * 12 - Math.min(count * 4, adjacentPairs * 3));
    }

    /** Per-condition router: same as `allOnClearPathHeuristic` for single-all-on levels, plus static-deadlock corner penalty across every all-on condition (uses A3's `getStaticDeadCells` cache). The corner penalty is base-scale (32 per cornered unsatisfied source) — meant as a real lower-bound contribution, not just a tiebreak. */
    /**
     * Per-shape router. The empirical picture in this corpus:
     *   - For ALL X ON Y conditions, the specialized signals (corner deadlock,
     *     region isolation) really help — they prune unwinnable branches.
     *   - For SOME X ON Y and NO X ON Y, none of the existing specialized
     *     heuristics beat the base `allOnClearPathHeuristic` (which falls
     *     through to `winconditionDistanceHeuristic` when there's no all-on).
     *     `some-on-static-blockers` and `no-on-escape` both score ~610 vs
     *     winconditions' 617 standalone.
     *
     * So `auto` adds all-on specialized signals when applicable, and
     * otherwise leaves the base alone. It dispatches per condition (so a
     * mixed-shape level still gets all-on penalties on its all-on conditions),
     * which is the structurally-correct win-condition-aware behaviour the
     * earlier `'all-on-dead-isolated'` default lacked. New SOME/NO specialized
     * adders (D4/D7 in JS_SOLVER_NEXT.md) will plug in here when they exist.
     */
    function buildAutoHeuristicBreakdown() {
        const breakdown = [];
        const conditions = state.winconditions || [];
        if (conditions.length === 0) {
            return ['wincondition-distance'];
        }
        breakdown.push('base:all-on-clear-path');
        for (let i = 0; i < conditions.length; i++) {
            const condition = conditions[i];
            if (condition[0] !== 1 || isPlainCondition(condition)) {
                breakdown.push(`cond${i}:passthrough`);
            } else {
                breakdown.push(`cond${i}:dead-position+region-isolation`);
            }
        }
        return breakdown;
    }
    const autoHeuristicBreakdown = heuristicName === 'auto' ? buildAutoHeuristicBreakdown() : null;

    function autoHeuristic(timingAcc) {
        if (timingAcc && autoHeuristicBreakdown) {
            timingAcc.heuristic_breakdown = autoHeuristicBreakdown;
        }
        const conditions = state.winconditions || [];
        if (conditions.length === 0) {
            return recordHeuristicScoreMs(timingAcc, () => winconditionDistanceHeuristic());
        }
        const base = recordHeuristicScoreMs(timingAcc, () => allOnClearPathHeuristic());
        if (base <= 0) {
            return base;
        }
        const extra = recordHeuristicClassifyMs(timingAcc, () => {
            let penalty = 0;
            for (let i = 0; i < conditions.length; i++) {
                const condition = conditions[i];
                if (condition[0] !== 1 || isPlainCondition(condition)) continue;
                const unsatisfied = collectUnsatisfiedAllOnTiles(condition);
                if (unsatisfied.length === 0) continue;
                penalty += deadPositionPenalty(unsatisfied, condition);
                penalty += regionIsolationPenalty(unsatisfied, condition);
            }
            return penalty;
        });
        return base + extra;
    }

    function noPlainPlayerHeuristic() {
        const condition = singleCondition();
        if (!condition || condition[0] !== -1 || !isPlainCondition(condition)) {
            return winconditionDistanceHeuristic();
        }
        const remaining = collectMatchingTiles(condition[1], condition[4]);
        return remaining.length * 10 + Math.min(minPlayerDistanceToTiles(remaining), 16);
    }

    const HEURISTIC_FUNCTIONS = {
        'zero': () => 0,
        'all-on-count': allOnCountHeuristic,
        'all-on-rowcol-tiebreak': allOnRowColTiebreakHeuristic,
        'all-on-line-distance': allOnLineDistanceHeuristic,
        'all-on-clear-path': allOnClearPathHeuristic,
        'all-on-goal-coverage': allOnGoalCoverageHeuristic,
        'all-on-rowcol-matching': allOnRowColMatchingHeuristic,
        'all-on-player-nearest-tiebreak': allOnPlayerNearestTiebreakHeuristic,
        'all-on-push-access': allOnPushAccessHeuristic,
        'all-on-dead-position': allOnDeadPositionHeuristic,
        'all-on-dead-isolated': allOnDeadIsolatedHeuristic,
        'all-on-player-tiebreak': allOnPlayerTiebreakHeuristic,
        'all-on-min-matching': allOnMinMatchingHeuristic,
        'all-on-matching': allOnMatchingHeuristic,
        'all-on-obstacle': allOnObstacleHeuristic,
        'all-on-player': allOnPlayerHeuristic,
        'all-on-deadlock': allOnDeadlockHeuristic,
        'some-on-rowcol-tiebreak': someOnRowColTiebreakHeuristic,
        'some-on-line-distance': someOnLineDistanceHeuristic,
        'some-on-clear-path': someOnClearPathHeuristic,
        'some-on-min': someOnMinHeuristic,
        'some-on-player': someOnPlayerHeuristic,
        'some-on-obstacle': someOnObstacleHeuristic,
        'some-on-static-blockers': someOnStaticBlockersHeuristic,
        'some-on-static-blockers-tiebreak': someOnStaticBlockersTiebreakHeuristic,
        'some-on-role-static': someOnRoleStaticHeuristic,
        'no-on-count': noOnCountHeuristic,
        'no-on-escape': noOnEscapeHeuristic,
        'no-on-player': noOnPlayerHeuristic,
        'some-plain-exists': somePlainExistsHeuristic,
        'some-plain-player': somePlainPlayerHeuristic,
        'no-plain-count': noPlainCountHeuristic,
        'no-plain-cluster': noPlainClusterHeuristic,
        'no-plain-player': noPlainPlayerHeuristic,
        'auto': autoHeuristic,
        'winconditions': allOnClearPathHeuristic,
    };
    const selectedHeuristic = HEURISTIC_FUNCTIONS[heuristicName] || allOnClearPathHeuristic;
    function heuristic(timingAcc) {
        if (heuristicName === 'auto') {
            return autoHeuristic(timingAcc);
        }
        return recordHeuristicScoreMs(timingAcc, selectedHeuristic);
    }

    function flagsForHash() {
        let flags = 0;
        flags = ((flags * 31 + (curlevel | 0)) | 0);
        flags = ((flags * 31 + (titleScreen ? 1 : 0)) | 0);
        flags = ((flags * 31 + (textMode ? 1 : 0)) | 0);
        flags = ((flags * 31 + (titleMode | 0)) | 0);
        flags = ((flags * 31 + (titleSelection | 0)) | 0);
        flags = ((flags * 31 + (titleSelected ? 1 : 0)) | 0);
        flags = ((flags * 31 + (messageselected ? 1 : 0)) | 0);
        flags = ((flags * 31 + (restartTargetIsCheckpoint ? 1 : 0)) | 0);
        flags = ((flags * 31 + (loadedLevelSeed | 0)) | 0);
        flags = ((flags * 31 + (winning ? 1 : 0)) | 0);
        flags = ((flags * 31 + (againing ? 1 : 0)) | 0);
        return flags;
    }

    function hash() {
        if (!level || !level.objects || level.objects.length !== objectWordCount || level.width !== width || level.height !== height || textMode) {
            return hashCurrentState();
        }
        if (verifyZobrist) {
            const expected = computeZobristBoardHash(level.objects, zobristTables.lo, zobristTables.hi, ignoredHashObjectWords);
            if ((level.solverZobristLo | 0) !== expected.lo || (level.solverZobristHi | 0) !== expected.hi) {
                throw new Error(`Incremental Zobrist hash drifted: ${level.solverZobristLo}:${level.solverZobristHi} !== ${expected.lo}:${expected.hi}`);
            }
        }
        return zobristHasher(
            level.solverZobristLo | 0,
            level.solverZobristHi | 0,
            flagsForHash(),
            usesRandom && RandomGen && RandomGen._state
        );
    }

    function capture() {
        return {
            objects: new Int32Array(level.objects),
            oldflickscreendat: Array.isArray(oldflickscreendat) ? oldflickscreendat.slice() : [],
            restartTarget: usesCheckpoint ? cloneLevelData(restartTarget) : null,
            random: usesRandom ? cloneRandomState(RandomGen) : null,
            curlevel,
            curlevelTarget: cloneLevelData(curlevelTarget),
            titleScreen,
            textMode,
            titleMode,
            titleSelection,
            titleSelected,
            messageselected,
            messagetext,
            winning,
            againing,
            loadedLevelSeed,
            restartTargetIsCheckpoint,
            zobristTableId,
            zobristLo: level.solverZobristLo | 0,
            zobristHi: level.solverZobristHi | 0,
            filter1TargetVersion,
            filter2TargetVersion,
            playerTargetVersion,
        };
    }

    //fused copy of snapshot.objects into level.objects that rebuilds the
    //row/col/map object-content masks in the same traversal (stride-specialized
    //generated code; rows accumulate in a flat scratch). Movements are zeroed by
    //restore, so the movement masks are simply cleared. Marks the masks valid so
    //processInput skips its own calculateRowColMasks pass (the flag is one-shot;
    //see processInput).
    const restoreMasksFn = generate_solverRestoreObjectsAndMasks(STRIDE_OBJ, movementWordCount > 0 ? STRIDE_MOV : 0);
    const rowMaskScratch = new Int32Array(height > 0 ? height * STRIDE_OBJ : 0);
    function restoreObjectsAndMasks(snapshotObjects) {
        if (!level.colCellContents || level.colCellContents.length !== width ||
            !level.rowCellContents || level.rowCellContents.length !== height ||
            !level.mapCellContents || level.mapCellContents.data.length !== STRIDE_OBJ) {
            level.objects.set(snapshotObjects);
            level.rowColMasksValid = false;
            return;
        }
        restoreMasksFn(level, snapshotObjects, width, height, rowMaskScratch);
    }

    function restore(snapshot) {
        if (!level || !level.objects || level.objects.length !== objectWordCount || level.width !== width || level.height !== height) {
            level.solverExternalBackup = null;
            restoreSnapshot({
                levelState: {
                    dat: snapshot.objects,
                    width,
                    height,
                    oldflickscreendat: snapshot.oldflickscreendat,
                },
                backups: [],
                restartTarget: usesCheckpoint ? snapshot.restartTarget : restartTarget,
                random: snapshot.random,
                curlevel: snapshot.curlevel,
                curlevelTarget: snapshot.curlevelTarget,
                titleScreen: snapshot.titleScreen,
                textMode: snapshot.textMode,
                titleMode: snapshot.titleMode,
                titleSelection: snapshot.titleSelection,
                titleSelected: snapshot.titleSelected,
                messageselected: snapshot.messageselected,
                messagetext: snapshot.messagetext,
                winning: snapshot.winning,
                againing: snapshot.againing,
                loadedLevelSeed: snapshot.loadedLevelSeed,
                restartTargetIsCheckpoint: snapshot.restartTargetIsCheckpoint,
            });
            if (turnBackupScratch) {
                level.solverExternalBackup = turnBackupScratch;
            }
            level.rowColMasksValid = false;
            return;
        }
        restoreObjectsAndMasks(snapshot.objects);
        if (turnBackupScratch) {
            level.solverExternalBackup = turnBackupScratch;
        } else {
            level.solverExternalBackup = null;
        }
        if (snapshot.zobristTableId === zobristTableId) {
            level.solverZobristLo = snapshot.zobristLo | 0;
            level.solverZobristHi = snapshot.zobristHi | 0;
            filter1TargetVersion = snapshot.filter1TargetVersion;
            filter2TargetVersion = snapshot.filter2TargetVersion;
            playerTargetVersion = snapshot.playerTargetVersion;
        } else {
            recomputeZobrist();
        }
        if (level.movements && level.movements.length === movementWordCount) {
            level.movements.fill(0);
        }
        if (state.rigid) {
            zeroBitVecArray(level.rigidMovementAppliedMask);
            zeroBitVecArray(level.rigidGroupIndexMask);
        }
        oldflickscreendat = Array.isArray(snapshot.oldflickscreendat) ? snapshot.oldflickscreendat.slice() : [];
        backups = [];
        if (usesCheckpoint) {
            restartTarget = cloneLevelData(snapshot.restartTarget);
        }
        if (usesRandom) {
            restoreRandomState(snapshot.random);
        }
        curlevel = snapshot.curlevel;
        curlevelTarget = cloneLevelData(snapshot.curlevelTarget);
        titleScreen = snapshot.titleScreen;
        textMode = snapshot.textMode;
        titleMode = snapshot.titleMode;
        titleSelection = snapshot.titleSelection;
        titleSelected = snapshot.titleSelected;
        messageselected = snapshot.messageselected;
        messagetext = snapshot.messagetext;
        winning = snapshot.winning;
        againing = snapshot.againing;
        loadedLevelSeed = snapshot.loadedLevelSeed;
        restartTargetIsCheckpoint = snapshot.restartTargetIsCheckpoint;
        level.commandQueue = [];
        level.commandQueueSourceRules = [];
        //row/col masks were already rebuilt by restoreObjectsAndMasks (fused
        //with the snapshot copy), which set level.rowColMasksValid.
    }

    function objectsMatchForVisited(snapshotObjects) {
        if (!ignoredHashObjectWords) {
            return int32ArraysEqual(level.objects, snapshotObjects);
        }
        if (!snapshotObjects || level.objects.length !== snapshotObjects.length) {
            return false;
        }
        for (let index = 0; index < level.objects.length; index++) {
            const ignored = ignoredHashObjectWords[index % ignoredHashObjectWords.length] | 0;
            if (((level.objects[index] ^ snapshotObjects[index]) & ~ignored) !== 0) {
                return false;
            }
        }
        return true;
    }

    function matchesSnapshot(snapshot) {
        return level &&
            level.objects &&
            level.objects.length === objectWordCount &&
            level.width === width &&
            level.height === height &&
            objectsMatchForVisited(snapshot.objects) &&
            (!usesRandom || randomStateEqual(RandomGen && RandomGen._state, snapshot.random && snapshot.random.state)) &&
            curlevel === snapshot.curlevel &&
            titleScreen === snapshot.titleScreen &&
            textMode === snapshot.textMode &&
            titleMode === snapshot.titleMode &&
            titleSelection === snapshot.titleSelection &&
            titleSelected === snapshot.titleSelected &&
            messageselected === snapshot.messageselected &&
            restartTargetIsCheckpoint === snapshot.restartTargetIsCheckpoint &&
            loadedLevelSeed === snapshot.loadedLevelSeed &&
            (!textMode || messagetext === snapshot.messagetext) &&
            winning === snapshot.winning &&
            againing === snapshot.againing;
    }

    return {
        capture,
        restore,
        hash,
        matchesSnapshot,
        heuristic,
        heuristicName,
        hashMode: `${usesRandom ? 'incremental_zobrist_with_rng' : 'incremental_zobrist'}${staticHash.count > 0 ? `_static${staticHash.count}` : ''}${hashProjection.count > 0 ? `_hash_projection${hashProjection.count}` : ''}`,
        hashProjectionCount: hashProjection.count || 0,
        hashProjectionBlockers: hashProjection.blockers || [],
        snapshotMode: usesCheckpoint ? 'specialized_typed_array_checkpoint' : 'specialized_typed_array_no_undo',
    };
}

function randomHashPayload() {
    if (!RandomGen || !RandomGen._state) {
        return '';
    }
    const state = RandomGen._state;
    return `${state.i},${state.j},${state.s.join(',')}`;
}

function hashCurrentState() {
    const payload = JSON.stringify({
        curlevel,
        titleScreen,
        textMode,
        titleMode,
        titleSelection,
        winning,
        againing,
        serialized: typeof convertLevelToString === 'function' ? convertLevelToString() : '',
        message: textMode ? messagetext : '',
        random: randomHashPayload(),
    });
    return crypto.createHash('sha1').update(payload).digest('hex');
}

function settleAgain(stepProfile = null) {
    // Some corpus games intentionally use `again` as animation. robot arm has
    // a reachable 3-cycle, so the cap is load-bearing for solver harnesses.
    let pass = 0;
    for (; pass < 500 && againing; pass++) {
        againing = false;
        if (SOLVER_AGAIN_PROFILE && stepProfile) {
            stepProfile.process_input_calls++;
        }
        processInput(-1, undefined, undefined, true);
    }
    if (SOLVER_AGAIN_PROFILE && stepProfile) {
        stepProfile.again_passes += pass;
    }
    return pass;
}

// Player/oracle-style drain for level-start `again` left by run_rules_on_level_start.
// Uses the again-probe path (processInput(-1)), not skipAgainProbe, so the root
// search node matches the settled board native Drain / desktop play expose.
function drainStartupAgainForSolver(stepProfile = null) {
    let pass = 0;
    for (; pass < 500 && againing; pass++) {
        againing = false;
        if (SOLVER_AGAIN_PROFILE && stepProfile) {
            stepProfile.process_input_calls++;
        }
        processInput(-1);
    }
    if (SOLVER_AGAIN_PROFILE && stepProfile) {
        stepProfile.again_passes += pass;
    }
    return pass;
}

//PUZZLESCRIPT_SOLVER_NOOP_PROBE=1: measure (without acting on it) how a
//candidate E1 no-op predicate would perform. For each direction step, check
//whether every player's move-target cell is occupied by a non-background
//object; tally against the actual step outcome. probe_blocked_changed counts
//would-be false positives - the number that must reach zero (via static-only
//blocker refinement) before any skip predicate is sound for a game.
const SOLVER_NOOP_PROBE = process.env.PUZZLESCRIPT_SOLVER_NOOP_PROBE === '1';
const PROBE_DELTAS = { 0: [0, -1], 1: [-1, 0], 2: [0, 1], 3: [1, 0] }; //input code -> [dx,dy]
function probeAllMoveTargetsBlocked(inputCode) {
    const delta = PROBE_DELTAS[inputCode];
    if (!delta || !level || !level.objects || !state.layerMasks || !Number.isInteger(state.backgroundlayer)) {
        return null;
    }
    const backgroundMask = state.layerMasks[state.backgroundlayer];
    const positions = getPlayerPositions();
    if (positions.length === 0) {
        return null;
    }
    const strideObj = STRIDE_OBJ;
    for (let i = 0; i < positions.length; i++) {
        const pos = positions[i];
        const x = (pos / level.height) | 0;
        const y = pos % level.height;
        const tx = x + delta[0];
        const ty = y + delta[1];
        if (tx < 0 || ty < 0 || tx >= level.width || ty >= level.height) {
            continue; //off-board counts as blocked
        }
        const offset = (tx * level.height + ty) * strideObj;
        let occupied = false;
        for (let word = 0; word < strideObj; word++) {
            if ((level.objects[offset + word] & ~(backgroundMask.data[word] | 0)) !== 0) {
                occupied = true;
                break;
            }
        }
        if (!occupied) {
            return false;
        }
    }
    return true;
}

function stepSolverAction(action, stepProfile = null) {
    const previousStepProfile = currentSolverStepProfile;
    const previousRuleHotspots = currentSolverRuleHotspots;
    currentSolverStepProfile = stepProfile;
    currentSolverRuleHotspots = SOLVER_RULE_HOTSPOTS && stepProfile ? stepProfile._ruleHotspots : null;
    try {
        const beforeLevel = curlevel;
        const beforeTitle = titleScreen;
        let changed = false;
        let probeBlocked = null;
        if (SOLVER_NOOP_PROBE && stepProfile && !textMode && !titleScreen) {
            probeBlocked = probeAllMoveTargetsBlocked(action.input);
        }
        if (action.input === 4 && textMode && !titleScreen) {
            if (state.levels[curlevel] && state.levels[curlevel].message !== undefined) {
                nextLevel();
            } else {
                textMode = false;
                messagetext = '';
                messageselected = false;
            }
            changed = true;
        } else {
            if (SOLVER_AGAIN_PROFILE && stepProfile) {
                stepProfile.process_input_calls++;
            }
            changed = Boolean(processInput(action.input, undefined, undefined, true));
        }
        if (probeBlocked !== null) {
            stepProfile.probe_dir_steps = (stepProfile.probe_dir_steps || 0) + 1;
            if (!changed) {
                stepProfile.probe_noops = (stepProfile.probe_noops || 0) + 1;
            }
            if (probeBlocked) {
                stepProfile.probe_blocked = (stepProfile.probe_blocked || 0) + 1;
                if (changed) {
                    stepProfile.probe_blocked_changed = (stepProfile.probe_blocked_changed || 0) + 1;
                } else {
                    stepProfile.probe_blocked_noop = (stepProfile.probe_blocked_noop || 0) + 1;
                }
            }
        }
        settleAgain(stepProfile);
        // A win command can finish the level without changing any object bits.
        const solved = curlevel !== beforeLevel || (!beforeTitle && titleScreen);
        return { changed, solved };
    } finally {
        currentSolverStepProfile = previousStepProfile;
        currentSolverRuleHotspots = previousRuleHotspots;
    }
}

function solverLevelSeed(game, levelIndex) {
    return `solver:${game}:${levelIndex}`;
}

function replaySolutionOnCurrentCompiledState(game, levelIndex, solution) {
    if (!Array.isArray(solution)) {
        return { status: 'invalid_solution', steps: 0, error: 'solution is not an array' };
    }
    try {
        if (typeof resetParserErrorState === 'function') {
            resetParserErrorState();
        }
        activePlayerPositionsCache = null;
        loadLevelFromState(state, levelIndex, solverLevelSeed(game, levelIndex));
        drainStartupAgainForSolver();
        if (state.levels[levelIndex] && state.levels[levelIndex].message !== undefined && curlevel === levelIndex) {
            return { status: 'skipped_message', steps: 0 };
        }
        if (curlevel !== levelIndex || titleScreen) {
            return { status: 'solved', steps: 0 };
        }
        if (textMode) {
            return { status: 'skipped_message', steps: 0 };
        }
        for (let index = 0; index < solution.length; index++) {
            const token = solution[index];
            const actions = textMode ? ACTIONS_WITH_ACTION : solverActionsForGame();
            const action = actions.find(candidate => candidate.token === token);
            if (!action) {
                const error = token === 'action' ? 'action disabled by noaction' : `unknown action token: ${token}`;
                return { status: 'invalid_solution', steps: index, error };
            }
            const step = stepSolverAction(action);
            if (step.solved) {
                return { status: 'solved', steps: index + 1 };
            }
        }
        return { status: 'not_solved', steps: solution.length };
    } catch (error) {
        return {
            status: 'replay_error',
            steps: 0,
            error: error && error.stack ? error.stack : String(error),
        };
    }
}

class MinHeap {
    constructor() {
        this.items = [];
    }

    get length() {
        return this.items.length;
    }

    less(a, b) {
        return solverQueueLess(a, b);
    }

    push(item) {
        const items = this.items;
        items.push(item);
        let index = items.length - 1;
        while (index > 0) {
            const parent = (index - 1) >>> 1;
            const parentItem = items[parent];
            if (!this.less(item, parentItem)) {
                break;
            }
            items[index] = parentItem;
            index = parent;
        }
        items[index] = item;
    }

    pop() {
        const items = this.items;
        if (items.length === 0) {
            return null;
        }
        const first = items[0];
        const last = items.pop();
        const length = items.length;
        if (length > 0) {
            let index = 0;
            const half = length >>> 1;
            while (index < half) {
                let best = index * 2 + 1;
                const right = best + 1;
                let bestItem = items[best];
                if (right < length) {
                    const rightItem = items[right];
                    if (this.less(rightItem, bestItem)) {
                        best = right;
                        bestItem = rightItem;
                    }
                }
                if (!this.less(bestItem, last)) {
                    break;
                }
                items[index] = bestItem;
                index = best;
            }
            items[index] = last;
        }
        return first;
    }
}

class VisitedStateBuckets {
    constructor(nodes, solverOps) {
        this.nodes = nodes;
        this.solverOps = solverOps;
        this.buckets = new Map();
        this.size = 0;
        this.collisions = 0;
    }

    addInitial(key, nodeIndex) {
        const entry = { depth: 0, index: nodeIndex };
        this.buckets.set(key, entry);
        this.size = 1;
        return entry;
    }

    find(key, depth) {
        const bucket = this.buckets.get(key);
        if (bucket === undefined) {
            return { duplicate: false, entry: null, collided: false };
        }
        const entries = Array.isArray(bucket) ? bucket : [bucket];
        for (const entry of entries) {
            if (!this.solverOps.matchesSnapshot(this.nodes[entry.index].snapshot)) {
                continue;
            }
            if (entry.depth <= depth) {
                return { duplicate: true, entry, collided: false };
            }
            return { duplicate: false, entry, collided: false };
        }
        return { duplicate: false, entry: null, collided: true };
    }

    record(key, depth, nodeIndex, existingEntry, collided) {
        if (existingEntry) {
            existingEntry.depth = depth;
            existingEntry.index = nodeIndex;
            return existingEntry;
        }
        const entry = { depth, index: nodeIndex };
        const bucket = this.buckets.get(key);
        if (bucket === undefined) {
            this.buckets.set(key, entry);
        } else if (Array.isArray(bucket)) {
            bucket.push(entry);
        } else {
            this.buckets.set(key, [bucket, entry]);
        }
        this.size++;
        if (collided) {
            this.collisions++;
        }
        return entry;
    }
}

// Keep one mutable visited record per exact state. Older nodes retain their
// snapshots and parent chains, while record.index identifies the current path.
function recordVisitedDepth(map, key, depth, index) {
    let entry = map.get(key);
    if (entry) { entry.depth = depth; entry.index = index; }
    else { entry = { depth, index }; map.set(key, entry); }
    return entry;
}

function skipStaleFrontierNode(node, index, result) {
    result.frontier_pops++;
    if (node.visitedEntry.index === index) return false;
    result.stale_frontier_entries++;
    if (!SKIP_STALE_FRONTIER) return false;
    result.stale_pops++;
    return true;
}

function reconstruct(nodes, index, finalToken) {
    const reversed = [finalToken];
    let cursor = index;
    while (cursor >= 0) {
        const node = nodes[cursor];
        if (node.parent >= 0) {
            reversed.push(node.input);
        }
        cursor = node.parent;
    }
    return reversed.reverse();
}

function reconstructMacro(nodes, index, finalTokens) {
    const chunks = [finalTokens];
    let cursor = index;
    while (cursor >= 0) {
        const node = nodes[cursor];
        if (node.parent >= 0 && Array.isArray(node.input)) {
            chunks.push(node.input);
        }
        cursor = node.parent;
    }
    return chunks.reverse().flat();
}

function tryFinalizeSolvedModeResult(modeResult, nodes, parentIndex, action, game, levelIndex, searchStarted) {
    const solution = reconstruct(nodes, parentIndex, action.token);
    if (VERIFY_SOLUTION_REPLAY) {
        const replay = replaySolutionOnCurrentCompiledState(game, levelIndex, solution);
        if (replay.status !== 'solved') {
            modeResult.replay_rejected = (modeResult.replay_rejected || 0) + 1;
            return false;
        }
    }
    modeResult.solution = solution;
    modeResult.solution_length = solution.length;
    modeResult.elapsed_ms = Date.now() - searchStarted;
    modeResult.status = 'solved';
    return true;
}

function tryFinalizeSolvedMacroResult(modeResult, nodes, parentIndex, tokens, pushDepth, game, levelIndex, searchStarted) {
    const solution = reconstructMacro(nodes, parentIndex, tokens);
    if (VERIFY_SOLUTION_REPLAY) {
        const replay = replaySolutionOnCurrentCompiledState(game, levelIndex, solution);
        if (replay.status !== 'solved') {
            modeResult.replay_rejected = (modeResult.replay_rejected || 0) + 1;
            return false;
        }
    }
    modeResult.solution = solution;
    modeResult.solution_length = solution.length;
    modeResult.push_depth = pushDepth;
    modeResult.elapsed_ms = Date.now() - searchStarted;
    modeResult.status = 'solved';
    return true;
}

function restoreNaiveObjectsSnapshot(snapshot) {
    const objects = level.objects;
    for (let index = 0; index < snapshot.length; index++) {
        objects[index] = snapshot[index];
    }
    // PS+ only queues object words; between turns the live board has no movement bits.
    if (level.movements) {
        level.movements.fill(0);
    }
    level.rowColMasksValid = false;
    winning = false;
    againing = false;
}

function runNaivePsPlusSolver(game, levelIndex, timeoutMs, compileMs, options, result, searchStarted, deadline) {
    const modeResult = createSolverResult(game, levelIndex, timeoutMs, compileMs);
    resetSolverWakePruneCountersForMode();
    if (SOLVER_RULE_HOTSPOTS) {
        modeResult._ruleHotspots = new Map();
    }
    modeResult.load_ms = result.load_ms;
    modeResult.strategy = 'naive';
    modeResult.heuristic = 'psplus-winconditions';
    modeResult.hash_mode = 'objects_toString';
    modeResult.snapshot_mode = 'objects_only';
    if (SOLVER_RULE_HOTSPOTS) {
        modeResult._ruleHotspots = new Map();
    }
    if (!_o10) {
        throw new Error('PuzzleScriptPlus naive solver requires engine scratch cell _o10');
    }
    const initialCurlevel = curlevel;
    const initialTitleScreen = titleScreen;
    const initialRestartTarget = restartTarget;
    const initialRestartTargetIsCheckpoint = restartTargetIsCheckpoint;
    const distanceTable = createDistanceTable(level.n_tiles, level.height);
    const getScore = createPsPlusGetScore(state, level, distanceTable, _o10);
    const actions = solverActionsForGame().slice();
    const restoreNaiveSnapshot = (snapshot) => {
        restoreNaiveObjectsSnapshot(snapshot);
        curlevel = initialCurlevel;
        titleScreen = initialTitleScreen;
        textMode = false;
        restartTarget = initialRestartTarget;
        restartTargetIsCheckpoint = initialRestartTargetIsCheckpoint;
    };
    runNaiveSolver({
        deadline,
        actions,
        level,
        getScore,
        stepAction(action) {
            const beforeRestartTarget = restartTarget;
            const stepResult = stepSolverAction(action, modeResult);
            return {
                // The naive search drops unchanged steps before checking solved.
                changed: stepResult.changed || stepResult.solved,
                solved: stepResult.solved || Boolean(winning ||
                    (restartTargetIsCheckpoint && restartTarget !== beforeRestartTarget)),
            };
        },
        restoreObjects: restoreNaiveSnapshot,
        createObjectsSnapshot() {
            return new Int32Array(level.objects);
        },
        result: modeResult,
        searchStarted,
    });
    if (VERIFY_SOLUTION_REPLAY && modeResult.status === 'solved') {
        const replay = replaySolutionOnCurrentCompiledState(game, levelIndex, modeResult.solution);
        if (replay.status !== 'solved') {
            modeResult.replay_rejected = 1;
            modeResult.status = 'exhausted';
            modeResult.solution = [];
            modeResult.solution_length = 0;
        }
    }
    return finalizeRuleHotspots(modeResult);
}

function createSolverResult(game, levelIndex, timeoutMs, compileMs) {
    const result = {
        game,
        level: levelIndex,
        status: 'exhausted',
        solution: [],
        solution_length: 0,
        push_depth: 0,
        elapsed_ms: 0,
        expanded: 0,
        generated: 0,
        process_input_calls: 0,
        again_passes: 0,
        unique_states: 0,
        duplicates: 0,
        step_no_op: 0,
        step_changed: 0,
        hash_collisions: 0,
        frontier_pops: 0,
        stale_frontier_entries: 0,
        stale_pops: 0,
        replay_rejected: 0,
        max_frontier: 0,
        timeout_ms: timeoutMs,
        compile_ms: compileMs,
        static_analysis_ms: 0,
        static_optimization_removed_rules: 0,
        removed_inert_rules: 0,
        removed_cosmetic_objects: 0,
        removed_collision_layers: 0,
        removed_cosmetic_rules: 0,
        removed_win_irrelevant_rules: 0,
        merged_object_aliases: 0,
        merged_object_groups: 0,
        inserted_noaction_metadata: 0,
        solver_opt_ms_inert: 0,
        solver_opt_ms_cosmetic: 0,
        solver_opt_ms_cosmetic_rules: 0,
        solver_opt_ms_win_relevance: 0,
        solver_opt_ms_merge: 0,
        solver_opt_ms_action: 0,
        solver_optimization_gated: false,
        solver_hash_projection_projected_objects: 0,
        solver_hash_projection_blocked: false,
        solver_hash_projection_blockers: [],
        certified_wake_prune_attached_rules: 0,
        certified_wake_prune_complete: false,
        load_ms: 0,
        clone_ms: 0,
        snapshot_ms: 0,
        step_ms: 0,
        heuristic_ms: 0,
        heuristic_classify_ms: 0,
        heuristic_score_ms: 0,
        heuristic_breakdown: null,
        hash_ms: 0,
        queue_ms: 0,
        reconstruct_ms: 0,
        step_profile_early_rules_ms: 0,
        step_profile_movement_ms: 0,
        step_profile_late_rules_ms: 0,
        step_profile_other_rules_ms: 0,
        step_profile_command_ms: 0,
        step_profile_win_ms: 0,
        step_profile_rule_match_ms: 0,
        step_profile_rule_apply_ms: 0,
        rule_hotspots: [],
        probe_dir_steps: 0,
        probe_noops: 0,
        probe_blocked: 0,
        probe_blocked_changed: 0,
        probe_blocked_noop: 0,
        hash_mode: null,
        snapshot_mode: null,
        strategy: null,
        adaptive_step_cost: false,
        adaptive_step_cost_triggered: 0,
        heuristic: 'zero',
    };
    return zeroWakePruneCounterFields(result);
}

function attachSolverHashProjectionMetrics(result, solverOps) {
    const count = solverOps && solverOps.hashProjectionCount ? solverOps.hashProjectionCount : 0;
    const blockers = solverOps && Array.isArray(solverOps.hashProjectionBlockers)
        ? solverOps.hashProjectionBlockers
        : [];
    result.solver_hash_projection_projected_objects = count;
    result.solver_hash_projection_blockers = blockers.slice();
    result.solver_hash_projection_blocked = blockers.length > 0 && count === 0;
}

function solveLevel(game, levelIndex, timeoutMs, compileMs, options = {}) {
    // Keep this experiment separate from compiler, wake and hash rewrites.
    const standalone = options.solverPrivateRandom && !options.solverOptPasses && !options.solverOptimizeStatic &&
        !options.solverCertifiedWakePrune && !options.solverStaticHash && !options.solverHashProjection && !options.forceNoaction;
    const group = standalone && privateRandomGroup(state);
    if (!group) return solveWithCurrentRules(game, levelIndex, timeoutMs, compileMs, options);

    const original = state.rules;
    let projected;
    try {
        state.rules = original.filter(rules => rules !== group);
        projected = solveWithCurrentRules(game, levelIndex, timeoutMs, compileMs, options);
    } finally {
        state.rules = original;
    }
    projected.solver_private_random_line = group[0].lineNumber;
    if (projected.status === 'solved') {
        const start = performance.now();
        const replay = replaySolutionOnCurrentCompiledState(game, levelIndex, projected.solution);
        assertReplaySolved('private_random', game, levelIndex, projected.solution, replay);
        projected.solver_private_random_replay_ms = performance.now() - start;
        projected.elapsed_ms += projected.solver_private_random_replay_ms;
    }
    return projected;
}

function solveWithCurrentRules(game, levelIndex, timeoutMs, compileMs, options) {
    const result = createSolverResult(game, levelIndex, timeoutMs, compileMs);
    if (options.solverWakePruneCounters) {
        process.env.PUZZLESCRIPT_WAKE_PRUNE_COUNTERS = '1';
    }
    const useHashBuckets = process.env.PUZZLESCRIPT_DISABLE_HASH_BUCKETS !== '1';
    const timeBlock = SOLVER_DETAIL_TIMING
        ? (acc, field, fn) => {
            const t0 = performance.now();
            const ret = fn();
            acc[field] += performance.now() - t0;
            return ret;
        }
        : (acc, field, fn) => fn();
    const seed = solverLevelSeed(game, levelIndex);
    // Error/warning strings accumulate globally and trip the MAX_ERRORS_FOR_REAL
    // "noping out" throw order-dependently across attempts; reset per attempt.
    if (typeof resetParserErrorState === 'function') {
        resetParserErrorState();
    }
    //deactivate any previous level's player-position cache before loading; the
    //write hook from the old specialization is dead on the freshly built level.
    activePlayerPositionsCache = null;
    const loadStart = performance.now();
    loadLevelFromState(state, levelIndex, seed);
    drainStartupAgainForSolver();
    result.load_ms = performance.now() - loadStart;
    if (state.levels[levelIndex] && state.levels[levelIndex].message !== undefined && curlevel === levelIndex) {
        result.status = 'skipped_message';
        return result;
    }
    // Startup rules + drained again may complete the level with no player input.
    if (curlevel !== levelIndex || titleScreen) {
        result.status = 'solved';
        result.solution = [];
        result.elapsed_ms = performance.now() - loadStart;
        return result;
    }
    if (textMode) {
        result.status = 'skipped_message';
        return result;
    }

    const searchStarted = Date.now();
    const deadline = Number.isFinite(timeoutMs) ? searchStarted + timeoutMs : Infinity;
    const strategy = options.strategy || DEFAULT_STRATEGY;

    if (strategy === 'naive') {
        return runNaivePsPlusSolver(game, levelIndex, timeoutMs, compileMs, options, result, searchStarted, deadline);
    }

    const initialSnapshot = createSolverLevelSpecialization(options).capture();

    const runMode = (mode, modeDeadline) => {
        const modeResult = createSolverResult(game, levelIndex, timeoutMs, compileMs);
        resetSolverWakePruneCountersForMode();
        if (SOLVER_RULE_HOTSPOTS) {
            modeResult._ruleHotspots = new Map();
        }
        modeResult.load_ms = result.load_ms;
        modeResult.strategy = mode;
        const adaptiveStepCostActive = !!options.adaptiveStepCost && mode === 'weighted-astar' && SOLVER_DETAIL_TIMING;
        modeResult.adaptive_step_cost = adaptiveStepCostActive;
        modeResult.heuristic = mode === 'bfs' ? 'zero' : (options.solverHeuristic || DEFAULT_SOLVER_HEURISTIC);
        const solverOps = createSolverLevelSpecialization(options);
        modeResult.hash_mode = solverOps.hashMode;
        modeResult.snapshot_mode = solverOps.snapshotMode;
        attachSolverHashProjectionMetrics(modeResult, solverOps);
        timeBlock(modeResult, 'clone_ms', () => {
            solverOps.restore(initialSnapshot);
        });
        const noveltyTracker = createSolverNoveltyTracker(options);
        const nodes = timeBlock(modeResult, 'snapshot_ms', () => [
            { snapshot: solverOps.capture(), parent: -1, input: null, depth: 0 },
        ]);
        const visited = useHashBuckets ? new VisitedStateBuckets(nodes, solverOps) : null;
        const bestDepth = useHashBuckets ? null : new Map();
        timeBlock(modeResult, 'hash_ms', () => {
            const initialHash = solverOps.hash();
            if (useHashBuckets) {
                nodes[0].visitedEntry = visited.addInitial(initialHash, 0);
            } else {
                nodes[0].visitedEntry = recordVisitedDepth(bestDepth, initialHash, 0, 0);
            }
        });
        modeResult.unique_states = useHashBuckets ? visited.size : bestDepth.size;
        const frontier = new MinHeap();
        let initialHeuristic = 0;
        if (mode !== 'bfs') {
            initialHeuristic = invokeHeuristic(solverOps, modeResult);
        }
        frontier.push({
            priority: priorityForMode(mode, 0, initialHeuristic, options.astarWeight || 2),
            novelty: noveltyTracker ? 1 : undefined,
            tie: 0,
            index: 0,
        });
        modeResult.max_frontier = 1;
        let tie = 1;
        const actions = solverActionsForGame();

        while (frontier.length > 0) {
            if (Date.now() >= modeDeadline) {
                modeResult.status = 'timeout';
                break;
            }
            const entry = SOLVER_DETAIL_TIMING
                ? timeBlock(modeResult, 'queue_ms', () => frontier.pop())
                : frontier.pop();
            const node = nodes[entry.index];
            if (skipStaleFrontierNode(node, entry.index, modeResult)) continue;
            modeResult.expanded++;

            for (const action of actions) {
                if (SOLVER_DETAIL_TIMING) {
                    timeBlock(modeResult, 'clone_ms', () => {
                        solverOps.restore(node.snapshot);
                    });
                } else {
                    solverOps.restore(node.snapshot);
                }

                const stepResult = SOLVER_DETAIL_TIMING
                    ? timeBlock(modeResult, 'step_ms', () => stepSolverAction(action, modeResult))
                    : stepSolverAction(action, modeResult);
                modeResult.generated++;

                if (stepResult.solved) {
                    let finalized = false;
                    if (SOLVER_DETAIL_TIMING) {
                        finalized = timeBlock(modeResult, 'reconstruct_ms', () =>
                            tryFinalizeSolvedModeResult(modeResult, nodes, entry.index, action, game, levelIndex, searchStarted)
                        );
                    } else {
                        finalized = tryFinalizeSolvedModeResult(modeResult, nodes, entry.index, action, game, levelIndex, searchStarted);
                    }
                    if (!finalized) {
                        continue;
                    }
                    return finalizeRuleHotspots(modeResult);
                }
                if (!stepResult.changed) {
                    modeResult.step_no_op++;
                    continue;
                }
                modeResult.step_changed++;

                const key = SOLVER_DETAIL_TIMING
                    ? timeBlock(modeResult, 'hash_ms', () => solverOps.hash())
                    : solverOps.hash();
                const childDepth = node.depth + 1;
                let visitedMatch = null;
                if (useHashBuckets) {
                    visitedMatch = visited.find(key, childDepth);
                    if (visitedMatch.duplicate) {
                        modeResult.duplicates++;
                        continue;
                    }
                } else {
                    if (bestDepth.has(key) && bestDepth.get(key).depth <= childDepth) {
                        modeResult.duplicates++;
                        continue;
                    }
                    // Attach the stable record after the snapshot has been captured.
                }
                const snapshot = SOLVER_DETAIL_TIMING
                    ? timeBlock(modeResult, 'snapshot_ms', () => solverOps.capture())
                    : solverOps.capture();
                nodes.push({
                    snapshot,
                    parent: entry.index,
                    input: action.token,
                    depth: childDepth,
                });
                const childIndex = nodes.length - 1;
                if (useHashBuckets) {
                    nodes[childIndex].visitedEntry = visited.record(key, childDepth, childIndex, visitedMatch.entry, visitedMatch.collided);
                    modeResult.unique_states = visited.size;
                    modeResult.hash_collisions = visited.collisions;
                } else {
                    nodes[childIndex].visitedEntry = recordVisitedDepth(bestDepth, key, childDepth, childIndex);
                    modeResult.unique_states = bestDepth.size;
                }
                const novelty = noveltyTracker
                    ? (noveltyTracker.testAndRecord(level.objects) ? 0 : 1)
                    : undefined;
                let childHeuristic = 0;
                if (mode !== 'bfs') {
                    childHeuristic = invokeHeuristic(solverOps, modeResult);
                }
                let priorityMode = mode;
                if (adaptiveStepCostActive
                    && modeResult.generated >= 64
                    && modeResult.step_ms > 0
                    && modeResult.step_ms / modeResult.generated > 0.2) {
                    priorityMode = 'greedy';
                    modeResult.adaptive_step_cost_triggered++;
                }
                if (SOLVER_DETAIL_TIMING) {
                    timeBlock(modeResult, 'queue_ms', () => {
                        frontier.push({
                            priority: priorityForMode(priorityMode, childDepth, childHeuristic, options.astarWeight || 2),
                            novelty,
                            tie: tie++,
                            index: childIndex,
                        });
                    });
                } else {
                    frontier.push({
                        priority: priorityForMode(priorityMode, childDepth, childHeuristic, options.astarWeight || 2),
                        novelty,
                        tie: tie++,
                        index: childIndex,
                    });
                }
                modeResult.max_frontier = Math.max(modeResult.max_frontier, frontier.length);
            }
        }

        modeResult.solution_length = modeResult.solution.length;
        modeResult.elapsed_ms = Date.now() - searchStarted;
        return finalizeRuleHotspots(modeResult);
    };

    const runPushSpace = (modeDeadline) => {
        const modeResult = createSolverResult(game, levelIndex, timeoutMs, compileMs);
        resetSolverWakePruneCountersForMode();
        if (SOLVER_RULE_HOTSPOTS) {
            modeResult._ruleHotspots = new Map();
        }
        modeResult.load_ms = result.load_ms;
        modeResult.strategy = 'push-space';
        modeResult.heuristic = 'push-macro-bfs';
        const solverOps = createSolverLevelSpecialization(options);
        modeResult.hash_mode = solverOps.hashMode;
        modeResult.snapshot_mode = solverOps.snapshotMode;
        attachSolverHashProjectionMetrics(modeResult, solverOps);
        timeBlock(modeResult, 'clone_ms', () => {
            solverOps.restore(initialSnapshot);
        });

        const playerMask = state.playerMask && state.playerMask[1];
        if (!playerMask || !playerMask.data) {
            modeResult.status = 'exhausted';
            modeResult.elapsed_ms = Date.now() - searchStarted;
            return finalizeRuleHotspots(modeResult);
        }
        const blockingWords = createPushSpaceBlockingWords(state, STRIDE_OBJ);

        const nodes = timeBlock(modeResult, 'snapshot_ms', () => [
            { snapshot: solverOps.capture(), parent: -1, input: null, depth: 0 },
        ]);
        const visited = useHashBuckets ? new VisitedStateBuckets(nodes, solverOps) : null;
        const bestDepth = useHashBuckets ? null : new Map();
        timeBlock(modeResult, 'hash_ms', () => {
            const initialHash = solverOps.hash();
            if (useHashBuckets) {
                nodes[0].visitedEntry = visited.addInitial(initialHash, 0);
            } else {
                nodes[0].visitedEntry = recordVisitedDepth(bestDepth, initialHash, 0, 0);
            }
        });
        modeResult.unique_states = useHashBuckets ? visited.size : bestDepth.size;

        const frontier = new MinHeap();
        frontier.push({ priority: 0, tie: 0, index: 0 });
        modeResult.max_frontier = 1;
        let tie = 1;

        while (frontier.length > 0) {
            if (Date.now() >= modeDeadline) {
                modeResult.status = 'timeout';
                break;
            }
            const entry = SOLVER_DETAIL_TIMING
                ? timeBlock(modeResult, 'queue_ms', () => frontier.pop())
                : frontier.pop();
            const node = nodes[entry.index];
            if (skipStaleFrontierNode(node, entry.index, modeResult)) continue;
            if (SOLVER_DETAIL_TIMING) {
                timeBlock(modeResult, 'clone_ms', () => {
                    solverOps.restore(node.snapshot);
                });
            } else {
                solverOps.restore(node.snapshot);
            }
            const playerPositions = getPlayerPositions();
            if (playerPositions.length !== 1) {
                continue;
            }
            const reachable = computePushSpaceReachability({
                objects: level.objects,
                width: level.width,
                height: level.height,
                stride: STRIDE_OBJ,
                startTiles: playerPositions,
                blockingLayerWords: blockingWords,
            });
            modeResult.expanded++;

            for (let standTile = 0; standTile < level.n_tiles; standTile++) {
                if (!reachable.reachable[standTile]) {
                    continue;
                }
                const standX = (standTile / level.height) | 0;
                const standY = standTile % level.height;
                for (const action of DIRECTION_ACTIONS) {
                    const delta = DIRECTION_TOKEN_DELTAS[action.token];
                    const targetX = standX + delta[0];
                    const targetY = standY + delta[1];
                    if (targetX < 0 || targetX >= level.width || targetY < 0 || targetY >= level.height) {
                        continue;
                    }
                    const targetTile = targetX * level.height + targetY;
                    if (!wordsTouchMaskAt(level.objects, STRIDE_OBJ, targetTile, blockingWords)) {
                        continue;
                    }
                    const walkPath = reachable.pathTo(standTile);
                    if (walkPath === null) {
                        continue;
                    }
                    const macro = walkPath.concat(action.token);
                    if (SOLVER_DETAIL_TIMING) {
                        timeBlock(modeResult, 'clone_ms', () => {
                            solverOps.restore(node.snapshot);
                        });
                    } else {
                        solverOps.restore(node.snapshot);
                    }

                    let macroChanged = false;
                    let failedMacro = false;
                    for (let macroIndex = 0; macroIndex < macro.length; macroIndex++) {
                        const macroAction = DIRECTION_ACTIONS.find(candidate => candidate.token === macro[macroIndex]);
                        const stepResult = SOLVER_DETAIL_TIMING
                            ? timeBlock(modeResult, 'step_ms', () => stepSolverAction(macroAction, modeResult))
                            : stepSolverAction(macroAction, modeResult);
                        modeResult.generated++;
                        if (stepResult.solved) {
                            const solvedTokens = macro.slice(0, macroIndex + 1);
                            let finalized = false;
                            if (SOLVER_DETAIL_TIMING) {
                                finalized = timeBlock(modeResult, 'reconstruct_ms', () =>
                                    tryFinalizeSolvedMacroResult(modeResult, nodes, entry.index, solvedTokens, node.depth + 1, game, levelIndex, searchStarted)
                                );
                            } else {
                                finalized = tryFinalizeSolvedMacroResult(modeResult, nodes, entry.index, solvedTokens, node.depth + 1, game, levelIndex, searchStarted);
                            }
                            if (!finalized) {
                                failedMacro = true;
                                break;
                            }
                            return finalizeRuleHotspots(modeResult);
                        }
                        if (stepResult.changed) {
                            modeResult.step_changed++;
                            macroChanged = true;
                        } else {
                            modeResult.step_no_op++;
                            failedMacro = true;
                            break;
                        }
                    }
                    if (failedMacro || !macroChanged) {
                        continue;
                    }

                    const key = SOLVER_DETAIL_TIMING
                        ? timeBlock(modeResult, 'hash_ms', () => solverOps.hash())
                        : solverOps.hash();
                    const childDepth = node.depth + 1;
                    let visitedMatch = null;
                    if (useHashBuckets) {
                        visitedMatch = visited.find(key, childDepth);
                        if (visitedMatch.duplicate) {
                            modeResult.duplicates++;
                            continue;
                        }
                    } else {
                        if (bestDepth.has(key) && bestDepth.get(key).depth <= childDepth) {
                            modeResult.duplicates++;
                            continue;
                        }
                        // Attach the stable record after the snapshot has been captured.
                    }
                    const snapshot = SOLVER_DETAIL_TIMING
                        ? timeBlock(modeResult, 'snapshot_ms', () => solverOps.capture())
                        : solverOps.capture();
                    nodes.push({
                        snapshot,
                        parent: entry.index,
                        input: macro,
                        depth: childDepth,
                    });
                    const childIndex = nodes.length - 1;
                    if (useHashBuckets) {
                        nodes[childIndex].visitedEntry = visited.record(key, childDepth, childIndex, visitedMatch.entry, visitedMatch.collided);
                        modeResult.unique_states = visited.size;
                        modeResult.hash_collisions = visited.collisions;
                    } else {
                        nodes[childIndex].visitedEntry = recordVisitedDepth(bestDepth, key, childDepth, childIndex);
                        modeResult.unique_states = bestDepth.size;
                    }
                    if (SOLVER_DETAIL_TIMING) {
                        timeBlock(modeResult, 'queue_ms', () => {
                            frontier.push({ priority: childDepth, tie: tie++, index: childIndex });
                        });
                    } else {
                        frontier.push({ priority: childDepth, tie: tie++, index: childIndex });
                    }
                    modeResult.max_frontier = Math.max(modeResult.max_frontier, frontier.length);
                }
            }
        }

        modeResult.solution_length = modeResult.solution.length;
        modeResult.elapsed_ms = Date.now() - searchStarted;
        return finalizeRuleHotspots(modeResult);
    };

    const runAdaptivePortfolio = (modeDeadline) => {
        const modeResult = createSolverResult(game, levelIndex, timeoutMs, compileMs);
        resetSolverWakePruneCountersForMode();
        if (SOLVER_RULE_HOTSPOTS) {
            modeResult._ruleHotspots = new Map();
        }
        modeResult.load_ms = result.load_ms;
        modeResult.strategy = 'portfolio';
        modeResult.heuristic = 'mixed';
        if (SOLVER_RULE_HOTSPOTS) {
            modeResult._ruleHotspots = new Map();
        }
        const heuristicNames = Array.isArray(options.portfolioHeuristics) && options.portfolioHeuristics.length > 0
            ? options.portfolioHeuristics.slice()
            : [options.solverHeuristic || DEFAULT_SOLVER_HEURISTIC];
        const specs = heuristicNames.map((name) => createSolverLevelSpecialization({ ...options, solverHeuristic: name }));
        const primarySpec = specs[0];
        modeResult.hash_mode = primarySpec.hashMode;
        modeResult.snapshot_mode = primarySpec.snapshotMode;
        attachSolverHashProjectionMetrics(modeResult, primarySpec);
        modeResult.heuristic = `mixed:${specs.map((s) => s.heuristicName).join('+')}`;
        timeBlock(modeResult, 'clone_ms', () => {
            primarySpec.restore(initialSnapshot);
        });
        const noveltyTracker = createSolverNoveltyTracker(options);
        const initialHeuristics = new Float64Array(specs.length);
        for (let i = 0; i < specs.length; i++) {
            initialHeuristics[i] = invokeHeuristic(specs[i], modeResult);
        }
        const nodes = timeBlock(modeResult, 'snapshot_ms', () => [
            {
                snapshot: primarySpec.capture(),
                parent: -1,
                input: null,
                depth: 0,
                expanded: false,
            },
        ]);
        const visited = useHashBuckets ? new VisitedStateBuckets(nodes, primarySpec) : null;
        const bestDepth = useHashBuckets ? null : new Map();
        timeBlock(modeResult, 'hash_ms', () => {
            const initialHash = primarySpec.hash();
            if (useHashBuckets) {
                nodes[0].visitedEntry = visited.addInitial(initialHash, 0);
            } else {
                nodes[0].visitedEntry = recordVisitedDepth(bestDepth, initialHash, 0, 0);
            }
        });
        modeResult.unique_states = useHashBuckets ? visited.size : bestDepth.size;

        // Each portfolio entry: priorityMode + which heuristic spec it uses.
        // The primary heuristic gets the full wa2/bfs/wa8/greedy quartet; secondary
        // heuristics each contribute a wa2 entry so they can guide search through
        // states where their evaluation differs from the primary.
        const portfolioModes = [];
        portfolioModes.push({ name: specs.length > 1 ? `wa2:${heuristicNames[0]}` : 'wa2', priorityMode: 'wa2', heuristicIndex: 0, heap: new MinHeap(), expansionSlice: 128 });
        portfolioModes.push({ name: 'bfs', priorityMode: 'bfs', heuristicIndex: 0, heap: new MinHeap(), expansionSlice: 128 });
        portfolioModes.push({ name: specs.length > 1 ? `wa8:${heuristicNames[0]}` : 'wa8', priorityMode: 'wa8', heuristicIndex: 0, heap: new MinHeap(), expansionSlice: 128 });
        portfolioModes.push({ name: specs.length > 1 ? `greedy:${heuristicNames[0]}` : 'greedy', priorityMode: 'greedy', heuristicIndex: 0, heap: new MinHeap(), expansionSlice: 64 });
        for (let i = 1; i < specs.length; i++) {
            portfolioModes.push({
                name: `wa2:${heuristicNames[i]}`,
                priorityMode: 'wa2',
                heuristicIndex: i,
                heap: new MinHeap(),
                expansionSlice: 128,
            });
        }
        if (Number.isFinite(options.portfolioBfsMs)) {
            const bfsIndex = portfolioModes.findIndex((mode) => mode.priorityMode === 'bfs');
            if (bfsIndex >= 0) {
                const bfsMode = portfolioModes.splice(bfsIndex, 1)[0];
                bfsMode.expansionSlice = Math.max(1, options.portfolioBfsMs);
                portfolioModes.unshift(bfsMode);
            }
        }
        let tie = 0;
        const portfolioAstarWeight = options.astarWeight || 2;
        for (const mode of portfolioModes) {
            mode.heap.push({
                priority: priorityForPortfolioMode(mode.priorityMode, 0, initialHeuristics[mode.heuristicIndex], portfolioAstarWeight),
                novelty: noveltyTracker ? 1 : undefined,
                tie: tie++,
                index: 0,
            });
        }
        let totalFrontier = portfolioModes.length;
        modeResult.max_frontier = totalFrontier;
        const actions = solverActionsForGame();
        let modeIndex = 0;
        let activeMode = portfolioModes[0];
        let sliceExpansionsLeft = activeMode.expansionSlice;
        let lockedToWeightedAstar = false;
        // When locking to wa2, prefer the primary-heuristic wa2 entry.
        const weightedMode = portfolioModes.find((mode) => mode.priorityMode === 'wa2' && mode.heuristicIndex === 0)
            || portfolioModes.find((mode) => mode.priorityMode === 'wa2');

        const hasFrontier = () => totalFrontier > 0;
        const advanceMode = () => {
            if (lockedToWeightedAstar && weightedMode && weightedMode.heap.length > 0) {
                activeMode = weightedMode;
                sliceExpansionsLeft = weightedMode.expansionSlice;
                return true;
            }
            for (let attempt = 0; attempt < portfolioModes.length; attempt++) {
                modeIndex = (modeIndex + 1) % portfolioModes.length;
                const candidate = portfolioModes[modeIndex];
                if (candidate.heap.length > 0) {
                    activeMode = candidate;
                    sliceExpansionsLeft = activeMode.expansionSlice;
                    return true;
                }
            }
            return false;
        };

        while (hasFrontier()) {
            if (Date.now() >= modeDeadline) {
                modeResult.status = 'timeout';
                break;
            }
            if (activeMode.heap.length === 0 || sliceExpansionsLeft <= 0) {
                if (!advanceMode()) {
                    break;
                }
            }

            const entry = SOLVER_DETAIL_TIMING
                ? timeBlock(modeResult, 'queue_ms', () => activeMode.heap.pop())
                : activeMode.heap.pop();
            if (entry === null) {
                continue;
            }
            totalFrontier--;
            const node = nodes[entry.index];
            if (skipStaleFrontierNode(node, entry.index, modeResult)) continue;
            if (node.expanded) {
                continue;
            }
            node.expanded = true;
            sliceExpansionsLeft--;
            modeResult.expanded++;
            if (
                !lockedToWeightedAstar &&
                SOLVER_DETAIL_TIMING &&
                modeResult.expanded >= 128 &&
                modeResult.generated > 0 &&
                modeResult.step_ms / modeResult.generated > 0.05
            ) {
                lockedToWeightedAstar = true;
                if (activeMode !== weightedMode && weightedMode && weightedMode.heap.length > 0) {
                    activeMode = weightedMode;
                    sliceExpansionsLeft = weightedMode.expansionSlice;
                }
            }

            for (const action of actions) {
                if (SOLVER_DETAIL_TIMING) {
                    timeBlock(modeResult, 'clone_ms', () => {
                        primarySpec.restore(node.snapshot);
                    });
                } else {
                    primarySpec.restore(node.snapshot);
                }

                const stepResult = SOLVER_DETAIL_TIMING
                    ? timeBlock(modeResult, 'step_ms', () => stepSolverAction(action, modeResult))
                    : stepSolverAction(action, modeResult);
                modeResult.generated++;

                if (stepResult.solved) {
                    let finalized = false;
                    if (SOLVER_DETAIL_TIMING) {
                        finalized = timeBlock(modeResult, 'reconstruct_ms', () =>
                            tryFinalizeSolvedModeResult(modeResult, nodes, entry.index, action, game, levelIndex, searchStarted)
                        );
                    } else {
                        finalized = tryFinalizeSolvedModeResult(modeResult, nodes, entry.index, action, game, levelIndex, searchStarted);
                    }
                    if (!finalized) {
                        continue;
                    }
                    modeResult.strategy = `portfolio:${activeMode.name}`;
                    return finalizeRuleHotspots(modeResult);
                }
                if (!stepResult.changed) {
                    modeResult.step_no_op++;
                    continue;
                }
                modeResult.step_changed++;

                const key = SOLVER_DETAIL_TIMING
                    ? timeBlock(modeResult, 'hash_ms', () => primarySpec.hash())
                    : primarySpec.hash();
                const childDepth = node.depth + 1;
                let visitedMatch = null;
                if (useHashBuckets) {
                    visitedMatch = visited.find(key, childDepth);
                    if (visitedMatch.duplicate) {
                        modeResult.duplicates++;
                        continue;
                    }
                } else {
                    if (bestDepth.has(key) && bestDepth.get(key).depth <= childDepth) {
                        modeResult.duplicates++;
                        continue;
                    }
                    // Attach the stable record after the snapshot has been captured.
                }
                // Determine which heuristics we still need to compute. When locked to
                // weighted-astar we only need the heuristic for the locked entry; otherwise
                // every heuristic that still has at least one queue entry needs to be evaluated.
                const queueModes = lockedToWeightedAstar && weightedMode ? [weightedMode] : portfolioModes;
                const childHeuristics = new Float64Array(specs.length);
                const heuristicNeeded = new Uint8Array(specs.length);
                for (const mode of queueModes) {
                    if (mode.priorityMode !== 'bfs') {
                        heuristicNeeded[mode.heuristicIndex] = 1;
                    }
                }
                // All specs share global `level` / `state`, so the post-step world is
                // already visible to each — just call heuristic on each needed spec.
                for (let i = 0; i < specs.length; i++) {
                    if (!heuristicNeeded[i]) continue;
                    childHeuristics[i] = invokeHeuristic(specs[i], modeResult);
                }
                const snapshot = SOLVER_DETAIL_TIMING
                    ? timeBlock(modeResult, 'snapshot_ms', () => primarySpec.capture())
                    : primarySpec.capture();
                nodes.push({
                    snapshot,
                    parent: entry.index,
                    input: action.token,
                    depth: childDepth,
                    expanded: false,
                });
                const childIndex = nodes.length - 1;
                if (useHashBuckets) {
                    nodes[childIndex].visitedEntry = visited.record(key, childDepth, childIndex, visitedMatch.entry, visitedMatch.collided);
                    modeResult.unique_states = visited.size;
                    modeResult.hash_collisions = visited.collisions;
                } else {
                    nodes[childIndex].visitedEntry = recordVisitedDepth(bestDepth, key, childDepth, childIndex);
                    modeResult.unique_states = bestDepth.size;
                }
                const novelty = noveltyTracker
                    ? (noveltyTracker.testAndRecord(level.objects) ? 0 : 1)
                    : undefined;
                if (SOLVER_DETAIL_TIMING) {
                    timeBlock(modeResult, 'queue_ms', () => {
                        for (const mode of queueModes) {
                            mode.heap.push({
                                priority: priorityForPortfolioMode(mode.priorityMode, childDepth, childHeuristics[mode.heuristicIndex], portfolioAstarWeight),
                                novelty,
                                tie: tie++,
                                index: childIndex,
                            });
                        }
                        totalFrontier += queueModes.length;
                    });
                } else {
                    for (const mode of queueModes) {
                        mode.heap.push({
                            priority: priorityForPortfolioMode(mode.priorityMode, childDepth, childHeuristics[mode.heuristicIndex], portfolioAstarWeight),
                            novelty,
                            tie: tie++,
                            index: childIndex,
                        });
                    }
                    totalFrontier += queueModes.length;
                }
                modeResult.max_frontier = Math.max(modeResult.max_frontier, totalFrontier);
            }
        }

        modeResult.solution_length = modeResult.solution.length;
        modeResult.elapsed_ms = Date.now() - searchStarted;
        return finalizeRuleHotspots(modeResult);
    };

    if (strategy === 'portfolio') {
        return runAdaptivePortfolio(deadline);
    }

    if (strategy === 'push-space') {
        return runPushSpace(deadline);
    }

    if (strategy === 'phase-split') {
        const heuristicNames = Array.isArray(options.portfolioHeuristics) && options.portfolioHeuristics.length > 0
            ? options.portfolioHeuristics.slice()
            : [options.solverHeuristic || DEFAULT_SOLVER_HEURISTIC];
        const totalBudgetMs = Number.isFinite(timeoutMs) ? timeoutMs : null;
        const originalHeuristic = options.solverHeuristic;
        let lastResult = null;
        const phaseStarts = searchStarted;
        for (let i = 0; i < heuristicNames.length; i++) {
            const phasesRemaining = heuristicNames.length - i;
            let phaseDeadline = deadline;
            if (totalBudgetMs !== null) {
                const elapsed = Date.now() - phaseStarts;
                const remaining = Math.max(0, totalBudgetMs - elapsed);
                const phaseBudget = Math.max(1, Math.floor(remaining / phasesRemaining));
                phaseDeadline = Date.now() + phaseBudget;
                if (phaseDeadline > deadline) phaseDeadline = deadline;
            }
            options.solverHeuristic = heuristicNames[i];
            const phaseResult = runMode('weighted-astar', phaseDeadline);
            phaseResult.strategy = `phase-split:${heuristicNames[i]}`;
            if (lastResult) {
                phaseResult.expanded += lastResult.expanded;
                phaseResult.generated += lastResult.generated;
                phaseResult.process_input_calls += lastResult.process_input_calls || 0;
                phaseResult.again_passes += lastResult.again_passes || 0;
                phaseResult.duplicates += lastResult.duplicates;
                phaseResult.step_no_op += lastResult.step_no_op || 0;
                phaseResult.step_changed += lastResult.step_changed || 0;
                phaseResult.adaptive_step_cost_triggered += lastResult.adaptive_step_cost_triggered || 0;
                phaseResult.heuristic_ms += lastResult.heuristic_ms;
                phaseResult.heuristic_classify_ms += lastResult.heuristic_classify_ms || 0;
                phaseResult.heuristic_score_ms += lastResult.heuristic_score_ms || 0;
                phaseResult.frontier_pops += lastResult.frontier_pops || 0;
                phaseResult.stale_frontier_entries += lastResult.stale_frontier_entries || 0;
                phaseResult.stale_pops += lastResult.stale_pops || 0;
                phaseResult.step_ms += lastResult.step_ms;
                phaseResult.hash_ms += lastResult.hash_ms;
                phaseResult.queue_ms += lastResult.queue_ms;
                phaseResult.clone_ms += lastResult.clone_ms;
                phaseResult.snapshot_ms += lastResult.snapshot_ms;
                phaseResult.step_profile_early_rules_ms += lastResult.step_profile_early_rules_ms || 0;
                phaseResult.step_profile_movement_ms += lastResult.step_profile_movement_ms || 0;
                phaseResult.step_profile_late_rules_ms += lastResult.step_profile_late_rules_ms || 0;
                phaseResult.step_profile_other_rules_ms += lastResult.step_profile_other_rules_ms || 0;
                phaseResult.step_profile_command_ms += lastResult.step_profile_command_ms || 0;
                phaseResult.step_profile_win_ms += lastResult.step_profile_win_ms || 0;
                phaseResult.step_profile_rule_match_ms += lastResult.step_profile_rule_match_ms || 0;
                phaseResult.step_profile_rule_apply_ms += lastResult.step_profile_rule_apply_ms || 0;
                for (const field of WAKE_PRUNE_COUNTER_FIELDS) {
                    phaseResult[field] += lastResult[field] || 0;
                }
            }
            lastResult = phaseResult;
            if (phaseResult.status === 'solved') {
                options.solverHeuristic = originalHeuristic;
                phaseResult.elapsed_ms = Date.now() - searchStarted;
                return finalizeRuleHotspots(phaseResult);
            }
        }
        options.solverHeuristic = originalHeuristic;
        if (lastResult) {
            lastResult.elapsed_ms = Date.now() - searchStarted;
            return finalizeRuleHotspots(lastResult);
        }
        // Shouldn't reach here, but safe fallback.
        return runMode('weighted-astar', deadline);
    }

    return runMode(strategy, deadline);
}

function levelErrorResult(game, levelIndex, timeoutMs, compileMs, error) {
    const result = {
        game,
        level: levelIndex,
        status: 'level_error',
        error: error && error.stack ? error.stack : String(error),
        solution: [],
        solution_length: 0,
        elapsed_ms: 0,
        expanded: 0,
        generated: 0,
        process_input_calls: 0,
        again_passes: 0,
        adaptive_step_cost: false,
        adaptive_step_cost_triggered: 0,
        unique_states: 0,
        duplicates: 0,
        step_no_op: 0,
        step_changed: 0,
        hash_collisions: 0,
        frontier_pops: 0,
        stale_frontier_entries: 0,
        stale_pops: 0,
        max_frontier: 0,
        timeout_ms: timeoutMs,
        compile_ms: compileMs,
        static_analysis_ms: 0,
        static_optimization_removed_rules: 0,
        removed_inert_rules: 0,
        removed_cosmetic_objects: 0,
        removed_collision_layers: 0,
        removed_cosmetic_rules: 0,
        removed_win_irrelevant_rules: 0,
        merged_object_aliases: 0,
        merged_object_groups: 0,
        inserted_noaction_metadata: 0,
        solver_opt_ms_inert: 0,
        solver_opt_ms_cosmetic: 0,
        solver_opt_ms_cosmetic_rules: 0,
        solver_opt_ms_win_relevance: 0,
        solver_opt_ms_merge: 0,
        solver_opt_ms_action: 0,
        solver_optimization_gated: false,
        load_ms: 0,
        clone_ms: 0,
        snapshot_ms: 0,
        step_ms: 0,
        heuristic_ms: 0,
        heuristic_classify_ms: 0,
        heuristic_score_ms: 0,
        heuristic_breakdown: null,
        hash_ms: 0,
        queue_ms: 0,
        reconstruct_ms: 0,
        step_profile_early_rules_ms: 0,
        step_profile_movement_ms: 0,
        step_profile_late_rules_ms: 0,
        step_profile_other_rules_ms: 0,
        step_profile_command_ms: 0,
        step_profile_win_ms: 0,
        step_profile_rule_match_ms: 0,
        step_profile_rule_apply_ms: 0,
        rule_hotspots: [],
    };
    return zeroWakePruneCounterFields(result);
}

function sourceHasNoaction(source) {
    return /^\s*noaction\b/im.test(source);
}

function addNoactionMetadata(source) {
    if (sourceHasNoaction(source)) return source;
    if (/^title[^\n]*\n/im.test(source)) {
        return source.replace(/^(title[^\n]*\n)/im, '$1noaction\n');
    }
    return `noaction\n${source}`;
}

// The engine consults these flags during execution as well as startup. Keep
// them scoped to each corpus run, including nested unoptimized parity runs.
const WAKE_PRUNE_ENV = ['PUZZLESCRIPT_INCREMENTAL_PRUNE', 'PUZZLESCRIPT_CERTIFIED_WAKE_PRUNE'];

function setSolverWakePruning(enabled) {
    for (const key of WAKE_PRUNE_ENV) process.env[key] = enabled ? '1' : '0';
}

function withSolverWakePruning(enabled, run) {
    const saved = WAKE_PRUNE_ENV.map(key => [key, process.env[key]]);
    setSolverWakePruning(enabled);
    try {
        return run();
    } finally {
        for (const [key, value] of saved) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
}

function runGame(root, file, options = {}) {
    const game = gameName(root, file);
    let source = fs.readFileSync(file, 'utf8');
    if (!source.endsWith('\n')) {
        source += '\n';
    }
    if (options.forceNoaction) {
        source = addNoactionMetadata(source);
    }

    const passes = resolveSolverPasses(options);
    const needsStaticAnalysis = options.solverStaticHash
        || options.solverHashProjection
        || options.solverCertifiedWakePrune
        || passes.inert
        || passes.cosmetic
        || passes.cosmeticRules
        || passes.merge
        || passes.winRelevance;
    const useFullStaticFamilies = solverPassesNeedFullStaticReport(passes)
        || passes.inert
        || options.solverOptimizeStatic;

    let staticAnalysisReport = null;
    let staticAnalysisMs = 0;
    if (needsStaticAnalysis) {
        const staticAnalysisStart = performance.now();
        const familyFilter = useFullStaticFamilies
            ? undefined
            : [
                options.solverStaticHash ? 'count_layer_invariants' : null,
                options.solverHashProjection ? 'solver_hash_projection' : null,
                options.solverCertifiedWakePrune ? 'certified_wake_masks' : null,
                passes.winRelevance ? 'win_relevance' : null,
            ].filter(Boolean);
        staticAnalysisReport = analyzeSource(source, {
            sourcePath: game,
            familyFilter: familyFilter && familyFilter.length === 1 ? familyFilter[0] : familyFilter,
        });
        staticAnalysisMs = performance.now() - staticAnalysisStart;
    }

    const compileStart = performance.now();
    unitTesting = true;
    lazyFunctionGeneration = false;
    const hookPasses = effectiveSolverPassesForHook(staticAnalysisReport, passes);
    const solverOptimizationGated = passes.cosmetic !== hookPasses.cosmetic
        || passes.cosmeticRules !== hookPasses.cosmeticRules
        || passes.merge !== hookPasses.merge
        || passes.action !== hookPasses.action
        || passes.winRelevance !== hookPasses.winRelevance;
    if (!options.quiet && solverOptimizationGated) {
        const st = staticAnalysisReport && staticAnalysisReport.status ? staticAnalysisReport.status : 'none';
        process.stderr.write(`solver_notice game=${game} static_analysis=${st} solver_opt_gated\n`);
    }
    const inertLines = hookPasses.inert ? inertCommandOnlyRuleSourceLines(staticAnalysisReport) : new Set();
    const installOptimizerHook = typeof setPluginOptimizationHook === 'function'
        && (hookPasses.cosmetic || hookPasses.merge || hookPasses.winRelevance || (hookPasses.inert && inertLines.size > 0));
    const optimizationHook = installOptimizerHook
        ? createSolverOptimizationHook(staticAnalysisReport, hookPasses)
        : null;
    if (optimizationHook) {
        setPluginOptimizationHook(optimizationHook);
    }
    try {
        compile(['loadLevel', 0], source, `solver:${game}:0`);
    } finally {
        if (typeof setPluginOptimizationHook === 'function') {
            setPluginOptimizationHook(null);
        }
    }
    let certifiedWakePruneAttachment = null;
    if (options.solverCertifiedWakePrune) {
        const certifiedWakeMaskFacts = staticAnalysisReport && staticAnalysisReport.facts
            ? staticAnalysisReport.facts.certified_wake_masks
            : null;
        certifiedWakePruneAttachment = attachCertifiedWakeMasksToRuntimeRules(
            state,
            staticAnalysisReport,
            certifiedWakeMaskFacts
        );
    }
    installSolverResolveMovementProfiler(state);
    const compileMs = performance.now() - compileStart;
    const telemetry = state && state.solverOptimizationTelemetry ? state.solverOptimizationTelemetry : null;
    const staticOptimizationRemovedRules = telemetry ? telemetry.removed_inert_rules : 0;
    if (errorCount > 0) {
        const result = {
            game,
            level: -1,
            status: 'compile_error',
            error: errorStrings.map(stripHTMLTags).join('\n'),
            solution: [],
            solution_length: 0,
            elapsed_ms: 0,
            expanded: 0,
            generated: 0,
            process_input_calls: 0,
            again_passes: 0,
            adaptive_step_cost: false,
            adaptive_step_cost_triggered: 0,
            unique_states: 0,
            duplicates: 0,
            hash_collisions: 0,
        frontier_pops: 0,
        stale_frontier_entries: 0,
        stale_pops: 0,
            max_frontier: 0,
            timeout_ms: 0,
            compile_ms: compileMs,
            static_analysis_ms: staticAnalysisMs,
            static_optimization_removed_rules: staticOptimizationRemovedRules,
            certified_wake_prune_attached_rules: 0,
            certified_wake_prune_complete: false,
            removed_inert_rules: telemetry ? telemetry.removed_inert_rules || 0 : 0,
            removed_cosmetic_objects: telemetry ? telemetry.removed_cosmetic_objects || 0 : 0,
            removed_collision_layers: telemetry ? telemetry.removed_collision_layers || 0 : 0,
            removed_cosmetic_rules: telemetry ? telemetry.removed_cosmetic_rules || 0 : 0,
            removed_win_irrelevant_rules: telemetry ? telemetry.removed_win_irrelevant_rules || 0 : 0,
            merged_object_aliases: telemetry ? telemetry.merged_object_aliases || 0 : 0,
            merged_object_groups: telemetry ? telemetry.merged_object_groups || 0 : 0,
            inserted_noaction_metadata: telemetry ? telemetry.inserted_noaction_metadata || 0 : 0,
            solver_opt_ms_inert: telemetry ? telemetry.ms_inert || 0 : 0,
            solver_opt_ms_cosmetic: telemetry ? telemetry.ms_cosmetic || 0 : 0,
            solver_opt_ms_cosmetic_rules: telemetry ? telemetry.ms_cosmetic_rules || 0 : 0,
            solver_opt_ms_win_relevance: telemetry ? telemetry.ms_win_relevance || 0 : 0,
            solver_opt_ms_merge: telemetry ? telemetry.ms_merge || 0 : 0,
            solver_opt_ms_action: telemetry ? telemetry.ms_action || 0 : 0,
            solver_optimization_gated: solverOptimizationGated,
            load_ms: 0,
            clone_ms: 0,
            snapshot_ms: 0,
            step_ms: 0,
            heuristic_ms: 0,
            heuristic_classify_ms: 0,
            heuristic_score_ms: 0,
            heuristic_breakdown: null,
            hash_ms: 0,
            queue_ms: 0,
            reconstruct_ms: 0,
            step_profile_early_rules_ms: 0,
            step_profile_movement_ms: 0,
            step_profile_late_rules_ms: 0,
            step_profile_other_rules_ms: 0,
            step_profile_command_ms: 0,
            step_profile_win_ms: 0,
            step_profile_rule_match_ms: 0,
            step_profile_rule_apply_ms: 0,
            rule_hotspots: [],
        };
        return [zeroWakePruneCounterFields(result)];
    }
    return {
        game,
        compileMs,
        source,
        staticAnalysisReport,
        staticAnalysisMs,
        staticOptimizationRemovedRules,
        certifiedWakePruneAttachment,
        solverOptimizationTelemetry: telemetry,
        solverOptimizationGated,
    };
}

function trimLine(line) {
    return line.trim();
}

function isDividerLine(line) {
    const stripped = trimLine(line);
    return stripped.length > 0 && /^=+$/.test(stripped);
}

function isCommentLine(line) {
    const stripped = trimLine(line);
    return stripped.length > 0 && stripped.startsWith('(');
}

function splitLines(source) {
    const normalized = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (normalized.endsWith('\n')) {
        return normalized.slice(0, -1).split('\n');
    }
    return normalized.length > 0 ? normalized.split('\n') : [''];
}

function findSourceLevels(lines) {
    const levels = [];
    let index = lines.findIndex((line) => trimLine(line).toLowerCase() === 'levels');
    if (index < 0) {
        return levels;
    }
    index++;
    let levelIndex = 0;
    while (index < lines.length) {
        const stripped = trimLine(lines[index]);
        const lower = stripped.toLowerCase();
        if (stripped.length === 0 || isDividerLine(lines[index]) || isCommentLine(lines[index])) {
            index++;
            continue;
        }
        if (lower === 'message' || lower.startsWith('message ')) {
            levels.push({ level: levelIndex++, insertBeforeLine: index, message: true });
            index++;
            continue;
        }

        levels.push({ level: levelIndex++, insertBeforeLine: index, message: false });
        index++;
        while (index < lines.length && trimLine(lines[index]).length > 0) {
            index++;
        }
    }
    return levels;
}

function solutionLetter(input) {
    if (input === 'up') return 'U';
    if (input === 'down') return 'D';
    if (input === 'left') return 'L';
    if (input === 'right') return 'R';
    if (input === 'action') return 'A';
    return '?';
}

function compactSolution(solution) {
    let out = '';
    for (let index = 0; index < solution.length; index++) {
        if (index > 0 && index % 4 === 0) {
            out += ' ';
        }
        out += solutionLetter(solution[index]);
    }
    return out;
}

function writeAnnotatedSolutions(options, game, source, results) {
    if (!options.writeSolutions) {
        return false;
    }
    const solved = new Map();
    for (const result of results) {
        if (result.status === 'solved' && result.solution.length > 0) {
            solved.set(result.level, compactSolution(result.solution));
        }
    }
    if (solved.size === 0) {
        return false;
    }

    const lines = splitLines(source);
    const commentsByLine = new Map();
    for (const level of findSourceLevels(lines)) {
        if (level.message || !solved.has(level.level)) {
            continue;
        }
        const comments = commentsByLine.get(level.insertBeforeLine) || [];
        comments.push(`(${solved.get(level.level)})`);
        commentsByLine.set(level.insertBeforeLine, comments);
    }
    if (commentsByLine.size === 0) {
        return false;
    }

    const annotated = [];
    for (let index = 0; index < lines.length; index++) {
        for (const comment of commentsByLine.get(index) || []) {
            annotated.push(comment);
        }
        annotated.push(lines[index]);
    }

    const outputPath = path.join(options.solutionsDir, game);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, `${annotated.join('\n')}\n`);
    return true;
}

function summarizeHuman(results) {
    const summary = {
        solved: 0,
        timeout: 0,
        parity_inconclusive: 0,
        exhausted: 0,
        skipped_message: 0,
        errors: 0,
        expanded: 0,
        generated: 0,
    };
    for (const result of results) {
        summary.solved += result.status === 'solved' ? 1 : 0;
        summary.timeout += result.status === 'timeout' ? 1 : 0;
        if (result.solver_opt_parity?.status === 'inconclusive') summary.parity_inconclusive++;
        summary.exhausted += result.status === 'exhausted' ? 1 : 0;
        summary.skipped_message += result.status === 'skipped_message' ? 1 : 0;
        summary.errors += ['compile_error', 'level_error'].includes(result.status) ? 1 : 0;
        summary.expanded += result.expanded;
        summary.generated += result.generated;
    }
    summary.playable_levels = summary.solved + summary.timeout + summary.exhausted + summary.errors;
    summary.expanded_per_solved = summary.expanded / (summary.solved + 1);
    return summary;
}

function secondsString(elapsedMs) {
    return (elapsedMs / 1000).toFixed(2);
}

function printHumanBlock(stream, label, summary, elapsedMs) {
    stream.write('===\n');
    stream.write(`${label} (${secondsString(elapsedMs)} sec)\n`);
    stream.write(`Levels Solved: ${summary.solved}/${summary.playable_levels}\n`);
    stream.write(`Timeout: ${summary.timeout}\n`);
    if (summary.parity_inconclusive > 0) {
        stream.write(`Inconclusive parity checks: ${summary.parity_inconclusive}\n`);
    }
    if (summary.exhausted > 0) {
        stream.write(`Unsolvable: ${summary.exhausted}\n`);
    }
    if (summary.errors > 0) {
        stream.write(`Errors: ${summary.errors}\n`);
    }
    stream.write(`Expanded per solved: ${summary.expanded_per_solved.toFixed(1)}\n`);
}

function assertReplaySolved(label, game, levelIndex, solution, replay) {
    if (replay.status !== 'solved') {
        const error = replay.error ? ` error=${replay.error}` : '';
        throw new Error(
            `solver_opt_parity ${label} replay failed game=${game} level=${levelIndex}` +
            ` replay_status=${replay.status} steps=${replay.steps} solution_length=${solution.length}${error}`
        );
    }
}

// Both the initial search and the reverse replay must use the original game.
// In particular, hashing happens at solve time, after the compiler hooks run.
function withParityBaseline(opts, file, check) {
    const baselineOpts = {
        ...opts,
        solverOptParityBaseline: true,
        solverOptParity: false,
        solverPrivateRandom: false,
        solverOptimizeStatic: false,
        solverOptPasses: null,
        solverStaticHash: false,
        solverHashProjection: false,
        solverHashProjectionParity: false,
        solverCertifiedWakePrune: false,
        forceNoaction: false,
    };
    return withSolverWakePruning(false, () => {
        const compiled = runGame(opts.corpusPath, file, baselineOpts);
        return Array.isArray(compiled) ? null : check(compiled, baselineOpts);
    });
}

function assertSolverOptParityOnCurrentOptimized(baselineByLevel, optimizedByLevel, game, opts) {
    if (baselineByLevel.length !== state.levels.length) {
        throw new Error(`solver_opt_parity level count mismatch game=${game} baseline=${baselineByLevel.length} optimized=${state.levels.length}`);
    }
    for (let levelIndex = 0; levelIndex < baselineByLevel.length; levelIndex++) {
        const baseline = baselineByLevel[levelIndex];
        const optimized = optimizedByLevel.get(levelIndex);
        if (!baseline && !optimized) continue; // Excluded by a level filter.
        const where = `game=${game} level=${levelIndex}`;
        if (!baseline || !optimized) {
            throw new Error(`solver_opt_parity missing result ${where}`);
        }
        const statuses = `baseline=${baseline.status} optimized=${optimized.status}`;
        if (baseline.status === 'level_error' || optimized.status === 'level_error') {
            throw new Error(`solver_opt_parity level error ${where} ${statuses} ${baseline.error || optimized.error}`);
        }
        const timedOut = baseline.status === 'timeout' || optimized.status === 'timeout';
        if (!timedOut && baseline.status !== optimized.status) {
            throw new Error(`solver_opt_parity status mismatch ${where} ${statuses}`);
        }
        if (opts.strategy === 'bfs' && baseline.status === 'solved' && optimized.status === 'solved'
            && baseline.solution.length !== optimized.solution.length) {
            throw new Error(`solver_opt_parity BFS length mismatch ${where} baseline=${baseline.solution.length} optimized=${optimized.solution.length}`);
        }
        optimized.solver_opt_parity = {
            status: timedOut ? 'inconclusive' : 'passed',
            baseline_status: baseline.status,
        };
        if (timedOut && !opts.quiet) {
            process.stderr.write(`solver_opt_parity inconclusive ${where} ${statuses}\n`);
        }
        // A timeout cannot settle equivalence, but a solution on either side
        // is still a concrete witness that must replay on the other side.
        if (baseline.status === 'solved') {
            const replay = replaySolutionOnCurrentCompiledState(game, levelIndex, baseline.solution);
            assertReplaySolved('baseline_on_optimized', game, levelIndex, baseline.solution, replay);
        }
    }
}

function assertSolverOptParityOnCurrentBaseline(baselineByLevel, optimizedByLevel, game) {
    for (let levelIndex = 0; levelIndex < baselineByLevel.length; levelIndex++) {
        const optimized = optimizedByLevel.get(levelIndex);
        if (!optimized || optimized.status !== 'solved') continue;
        const replay = replaySolutionOnCurrentCompiledState(game, levelIndex, optimized.solution);
        assertReplaySolved('optimized_on_baseline', game, levelIndex, optimized.solution, replay);
    }
}

function loadSolverFocusManifestByGame(manifestPath) {
    const abs = path.resolve(manifestPath);
    const man = JSON.parse(fs.readFileSync(abs, 'utf8'));
    if (!man || !Array.isArray(man.targets)) {
        throw new Error(`--solver-focus-manifest: expected targets[] in ${abs}`);
    }
    const byGame = new Map();
    for (const t of man.targets) {
        if (!t || typeof t.game !== 'string' || t.game.length === 0) {
            continue;
        }
        const lev = t.level | 0;
        if (!byGame.has(t.game)) {
            byGame.set(t.game, new Set());
        }
        byGame.get(t.game).add(lev);
    }
    if (byGame.size === 0) {
        throw new Error(`--solver-focus-manifest: no valid targets in ${abs}`);
    }
    return byGame;
}

function levelIncludedForRun(opts, levelIndex) {
    if (opts.solverFocusLevelSet) {
        return opts.solverFocusLevelSet.has(levelIndex);
    }
    if (opts.levelFilter !== null) {
        return levelIndex === opts.levelFilter;
    }
    return true;
}

function collectCorpusRunJobs(options) {
    if (options.solverFocusManifest) {
        const byGame = loadSolverFocusManifestByGame(options.solverFocusManifest);
        const jobs = [];
        for (const gameRel of Array.from(byGame.keys()).sort()) {
            const file = path.join(options.corpusPath, gameRel);
            if (!fs.existsSync(file)) {
                if (!options.quiet) {
                    process.stderr.write(`solver_focus_manifest: skip missing game file ${file}\n`);
                }
                continue;
            }
            const levelSet = byGame.get(gameRel);
            const effectiveOptions = Object.assign({}, options, {
                solverFocusLevelSet: levelSet,
                levelFilter: null,
                gameFilter: null,
            });
            jobs.push({ file, opts: effectiveOptions });
        }
        return jobs;
    }
    const jobs = [];
    for (const file of discoverGames(options.corpusPath)) {
        if (!fs.existsSync(file)) {
            continue;
        }
        jobs.push({ file, opts: options });
    }
    return jobs;
}

let solverPuzzleScriptLoaded = false;

function ensureSolverPuzzleScriptLoaded() {
    if (!solverPuzzleScriptLoaded) {
        loadPuzzleScript();
        installSolverStepProfiler();
        solverPuzzleScriptLoaded = true;
    }
}

function runCorpus(options) {
    if (options.solverCertifiedWakePrune) {
        return withSolverWakePruning(true, () => runCorpusJobs(options));
    }
    return runCorpusJobs(options);
}

function runCorpusJobs(options) {
    ensureSolverPuzzleScriptLoaded();
    const results = [];
    let attemptedLevels = 0;
    let jobs = collectCorpusRunJobs(options);
    if (options.gameFilter !== null && !options.solverFocusManifest) {
        const names = jobs.map(({ file, opts }) => gameName(opts.corpusPath, file));
        jobs = jobs.filter(({ file, opts }) => gameName(opts.corpusPath, file) === options.gameFilter);
        if (jobs.length === 0) {
            throw new Error(formatGameFilterMiss(options.gameFilter, names));
        }
    }
    if (options.shardCount !== null && options.shardCount > 1) {
        jobs = jobs.filter((job, index) => index % options.shardCount === options.shardIndex);
    }
    for (const { file, opts } of jobs) {
        const name = gameName(opts.corpusPath, file);
        if (opts.gameFilter !== null && name !== opts.gameFilter) {
            continue;
        }
        const gameResultBegin = results.length;
        const gameStarted = Date.now();
        if (!opts.quiet && !opts.progressPerGame) {
            process.stderr.write(`solver_progress game=${name} phase=compile\n`);
        }
        const checkParity = opts.solverOptParity || opts.solverHashProjectionParity;
        let baselineByLevel = null;
        if (checkParity) {
            baselineByLevel = withParityBaseline(opts, file, (compiledBaseline, baselineOpts) => {
                const levels = [];
                for (let li = 0; li < state.levels.length; li++) {
                    if (!levelIncludedForRun(baselineOpts, li)) {
                        levels.push(null);
                        continue;
                    }
                    let baselineResult;
                    try {
                        if (typeof resetParserErrorState === 'function') {
                            resetParserErrorState();
                        }
                        baselineResult = solveLevel(compiledBaseline.game, li, baselineOpts.timeoutMs, compiledBaseline.compileMs, {
                            ...baselineOpts,
                            staticAnalysisReport: compiledBaseline.staticAnalysisReport,
                        });
                    } catch (error) {
                        if (typeof resetParserErrorState === 'function') {
                            resetParserErrorState();
                        }
                        baselineResult = levelErrorResult(compiledBaseline.game, li, baselineOpts.timeoutMs, compiledBaseline.compileMs, error);
                    }
                    levels.push(baselineResult);
                }
                return levels;
            });
        }
        const compiled = runGame(opts.corpusPath, file, opts);
        if (checkParity && (baselineByLevel === null) !== Array.isArray(compiled)) {
            const failed = baselineByLevel === null ? 'baseline' : 'optimized';
            throw new Error(`solver_opt_parity ${failed} compile failed game=${name}`);
        }
        if (Array.isArray(compiled)) {
            results.push(...compiled);
            if (!opts.quiet && opts.progressPerGame) {
                const sliceErr = results.slice(gameResultBegin);
                printHumanBlock(process.stderr, `Game: ${name}`, summarizeHuman(sliceErr), Date.now() - gameStarted);
                const optErr = formatSolverOptimizationHumanSuffixFromTotals(totals(sliceErr));
                if (optErr) {
                    process.stderr.write(`${optErr}\n`);
                }
            } else if (!opts.quiet) {
                process.stderr.write(`solver_progress game=${name} level=-1 status=compile_error completed=${results.length}\n`);
            }
            continue;
        }
        if (!opts.quiet && !opts.progressPerGame) {
            process.stderr.write(`solver_progress game=${compiled.game} phase=levels count=${state.levels.length}\n`);
        }
        const compileGated = !!compiled.solverOptimizationGated;
        let attachCompileOnceMetrics = true;
        for (let levelIndex = 0; levelIndex < state.levels.length; levelIndex++) {
            if (!levelIncludedForRun(opts, levelIndex)) {
                continue;
            }
            if (!opts.quiet && !opts.progressPerGame) {
                process.stderr.write(`solver_progress game=${compiled.game} level=${levelIndex} phase=start\n`);
            }
            let result;
            try {
                if (typeof resetParserErrorState === 'function') {
                    resetParserErrorState();
                }
                result = solveLevel(compiled.game, levelIndex, opts.timeoutMs, compiled.compileMs, {
                    ...opts,
                    staticAnalysisReport: compiled.staticAnalysisReport,
                });
            } catch (error) {
                const msg = error && error.message ? error.message : String(error);
                if (msg.includes('solver_opt_parity')) {
                    throw error;
                }
                if (typeof resetParserErrorState === 'function') {
                    resetParserErrorState();
                }
                result = levelErrorResult(compiled.game, levelIndex, opts.timeoutMs, compiled.compileMs, error);
            }
            if (attachCompileOnceMetrics) {
                result.compile_ms = compiled.compileMs || 0;
                result.static_analysis_ms = compiled.staticAnalysisMs || 0;
                result.static_optimization_removed_rules = compiled.staticOptimizationRemovedRules || 0;
                const tel = compiled.solverOptimizationTelemetry;
                if (tel) {
                    result.removed_inert_rules = tel.removed_inert_rules || 0;
                    result.removed_cosmetic_objects = tel.removed_cosmetic_objects || 0;
                    result.removed_collision_layers = tel.removed_collision_layers || 0;
                    result.removed_cosmetic_rules = tel.removed_cosmetic_rules || 0;
                    result.removed_win_irrelevant_rules = tel.removed_win_irrelevant_rules || 0;
                    result.merged_object_aliases = tel.merged_object_aliases || 0;
                    result.merged_object_groups = tel.merged_object_groups || 0;
                    result.inserted_noaction_metadata = tel.inserted_noaction_metadata || 0;
                    result.solver_opt_ms_inert = tel.ms_inert || 0;
                    result.solver_opt_ms_cosmetic = tel.ms_cosmetic || 0;
                    result.solver_opt_ms_cosmetic_rules = tel.ms_cosmetic_rules || 0;
                    result.solver_opt_ms_win_relevance = tel.ms_win_relevance || 0;
                    result.solver_opt_ms_merge = tel.ms_merge || 0;
                    result.solver_opt_ms_action = tel.ms_action || 0;
                }
                if (compiled.certifiedWakePruneAttachment) {
                    result.certified_wake_prune_attached_rules =
                        compiled.certifiedWakePruneAttachment.attachedRuleCount || 0;
                    result.certified_wake_prune_complete =
                        compiled.certifiedWakePruneAttachment.complete === true;
                }
            } else {
                result.compile_ms = 0;
                result.static_analysis_ms = 0;
                result.static_optimization_removed_rules = 0;
                result.certified_wake_prune_attached_rules = 0;
                result.certified_wake_prune_complete = false;
            }
            if (compileGated) {
                result.solver_optimization_gated = true;
            }
            attachCompileOnceMetrics = false;
            results.push(result);
            attemptedLevels++;
            if (!opts.quiet && !opts.progressPerGame && opts.progressEvery > 0 && attemptedLevels % opts.progressEvery === 0) {
                process.stderr.write(`solver_progress game=${compiled.game} level=${levelIndex} status=${result.status} solution_length=${result.solution.length} elapsed_ms=${result.elapsed_ms} expanded=${result.expanded} generated=${result.generated} completed=${attemptedLevels}\n`);
            }
        }
        const slice = results.slice(gameResultBegin);
        if (baselineByLevel) {
            const optimizedByLevel = new Map(slice
                .filter(row => row && row.level >= 0)
                .map(row => [row.level, row]));
            assertSolverOptParityOnCurrentOptimized(baselineByLevel, optimizedByLevel, compiled.game, opts);
            const replayed = withParityBaseline(opts, file, () => {
                assertSolverOptParityOnCurrentBaseline(baselineByLevel, optimizedByLevel, compiled.game);
                return true;
            });
            if (!replayed) {
                throw new Error(`solver_opt_parity baseline compile failed game=${compiled.game}`);
            }
        }
        writeAnnotatedSolutions(opts, compiled.game, compiled.source, slice);
        if (!opts.quiet && opts.progressPerGame) {
            printHumanBlock(process.stderr, `Game: ${compiled.game}`, summarizeHuman(slice), Date.now() - gameStarted);
            const optGame = formatSolverOptimizationHumanSuffixFromTotals(totals(slice));
            if (optGame) {
                process.stderr.write(`${optGame}\n`);
            }
        }
    }
    return results;
}

function totals(results) {
    const out = {
        levels: results.length,
        solved: 0,
        timeout: 0,
        exhausted: 0,
        skipped_message: 0,
        errors: 0,
        expanded: 0,
        generated: 0,
        process_input_calls: 0,
        again_passes: 0,
        adaptive_step_cost_triggered: 0,
        step_no_op: 0,
        step_changed: 0,
        hash_collisions: 0,
        frontier_pops: 0,
        stale_frontier_entries: 0,
        stale_pops: 0,
        compile_ms: 0,
        static_analysis_ms: 0,
        static_optimization_removed_rules: 0,
        removed_cosmetic_objects: 0,
        removed_collision_layers: 0,
        removed_cosmetic_rules: 0,
        removed_win_irrelevant_rules: 0,
        merged_object_aliases: 0,
        merged_object_groups: 0,
        inserted_noaction_metadata: 0,
        solver_opt_ms_inert: 0,
        solver_opt_ms_cosmetic: 0,
        solver_opt_ms_cosmetic_rules: 0,
        solver_opt_ms_win_relevance: 0,
        solver_opt_ms_merge: 0,
        solver_opt_ms_action: 0,
        solver_optimization_gated: false,
        solver_hash_projection_projected_objects: 0,
        solver_hash_projection_blocked: false,
        certified_wake_prune_attached_rules: 0,
        certified_wake_prune_complete: false,
        load_ms: 0,
        clone_ms: 0,
        snapshot_ms: 0,
        step_ms: 0,
        heuristic_ms: 0,
        heuristic_classify_ms: 0,
        heuristic_score_ms: 0,
        hash_ms: 0,
        queue_ms: 0,
        reconstruct_ms: 0,
        step_profile_early_rules_ms: 0,
        step_profile_movement_ms: 0,
        step_profile_late_rules_ms: 0,
        step_profile_other_rules_ms: 0,
        step_profile_command_ms: 0,
        step_profile_win_ms: 0,
        step_profile_rule_match_ms: 0,
        step_profile_rule_apply_ms: 0,
        expanded_per_solved: 0,
        probe_dir_steps: 0,
        probe_noops: 0,
        probe_blocked: 0,
        probe_blocked_changed: 0,
        probe_blocked_noop: 0,
    };
    zeroWakePruneCounterFields(out);
    for (const result of results) {
        out.solved += result.status === 'solved' ? 1 : 0;
        out.timeout += result.status === 'timeout' ? 1 : 0;
        out.exhausted += result.status === 'exhausted' ? 1 : 0;
        out.skipped_message += result.status === 'skipped_message' ? 1 : 0;
        out.errors += ['compile_error', 'level_error'].includes(result.status) ? 1 : 0;
        out.expanded += result.expanded;
        out.generated += result.generated;
        out.process_input_calls += result.process_input_calls || 0;
        out.again_passes += result.again_passes || 0;
        out.adaptive_step_cost_triggered += result.adaptive_step_cost_triggered || 0;
        out.step_no_op += result.step_no_op || 0;
        out.step_changed += result.step_changed || 0;
        out.hash_collisions += result.hash_collisions || 0;
        out.frontier_pops += result.frontier_pops || 0;
        out.stale_frontier_entries += result.stale_frontier_entries || 0;
        out.stale_pops += result.stale_pops || 0;
        out.compile_ms += result.compile_ms || 0;
        out.static_analysis_ms += result.static_analysis_ms || 0;
        out.static_optimization_removed_rules += result.static_optimization_removed_rules || 0;
        out.removed_cosmetic_objects += result.removed_cosmetic_objects || 0;
        out.removed_collision_layers += result.removed_collision_layers || 0;
        out.removed_cosmetic_rules += result.removed_cosmetic_rules || 0;
        out.removed_win_irrelevant_rules += result.removed_win_irrelevant_rules || 0;
        out.merged_object_aliases += result.merged_object_aliases || 0;
        out.merged_object_groups += result.merged_object_groups || 0;
        out.inserted_noaction_metadata += result.inserted_noaction_metadata || 0;
        out.solver_opt_ms_inert += result.solver_opt_ms_inert || 0;
        out.solver_opt_ms_cosmetic += result.solver_opt_ms_cosmetic || 0;
        out.solver_opt_ms_cosmetic_rules += result.solver_opt_ms_cosmetic_rules || 0;
        out.solver_opt_ms_win_relevance += result.solver_opt_ms_win_relevance || 0;
        out.solver_opt_ms_merge += result.solver_opt_ms_merge || 0;
        out.solver_opt_ms_action += result.solver_opt_ms_action || 0;
        if (result.solver_optimization_gated) {
            out.solver_optimization_gated = true;
        }
        out.solver_hash_projection_projected_objects += result.solver_hash_projection_projected_objects || 0;
        out.certified_wake_prune_attached_rules += result.certified_wake_prune_attached_rules || 0;
        if (result.certified_wake_prune_complete) {
            out.certified_wake_prune_complete = true;
        }
        if (result.solver_hash_projection_blocked) {
            out.solver_hash_projection_blocked = true;
        }
        out.load_ms += result.load_ms || 0;
        out.clone_ms += result.clone_ms || 0;
        out.snapshot_ms += result.snapshot_ms || 0;
        out.step_ms += result.step_ms || 0;
        out.heuristic_ms += result.heuristic_ms || 0;
        out.heuristic_classify_ms += result.heuristic_classify_ms || 0;
        out.heuristic_score_ms += result.heuristic_score_ms || 0;
        out.hash_ms += result.hash_ms || 0;
        out.queue_ms += result.queue_ms || 0;
        out.reconstruct_ms += result.reconstruct_ms || 0;
        out.step_profile_early_rules_ms += result.step_profile_early_rules_ms || 0;
        out.step_profile_movement_ms += result.step_profile_movement_ms || 0;
        out.step_profile_late_rules_ms += result.step_profile_late_rules_ms || 0;
        out.step_profile_other_rules_ms += result.step_profile_other_rules_ms || 0;
        out.step_profile_command_ms += result.step_profile_command_ms || 0;
        out.step_profile_win_ms += result.step_profile_win_ms || 0;
        out.step_profile_rule_match_ms += result.step_profile_rule_match_ms || 0;
        out.step_profile_rule_apply_ms += result.step_profile_rule_apply_ms || 0;
        out.probe_dir_steps += result.probe_dir_steps || 0;
        out.probe_noops += result.probe_noops || 0;
        out.probe_blocked += result.probe_blocked || 0;
        out.probe_blocked_changed += result.probe_blocked_changed || 0;
        out.probe_blocked_noop += result.probe_blocked_noop || 0;
        for (const field of WAKE_PRUNE_COUNTER_FIELDS) {
            out[field] += result[field] || 0;
        }
    }
    out.expanded_per_solved = out.expanded / (out.solved + 1);
    return out;
}

function printHuman(results) {
    for (const result of results) {
        const solution = result.solution.length > 0 ? ` solution=${result.solution.join(',')}` : '';
        const error = result.error ? ` error=${result.error}` : '';
        const parity = result.solver_opt_parity ? ` parity=${result.solver_opt_parity.status}` : '';
        process.stdout.write(`${result.game} level=${result.level} status=${result.status} solution_length=${result.solution.length} elapsed_ms=${result.elapsed_ms} expanded=${result.expanded} generated=${result.generated} unique_states=${result.unique_states}${parity}${solution}${error}\n`);
    }
    const t = totals(results);
    process.stdout.write(`solver_totals levels=${t.levels} solved=${t.solved} timeout=${t.timeout} exhausted=${t.exhausted} skipped_message=${t.skipped_message} errors=${t.errors}\n`);
    const optLine = formatSolverOptimizationHumanSuffixFromTotals(t);
    if (optLine) {
        process.stdout.write(`${optLine}\n`);
    }
}

function printSolutionsLocation(options) {
    process.stdout.write(`Solutions: ${options.writeSolutions ? options.solutionsDir : 'disabled'}\n`);
}

function takesValueArg(arg) {
    return [
        '--bench-store',
        '--bench-slice',
        '--bench-variant',
        '--bench-pair-id',
        '--bench-artifact',
    ].includes(arg);
}

//--jobs N: shard the game list across N child processes and merge their JSON
//results. Solve counts at a fixed wall-clock timeout are NOT comparable with
//serial runs when workers contend for cores - use parallel mode for
//correctness/coverage iteration, serial mode for benchmarking.
function runParallel(options) {
    const { spawn } = require('child_process');
    const childArgs = [];
    const args = process.argv.slice(2);
    for (let index = 0; index < args.length; index++) {
        if (args[index] === '--jobs') {
            index++;
            continue;
        }
        if (takesValueArg(args[index])) {
            index++;
            continue;
        }
        if (args[index] === '--json' || args[index] === '--quiet') {
            continue;
        }
        childArgs.push(args[index]);
    }
    const children = [];
    for (let shard = 0; shard < options.jobs; shard++) {
        const argv = [process.argv[1], ...childArgs, '--shard', `${shard}/${options.jobs}`, '--json', '--quiet'];
        children.push(new Promise((resolve, reject) => {
            const child = spawn(process.execPath, argv, { stdio: ['ignore', 'pipe', 'inherit'] });
            let out = '';
            child.stdout.on('data', (chunk) => { out += chunk; });
            child.on('error', reject);
            child.on('close', (code) => {
                if (code !== 0) {
                    reject(new Error(`solver shard ${shard}/${options.jobs} exited with code ${code}`));
                    return;
                }
                try {
                    resolve(JSON.parse(out).results);
                } catch (error) {
                    reject(new Error(`solver shard ${shard}/${options.jobs} produced invalid JSON: ${error.message}`));
                }
            });
        }));
    }
    return Promise.all(children).then((shardResults) => {
        const results = [].concat(...shardResults);
        results.sort((a, b) => (a.game === b.game ? (a.level | 0) - (b.level | 0) : (a.game < b.game ? -1 : 1)));
        return results;
    });
}

function buildJsonPayload(results) {
    const t = totals(results);
    const payload = { results, totals: t };
    const optNest = buildSolverOptimizationJsonTotals(t);
    if (optNest) {
        payload.totals.solver_optimization = optNest;
    }
    if (t.solver_optimization_gated) {
        payload.totals.solver_optimization_gated = true;
    }
    return payload;
}

function benchStoreConfig(options) {
    return {
        runner: 'run_solver_tests_js',
        corpus: options.corpusPath,
        timeout_ms: options.timeoutMs,
        strategy: options.strategy,
        astar_weight: options.astarWeight,
        solver_heuristic: options.solverHeuristic,
        portfolio_bfs_ms: options.portfolioBfsMs,
        portfolio_heuristics: options.portfolioHeuristics,
        solver_focus_manifest: options.solverFocusManifest,
        solver_static_hash: options.solverStaticHash,
        solver_hash_projection: options.solverHashProjection,
        solver_hash_projection_parity: options.solverHashProjectionParity,
        solver_certified_wake_prune: options.solverCertifiedWakePrune,
        solver_wake_prune_counters: options.solverWakePruneCounters,
        solver_optimize_static: options.solverOptimizeStatic,
        solver_private_random: options.solverPrivateRandom,
        solver_opt_passes: options.solverOptPasses,
        solver_opt_parity: options.solverOptParity,
        force_noaction: options.forceNoaction,
        adaptive_step_cost: options.adaptiveStepCost,
        skip_stale_frontier: SKIP_STALE_FRONTIER,
        jobs: options.jobs,
        filters: {
            game: options.gameFilter,
            level: options.levelFilter,
        },
    };
}

function appendBenchStore(options, payload) {
    if (options.benchStorePath === null) {
        return;
    }
    const artifacts = [];
    if (options.benchArtifactPath !== null) {
        fs.mkdirSync(path.dirname(options.benchArtifactPath), { recursive: true });
        fs.writeFileSync(options.benchArtifactPath, `${JSON.stringify(payload, null, 2)}\n`);
        artifacts.push(options.benchArtifactPath);
    }
    const record = createRunRecord(payload, {
        benchmark_slice: options.benchSlice,
        variant: options.benchVariant,
        pair_id: options.benchPairId,
        source_path: options.benchArtifactPath,
        artifacts,
        config: benchStoreConfig(options),
    });
    appendRunRecord(options.benchStorePath, record);
}

function emitResults(options, results) {
    if (options.json) {
        const payload = buildJsonPayload(results);
        appendBenchStore(options, payload);
        process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else if (options.summaryOnly) {
        appendBenchStore(options, buildJsonPayload(results));
        const elapsedMs = results.reduce((sum, result) => sum + result.elapsed_ms, 0);
        printHumanBlock(process.stdout, 'Totals', summarizeHuman(results), elapsedMs);
        const optLine = formatSolverOptimizationHumanSuffixFromTotals(totals(results));
        if (optLine) {
            process.stdout.write(`${optLine}\n`);
        }
        printSolutionsLocation(options);
    } else {
        appendBenchStore(options, buildJsonPayload(results));
        printHuman(results);
        printSolutionsLocation(options);
    }
}

function main() {
    const options = parseArgs(process.argv);
    if (options.jobs > 1 && options.shardCount === null) {
        return runParallel(options).then((results) => emitResults(options, results));
    }
    const results = runCorpus(options);
    emitResults(options, results);
    return Promise.resolve();
}

if (require.main === module) {
    Promise.resolve()
        .then(() => main())
        .catch((error) => {
            process.stderr.write(`${error && error.message ? error.message : error}\n`);
            process.exit(1);
        });
}

function compileGameFile(filePath, options = {}) {
    ensureSolverPuzzleScriptLoaded();
    // This API leaves the compiled state active for direct engine calls.
    if (options.solverCertifiedWakePrune) setSolverWakePruning(true);
    const abs = path.resolve(filePath);
    const compiled = runGame(path.dirname(abs), abs, Object.assign({ quiet: true }, options));
    if (Array.isArray(compiled)) {
        const detail = compiled[0] && compiled[0].error ? compiled[0].error : 'compile_error';
        throw new Error(detail);
    }
    return compiled;
}

function replaySolutionOnGameFile(filePath, levelIndex, solution, options = {}) {
    const compiled = compileGameFile(filePath, options);
    return replaySolutionOnCurrentCompiledState(compiled.game, levelIndex, solution);
}

module.exports = {
    parseArgs,
    runCorpus,
    totals,
    compileGameFile,
    drainStartupAgainForSolver,
    replaySolutionOnCurrentCompiledState,
    replaySolutionOnGameFile,
    __solverSearchInternals: {
        VisitedStateBuckets,
        recordVisitedDepth,
        skipStaleFrontierNode,
        reconstruct,
        compareSolverQueueItems,
        createObjectNoveltyTracker,
        createPushSpaceBlockingWords,
        computePushSpaceReachability,
        createSolverHashProjectionObjectWords,
        privateRandomGroup,
    },
};
