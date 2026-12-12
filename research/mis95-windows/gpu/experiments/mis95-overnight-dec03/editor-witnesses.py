"""Layer completed-witness reuse onto both stock-helper seed variants."""
import difflib
import os
from pathlib import Path
import shutil
import subprocess

here = Path(__file__).resolve().parent
project = here.parents[2]
upstream = Path(os.environ.get("PS_ENGINE", Path.home() / "Documents/GitHub/PuzzleScript-labs"))
prefix = "desktop/mis/backend/mis/"
resources = "win-unpacked/resources/app/backend/mis"
helper = "completed-witnesses.cjs"
fair = "fair-generation.cjs"
old = b"""  const key=this.prepared.source_sha256+'\\0'+this.prepared.revision+'\\0'+this.key(job,board);
  return this.discoveryCache.acquire(key,options.maxExpanded,()=>this.assistant.assist(board,options));"""
new = b"""  const identity=this.key(job,board), compiled=this.prepared.source_sha256+'\\0'+this.prepared.revision+'\\0';
  const key=compiled+identity;
  const byBoard=compiled+identity.slice(identity.indexOf('\\0')+1);
  const completed=this.completedWitnesses??=new (require('./completed-witnesses.cjs').CompletedWitnesses)();
  const hit=completed.get(byBoard,job.version);
  if(hit)return Promise.resolve(hit);
  return this.discoveryCache.acquire(key,options.maxExpanded,()=>this.assistant.assist(board,options)).then(r=>{
   if(!options.signal?.aborted)completed.observe(byBoard,job.version,r);
   return r;
  });"""
orig = (upstream / prefix / fair).read_bytes()
assert orig.count(old) == 1
changes = {fair: (orig,orig.replace(old,new)), helper: (b"", (here / helper).read_bytes())}
patch = here / "mis95-completed-gpu-witnesses.patch"
lines = []
for name,(before,after) in changes.items():
    rel = prefix+name
    lines.append(f"diff --git a/{rel} b/{rel}\n".encode())
    if not before:
        lines.append(b"new file mode 100644\n")
    lines.extend(difflib.diff_bytes(difflib.unified_diff, before.splitlines(True),after.splitlines(True),
        ("a/"+rel).encode() if before else b"/dev/null",("b/"+rel).encode()))
patch.write_bytes(b"".join(lines))
test = project / "tmp/mis95-overnight-dec03" / f"witness-patch-check-{os.getpid()}"
base = test / prefix / fair
base.parent.mkdir(parents=True)
base.write_bytes(orig)
subprocess.run(["git","init","-q",str(test)],check=True)
subprocess.run(["git","-C",str(test),"apply","--check",str(patch)],check=True)
subprocess.run(["git","-C",str(test),"apply",str(patch)],check=True)
for name,(_,expected) in changes.items():
    assert (test / prefix / name).read_bytes()==expected
def copy(a,b):
    try:
        os.link(a,b)
    except OSError:
        shutil.copyfile(a,b)
    return b
for source,target in [("mis95-editor-stock","mis95-witness-stock"),("mis95-editor-streams","mis95-witness-streams")]:
    parent = project / "build" / source
    dest = project / "build" / target
    current=(parent / resources / fair).read_bytes()
    assert current.count(old)==1
    wanted={fair:current.replace(old,new),helper:changes[helper][1]}
    if not dest.exists():
        stage=dest.with_name(target+f".assembling-{os.getpid()}")
        shutil.copytree(parent/"win-unpacked",stage/"win-unpacked",copy_function=copy)
        for name,value in wanted.items():
            path=stage/resources/name
            temp=path.with_name(path.name+".new")
            temp.write_bytes(value)
            os.replace(temp,path)
            subprocess.run(["node","--check",str(path)],check=True)
        stage.rename(dest)
    for name,value in wanted.items():
        assert (dest/resources/name).read_bytes()==value
    print(dest)
