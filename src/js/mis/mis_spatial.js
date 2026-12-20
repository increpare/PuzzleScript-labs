'use strict';

// A failed check can discard a candidate. If the graph is expensive or the
// input is incomplete, leave the decision to the solver. Never derive a
// shortage from a partially explored graph.
const MAX_UNITS = 16384;
const MAX_COMPONENT_TILES = 65536;
const MAX_EDGES = 32768;
const MAX_WORK = 262144;

// MIS indexes a tile as x * h + y. In particular, consecutive tile numbers
// on either side of a column boundary are not neighbors.
function components(size, h, barriers, row, column) {
    const labels = new Int32Array(size);
    for (const tile of barriers) labels[tile] = -1;
    const queue = new Int32Array(size);
    let label = 0, tail = 0;
    function visit(tile) {
        if (labels[tile] !== 0) return;
        labels[tile] = label;
        queue[tail++] = tile;
    }
    for (let tile = 0; tile < size; tile++) {
        if (labels[tile]) continue;
        label++;
        tail = 0;
        visit(tile);
        for (let i = 0; i < tail; i++) {
            const t = queue[i];
            if (!column && t >= h) visit(t - h);
            if (!column && t + h < size) visit(t + h);
            if (!row && t % h > 0) visit(t - 1);
            if (!row && t % h + 1 < h) visit(t + 1);
        }
    }
    return labels;
}

function node(tile, count = 1) {
    return { tile, count, free: count, edges: [], seen: 0, via: null };
}

// Send as many units as possible along each alternating path. A full
// neighbor may release flow to another neighbor of a previous assignment.
// Both sides are compressed, so a path can reassign many units at once.
function match(left, work) {
    let epoch = 0;
    for (const root of left) {
        while (root.free > 0) {
            root.seen = ++epoch;
            const queue = [root];
            let need = root.count, available = 0, end = null;
            search: for (let head = 0; head < queue.length; head++) {
                for (const edge of queue[head].edges) {
                    if (--work < 0) return null;
                    const right = edge.right;
                    if (right.seen === epoch) continue;
                    right.seen = epoch;
                    right.via = edge;
                    available += right.count;
                    if (right.free) { end = right; break search; }
                    for (const back of right.edges) {
                        if (--work < 0) return null;
                        if (!back.flow || back.left.seen === epoch) continue;
                        back.left.seen = epoch;
                        back.left.via = back;
                        need += back.left.count;
                        queue.push(back.left);
                    }
                }
            }
            // Every neighbor of the reached left set is saturated, and all
            // flow into those neighbors originates in the set. The root
            // still needs capacity, proving Hall's strict inequality.
            if (!end) return { need, available, example: root.tile };

            const path = [];
            let amount = Math.min(root.free, end.free);
            for (let edge = end.via; ; edge = edge.left.via.right.via) {
                path.push(edge);
                if (edge.left === root) break;
                amount = Math.min(amount, edge.left.via.flow);
            }
            for (const edge of path) {
                edge.flow += amount;
                if (edge.left !== root) edge.left.via.flow -= amount;
            }
            root.free -= amount;
            end.free -= amount;
        }
    }
    return null;
}

// Within a class, all resources in the same accessible region have the
// same possible destinations. Fixed and axis restrictions constrain the
// endpoints. Only cardinal travel requires a connected path between them.
function regionKey(supply, h, labels, tile) {
    if (supply.fixed || (supply.row && supply.column)) return tile;
    if (labels) return labels[tile];
    if (supply.row) return tile % h;
    if (supply.column) return Math.floor(tile / h);
    return 0;
}

function spatialDeficit(board, supplies, demands, coverSources = false) {
    const { w, h } = board;
    const size = w * h;
    if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w <= 0 || h <= 0 ||
        !Number.isSafeInteger(size) || demands.length > MAX_UNITS || supplies.length > MAX_UNITS) return null;
    const valid = tile => Number.isSafeInteger(tile) && tile >= 0 && tile < size;
    if (!demands.every(valid) || new Set(demands).size !== demands.length) return null;
    let total = 0, unrestricted = 0, first = null, work = MAX_WORK;
    const restricted = [];
    for (const supply of supplies) {
        const { tiles, barriers = [] } = supply;
        if (!tiles.length) continue;
        total += tiles.length;
        work -= barriers.length + tiles.length;
        if (total > MAX_UNITS || work < 0 || !tiles.every(valid) || !barriers.every(valid)) return null;
        if (!supply.row && !supply.column && !supply.fixed && !barriers.length) {
            unrestricted += tiles.length;
            first ??= tiles[0];
        } else {
            restricted.push(supply);
        }
    }
    if (!restricted.length) {
        const need = coverSources ? total : demands.length;
        const available = coverSources ? demands.length : total;
        return need > available ? { need, available, example: coverSources ? first : demands[0] } : null;
    }
    if (!coverSources && unrestricted >= demands.length) return null;

    // Build the incidence relation once. Demand profiles with identical
    // neighbors form capacity nodes too. No resource/target Cartesian array.
    const pools = unrestricted ? [node(first, unrestricted)] : [];
    const choices = Array.from(demands, () => unrestricted ? [0] : []);
    for (const supply of restricted) {
        const { barriers = [], adjacent, fixed, row, column } = supply;
        const flood = adjacent && barriers.length && !fixed && !(row && column);
        work -= demands.length + (flood ? size : 0);
        if (work < 0 || (flood && size > MAX_COMPONENT_TILES)) return null;
        // Barrier geometry belongs to this candidate and this resource.
        const labels = flood ? components(size, h, barriers, row, column) : null;
        const blocked = !labels && barriers.length ? new Set(barriers) : null;
        const regions = new Map();
        for (const tile of supply.tiles) {
            const key = regionKey(supply, h, labels, tile);
            const id = regions.get(key);
            if (id === undefined) {
                regions.set(key, pools.length);
                pools.push(node(tile));
            } else {
                pools[id].count++;
                pools[id].free++;
            }
        }
        for (let i = 0; i < demands.length; i++) {
            const tile = demands[i];
            if (labels ? labels[tile] < 0 : blocked?.has(tile)) continue;
            const id = regions.get(regionKey(supply, h, labels, tile));
            if (id !== undefined) choices[i].push(id);
        }
    }
    const profiles = new Map();
    let edges = 0;
    for (let i = 0; i < choices.length; i++) {
        const key = choices[i].join(',');
        const existing = profiles.get(key);
        if (existing) {
            existing.count++;
            existing.free++;
            continue;
        }
        const target = node(demands[i]);
        profiles.set(key, target);
        for (const id of choices[i]) {
            if (++edges > MAX_EDGES) return null;
            const pool = pools[id];
            const edge = { left: coverSources ? pool : target, right: coverSources ? target : pool, flow: 0 };
            pool.edges.push(edge);
            target.edges.push(edge);
        }
    }
    return match(coverSources ? pools : profiles.values(), work);
}

module.exports = { spatialDeficit };
