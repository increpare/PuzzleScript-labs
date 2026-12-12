"""Verify the shipped Windows files and identify exactly what changed in each preview."""
import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path

root = Path(__file__).resolve().parents[3]
product = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
release = product / "release/mis/win-unpacked"
work = root / "tmp/mis95-overnight-dec03"
backend = "resources/app/backend/"
mis = backend + "mis/"
variants = {
    "mis95-presets-seed-control": {mis + "live-generation.cjs"},
    "mis95-eight-producers": {mis + "desktop-backend.cjs"},
    "mis95-gpu-probe": {mis + file for file in ("live-generation.cjs", "gpu-share.cjs", "base-share.cjs")},
    "mis95-word-scan": {backend + "assets-manifest.json", backend + "engine/src/js/mis/mis_core.js", "resources/app/web/js/mis/mis_core.js"},
    "mis95-base-anchors": {backend + "assets-manifest.json", backend + "engine/src/js/mis/mis_core.js", "resources/app/web/js/mis/mis_core.js"},
    "mis95-single-object": {backend + "assets-manifest.json", backend + "engine/src/js/mis/mis_core.js", "resources/app/web/js/mis/mis_core.js"},
    "mis95-completed-assessments": {mis + "gpu-generation.cjs", mis + "completed-assessments.cjs"},
    "mis95-startup-ramp": {mis + "live-generation.cjs"},
    "mis95-probe-ramp": {mis + file for file in ("live-generation.cjs", "gpu-share.cjs", "base-share.cjs")},
    "mis95-confirmed-pause": {mis + file for file in ("live-generation.cjs", "gpu-share.cjs", "base-share.cjs")},
    "mis95-renewable-pause": {mis + file for file in ("live-generation.cjs", "gpu-share.cjs", "base-share.cjs")},
    "mis95-rate-pause": {mis + file for file in ("live-generation.cjs", "gpu-share.cjs", "base-share.cjs", "generation-session.cjs")},
}
for components in [("eight", "independent"), ("word", "independent"), ("word", "eight"), ("word", "eight", "independent")]:
    packages = {"eight": "mis95-eight-producers", "independent": "mis95-presets-seed-control", "word": "mis95-word-scan"}
    variants["mis95-" + "-".join(components)] = set.union(*(variants[packages[name]] for name in components))
variants["mis95-first-cards"] = {backend+"assets-manifest.json", backend+"engine/src/js/mis/mis_app.js", "resources/app/web/js/mis/mis_app.js"}
variants["mis95-first-cards-combined"] = variants["mis95-first-cards"] | variants["mis95-word-eight-independent"]


def files(folder):
    return {f.relative_to(folder).as_posix(): f for f in folder.rglob("*") if f.is_file()}


def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def audit():
    if (work / "gpu-owner.json").exists() or (work / "night-supervisor.json").exists():
        raise RuntimeError("Run the release audit between Windows benchmark batches.")
    shipped = files(release)
    hashes = {name: digest(file) for name, file in sorted(shipped.items())}
    manifest = json.loads(shipped[backend + "assets-manifest.json"].read_text("utf-8"))
    mismatches = [name for name, value in manifest["files"].items() if hashes.get(backend + name) != value]
    earlier = sorted(work.glob("windows-release-audit-*.json"))
    previous = hashes
    known_previews = {}
    for index, file in enumerate(earlier):
        record = json.loads(file.read_text("utf-8"))
        if index == 0:
            previous = record["releaseFiles"]
        for variant, data in record["previews"].items():
            if data["expected"]:
                known_previews.setdefault(variant, (file.name, data["differences"]))
    previews = {}
    for variant, expected in variants.items():
        directory = root / "build" / variant / "win-unpacked"
        if not directory.exists():
            continue
        copy = files(directory)
        changed = dict.fromkeys(sorted(hashes.keys() - copy.keys()), "missing")
        for name, file in sorted(copy.items()):
            if name in shipped and file.samefile(shipped[name]):
                continue
            value = digest(file)
            if hashes.get(name) != value:
                changed[name] = value
        assets = json.loads(copy[backend + "assets-manifest.json"].read_text("utf-8"))["files"]
        asset_errors = sorted(name for name in assets.keys() | manifest["files"].keys()
                              if name not in assets or name not in manifest["files"] or
                              assets[name] != changed.get(backend + name, hashes.get(backend + name)))
        first_file, first_changes = known_previews.get(variant, (None, changed))
        preview_drift = sorted(name for name in first_changes.keys() | changed.keys()
                               if first_changes.get(name) != changed.get(name))
        previews[variant] = {"files": len(copy), "differences": changed, "firstReceipt": first_file,
                             "changedSinceFirstPreview": preview_drift, "manifestMismatches": asset_errors,
                             "expected": set(changed) == expected and "missing" not in changed.values()
                             and not preview_drift and not asset_errors}
    drift = sorted(name for name in previous.keys() | hashes.keys() if previous.get(name) != hashes.get(name))
    now = datetime.now(timezone.utc)
    receipt = {"time": now.isoformat(), "release": str(release), "releaseFiles": hashes,
               "assetsRevision": manifest["authority"]["revision"], "manifestEntries": len(manifest["files"]),
               "manifestMismatches": mismatches, "firstReceipt": earlier[0].name if earlier else None,
               "changedSinceFirstAudit": drift, "previews": previews,
               "passed": not drift and not mismatches and all(p["expected"] for p in previews.values())}
    output = work / ("windows-release-audit-" + now.strftime("%Y%m%dT%H%M%S%fZ") + ".json")
    temp = output.with_suffix(".tmp")
    temp.write_text(json.dumps(receipt, indent=2), encoding="utf-8")
    temp.replace(output)
    print(output, len(hashes), "release files,", len(previews), "previews,", "passed" if receipt["passed"] else "discrepancies")
    return receipt["passed"]


if __name__ == "__main__":
    raise SystemExit(0 if audit() else 1)
