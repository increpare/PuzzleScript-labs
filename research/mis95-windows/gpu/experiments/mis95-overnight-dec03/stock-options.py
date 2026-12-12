"""Transfer the two JavaScript experiments to a copy of the released backend."""
from __future__ import annotations

import difflib
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess


here = Path(__file__).resolve().parent
project = here.parents[2]
upstream = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
work = project / "tmp/mis95-overnight-dec03"
baseline = upstream / "release/mis/win-unpacked"
base = baseline / "resources/app/backend"
private = project / "build/mis95-stock-options"
stage = private.with_name(f"{private.name}.assembling-{os.getpid()}")
assert not private.exists() and not stage.exists()


def clone(source: str, dest: str) -> str:
    try:
        os.link(source, dest)
    except OSError:
        shutil.copyfile(source, dest)
    return dest


def atomic(path: Path, data: bytes) -> None:
    temp = path.with_name(path.name + ".new")
    temp.write_bytes(data)
    os.replace(temp, path)


def backend(name: str) -> Path:
    return project / "build" / name / "win-unpacked/resources/app/backend"


def delta(name: str, before: str, after: str, original: bytes) -> bytes:
    """Transplant just the experiment's edits using unique complete source lines."""
    old = (backend(before) / name).read_bytes().splitlines(keepends=True)
    new = (backend(after) / name).read_bytes().splitlines(keepends=True)
    # Work backwards so earlier insertion positions cannot shift later patches.
    for tag, i, j, a, b in reversed(difflib.SequenceMatcher(None, old, new, autojunk=False).get_opcodes()):
        if tag == "equal":
            continue
        # Include the previous original line to anchor pure insertions.
        start = i - 1 if i else 0
        anchor = b"".join(old[start:j])
        assert anchor and original.count(anchor) == 1, (name, tag, i, j)
        original = original.replace(anchor, b"".join(old[start:i] + new[a:b]), 1)
    return original


changes: dict[str, bytes] = {}
for name, first, last in [
    ("mis/gpu-assistant.cjs", "mis95-adaptive", "mis95-routing"),
    ("tools/async-mis-generator.cjs", "mis95-routing", "mis95-parents"),
    ("mis/fair-generation.cjs", "mis95-routing", "mis95-parents"),
]:
    changes[name] = delta(name, first, last, (base / name).read_bytes())

live_name = "mis/live-generation.cjs"
live = (base / live_name).read_bytes()
old_callback = b"if(job&&!this.stopped(job))this.emit(job,{type:'candidate',board:row.board,result:row.result,role:row.role});"
assert live.count(old_callback) == 1
changes[live_name] = live.replace(old_callback, b"""if(job&&!this.stopped(job)){
   job.parentArchive?.observe(row.board,row.result,row.key);
   this.emit(job,{type:'candidate',board:row.board,result:row.result,role:row.role});
  }""")
for name in ["mis/parent-archive.cjs", "mis/gpu-board-projection.cjs"]:
    assert not (base / name).exists()
    changes[name] = (here / Path(name).name).read_bytes()
manifest_file = "assets-manifest.json"
manifest = json.loads((base / manifest_file).read_bytes())
assert not set(changes).intersection(manifest["files"]), "Review the release's generated asset manifest"

diff: list[bytes] = []
prefix = "desktop/mis/backend/"
for name, contents in sorted(changes.items()):
    rel = prefix + name
    upstream_file = upstream / rel
    previous = (base / name).read_bytes() if (base / name).exists() else b""
    assert (upstream_file.read_bytes() if upstream_file.exists() else b"") == previous, name
    diff.append(f"diff --git a/{rel} b/{rel}\n".encode())
    if not upstream_file.exists():
        diff.append(b"new file mode 100644\n")
    for line in difflib.diff_bytes(difflib.unified_diff, previous.splitlines(keepends=True),
                contents.splitlines(keepends=True), ("a/" + rel).encode() if upstream_file.exists() else b"/dev/null",
                ("b/" + rel).encode()):
        diff.append(line if line.endswith(b"\n") else line + b"\n\\ No newline at end of file\n")

patch = here / "mis95-generator-options.patch"
patch.write_bytes(b"".join(diff))
verification = work / f"stock-patch-check-{os.getpid()}"
for name in changes:
    source = base / name
    if source.is_file():
        target = verification / prefix / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
# Give Git this disposable root, so it cannot discover the outer project.
subprocess.run(["git", "init", "-q", str(verification)], check=True)
subprocess.run(["git", "-C", str(verification), "apply", "--check", str(patch)], check=True)
subprocess.run(["git", "-C", str(verification), "apply", str(patch)], check=True)
for name, contents in changes.items():
    assert (verification / prefix / name).read_bytes() == contents, name

shutil.copytree(baseline, stage / "win-unpacked", copy_function=clone)
target_backend = stage / "win-unpacked/resources/app/backend"
for name, contents in changes.items():
    # Break copied hard links before modifying any resource.
    atomic(target_backend / name, contents)
for name, digest in manifest["files"].items():
    assert hashlib.sha256((target_backend / name).read_bytes()).hexdigest() == digest, name
stage.rename(private)
print(patch)
print(private)
