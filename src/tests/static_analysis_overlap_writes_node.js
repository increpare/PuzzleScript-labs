#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { cases } = require('../../docs/solver-forensics/2026-12-20-static-analysis-audit.json');
const { analyzeSource } = require('./ps_static_analysis');
const { ensureRuleProbeState } = require('./lib/static_analysis_intra_turn_oracle');
const {
    ensureRuntimeLoaded, loadRuntimeContractFixtures, runSimulationWithStaticChecks,
} = require('./run_static_analysis_runtime_contracts_node');

ensureRuntimeLoaded();

function compileRule(source) {
    const report = analyzeSource(source);
    assert.equal(report.status, 'ok', JSON.stringify(report.errors));
    unitTesting = true;
    lazyFunctionGeneration = false;
    compile(['loadLevel', 0], source, 19);
    assert.equal(errorCount, 0, errorStrings.join('\n'));
    ensureRuleProbeState(level);
    state.calculateRowColMasks(level);
    return {
        tagged: report.ps_tagged.rule_sections[0].groups[0].rules[0],
        objectTags: name => report.ps_tagged.objects.find(object => object.name === name).tags,
        setup: report.facts.rule_setup[0],
        runtime: state.rules[0][0],
    };
}

function positions(name) {
    const cells = [];
    for (let i = 0; i < level.n_tiles; i++) {
        if (level.getCell(i).get(state.objects[name].id)) cells.push(i);
    }
    return cells;
}

// Match 1 clears the bit match 0 set. Match 3 then invalidates match 1.
// The second scan redoes match 0's write without enabling any new tuple.
{
    const { tagged, setup, runtime } = compileRule(cases.overlap.source);
    assert.equal(tagged.tags.may_enable_other_matches, false);
    assert.equal(tagged.tags.overlap_write_conflict, true);
    assert.equal(tagged.tags.idempotent_effect, false);
    assert.equal(setup.tags.overlap_write_conflict, true);
    assert.equal(setup.tags.idempotent_effect, false);
    assert.ok(setup.blockers.includes('overlap_write_conflict'));
    assert.deepEqual(setup.value.overlap_write_conflicts, [{
        reason: 'overlapping_matches', object: 'Flag',
        set: { row: 0, cell: 2 }, clear: { row: 0, cell: 1 },
    }]);
    assert.deepEqual(runtime.findMatches(level), [[0, 1, 3]]);
    assert.equal(runtime.tryApply(level), true);
    assert.deepEqual(positions('flag'), [3, 5]);
    assert.deepEqual(runtime.findMatches(level), [[0, 3]]);
    assert.equal(runtime.tryApply(level), true);
    assert.deepEqual(positions('flag'), [2, 3, 5]);
}

// Compatible overlapping assignments still reach their fixed point.
{
    const { tagged, setup, runtime } = compileRule(cases.overlap.source.replace('no Flag', 'Flag'));
    assert.equal(tagged.tags.may_invalidate_other_matches, true);
    assert.equal(tagged.tags.overlap_write_conflict, false);
    assert.deepEqual(setup.value.overlap_write_conflicts, []);
    assert.equal(tagged.tags.idempotent_effect, true);
    assert.equal(runtime.tryApply(level), true);
    assert.equal(runtime.tryApply(level), false);
}

// In the existing multi-row regression both rows match the same A before
// either runs. Observe intermediate B through the engine's cell sound masks.
const fixtures = loadRuntimeContractFixtures('matching/multirow-same-cell');
assert.equal(fixtures.length, 2);
for (const fixture of fixtures) {
    const result = runSimulationWithStaticChecks(fixture.testName, [
        fixture.source, fixture.inputs, fixture.expectedSerializedLevel,
        fixture.targetLevel, fixture.randomSeed, fixture.expectedSounds,
    ], { intraTurn: true });
    assert.ok(result.intraTurn.checks['object.may_be_destroyed'] > 0);
}
for (const last of ['C', '', 'A']) {
    const source = fixtures[0].source.replace('[ B ] [ C ]', `[ B ] [ ${last} ]`);
    const { tagged, objectTags, setup, runtime } = compileRule(source);
    assert.equal(tagged.tags.overlap_write_conflict, true);
    assert.deepEqual(setup.value.overlap_write_conflicts.find(entry => entry.object === 'B'), {
        reason: 'coincident_rows', object: 'B',
        set: { row: 0, cell: 0 }, clear: { row: 1, cell: 0 },
    });
    assert.ok(tagged.tags.objects_erased.includes('B'));
    assert.ok(objectTags('B').may_be_created && objectTags('B').may_be_destroyed);
    assert.deepEqual(runtime.findMatches(level), [[0], [0]]);
    assert.equal(runtime.tryApply(level), true);
    assert.ok(level.sounds.created.get(state.objects.b.id));
    assert.ok(level.sounds.destroyed.get(state.objects.b.id));
    assert.deepEqual(positions('b'), []);
    if (last === 'A') {
        assert.ok(tagged.tags.objects_written.includes('A'));
        assert.ok(objectTags('A').may_be_created);
        assert.ok(level.sounds.created.get(state.objects.a.id));
    }
}

console.log('static_analysis_overlap_writes_node: ok');
