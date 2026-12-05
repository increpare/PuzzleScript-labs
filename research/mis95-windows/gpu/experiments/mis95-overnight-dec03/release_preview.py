"""Verify source patches and materialize private previews of the Windows release."""
import difflib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time


def write_verified_patch(root, patch, edits):
    """Map each source path to its original bytes (or None for additions) and replacement."""
    diff = []
    with tempfile.TemporaryDirectory(dir=root / "tmp") as name:
        checkout = Path(name)
        for path, (before, after) in edits.items():
            path = Path(path)
            assert not path.is_absolute() and ".." not in path.parts
            relative = path.as_posix()
            if before is not None:
                (checkout / path).parent.mkdir(parents=True, exist_ok=True)
                (checkout / path).write_bytes(before)
            diff.extend(difflib.diff_bytes(difflib.unified_diff, (before or b"").splitlines(True), after.splitlines(True),
                ("a/" + relative).encode() if before is not None else b"/dev/null", ("b/" + relative).encode()))
        patch.write_bytes(b"".join(diff))
        subprocess.run(["git", "init", "-q", name], check=True)
        subprocess.run(["git", "-C", name, "apply", str(patch)], check=True)
        for path, (_, after) in edits.items():
            assert (checkout / path).read_bytes() == after


def link_or_copy(a, b):
    try:
        os.link(a, b)
    except OSError:
        shutil.copyfile(a, b)
    return b


def build_preview(root, release, name, updates):
    destination = root / "build" / name
    assert destination.resolve().parent == (root / "build").resolve()
    before = {}
    for path in updates:
        assert not path.is_absolute() and ".." not in path.parts
        before[path] = (release / path).read_bytes() if (release / path).exists() else None
    if not destination.exists():
        with tempfile.TemporaryDirectory(dir=destination.parent) as temp:
            stage = Path(temp) / name
            out = stage / "win-unpacked"
            shutil.copytree(release, out, copy_function=link_or_copy)
            for path, data in updates.items():
                target = out / path
                with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as new:
                    new.write(data)
                os.replace(new.name, target)
                if path.suffix in [".js", ".cjs"]:
                    subprocess.run(["node", "--check", str(target)], check=True)
            assert stage.resolve().is_relative_to((root / "build").resolve())
            for attempt in range(6):
                try:
                    stage.rename(destination)
                    break
                except PermissionError:
                    if attempt == 5 or destination.exists():
                        raise
                    # Windows readers can briefly hold handles on newly checked files.
                    time.sleep(0.25 * (attempt + 1))
    for path, data in updates.items():
        assert (destination / "win-unpacked" / path).read_bytes() == data
        if before[path] is None:
            assert not (release / path).exists()
        else:
            assert (release / path).read_bytes() == before[path]
    return destination
