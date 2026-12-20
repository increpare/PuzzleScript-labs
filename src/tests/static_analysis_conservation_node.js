#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { analyzeSource } = require('./ps_static_analysis');
const { compileSemanticSource } = require('../canonicalize');
const { buildBadges } = require('../js/static_analysis_badges');
const { summarizeReport } = require('./build_static_analysis_explorer');
const { replayFinalSerializedLevel, runSimulationWithStaticChecks } = require('./run_static_analysis_runtime_contracts_node');

const split = 'right [ Crystal | no Mineral ] -> [ Shard | Shard ]';
const fuse = 'right [ Shard | Shard ] -> [ Crystal | ]';
const levels = 'message hello\n\nPC.S\n\nmessage more\n\nPCC.';
function game(rules, maps = levels) {
    return `title Conservation

objects
Background
black

Player
white

Crystal
blue

Shard
red

Ore
green

Wall
grey

legend
. = Background
P = Player
C = Crystal
S = Shard
O = Ore
# = Wall
Mineral = Crystal or Shard or Ore
Heavy = Crystal or Ore
Light = Shard or Ore

sounds

collisionlayers
Background
Player, Wall
Crystal, Shard, Ore

rules
${rules}

winconditions
no Player

levels
${maps}
`;
}

function analyze(source, options) {
    const report = analyzeSource(source, options);
    assert.equal(report.status, 'ok', JSON.stringify(report.errors));
    return report;
}

const facts = rules => analyze(game(rules)).facts;
const weighted = rules => facts(rules).weighted_count_invariants.map(f => f.value.terms);
const modular = rules => facts(rules).modular_count_invariants.map(f => [f.value.terms, f.value.modulus]);
const terms = counts => Object.entries(counts).map(([object, coefficient]) => ({ object, coefficient }));
const twoForOne = terms({ Crystal: 2, Shard: 1 });
const parity = terms({ Shard: 1 });
const source = game(split + '\n' + fuse);
const report = analyze(source, { includeSourceText: true });
const [sum] = report.facts.weighted_count_invariants;
assert.equal(sum.status, 'proved');
assert.deepEqual(sum.subjects.objects, ['Crystal', 'Shard']);
assert.deepEqual(sum.value, {
    invariant: 'weighted_count', terms: twoForOne,
    levels: [{ level_index: 1, value: 3 }, { level_index: 3, value: 4 }],
});
assert.equal(sum.evidence.length, 2, 'both the split and its inverse are checked');
assert.deepEqual(report.facts.modular_count_invariants.map(f => f.value), [{
    invariant: 'count_modulo', terms: parity, modulus: 2,
    levels: [{ level_index: 1, value: 1 }, { level_index: 3, value: 0 }],
}]);

// The primitive vector can involve a chain, one-to-many choices, or
// ingredients whose counts change alongside an unrelated bystander.
const exchange = '[ Ore ] -> [ Crystal ]';
const heavyTerms = terms({ Crystal: 2, Ore: 2, Shard: 1 });
assert.deepEqual(weighted(exchange + '\n' + split), [heavyTerms]);
assert.deepEqual(weighted(split + '\n' + exchange), [heavyTerms]);
assert.deepEqual(weighted(split.replace('Crystal', 'Heavy')), [heavyTerms]);
assert.deepEqual(weighted('right [ Shard | Shard ] -> [ random Heavy | ]'), [heavyTerms]);
assert.deepEqual(weighted(split.replace('Crystal', 'Ore') + '\n' + split.replaceAll('Shard', 'Ore')),
    [terms({ Crystal: 4, Ore: 2, Shard: 1 })]);
assert.deepEqual(weighted(split.replace('no Mineral', 'Ore')).find(t => t[0].object === 'Crystal'), twoForOne);
assert.deepEqual(weighted(split.replace('Shard |', 'Shard no Wall |')), [twoForOne]);
assert.deepEqual(weighted(exchange), [], 'unit swaps belong to the existing linear family');
assert.deepEqual(modular(exchange), [], 'exactly conserved sums need no residue label');

// A guarded spawn can preserve the new count's parity even if an old
// occupant on the same layer might be silently overwritten.
const overwrite = split.replace('no Mineral', 'no Shard');
assert.deepEqual(weighted(overwrite), []);
assert.deepEqual(modular(overwrite), [[parity, 2]]);
for (const rule of [
    split.replace('no Mineral', ''),
    split.replace('Shard ]', 'random Light ]') + '\n[ Ore ] -> [ ]',
    split + '\nlate [ Shard ] -> [ ]',
    split + '\nrandom [ Shard ] -> [ Crystal ]',
    split + '\n[ Player ] -> [ Player Ore ]',
    split + '\n[ Shard ] [ Shard ] -> [ ] [ ]',
    split + '\n[ Crystal no Shard ] -> [ Crystal random Shard ]',
]) {
    assert.deepEqual(weighted(rule), [], rule);
    assert.deepEqual(modular(rule), [], rule);
}

// A GCD of three survives a negative change by six. A further change
// by two makes the GCD one, so even the residue proof disappears.
const take = n => 'right [ ' + Array(n).fill('Shard').join(' | ') + ' ] -> [ ' + ' | '.repeat(n - 1) + ' ]';
assert.deepEqual(modular(take(6)), [[parity, 6]]);
assert.deepEqual(modular(take(3) + '\n' + take(6)), [[parity, 3]]);
assert.deepEqual(modular(take(3) + '\n' + take(2)), []);
for (const rules of [take(3) + '\n' + split, split + '\n' + take(3)]) {
    assert.deepEqual(weighted(rules), []);
    assert.deepEqual(modular(rules), [[twoForOne, 3]], 'a leak by three preserves the weighted residue');
}
const paired = '[ Crystal ] -> [ Shard ]\nright [ Shard | Shard ] -> [ | ]';
assert.deepEqual(modular(paired), [[terms({ Crystal: 1, Shard: 1 }), 2]]);
assert.deepEqual(modular(paired + '\n[ Crystal ] -> [ ]'), []);
const multiply = n => 'right [ Crystal' + ' | no Mineral'.repeat(n - 1) + ' ] -> [ '
    + Array(n).fill('Shard').join(' | ') + ' ]';
assert.deepEqual(weighted(multiply(16)), [terms({ Crystal: 16, Shard: 1 })]);
assert.deepEqual(weighted(multiply(17)), [], 'respect the coefficient budget');
assert.deepEqual(modular(multiply(17)), [
    [parity, 17], [terms({ Crystal: 1, Shard: 1 }), 16],
], 'the split adds 17 Shards and 16 objects overall, independently of the weight bound');

// Put the counted objects beyond the first mask word. One has a name
// inherited by ordinary JS objects and is missing on one authored board.
const filler = Array.from({ length: 32 }, (_, i) => 'Extra' + i);
const wide = game(split).replaceAll('Shard', 'toString')
    .replace('legend', filler.map(name => name + '\nred\n').join('\n') + '\nlegend')
    .replace('Crystal, toString, Ore', filler.join(', ') + '\nCrystal, toString, Ore');
const wideReport = analyze(wide);
assert.ok(wideReport.ps_tagged.objects.find(o => o.name === 'toString').id >= 32);
assert.deepEqual(wideReport.facts.weighted_count_invariants[0].value.levels, sum.value.levels);
assert.deepEqual(wideReport.facts.modular_count_invariants[0].value.levels.map(l => l.value), [1, 0]);

for (const [rules, board, expected] of [[take(3), 'PSSSS', 1], [paired, 'PCSS', 1]]) {
    const text = game(rules, board);
    const [residue] = analyze(text).facts.modular_count_invariants;
    assert.equal(residue.value.levels[0].value, expected);
    const final = replayFinalSerializedLevel('residue', text, ['tick']);
    assert.notEqual(final, replayFinalSerializedLevel('initial', text, []));
    const checks = runSimulationWithStaticChecks('residue', [text, ['tick'], final, 0]);
    assert.ok(checks.modularCountInvariantChecks >= 2);
}

for (const family of ['weighted_count_invariants', 'modular_count_invariants']) {
    const filtered = analyze(source, { familyFilter: family, includePsTagged: false });
    assert.deepEqual(filtered.facts, { [family]: report.facts[family] });
    const anyBoard = analyze(source, { arbitraryBoards: true }).facts[family];
    assert.deepEqual(anyBoard.map(f => f.value.levels), [[]]);
}
const state = compileSemanticSource(source, { includeWinConditions: true }).state;
const model = buildBadges(report, {
    sourceText: source, nameLines: state.original_line_numbers,
    levelLines: state.levels.map(l => l.lineNumber),
});
const at = text => new Map(model.lines).get(source.split('\n').indexOf(text) + 1);
assert.ok(at('Crystal').some(b => b.t === '2·Crystal + Shard' && b.d.includes('Rule lines')));
assert.ok(at('Shard').some(b => b.t === 'Shard mod 2'));
assert.ok(at('PC.S').some(b => b.t === '2·Crystal + Shard = 3'));
assert.ok(at('PCC.').some(b => b.t === 'Shard ≡ 0 (mod 2)'));
const summary = summarizeReport(report);
assert.ok(summary.object_rows.find(r => r.name === 'Crystal').inspector.facts.some(f => f.value === '2·Crystal + Shard'));
assert.ok(summary.source_lines.find(l => l.text === 'PCC.').annotations.some(a => a.label === '2·Crystal + Shard = 4'));

const divided = game('[ Shard ] -> [ right Shard ]', 'P#S\n.#.\n\nP.S');
const regionReport = analyze(divided, { includeSourceText: true });
const regional = summarizeReport(regionReport);
const annotations = text => regional.source_lines.find(l => l.text === text).annotations;
const partition = annotations('P#S').find(a => a.label.includes('component_count_preserved'));
assert.ok(partition.title.includes('Wall') && !partition.title.includes('component_by_cell'));
assert.ok(annotations('P#S').some(a => a.label === 'Shard row_count_preserved [1, 0]'));
assert.ok(!annotations('P.S').some(a => a.label.includes('component_count_preserved')));
assert.ok(!buildBadges(regionReport, { sourceText: divided, anyBoard: true }).game
    .some(b => b.t.includes('component_count_preserved')));

console.log('static_analysis_conservation_node: ok');
