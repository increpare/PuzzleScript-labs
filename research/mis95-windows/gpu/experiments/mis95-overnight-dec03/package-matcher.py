"""Prepare and verify the single-cell matcher preview from the Windows release."""
import argparse
import hashlib
import json
import os
from pathlib import Path
from release_preview import build_preview, write_verified_patch

here = Path(__file__).resolve().parent
root = here.parents[2]
product = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
release = product / "release/mis/win-unpacked"
source = Path("src/js/mis/mis_core.js")
resource = Path("resources/app")
copies = [resource / "web/js/mis/mis_core.js", resource / "backend/engine" / source]
original = (product / source).read_bytes()
assert all((release / copy).read_bytes() == original for copy in copies)
eol = b"\r\n" if b"\r\n" in original else b"\n"
marker = b"\t// All anchors (tile list)"
assert original.count(marker) == 1
function = """
	// Most authored single-cell patterns on a one-word board reduce to required
	// and forbidden bits. Build the masks once per scan, preserving tile order.
	function singleWordMatches(board, terms) {
		let required = 0, forbidden = 0;
		for (const term of terms) {
			const needsAlternatives = term.neg ? term.kind === 'aggregate' : term.kind !== 'aggregate';
			if (term.ids.length !== 1 && needsAlternatives) return null;
			let mask = 0;
			for (const id of term.ids) {
				if (!Number.isInteger(id) || id < 0 || id >= 32) return null;
				mask |= 1 << id;
			}
			if (term.neg) forbidden |= mask;
			else required |= mask;
		}
		const matches = [];
		for (let tile = 0; tile < board.w * board.h; tile++) {
			const word = board.cells[tile];
			if ((word & required) === required && (word & forbidden) === 0) matches.push([tile]);
		}
		return matches;
	}

""".lstrip("\n").encode().replace(b"\n", eol)
changed = original.replace(marker, function + marker)
signature = b"\tfunction findPatternMatches(board, pattern, dirs, stride) {"
assert changed.count(signature) == 1
changed = changed.replace(signature, signature + """
		if (stride === 1 && pattern.length === 1 && dirs.length) {
			const matches = singleWordMatches(board, pattern[0]);
			if (matches !== null) return matches;
		}""".encode().replace(b"\n", eol))
parser = argparse.ArgumentParser()
variants = parser.add_mutually_exclusive_group()
variants.add_argument("--all-patterns", action="store_true")
variants.add_argument("--base-anchors", action="store_true")
variants.add_argument("--single-object", action="store_true")
parser.add_argument("--patch-only", action="store_true")
options = parser.parse_args()
all_patterns = options.all_patterns
variant = "mis95-word-scan" if all_patterns else "mis95-single-cell-masks"
if all_patterns:
    scan = (here / "matcher-word-scan.inc.js").read_text().encode().replace(b"\n", eol)
    changed = original.replace(marker, scan + eol + marker)
    changed = changed.replace(signature, signature + """
		if (stride === 1 && pattern.length && dirs.length) {
			const matches = findWordPatternMatches(board, pattern, dirs);
			if (matches !== null) return matches;
		}""".encode().replace(b"\n", eol))
if options.base_anchors:
    variant = "mis95-base-anchors"
    helper = (here / "matcher-base-anchors.inc.js").read_text().encode().replace(b"\n", eol)
    changed = original.replace(marker, helper + eol + marker)

    def replace_one(before, after):
        global changed
        before = before.encode().replace(b"\n", eol)
        assert changed.count(before) == 1, before
        changed = changed.replace(before, after.encode().replace(b"\n", eol))

    replace_one("function applyRandomMatch(model, board, alt, frozen, rng) {",
                "function applyRandomMatch(model, board, alt, frozen, rng, anchors) {")
    replace_one("return findPatternMatches(board, pattern, alt.dirs, model.stride);",
                "return anchors ? startingPatternMatches(anchors, board, pattern, alt.dirs, model.stride) : findPatternMatches(board, pattern, alt.dirs, model.stride);")
    replace_one("function runTransform(model, program, baseBoard, frozen, rng) {\n\t\tconst board = cloneBoard(baseBoard);",
                "function runTransform(model, program, baseBoard, frozen, rng) {\n\t\tconst board = cloneBoard(baseBoard);\n\t\tlet anchors;")
    replace_one("if (applyRandomMatch(model, board, stmt.alts[order[k]], frozen, rng)) break;",
                """if (anchors === undefined) anchors = startingAnchors(board, model.stride);
						if (applyRandomMatch(model, board, stmt.alts[order[k]], frozen, rng, anchors)) {
							anchors = null;
							break;
						}""")
    replace_one("applyEverywhere(model, board, alt, frozen, rng);",
                "if (applyEverywhere(model, board, alt, frozen, rng)) anchors = null;")
if options.single_object:
    variant = "mis95-single-object"
    term = b"\tfunction termMatches(cells, tile, term, stride) {"
    assert original.count(term) == 1
    fast_path = """
		if (term.ids.length === 1) {
			const present = hasBit(cells, tile, term.ids[0], stride);
			return term.neg ? !present : present;
		}""".encode().replace(b"\n", eol)
    changed = original.replace(term, term + fast_path)
patch = here / (variant + ".patch")
write_verified_patch(root, patch, {source: (original, changed)})

manifest = resource / "backend/assets-manifest.json"
manifest_data = json.loads((release / manifest).read_text(encoding="utf-8"))
key = "engine/" + source.as_posix()
assert manifest_data["files"][key] == hashlib.sha256(original).hexdigest()
manifest_data["files"][key] = hashlib.sha256(changed).hexdigest()
updates = {copy: changed for copy in copies}
updates[manifest] = json.dumps(manifest_data, indent=2, ensure_ascii=False).encode()


print(patch if options.patch_only else build_preview(root, release, variant, updates))
