#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { loadPuzzleScript } = require('./js_oracle/lib/puzzlescript_node_env');
loadPuzzleScript();

// Compare every contiguous range and every tuple with the old enumeration.
// Entries can be tile indices or complete one- and two-ellipsis matches.
const lists = [
    [], [[3, 8]], [[1, 2, 4], [[5, 1], [6, 2]]], [],
    [[[7, 0, 2], [9, 2, 1]], [3, 8], [5, 6, 7]], [[9]]
];
const expected = lists.flatMap((rows, i) => rows.length ?
    generateTuples(rows).map(tuple => [i, tuple]) : []);
const scratch = [];
let applied, queued;
const group = lists.map((rows, i) => ({
    direction: 4,
    findMatches() {
        // Simulate matchers sharing both the row list and the row buffers.
        for (let j = 0; j < rows.length; j++) {
            const row = scratch[j] || (scratch[j] = []);
            row.length = 0;
            row.push(...rows[j]);
        }
        scratch.length = rows.length;
        return scratch;
    },
    applyAt(board, tuple, check, delta) {
        assert.equal(check, false);
        assert.equal(delta, -board.height);
        assert.equal(applied, undefined);
        applied = [i, tuple];
        return i % 2 === 0;
    },
    queueCommands() {
        assert.equal(queued, undefined);
        queued = i;
    }
}));

function checkDraw(draw) {
    applied = queued = undefined;
    let draws = 0;
    const board = { height: 7, randomGen: new RNG(() => { draws++; return draw; }) };
    const selected = expected[Math.floor(draw * expected.length)];
    assert.equal(applyRandomRuleGroup(board, group), selected[0] % 2 === 0);
    assert.deepEqual(applied, selected);
    assert.equal(queued, selected[0]);
    assert.equal(draws, 1);
}
for (let i = 0; i < expected.length; i++) checkDraw((i + 0.5) / expected.length);
checkDraw(0);
checkDraw(1 - Number.EPSILON);
const empty = { randomGen: new RNG(() => assert.fail('no draws without matches')) };
assert.equal(applyRandomRuleGroup(empty, [group[0], group[3]]), false);
assert.throws(() => applyRandomRuleGroup({ randomGen: new RNG(() => 1) }, group), TypeError);

// Accessing even one unselected row entry would mean we expanded the product.
const row = new Proxy({ length: 65536, 65535: 42 }, {
    get(target, key) {
        assert.ok(key in target);
        return target[key];
    }
});
const largeRule = {
    direction: 8,
    findMatches: () => [row, row],
    applyAt(board, tuple) { assert.deepEqual(tuple, [42, 42]); return true; },
    queueCommands() {}
};
assert.ok(applyRandomRuleGroup({ height: 1, randomGen: new RNG(() => 1 - 2 ** -32) }, [largeRule]));
assert.throws(() => applyRandomRuleGroup(empty, [
    { ...largeRule, findMatches: () => [row, row, row, row] }
]), RangeError);

function makeGame(split) {
    // Choice candidates land on either side of the first word boundary.
    const extra = Array.from({length: 29}, (_, i) => 'Extra' + i);
    return `title Random choice

objects

Background
black

${extra.map(name => name + '\nblack').join('\n\n')}

Old
gray

Red
red

Blue
blue

Player
white

legend

. = Background
P = Player and Old
Color = Red or Blue

sounds

collisionlayers

Background
${extra.join(', ')}
${split ? 'Old, Red\nBlue' : 'Old\nRed, Blue'}
Player

rules

random [ Player ] -> [ Player random Color ]

winconditions

levels

P`;
}

// The same ID mask can clear different layers in different compilations.
// Sampling advances one draw for the only tuple and one for the RHS choice.
let firstRule;
for (const split of [true, false]) {
    compile(['loadLevel', 0], makeGame(split), 'boundaries');
    assert.equal(errorCount, 0);
    assert.equal(state.objects.red.id, 31);
    assert.equal(state.objects.blue.id, 32);
    for (const draw of [0, 0.499, 0.5, 0.999]) {
        loadLevelFromState(state, 0, 'boundaries');
        let draws = 0;
        RandomGen = new RNG(() => ++draws === 1 ? 0 : draw);
        assert.ok(processInput(4));
        assert.equal(draws, 2);
        const tile = level.getCell(0);
        assert.equal(tile.get(31), draw < 0.5);
        assert.equal(tile.get(32), draw >= 0.5);
        assert.equal(tile.get(state.objects.old.id), !split || draw >= 0.5);
    }
    const rule = state.rules[0][0];
    if (firstRule) {
        assert.notEqual(rule, firstRule);
        assert.equal(rule.patterns[0][0].replace, firstRule.patterns[0][0].replace,
            'the two rules must exercise the same cached replacement function');
    }
    firstRule = rule;
}
console.log('engine_random_choices_node passed');
