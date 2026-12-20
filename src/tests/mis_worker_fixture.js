'use strict';

// Run a fresh copy of the actual worker and its generated bundles. Tests
// call step() themselves so the worker must never schedule background work.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function workerFixture(source) {
    const dir = path.join(__dirname, '../js/mis');
    const messages = [];
    const scope = vm.createContext({ console: new console.Console(process.stderr), performance, setTimeout, clearTimeout,
        postMessage(message) { messages.push(message); },
        MessageChannel: function () { this.port1 = {}; this.port2 = { postMessage() {} }; },
    });
    scope.self = scope;
    scope.importScripts = (...files) => {
        for (const file of files) vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), scope, { filename: file });
    };
    scope.importScripts('mis_worker.js');
    scope.onmessage({ data: { type: 'init', source, backend: 'js' } });
    const ready = messages.find(m => m.type === 'ready');
    assert(ready?.ok && ready.presetFacts, JSON.stringify(messages).slice(0, 400));
    const state = vm.runInContext('({model, preparation, core: MISCore, backend, createGeneration, check: MISOptimizer.checkFeasibility})', scope);
    assert.equal(typeof state.check, 'function', 'Rebuild the MIS optimizer bundle before testing');
    return { ...state, ready };
}
module.exports = { workerFixture };
