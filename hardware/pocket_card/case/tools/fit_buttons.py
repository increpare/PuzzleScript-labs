"""Fit the eight white caps to the measured 93 mm face and a seated Rev D PCB.

Run from case/ with python tools/fit_buttons.py --out DIR for a loose Up
coupon. The assembly calls cap_study for the placed STEP and STL parts.
The dimensions below are design targets. ALPS §7.2 measures travel at
3.14 N. It does not specify the electrical closing point or permitted
overtravel. Fit a switch sample before committing to a cap length.
"""
import argparse
from dataclasses import dataclass
from math import isfinite, sqrt
from pathlib import Path
import sys

CASE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(CASE), str(CASE / "tools")]
from tools import study_pack_height as fit
from tools.study_cap_motion import cylinder, slot, switch_body
import cadquery as cq
import params as P
import sculpted_buttons as buttons
import shell_front


SEAT = 1.45  # Inner face in the actual STEP, including the cavity overcut
STOP = -shell_front._shoulder_planes()[0]
FREE = .15
POST_R = .50
XY = .15     # Total permissible local offset, including board rotation
AXIAL = .04  # Maximum board displacement toward the caps
TOL = 1e-6


@dataclass(frozen=True)
class Stack:
    """Dimensions measured from the outside of the face, positive inward."""

    height: float = P.TACT_H
    press: float = .30  # Available plunger movement at the far PCB position

    def __post_init__(self):
        if not 1.40 <= self.height <= 1.70:
            raise ValueError("Check fitted switch height against the drawing")
        if not .15 <= self.press <= .45:
            raise ValueError("Revisit the stop and flange for this travel")

    @property
    def stroke(self):
        return FREE + self.press

    @property
    def flange(self):
        return STOP - self.stroke - SEAT

    @property
    def post(self):
        return P.PCB_FRONT_Z - self.height + self.press - STOP

    def margins(self, height, closer):
        """Released gap and movement available after first stem contact."""
        stem = P.PCB_FRONT_Z - closer - height
        return stem - (SEAT + self.flange + self.post), STOP + self.post - stem


def calibrated(height, make, limit, error):
    """Centre the stop between measured make and an independently allowed limit.

    Error is the combined one-sided axial uncertainty of this measured stack,
    excluding board motion. Neither switch height nor nominal travel establishes
    a safe maximum. Reject a sample without a positive window at both extremes.
    """
    if not all(map(isfinite, (height, make, limit, error))) or not (
            0 < make < limit and 0 <= error < FREE - AXIAL):
        raise ValueError("Supply finite dimensions and retain a positive release gap")
    low, high = max(.15, make + error), min(.45, limit - AXIAL - error)
    if low >= high - TOL:
        raise ValueError("No travel window remains for this switch and tolerance")
    return Stack(height, (low + high) / 2)


def guide(role, x, y, clearance):
    """Full available flange region or keyed cap profile, from seat to stop."""
    extra = P.CAP_FLANGE_OS + clearance
    if role == "menu":
        if P.MENU_ANGLE:
            raise ValueError("Check Menu rotation")
        return slot(x, y, extra + P.PILL_BORE_EXTRA / 2, -STOP, -SEAT)
    r = (P.AB_CAP_D if role in ("action", "undo") else P.DIR_CAP_D) / 2 + extra
    flat = shell_front.FLAT_DEPTH if clearance else P.SCULPTED_ROUND_CAP_FLAT_DEPTH
    half = r - flat
    return cylinder(x, y, r, -STOP, -SEAT).intersect(
        cq.Solid.makeBox(20, 2 * half, 5, (x - 10, y - half, -4)))


def cap(role, stack):
    """Retain the complete through-face head and crown at their drawn datum."""
    raw = buttons.cap(role).val()
    head = raw.intersect(cq.Solid.makeBox(20, 20, 4, (-10, -10, -SEAT)))
    base = -SEAT - stack.flange
    flange = guide(role, 0, 0, 0).intersect(
        cq.Solid.makeBox(20, 20, 4, (-10, -10, base)))
    return head.fuse(flange, cylinder(0, 0, POST_R, base - stack.post, base)).clean()


def movement(role):
    """Worst shift under in-plane yaw, as in study_cap_motion.sweep."""
    if role == "menu":
        half = (P.PILL_L - P.PILL_W) / 2
        return P.COLLAR_CLEAR + half - sqrt(half**2 - P.COLLAR_CLEAR**2)
    radius = (P.AB_CAP_D if role in ("action", "undo") else P.DIR_CAP_D) / 2
    r = radius + P.CAP_FLANGE_OS
    flat = r - P.SCULPTED_ROUND_CAP_FLAT_DEPTH
    return sqrt(flat**2 + (r + P.COLLAR_CLEAR)**2 - r**2) - flat


def check_guide(role, shape, x, y, front, stack):
    """Bound the entire straight stroke. Witness seating in both directions."""
    local = front.intersect(cq.Solid.makeBox(20, 20, 7, (x - 10, y - 10, -5)))
    shift = movement(role)
    if role == "menu":
        head = slot(x, y, P.COLLAR_CLEAR - P.FIT_CLEAR, -SEAT, 2)
    else:
        radius = (P.AB_CAP_D if role in ("action", "undo") else P.DIR_CAP_D) / 2
        head = cylinder(x, y, radius - P.FIT_CLEAR + shift, -SEAT, 2)
    post = cylinder(x, y, POST_R + shift, -STOP - stack.post, -STOP)
    path = head.fuse(guide(role, x, y, P.COLLAR_CLEAR), post).clean()
    if not path.isValid() or path.intersect(local).Volume() > TOL:
        raise ValueError(f"{role} guide intersects the motion envelope")
    for dz in (0, -stack.stroke / 2, -stack.stroke):
        if shape.translate((0, 0, dz)).cut(path).Volume() > TOL:
            raise ValueError(f"Stroke envelope misses {role}")
    for dz in (.01, -stack.stroke - .01):
        if shape.translate((0, 0, dz)).intersect(local).Volume() < TOL:
            raise ValueError(f"{role} missing seat or stop")


def check_switch(role, x, y, board, stack):
    """Sweep the post relative to the fixed housing at combined XY and Z limits."""
    z, fixed = switch_body(board, x, y)
    offset = movement(role) + XY
    # Keep the stem centre covered and the entire tip on the Ø2 STEP plunger.
    if not offset < min(POST_R, 1.0 - POST_R):
        raise ValueError(f"{role} post can reach the edge of the stem")
    post = cylinder(x, y, POST_R + offset, -STOP - stack.post - AXIAL, -STOP)
    upper = cq.Solid.makeBox(20, 20, 5, (x - 10, y - 10, -STOP - AXIAL))
    swept = post.fuse(upper)
    margin = swept.distance(fixed)
    gap, _ = stack.margins(stack.height, AXIAL)
    _, travel = stack.margins(stack.height, 0)
    proxy_gap = -z - AXIAL - (SEAT + stack.flange + stack.post)
    if (min(margin, gap, proxy_gap, travel - P.TACT_TRAVEL) <= TOL
            or swept.intersect(fixed).Volume() > TOL):
        raise ValueError(f"Check {role} housing, release and nominal travel")
    print(f"{role:<6} guide {movement(role):.5f}, relative offset ≤ {offset:.5f}, "
          f"fixed shoulder margin ≥ {margin:.5f}, min release {gap:.4f} "
          f"(STEP {proxy_gap:.4f}), min available {travel:.4f} mm")


def export(shape, path):
    from tools.study_grip_wrap import export_mesh

    restored = fit.save(shape, path.with_suffix(".step"))
    export_mesh(restored, path.with_suffix(".stl"))
    return restored


def cap_study(out, front, board, front93=None):
    """Replace study_pack_height.cap_study for the registered 93 mm study."""
    if P.BODY_H != 93 or front93 is not None:
        raise ValueError("Use the registered 93 mm front")
    stack = Stack()
    print(f"Seat {SEAT:.2f}, stop {STOP:.2f}, flange {stack.flange:.2f}, "
          f"Ø{2 * POST_R:.2f} × {stack.post:.2f} post, stroke {stack.stroke:.2f} mm")
    placed = []
    for station in buttons.STATIONS:
        role, x, y = station.role, station.x, P.BODY_H - station.y
        shape = cap(role, stack).translate((x, y, 0))
        part = export(shape, out / f"cap_{role}")
        check_guide(role, part, x, y, front, stack)
        check_switch(role, x, y, board, stack)
        placed.append(part)
    coupon(out.parent / "Button-coupon")
    return cq.Compound.makeCompound(placed)


def coupon_face(role="up"):
    """One station with two bare lands supporting a flat test board."""
    diameter = P.AB_CAP_D if role in ("action", "undo") else P.DIR_CAP_D
    boss, hole = shell_front.button_station(diameter, pill=role == "menu")
    width = 26 if role in ("action", "undo", "menu") else 22
    plate = cq.Workplane("XY").rect(width, 18).extrude(-SEAT).union(boss).cut(hole)
    for x in (-width / 2 + 2, width / 2 - 2):
        plate = plate.union(cq.Workplane("XY").center(x, 0).rect(4, 18)
                            .extrude(-P.PCB_FRONT_Z))
    return plate.val()


def coupon(out, measured=None, role="up"):
    out.mkdir(exist_ok=True, parents=True)
    label = role.title()
    face = export(coupon_face(role), out / f"{label}-guide")
    samples = ([("measured", measured)] if measured is not None else
               [("short-stem", Stack(1.40)), ("nominal", Stack()), ("tall-stem", Stack(1.70))])
    rows = []
    for name, stack in samples:
        part = export(cap(role, stack), out / f"{label}-{name}")
        check_guide(role, part, 0, 0, face, stack)
        rows.append(f"| {name} | {stack.height:.4f} | {stack.post:.4f} | {stack.flange:.4f} "
                    f"| {stack.stroke:.4f} | {stack.press:.4f}–{stack.press+AXIAL:.4f} |")
    (out / "README.md").write_text(
        f"# {label} button fit sample\n\n"
        "Dimensions in mm. Each row assumes the matching fitted switch height. "
        "The post is longer for a shorter switch. Use the same resin and finish as the shell. "
        "Keep the samples labelled. Print one guide per cap to avoid repeated insertion.\n\n"
        "| Cap | Stem height | Post | Flange | Stroke | Available after contact |\n"
        "|---|---:|---:|---:|---:|---:|\n" + "\n".join(rows) + "\n\n"
        "1. Measure the actual face seat, lip, post and guide. Check the keyed flange can "
        "pass the retaining ramp without cracking or binding. Do not force it.\n"
        "2. Centre an SKQGABE010 on a flat test board beneath the post. Keep the two "
        "outer lands clear of components. Check both land depths against 4.50 mm. "
        "Check the seated height including solder. The calculation allows board movement "
        "toward the face of 0–0.04 mm.\n"
        "3. Monitor continuity and force while pressing slowly. Verify release, make, "
        "resistance to tilt and the positive flange stop before using these dimensions. "
        "Stop if the switch reaches its allowed load or travel first.\n\n"
        "The [Alps drawing](https://tech.alpsalpine.com/cms.media/product_catalog_ta_02_skqg_en_d003713f01.pdf) "
        "gives the height range. [Section 7.2](https://tech.alpsalpine.com/cms.media/"
        "SKQGAB_KQG_719_EN_cc4e10226e.pdf#page=3) measures travel under 3.14 N. "
        "Electrical make and allowable travel must be established separately. "
        "For a calibrated coupon, run `python tools/fit_buttons.py --out DIR --role "
        f"{role} --measure HEIGHT MAKE LIMIT ERROR` in the case directory. "
        "Supply the fitted stem height, "
        "travel at make, independently confirmed safe travel limit and combined one-sided "
        "axial uncertainty excluding the 0.04 mm board movement. Use a fresh directory.\n")
    print(f"PASS {label} coupon and {len(samples)} cap profiles")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--role", choices=buttons.ROLES, default="up")
    parser.add_argument("--measure", type=float, nargs=4,
                        metavar=("HEIGHT", "MAKE", "LIMIT", "ERROR"))
    args = parser.parse_args()
    coupon(args.out, calibrated(*args.measure) if args.measure else None, args.role)
