'use strict';
// Each live game owns its own cohorts. Share attempted grids, never conclusions
// about solvability. In particular GPU misses must remain eligible on CPU.
class Window {
  constructor() { this.keys = new Set(); }
  resize(limit) {
    this.limit = limit;
    while (this.keys.size > limit) this.keys.delete(this.keys.values().next().value);
  }
  has(key) { return this.keys.has(key); }
  add(key) {
    this.keys.add(key);
    if (this.keys.size > this.limit) this.keys.delete(this.keys.values().next().value);
  }
}

function joinCohort(session, job) {
  const {id, generationEpoch, seed, ...common} = job.msg;
  if (common.shardCount > 1 || common.workClock || common.pipeline === 'legacy') return;
  const key = JSON.stringify(common);
  const cohorts = session.cohorts ??= new Map();
  let group = cohorts.get(key);
  if (!group) {
    group = {cpu:new Window(), gpu:new Window(), bytes:job.base.cells.byteLength*2+128,
      users:0, serial:0, controller:new AbortController()};
    cohorts.set(key,group);
  }
  group.users++;
  job.ordinal=group.serial++;
  job.group = group;
  job.controller.signal.addEventListener('abort',()=>{
    if (--group.users === 0) {
      group.controller.abort();
      cohorts.delete(key);
    }
  },{once:true});
}

function resizeCohorts(session) {
  if (!session.cohorts?.size) return;
  const bytes = 32*1024*1024/session.cohorts.size;
  for (const group of session.cohorts.values()) {
    const limit = Math.max(1,Math.min(40000,Math.floor(bytes/group.bytes)));
    group.cpu.resize(limit);
    group.gpu.resize(limit);
  }
}

// Keep a full-budget producer for each level. The other replicas scout a
// range of state budgets scaled to the primary search on the starting board.
// Only the primary search can stop early. A miss remains a timeout, and all
// successful primaries get the ordinary refinement policy and validation.
function candidateOptions(job,options) {
  const {group,ordinal}=job;
  const expanded=group?.primary;
  if(!expanded || group.users<2 || ordinal%4===0 || options.primaryMaxExpanded)return options;
  const scale=[0,3,6,12][ordinal%4];
  const cap=Math.min(1000000,Math.max(192,scale*expanded));
  return {...options,primaryMaxExpanded:cap};
}

function rotated(c) {
  const entries=c.job.programs;
  if(entries.length<2)return null;
  if(!c.job.group)return entries;
  const start=c.role==="cpu" && c.job.ordinal<4 ? 0 : (c.job.ordinal+c.index)%entries.length;
  return entries.slice(start).concat(entries.slice(0,start));
}

module.exports={joinCohort,resizeCohorts,candidateOptions,rotated};
