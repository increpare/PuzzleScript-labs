'use strict';

// An edit family is the set of object IDs whose locations differ from
// the seed. A translation of a layered assembly can change many tiles.
// Count it once, independently of direction, distance and board stride.
function editFamily(base, board, stride) {
    const changed = new Int32Array(stride);
    for (let i = 0; i < base.cells.length; i++) changed[i % stride] |= base.cells[i] ^ board.cells[i];
    return changed.join(',');
}

// Only verified replays vote. Being outside the four picks isn't evidence
// of a repeated solution. Keep exploring a family that also produced a
// comparable number of distinct routes. Require two excess repeats so
// a single bad placement can't redirect the whole search.
function solutionBias(base, stride, cards, result) {
    const repeats = new Set([...result.similar, ...result.visits.map(v => v.index), ...result.repeats]);
    const votes = new Map();
    for (const index of result.order) {
        const key = editFamily(base, cards[index].board, stride);
        const score = repeats.has(index) && !result.indices.includes(index) ? 1 : -1;
        votes.set(key, (votes.get(key) || 0) + score);
    }
    return [...votes.keys()].filter(key => votes.get(key) >= 2).sort();
}

// At most 16 MiB of pending cell data even with 512 CUDA producers.
function solutionLookahead(base) {
    return Math.min(8, Math.floor(32768 / base.cells.byteLength));
}

// Reorder actual guided draws upstream of the ordinary dedupe, gate and
// solver. Give the oldest pending edit at least one turn in four.
function preferNewSolutions(sample, base, stride, getBias) {
    const streams = new WeakMap();
    const capacity = solutionLookahead(base);
    if (capacity < 2) return sample;
    return (parent, rng) => {
        const avoid = getBias();
        let state = streams.get(rng);
        // The elite-parent mode may pick a different board at each step.
        // Never carry a proposal across parents or producers.
        if (parent !== base) return sample(parent, rng);
        if (state?.pending.length && (!avoid?.length || state.turn++ % 4 === 3)) return state.pending.shift();
        if (!avoid?.length) return sample(parent, rng);
        if (!state) streams.set(rng, state = { pending: [], turn: 0 });
        for (let i = 0; i < 4 && state.pending.length < capacity; i++) {
            const board = sample(parent, rng);
            if (board === base) break;
            if (!avoid.includes(editFamily(base, board, stride))) return board;
            state.pending.push(board);
        }
        return state.pending.shift() || base;
    };
}

module.exports = { solutionBias, solutionLookahead, preferNewSolutions };
