'use strict';

const {createHash} = require('node:crypto');

function boardId(board) {
  const cells = Buffer.from(Int32Array.from(board.cells).buffer);
  return createHash('sha256').update(board.w + 'x' + board.h + '|').update(cells).digest('hex');
}

// Isolated Electron study process. Keep expensive per-board hashing outside
// the timed click and preserve intervals for repeated assessments of a grid.
function installTrace(LiveGeneration, onCompleted) {
  const records = [];
  const pools = new WeakSet();
  const assistants = new WeakSet();
  const owners = new WeakMap();
  const resultRequests = new WeakMap();
  let serial = 0;
  let acceptingRequest;
  const now = () => performance.timeOrigin + performance.now();
  function observe(target, method, collection, wrap) {
    if (!target || collection.has(target)) return;
    collection.add(target);
    target[method] = wrap(target[method].bind(target));
  }
  async function measure(role, method, board, call, owner) {
    const start = now();
    const request = ++serial;
    const result = await call();
    const end = now();
    if (onCompleted) onCompleted(role,method,result,end);
    // Bound trace size to successful work; a duration includes queueing.
    if (result && (result.status === 'solved' || result.status === 'candidate_solution')) {
      records.push({board, role, method, start, end, effort:result.effort, request, owner,
        transport:result.transport, primaryMs:result.primaryMs, expanded:result.expanded, status:result.status});
      resultRequests.set(result, request);
    }
    return result;
  }
  const context = LiveGeneration.prototype.context;
  LiveGeneration.prototype.context = function(c) {
    if (c?.job?.controller) owners.set(c.job.controller.signal,c.job.owner);
    for (const [pool, role] of [[this.pool, 'cpu'], [this.scorer, 'gpu']])
      observe(pool, 'request', pools, original => (method, board, options, control) =>
        measure(role, method, board, () => original(method, board, options, control), owners.get(control?.signal)));
    observe(this.assistant, 'assist', assistants, original => (board, options) =>
      measure('gpu', 'discover', board, () => original(board, options), owners.get(options?.signal)));
    return context.call(this,c);
  };
  // Include admission, shared requests and cache hits in the GPU generator's
  // own elapsed time. The nested measurements above isolate actual service work.
  for (const method of ['auxiliary', 'scoreCandidate']) {
    const original = LiveGeneration.prototype[method];
    if (original) LiveGeneration.prototype[method] = function(job, board, ...args) {
      return measure('gpu', method, board, () => original.call(this,job,board,...args), job.owner);
    };
  }
  // accept() clones a score before forwarding it synchronously to emit().
  // Capture the request attached to the original object across that clone.
  const accept = LiveGeneration.prototype.accept;
  if (accept) LiveGeneration.prototype.accept = function(c,found) {
    acceptingRequest = resultRequests.get(found?.result);
    try { return accept.call(this,c,found); }
    finally { acceptingRequest = undefined; }
  };
  const emit = LiveGeneration.prototype.emit;
  LiveGeneration.prototype.emit = function(job, event) {
    if (event.type === 'candidate') records.push({board:event.board, role:event.role, method:'emit', start:now(), effort:event.result.effort,
      owner:job?.owner, resultRequest:acceptingRequest ?? resultRequests.get(event.result)});
    return emit.call(this, job, event);
  };
  return wanted => {
    const ids = new Set(wanted.map(boardId));
    return records.flatMap(({board, ...event}) => {
      const id = boardId(board);
      return ids.has(id) ? [{id, ...event}] : [];
    });
  };
}
function inApp({app}, file) {
  const path = process.getBuiltinModule('node:path');
  const load = process.getBuiltinModule('node:module').createRequire(path.join(app.getAppPath(),'main.cjs'));
  const {LiveGeneration} = load('./backend/mis/live-generation.cjs');
  process[Symbol.for('mis95.atlasTrace')] = load(file).installTrace(LiveGeneration);
}
function getEvents(_, boards) {
  return process[Symbol.for('mis95.atlasTrace')](boards);
}
module.exports = {boardId, installTrace, inApp, getEvents};
