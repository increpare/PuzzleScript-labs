'use strict';

const windowMs = 1000;
const maximumPauseMs = 10000;
const maximumBoards = 128;
const historyBytes = 256 * 1024;

class GpuShare {
  constructor(now) {
    this.probeUntil = now + windowMs;
    this.reducedUntil = 0;
    this.resumeBy = 0;
    this.seen = new Set();
    this.previous = new Set();
    this.capacity = maximumBoards;
    this.cpu = 0;
    this.gpu = 0;
    this.windows = 0;
    this.reductions = 0;
    this.renewals = 0;
    this.earlyResumes = 0;
    this.fullPauses = 0;
  }

  paused(now) {
    if (now < this.probeUntil) return this.reducedUntil > 0;
    this.windows++;
    const timely = now < this.probeUntil + windowMs;
    const productive = timely && this.cpu >= 8;
    let pause;
    if (this.reducedUntil) {
      pause = productive && now < this.resumeBy;
      if (pause) this.renewals++;
      else if (now < this.resumeBy) this.earlyResumes++;
      else this.fullPauses++;
    } else {
      pause = productive && this.cpu >= 8 * Math.max(1, this.gpu);
      if (pause) {
        this.reductions++;
        this.resumeBy = now + maximumPauseMs;
      }
    }
    this.probeUntil = pause ? Math.min(now + windowMs, this.resumeBy) : now + windowMs;
    this.reducedUntil = pause ? this.probeUntil : 0;
    this.previous = timely ? this.seen : new Set();
    this.seen = new Set();
    this.cpu = 0;
    this.gpu = 0;
    return pause;
  }

  observe(key, role, harder, now) {
    this.paused(now);
    if (!harder || this.seen.size >= this.capacity || this.seen.has(key)) return;
    if (!this.seen.size) this.capacity = Math.min(this.capacity, Math.floor(historyBytes / (2 * key.length + 128)));
    if (!this.capacity) return;
    this.seen.add(key);
    // A board from the immediately preceding window supplies no new evidence.
    if (this.previous.has(key)) return;
    if (role === 'cpu') this.cpu++;
    else if (role === 'gpu') this.gpu++;
  }

  allows(index, now) { return !this.paused(now); }
}

module.exports = {GpuShare};
