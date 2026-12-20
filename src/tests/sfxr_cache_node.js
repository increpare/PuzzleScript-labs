#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class AudioContext {
    createBuffer(channels, length, rate) {
        assert.equal(channels, 1);
        assert.equal(rate, 22050);
        const pcm = new Float32Array(length);
        return {getChannelData: () => pcm};
    }
}

// Fix the noise stream independently of the seeded instrument generator.
let draws = 0, noise = 0;
const math = Object.create(Math);
math.random = () => {
    draws++;
    noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
    return noise / 4294967296;
};
const game = vm.createContext({AudioContext, Math: math});
for (const name of ['rng', 'sfxr']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game);
}

// Original mono Web Audio output for all six waveforms, including repeats,
// noise, vibrato and both low-pass settings. Replays consume no new entropy.
const pcm = createHash('sha256');
for (const seed of [123434, 49521903, 84057304, 59810707, 69405107, 86872107, 40430108]) {
    const sound = game.cacheSeed(seed);
    const firstDraws = draws;
    pcm.update(sound.getBuffer());
    assert.equal(game.cacheSeed(seed), sound);
    assert.equal(draws, firstDraws);
}
assert.equal(draws, 608);
assert.equal(pcm.digest('hex'), '3e8eda14666c6b4bc98397adf82f8a2b47d77e826322bdb968c9bfa90bd6e865');
console.log('sfxr_cache_node passed');
