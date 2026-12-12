'use strict';
const {createHash} = require('node:crypto');
const {GpuShare} = require('./gpu-share.cjs');

function shareKey(job) {
  // Renderer replicas of the same Generate click vary in owner, epoch and RNG.
  // All other generation settings, including the revision and the full frozen
  // mask, participate. This key is used only for pacing within one compiled game.
  const {base, id, seed, generationEpoch, ...settings} = job.msg;
  const words = Int32Array.from(base.cells);
  return createHash('sha256')
    .update(JSON.stringify([job.originalId,base.w,base.h,settings]))
    .update(Buffer.from(words.buffer)).digest('hex');
}

function attachBaseShares(jobs,now) {
  // Only live siblings can carry an observation into a rebalance. Pausing the
  // last sibling retires the whole observation, including its reduced period.
  const groups = new Map();
  for (const job of jobs) if (job.gpuShare) groups.set(job.shareKey,job.gpuShare);
  for (const job of jobs) {
    if (job.gpuShare || job.msg.parents==='elite' || job.base.w*job.base.h>512) continue;
    job.shareKey = shareKey(job);
    job.gpuShare = groups.get(job.shareKey) || new GpuShare(now);
    groups.set(job.shareKey,job.gpuShare);
    job.shareEffort = job.msg.baseEffort || 0;
    if (!job.shareEffort) job.baselineReady.then(value=>{job.shareEffort=value?.baseEffort || 0;});
  }
}

function observeBaseShare(job, row, core, now) {
  if (!job.gpuShare || !job.shareEffort) return;
  const harder = row.result.effort > job.shareEffort;
  // Row keys also contain the owner and epoch. Count the board itself once.
  const key = harder && now>=job.gpuShare.reducedUntil && (job.gpuShare.seen.size<128 || now>=job.gpuShare.probeUntil)
    ? row.board.w+'x'+row.board.h+'\0'+core.cellsKey(Int32Array.from(row.board.cells)) : undefined;
  job.gpuShare.observe(key,row.role,harder && key!==undefined,now);
}
module.exports = {attachBaseShares,observeBaseShare};
