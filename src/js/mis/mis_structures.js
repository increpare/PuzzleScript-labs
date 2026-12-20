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

    let marks;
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
        for (const [id, multiplicity] of members) {
            if (initial(id) !== copies * multiplicity) return null;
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
        const offsets = new Set();
        let minX = 0, minY = 0, maxX = w - 1, maxY = h - 1;
        for (const part of parts) {
            const x = part.dx - anchor.dx, y = part.dy - anchor.dy;
            if (Math.abs(x) >= w || Math.abs(y) >= h) return null;
            minX = Math.max(minX, -x);
            maxX = Math.min(maxX, w - 1 - x);
            minY = Math.max(minY, -y);
            maxY = Math.min(maxY, h - 1 - y);
            part.offset = x * h + y;
            // Same-copy companions on separate layers share one footprint tile.
            part.firstAtOffset = !offsets.has(part.offset);
            offsets.add(part.offset);
        }
        marks ??= new Uint32Array(Math.ceil(size / 32));
        return { anchor, parts, copies, members, minX, maxX, minY, maxY };
    }

    // With translation only, the first unconsumed anchor bit must start a
    // copy. Check every member, consuming each footprint tile exactly once. The
    // seed multiplicities then exclude orphans, extras and missing copies.
    function tiles(b, shape, visit) {
        const { anchor, parts, minX, maxX, minY, maxY } = shape;
        marks.fill(0);
        let copies = 0;
        for (let tile = 0; tile < size; tile++) {
            if (!has(b, tile, anchor.id) || (marks[tile >>> 5] & (1 << (tile & 31)))) continue;
            const x = Math.floor(tile / h), y = tile % h;
            if (x < minX || x > maxX || y < minY || y > maxY) return false;
            let movable = true;
            for (const { id, offset, firstAtOffset } of parts) {
                const dest = tile + offset;
                if (!has(b, dest, id) || !compatible(b, dest, id)) return false;
                if (firstAtOffset) {
                    const bit = 1 << (dest & 31);
                    if (marks[dest >>> 5] & bit) return false;
                    marks[dest >>> 5] |= bit;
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
    // Rebind the authored marker patterns to this edited seed. A partial
    // group or a different number of bodies disables just the marker hint.
    let goalCount = 0;
    for (const spec of structure.goals || []) {
        if (!Array.isArray(spec?.covers) || !spec.covers.length) continue;
        const ids = new Set(spec.covers.map(resolve));
        const body = shapes.find(s => !s.body && !s.goal && s.members.size === ids.size &&
            [...s.members.keys()].every(id => ids.has(id)));
        if (!body) continue;
        const goal = compileShape(spec);
        if (!goal || goal.members.size !== 1 || fixed.has(goal.anchor.id) || goal.copies !== body.copies ||
            goal.parts.length !== body.parts.length || !tiles(board, goal)) continue;
        goal.body = body;
        body.goal = goal;
        goal.blockers = siblings.get(objects[body.anchor.id].layer).filter(id => !ids.has(id));
        shapes.push(goal);
        goalCount++;
        fixed.add(goal.anchor.id);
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

    const directions = [[1, 0], [0, 1], [-1, 0], [0, -1]];

    function write(b, shape, origin, on) {
        for (const { id, offset } of shape.parts) {
            const index = (origin + offset) * stride + (id >>> 5);
            if (on) b.cells[index] |= 1 << (id & 31);
            else b.cells[index] &= ~(1 << (id & 31));
        }
    }

    // The source is already vacant. Adjacent shifts can reuse its cells
    // without replacing other occupants or moving the floor underneath.
    function fitsAt(b, shape, origin) {
        for (const { id, offset } of shape.parts) {
            const tile = origin + offset;
            if (frozen?.[tile] || has(b, tile, id) || !compatible(b, tile, id)) return false;
            if (shape.blockers?.some(other => has(b, tile, other))) return false;
        }
        return true;
    }

    function placements(b, source, sources, rng) {
        const { shape, tile } = source;
        const { minX, minY, maxX, maxY } = shape;
        const tried = new Set([tile]);
        const nearby = [], distant = [], aligned = new Set();
        function tryAt(x, y, list) {
            if (x < minX || y < minY || x > maxX || y > maxY) return;
            const dest = x * h + y;
            if (tried.has(dest)) return;
            tried.add(dest);
            if (fitsAt(b, shape, dest)) list.push(dest);
        }
        // Walk the space of intact translations. This is a way of sampling
        // layouts, not a claim that the rules can move the piece this way.
        const first = Math.floor(rng() * 4);
        for (let i = -1; i < nearby.length && nearby.length < 16; i++) {
            const t = i < 0 ? tile : nearby[i];
            for (let j = 0; j < 4; j++) {
                const [dx, dy] = directions[(first + j) % 4];
                tryAt(Math.floor(t / h) + dx, t % h + dy, nearby);
            }
        }
        // A goal can move independently of the piece that covers it. Give
        // the player a different piece to deliver, or offset the goal by
        // one step so it is only partially covered.
        if (shape.body) for (const other of sources) {
            if (other.shape !== shape.body || other.covered) continue;
            const x = Math.floor(other.tile / h) + shape.anchor.dx - shape.body.anchor.dx;
            const y = other.tile % h + shape.anchor.dy - shape.body.anchor.dy;
            tryAt(x, y, nearby);
            aligned.add(x * h + y);
            for (const [dx, dy] of directions) tryAt(x + dx, y + dy, nearby);
        }
        // Include disconnected and farther placements without scanning the
        // board for every copy. Sample both axes, even on very tall boards.
        for (let i = 0; i < 16; i++) {
            tryAt(minX + Math.floor(rng() * (maxX - minX + 1)),
                minY + Math.floor(rng() * (maxY - minY + 1)), distant);
        }
        return { nearby, distant, aligned };
    }

    function batch(parent, scratch, rng) {
        // Bound both the number of sources and the placements per source.
        // Store offsets only. A second worker may have a different order.
        const sources = [];
        let seen = 0;
        if (!inspect(parent, (shape, tile) => {
            seen++;
            const index = seen <= 12 ? seen - 1 : Math.floor(rng() * seen);
            if (index >= 12) return;
            const covered = shape.goal && shape.parts.every(p => has(parent, tile + p.offset, shape.goal.anchor.id));
            const emptyGoal = shape.body && !shape.parts.some(p =>
                shape.body.parts.some(part => has(parent, tile + p.offset, part.id)));
            sources[index] = { shape, tile, covered, emptyGoal };
        })) return [];
        for (const source of sources) {
            const { shape, tile } = source;
            write(scratch, shape, tile, false);
            Object.assign(source, placements(scratch, source, sources, rng));
            write(scratch, shape, tile, true);
        }
        // Give each piece a turn before repeating one. Prefer to keep the
        // initial number of filled goals by transferring an occupied goal
        // to an unmarked body. Save partial overlaps for later rounds.
        const moves = [];
        for (const { shape, tile, nearby, distant, covered, emptyGoal, aligned } of sources) {
            const rounds = [0, 0];
            while (nearby.length) {
                const dest = nearby.splice(Math.floor(rng() * nearby.length), 1)[0];
                // Empty goal to filled body would sometimes solve the board
                // outright. Moving a marker off a body can strand that body.
                const tier = covered || (shape.body && (emptyGoal || !aligned.has(dest))) ? 1 : 0;
                moves.push({ shape, tile, dest, tier, round: rounds[tier]++, order: rng() });
            }
            for (const [round, dest] of distant.entries()) moves.push({ shape, tile, dest, tier: 2, round, order: rng() });
        }
        return moves.sort((a, b) => b.tier - a.tier || b.round - a.round || b.order - a.order);
    }

    // Desktop producers share a job's program but each owns its RNG. Never
    // share a cursor or an elite parent's placements between producers.
    const pending = new WeakMap();
    function move(parent, rng, firstBatchOnly = false) {
        if (!shapes.length || !fits(parent)) return null;
        let moves = parent === board && pending.get(rng);
        if (firstBatchOnly && moves && !moves.length) return null;
        const next = { w, h, cells: new Int32Array(parent.cells) };
        if (!moves?.length) {
            moves = batch(parent, next, rng);
            if (parent === board) pending.set(rng, moves);
        }
        for (let i = 0; i < 12 && moves.length; i++) {
            const { shape, tile, dest } = moves.pop();
            write(next, shape, tile, false);
            write(next, shape, dest, true);
            if (inspect(next)) return next;
            write(next, shape, dest, false);
            write(next, shape, tile, true);
        }
        return null;
    }

    const playerParts = structure.room && shapes.length === 1 && shapes[0].copies === 1 &&
        [...fixed].every(id => players.has(id)) && [...players].every(id => fixed.has(id) || !initial(id))
        ? shapes[0].parts.length : 0;
    return { shapeCount: shapes.length, goalCount, sumCount: sums.length, playerParts,
        accepts: candidate => inspect(candidate), move };
}

module.exports = { createStructurePolicy };
