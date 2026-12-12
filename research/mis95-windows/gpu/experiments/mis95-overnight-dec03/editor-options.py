"""Build private previews from the two validated generator packages."""
import difflib
import os
from pathlib import Path
import shutil
import subprocess

here = Path(__file__).resolve().parent
project = here.parents[2]
upstream = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
released = upstream / "release/mis/win-unpacked/resources/app"
files = {"desktop/mis/preload.cjs": "preload.cjs", "src/js/mis/mis_app.js": "web/js/mis/mis_app.js"}
changes = {}
for name, resource in files.items():
    original = (upstream / name).read_bytes()
    assert original == (released / resource).read_bytes(), resource
    edits = ([(b"  diagnostics: ()", b"  eliteParents: process.env.MIS95_EDITOR_ELITE === '1',\n  diagnostics: ()")]
             if resource == "preload.cjs" else [
                 (b"\t\tconst baseKey = boardIdentity(base);\n\t\tconst session", b"\t\tconst baseKey = boardIdentity(base);\n\t\tconst eliteParents = app.backendPref === 'native' && window.misNativeBackend?.eliteParents === true;\n\t\tconst session"),
                 (b"[prog], base, { ruleQuantity: app.ruleQuantity }),", b"[prog], base, { ruleQuantity: app.ruleQuantity, repeated: eliteParents }),"),
                 (b"\t\t\tgoals: selectedGoals,", b"\t\t\tparents: eliteParents ? 'elite' : undefined,\n\t\t\tgoals: selectedGoals,")])
    contents = original
    for before, after in edits:
        assert contents.count(before) == 1, (name, before)
        contents = contents.replace(before, after)
    changes[name] = (original, contents)

def link_or_copy(a, b):
    try:
        os.link(a, b)
    except OSError:
        shutil.copyfile(a, b)
    return b

patch = here / "mis95-editor-parents.patch"
patch.write_bytes(b"".join(line for name, (old, new) in changes.items() for line in
    difflib.diff_bytes(difflib.unified_diff, old.splitlines(True), new.splitlines(True),
                       ("a/" + name).encode(), ("b/" + name).encode())))
test = project / "tmp/mis95-overnight-dec03" / f"editor-patch-check-{os.getpid()}"
for name, (original, _) in changes.items():
    dest = test / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(original)
subprocess.run(["git", "init", "-q", str(test)], check=True)
subprocess.run(["git", "-C", str(test), "apply", "--check", str(patch)], check=True)
subprocess.run(["git", "-C", str(test), "apply", str(patch)], check=True)
for name, (_, expected) in changes.items():
    assert (test / name).read_bytes() == expected

for source, target in [("mis95-parents", "mis95-editor"), ("mis95-stock-options", "mis95-editor-stock")]:
    dest = project / "build" / target
    if dest.exists():
        for name, (_, expected) in changes.items():
            assert (dest / "win-unpacked/resources/app" / files[name]).read_bytes() == expected
        continue
    stage = dest.with_name(target + f".assembling-{os.getpid()}")
    shutil.copytree(project / "build" / source / "win-unpacked", stage / "win-unpacked", copy_function=link_or_copy)
    for name, (old, new) in changes.items():
        resource = stage / "win-unpacked/resources/app" / files[name]
        assert resource.read_bytes() == old
        temp = resource.with_name(resource.name + ".new")
        temp.write_bytes(new)
        os.replace(temp, resource)
        subprocess.run(["node", "--check", str(resource)], check=True)
    stage.rename(dest)
    print(dest)
