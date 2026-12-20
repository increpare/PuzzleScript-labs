#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { cases } = require('../../docs/solver-forensics/2026-12-20-static-analysis-audit.json');
const { compileSemanticSource } = require('../canonicalize');
const { analyzeCompiledState } = require('../js/static_analysis');
const { analyzeSource } = require('./ps_static_analysis');
const { runSimulationWithStaticChecks, staticContractForSource } = require('./run_static_analysis_runtime_contracts_node');

function analyze(source, options) {
    const report = analyzeSource(source, options);
    assert.equal(report.status, 'ok', JSON.stringify(report.errors));
    return report;
}

function replay(name) {
    const { source, probe } = cases[name];
    // Verify the exact board which used to contradict the proof, with both
    // the boundary checks and the intermediate rule checks enabled.
    const result = runSimulationWithStaticChecks(name, [
        source, probe.inputs, probe.final_board, 0, probe.seed,
    ], { intraTurn: true });
    assert.ok(result.quantityBoundaryChecks > 0);
    return analyze(source);
}

// Inject the earlier false proofs so a regression in the oracle itself fails.
for (const [name, claim] of [['stacked', 'layer.layer_exclusivity_proved'], ['random_rhs', 'rule.exhaustive_clear']]) {
    const { source, probe } = cases[name];
    const contract = staticContractForSource(source, name, { allFacts: true });
    const tagged = contract.staticAnalysisReport.ps_tagged;
    if (name === 'stacked') {
        tagged.collision_layers[2].tags.layer_exclusivity_proved = true;
    } else {
        const late = tagged.rule_sections[1].groups[0].rules[0];
        late.tags.exhaustive_clear = true;
        late.exhaustive_clear_analysis.objects = ['Flag'];
    }
    assert.throws(() => runSimulationWithStaticChecks(name, [
        source, probe.inputs, probe.final_board, 0, probe.seed,
    ], { intraTurn: true, staticContract: contract }), error => error.certificate === claim);
}

for (const [name, reason] of [
    ['random_group', 'random_rule_group'],
    ['random_rhs', 'rhs_may_restore_object'],
]) {
    const { ps_tagged: tagged, facts } = replay(name);
    const group = tagged.rule_sections[1].groups[0];
    const rule = group.rules.at(-1);
    assert.equal(group.random, name === 'random_group');
    assert.equal(rule.random_rule, false);
    assert.equal(rule.tags.exhaustive_clear, false);
    assert.deepEqual(rule.exhaustive_clear_analysis, { objects: [], blockers: [reason] });
    assert.equal(tagged.objects.find(object => object.name === 'Flag').tags.temporary, false);
    const fact = facts.transient_boundary.find(item => item.id === 'object_Flag_end_turn_transient');
    assert.equal(fact.status, 'rejected');
    assert.ok(fact.blockers.includes(reason));
    assert.ok(fact.evidence.includes(rule.id));
    assert.ok(!facts.solver_hash_projection[0].value.transient_objects.includes('Flag'));
}

// A random replacement is still exhaustive if every draw removes Flag.
for (const rhs of ['[ ]', '[ random Other ]']) {
    const report = analyze(cases.random_rhs.source.replace('[ random Toggle ]', rhs));
    const rule = report.ps_tagged.rule_sections[1].groups[0].rules[0];
    assert.equal(rule.tags.exhaustive_clear, true);
    assert.deepEqual(rule.exhaustive_clear_analysis, { objects: ['Flag'], blockers: [] });
    assert.deepEqual(report.facts.solver_hash_projection[0].value.transient_objects, ['Flag']);
}

// A deterministic A and a random B or C occupy the same slot together.
{
    const { ps_tagged: tagged, facts } = replay('stacked');
    const layer = tagged.collision_layers[2];
    assert.equal(layer.tags.layer_exclusivity_proved, false);
    assert.deepEqual(layer.exclusivity_analysis, {
        blockers: ['random_same_layer_write'], evidence: ['early_group_0_rule_0'],
    });
    assert.equal(layer.tags.static, false);
    for (const object of tagged.objects.filter(object => object.layer === layer.id)) {
        assert.equal(object.tags.static, false);
        assert.equal(object.tags.cosmetic, false);
        assert.ok(Object.values(object.tags.quantity).every(value => value === false));
    }
    const group = tagged.properties.find(property => property.name === 'T');
    assert.ok(Object.values(group.tags.quantity).every(value => value === false));
    assert.ok(!facts.level_invariants[0].value.quantity.some(item => layer.objects.includes(item.name)));
    for (const fact of [
        facts.count_layer_invariants.find(item => item.id === 'object_A_count_preserved'),
        facts.mergeability.find(item => item.id === 'merge_B_C'),
    ]) {
        assert.equal(fact.status, 'rejected');
        assert.ok(fact.blockers.includes('layer_exclusivity_unproved'));
    }
    const projection = analyze(cases.stacked.source, {
        arbitraryBoards: true, familyFilter: 'solver_hash_projection',
    }).facts.solver_hash_projection[0].value;
    assert.ok(projection.blockers.includes('layer_exclusivity_unproved'));
    assert.deepEqual(projection.projected_objects, []);
}

// Clearing or even writing back C can erase the unnamed A in the same slot.
for (const [rhs, expected] of [
    ['[ C ]', 'background player:0,background c:1,background:2,\n'],
    ['[ ]', 'background player:0,background:1,1,\n'],
]) {
    const source = cases.stacked.source.replace('winconditions', `[ C ] -> ${rhs}\nwinconditions`);
    const { ps_tagged: tagged } = analyze(source);
    const group = tagged.rule_sections[0].groups[1];
    assert.equal(group.tags.object_mutating, true);
    assert.equal(group.rules[0].tags.solver_state_active, true);
    assert.ok(group.rules[0].tags.objects_erased.includes('A'));
    assert.equal(tagged.objects.find(object => object.name === 'A').tags.may_be_destroyed, true);
    const { inputs, seed } = cases.stacked.probe;
    runSimulationWithStaticChecks('stacked sibling clear', [source, inputs, expected, 0, seed], { intraTurn: true });
}

// Multiple random terms share one draw. Neither a single random property
// nor two pooled masks can independently create a stack.
for (const rhs of ['[ random U ]', '[ random U random A ]']) {
    const { ps_tagged: tagged } = analyze(cases.stacked.source.replace('[ A random U ]', rhs));
    assert.equal(tagged.collision_layers[2].tags.layer_exclusivity_proved, true);
    assert.equal(tagged.properties.find(property => property.name === 'T').tags.quantity.exactly_one, true);
}

// Callers of analyzeCompiledState can supply boards outside the source
// compiler's validated level format. Check this part of the proof separately.
{
    const source = cases.stacked.source.replace('[ A random U ]', '[ random U ]');
    const { state } = compileSemanticSource(source, { includeWinConditions: true });
    const cell = state.levels[0].getCell(1);
    cell.ibitset(state.objects.c.id);
    state.levels[0].setCell(1, cell);
    const layer = analyzeCompiledState(state).ps_tagged.collision_layers[2];
    assert.equal(layer.tags.layer_exclusivity_proved, false);
    assert.deepEqual(layer.exclusivity_analysis, {
        blockers: ['initial_same_layer_occupancy'], evidence: ['level_0'],
    });
}

console.log('static_analysis_random_writes_node: ok');
