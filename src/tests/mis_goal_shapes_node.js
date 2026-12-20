#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { workerFixture } = require('./mis_worker_fixture');
const { goalShapes } = require('../js/mis/mis_goal_shapes');

const sponge = workerFixture(fs.readFileSync(path.join(__dirname, 'solver_tests',
    'The sponge what lights up the seafloor.txt'), 'utf8'));
const cell = (dx, dy, name) => ({ dx, dy, objects: [name] });
assert.deepEqual(goalShapes(sponge.model, sponge.preparation.presetFacts.structure, sponge.preparation.goalPlan), [{
    cells: [cell(0, 0, 'Target'), cell(1, 0, 'Target'), cell(0, 1, 'Target'), cell(1, 1, 'Target')],
    covers: ['Crate_tl', 'Crate_tr', 'Crate_bl', 'Crate_br'],
}]);

// Repeated body parts, touching goal copies, IDs 31–33 across two words,
// a message and a room containing neither a strip nor a marker.
const filler = Array.from({ length: 29 }, (_, i) => 'Extra' + i);
const { model, core, preparation } = workerFixture(`title Strips
objects
Background
black

${filler.map(name => name + '\ngrey').join('\n\n')}

Player
white

Cyan
yellow

Tail
red

Star
green

legend
. = Background
P = Player
A = Cyan
B = Tail
S = Star
Strip = Cyan or Tail

sounds

collisionlayers
Background
${filler.join(', ')}
Player, Cyan, Tail
Star

rules
[ Strip ] -> [ right Strip ]

winconditions
all Star on Strip

levels
AABAABPSSSSSS

message second

SSSP.AAB

P.
`);
const { structure } = preparation.presetFacts;
const plan = preparation.goalPlan;
const [goal] = plan.goals;
const [body] = structure.shapes;
const [first, message, second, empty] = model.levels;
const [a, b] = goal.right.ids, [star] = goal.left.ids;
assert.deepEqual([a, b, star], [31, 32, 33]);
const expected = { cells: [0, 1, 2].map(x => cell(x, 0, 'Star')), covers: ['Cyan', 'Tail'] };
assert.deepEqual(goalShapes(model, structure, plan), [expected]);

// Both sides must tile every applicable room, with the same number of
// copies. Change a single room while keeping two valid examples elsewhere.
function rejectEdit(id, from, to) {
    const board = core.cloneBoard(second.board);
    for (const t of from) core.clearBit(board.cells, t, id, model.stride);
    for (const t of to) core.setBit(board.cells, t, id, model.stride);
    assert.deepEqual(goalShapes({ ...model, levels: [...model.levels, { board }] }, structure, plan), []);
}
rejectEdit(star, [2], [4]);       // Same count, broken marker footprint.
rejectEdit(b, [7], [4]);          // Same count, broken strip.
rejectEdit(star, [], [5, 6, 7]); // Two intact footprints for one strip.
rejectEdit(star, [0, 1, 2], []); // Only the strip remains.
assert.deepEqual(goalShapes({ ...model, levels: [first, message, empty] }, structure, plan), []);

for (const change of [
    { q: 0 }, { q: -1 }, { right: null }, { left: { ...goal.left, fixed: false } },
    { left: { ...goal.left, ids: [star, a] } }, { right: { ...goal.right, all: true } },
    { right: { ...goal.right, oneLayer: false } }, { right: { ...goal.right, ids: [a] } },
    { right: { ...goal.right, ids: [a, b, b] } },
]) {
    assert.deepEqual(goalShapes(model, structure, { ...plan, goals: [{ ...goal, ...change }] }), []);
}
const transport = plan.transport.slice();
transport[a] = { fixed: true };
assert.deepEqual(goalShapes(model, structure, { ...plan, transport }), []);
assert.deepEqual(goalShapes(model, structure, null), []);
assert.deepEqual(goalShapes(model, { shapes: [body, expected] }, plan), []);
assert.deepEqual(goalShapes(model, { shapes: [body, body] }, plan), []);
const objects = model.objects.slice();
objects[b] = { ...objects[b], display: 'CYAN' };
assert.deepEqual(goalShapes({ ...model, objects }, structure, plan), []);
console.log('MIS goal footprint tests passed');
