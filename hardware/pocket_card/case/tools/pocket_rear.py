"""Generate the study rear with the original exterior and revised cavity.

Run before the artwork operation. rear.step and rear-base.stl contain the
mechanical shell. Blender cuts the side detail on a copy to make rear.stl.
"""

import argparse
from pathlib import Path
import sys
import tempfile

import cadquery as cq

CASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CASE))
import shell_back
from pocket_mute_tip import stl_bounds


def export_mesh(loaded, stl):
    # Control chord error in millimetres. Relative deflection on the long
    # lower fillet gave visibly different facets when only the inside moved.
    loaded.exportStl(str(stl), tolerance=0.003, angularTolerance=0.075,
                     relative=False, ascii=False, parallel=False)
    print("Closed base STL, bounds", stl_bounds(stl, check=True))


def export_rear(out):
    out.mkdir(parents=True, exist_ok=True)
    rear = shell_back.build_back(revised_interior=True).val()
    if not rear.isValid() or len(rear.Solids()) != 1:
        raise ValueError("Rear must be one valid solid")
    print(f"Revised rear {rear.Volume():.4f} mm³")
    with tempfile.TemporaryDirectory(dir=out) as folder:
        step = Path(folder) / "rear.step"
        stl = Path(folder) / "rear-base.stl"
        cq.exporters.export(rear, str(step))
        loaded = cq.importers.importStep(str(step)).val()
        if (not loaded.isValid() or len(loaded.Solids()) != 1
                or abs(loaded.Volume() - rear.Volume()) > 0.2):
            raise ValueError("STEP round trip failed")
        export_mesh(loaded, stl)
        for part in (step, stl):
            part.replace(out / part.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    export_rear(parser.parse_args().out)
