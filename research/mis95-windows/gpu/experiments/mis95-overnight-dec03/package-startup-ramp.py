"""Screen a quarter-second GPU admission ramp with and without later pacing."""
import argparse
import os
from pathlib import Path
from release_preview import build_preview, write_verified_patch

here = Path(__file__).resolve().parent
root = here.parents[2]
product = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
release = product / "release/mis/win-unpacked"
src = Path("desktop/mis/backend/mis")
backend = Path("resources/app/backend/mis")
live = "live-generation.cjs"
parser = argparse.ArgumentParser()
parser.add_argument("--with-probe", action="store_true")
parser.add_argument("--patch-only", action="store_true")
args = parser.parse_args()
name = "mis95-probe-ramp" if args.with_probe else "mis95-startup-ramp"
base = root / "build/mis95-gpu-probe/win-unpacked" if args.with_probe else release
original = (product / src / live).read_bytes()
assert (release / backend / live).read_bytes() == original
changed = (base / backend / live).read_bytes()
eol = b"\r\n" if b"\r\n" in changed else b"\n"


def insert(before, after):
    global changed
    before = before.encode()
    assert changed.count(before) == 1, before
    changed = changed.replace(before, after.encode().replace(b"\n", eol))


insert("async edit(owner,messages){assert(!this.closed);", """async edit(owner,messages){assert(!this.closed);
  const wasIdle = this.entries.size === 0;
  """)
tail = "for(const j of next)this.entries.set(j.msg.id,j);"
insert(tail, tail + """
  if (!this.entries.size || next.some(job => job.msg.parents==='elite')) {
    clearTimeout(this.gpuStartupTimer);
    this.gpuStartupUntil = 0;
  } else if (wasIdle && this.useGpu && next.some(job => job.base.w*job.base.h <= 512)) {
    this.gpuStartupUntil = performance.now() + 250;
    this.gpuStartupTimer = setTimeout(() => this.kick(), 250);
    this.gpuStartupTimer.unref();
  }""")
insert("limit=role==='cpu'?this.workers:512", "limit=role==='cpu'?this.workers:(performance.now()<this.gpuStartupUntil?32:512)")
insert("await this.edits;for(const j of this.entries.values())", "await this.edits;clearTimeout(this.gpuStartupTimer);for(const j of this.entries.values())")
changes = {src / live: (original, changed)}
updates = {backend / live: changed}
if args.with_probe:
    for helper in ("gpu-share.cjs", "base-share.cjs"):
        assert not (product / src / helper).exists() and not (release / backend / helper).exists()
        data = (base / backend / helper).read_bytes()
        changes[src / helper] = (None, data)
        updates[backend / helper] = data
patch = here / (name + ".patch")
write_verified_patch(root, patch, changes)
print(patch if args.patch_only else build_preview(root, release, name, updates))
