#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { analyzeSource } = require('./ps_static_analysis');
const { compileSemanticSource } = require('../canonicalize');
const { buildBadges } = require('../js/static_analysis_badges');

const source = `title Board claims

objects
Background
black

Player
white

Gem
red

Coin
yellow

Spot
green

Flag
blue

legend
. = Background
P = Player
G = Gem
C = Coin
S = Spot
X = Gem and Spot
Loot = Gem or Coin
Pair = Gem and Spot

sounds

collisionlayers
Background
Player
Gem
Coin
Spot
Flag

rules
[ Loot ] -> win
[ Flag ] -> [ Flag Coin ]
[ Spot ] -> [ Spot Coin ]

winconditions
Some Pair
All Coin on Player
No Flag
Some Spot on Pair

levels
message hello

PG.

message more

PXG
`;

function analyze(text = source, options = {}) {
    const report = analyzeSource(text, options);
    assert.equal(report.status, 'ok', JSON.stringify(report.errors));
    return report;
}

const report = analyze();
const { levels, objects, properties } = report.ps_tagged;
const facts = report.facts.level_invariants;
const [first, second] = facts.map(f => f.value);
const lineOf = text => source.split('\n').indexOf(text) + 1;
const quantity = (level, name) => level.quantity.find(q => q.name === name);
const gem = objects.find(o => o.name === 'Gem');
const loot = properties.find(p => p.name === 'Loot');
assert.deepEqual(facts.map(f => f.subjects.levels), [[1], [3]], 'skip messages and keep source indices');
assert.equal(gem.tags.quantity.exactly_one, false);
assert.equal(gem.tags.quantity.at_least_one, true);
assert.equal(loot.tags.quantity.at_least_one, true);
assert(levels[1].tags.quantity.exactly_one.includes('Gem'));
assert(!levels[3].tags.quantity.exactly_one.includes('Gem'));
assert.deepEqual(quantity(second, 'Gem'), { name: 'Gem', initial_count: 2, min_count: 2, max_count: 2 });
assert.deepEqual(quantity(first, 'Loot'), { name: 'Loot', initial_count: 1, min_count: 1 });
assert.equal(quantity(first, 'Coin'), undefined, 'an increasing zero count gives no useful lower bound');
assert.equal(report.ps_tagged.game.title, 'Board claims');
assert.deepEqual(JSON.parse(JSON.stringify(report)).ps_tagged.objects_originating_movement, ['Player']);

const spotLine = lineOf('[ Spot ] -> [ Spot Coin ]');
const flagLine = lineOf('[ Flag ] -> [ Flag Coin ]');
assert.deepEqual(first.unmatchable_source_lines, [flagLine, spotLine]);
assert.deepEqual(second.unmatchable_source_lines, [flagLine]);
assert.deepEqual(first.unmatchable_on_level.map(r => r.missing_alternatives), [['Flag'], ['Spot']]);
assert.deepEqual(first.constant_win_truth.map(c => c.value), [false, true, true, false]);
assert.deepEqual(levels[1].tags.vacuous_all, ['win_1'], 'the target can move but no Coin can be created');
assert.deepEqual(second.constant_win_truth.map(c => [c.id, c.value]), [
    ['win_0', true], ['win_2', true], ['win_3', true],
], 'AND on either side requires both bits on the same tile, Coin can be created');
assert(report.ps_tagged.game.tags.can_win, 'a command can win independently of the clauses');

const withoutGem = analyze(source.replace('PG.', 'P..'));
assert.deepEqual(withoutGem.facts.level_invariants[0].value.unmatchable_on_level[0].missing_alternatives, ['Coin', 'Gem']);
assert.equal(withoutGem.ps_tagged.objects.find(o => o.name === 'Gem').tags.quantity.at_least_one, false);
const split = analyze(source.replace('[ Loot ] -> win', '[ Loot ] [ Loot ] -> [ Loot ] [ Loot ]'));
const splitLevel = split.facts.level_invariants[0].value;
const lootLine = lineOf('[ Loot ] -> win');
assert.equal(splitLevel.unmatchable_on_level.filter(r => r.source_line === lootLine).length, 3);
assert(!splitLevel.unmatchable_source_lines.includes(lootLine), 'one live variant keeps the line live');
const separate = analyze(source.replace('PXG', 'PGS'));
assert.deepEqual(separate.facts.level_invariants[1].value.constant_win_truth.map(c => c.value), [false, true, false]);
const supplied = analyze(source.replace('[ Loot ] -> win', '[ Player ] -> [ Player Spot ]'));
assert.deepEqual(supplied.facts.level_invariants[0].value.unmatchable_source_lines, [flagLine]);
assert.deepEqual(supplied.facts.level_invariants[0].value.constant_win_truth.map(c => c.id), ['win_2'],
    'creation can transitively enable Coin and change both AND operands');
const reserved = analyze(source.replaceAll('Spot', 'toString'));
assert.deepEqual(reserved.facts.level_invariants.map(f => quantity(f.value, 'toString').initial_count), [0, 1]);

for (const familyFilter of ['level_invariants', ['level_invariants', 'count_layer_invariants', 'per_level_object_universe']]) {
    const filtered = analyze(source, { familyFilter, includePsTagged: false });
    assert.deepEqual(filtered.facts.level_invariants, facts);
    assert.deepEqual(Object.keys(filtered.facts), [].concat(familyFilter));
}
const any = analyze(source, { arbitraryBoards: true });
assert.deepEqual(any.facts.level_invariants, []);
assert(!any.ps_tagged.levels[0].tags.quantity);
assert(!any.ps_tagged.objects.some(o => o.tags.quantity.at_least_one));
assert(!any.ps_tagged.properties.some(p => p.tags.quantity?.at_least_one));

const state = compileSemanticSource(source, { includeWinConditions: true }).state;
const model = buildBadges(report, {
    sourceText: source, nameLines: state.original_line_numbers,
    levelLines: state.levels.map(l => l.lineNumber),
});
const firstBadges = new Map(model.lines).get(lineOf('PG.'));
for (const label of ['count_bounds', 'quantity.exactly_one', 'unmatchable_on_level', 'constant_win_truth', 'vacuous_all']) {
    assert(firstBadges.some(b => b.t.startsWith(label)), label);
}
assert(firstBadges.some(b => b.d.includes('requires Flag')));
assert(firstBadges.some(b => b.d.includes('Loot ≥ 1')));
console.log('static_analysis_level_invariants_node: ok');
