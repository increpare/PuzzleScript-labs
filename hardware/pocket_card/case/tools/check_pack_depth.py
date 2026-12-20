"""Measure the 93 mm depth study against its exported STEP and finished STL.

Use the same module NPZ and CAD folder as study_pack_depth.py. Run from
case/ in a new interpreter. This check never replaces the standard exports.
"""
import argparse
from pathlib import Path
import sys
import math

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import study_pack_depth as study
import check_pocket_shoulder as shoulder
import check_pocket_module as module
from pocket_mute_tip import stl_bounds
import checks
import joints
import params as P
import side_arc


def validate(parts, display, out, *, wrap=False):
    study.configure()
    out.mkdir(parents=True, exist_ok=True)
    section = shoulder.RearSection(parts / "rear.step")
    if not shoulder.measure(section, out) or not shoulder.check_cell(section.body):
        raise ValueError("Check shoulder and battery clearance")
    # Raised wrap is native to STEP. Only the previous two-stage engraved
    # variant has a second mesh from before the Blender operation.
    meshes = ("rear.stl",) if wrap else ("rear-base.stl", "rear.stl")
    for filename in meshes:
        path = parts / filename
        print(filename, "closed, oriented", stl_bounds(path, check=True))
        shoulder.check_mesh_floor(path)
    if not module.screen(display, parts / "rear.stl"):
        raise ValueError("Check display registration and sockets")

    # Probe the STEP that will be delivered. The standard checks otherwise
    # generate an independent shell without the compact cable channel.
    checks._BUILT_BACK = section.body
    checks.check_screw_joints()
    if checks.FAILURES:
        raise ValueError(checks.FAILURES)

    # In addition to tip and stock checks, confirm the seat and small
    # entry bevel on the actual lower controller land through 360 degrees.
    joint, = [j for j in joints.back_joints() if j.tail_entry]
    if abs(joint.seat_z + 11.30) > 1e-6 or joint.machine_screw.length != 10:
        raise ValueError("H2 must accept the existing screw in place")
    worst = 0.0
    for degree in range(0, 360, 5):
        a = math.radians(degree)
        for radius, plane in ((2.30, joint.seat_z), (joint.head_r + .1, joint.outer_back_z - .1),
                              (joint.head_r + .2, joint.outer_back_z - .2)):
            x, y = joint.x + radius*math.cos(a), joint.y + radius*math.sin(a)
            depth, _ = section.vertical(x, y)
            worst = max(worst, abs(depth + plane))
    if worst > .001:
        raise ValueError(f"Seat or bevel deviates by {worst:.5f} mm")
    print(f"H2 seat and 45 degree entry at 72 angles, max error {worst:.6f} mm")

    # The last taper arc and the south roll have opposite curvature.
    # Their centres are R+r apart, offset by r in Y. Beyond their tangent
    # point the unfilleted deck is no longer the reference surface.
    R, r = P.DECK_TAPER_R, P.BACK_ROLL_S
    centre_y = P.BODY_H - r
    centre_depth = (P.BODY_T + P.DECK_TAIL_EXTRA + R
                    - math.sqrt((R + r)**2 - r**2))
    tangent = P.BODY_H - r * R / (R + r)
    samples = [P.DECK_PLATEAU_Y1 + i*.1
               for i in range(math.ceil(P.DECK_TAPER_RUN * 10))]
    samples.extend([tangent, P.BODY_H - .001])
    error = 0.0
    previous = P.DECK_ZONE_T
    for y in sorted(samples):
        z = -side_arc.outer_back_z_at(30, y)
        if z > previous + 1e-5:
            raise ValueError("Non-monotone return")
        previous = z
        if y <= tangent:
            expected = P.BODY_T + side_arc.rear_deck_extra_at(y)
        else:
            expected = centre_depth + math.sqrt(r**2 - (y - centre_y)**2)
        error = max(error, abs(z - expected))
    if error > .001:
        raise ValueError(f"Profile error {error:.6f} mm")
    print(f"Monotone lower return and roll, {len(samples)} points, "
          f"tangent at Y{tangent:.5f}, max axial error {error:.6f} mm")
    print("PASS depth study geometry. Verify a physical sample and battery specification.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("parts", "module", "out"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--wrap", action="store_true", help="Single-stage raised brick study")
    args = parser.parse_args()
    validate(args.parts, args.module, args.out, wrap=args.wrap)
