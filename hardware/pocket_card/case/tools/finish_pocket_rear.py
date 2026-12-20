"""Use the original Blender side artwork on the separate study rear."""

import argparse
from pathlib import Path
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import emboss_shells as finish


def export(parts):
    paths = finish.parse_args(["--back", str(parts / "rear-base.stl")])
    targets, bounds = finish.preflight(paths)
    target = targets["shell_back"]
    imported = finish.import_one_stl(paths.back_input, "revised rear", require_manifold=False)
    finish.assert_bounds_close(finish.world_bounds(imported), bounds[target.name], "revised rear")
    finish.replace_mesh_data(target, imported)
    finish.retire_legacy_back_texture(target)
    with tempfile.TemporaryDirectory(dir=parts) as stage:
        path = Path(stage) / "rear.stl"
        finish.export_shell(target, path, bounds[target.name])
        path.replace(parts / path.name)
    print("Validated the finished rear against the original template bounds")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parts", type=Path, required=True)
    export(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]).parts.resolve())
