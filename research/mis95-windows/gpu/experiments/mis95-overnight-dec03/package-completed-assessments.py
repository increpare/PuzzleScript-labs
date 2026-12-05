"""Build an isolated Windows preview that reuses fully scored sibling results."""
import argparse
import os
from pathlib import Path
from release_preview import build_preview, write_verified_patch

here = Path(__file__).resolve().parent
root = here.parents[2]
product = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
release = product / "release/mis/win-unpacked"
src = Path("desktop/mis/backend/mis")
backend = Path("resources/app/backend/mis")
filename = "gpu-generation.cjs"
helper = "completed-assessments.cjs"
old = (product / src / filename).read_bytes()
assert (release / backend / filename).read_bytes() == old
assert not (product / src / helper).exists() and not (release / backend / helper).exists()
eol = b"\r\n" if b"\r\n" in old else b"\n"
entry = b" async scoreCandidate(job,board,options,context,key){"
assert old.count(entry) == 1
new = old.replace(entry, """ async scoreCandidate(job,board,options,context,key){
  if(this.stopped(job))return {status:'timeout',cancelled:true};
  if(job.originalId===undefined || job.msg.parents==='elite')return this.scoreUncached(job,board,options,context,key);
  const cache=this.completedAssessments??=new CompletedAssessments();
  const identity=cache.key(job,board,options,this.core);
  const previous=cache.lookup(identity,job.owner);
  if(previous)return previous;
  const result=await this.scoreUncached(job,board,options,context,key);
  if(!this.stopped(job))cache.remember(identity,job.owner,result);
  return result;
 }
 async scoreUncached(job,board,options,context,key){""".encode().replace(b"\n", eol))
anchor = b"class GpuGeneration extends FairGeneration {"
assert new.count(anchor) == 1
new = new.replace(anchor, b"const {CompletedAssessments}=require('./completed-assessments.cjs');" + eol + anchor)
added = (here / helper).read_bytes()
changes = {src / filename: (old, new), src / helper: (None, added)}
parser = argparse.ArgumentParser()
parser.add_argument("--patch-only", action="store_true")
args = parser.parse_args()
patch = here / "mis95-completed-assessments.patch"
write_verified_patch(root, patch, changes)
print(patch if args.patch_only else build_preview(root, release, "mis95-completed-assessments",
                                                    {backend / filename: new, backend / helper: added}))
