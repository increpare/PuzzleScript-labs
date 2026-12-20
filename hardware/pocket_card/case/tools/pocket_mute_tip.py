"""Optional Pocket slide pair in assembled case coordinates, in millimetres.

From the case environment run `python tools/pocket_mute_tip.py --out DIR`.
Both tips have a raised fork roof. Power stays smooth and Mute gets two
rounded grooves in the exposed crown. Check fit with check_pocket_travel.py.
"""

import argparse
from collections import Counter
import math
from pathlib import Path
import struct
import sys
import tempfile

import cadquery as cq

CASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CASE))
import params as P
import shell_front
import slide_tip


RADIUS = 0.42
DEPTH = 0.25
PITCH = 1.26
STRAIGHT = 0.96
LIP = 0.075
# The placed Rev B STEP has 0.065 mm above the actuator. Target 0.240 mm
# without thinning the 0.60 mm roof or changing any of the sliding faces.
ROOF_LIFT = 0.175


def groove(x, z):
    """The ball end of the cutter travels vertically across the south wall."""
    y = -P.TIP_PROUD + DEPTH - RADIUS
    ends = [(x, y, z + dz) for dz in (-STRAIGHT / 2, STRAIGHT / 2)]
    barrel = cq.Solid.makeCylinder(RADIUS, STRAIGHT, ends[0])
    balls = [cq.Solid.makeSphere(RADIUS, pos, angleDegrees1=-90) for pos in ends]
    return barrel.fuse(*balls).clean()


def build(sw_x, *, grooved):
    placed = slide_tip.tip_seated(sw_x, roof_lift=ROOF_LIFT)
    source = shell_front.to_model_space(placed).val()
    if not grooved:
        return source, source
    x = slide_tip.tip_site_x(sw_x)
    z = P.SLIDE_ACTUATOR_Z_ABOVE_PCB - P.PCB_FRONT_Z
    blank = source.cut(*(groove(x + sign * PITCH / 2, z) for sign in (-1, 1))).clean()
    # Restrict the lip fillet to the two inner wires of the flat thumb face.
    crown = cq.Workplane(obj=blank).faces("<Y").val()
    if len(crown.innerWires()) != 2:
        raise ValueError("Both groove entrances must be surrounded by flat crown")
    rims = [edge for wire in crown.innerWires() for edge in wire.Edges()]
    result = blank.Solids()[0].fillet(LIP, rims)
    return source, result


def verify(source, tip, *, grooved):
    if not tip.isValid() or len(tip.Solids()) != 1:
        raise ValueError("Expected a single valid slide tip solid")
    if tip.cut(source).Volume() > 1e-6:
        raise ValueError("Grip projects beyond the original tip")
    removed = source.cut(tip)
    if not grooved:
        if removed.Volume() > 1e-6:
            raise ValueError("Power crown must remain unchanged")
        return
    cuts = removed.Solids()
    if len(cuts) != 2:
        raise ValueError("Expected two separated grooves")
    for cut in cuts:
        deepest = cut.BoundingBox().ymax
        if deepest >= 0 or abs(deepest + P.TIP_PROUD - DEPTH) > 1e-5:
            raise ValueError("Grip cut changed the neck, fork or casing clearance")
    return sorted((c.BoundingBox() for c in cuts), key=lambda b: b.xmin)


def stl_bounds(path, *, check=False):
    """Weld identical binary STL coordinates and test oriented edge incidence."""
    data = path.read_bytes()
    (count,) = struct.unpack_from("<I", data, 80)
    if not count or len(data) != 84 + 50 * count:
        raise ValueError(f"Bad binary STL length in {path}")
    edges = Counter()
    for triangle in struct.iter_unpack("<12x9f2x", data[84:]):
        a, b, c = triangle[:3], triangle[3:6], triangle[6:]
        edges.update(((a, b), (b, c), (c, a)))
    if check and any(
        a == b or n != 1 or edges[b, a] != 1 for (a, b), n in edges.items()
    ):
        raise ValueError("STL has a boundary, flipped triangle or non-manifold edge")
    return tuple((min(axis), max(axis)) for axis in zip(*(a for a, _ in edges)))


def export_tip(stage, name, sw_x, *, grooved):
    source, tip = build(sw_x, grooved=grooved)
    preview = CASE / "out" / "order" / "preview" / f"tip_{name}"
    old = cq.importers.importStep(str(preview.with_suffix(".step"))).val()
    for delta in (old.cut(source), source.cut(old)):
        if delta.Volume() < 1e-6 or delta.BoundingBox().ymin < P.WALL - 1e-5:
            raise ValueError(f"{name} roof adjustment missing or changed the retainer")
    step, stl = stage / f"{name}.step", stage / f"{name}.stl"
    cq.exporters.export(tip, str(step))
    grooves = verify(source, cq.importers.importStep(str(step)).val(), grooved=grooved)
    tip.exportStl(str(stl), tolerance=0.005, angularTolerance=0.10, relative=False)
    actual = stl_bounds(stl, check=True)
    expected = stl_bounds(preview.with_suffix(".stl"))
    for new, original in zip(actual, expected):
        if any(not math.isclose(a, b, abs_tol=0.001) for a, b in zip(new, original)):
            raise ValueError(
                f"STL envelope or placement differs from the {name} preview"
            )
    print(
        f"{name}: valid solid and closed STL, {tip.Volume():.4f} mm³, "
        f"roof lifted {ROOF_LIFT:.3f} mm"
    )
    if grooves:
        left, right = grooves
        print(
            f"Two {left.xlen:.3f} × {left.zlen:.3f} mm grooves, {DEPTH:.2f} mm deep, "
            f"{right.xmin - left.xmax:.3f} mm land between them"
        )
    return step, stl


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    out = parser.parse_args().out
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        power = export_tip(Path(tmp), "power", P.POWER_SW_X, grooved=False)
        mute = export_tip(Path(tmp), "mute", P.MUTE_SW_X, grooved=True)
        for path in (*power, *mute):
            path.replace(out / path.name)


if __name__ == "__main__":
    main()
