#!/usr/bin/env node
'use strict';

// Use the worker's actual goal plan, but test every verdict against the
// original game's unprojected BFS, without the generation feasibility gate.
const assert = require('node:assert/strict');
const { workerFixture } = require('./mis_worker_fixture');

function worker(source) {
    const { model, preparation, core, check } = workerFixture(source);
    preparation.activateOriginal();
    const line = source.split('\n').indexOf('winconditions') + 2;
    return { model, core, plan: preparation.goalPlan, check, line, board: model.levels[0].board };
}

const split = 'right [ Crystal | no Mineral ] -> [ Shard | Shard ]';
const fuse = 'right [ Shard | Shard ] -> [ Crystal | ]';
function game(rule, goal, map) {
    return `title Material accounting

objects
Background
black

Player
white

Crystal
blue

Shard
red

Target
green

legend
. = Background
P = Player
C = Crystal
S = Shard
T = Target
X = Target and Crystal
Y = Target and Shard
Mineral = Crystal or Shard

sounds

collisionlayers
Background
Player
Crystal, Shard
Target

rules
${rule}

winconditions
${goal}

levels
${map}
`;
}

function edit(w, tile, name, present) {
    const board = w.core.cloneBoard(w.board);
    const id = w.model.objects.find(object => object.display === name).id;
    if (present) w.core.placeObject(w.model, board.cells, tile, id);
    else w.core.clearBit(board.cells, tile, id, w.model.stride);
    return board;
}

function verify(w, board, expected) {
    const { model, plan, core, check, line } = w;
    const original = core.cloneBoard(board);
    const verdict = check(model, plan, board);
    assert(core.boardsEqual(board, original), 'feasibility must leave the edited board intact');
    const result = core.solve(model, original, { strategy: 'bfs', timeMs: -1, maxExpanded: 1000 });
    if (typeof expected === 'number') {
        assert.equal(result.status, 'solved');
        assert.equal(result.solution.length, expected);
        assert.equal(verdict, null, 'a real solution must pass the necessary condition');
    } else {
        assert.equal(result.status, 'unsolvable', 'a search cutoff cannot verify rejection');
        assert.equal(verdict?.kind, expected.kind);
        assert.equal(verdict.line, line);
        assert.match(verdict.message, new RegExp('Line ' + line + '\\b'));
        for (const fragment of expected.explanation) assert.match(verdict.message, fragment);
    }
}

// A single crystal can split and cover both targets. Replacing it by a
// shard leaves only one unit of material, and removing it leaves zero.
const cover = worker(game(split, 'all Target on Shard', 'PXT'));
verify(cover, cover.board, 1);
for (const [seed, amount] of [[edit(cover, 1, 'Shard', true), 1], [edit(cover, 1, 'Crystal', false), 0]]) {
    verify(cover, seed, {
        kind: 'weighted',
        explanation: [/At least 2 Target tiles/, new RegExp('Shard.*at most ' + amount),
            new RegExp('2×Crystal \\+ Shard stays at ' + amount)],
    });
}
verify(cover, cover.board, 1);

// The reverse transformation needs two units to make even one crystal.
const merge = worker(game(fuse, 'some Crystal', 'PSS'));
verify(merge, merge.board, 1);
verify(merge, edit(merge, 2, 'Shard', false), {
    kind: 'weighted', explanation: [/needs Crystal/, /2×Crystal \+ Shard stays at 1/],
});

// A conserved residue bounds how little can remain. Zero does not bound
// how much can be made, nor does it mean the goal has already been met.
const erasePair = 'right [ Shard | Shard ] -> [ | ]';
const parity = worker(game(erasePair, 'no Shard', 'PSSS'));
verify(parity, parity.board, { kind: 'modular', explanation: [/none may remain/, /Shard mod 2 stays at 1/] });
verify(parity, edit(parity, 3, 'Shard', false), 1);
const makeShards = worker(game(split, 'some Shard', 'PC.'));
assert(makeShards.plan.totals.some(sum => sum.modulus === 2));
verify(makeShards, makeShards.board, 1);
const brokenParity = worker(game(erasePair + '\n[ Shard ] -> [ ]', 'no Shard', 'PSSS'));
verify(brokenParity, brokenParity.board, 1);

// With all mineral types on one layer, four units need two distinct
// tiles. When the types can coexist, three units can share one target.
const crowded = worker(game(split, 'all Mineral on Target', 'PC.X'));
verify(crowded, crowded.board, {
    kind: 'weighted', explanation: [/At least 2 Crystal or Shard tiles/, /at most 1/, /2×Crystal \+ Shard stays at 4/],
});
const stacked = worker(game('right [ Crystal no Shard | no Shard ] -> [ Shard | Shard ]',
    'all Mineral on Target', 'PZ')
    .replace('\nCrystal, Shard\n', '\nCrystal\nShard\n')
    .replace('X =', 'Z = Target and Crystal and Shard\nX ='));
assert(stacked.plan.totals.some(sum => !sum.modulus));
verify(stacked, stacked.board, 0);

// A sum cannot lower-bound a subset of its terms, upper-bound a union
// with an uncounted alternative, or require any resources for vacuous ALL.
const noCrystal = worker(game(split, 'no Crystal', 'PC.'));
verify(noCrystal, noCrystal.board, 1);
const alternative = worker(game(split, 'all Target on Resource', 'PT')
    .replace('Mineral =', 'Resource = Player or Shard\nMineral ='));
verify(alternative, alternative.board, 1);
const vacuous = worker(game(split, 'all Target on Shard', 'P..'));
verify(vacuous, vacuous.board, 0);
const bypass = worker(game(split + '\nlate [ Player ] -> win', 'all Target on Shard', 'PTT'));
assert.equal(bypass.plan, null);
verify(bypass, bypass.board, 1);

console.log('mis_feasibility_weighted_node: ok');
