"""Measure the speaker shoulder and cell fit on the exported rear STEP in mm.

From the case directory run python tools/check_pocket_shoulder.py --out DIR.
The wall test is local to the smooth rise, outside the rear brick band. The
cable check uses a swept solid so it also covers simultaneous X/Y drift.
"""

import argparse
import csv
from pathlib import Path
import sys

import cadquery as cq
import numpy as np
from OCP.gp import gp_Dir, gp_Lin, gp_Pnt
from OCP.IntCurvesFace import IntCurvesFace_ShapeIntersector

CASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CASE))
import params as P
import shell_back
import side_arc

DRIFT = 0.30  # same placement allowance as checks.check_display_plug
REAR = CASE / "out/order/shell_back.step"
MODULE_BACK = P.MODULE_Z + P.MOD_FRONT_STACK
# Measured and checked against the Blender housing in verify_complete_rear_profile.
MOUNTED_BACK = 7.5148


class RearSection:
    def __init__(self, path):
        self.body = cq.importers.importStep(str(path)).val()
        if len(self.body.Solids()) != 1 or not self.body.isValid():
            raise ValueError("Rear must be one valid STEP solid")
        self.ray = IntCurvesFace_ShapeIntersector()
        self.ray.Load(self.body.wrapped, 1e-6)

    def hits(self, x, y, depth, slope=0.0):
        """Use layout Y from the top, depth from the face. Both flip in STEP."""
        line = gp_Lin(gp_Pnt(x, P.BODY_H - y, -depth), gp_Dir(0, -slope, 1))
        self.ray.Perform(line, 0.0, P.DECK_ZONE_T + 5.0)
        if not self.ray.IsDone():
            raise RuntimeError(f"STEP ray failed at {x}, {y}")
        hits = sorted({round(self.ray.WParameter(i), 7)
                       for i in range(1, self.ray.NbPnt() + 1)})
        if len(hits) < 2:
            raise ValueError(f"No through-wall pair at {x}, {y}")
        return hits[:2]

    def vertical(self, x, y):
        start = P.DECK_ZONE_T + 1.0
        a, b = self.hits(x, y, start)
        return start - a, start - b

    def along_normal(self, x, y, outer, slope):
        # Start just outside on the same line. gp_Dir normalises the ray,
        # so the interval length is already true thickness, not Z thickness.
        a, b = self.hits(x, y - 0.1 * slope, outer + 0.1, slope)
        return b - a

    def connector_sweep(self, module_back):
        # Union over all placements for a translated rectangular keepout.
        length = P.DISPLAY_PLUG_BODY_L + 2 * DRIFT
        width = P.DISPLAY_PLUG_BODY_W + 2 * DRIFT
        height = P.DISPLAY_PLUG_MATED_H + P.DISPLAY_PLUG_CABLE
        box = cq.Solid.makeBox(
            length, width, height,
            (P.DISPLAY_PLUG_X - length / 2, P.BODY_H - P.DISPLAY_PLUG_Y - width / 2,
             -module_back - height),
        )
        return self.body.intersect(box).Volume(), self.body.distance(box)


def check_cell(body):
    """Include the extreme rear face that the sparse battery probes skip."""
    clear = True
    for swell in (0.0, P.CELL_SWELL):
        depth = P.PCB_FRONT_Z + P.PCB_T + P.PET_T + P.CELL_T + swell
        for margin in (0.0, shell_back.CELL_TEST_MARGIN, P.BATT_CLEAR):
            cell = cq.Solid.makeBox(
                P.CELL_W + 2 * margin, P.CELL_H + 2 * margin, P.CELL_T + swell,
                (P.BATT_X - margin, P.BODY_H - P.BATT_Y - P.CELL_H - margin, -depth),
            )
            hit = body.intersect(cell)
            print(f"Cell box with {swell:.2f} mm swell allowance, "
                  f"{margin:.2f} mm XY margin: {hit.Volume():.8f} mm³ overlap")
            for solid in hit.Solids():
                b = solid.BoundingBox()
                print(f"  X {b.xmin:.3f}..{b.xmax:.3f}, "
                      f"Y {P.BODY_H-b.ymax:.3f}..{P.BODY_H-b.ymin:.3f}, "
                      f"depth extent {b.zlen:.4f} mm")
                clear = False
            if swell and not hit.Solids():
                reserve = (shell_back.CELL_FENCE_RESERVE if margin == P.BATT_CLEAR
                           else shell_back.CELL_FLOOR_RESERVE)
                # Together with the original box this translated copy covers
                # all the additional depth. At full travel fence contact is OK.
                extended = cell.translate((0, 0, -reserve + 1e-5))
                extra = body.intersect(extended).Volume()
                print(f"  +{reserve:.2f} mm depth reserve: {extra:.8f} mm³ overlap")
                clear &= extra < 1e-7
    # Distance between *surfaces* so a cutter inside the body is measurable.
    # This corner lies well below the rear texture and inboard of the sides.
    stock = side_arc._envelope().Shells()[0].distance(
        shell_back.cell_floor_relief().val().Shells()[0])
    print(f"Minimum proposed floor cutter to outer envelope: {stock:.4f} mm")
    return clear and stock >= 1.20


def check_mesh_floor(path):
    """Clip the finished STL triangles to each XY footprint, including edges.

    The shallowest point in a clipped triangle occurs at a polygon vertex.
    Inset 0.00001 mm to avoid counting the retaining fences as the floor when
    the cell reaches their nominal planes (binary STL uses float32).
    """
    records = np.fromfile(path, offset=84, dtype=np.dtype([
        ("normal", "<3f"), ("points", "<f4", (3, 3)), ("attribute", "<u2")]))
    tris = records["points"].astype(float)
    tris[:, :, 1] = P.BODY_H - tris[:, :, 1]
    tris[:, :, 2] *= -1

    def depth_at(x, y, w, h):
        bounds = np.array([x, y]), np.array([x + w, y + h])
        vertices = tris[:, :, :2]
        mask = ((vertices.max(axis=1) >= bounds[0]) &
                (vertices.min(axis=1) <= bounds[1])).all(axis=1)
        floor = float("inf")
        for tri in tris[mask]:
            poly = list(tri)
            for bound, sign in zip(bounds, (1, -1)):
                for k, limit in enumerate(bound):
                    if not poly:
                        break
                    result = []
                    a = poly[-1]
                    for b in poly:
                        da, db = sign * (a[k] - limit), sign * (b[k] - limit)
                        if (da < 0) != (db < 0):
                            result.append(a + da / (da - db) * (b - a))
                        if db >= 0:
                            result.append(b)
                        a = b
                    poly = result
            if poly:
                floor = min(floor, min(p[2] for p in poly))
        if not np.isfinite(floor):
            raise ValueError(f"No rear mesh over {bounds}")
        return floor

    depth = P.PCB_FRONT_Z + P.PCB_T + P.PET_T + P.CELL_T + P.CELL_SWELL
    for margin, reserve in ((shell_back.CELL_TEST_MARGIN, shell_back.CELL_FLOOR_RESERVE),
                            (P.BATT_CLEAR, shell_back.CELL_FENCE_RESERVE)):
        m = margin - 1e-5
        gap = depth_at(P.BATT_X - m, P.BATT_Y - m, P.CELL_W + 2*m, P.CELL_H + 2*m) - depth
        print(f"{path.name} cell depth reserve at ±{margin:.2f} mm: {gap:.5f} mm")
        if gap < reserve - 0.003:
            raise ValueError("Cell depth reserve lost in tessellation")
    length = P.DISPLAY_PLUG_BODY_L + 2 * DRIFT
    width = P.DISPLAY_PLUG_BODY_W + 2 * DRIFT
    floor = depth_at(P.DISPLAY_PLUG_X - length / 2, P.DISPLAY_PLUG_Y - width / 2,
                     length, width)
    gap = floor - MOUNTED_BACK - P.DISPLAY_PLUG_MATED_H - P.DISPLAY_PLUG_CABLE
    print(f"{path.name} swept cable exit depth reserve: {gap:.5f} mm")
    if gap <= 0:
        raise ValueError("Cable intersects the exported mesh")


def measure(section, out):
    x = P.DISPLAY_PLUG_X
    ys = np.arange(P.DECK_RISE_Y0 - 4.0, P.DECK_PLATEAU_Y0 + 2.45, 0.025)
    if ys[-1] >= P.REAR_TEX_Y0:
        raise ValueError("Smooth shoulder scan would enter the brick band")
    outer, inner = np.array([section.vertical(x, y) for y in ys]).T
    slopes = np.gradient(outer, ys)
    wall = np.array([section.along_normal(x, y, z, s)
                     for y, z, s in zip(ys, outer, slopes)])
    with (out / "shoulder.csv").open("w", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["layout_y_mm", "outside_depth_mm", "inside_depth_mm",
                         "slope", "wall_normal_mm"])
        writer.writerows(zip(ys, outer, inner, slopes, wall))

    i = int(wall.argmin())
    print(f"STEP section at X {x:.4f}, 0.025 mm pitch along the smooth shoulder")
    print(f"Nominal wall {P.WALL:.3f} mm, flat witness {wall[0]:.4f} mm")
    print(f"Thinnest sample {wall[i]:.4f} mm at Y {ys[i]:.3f} mm")
    minima = [wall[i]]
    for lane in (18, 45, 72):
        # Include the previous weak spot and sample across the whole rise.
        samples = []
        for j in sorted({*range(0, len(ys), 10), int(abs(ys-37.26).argmin())}):
            z, _ = section.vertical(lane, ys[j])
            samples.append(section.along_normal(lane, ys[j], z, slopes[j]))
        minima.append(min(samples))
        print(f"Minimum wall on rise at X {lane} mm: {min(samples):.4f} mm")
    for offset in (MODULE_BACK, MOUNTED_BACK):
        overlap, gap = section.connector_sweep(offset)
        print(f"Plug and {P.DISPLAY_PLUG_CABLE:.2f} mm cable exit, "
              f"±{DRIFT:.2f} mm XY, board depth {offset:.4f} mm: "
              f"{overlap:.7f} mm³ overlap, {gap:.5f} mm shortest gap")
        if overlap > 1e-5 or gap <= 0:
            raise ValueError("Speaker connector or cable intersects the back")
    if min(minima) < P.WALL - 1e-4:
        print("REVIEW: wall falls below the nominal thickness on the rise.")
        return False
    return True


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rear", type=Path, default=REAR)
    parser.add_argument("--mesh", type=Path, help="Also test the finished binary rear STL")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--strict", action="store_true", help="Fail for a thin wall or cell interference")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    section = RearSection(args.rear)
    meets_target = measure(section, args.out)
    cell_clear = check_cell(section.body)
    if args.mesh:
        check_mesh_floor(args.mesh)
    if not cell_clear:
        print("REVIEW: the rear enters the reserved cell volume.")
    if args.strict and not (meets_target and cell_clear):
        raise SystemExit(1)
