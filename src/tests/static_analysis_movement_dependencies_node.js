#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { analyzeSource } = require('./ps_static_analysis');
const { loadPuzzleScript } = require('./js_oracle/lib/puzzlescript_node_env');
const { ensureRuleProbeState } = require('./lib/static_analysis_intra_turn_oracle');
const { cases } = require('../../docs/solver-forensics/2026-12-20-static-analysis-audit.json');

loadPuzzleScript({ messageSink: [] });
unitTesting = false;
lazyFunctionGeneration = false;

function sourceFor(rules) {
    return cases.horizontal.source.replace(/rules\n[\s\S]*?winconditions/, `rules\n${rules}\n\nwinconditions`);
}

function analyze(source) {
    const report = analyzeSource(source);
    assert.equal(report.status, 'ok', JSON.stringify(report.errors));
    const rules = report.ps_tagged.rule_sections[0].groups.map(group => group.rules[0]);
    const wake = report.facts.program_flow[0].value.wake_edges;
    const relevance = report.facts.win_relevance[0].value.relevance_edges;
    function edge(edges, from, to, reason) {
        return edges.some(e => e.from === rules[from].id && e.to === rules[to].id && e.reasons.includes(reason));
    }
    return {
        report, rules,
        enables: (from, to) => edge(wake, from, to, 'movement'),
        blocks: (from, to) => edge(relevance, from, to, 'movement_blocks_read'),
    };
}

// Probe the compiled matchers before movement resolution. At the end of
// a turn, the interim movement flags that caused these matches are gone.
function compileRules(source) {
    compile(['loadLevel', 0], source, 'movement-dependencies');
    assert.equal(errorCount, 0, errorStrings.join('\n'));
    ensureRuleProbeState(level);
    state.calculateRowColMasks(level);
    return state.rules.map(group => group[0]);
}

for (const name of ['horizontal', 'moving']) {
    const { source } = cases[name];
    const { report, rules, enables } = analyze(source);
    const [writer, reader] = compileRules(source);
    assert.deepEqual(reader.findMatches(level), []);
    assert.equal(writer.tryApply(level), true);
    assert.deepEqual(reader.findMatches(level), [[0]]);
    assert(enables(0, 1), name);
    assert.equal(rules[1].tags.reads_action, name === 'moving', name);
    assert.equal(report.ps_tagged.game.tags.has_action_rules, name === 'moving', name);
}

const readers = [
    ['up', 1], ['down', 2], ['left', 4], ['right', 8], ['action', 16],
    ['horizontal', 12], ['vertical', 3], ['orthogonal', 15], ['moving', 31], ['stationary', 0],
    ['parallel', 12, 'right'], ['perpendicular', 3, 'right'],
    ['parallel', 3, 'down'], ['perpendicular', 12, 'down'],
];
const readerSource = readers.map(([name, , dir = '']) => `${dir} [ ${name} Player ] -> win`).join('\n');

for (const assignment of ['up', 'down', 'left', 'right', 'action', 'stationary', 'erase']) {
    const clear = assignment === 'stationary' || assignment === 'erase';
    const seed = clear ? '[ Player ] -> [ right Player ]\n' : '';
    const write = assignment === 'erase' ? '[ right Player ] -> [ Player ]' : `[ Player ] -> [ ${assignment} Player ]`;
    const source = sourceFor(seed + write + '\n' + readerSource);
    const { report, rules, enables, blocks } = analyze(source);
    const compiled = compileRules(source);
    const writer = clear ? 1 : 0;
    if (clear) assert.equal(compiled[0].tryApply(level), true);
    assert.equal(compiled[writer].tryApply(level), true, assignment);
    const layer = report.ps_tagged.objects.find(object => object.name === 'Player').layer;
    const layerBits = words => (words[0] >>> (layer * 5)) & 31;
    for (const [i, [name, bits, dir]] of readers.entries()) {
        const label = `${assignment} -> ${dir || ''} ${name}`;
        const reader = writer + 1 + i;
        const matches = compiled[reader].findMatches(level).length > 0;
        assert.equal(enables(writer, reader), matches, 'wake ' + label);
        assert.equal(blocks(writer, reader), !matches, 'block ' + label);
        const wakes = report.facts.certified_wake_masks[writer].value.writes.movement_wake;
        assert.equal(wakes.includes(rules[reader].tags.movements_matched[0]), matches, 'wake labels ' + label);
        assert.equal(rules[reader].tags.reads_action, (bits & 16) !== 0, 'Action ' + label);
        const masks = report.facts.certified_wake_masks[reader].value.masks;
        assert.equal(layerBits(masks.read_movements_present), bits, 'positive mask ' + label);
        assert.equal(layerBits(masks.read_movements_absent), bits ? 0 : 31, 'negative mask ' + label);
    }
}

// A stationary guard that disappears from the RHS cannot erase movement.
const guarded = sourceFor('[ stationary Player ] -> [ Player ]\n[ stationary Player ] -> win');
assert.equal(analyze(guarded).enables(0, 1), false);
assert.equal(compileRules(guarded)[0].tryApply(level), false);

for (const [direction, set] of [['right', 'horizontal'], ['up', 'vertical'], ['action', 'moving']]) {
    const source = sourceFor(`[ Player ] -> [ ${direction} Player Flag ]
[ ${set} Player Flag ] -> [ Player ${set} Flag ]
[ ${direction} Flag ] -> win
[ stationary Player ] -> win`);
    const { enables } = analyze(source);
    const [seed, transfer, flag, player] = compileRules(source);
    assert(seed.tryApply(level));
    assert.deepEqual(flag.findMatches(level), []);
    assert.deepEqual(player.findMatches(level), []);
    assert(transfer.tryApply(level));
    assert.deepEqual(flag.findMatches(level), [[0]]);
    assert.deepEqual(player.findMatches(level), [[0]]);
    assert(enables(1, 2), 'captured ' + set);
    assert(enables(1, 3), 'erased ' + set);
}

// A set of possible writes can overlap a predicate without being a subset.
const random = analyze(sourceFor('[ Player ] -> [ randomdir Player ]\n' + readerSource));
for (const [i, [name, bits]] of readers.entries()) {
    assert.equal(random.enables(0, i + 1), (bits & 15) !== 0, 'randomdir enables ' + name);
    assert.equal(random.blocks(0, i + 1), (bits & 15) !== 15, 'randomdir blocks ' + name);
}

for (const [guard, reachable] of [['horizontal', true], ['vertical', false], ['orthogonal', true]]) {
    const source = sourceFor(`[ action Player ] -> [ right Player ]\n[ ${guard} Player ] -> [ up Player ]`);
    const { report } = analyze(source);
    const movements = report.facts.movement_action.find(f => f.id === 'movements_reachable_from_action_input');
    assert.equal(movements.value.includes('Player:up'), reachable, 'Action through ' + guard);
}

console.log('static_analysis_movement_dependencies_node: ok');
