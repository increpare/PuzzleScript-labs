"""Build the released desktop backend with eight native producers when CUDA is active."""
import os
from pathlib import Path
from release_preview import build_preview, write_verified_patch

here = Path(__file__).resolve().parent
root = here.parents[2]
product = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
release = product / "release/mis/win-unpacked"
source = Path("desktop/mis/backend/mis/desktop-backend.cjs")
packed = Path("resources/app/backend/mis/desktop-backend.cjs")
original = (product / source).read_bytes()
assert (release / packed).read_bytes() == original
default = b"workers??=gpu?7:8;"
assert original.count(default) == 1
changed = original.replace(default, b"workers??=8;")
patch = here / "mis95-eight-producers.patch"
write_verified_patch(root, patch, {source: (original, changed)})
print(build_preview(root, release, "mis95-eight-producers", {packed: changed}))
