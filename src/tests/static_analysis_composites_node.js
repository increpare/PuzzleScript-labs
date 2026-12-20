#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { analyzeSource } = require('./ps_static_analysis');
const { compileSemanticSource } = require('../canonicalize');
const { findAuthoredComposites } = require('../js/static_analysis_composites');

function analyze(source, options = {}) {
    const report = analyzeSource(source, { familyFilter: 'authored_composites', ...options });
    assert.equal(report.status, 'ok', JSON.stringify(report.errors));
    for (const candidate of report.facts.authored_composites) {
        assert.equal(candidate.status, 'candidate');
        assert.equal(candidate.family, 'authored_composites');
        assert.equal(candidate.value.invariant, 'authored_composite');
    }
    return report;
}

function shapes(source) {
    return analyze(source).facts.authored_composites.map(fact => fact.value);
}

const solverSource = file => fs.readFileSync(path.join(__dirname, 'solver_tests', file), 'utf8');
const sponge = solverSource('The sponge what lights up the seafloor.txt');
const suggested = shapes(sponge);
assert.equal(suggested.length, 2);
for (const [prefix, player, instances] of [['Player', true, 10], ['Crate', false, 24]]) {
    const shape = suggested.find(value => value.player === player);
    assert.equal(shape.width, 2);
    assert.equal(shape.height, 2);
    assert.equal(shape.instances, instances);
    assert.deepEqual(shape.cells, ['tl', 'tr', 'bl', 'br'].map((corner, index) => ({
        dx: index % 2, dy: Math.floor(index / 2),
        objects: [prefix + '_' + corner].concat(player ? ['sponge_thin'] : []),
    })));
}
const elephant = shapes(solverSource('Put the logs in the water, elephant.txt'));
assert.equal(elephant.length, 1);
assert.deepEqual([elephant[0].width, elephant[0].height, elephant[0].instances], [5, 4, 8]);
assert.equal(elephant[0].cells.length, 15);
assert.equal(new Set(elephant[0].cells.flatMap(cell => cell.objects)).size, 12);

// Put the parts across a bit-vector word boundary, including the sign bit.
const filler = Array.from({ length: 29 }, (_, i) => 'Extra' + i);
function sourceFor(levels, rules = '[ Pair ] -> [ right Pair ]\n[ Seal ] -> [ right Seal ]') {
    return `title Authored units
objects

Background
black

${filler.map(name => name + '\ngrey').join('\n\n')}

Pilot
white

Nose
yellow

Tail
red

Seal
blue

Goal
green

Wall
grey

legend
. = Background
P = Pilot
Player = Pilot
Pair = Nose or Tail
Terrain = Wall or Goal
a = Nose and Seal
b = Tail and Seal
x = Nose
y = Tail
s = Seal
# = Wall
g = Goal

sounds

collisionlayers
Background
${filler.join(', ')}
Pilot, Nose, Tail
Seal
Goal, Wall

rules
${rules}

winconditions

levels
${levels}
`;
}

const touching = sourceFor('ababP\n.....');
const report = analyze(touching);
assert.equal(report.ps_tagged.objects.find(object => object.name === 'Nose').id, 31);
assert.equal(report.ps_tagged.objects.find(object => object.name === 'Tail').id, 32);
assert.equal(report.facts.authored_composites.length, 1);
const pair = report.facts.authored_composites[0];
assert.deepEqual(pair.subjects, { objects: ['Nose', 'Tail', 'Seal'], levels: [0] });
assert.deepEqual(pair.value.cells, [
    { dx: 0, dy: 0, objects: ['Nose', 'Seal'] },
    { dx: 1, dy: 0, objects: ['Tail', 'Seal'] },
]);
assert.equal(pair.value.instances, 2);

const moved = sourceFor('ab..P\n.....\n\nmessage more\n\n....P\n..ab.');
assert.deepEqual(shapes(moved)[0].levels, [{ level_index: 0, instances: 1 }, { level_index: 2, instances: 1 }]);
assert.deepEqual(shapes(sourceFor('a.a.P'))[0].cells, [{ dx: 0, dy: 0, objects: ['Nose', 'Seal'] }]);
assert.deepEqual(shapes(sourceFor('ababP\ns....'))[0].cells.map(cell => cell.objects), [['Nose'], ['Tail']],
    'a surplus overlay anywhere excludes that layer from the unit');
assert.deepEqual(shapes(sourceFor('xxyxxyP'))[0].cells.map(cell => cell.objects), [['Nose'], ['Nose'], ['Tail']]);

const coordinated = sourceFor('xyxyP', 'right [ Nose | Tail ] -> [ right Nose | right Tail ]')
    .replace('Pair = Nose or Tail', '');
assert.deepEqual(shapes(coordinated)[0].cells.map(cell => cell.objects), [['Nose'], ['Tail']]);

const overlapping = sourceFor('xyzxyzP', '[ Nose ] -> [ right Nose ]\n[ Tail ] -> [ right Tail ]\n[ Horn ] -> [ right Horn ]')
    .replace('Nose\nyellow', 'Horn\npurple\n\nNose\nyellow')
    .replace('Pair =', 'z = Horn\nOther = Tail or Horn\nPair =')
    .replace('Pilot, Nose, Tail', 'Pilot, Nose, Tail, Horn');
assert.deepEqual(shapes(overlapping).map(shape => shape.cells.map(cell => cell.objects)),
    [[['Nose'], ['Tail'], ['Horn']]], 'overlapping properties must describe one coherent unit');
const linkedOverlay = overlapping
    .replace('Horn\npurple', 'Horn\npurple\n\nLens\ngreen')
    .replace('z = Horn', 'z = Horn and Seal and Lens')
    .replace('a = Nose and Seal', 'a = Nose and Seal and Lens')
    .replace('Pilot, Nose, Tail, Horn', 'Pilot, Nose, Tail, Horn\nLens')
    .replace('winconditions', '[ Seal ] -> [ right Seal ]\n[ Lens ] -> [ right Lens ]\n\nwinconditions')
    .replace('xyzxyzP', 'ayzayzP');
assert.deepEqual(shapes(linkedOverlay).map(shape => shape.cells.map(cell => cell.objects)),
    [[['Nose', 'Lens', 'Seal'], ['Tail'], ['Horn', 'Lens', 'Seal']]],
    'a merged footprint absorbs repeated overlays without returning a second suggestion');

for (const levels of [
    'ab..P',                      // a single specimen
    'ab..P\n\nab..P',             // a duplicated starting position
    'ab..P\n\nba..P',             // a reflected copy
    'xyxyP\n\nx...P',             // a partial copy on a later board
    'xyxyP\n\nxx.yy',             // unrelated coordinates, unchanged totals
    'x.yx.yP',                    // disconnected footprint
    'Py..\n..x.\nx.y.',           // offsets would depend on wrapping a column
    '#g#gP',                      // static terrain sharing a property
]) assert.deepEqual(shapes(sourceFor(levels)), [], levels);

const chance = sourceFor('PxPx.', '[ Nose ] -> [ right Nose ]').replace('Pair = Nose or Tail', 'Pair = Pilot or Nose');
assert.deepEqual(shapes(chance), [], 'players and independently aligned movable obstacles');
const unrelated = sourceFor('xyxyP', '[ Nose ] -> [ right Nose ]\n[ Tail ] -> [ left Tail ]')
    .replace('Pair = Nose or Tail', '');
assert.deepEqual(shapes(unrelated), [], 'adjacency on the same layer alone');

const generated = analyze(touching, {
    familyFilter: ['authored_composites', 'count_layer_invariants'], arbitraryBoards: true,
});
assert.deepEqual(generated.facts.authored_composites, []);
const authored = compileSemanticSource(touching, { includeWinConditions: true }).state;
assert.deepEqual(findAuthoredComposites(generated.ps_tagged, authored).map(c => c.value), [pair.value]);

console.log('static_analysis_composites_node: ok');
