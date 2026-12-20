#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { countDeltaConstraints } = require('../js/static_analysis_deltas');
const { analyzeSource } = require('./ps_static_analysis');
const { ensureRuleProbeState } = require('./lib/static_analysis_intra_turn_oracle');
const { ensureRuntimeLoaded } = require('./run_static_analysis_runtime_contracts_node');

function source(rules, board) {
    return [
        'title Count delta constraints', 'objects',
        'Background .', 'black', '', 'Player P', 'white', '',
        'Crystal C', 'red', '', 'Shard S', 'blue', '', 'Ore O', 'orange', '',
        'Flag F', 'yellow', '', 'Dot D', 'green', '',
        'legend', 'Pair = Crystal or Ore', 'Thing = Crystal or Shard or Ore',
        'Any = Crystal or Flag', 'X = Crystal and Flag',
        'sounds', 'collisionlayers', 'Background', 'Player', 'Crystal, Shard, Ore', 'Flag', 'Dot',
        'rules', rules, 'winconditions', 'some Player', 'levels', board, '',
    ].join('\n');
}

function constraints(rules, group = 0) {
    const report = analyzeSource(source(rules, 'PC.'));
    assert.equal(report.status, 'ok', JSON.stringify(report.errors));
    const tagged = report.ps_tagged;
    const rule = tagged.rule_sections[0].groups[group].rules[0];
    const layers = new Map(tagged.objects.map(object => [object.name, object.layer]));
    const result = countDeltaConstraints(tagged, rule, layers);
    assert.deepEqual(result, countDeltaConstraints(tagged, rule));
    for (const vector of [result.delta, ...result.alternativeDeltas]) {
        for (const [name, value] of vector) {
            assert.ok(Number.isInteger(value) && value !== 0 && !result.unknown.has(name));
        }
    }
    return result;
}

function check(rules, delta, unknown = [], alternatives = [], group = 0) {
    const actual = constraints(rules, group);
    assert.deepEqual(actual.delta, new Map(Object.entries(delta)), rules);
    assert.deepEqual(actual.unknown, new Set(unknown), rules);
    assert.deepEqual(actual.alternativeDeltas, alternatives.map(row => new Map(Object.entries(row))), rules);
    return actual;
}

function preserves(result, weights, modulus = 0) {
    if ([...result.unknown].some(name => weights[name])) return false;
    return [result.delta, ...result.alternativeDeltas].every(vector => {
        let sum = 0;
        for (const [name, amount] of vector) sum += amount * (weights[name] || 0);
        return modulus ? sum % modulus === 0 : sum === 0;
    });
}

const split = 'right [ Crystal | no Thing ] -> [ Shard | Shard ]';
const overwrite = split.replace('no Thing', 'no Shard');
const weights = { Crystal: 2, Shard: 1 };
const exact = check(split, { Crystal: -1, Shard: 2 });
const partial = check(overwrite, { Shard: 2 }, ['Crystal', 'Ore']);
assert.ok(preserves(exact, weights));
assert.ok(!preserves(partial, weights));
assert.ok(preserves(partial, { Shard: 1 }, 2));
assert.ok(!preserves(partial, { Shard: 1 }, 3));
check(split.replace('no Thing', 'no Crystal no Shard no Ore'), { Crystal: -1, Shard: 2 });
check('right [ Crystal | ... | no Thing ] -> [ | ... | Crystal ]', {});
check('[ Crystal ] -> win', {});
check('[ Crystal ] -> [ ]', { Crystal: -1 });
check('[ Crystal ] -> [ no Shard ]', { Crystal: -1 });
check('[ Crystal ] -> [ Shard no Dot ]', { Crystal: -1, Shard: 1 }, ['Dot']);
check('[ Crystal no Dot ] -> [ Shard no Dot ]', { Crystal: -1, Shard: 1 });
check('[ Crystal no Flag ] -> [ Shard Flag Dot ]', { Crystal: -1, Shard: 1, Flag: 1 }, ['Dot']);
check('[ right Crystal ] -> [ left Crystal ]', {});
check('[ Pair no Crystal ] -> [ Shard ]', { Ore: -1, Shard: 1 });
check('[ Pair ] -> [ Pair ]', {});
check('[ Pair ] -> [ Pair no Ore ]', {}, [], [{ Ore: -1 }]);
check('[ Pair ] -> [ no Crystal ]', { Crystal: -1 }, [], [{ Ore: -1 }]);
const choice = check('[ Pair ] -> [ Shard ]', { Crystal: -1, Shard: 1 }, [], [{ Ore: -1, Shard: 1 }]);
assert.ok(!preserves(choice, { Crystal: 1, Shard: 1 }));
assert.ok(preserves(choice, { Crystal: 1, Shard: 1, Ore: 1 }));
const independent = 'right [ Pair | Pair ] -> [ Shard | Shard ]';
const choices = constraints(independent);
assert.ok(preserves(choices, { Crystal: 1, Shard: 1, Ore: 1 }));
assert.ok(!preserves(choices, { Crystal: 1, Shard: 1 }, 2));
// A moved single-layer property is split into distinct concrete variants.
const moved = analyzeSource(source('right [ Pair | no Thing ] -> [ | Pair ]', 'PC.')).ps_tagged;
const variants = moved.rule_sections[0].groups[0].rules;
assert.equal(variants.length, 2);
for (const variant of variants) {
    assert.deepEqual(countDeltaConstraints(moved, variant), {
        delta: new Map(), unknown: new Set(), alternativeDeltas: [],
    });
}
const pooled = '[ no Thing ] -> [ random Pair random Shard ]';
check(pooled, { Crystal: 1 }, [], [{ Ore: 1 }, { Shard: 1 }]);
check('[ Dot ] -> [ random Any ]', { Dot: -1 }, ['Crystal', 'Ore', 'Shard', 'Flag']);
check('right [ Any Dot | ] -> [ | Any ]', { Dot: -1 }, ['Crystal', 'Ore', 'Shard', 'Flag']);

const sameRow = 'right [ Crystal | Crystal ] -> [ Shard | Shard ]';
const shared = '[ Crystal ] [ Crystal Flag no Dot ] -> [ Shard ] [ Ore Dot ]';
const restored = '[ Crystal ] [ Crystal ] -> [ Shard ] [ Crystal ]';
const mineralLayer = ['Crystal', 'Ore', 'Shard'];
check(sameRow, { Crystal: -2, Shard: 2 });
check(shared, { Flag: -1, Dot: 1 }, mineralLayer);
check(restored, {}, mineralLayer);
check('[ Crystal ] [ Ore ] -> [ Shard ] [ Shard ]', { Crystal: -1, Ore: -1, Shard: 2 });
check('[ Crystal ] [ no Thing ] -> [ Shard ] [ Shard ]', { Crystal: -1, Shard: 2 });
const stacked = '[ Crystal no Shard ] -> [ Crystal random Shard ]\n' +
    '[ Crystal Flag ] [ Shard Flag ] -> [ Crystal ] [ Shard ]';
check(stacked, {}, mineralLayer);
// On an unproved layer Crystal and Shard cannot rule out row coincidence.
check(stacked, {}, [...mineralLayer, 'Flag'], [], 1);

// Independently exercise ordered and coincident matches in the engine.
ensureRuntimeLoaded();
function replay(rules, board, group = 0) {
    unitTesting = true;
    lazyFunctionGeneration = false;
    compile(['loadLevel', 0], source(rules, board), 19);
    assert.equal(errorCount, 0, errorStrings.join('\n'));
    ensureRuleProbeState(level);
    state.calculateRowColMasks(level);
    for (let i = 0; i < group; i++) state.rules[i][0].tryApply(level);
    const counts = () => Object.fromEntries(Object.entries(state.objects).map(([name, object]) => {
        let count = 0;
        for (let i = 0; i < level.n_tiles; i++) if (level.getCell(i).get(object.id)) count++;
        return [name, count];
    }));
    const before = counts();
    state.rules[group][0].tryApply(level);
    return Object.fromEntries(Object.entries(counts()).filter(([name, count]) => before[name] !== count)
        .map(([name, count]) => [name, count - before[name]]));
}

assert.deepEqual(replay(split, 'PC.'), { crystal: -1, shard: 2 });
assert.deepEqual(replay(overwrite, 'PCC'), { crystal: -2, shard: 2 });
assert.deepEqual(replay(overwrite, 'PCO'), { crystal: -1, ore: -1, shard: 2 });
assert.deepEqual(replay(sameRow, 'PCCC'), { crystal: -2, shard: 2 });
assert.deepEqual(replay(independent, 'POO'), { ore: -2, shard: 2 });
assert.deepEqual(replay(independent, 'PCO'), { crystal: -1, ore: -1, shard: 2 });
assert.deepEqual(replay(shared, 'PX'), { crystal: -1, ore: 1, flag: -1, dot: 1 });
assert.deepEqual(replay(restored, 'PC'), {});
assert.deepEqual(replay('[ Pair ] -> [ Pair no Ore ]', 'PCO'), { ore: -1 });
assert.deepEqual(replay('[ Pair ] -> [ no Crystal ]', 'PCO'), { crystal: -1, ore: -1 });
assert.equal(replay(stacked, 'PX', 1).flag, -1);
assert.equal(Object.values(replay(pooled, 'P....')).reduce((a, b) => a + b, 0), 5);

console.log('static_analysis_deltas_node: ok');
