"""Continuous raised brick study on the compact rear with 0.50 mm extra depth.

Use one fresh process per operation. The finished STEP and STL contain the
same relief. Do not apply the negative Blender cutters to these parts.
"""
import argparse
import math
from pathlib import Path
import struct
import sys

CASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CASE))
from tools import study_pack_depth as depth
from tools import pocket_face as face
from tools import study_pack_height as fit
from tools import study_compact_pack as compact
from pocket_mute_tip import stl_bounds
import cadquery as cq
import numpy as np
import params as P
import shell_back as back
import side_arc
import joints


def export_mesh(part, stl):
    chord, angle = (.005, .135) if stl.stem == "rear" else (.003, .075)
    part.exportStl(str(stl), tolerance=chord, angularTolerance=angle,
                   relative=False, ascii=False, parallel=False)
    # At fillet poles two vertices can round to the same binary STL point.
    # Suppress only these exact zero-area facets. Reject any open, reversed
    # or multiply-connected edge after the float32 conversion.
    raw = stl.read_bytes()
    faces = np.frombuffer(raw, offset=84, dtype=[
        ("normal", "<3f4"), ("points", "<3,3f4"), ("attr", "<u2")])
    xyz = faces["points"]
    collapsed = np.any((xyz == np.roll(xyz, 1, axis=1)).all(axis=2), axis=1)
    if collapsed.any():
        print("Collapsed STL facets removed", collapsed.sum())
        keep = faces[~collapsed]
        stl.write_bytes(raw[:80] + struct.pack("<I", len(keep)) + keep.tobytes())
    print("Validated STL", stl_bounds(stl, check=True))


def publish(obj, out, name):
    part = fit.save(obj, out / f"{name}.step")
    print(f"{name} STEP {part.Volume():.4f} mm³, {len(part.Solids())} solid")
    export_mesh(part, out / f"{name}.stl")


def smooth_rear():
    """Retain the original curved recessed medallion and pixel silhouette."""
    medallion = cq.Solid.makeCylinder(
        P.REAR_TEX_MEDALLION_D / 2, P.DECK_ZONE_T,
        (P.REAR_TEX_MEDALLION_X, P.REAR_TEX_MEDALLION_Y, -P.DECK_ZONE_T - 1))
    cutter = medallion.cut(back.rear_texture_logo_prism().val()).cut(
        side_arc._envelope(P.REAR_TEX_DEPTH))
    tray = compact.rear_with_channel()
    return tray.cut(back.to_model_space(cutter)).clean()


# Distances along the developed back from the centreline. The last joint
# before the split is on the roll, so the end brick runs onto the side.
PITCH = 6.0
SCREW_KEEP_OUT_R = 4.00
HALF = P.BODY_W / 2
R = P.BACK_ROLL_SIDE
ROLL = HALF - R
SIDE = ROLL + math.pi * R / 2
ROOT = -.16
SPLIT = P.BODY_T - P.LID_T


def profile_point(s, h):
    if s <= ROLL:
        return s, h
    if s >= SIDE:
        return HALF + h, -R - (s - SIDE)
    a = (s - ROLL) / R
    return ROLL + (R + h)*math.sin(a), (R + h)*math.cos(a) - R


def trace(wire, start, end, h):
    """Trace a lip from the flat back around the tangent arc onto the wall."""
    inner = [s for s in (ROLL, SIDE) if min(start, end) < s < max(start, end)]
    last = start
    for s in [*sorted(inner, reverse=end < start), end]:
        mid = (s + last)/2
        if ROLL < mid < SIDE:
            wire = wire.threePointArc(profile_point(mid, h), profile_point(s, h))
        else:
            wire = wire.lineTo(*profile_point(s, h))
        last = s
    return wire


def tile_section(plane, start, end):
    h = face.GRIP_HEIGHT
    wp = cq.Workplane(plane).moveTo(*profile_point(start, h))
    wp = trace(wp, start, end, h).lineTo(*profile_point(end, ROOT))
    return trace(wp, end, start, ROOT).close().extrude(3, both=True).val()


def height(point, plane):
    x, d, _ = plane.toLocalCoords(point).toTuple()
    if abs(x) <= ROLL:
        return d
    return math.hypot(abs(x) - ROLL, max(0, d + R)) - R


def finish_tile(solid, plane, clipped):
    """Round the exposed mortar edges. Retain the full brick at the seam."""
    if not clipped:
        ends = [e for e in solid.Edges() if e.geomType() == "LINE"
                and abs(height(e.startPoint(), plane) - height(e.endPoint(), plane)) > .4]
        if len(ends) != 4:
            raise ValueError(f"{len(ends)} brick corner edges")
        solid = solid.fillet(.22, ends)
    exposed = [e for e in solid.Edges() if height(e.positionAt(.5), plane) > .295]
    return solid.fillet(face.EDGE_ROUND, exposed)


def course(i, verbose=False):
    """Project a single running-bond row on the local tangent of the taper.

    Across a 2.45 mm brick the secant error on the R223.52 taper is below
    0.004 mm. The small amount of embedment stays inside the outside wall.
    Trim the tilted profile at constant Y so that the row never drifts at
    the seam, including on the steepest part of the back.
    """
    y = face.course_centre(i)
    width = face.ROW_HEIGHT
    y0, y1 = y - width/2, y + width/2
    d0, d1 = (P.BODY_T + side_arc.rear_deck_extra_at(P.BODY_H - q) for q in (y0, y1))
    slope = (d1 - d0) / width
    plane = cq.Plane((HALF, y, -(d0+d1)/2), (1, 0, 0), (0, 1, -slope))
    slab = cq.Solid.makeBox(P.BODY_W+4, width, 15, (-2, y0, -18))
    below = cq.Solid.makeBox(P.BODY_W+4, width+1, 18-SPLIT, (-2, y0-.5, -18))
    discs = [(P.REAR_TEX_MEDALLION_X, P.REAR_TEX_MEDALLION_Y, P.REAR_TEX_MEDALLION_CLEAR_D/2)]
    discs += [(j.x, j.y, SCREW_KEEP_OUT_R) for j in joints.back_joints()]
    exclusions = [(x, P.BODY_H - cy, r) for x, cy, r in discs
                  if abs(P.BODY_H - cy - y) < r + width/2]
    first = i % 2 * PITCH/2
    gap = face.JOINT_WIDTH / 2
    spans = [(first + k*PITCH + gap, first + (k+1)*PITCH - gap)
             for k in range(8 - i%2)]
    spans.append((spans[-1][1] + 2*gap, SIDE + 3.3))
    if first:
        spans.insert(0, (-first+gap, first-gap))
    for start, end in spans:
        prototype = tile_section(plane, start, end).intersect(slab).clean()
        # Round before reflecting where possible, to give the two grips
        # identical tangent transitions even near the start of the roll.
        uncut = None
        for mirror in ((False, True) if start >= 0 else (False,)):
            tile = prototype.mirror("YZ", (HALF, 0, 0)) if mirror else prototype
            bb = tile.BoundingBox()
            clipped = False
            for x, cy, radius in exclusions:
                dx = max(0., bb.xmin - x, x - bb.xmax)
                dy = max(0., y0 - cy, cy - y1)
                if math.hypot(dx, dy) >= radius:
                    continue
                clip = cq.Solid.makeCylinder(radius, 18, (x, cy, -18))
                tile = tile.cut(clip).clean()
                clipped = True
            for body in tile.Solids():
                if body.Volume() < .85:
                    print(f"Suppress tiny remnant at row {i} span {start:.2f} mirror {mirror}, {body.Volume():.2f}")
                    continue
                if verbose:
                    print(i, start, end, mirror, clipped, round(body.Volume(), 3))
                try:
                    if clipped:
                        piece = finish_tile(body, plane, True)
                    else:
                        if uncut is None:
                            uncut = finish_tile(prototype.Solids()[0], plane, False)
                        piece = uncut.mirror("YZ", (HALF, 0, 0)) if mirror else uncut
                    if end > SIDE:
                        piece = piece.intersect(below)
                    if not piece.isValid() or len(piece.Solids()) != 1:
                        raise ValueError("Invalid brick")
                except Exception as e:
                    raise RuntimeError(f"Course {i} from {start} to {end} mirror {mirror} clipped {clipped}") from e
                yield piece.Solids()[0]


def decorate(tray):
    tiles = []
    for i in reversed(range(face.COURSE_COUNT)):
        tiles.extend(course(i))
        print(f"Row {i} complete, {len(tiles)} bricks")
    print("Joining wrap to smooth tray")
    result = tray.fuse(*tiles).clean()
    print("After fusion", len(result.Solids()), result.isValid(), result.Volume())
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("front", "base", "rear", "assemble"))
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--base", type=Path, help="Local undecorated tray with medallion")
    parser.add_argument("--module", type=Path, help="Display assembly mesh (NPZ)")
    args = parser.parse_args()
    out = args.out.resolve()
    if out.is_relative_to(CASE / "out"):
        raise ValueError("Keep the wrap study separate from order exports")
    out.mkdir(exist_ok=True, parents=True)
    depth.configure()
    if args.operation == "front":
        publish(face.finish(face.blank(), wrap=True), out, "front")
    elif args.operation == "base":
        depth.check_profile()
        part = fit.save(smooth_rear(), out / "tray.step")
        print("Smooth tray with medallion", part.Volume())
    elif args.operation == "rear":
        tray = fit.step(args.base) if args.base else smooth_rear()
        publish(decorate(tray), out, "rear")
    elif args.operation == "assemble":
        if not args.module:
            parser.error("--module is required for assembly")
        compact.verify_assembly(out, out, out / "front.step", args.module, fit.step(out / "rear.step"))


if __name__ == "__main__":
    main()
