"""Build a stock-helper preview with independent GPU replica seeds."""
import difflib
import os
from pathlib import Path
import shutil
import subprocess

here = Path(__file__).resolve().parent
project = here.parents[2]
upstream = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
name = "desktop/mis/backend/mis/live-generation.cjs"
resource = "win-unpacked/resources/app/backend/mis/live-generation.cjs"
source = project / "build/mis95-editor-stock"
dest = project / "build/mis95-editor-streams"
before = b"((job.msg.seed>>>0)+index*7919+0x9e3779b9)>>>0"
# Two additive strides of 7919 formerly made GPU stream (slot, index) depend
# only on slot+index. Multiplication by this odd constant permutes 32-bit words.
after = b"((job.msg.seed>>>0)+Math.imul(index,0x9e3779b9)+0x85ebca6b)>>>0"
orig = (upstream / name).read_bytes()
assert orig.count(before) == 1
patch = here / "mis95-independent-gpu-seeds.patch"
patch.write_bytes(b"".join(difflib.diff_bytes(difflib.unified_diff, orig.splitlines(True),
    orig.replace(before, after).splitlines(True), ("a/" + name).encode(), ("b/" + name).encode())))
test = project / "tmp/mis95-overnight-dec03" / f"stream-patch-check-{os.getpid()}"
base = test / name
base.parent.mkdir(parents=True)
base.write_bytes(orig)
subprocess.run(["git", "init", "-q", str(test)], check=True)
subprocess.run(["git", "-C", str(test), "apply", "--check", str(patch)], check=True)
subprocess.run(["git", "-C", str(test), "apply", str(patch)], check=True)
assert base.read_bytes() == orig.replace(before, after)
def copy(a, b):
    try:
        os.link(a, b)
    except OSError:
        shutil.copyfile(a, b)
    return b
old = (source / resource).read_bytes()
assert old.count(before) == 1
new = old.replace(before, after)
if not dest.exists():
    stage = dest.with_name(dest.name + f".assembling-{os.getpid()}")
    shutil.copytree(source / "win-unpacked", stage / "win-unpacked", copy_function=copy)
    output = stage / resource
    temp = output.with_name(output.name + ".new")
    temp.write_bytes(new)
    os.replace(temp, output)
    subprocess.run(["node", "--check", str(output)], check=True)
    stage.rename(dest)
assert (dest / resource).read_bytes() == new
print(dest)
