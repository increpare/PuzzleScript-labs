'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {installTrace,boardId} = require('./atlas-trace.cjs');

test('trace joins CPU and GPU stages for the requested grid and preserves the returned scores', async () => {
  const solved = {status:'solved', effort:11, primaryMs:3, expanded:42};
  const board = {w:2,h:1,cells:new Int32Array([-1,1])};
  const equivalent = {w:2,h:1,cells:[4294967295,1]};
  const other = {w:2,h:1,cells:[0,1]};
  class Session {
    constructor() {
      this.pool = {request:async () => solved};
      this.scorer = {request:async () => solved};
      this.assistant = {assist:async () => ({status:'candidate_solution'})};
    }
    context(c) { return c; }
    emit(job,event) { return event.type; }
  }
  const lookup = installTrace(Session);
  const s = new Session();
  assert.equal(s.context('cpu'),'cpu');
  s.context('gpu');
  assert.equal(await s.pool.request('assess',board),solved);
  await s.assistant.assist(equivalent);
  await s.scorer.request('assess',equivalent);
  await s.pool.request('assess',other);
  assert.equal(s.emit({}, {type:'candidate',role:'cpu',result:solved,board}), 'candidate');
  const events = lookup([equivalent]);
  assert.deepEqual(events.map(e=>[e.role,e.method]),[['cpu','assess'],['gpu','discover'],['gpu','assess'],['cpu','emit']]);
  assert(events.every(e=>e.id===boardId(equivalent) && Number.isFinite(e.start)));
  assert(events.slice(0,3).every(e=>e.start<=e.end));
  assert.equal(events[0].expanded,42);
  assert.deepEqual(lookup([]),[]);
});

test('joins the emitted clone to its own request when two owners assess the same grid', async () => {
  const board = {w:1,h:1,cells:[3]};
  class Session {
    constructor() { this.pool={request:async()=>({status:'solved',effort:12})}; }
    context() {}
    accept(c,found) { this.emit(c.job,{type:'candidate',role:c.role,board,result:structuredClone(found.result)}); }
    emit() {}
  }
  const s=new Session(), lookup=installTrace({prototype:s});
  const requests=[];
  for (const owner of ['first','second']) {
    const job={owner,controller:new AbortController()};
    const c={job,role:'cpu'};
    s.context(c);
    requests.push({c,result:await s.pool.request('assess',board,{}, {signal:job.controller.signal})});
  }
  for (const {c,result} of requests.reverse()) s.accept(c,{result});
  const events=lookup([board]);
  for (const e of events.filter(e=>e.method==='emit')) {
    const request=events.find(row=>row.request===e.resultRequest);
    assert.equal(request.owner,e.owner);
    assert.equal(request.method,'assess');
  }
});
