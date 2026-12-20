#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildStaticAnalysisHintsManifest } = require('./run_native_solver_js_coverage');

if (process.argv.length < 3) {
    console.error('Usage: node src/tests/run_native_static_analysis_parity_node.js <puzzlescript_solver> [corpus_dir] [--native|--native-subset]');
    process.exit(1);
}

const solverPath = path.resolve(process.argv[2]);
const rootDir = path.resolve(__dirname, '..', '..');
let corpusArg = process.argv[3];
const requireNativeSubset = process.argv.includes('--native-subset');
const useNativeAnalysis = requireNativeSubset || process.argv.includes('--native');
if (corpusArg === '--native' || corpusArg === '--native-subset') {
    corpusArg = null;
}
const corpusDir = path.resolve(corpusArg || path.join(rootDir, 'src/tests/solver_tests'));

function sortedStaticObjects(entry) {
    return (entry.objects || [])
        .filter((object) => object.tags && object.tags.static === true)
        .map((object) => object.canonical_name || object.name)
        .filter(Boolean)
        .map((name) => name.toLowerCase())
        .sort();
}

function solverHashProjectionValue(entry) {
    const facts = entry && entry.facts && Array.isArray(entry.facts.solver_hash_projection)
        ? entry.facts.solver_hash_projection
        : [];
    const fact = facts.find((item) => item && item.id === 'solver_hash_projection');
    return fact && fact.value ? fact.value : null;
}

function normalizeStringArray(values) {
    return (Array.isArray(values) ? values : [])
        .filter((value) => typeof value === 'string')
        .map((value) => value.toLowerCase())
        .sort();
}

function normalizeIntegerArray(values) {
    return (Array.isArray(values) ? values : [])
        .filter((value) => Number.isInteger(value))
        .slice()
        .sort((left, right) => left - right);
}

function normalizedSolverHashProjection(entry) {
    const value = solverHashProjectionValue(entry) || {};
    return {
        projected_objects: normalizeStringArray(value.projected_objects),
        projected_layers: normalizeIntegerArray(value.projected_layers),
        transient_objects: normalizeStringArray(value.transient_objects),
        blockers: normalizeStringArray(value.blockers),
        scope: value.scope || null,
    };
}

const manifest = buildStaticAnalysisHintsManifest(corpusDir);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'native-static-analysis-parity-'));
const hintsPath = path.join(tmpDir, 'static-analysis-hints.json');
fs.writeFileSync(hintsPath, `${JSON.stringify(manifest, null, 2)}\n`);

const result = spawnSync(solverPath, [
    corpusDir,
    '--dump-static-analysis',
    ...(useNativeAnalysis ? [] : ['--static-analysis-hints', hintsPath]),
    '--quiet',
    '--json',
], {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
});

assert.strictEqual(
    result.status,
    0,
    `native static analysis dump exited ${result.status}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`
);

const native = JSON.parse(result.stdout);
const nativeByGame = new Map((native.games || []).map((entry) => [entry.game, entry]));
const failures = [];
let comparedCount = 0;
for (const [game, entry] of Object.entries(manifest.games)) {
    const nativeEntry = nativeByGame.get(game);
    if (!nativeEntry) {
        failures.push({ game, reason: 'missing native entry' });
        continue;
    }
    if (entry.status !== 'ok') {
        continue;
    }
    const expectedSource = useNativeAnalysis ? 'native' : 'js';
    if (nativeEntry.source !== expectedSource) {
        failures.push({
            game,
            expected_source: expectedSource,
            actual_source: nativeEntry.source || null,
        });
        continue;
    }
    const expected = sortedStaticObjects(entry);
    const actual = (nativeEntry.static_objects || []).map((name) => name.toLowerCase()).sort();
    comparedCount += 1;
    const jsOnly = expected.filter((name) => !actual.includes(name));
    const nativeOnly = actual.filter((name) => !expected.includes(name));
    if ((requireNativeSubset && nativeOnly.length > 0)
        || (!requireNativeSubset && (jsOnly.length > 0 || nativeOnly.length > 0))) {
        failures.push({
            game,
            expected,
            actual,
            js_only: jsOnly,
            native_only: nativeOnly,
        });
    }

    if (!useNativeAnalysis) continue;
    const expectedProjection = normalizedSolverHashProjection(entry);
    const actualProjection = normalizedSolverHashProjection(nativeEntry);
    if (!expectedProjection.scope || !actualProjection.scope) {
        failures.push({ game, reason: 'missing solver_hash_projection' });
        continue;
    }
    if (game.startsWith('solver_hash_projection/')) {
        try {
            assert.deepStrictEqual(actualProjection, expectedProjection);
        } catch (error) {
            failures.push({
                game,
                reason: 'solver_hash_projection mismatch',
                expected: expectedProjection,
                actual: actualProjection,
            });
        }
        continue;
    }

    // Outside dedicated fixtures the native proof may be more conservative.
    // The solver omits cosmetic and transient objects from the hash unless
    // any blocker disables projection.
    if (actualProjection.blockers.length) continue;
    const allowed = new Set(expectedProjection.blockers.length ? [] : [
        ...expectedProjection.projected_objects, ...expectedProjection.transient_objects,
    ]);
    const extra = [
        ...actualProjection.projected_objects, ...actualProjection.transient_objects,
    ].filter(name => !allowed.has(name));
    if (extra.length) {
        failures.push({
            game,
            reason: 'native hash projection excludes additional objects',
            native_only: extra,
            js_blockers: expectedProjection.blockers,
        });
    }
}

assert.deepStrictEqual(failures, []);

// Guard against the test silently degrading to a vacuous pass: if the JS
// manifest ever goes all-'compile_error' (or static extraction collapses),
// every game hits a `continue` and `failures` stays empty. Require that the
// bulk of the corpus was actually compared.
const manifestGameCount = Object.keys(manifest.games).length;
assert(
    comparedCount >= Math.max(1, Math.floor(manifestGameCount / 2)),
    `static-analysis parity compared only ${comparedCount} of ${manifestGameCount} games; ` +
    'expected most to be status:ok and actually compared'
);

const mode = requireNativeSubset ? 'native_subset' : (useNativeAnalysis ? 'native_exact' : 'js_exact');
console.log(`run_native_static_analysis_parity_node passed mode=${mode} compared=${comparedCount}`);
