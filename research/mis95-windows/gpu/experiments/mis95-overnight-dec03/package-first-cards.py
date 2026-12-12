"""Verify and package priority rendering at the first and fourth harder suggestions."""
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
source = Path("src/js/mis/mis_app.js")
resource = Path("resources/app")
copies = [resource / "web/js/mis/mis_app.js", resource / "backend/engine" / source]
original = (product / source).read_bytes()
eol = b"\r\n" if b"\r\n" in original else b"\n"
changed = original


def replace(before, after):
    global changed
    before = before.encode().replace(b"\n", eol)
    assert changed.count(before) == 1
    changed = changed.replace(before, after.encode().replace(b"\n", eol))


replace("if (result.effort > cur) { session.interesting++; }",
        "const harder = result.effort > cur;\n\t\tif (harder) session.interesting++;")
replace("if (ws.levelIndex === app.levelIndex) scheduleCards();",
        "if (ws.levelIndex === app.levelIndex) scheduleCards(harder && (session.interesting === 1 || session.interesting === 4));")
replace("""function scheduleCards() {
		if (scheduleCards.t) return;
		scheduleCards.t = setTimeout(function () { scheduleCards.t = null; renderCards(true); }, 200);
	}""", """function scheduleCards(prompt) {
		if (scheduleCards.t) {
			if (!prompt || scheduleCards.prompt) return;
			clearTimeout(scheduleCards.t);
		}
		scheduleCards.prompt = !!prompt;
		scheduleCards.t = setTimeout(function () {
			scheduleCards.t = null;
			scheduleCards.prompt = false;
			renderCards(true);
		}, prompt ? 16 : 200);
	}""")
patch = here / "mis95-first-cards.patch"
write_verified_patch(root, patch, {source: (original, changed)})
manifest = resource / "backend/assets-manifest.json"
key = "engine/" + source.as_posix()
for base, name in [(release, "mis95-first-cards"), (root / "build/mis95-word-eight-independent/win-unpacked", "mis95-first-cards-combined")]:
    assert all((base / p).read_bytes() == original for p in copies)
    data = json.loads((base / manifest).read_text(encoding="utf-8"))
    assert data["files"][key] == hashlib.sha256(original).hexdigest()
    data["files"][key] = hashlib.sha256(changed).hexdigest()
    updates = {p: changed for p in copies}
    updates[manifest] = json.dumps(data, indent=2, ensure_ascii=False).encode()
    if not args.patch_only:
        print(build_preview(root, base, name, updates))
print(patch)
