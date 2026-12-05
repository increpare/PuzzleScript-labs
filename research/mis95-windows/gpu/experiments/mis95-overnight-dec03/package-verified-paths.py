"""Build a release-derived preview with bounded reuse of native original-game proofs."""
import os
from pathlib import Path
from release_preview import build_preview, write_verified_patch

here = Path(__file__).resolve().parent
root = here.parents[2]
product = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
release = product / "release/mis/win-unpacked"
src = Path("desktop/mis/backend/mis")
backend = Path("resources/app/backend/mis")
filename = "native-backend.cjs"
helper = "verified-paths.cjs"
old = (product / src / filename).read_bytes()
assert (release / backend / filename).read_bytes() == old
assert not (product / src / helper).exists() and not (release / backend / helper).exists()
eol = b"\r\n" if b"\r\n" in old else b"\n"
new = old


def replace(before, after):
    global new
    before = before.encode()
    assert new.count(before) == 1
    new = new.replace(before, after.encode().replace(b"\n", eol))


replace("class NativeMisBackend {", "const {verifiedPathsFor} = require('./verified-paths.cjs');\nclass NativeMisBackend {")
replace("this.client=new JsonWorker(exe,[],log);",
        "this.verifiedPaths=validation==='native'?verifiedPathsFor(prepared,source,exe):null;this.client=new JsonWorker(exe,[],log);")
replace("check=await this.request({op:'validate_original',...boardGrid(this.prepared,board,true),solution:r.solution});timing.validation_kind='native';",
        """
     const key=this.verifiedPaths.key(board,r.solution);
     const engine=this.verifiedPaths.lookup(key);
     if(engine!==undefined){
      check={valid:true,engine};timing.validation_kind='native-cache';
     }else{
      check=await this.request({op:'validate_original',...boardGrid(this.prepared,board,true),solution:r.solution});
      this.verifiedPaths.remember(key,check);timing.validation_kind='native';
     }
    """)
added = (here / helper).read_bytes()
changes = {filename: (old, new), helper: (b"", added)}
patch = here / "mis95-verified-paths.patch"
write_verified_patch(root, patch, {src / file: (before or None, after) for file, (before, after) in changes.items()})
updates = {backend / file: after for file, (_, after) in changes.items()}
print(build_preview(root, release, "mis95-verified-paths", updates))
