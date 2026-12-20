'use strict';

const { createStructurePolicy } = require('./mis_structures');

// Each body tile names one member of the OR, so equal tile counts imply
// equal copy counts once both footprints have independently tiled the board.
function matchesStarts(model, body, goal, target, ids) {
    let examples = 0;
    for (const { board } of model.levels) {
        if (!board) continue;
        function count(id) {
            const bit = 1 << (id & 31);
            let n = 0;
            for (let i = id >>> 5; i < board.cells.length; i += model.stride) {
                if (board.cells[i] & bit) n++;
            }
            return n;
        }
        const markers = count(target);
        if (markers !== ids.reduce((n, id) => n + count(id), 0)) return false;
        if (!markers) continue;
        // Check the whole union, including touching copies and repeated
        // names. A marker need not currently be covered by any body tile.
        const policy = createStructurePolicy(model, board, { shapes: [body, goal] });
        if (policy?.shapeCount !== 2) return false;
        examples++;
    }
    return examples >= 2;
}

// A sampling hint for ALL <fixed marker> ON <mobile property>. Keep this
// separate from both the inferred bodies and the solver's necessary bounds.
function goalShapes(model, structure, plan) {
    if (!structure?.shapes?.length || !plan?.goals?.length) return [];
    const names = new Map();
    for (const object of model.objects) {
        if (!object) continue;
        for (const name of [object.name, object.display]) {
            const key = name.toLowerCase();
            if (names.has(key) && names.get(key) !== object.id) return [];
            names.set(key, object.id);
        }
    }
    const members = new Map();
    for (const shape of structure.shapes) {
        // A part may repeat inside a body, but cannot identify two bodies.
        const ids = new Set(shape.cells.flatMap(cell => cell.objects.map(name => names.get(name.toLowerCase()))));
        for (const id of ids) members.set(id, members.has(id) ? null : shape);
    }

    const results = [];
    for (const { q, left, right } of plan.goals) {
        if (q !== 1 || left.all || !left.fixed || left.ids.length !== 1 || !right || right.all || right.fixed ||
            !right.oneLayer || right.ids.length < 2) continue;
        const target = left.ids[0];
        if (members.has(target) || plan.goals.filter(g => g.left.ids.includes(target)).length !== 1) continue;
        const body = members.get(right.ids[0]);
        const ids = new Set(right.ids);
        if (!body || body.cells.length < 2 || ids.size !== right.ids.length) continue;
        if (right.ids.some(id => plan.transport[id]?.fixed !== false || members.get(id) !== body)) continue;
        if (body.cells.some(cell => cell.objects.length !== 1 || !ids.has(names.get(cell.objects[0].toLowerCase())))) continue;
        const marker = model.objects[target];
        if (marker.layer === model.objects[right.ids[0]].layer) continue;
        const goal = {
            cells: Array.from(body.cells, ({ dx, dy }) => ({ dx, dy, objects: [marker.display] })),
            covers: Array.from(right.ids, id => model.objects[id].display),
        };
        if (matchesStarts(model, body, goal, target, right.ids)) results.push(goal);
    }
    return results;
}

// A loose mover can temporarily disappear (e.g. while carried). We can
// still propose new starting locations even when no count bound applies.
// Only use a single ALL/ON relation between two concrete, non-player roles.
function roomRoles(model, state, facts) {
    if (!facts.structure.shapes.length || state.winconditions?.length !== 1) return null;
    const [q, a, b] = state.winconditions[0];
    if (q !== 1) return null;
    function singleton(mask) {
        let object;
        for (let id = 0; id < model.objectCount; id++) {
            if (!mask.get(id)) continue;
            if (object || !model.objects[id] || model.playerIds.includes(id)) return null;
            object = model.objects[id];
        }
        return object && object.layer !== model.backgroundLayer ? object : null;
    }
    const left = singleton(a), right = singleton(b);
    if (!left || !right || left.layer === right.layer) return null;
    const tags = o => facts.objects[o.name];
    const [marker, mover] = tags(left)?.static ? [left, right] : [right, left];
    if (!tags(marker)?.static || !tags(mover)?.moves || tags(marker).cosmetic || tags(mover).cosmetic) return null;
    const blockers = model.objects.filter(o => o && o.layer === mover.layer && tags(o)?.static &&
        !tags(o).cosmetic && !model.playerIds.includes(o.id));
    return { marker: marker.name, mover: mover.name, blockers: blockers.map(o => o.name) };
}

module.exports = { goalShapes, roomRoles };
