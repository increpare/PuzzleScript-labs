"""Build private previews that stagger the initial Auto transform on GPU replicas."""
import difflib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile


here = Path(__file__).resolve().parent
root = here.parents[2]
engine = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
release = engine / "release/mis/win-unpacked"
backend = Path("resources/app/backend/mis")
filename = "fair-generation.cjs"
relative = Path("desktop/mis/backend/mis") / filename
original = (engine / relative).read_bytes()
newline = b"\r\n" if b"\r\n" in original else b"\n"
insertion = b"  const msg=c.job.msg;" + newline
before = b"program:c.job.programs[0].program,programs:c.job.programs.length>1?c.job.programs:null"
after = b"program:programs[0].program,programs:programs.length>1?programs:null"
setup = newline.join([
    b"  // Each Auto preset gets early samples while the GPU replicas warm up.",
    b"  let programs = c.job.programs;",
    b"  if (programs.length > 1) {",
    b"    const offset = (c.index - 1 + (msg.seed >>> 0) % programs.length) % programs.length;",
    b"    if (offset) programs = programs.slice(offset).concat(programs.slice(0, offset));",
    b"  }",
    b"",
])
assert original.count(insertion) == original.count(before) == 1
changed = original.replace(insertion, insertion + setup).replace(before, after)
patch = here / "mis95-stagger-auto-presets.patch"
patch.write_bytes(b"".join(difflib.diff_bytes(
    difflib.unified_diff, original.splitlines(True), changed.splitlines(True),
    ("a/" + relative.as_posix()).encode(), ("b/" + relative.as_posix()).encode(),
)))


def link_or_copy(src, dst):
    try:
        os.link(src, dst)
    except OSError:
        shutil.copyfile(src, dst)
    return dst


def replace_private(file, data):
    # Other package files may share their inode with the original release.
    with tempfile.NamedTemporaryFile(dir=file.parent, delete=False) as temp:
        temp.write(data)
    os.replace(temp.name, file)
    subprocess.run(["node", "--check", str(file)], check=True)


seed_file = "live-generation.cjs"
seed_original = (release / backend / seed_file).read_bytes()
seed_patch = here / "mis95-independent-gpu-seeds.patch"
with tempfile.TemporaryDirectory(dir=root / "tmp") as name:
    check = Path(name)
    checkout = check / relative.parent
    checkout.mkdir(parents=True)
    (checkout / filename).write_bytes(original)
    (checkout / seed_file).write_bytes(seed_original)
    subprocess.run(["git", "init", "-q", name], check=True)
    subprocess.run(["git", "-C", name, "apply", str(patch), str(seed_patch)], check=True)
    assert (checkout / filename).read_bytes() == changed
    seed_changed = (checkout / seed_file).read_bytes()

assert (release / backend / filename).read_bytes() == original
variants = [
    ("mis95-presets-seed-control", original, seed_changed),
    ("mis95-presets", changed, seed_original),
    ("mis95-seeds-presets", changed, seed_changed),
]
for target, presets, seeds in variants:
    dest = root / "build" / target
    if not dest.exists():
        stage = Path(tempfile.mkdtemp(prefix=target + "-", dir=dest.parent))
        package = stage / "win-unpacked"
        shutil.copytree(release, package, copy_function=link_or_copy)
        if presets != original:
            replace_private(package / backend / filename, presets)
        if seeds != seed_original:
            replace_private(package / backend / seed_file, seeds)
        stage.rename(dest)
    assert (dest / "win-unpacked" / backend / filename).read_bytes() == presets
    assert (dest / "win-unpacked" / backend / seed_file).read_bytes() == seeds
    print(dest)
assert (release / backend / filename).read_bytes() == original
assert (release / backend / seed_file).read_bytes() == seed_original
