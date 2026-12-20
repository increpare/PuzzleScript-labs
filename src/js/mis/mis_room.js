'use strict';

// Bounded edits around one intact player assembly. Treat unfamiliar stacks
// as boundaries and traverse the player itself, since its footprint can fill
// the entire width of a room. This is a layout preference, never a proof of
// reachability. Rebind to the edited seed, not to an example in the source.
function createRoomSampler(core, model, base, frozen, roles, policy) {
    if (!roles || !(policy?.playerParts > 1) || base.w < 2 || base.h < 2) return null;
    const { w, h, cells } = base;
    const { stride, playerIds, backgroundId } = model;
    const id = name => model.objects.find(o => o && o.name === name)?.id;
    const marker = id(roles.marker), mover = id(roles.mover);
    const blockers = new Set(roles.blockers.map(id));
    const player = new Set(playerIds);
    if (marker == null || mover == null || marker === mover || player.has(marker) || player.has(mover) ||
        blockers.has(marker) || blockers.has(mover) || playerIds.some(p => blockers.has(p))) return null;
    const floor = -1, other = -2;
    const occupants = new Int32Array(w * h).fill(other);
    const body = [];
    for (let tile = 0; tile < w * h; tile++) {
        if (!core.hasBit(cells, tile, backgroundId, stride)) continue;
        let occupant = floor;
        for (let k = 0; k < stride; k++) {
            let word = cells[tile * stride + k];
            if (k === (backgroundId >>> 5)) word &= ~(1 << (backgroundId & 31));
            if (!word) continue;
            if (occupant !== floor || (word & (word - 1))) { occupant = other; break; }
            occupant = k * 32 + 31 - Math.clz32(word);
        }
        occupants[tile] = occupant;
        if (player.has(occupant)) body.push(tile);
    }
    // Never translate only the visible subset of a layered body.
    if (body.length !== policy.playerParts) return null;
    const directions = [1, -1, h, -h];
    function neighbor(t, d) {
        if ((d === 1 && t % h === h - 1) || (d === -1 && t % h === 0)) return -1;
        return t + d;
    }
    const room = new Uint8Array(w * h);
    const queue = [body[0]];
    room[body[0]] = 1;
    const loose = [], empty = [], walls = new Set();
    for (let i = 0; i < queue.length; i++) {
        const tile = queue[i], value = occupants[tile];
        if (value === floor && !frozen?.[tile]) empty.push(tile);
        if (value === marker || value === mover) loose.push(tile);
        for (const d of directions) {
            const t = neighbor(tile, d);
            if (t < 0 || t >= room.length || room[t]) continue;
            const o = occupants[t];
            if (blockers.has(o)) walls.add(t);
            if (o !== floor && o !== marker && o !== mover && !player.has(o)) continue;
            room[t] = 1;
            queue.push(t);
        }
    }
    if (body.some(t => !room[t]) || !empty.length || !loose.some(t => !frozen?.[t]) ||
        !loose.some(t => occupants[t] === marker) || !loose.some(t => occupants[t] === mover)) return null;
    const distance = (a, b) => Math.abs(a % h - b % h) + Math.abs(Math.floor(a / h) - Math.floor(b / h));
    const adjacent = (a, b) => directions.some(d => neighbor(a, d) === b);
    function batch(rng) {
        // Recipes contain only source/destination indices. Never retain a
        // board per placement or share a cursor between desktop producers.
        const edits = [];
        function add(pairs, rank = 0) { edits.push({ pairs, rank, tie: rng() }); }
        const blanks = empty.slice();
        for (let i = 0; i < Math.min(24, blanks.length); i++) {
            const j = i + Math.floor(rng() * (blanks.length - i));
            [blanks[i], blanks[j]] = [blanks[j], blanks[i]];
        }
        blanks.length = Math.min(24, blanks.length);
        // Only slide an isolated internal obstacle to another internal
        // square. Retain the entire outer shell, even in padded levels.
        for (const t of walls) {
            if (frozen?.[t] || !directions.every(d => room[neighbor(t, d)])) continue;
            for (const d of directions) {
                const dest = neighbor(t, d);
                if (occupants[dest] !== floor || frozen?.[dest]) continue;
                if (directions.every(step => room[neighbor(dest, step)] || neighbor(dest, step) === t)) add([[t, dest]]);
            }
            if (edits.length >= 8) break;
        }
        // Try one step of the entire footprint. Displace at most two
        // singletons. Old body tiles become available after the same edit.
        if (!body.some(t => frozen?.[t])) for (const d of directions) {
            const shift = body.map(t => [t, neighbor(t, d)]);
            if (shift.some(([, t]) => !room[t] || frozen?.[t])) continue;
            const taken = new Set(shift.map(([, t]) => t));
            const clear = [...taken].filter(t => occupants[t] === marker || occupants[t] === mover);
            if (!clear.length || clear.length > 2) continue;
            const free = body.concat(blanks).filter(t => !taken.has(t));
            free.sort((a, b) => distance(a, clear[0]) - distance(b, clear[0]));
            for (const [i, dest] of free.slice(0, 12).entries()) {
                const pairs = shift.concat([[clear[0], dest]]);
                if (clear.length === 2) {
                    const second = free.filter(t => t !== dest);
                    if (!second.length) continue;
                    pairs.push([clear[1], second[Math.floor(rng() * second.length)]]);
                }
                add(pairs, i * 2);
            }
        }
        for (const role of [mover, marker]) {
            const sources = loose.filter(t => occupants[t] === role && !frozen?.[t]).slice(0, 8);
            const targets = loose.filter(t => occupants[t] !== role).slice(0, 8);
            // Prefer a delivery over some distance. Keep movable objects
            // near the body, particularly where it has space to push.
            const scores = blanks.map(t => {
                const gap = targets.length ? Math.min(...targets.map(u => distance(t, u))) : 0;
                const push = role === mover && directions.some(d =>
                    player.has(occupants[neighbor(t, d)]) && room[neighbor(t, -d)]);
                return { t, score: gap + (push ? 4 : 0) + rng() };
            }).sort((a, b) => b.score - a.score);
            for (const [i, { t }] of scores.entries()) {
                for (const source of sources) add([[source, t]], i * 2 + 1);
            }
            // Moving two like objects together can change the route even
            // when moving either alone makes the puzzle much easier.
            if (sources.length >= 2) for (let i = 0; i < scores.length; i++) {
                const a = scores[i].t;
                for (let j = i + 1; j < scores.length; j++) {
                    const b = scores[j].t;
                    if (adjacent(a, b)) add([[sources[0], a], [sources[1], b]], 2 * i + j);
                }
            }
        }
        return edits.sort((a, b) => b.rank - a.rank || b.tie - a.tie);
    }
    const pending = new WeakMap();
    return rng => {
        let state = pending.get(rng);
        if (!state) pending.set(rng, state = { edits: batch(rng), turn: 0 });
        const { edits } = state;
        // Interleave ordinary body translations, skipping disconnected
        // padding outside the room even if it looks like blank floor.
        if (state.turn++ % 2 === 0 || !edits.length) {
            let b;
            while ((b = policy.move(base, rng, true))) {
                if (b.cells.every((word, i) => room[Math.floor(i / stride)] || cells[i] === word)) return b;
            }
        }
        if (!edits.length) return null;
        const { pairs } = edits.pop();
        const next = core.cloneBoard(base);
        for (const [src] of pairs) core.clearBit(next.cells, src, occupants[src], stride);
        for (const [src, dest] of pairs) core.setBit(next.cells, dest, occupants[src], stride);
        return policy.accepts(next) ? next : null;
    };
}

module.exports = { createRoomSampler };
