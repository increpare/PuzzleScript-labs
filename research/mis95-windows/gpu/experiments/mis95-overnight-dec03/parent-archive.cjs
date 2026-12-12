'use strict';
const assert = require('node:assert/strict');

// One archive belongs to one live assignment and dies with that revision.
// Both policies retain at most 16 boards (and at most 64 KiB of cell words).
class ParentArchive {
  constructor(base, mode, frozen) {
    assert(mode === 'best' || mode === 'diverse');
    this.base = base;
    this.mode = mode;
    this.frozen = frozen;
    this.stride = base.cells.length / (base.w * base.h);
    this.capacity = Math.min(16, Math.floor(65536 / (base.cells.length * 4)));
    this.entries = new Map();
    this.promotions = 0;
    this.draws = 0;
  }
  observe(board, result, key) {
    if (!this.capacity || !result.validated_original || !result.refined || result.status !== 'solved' ||
        board.w !== this.base.w || board.h !== this.base.h || board.cells.length !== this.base.cells.length) return;
    const effort = result.effort;
    let slot = key;
    let changed = 0;
    // Frozen cells must still equal the author's seed on every migrated parent.
    for (let tile = 0; tile < board.w * board.h; tile++) {
      for (let word = 0; word < this.stride; word++) {
        const i = tile * this.stride + word;
        if ((board.cells[i] | 0) === (this.base.cells[i] | 0)) continue;
        if (this.frozen?.[tile]) return;
        changed++;
        break;
      }
    }
    if (!changed) return;
    if (this.mode === 'diverse') {
      const edits = changed < 3 ? 0 : changed < 6 ? 1 : changed < 12 ? 2 : 3;
      const moves = result.solution.length;
      const length = moves < 5 ? 0 : moves < 10 ? 1 : moves < 20 ? 2 : 3;
      slot = 4 * edits + length;
    }
    const current = this.entries.get(slot);
    if (current && current.effort >= effort) return;
    if (!current && this.entries.size === this.capacity) {
      let lowest;
      for (const pair of this.entries) if (!lowest || pair[1].effort < lowest[1].effort) lowest = pair;
      if (lowest[1].effort >= effort) return;
      this.entries.delete(lowest[0]);
    }
    this.entries.set(slot, { effort, board: { w: board.w, h: board.h, cells: Int32Array.from(board.cells) } });
    this.promotions++;
  }
  sample(rng) {
    let index = Math.floor(rng() * this.entries.size);
    for (const entry of this.entries.values()) if (index-- === 0) {
      this.draws++;
      return entry.board;
    }
    return null;
  }
}
module.exports = { ParentArchive };
