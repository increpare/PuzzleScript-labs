'use strict';

// A sampling policy for one MIS seed, never a solver validity condition.
// Boards are column-major, with model.stride signed 32-bit words per tile.
function createStructurePolicy(model, board, structure, locked) {
    if (!structure || !model || !board) return null;
    const { w, h } = board;
    const { stride, objects } = model;
    const size = w * h;
    function fits(b) {
        return b && b.w === w && b.h === h && b.cells?.length === size * stride;
    }
    if (!Number.isSafeInteger(size) || size <= 0 || !fits(board)) return null;
    const byName = new Map();
    const siblings = new Map();
    for (const object of objects) {
        if (!object || object.layer < 0 || (object.id >>> 5) >= stride) continue;
        if (!siblings.has(object.layer)) siblings.set(object.layer, []);
        siblings.get(object.layer).push(object.id);
        for (const name of [object.name, object.display]) {
            if (name) byName.set(name.toLowerCase(), object.id);
        }
    }
    const resolve = name => typeof name === 'string' ? byName.get(name.toLowerCase()) : undefined;
    const has = (b, tile, id) => (b.cells[tile * stride + (id >>> 5)] & (1 << (id & 31))) !== 0;
    const players = new Set(model.playerIds || []);
    const nonPlayers = new Int32Array(stride).fill(-1);
    for (const id of players) nonPlayers[id >>> 5] &= ~(1 << (id & 31));
    const backgrounds = new Int32Array(stride);
    for (const id of siblings.get(model.backgroundLayer) || []) backgrounds[id >>> 5] |= 1 << (id & 31);
    const overlaps = new Map();
    const frozen = locked?.length ? locked : null;
    function count(b, id) {
        let n = 0;
        for (let tile = 0; tile < size; tile++) if (has(b, tile, id)) n++;
        return n;
    }
    const seedCounts = new Map();
    function initial(id) {
        if (!seedCounts.has(id)) seedCounts.set(id, count(board, id));
        return seedCounts.get(id);
    }

    // Distinct overlays can travel together. Do not silently include the
    // background, replace a layer sibling, or introduce a new player overlap.
    function compatible(b, tile, id) {
        for (const other of siblings.get(objects[id].layer)) {
            if (other !== id && has(b, tile, other)) return false;
        }
        const allowed = overlaps.get(id);
        for (let word = 0; word < stride; word++) {
            if (b.cells[tile * stride + word] & ~allowed[word]) return false;
        }
        return true;
    }

    const marks = [];
    function compileShape(shape) {
        if (!Array.isArray(shape?.cells) || !shape.cells.length) return null;
        const parts = [];
        const members = new Map();
        const occupied = new Set();
        for (const { dx, dy, objects: names } of shape.cells) {
            if (!Number.isSafeInteger(dx) || !Number.isSafeInteger(dy) || !Array.isArray(names) || !names.length) return null;
            for (const name of names) {
                const id = resolve(name);
                if (id === undefined || !initial(id)) return null;
                const layer = objects[id].layer;
                const key = dx + ',' + dy + ',' + layer;
                if (layer === model.backgroundLayer || occupied.has(key)) return null;
                occupied.add(key);
                members.set(id, (members.get(id) || 0) + 1);
                parts.push({ dx, dy, id });
            }
        }
        // Anchor at the earliest occurrence of a least-repeated member.
        parts.sort((a, b) => members.get(a.id) - members.get(b.id) ||
            a.id - b.id || a.dx - b.dx || a.dy - b.dy);
        const anchor = parts[0];
        const copies = initial(anchor.id) / members.get(anchor.id);
        if (!Number.isInteger(copies)) return null;
        const repeated = new Map();
        for (const [id, multiplicity] of members) {
            if (initial(id) !== copies * multiplicity) return null;
            if (multiplicity > 1) {
                // One reusable bit per tile for each repeated name. Unique
                // members can never be shared by two distinct translations.
                marks[repeated.size] ??= new Uint32Array(Math.ceil(size / 32));
                repeated.set(id, marks[repeated.size]);
            }
            if (!overlaps.has(id)) {
                // Check both directions. A player part can cross a wall on
                // another layer just as easily as a wall can cover a player.
                // Keep observed pairs (e.g. player + thin sponge) per part.
                const allowed = (players.has(id) ? backgrounds : nonPlayers).slice();
                for (let tile = 0; tile < size; tile++) {
                    if (!has(board, tile, id)) continue;
                    for (let word = 0; word < stride; word++) allowed[word] |= board.cells[tile * stride + word];
                }
                overlaps.set(id, allowed);
            }
        }
        let minX = 0, minY = 0, maxX = w - 1, maxY = h - 1;
        for (const part of parts) {
            const x = part.dx - anchor.dx, y = part.dy - anchor.dy;
            if (Math.abs(x) >= w || Math.abs(y) >= h) return null;
            minX = Math.max(minX, -x);
            maxX = Math.min(maxX, w - 1 - x);
            minY = Math.max(minY, -y);
            maxY = Math.min(maxY, h - 1 - y);
            part.offset = x * h + y;
            part.used = repeated.get(part.id);
        }
        return { anchor, parts, copies, members, repeated, minX, maxX, minY, maxY };
    }

    // With translation only, the first unconsumed anchor bit must start a
    // copy. Check every member, consuming repeated names exactly once. The
    // seed multiplicities then exclude orphans, extras and missing copies.
    function tiles(b, shape, visit) {
        const { anchor, parts, minX, maxX, minY, maxY } = shape;
        for (const used of shape.repeated.values()) used.fill(0);
        let copies = 0;
        for (let tile = 0; tile < size; tile++) {
            if (!has(b, tile, anchor.id) || (anchor.used && (anchor.used[tile >>> 5] & (1 << (tile & 31))))) continue;
            const x = Math.floor(tile / h), y = tile % h;
            if (x < minX || x > maxX || y < minY || y > maxY) return false;
            let movable = true;
            for (const { id, offset, used } of parts) {
                const dest = tile + offset;
                if (!has(b, dest, id) || !compatible(b, dest, id)) return false;
                if (used) {
                    const bit = 1 << (dest & 31);
                    if (used[dest >>> 5] & bit) return false;
                    used[dest >>> 5] |= bit;
                }
                if (frozen && frozen[dest]) movable = false;
            }
            if (movable && visit) visit(shape, tile);
            copies++;
        }
        return copies === shape.copies;
    }

    const shapes = [];
    const fixed = new Set();
    for (const spec of structure.shapes || []) {
        const shape = compileShape(spec);
        if (!shape || !tiles(board, shape)) continue;
        shapes.push(shape);
        for (const id of shape.members.keys()) fixed.add(id);
    }
    const sums = [];
    function total(terms, modulus, getCount) {
        let value = 0;
        for (const [id, weight] of terms) value += getCount(id) * weight;
        if (!modulus) return value;
        const residue = value % modulus;
        return residue < 0 ? residue + modulus : residue;
    }
    for (const { terms, modulus } of structure.sums || []) {
        if (!Array.isArray(terms) || (modulus != null && (!Number.isSafeInteger(modulus) || modulus < 2))) continue;
        const weights = new Map();
        let bound = 0;
        for (const { object, coefficient } of terms) {
            const id = resolve(object);
            bound += Math.abs(coefficient) * size;
            if (id === undefined || !Number.isSafeInteger(coefficient) || !Number.isSafeInteger(bound)) {
                weights.clear();
                break;
            }
            const value = (weights.get(id) || 0) + coefficient;
            if (value) weights.set(id, value);
            else weights.delete(id);
        }
        if (![...weights.keys()].some(id => initial(id) > 0)) continue;
        sums.push({ weights, modulus, expected: total(weights, modulus, initial) });
    }
    if (!shapes.length && !sums.length) return null;

    function inspect(candidate, visit) {
        if (!fits(candidate)) return false;
        if (frozen) {
            for (let tile = 0; tile < size; tile++) {
                if (!frozen[tile]) continue;
                for (let k = tile * stride; k < (tile + 1) * stride; k++) {
                    if (candidate.cells[k] !== board.cells[k]) return false;
                }
            }
        }
        const counts = new Map();
        function current(id) {
            if (!counts.has(id)) counts.set(id, count(candidate, id));
            return counts.get(id);
        }
        for (const id of fixed) if (current(id) !== initial(id)) return false;
        for (const sum of sums) if (total(sum.weights, sum.modulus, current) !== sum.expected) return false;
        for (const shape of shapes) if (!tiles(candidate, shape, visit)) return false;
        return true;
    }

    function move(parent, rng) {
        if (!shapes.length) return null;
        // Sample a bounded reservoir, never the source/destination product.
        const sources = [];
        let seen = 0;
        if (!inspect(parent, (shape, tile) => {
            seen++;
            const index = seen <= 12 ? seen - 1 : Math.floor(rng() * seen);
            if (index < 12) sources[index] = { shape, tile };
        }) || !sources.length) return null;
        const next = { w, h, cells: new Int32Array(parent.cells) };
        let attempts = 0;
        while (sources.length) {
            const { shape, tile } = sources.splice(Math.floor(rng() * sources.length), 1)[0];
            const { parts, minX, minY, maxX, maxY } = shape;
            function write(origin, on) {
                for (const { id, offset } of parts) {
                    const index = (origin + offset) * stride + (id >>> 5);
                    if (on) next.cells[index] |= 1 << (id & 31);
                    else next.cells[index] &= ~(1 << (id & 31));
                }
            }
            // Vacate all members first, so a one-cell shift may reuse a
            // source tile without losing the previous member or its overlays.
            write(tile, false);
            const width = maxX - minX + 1, height = maxY - minY + 1;
            const area = width * height, start = Math.floor(rng() * area);
            const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
            const first = Math.floor(rng() * 4);
            for (let i = 0; i < 4 + Math.min(area, 16); i++) {
                const [dx, dy] = dirs[(first + i) % 4];
                const pos = (start + i - 4) % area;
                const x = i < 4 ? Math.floor(tile / h) + dx : minX + Math.floor(pos / height);
                const y = i < 4 ? tile % h + dy : minY + pos % height;
                const dest = x * h + y;
                if (dest === tile || x < minX || x > maxX || y < minY || y > maxY) continue;
                if (parts.some(({ id, offset }) => {
                    const target = dest + offset;
                    return (frozen && frozen[target]) || has(next, target, id) || !compatible(next, target, id);
                })) continue;
                write(dest, true);
                if (inspect(next)) return next;
                if (++attempts >= 12) return null;
                write(dest, false);
            }
            write(tile, true);
        }
        return null;
    }

    return { shapeCount: shapes.length, sumCount: sums.length, accepts: candidate => inspect(candidate), move };
}

module.exports = { createStructurePolicy };
