#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const C = require('../js/mis/mis_core');
const { createStructurePolicy } = require('../js/mis/mis_structures');
const { guidedPrograms } = require('../js/mis/mis_guided');
const { checkFeasibility } = require('../js/mis/mis_feasibility');

// Use real MISCore operations and sparse IDs across both 32-bit boundaries.
const model = {
    stride: 3, objectCount: 67, objects: [], layerMasks: [],
    backgroundId: 0, backgroundLayer: 0, playerIds: [2],
};
for (const [id, display, layer] of [
    [0, 'Floor', 0], [1, 'Sand', 0], [2, 'Player', 1], [3, 'Target', 2],
    [4, 'Wall', 3], [31, 'Head', 3], [32, 'Tail', 3], [63, 'Paint', 4],
    [64, 'Body', 3], [65, 'Dot', 5], [66, 'Gem', 5],
]) {
    model.objects[id] = { id, display, layer, name: display.toLowerCase() };
    model.layerMasks[layer] ??= new Int32Array(model.stride);
    C.setBit(model.layerMasks[layer], 0, id, model.stride);
}
function board(w, h, ...tiles) {
    const b = { w, h, cells: new Int32Array(w * h * model.stride) };
    for (let tile = 0; tile < w * h; tile++) {
        C.placeObject(model, b.cells, tile, model.backgroundId);
        for (const id of tiles[tile] || []) C.placeObject(model, b.cells, tile, id);
    }
    return b;
}
const cell = (dx, dy, ...objects) => ({ dx, dy, objects });
const pair = { cells: [cell(0, 0, 'Head'), cell(1, 0, 'Tail')] };
const domino = { cells: [cell(0, 0, 'Body'), cell(1, 0, 'Body')] };
const term = (object, coefficient) => ({ object, coefficient });
const weighted = { terms: [term('Head', 2), term('Tail', 1)] };
const make = (seed, shapes, sums = [], locks) => createStructurePolicy(model, seed, { shapes, sums }, locks);

// Only exact, nonempty seed tilings and sums with a present term apply.
assert.equal(make(board(3, 1), [pair], [weighted]), null);
assert.equal(make(board(3, 1, [31], [], [32]), [pair]), null);
assert.equal(make(board(3, 1, [31], [32], [32]), [pair]), null);
assert.equal(make(board(1, 1, [31]), [{ cells: [cell(0, 0, 'Unknown')] }]), null);
assert.equal(make(board(1, 1), [{ cells: [cell(0, 0, 'Floor')] }]), null);
assert.equal(make(board(2, 1, [31], [32]), [], [{ terms: [term('Head', 1), term('Missing', 1)] }]), null);
{
    const seed = board(6, 1, [31], [32], [], [31], [32]);
    const policy = make(seed, [pair, domino], [weighted]);
    assert.equal(policy.shapeCount, 1);
    assert.equal(policy.sumCount, 1);
    assert.ok(policy.accepts(seed));
    assert.ok(policy.accepts(board(6, 1, [], [31], [32], [], [31], [32])));
    assert.ok(!policy.accepts(board(6, 1, [31], [32])));
    assert.ok(!policy.accepts(board(6, 1, [31], [32], [31], [32], [31], [32])));
    assert.ok(!policy.accepts(board(6, 1, [31], [32], [], [31], [], [32])));
    assert.ok(!policy.accepts(board(3, 2, [31], [32], [], [31], [32])));
    assert.ok(!policy.accepts({ ...seed, cells: seed.cells.subarray(1) }));
}

// Different layers can share a tile within a copy, but not between copies.
// The counts and each Head's offset to its Paint still match after overlap.
{
    const layered = { cells: [cell(0, 0, 'Head', 'Dot'), cell(1, 0, 'Paint')] };
    const seed = board(4, 1, [31, 65], [63], [31, 65], [63]);
    const overlap = board(4, 1, [31, 65], [31, 65, 63], [63]);
    const policy = make(seed, [layered]);
    assert.ok(policy.accepts(seed));
    assert.ok(!policy.accepts(overlap));
    assert.equal(make(overlap, [layered]), null);
    assert.equal(policy.move(seed, () => 0), null);
    assert.ok(policy.accepts(seed));

    // Both anchors remain clear, but the two arms cross at (1, 1).
    const corner = { cells: [cell(0, 0, 'Head'), cell(0, 1, 'Dot'), cell(1, 0, 'Paint')] };
    const corners = make(board(4, 3, [31], [65], [], [63], [], [], [31], [65], [], [63]), [corner]);
    assert.ok(!corners.accepts(board(4, 3, [], [31], [65], [31], [63, 65], [], [63])));
}

// Two translated masks cannot share the middle Paint while leaving
// another Paint orphaned.
{
    const badges = { cells: [cell(0, 0, 'Head', 'Paint'), cell(1, 0, 'Paint')] };
    const seed = board(5, 1, [31, 63], [63], [31, 63], [63]);
    const policy = make(seed, [badges]);
    assert.ok(policy.accepts(seed));
    assert.ok(!policy.accepts(board(5, 1, [31, 63], [31, 63], [63], [], [63])));
    assert.ok(!policy.accepts(board(5, 1, [31, 63], [63], [31, 63], [63], [63])));
    assert.ok(!policy.accepts(board(5, 1, [31, 63], [63], [31], [63], [63])));
    assert.ok(make(board(4, 1, [64], [64], [64], [64]), [domino]));
    assert.equal(make(board(5, 1, [64], [64], [64], [], [64]), [domino]), null);
}

// Independently enumerate every pair of disjoint horizontal dominoes on
// a 4x3 board, then compare against all 4096 possible occupancy masks.
{
    const singles = [];
    for (let i = 0; i < 9; i++) singles.push((1 << i) | (1 << (i + 3)));
    const valid = new Set();
    for (const a of singles) for (const b of singles) if (!(a & b)) valid.add(a | b);
    const fromMask = mask => board(4, 3, ...Array.from({ length: 12 }, (_, i) => mask & (1 << i) ? [64] : []));
    const policy = make(fromMask(singles[0] | singles[1]), [domino]);
    for (let mask = 0; mask < 4096; mask++) assert.equal(policy.accepts(fromMask(mask)), valid.has(mask));
}
{
    const full = board(64, 64);
    for (let tile = 0; tile < 4096; tile++) C.setBit(full.cells, tile, 64, model.stride);
    const policy = make(full, [domino]);
    assert.ok(policy.accepts(full));
    assert.equal(policy.move(full, C.makeRng(17)), null);
}

// An intact one-step shift needs to reuse a source tile. Preserve background
// variants and goal overlays on the original tiles, including in wide masks.
{
    const painted = { cells: [cell(-1, 0, 'HEAD', 'Paint'), cell(0, 0, 'tail')] };
    const seed = board(3, 1, [31, 63, 1, 3], [32, 65], [3]);
    const original = C.cloneBoard(seed);
    const policy = make(seed, [painted], [weighted], new Uint8Array());
    const next = policy.move(seed, C.makeRng(7));
    assert.deepEqual(next, board(3, 1, [1, 3], [31, 63, 65], [32, 3]));
    assert.deepEqual(seed, original);
    assert.ok(policy.accepts(next));
    assert.deepEqual(policy.move(next, C.makeRng(7)), seed);
    assert.deepEqual(policy.move(seed, C.makeRng(7)), next);
    for (const index of [0, 1, 2]) {
        const locks = new Uint8Array(3);
        locks[index] = 1;
        const locked = make(seed, [painted], [], locks);
        assert.equal(locked.move(seed, C.makeRng(7)), null);
        assert.ok(!locked.accepts(next));
    }
}
{
    const seed = board(3, 1, [64], [64]);
    assert.deepEqual(make(seed, [domino]).move(seed, () => 0), board(3, 1, [], [64], [64]));
    const vertical = { cells: [cell(0, 0, 'Head'), cell(0, 1, 'Tail')] };
    // Consecutive tile indices at a column boundary are not adjacent.
    assert.equal(make(board(2, 2, [], [31], [32]), [vertical]), null);
    const tall = board(2, 2, [31], [32], [], []);
    assert.deepEqual(make(tall, [vertical]).move(tall, () => 0), board(2, 2, [], [], [31], [32]));
}

// Even when a one-cell shift is available, a single piece can explore
// every nearby translation. Two generators sharing a job have independent
// cursors, and alternating them doesn't perturb either seeded sequence.
{
    const seed = board(8, 1, [31], [32]);
    const policy = make(seed, [pair]);
    const a = C.makeRng(31), b = C.makeRng(31), visited = new Set();
    for (let i = 0; i < 6; i++) {
        const next = policy.move(seed, a, true);
        assert(policy.accepts(next));
        assert.deepEqual(next, policy.move(seed, b, true));
        visited.add(C.cellsKey(next.cells));
    }
    assert.equal(visited.size, 6);
    assert.equal(policy.move(seed, a, true), null);
    assert(policy.move(seed, a), 'ordinary sampling can draw another batch');
}

// Two bodies, two goals, one initially covered. Move an entire occupied
// goal onto the other body, leaving both bodies where they started.
{
    const goal = { cells: [cell(0, 0, 'Target'), cell(1, 0, 'Target')], covers: ['Head', 'Tail'] };
    const seed = board(10, 1, [31, 3], [32, 3], [4], [], [31], [32], [], [], [3], [3]);
    const swapped = board(10, 1, [31], [32], [4], [], [31, 3], [32, 3], [], [], [3], [3]);
    const hints = { shapes: [pair], goals: [goal] };
    const policy = createStructurePolicy(model, seed, hints);
    assert.equal(policy.goalCount, 1);
    assert(policy.accepts(swapped));
    const rng = C.makeRng(7);
    const samples = [];
    for (let i = 0; i < 32; i++) {
        const next = policy.move(seed, rng, true);
        if (!next) break;
        assert(policy.accepts(next));
        assert(!C.hasBit(next.cells, 2, 3, model.stride), 'never put a goal under a wall');
        samples.push(next);
    }
    assert(samples.slice(0, 2).some(b => C.boardsEqual(b, swapped)));
    const split = C.cloneBoard(seed);
    C.clearBit(split.cells, 8, 3, model.stride);
    C.setBit(split.cells, 7, 3, model.stride);
    assert(!policy.accepts(split));
    const rebound = createStructurePolicy(model, split, hints);
    assert.equal(rebound.goalCount, 0);
    assert.equal(rebound.shapeCount, 1);
    assert(rebound.accepts(split));
    const locked = createStructurePolicy(model, seed, hints, [0, 1]);
    assert(!locked.accepts(swapped));
    for (let i = 0; i < 32; i++) {
        const next = locked.move(seed, rng);
        if (next) assert(C.hasBit(next.cells, 0, 3, model.stride) && C.hasBit(next.cells, 1, 3, model.stride));
    }
}

// Candidate and move checks both respect collisions, locks and the seed's
// observed player overlaps. Never delete an unrelated occupant to make room.
for (const blocker of [4, 2, 64]) {
    const seed = board(3, 1, [31], [32], [blocker]);
    const policy = make(seed, [pair]);
    assert.equal(policy.move(seed, () => 0), null);
    const collided = board(3, 1, [], [31], [32]);
    C.setBit(collided.cells, 2, blocker, model.stride);
    assert.ok(!policy.accepts(collided));
    assert.equal(policy.move(collided, () => 0), null);
}
{
    const seed = board(3, 1, [31, 2], [32, 2]);
    assert.deepEqual(make(seed, [pair]).move(seed, () => 0), board(3, 1, [2], [31, 2], [32]));
}
{
    const seed = board(4, 1, [31], [32], [], [3]);
    const policy = make(seed, [pair], [], [0, 0, 0, 1]);
    assert.ok(!policy.accepts(board(4, 1, [31], [32])));
    assert.deepEqual(policy.move(seed, () => 0), board(4, 1, [], [31], [32], [3]));
}

// A multi-cell player can cross most layer boundaries legally, but the
// guided sampler should only repeat overlaps observed for that part.
{
    const playerModel = { ...model, playerIds: [31, 32] };
    const seed = board(3, 1, [31, 63], [32], [65]);
    const policy = createStructurePolicy(playerModel, seed, { shapes: [pair] });
    assert.equal(policy.move(seed, () => 0), null, 'Tail cannot move onto a new Dot');
    assert(!policy.accepts(board(3, 1, [31], [32, 63], [65])), 'Paint is known only on Head');
    assert(policy.accepts(board(3, 1, [], [31, 63], [32, 1])), 'any background variant is fine');
}

// Comparisons use this board's totals, including terms absent from the seed,
// and normalized residues for negative coefficients.
{
    const seed = board(3, 1, [31]);
    const policy = make(seed, [], [weighted]);
    assert.equal(policy.shapeCount, 0);
    assert.equal(policy.sumCount, 1);
    assert.equal(policy.move(seed, () => 0), null);
    assert.ok(policy.accepts(board(3, 1, [32], [32])));
    assert.ok(!policy.accepts(board(3, 1, [32])));
    assert.ok(!policy.accepts(board(3, 1, [31], [32])));
    const mod = make(board(3, 1, [32]), [], [
        { terms: [term('Head', 1), term('Tail', -1)], modulus: 3 },
    ]);
    assert.ok(mod.accepts(board(3, 1, [31], [31])));
    assert.ok(!mod.accepts(board(3, 1, [31])));
}

// The decorated column separates a room from its padding. It need not
// block a horizontal-only mover in the rules. A generic regional repair
// could therefore teleport a goal into the padding after a valid room edit.
{
    const m = { ...model, playerIds: [31, 32], layerCount: 6 };
    const seed = board(7, 3);
    for (const [x, id] of [31, 32, 64, 3].entries()) C.setBit(seed.cells, x * 3 + 1, id, m.stride);
    for (let t = 12; t < 15; t++) C.setBit(seed.cells, t, 65, m.stride);
    const structure = { shapes: [pair], room: { marker: 'target', mover: 'body', blockers: [] } };
    const side = (id, fixed) => ({ ids: [id], fixed, conserved: true, oneLayer: true,
        expressions: [], label: m.objects[id].name });
    const plan = { totals: [], goals: [{ line: 7, q: 1, left: side(3, true), right: side(64, false) }],
        transport: { 64: { fixed: false, row: true, adjacent: true, barriers: [] }, 3: { fixed: true, barriers: [] } } };
    const [{ program }] = guidedPrograms(C, m, seed, null, structure, [], plan);
    const rng = C.makeRng(1);
    let changed = 0;
    for (let i = 0; i < 60; i++) {
        const next = C.runTransform(m, program, seed, null, rng);
        assert.deepEqual(next.cells.slice(12 * m.stride), seed.cells.slice(12 * m.stride));
        assert.equal(checkFeasibility(m, plan, next), null);
        if (!C.boardsEqual(next, seed)) changed++;
    }
    assert(changed > 0);
}

console.log('mis_structures_node: ok');
