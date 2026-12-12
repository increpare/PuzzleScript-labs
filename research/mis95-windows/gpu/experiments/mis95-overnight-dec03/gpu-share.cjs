'use strict';

// Each live assignment has its own starting board, difficulty and lifetime.
// Count the first producer of a harder board over a short observation window.
const probeMs = 1000;
const reducedMs = 3000;
const reducedStreams = 2;

class GpuShare {
  constructor(now) {
    this.probeUntil = now + probeMs;
    this.reducedUntil = 0;
    this.windows = 0;
    this.reductions = 0;
    this.seen = new Set();
    this.cpu = 0;
    this.gpu = 0;
  }

  observe(key, role, harder, now) {
    if (now < this.reducedUntil) return;
    if (now >= this.probeUntil) {
      this.windows++;
      const reduce = this.cpu >= 8 && this.cpu >= 8 * Math.max(1, this.gpu);
      this.seen.clear();
      this.cpu = 0;
      this.gpu = 0;
      this.reducedUntil = reduce ? now + reducedMs : 0;
      this.probeUntil = (reduce ? this.reducedUntil : now) + probeMs;
      if (reduce) {
        this.reductions++;
        return;
      }
    }
    if (!harder || this.seen.size >= 128 || this.seen.has(key)) return;
    this.seen.add(key);
    if (role === 'cpu') this.cpu++;
    else if (role === 'gpu') this.gpu++;
  }

  allows(index, now) {
    return index <= reducedStreams || now >= this.reducedUntil;
  }
}

module.exports = { GpuShare };
