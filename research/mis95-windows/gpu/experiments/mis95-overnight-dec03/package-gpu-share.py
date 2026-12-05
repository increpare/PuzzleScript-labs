"""Build a private release preview and a source patch for measured GPU pacing."""
import argparse
import os
from pathlib import Path
from release_preview import build_preview, write_verified_patch

here = Path(__file__).resolve().parent
root = here.parents[2]
engine = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
release = engine / "release/mis/win-unpacked"
backend = Path("resources/app/backend/mis")
source = Path("desktop/mis/backend/mis")
live = "live-generation.cjs"
parser = argparse.ArgumentParser()
parser.add_argument("--per-base", action="store_true")
parser.add_argument("--long-pause", action="store_true")
parser.add_argument("--confirm-window", action="store_true")
parser.add_argument("--renew-on-progress", action="store_true")
parser.add_argument("--native-rate", action="store_true")
parser.add_argument("--patch-only", action="store_true")
args = parser.parse_args()
if args.native_rate:
    args.renew_on_progress = True
long_pause = args.long_pause or args.confirm_window or args.renew_on_progress
per_base = args.per_base or long_pause
name = "mis95-rate-pause" if args.native_rate else "mis95-renewable-pause" if args.renew_on_progress else "mis95-confirmed-pause" if args.confirm_window else "mis95-gpu-probe" if long_pause else "mis95-base-share" if per_base else "mis95-gpu-share"
helpers = ["gpu-share.cjs", "base-share.cjs"] if per_base else ["gpu-share.cjs"]
original = (engine / source / live).read_bytes()
assert original == (release / backend / live).read_bytes()
for helper in helpers:
    assert not (engine / source / helper).exists() and not (release / backend / helper).exists()
eol = b"\r\n" if b"\r\n" in original else b"\n"
changed = original


def replace(before, after):
    global changed
    before = before.encode()
    assert changed.count(before) == 1, before
    changed = changed.replace(before, after.encode().replace(b"\n", eol))


imports = ("const { attachBaseShares, observeBaseShare } = require('./base-share.cjs');"
           if per_base else "const { GpuShare } = require('./gpu-share.cjs');")
replace("class LiveGeneration extends", imports + "\nclass LiveGeneration extends")
observe = ("observeBaseShare(job, row, this.core, performance.now());" if per_base
           else "job.gpuShare?.observe(row.key, row.role, row.result.effort > job.msg.baseEffort, performance.now());")
replace("if(job&&!this.stopped(job))this.emit(job,{type:'candidate',board:row.board,result:row.result,role:row.role});",
        """if (job && !this.stopped(job)) {
    """ + observe + """
    this.emit(job,{type:'candidate',board:row.board,result:row.result,role:row.role});
   }""")
if per_base:
    replace("this.jobs=[...this.entries.values()];", "this.jobs=[...this.entries.values()];\n  if (this.useGpu) attachBaseShares(this.jobs,performance.now());\n  ")
else:
    replace("next.push(job);", """if (this.useGpu && job.msg.baseEffort > 0 && job.base.w*job.base.h <= 512) {
    job.gpuShare = new GpuShare(performance.now());
   }
   next.push(job);""")
replace("const list=this.contexts[role],limit=", "const now = performance.now();\n  const list=this.contexts[role],limit=")
if args.renew_on_progress:
    replace("const list=this.contexts[role],limit=", """if (role==='gpu' && this.jobs.length && this.jobs.every(job => job.gpuShare && job.gpuShare.paused(now))) {
   if (!this.gpuRecheck && !this.closing) {
    const next = Math.min(...this.jobs.map(job => job.gpuShare.probeUntil));
    this.gpuRecheck = setTimeout(() => { this.gpuRecheck = null; if (!this.closing) this.kick(); }, Math.max(1,Math.ceil(next-now)));
    this.gpuRecheck.unref();
   }
   continue;
  }
  const list=this.contexts[role],limit=""")
    replace("rebalance(){", "rebalance(){clearTimeout(this.gpuRecheck);this.gpuRecheck=null;")
    replace("close(){if(this.closing)", "close(){clearTimeout(this.gpuRecheck);this.gpuRecheck=null;if(this.closing)")
elif long_pause:
    replace("const list=this.contexts[role],limit=",
            "if (role==='gpu' && this.jobs.every(job => job.gpuShare && now<job.gpuShare.reducedUntil)) continue;\n  const list=this.contexts[role],limit=")
replace("role==='cpu'||c.job.baseline", "role==='cpu'||(c.job.baseline && (!c.job.gpuShare || c.job.gpuShare.allows(c.index, now)))")
patch = here / (name + ".patch")
edits = {source / live: (original, changed)}
updates = {backend / live: changed}
if args.native_rate:
    session = "generation-session.cjs"
    initial = (engine / source / session).read_bytes()
    assert initial == (release / backend / session).read_bytes()
    marker = b"this.stats.cpu_assessments++;return this.pool.request"
    assert initial.count(marker) == 1
    counted = initial.replace(marker, b"this.stats.cpu_assessments++;if(c.job.gpuShare)c.job.gpuShare.nativeCalls++;return this.pool.request")
    edits[source / session] = (initial, counted)
    updates[backend / session] = counted
for helper in helpers:
    data = (here / helper).read_bytes()
    if args.renew_on_progress and helper == "gpu-share.cjs":
        data = (here / "gpu-share-renewal.cjs").read_bytes()
        if args.native_rate:
            newline = b"\r\n" if b"\r\n" in data else b"\n"
            for old, replacement in [
                (b"this.capacity = maximumBoards;", [b"this.capacity = maximumBoards;",
                    b"    this.windowStarted = now;", b"    this.nativeCalls = 0;",
                    b"    this.lowRateWindows = 0;", b"    this.fastWindows = 0;"]),
                (b"const productive = timely && this.cpu >= 8;", [
                    b"const nativePerSecond = this.nativeCalls * 1000 / (now - this.windowStarted);",
                    b"    this.windowStarted = now;", b"    this.nativeCalls = 0;",
                    b"    if (nativePerSecond >= 64) this.fastWindows++;",
                    b"    else if (timely && this.cpu >= 8) this.lowRateWindows++;",
                    b"    const productive = timely && this.cpu >= 8 && nativePerSecond >= 64;"]),
            ]:
                assert data.count(old) == 1
                data = data.replace(old, newline.join(replacement))
    elif args.renew_on_progress and helper == "base-share.cjs":
        condition = b"now>=job.gpuShare.reducedUntil && "
        assert data.count(condition) == 1
        limit = b"job.gpuShare.seen.size<128"
        assert data.count(limit) == 1
        data = data.replace(condition, b"").replace(limit, b"job.gpuShare.seen.size<job.gpuShare.capacity")
    elif long_pause and helper == "gpu-share.cjs":
        assert data.count(b"const reducedMs = 3000;") == data.count(b"const reducedStreams = 2;") == 1
        data = data.replace(b"const reducedMs = 3000;", b"const reducedMs = 10000;")
        data = data.replace(b"const reducedStreams = 2;", b"const reducedStreams = 0;")
        if args.confirm_window:
            initial = b"this.reductions = 0;"
            decision = b"const reduce = this.cpu >= 8 && this.cpu >= 8 * Math.max(1, this.gpu);"
            assert data.count(initial) == data.count(decision) == 1
            data = data.replace(initial, initial + eol + b"    this.previousDominant = false;")
            data = data.replace(decision, eol.join([
                b"const dominant = now < this.probeUntil + probeMs && this.cpu >= 8 && this.cpu >= 8 * Math.max(1, this.gpu);",
                b"      const reduce = this.previousDominant && dominant;",
                b"      this.previousDominant = dominant && !reduce;",
            ]))
    edits[source / helper] = (None, data)
    updates[backend / helper] = data
write_verified_patch(root, patch, edits)
print(patch if args.patch_only else build_preview(root, release, name, updates))
