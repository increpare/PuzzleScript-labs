"""Combine the individually measured release-relative changes for the factorial study."""
import argparse
import hashlib
import json
import os
from pathlib import Path
from release_preview import build_preview, write_verified_patch

parser = argparse.ArgumentParser()
parser.add_argument("--patch-only", action="store_true")
args = parser.parse_args()
here = Path(__file__).resolve().parent
root = here.parents[2]
product = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
release = product / "release/mis/win-unpacked"
build = root / "build"
backend = Path("resources/app/backend")
engine_source = Path("src/js/mis/mis_core.js")
source_dir = Path("desktop/mis/backend/mis")
audit_dir = root / "tmp/mis95-overnight-dec03"
audits = sorted(audit_dir.glob("windows-release-audit-*.json"))
assert audits, "Verify component previews before combining them."
audit = json.loads(audits[-1].read_text(encoding="utf-8"))
assert audit["passed"] and Path(audit["release"]) == release

components = {
    "independent": ("mis95-presets-seed-control", source_dir / "live-generation.cjs", [backend / "mis/live-generation.cjs"]),
    "eight": ("mis95-eight-producers", source_dir / "desktop-backend.cjs", [backend / "mis/desktop-backend.cjs"]),
    "word": ("mis95-word-scan", engine_source, [backend / "engine" / engine_source, Path("resources/app/web/js/mis/mis_core.js")]),
}
for choices in [("eight", "independent"), ("word", "independent"), ("word", "eight"), ("word", "eight", "independent")]:
    name = "mis95-" + "-".join(choices)
    edits, updates = {}, {}
    for choice in choices:
        component, source, paths = components[choice]
        original = (product / source).read_bytes()
        snapshot = audit["previews"][component]
        assert snapshot["expected"]
        for file in paths:
            changed = (build / component / "win-unpacked" / file).read_bytes()
            assert (release / file).read_bytes() == original
            assert hashlib.sha256(changed).hexdigest() == snapshot["differences"][file.as_posix()]
            if source in edits:
                assert edits[source] == (original, changed)
            edits[source] = (original, changed)
            updates[file] = changed
        if choice == "word":
            manifest = backend / "assets-manifest.json"
            data = (build / component / "win-unpacked" / manifest).read_bytes()
            assert hashlib.sha256(data).hexdigest() == snapshot["differences"][manifest.as_posix()]
            updates[manifest] = data
    patch = here / (name + ".patch")
    write_verified_patch(root, patch, edits)
    print(patch if args.patch_only else build_preview(root, release, name, updates))
