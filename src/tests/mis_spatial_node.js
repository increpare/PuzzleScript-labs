#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { spatialDeficit } = require('../js/mis/mis_spatial');

const board = { w: 3, h: 2 };
const supply = (tiles, options) => ({
    tiles, row: false, column: false, fixed: false, adjacent: false, barriers: [], ...options,
});

// Each target is individually reachable and there are three units for
// three targets. Two targets compete for the same unit, and two units
// compete for the same target in the reverse direction.
const crowded = [supply([0], { row: true }), supply([4, 5], { column: true })];
assert.deepEqual(spatialDeficit(board, crowded, [0, 2, 5]), { need: 2, available: 1, example: 0 });
assert.deepEqual(spatialDeficit(board, crowded, [0, 2, 5], true), { need: 2, available: 1, example: 4 });

// Greedy allocation takes the flexible choice first. Matching has to undo
// that choice, in the second example moving two units at once.
for (const reverse of [false, true]) {
    assert.equal(spatialDeficit(board, [
        supply([2], { row: true }), supply([1], { column: true }),
    ], [0, 2], reverse), null);
    assert.equal(spatialDeficit({ w: 4, h: 3 }, [
        supply([0, 1]), supply([3, 6], { row: true }),
    ], [0, 6, 4, 8], reverse), null);
}
assert.equal(spatialDeficit(board, [supply([1, 3])], [2]), null);
assert.deepEqual(spatialDeficit(board, [supply([1, 3])], [2], true),
    { need: 2, available: 1, example: 1 });
assert.deepEqual(spatialDeficit(board, [], [2, 4]), { need: 2, available: 0, example: 2 });
assert.equal(spatialDeficit(board, [], [2, 4], true), null);
assert.deepEqual(spatialDeficit(board, [supply([4], { fixed: true })], [], true),
    { need: 1, available: 0, example: 4 });
for (const restriction of [{ fixed: true }, { row: true, column: true }, { barriers: [3] }]) {
    assert.deepEqual(spatialDeficit(board, [supply([1], restriction)], [3]),
        { need: 1, available: 0, example: 3 });
}

// Reusing the same objects between candidate boards must not cache reachability.
const sliding = supply([0], { adjacent: true, barriers: [2, 3] });
assert.deepEqual(spatialDeficit(board, [sliding], [4]), { need: 1, available: 0, example: 4 });
sliding.barriers.pop();
assert.equal(spatialDeficit(board, [sliding], [4]), null);
// The open detour through the second row is only useful to a unit
// allowed to leave the first row. A direct jump can skip the wall.
assert.deepEqual(spatialDeficit(board, [{ ...sliding, row: true }], [4]), { need: 1, available: 0, example: 4 });
assert.equal(spatialDeficit(board, [{ ...sliding, row: true, adjacent: false }], [4]), null);
sliding.barriers.push(3);
assert.equal(spatialDeficit(board, [sliding, supply([5], { adjacent: true })], [4]), null);
assert.deepEqual(spatialDeficit(board, [sliding], [4], true), { need: 1, available: 0, example: 0 });
// No diagonal connection or wrap from the last row to the next column.
assert.deepEqual(spatialDeficit({ w: 2, h: 2 }, [
    supply([1], { adjacent: true, barriers: [0, 3] }),
], [2]), { need: 1, available: 0, example: 2 });

// Giant boards without barriers need no grid allocation. Refuse an
// oversized flood fill or malformed input rather than reporting a shortage.
const huge = { w: 1000000, h: 1000000 };
assert.deepEqual(spatialDeficit(huge, [supply([0], { adjacent: true, row: true })], [1]),
    { need: 1, available: 0, example: 1 });
assert.equal(spatialDeficit(huge, [supply([0], { adjacent: true, barriers: [1] })], [1]), null);
assert.equal(spatialDeficit(board, [supply([0])], [1, 1]), null);
assert.equal(spatialDeficit(board, [supply([6])], [1]), null);

// Independent small-board oracle. Expand every unit and walk the grid
// using Manhattan distance between coordinates, without component labels.
function reaches({ w, h }, unit, target) {
    const { tile, row, column, fixed, adjacent, barriers } = unit;
    const x = t => Math.floor(t / h);
    const y = t => t % h;
    if (barriers.includes(target) || (fixed && tile !== target) ||
        (row && y(tile) !== y(target)) || (column && x(tile) !== x(target))) return false;
    if (!adjacent) return true;
    const seen = new Set([tile]);
    for (const here of seen) {
        for (let t = 0; t < w * h; t++) {
            if ((row && y(t) !== y(tile)) || (column && x(t) !== x(tile))) continue;
            if (Math.abs(x(here) - x(t)) + Math.abs(y(here) - y(t)) === 1 && !barriers.includes(t)) seen.add(t);
        }
    }
    return seen.has(target);
}

function verify(grid, sources, targets, reverse) {
    const units = sources.flatMap(group => group.tiles.map(tile => ({ ...group, tile })));
    const left = reverse ? units.map(unit => unit.tile) : targets;
    const right = reverse ? targets : units;
    const choices = left.map((_, i) => right.flatMap((_, j) =>
        reaches(grid, units[reverse ? i : j], targets[reverse ? j : i]) ? [j] : []));
    function assign(i, used) {
        if (i === left.length) return true;
        return choices[i].some(j => !(used & (1 << j)) && assign(i + 1, used | (1 << j)));
    }
    const witness = spatialDeficit(grid, sources, targets, reverse);
    assert.equal(witness === null, assign(0, 0), JSON.stringify({ grid, sources, targets, reverse, witness }));
    if (!witness) return;
    assert.ok(witness.need > witness.available);
    // Verify that the exact numbers AND example refer to one Hall subset.
    for (let mask = 1; mask < 1 << left.length; mask++) {
        const selected = choices.filter((_, i) => mask & (1 << i));
        if (selected.length !== witness.need || new Set(selected.flat()).size !== witness.available) continue;
        if (left.some((tile, i) => tile === witness.example && (mask & (1 << i)))) return;
    }
    assert.fail('No Hall subset for ' + JSON.stringify({ grid, sources, targets, reverse, witness }));
}

let seed = 7949;
function random(limit) {
    seed = seed * 16807 % 2147483647;
    return seed % limit;
}
for (let sample = 0; sample < 1000; sample++) {
    const grid = { w: 1 + random(3), h: 1 + random(3) };
    const tiles = Array.from({ length: grid.w * grid.h }, (_, i) => i);
    const groups = [[], [], []];
    for (const tile of tiles) {
        const group = random(5);
        if (group < groups.length) groups[group].push(tile);
    }
    const sources = groups.map(group => supply(group, {
        row: !random(3), column: !random(3), fixed: !random(6), adjacent: !random(2),
        barriers: tiles.filter(tile => !group.includes(tile) && !random(4)),
    }));
    const targets = tiles.filter(() => random(2));
    verify(grid, sources, targets, false);
    verify(grid, sources, targets, true);
}

console.log('mis_spatial_node: 2000 brute-force comparisons passed');
