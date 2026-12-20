"""Hidden cap revisions and straight-stroke checks for the optional fit studies.

Called by study_pack_height.py. Keep the PCB, front, visible crowns and
standard cap exports unchanged. Include PCB translation at the switch only.
"""
from math import sqrt

import cadquery as cq

import params as P
import shell_front


POST_R = 0.60
POST_H = 0.41
# Historical study only. The controller nut cages omit the proposed pins.
# Use fit_controller.motion_vertices() on the guided front for actual bounds.
REGISTRATION = (P.PCB_MOUNT_D - P.PCB_POST_D) / 2
BASE_Z = -(P.FACE_T + P.CAP_FLANGE_T)
TOL = 1e-5


def cylinder(x, y, radius, bottom, top):
    return cq.Solid.makeCylinder(radius, top - bottom, (x, y, bottom))


def slot(x, y, extra, bottom, top):
    return (cq.Workplane("XY").slot2D(P.PILL_L + 2 * extra, P.PILL_W + 2 * extra)
            .extrude(top - bottom).translate((x, y, bottom)).val())


def revised(raw, role, x, y):
    """Relieve the round posts and close the original Menu retention gap."""
    if role == "menu":
        if P.MENU_ANGLE or abs(raw.BoundingBox().zmin - BASE_Z) > TOL:
            raise ValueError("Check original Menu geometry")
        # Match the hidden flange to the enlarged guide. Its lip is 0.30 mm
        # wider than the original flange, leaving the old cap without a stop.
        blank = raw.fuse(slot(x, y, P.CAP_FLANGE_OS + P.PILL_BORE_EXTRA / 2,
                              BASE_Z, -P.FACE_T))
    else:
        if abs(raw.BoundingBox().zmin - (BASE_Z - P.CAP_BOSS_GAP)) > TOL:
            raise ValueError(f"Check original {role} post")
        blank = raw.cut(cylinder(x, y, 1.6, BASE_Z - 1, BASE_Z))
    return blank.fuse(cylinder(x, y, POST_R, BASE_Z - POST_H, BASE_Z)).clean()


def sweep(role, x, y):
    """Enclose the stroke including all nominal in-plane movement in the guide.

    The flange fills its entire guide in this envelope. For a keyed circle,
    a point on the unshifted rim always projects at least the half-height of
    the trimmed flange onto any translation direction. The shifted point must
    still lie in the guide circle. For a pill, both semicircle centres stay
    within the guide segment expanded by the running clearance. The worst yaw
    has sin(theta) <= clearance / half_segment. No tilt or flex is modelled.
    """
    stroke = P.HARD_STOP_AT
    guide = P.CAP_FLANGE_OS + P.COLLAR_CLEAR
    if role == "menu":
        a = (P.PILL_L - P.PILL_W) / 2
        max_shift = P.COLLAR_CLEAR + a - sqrt(a*a - P.COLLAR_CLEAR**2)
        flange = slot(x, y, guide + P.PILL_BORE_EXTRA / 2, BASE_Z - stroke, -P.FACE_T)
        # A stadium within the guide is the Minkowski sum of its axis and
        # a disk. The same axis carries the smaller head even under yaw.
        head = slot(x, y, P.COLLAR_CLEAR - P.FIT_CLEAR, -P.FACE_T - stroke, 2)
    else:
        radius = (P.AB_CAP_D if role in ("action", "undo") else P.DIR_CAP_D) / 2
        r = radius + P.CAP_FLANGE_OS
        flat = r - P.SCULPTED_ROUND_CAP_FLAT_DEPTH
        max_shift = sqrt(flat**2 + (r + P.COLLAR_CLEAR)**2 - r**2) - flat
        bore = radius + guide
        half = bore - shell_front.FLAT_DEPTH
        flange = cylinder(x, y, bore, BASE_Z - stroke, -P.FACE_T).intersect(
            cq.Solid.makeBox(20, 2 * half, 5, (x - 10, y - half, -4)))
        head = cylinder(x, y, radius - P.FIT_CLEAR + max_shift, -P.FACE_T - stroke, 2)
    post = cylinder(x, y, POST_R + max_shift, BASE_Z - stroke - POST_H, BASE_Z)
    return head.fuse(flange, post).clean(), max_shift


def switch_body(board, x, y):
    """Remove only the moving Ø2 mm stem above the fixed housing floor."""
    switches = [s for s in board.Solids()
                if abs(s.BoundingBox().center.x - x) < TOL
                and abs(s.BoundingBox().center.y - y) < TOL
                and abs(s.BoundingBox().zlen - P.TACT_H) < TOL]
    if len(switches) != 1:
        raise ValueError("Check switch placement")
    switch = switches[0]
    z = switch.BoundingBox().zmax
    cutter = cylinder(x, y, 1.05, z - .65, z + 1)
    mobile = switch.intersect(cutter)
    bbox = mobile.BoundingBox()
    if len(mobile.Solids()) != 1 or abs(bbox.xlen - 2) > TOL or abs(bbox.ylen - 2) > TOL:
        raise ValueError("Unexpected plunger shape")
    fixed = switch.cut(cutter)
    if abs(fixed.BoundingBox().zmax - z + 0.30) > TOL:
        raise ValueError("Unexpected fixed shoulder")
    return z, fixed


def verify_caps(raw_caps, fronts, board, out, save):
    caps = {}
    print(f"Ø{2*POST_R:.2f} × {POST_H:.2f} mm posts, straight motion, "
          f"assuming {REGISTRATION:.3f} mm radial PCB translation at the fixed housing")
    print("Historical assumption only. The unguided controller can move farther.")
    print("Fronts checked", ", ".join(fronts))
    for role, raw in raw_caps.items():
        b = raw.BoundingBox()
        x, y = b.center.x, b.center.y
        cap = save(revised(raw, role, x, y), out / f"cap_{role}.step")
        caps[role] = cap
        path, shift = sweep(role, x, y)
        if not path.isValid() or len(path.Solids()) != 1:
            raise ValueError(f"Invalid {role} sweep")
        for dz in (0, -P.HARD_STOP_AT):
            if cap.translate((0, 0, dz)).cut(path).Volume() > 1e-6:
                raise ValueError(f"Stroke envelope misses {role}")
        z, fixed = switch_body(board, x, y)
        old = raw.BoundingBox().zmin
        step_gap = cap.BoundingBox().zmin - z
        design_gap = cap.BoundingBox().zmin + P.PCB_FRONT_Z - P.TACT_H
        available = P.HARD_STOP_AT - max(step_gap, design_gap)
        if min(step_gap, design_gap) < -TOL or available < P.TACT_TRAVEL - TOL:
            raise ValueError(f"Insufficient stroke at {role}")
        # A board shift in any direction is equivalent to translating the
        # post the other way. Enclose the whole flange and crown in a prism
        # covering the fixed switch at any allowed lateral displacement.
        offset = shift + REGISTRATION
        if offset >= POST_R:
            raise ValueError(f"{role} post could miss the plunger centre")
        moving = cylinder(x, y, POST_R + offset, BASE_Z - P.HARD_STOP_AT - POST_H, BASE_Z)
        upper = cq.Solid.makeBox(20, 20, 5, (x - 10, y - 10, BASE_Z - P.HARD_STOP_AT))
        moving = moving.fuse(upper)
        clearance = moving.distance(fixed)
        if clearance < TOL or moving.intersect(fixed).Volume() > 1e-6:
            raise ValueError(f"Fixed shoulder at {role}")
        # Require a positive stop. A cap able to slip through the lip could
        # clear every volume test and still push too far on the switch.
        blocked = cap.translate((0, 0, -P.HARD_STOP_AT - .01))
        window = cq.Solid.makeBox(20, 20, 6, (x - 10, y - 10, -4))
        for label, front in fronts.items():
            local = front.intersect(window)
            if path.intersect(local).Volume() > 1e-6:
                raise ValueError(f"{label} lip or guide interferes at {role}")
            if blocked.intersect(local).Volume() < 1e-5:
                raise ValueError(f"{label} has no stop at {role}")
        print(f"{role:<6} old tip to STEP {old-z:+.4f}, new {step_gap:+.4f}, "
              f"design {design_gap:+.4f}, guide {shift:.5f}, total offset ≤ {offset:.5f}, "
              f"fixed shoulder margin ≥ {clearance:.5f}")
    print(f"PASS swept guides and fixed shoulders, stop present by {P.HARD_STOP_AT+.01:.2f} mm")
    print("Requires verification of overtravel, board registration, tilt and tolerances")
    return caps
