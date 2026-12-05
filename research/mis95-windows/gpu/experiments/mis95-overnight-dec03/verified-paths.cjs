'use strict';
const games = new WeakMap();
const byteLimit = 8*1024*1024;
const entryLimit = 4096;

class VerifiedPaths {
  constructor() {
    this.entries = new Map();
    this.bytes = 0;
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
  }

  key(board,moves) {
    if (!Array.isArray(moves) || !moves.length || moves.length>100000 ||
        (board.cells.length*4+moves.length)*2+128>byteLimit ||
        !moves.every(action=>Number.isInteger(action) && action>=0 && action<=4)) return null;
    const words = board.cells instanceof Int32Array ? board.cells : Int32Array.from(board.cells);
    // The byte length unambiguously separates board words from action bytes.
    return board.w+'/'+board.h+'/'+words.byteLength+'/' +
      Buffer.from(words.buffer,words.byteOffset,words.byteLength).toString('latin1') +
      Buffer.from(moves).toString('latin1');
  }

  lookup(key) {
    if (key === null) return undefined;
    const entry = this.entries.get(key);
    if (!entry) { this.misses++; return undefined; }
    this.hits++;
    this.entries.delete(key);
    this.entries.set(key,entry);
    return entry.engine;
  }

  remember(key,proof) {
    if (key === null || !proof?.valid || typeof proof.engine!=='string' || this.entries.has(key)) return;
    const bytes = 96+2*(key.length+proof.engine.length);
    if (bytes>byteLimit) return;
    this.entries.set(key,{engine:proof.engine,bytes});
    this.bytes += bytes;
    while (this.entries.size>entryLimit || this.bytes>byteLimit) {
      const [old,entry] = this.entries.entries().next().value;
      this.entries.delete(old);
      this.bytes -= entry.bytes;
      this.evictions++;
    }
  }
}

function verifiedPathsFor(prepared,source,executable) {
  // Only workers using the same compiled original game and native helper share
  // successful replays. The game and its cache can be collected together.
  let game = games.get(prepared);
  if (!game || game.source!==source || game.executable!==executable) {
    game={source,executable,paths:new VerifiedPaths()};
    games.set(prepared,game);
  }
  return game.paths;
}
module.exports = {verifiedPathsFor};
