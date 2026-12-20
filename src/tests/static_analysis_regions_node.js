#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { analyzeSource } = require('./ps_static_analysis');
const { loadPuzzleScript } = require('./js_oracle/lib/puzzlescript_node_env');
const { ensureRuleProbeState } = require('./lib/static_analysis_intra_turn_oracle');

const board = 'PT#T\n..#.\nT.#.';
const push = 'right [ > Player | Token ] -> [ > Player | > Token ]';
function sourceFor(rules, levels = board, layers = 'Player, Token, Fence') {
    return `title Regional counts
objects

Background
black

Player
white

Token
yellow

Fence
red

legend
. = Background
P = Player
T = Token
# = Fence
Piece = Player or Token

sounds

collisionlayers
Background
${layers}

rules
${rules}

winconditions

levels
${levels}
`;
}

function facts(source, arbitraryBoards = false) {
    const report = analyzeSource(source, { familyFilter: 'regional_count_invariants', arbitraryBoards });
    assert.equal(report.status, 'ok', JSON.stringify(report.errors));
    const records = report.facts.regional_count_invariants;
    for (const record of records) {
        assert.equal(record.status, 'proved');
        assert.equal(record.family, 'regional_count_invariants');
    }
    return records;
}

function kinds(source, name = 'Token') {
    return facts(source).filter(f => f.subjects.objects.includes(name)).map(f => f.value.invariant).sort();
}

const row = 'row_count_preserved', column = 'column_count_preserved', component = 'component_count_preserved';
const multiple = sourceFor(push, board + '\n\nmessage hello\n\nP.T.\n....');
const records = facts(multiple);
const token = records.filter(f => f.subjects.objects[0] === 'Token');
const rows = token.find(f => f.value.invariant === row);
assert.deepEqual(rows.value.levels, [{ level_index: 0, counts: [2, 0, 1] }, { level_index: 2, counts: [1, 0] }]);
const regions = token.find(f => f.value.invariant === component);
assert.deepEqual(regions.subjects, { objects: ['Token'], layers: [1], levels: [0] });
assert.deepEqual(regions.value.levels, [{ level_index: 0, counts: [2, 1] }]);
assert.equal(regions.value.component_count, 2);
assert.deepEqual(regions.value.component_by_cell, [0, 0, 0, 0, 0, 0, -1, -1, -1, 1, 1, 1]);
assert.deepEqual(regions.value.barriers, ['Fence']);
assert.deepEqual(kinds(multiple, 'Player'), [component], 'input permits movement on both axes');
const playerProperty = sourceFor('[ Token ] -> [ right Token ]').replaceAll('Player', 'Hero')
    .replace('Piece =', 'Player = Hero or Token\nPiece =');
assert.deepEqual(kinds(playerProperty), [component], 'a player property member can also receive input');
assert.deepEqual(kinds(multiple, 'Fence'), [], 'static objects need no regional label');
assert.deepEqual(facts(multiple, true).map(f => f.value), [{ invariant: row, levels: [] }]);

const fall = sourceFor('[ Token ] -> [ down Token ]');
assert.deepEqual(kinds(fall), [column, component]);
assert.deepEqual(facts(fall).find(f => f.value.invariant === column).value.levels,
    [{ level_index: 0, counts: [1, 1, 0, 1] }]);
assert.deepEqual(kinds(sourceFor('[ Token ] -> [ randomdir Token ]')), [component]);
assert.deepEqual(kinds(sourceFor(push, board, 'Player, Token\nFence')), [row], 'another layer is permeable');
assert.deepEqual(kinds(sourceFor(push + '\n[ Fence ] -> [ ]')), [row], 'erasable barrier');
assert.deepEqual(kinds(sourceFor(push + '\n[ Fence ] -> [ up Fence ]')), [row], 'movable barrier');
assert.deepEqual(kinds(sourceFor(push, 'PT..\n..#.\nT...')), [row], 'a path around the barrier is enough');
assert.deepEqual(kinds(sourceFor(push, 'T#\n#P')), [component, row], 'diagonal cells are disconnected');

const horizontal = 'right [ Token | no Piece no Fence ] -> [ | stationary Token ]';
assert.deepEqual(kinds(sourceFor(horizontal)), [component, row]);
assert.deepEqual(kinds(sourceFor(horizontal.replace('right', 'down'))), [column, component]);
assert.deepEqual(kinds(sourceFor('[ Token ] [ no Piece no Fence ] -> [ ] [ stationary Token ]')), [],
    'independent patterns can teleport between arbitrary cells');
for (const gap of ['', '...']) {
    const leap = `right [ Token | ${gap} | no Piece no Fence ] -> [ | ${gap} | stationary Token ]`;
    assert.deepEqual(kinds(sourceFor(leap)), [row], 'a gap can cross a barrier');
}
for (const overwrite of ['[ Background ] -> [ Background Fence ]', '[ Background ] -> [ Background no Token ]',
    '[ Fence ] -> [ random Piece ]', '[ Player ] -> [ Token ]']) {
    assert.deepEqual(kinds(sourceFor(push + '\n' + overwrite)), [], overwrite);
}

loadPuzzleScript({ messageSink: [] });
unitTesting = false;
lazyFunctionGeneration = false;
function compileRules(source, seed = 1) {
    compile(['loadLevel', 0], source, seed);
    assert.equal(errorCount, 0, errorStrings.join('\n'));
    ensureRuleProbeState(level);
    state.calculateRowColMasks(level);
    return state.rules.map(group => group[0]);
}

// A direct replacement can jump a wall, even though engine movement cannot.
const leap = sourceFor('right [ Token | | no Piece no Fence ] -> [ | | stationary Token ]', 'T#.P');
assert.deepEqual(kinds(leap), [row]);
const [jump] = compileRules(leap);
assert(jump.tryApply(level));
assert(level.getCell(2).get(state.objects.token.id));

// The same direct horizontal shift either inherits Down from the player or
// explicitly clears it. Confirm the difference on a real stable turn.
for (const [output, expectedCell, expectedKinds] of [['Token', 3, []], ['stationary Token', 2, [row]]]) {
    const source = sourceFor(`right [ Token | Player ] -> [ | ${output} ]`, 'TP.\n...');
    assert.deepEqual(kinds(source), expectedKinds);
    compileRules(source);
    assert(processInput(2));
    assert(level.getCell(expectedCell).get(state.objects.token.id));
}

// An autonomous random direction can also reach the sink via its sibling,
// even on a layer that receives no player input.
const inherited = sourceFor(`[ Fence ] -> [ randomdir Fence ]
right [ Token | Fence ] -> [ | Token ]
[ vertical Token ] -> win`, 'T#P\n...', 'Player\nToken, Fence');
assert.deepEqual(kinds(inherited), []);
assert.deepEqual(kinds(inherited.replace('[ | Token ]', '[ | stationary Token ]')), [row]);
const [randomize, transfer, vertical] = compileRules(inherited);
assert(randomize.tryApply(level));
assert(transfer.tryApply(level));
assert.deepEqual(vertical.findMatches(level), [[2]], 'a vertical bit reaches Token through the layer');

// A mover can pick up a second direction from an empty destination during
// resolution. A bare negative leaves the player's Down behind, as can a
// property movement assigned after an overlapping row vacates the slot.
for (const [remove, leavesMovement] of [
    ['[ ] -> [ no Player ]', true],
    ['[ ] -> [ no Duo ]', true],
    ['[ Player ] [ Duo ] -> [ ] [ down Duo ]', true],
    ['[ Player ] -> [ ]', false],
]) {
    const source = sourceFor(remove + '\n[ Token ] -> [ right Token ]', 'TP.\n...')
        .replace('Piece =', 'Duo = Player or Fence\nPiece =');
    assert.deepEqual(kinds(source), leavesMovement ? [] : [row], remove);
    compileRules(source);
    assert(processInput(2));
    assert(level.getCell(leavesMovement ? 3 : 2).get(state.objects.token.id), remove);
}

console.log('static_analysis_regions_node: ok');
