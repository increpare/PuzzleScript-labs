"""Check both Pocket slide tips in model-space STEP geometry (millimetres).

Run with --front STUDY/front.step --rear STUDY/rear.step, and
--power TIPS/power.step --mute TIPS/mute.step.
Pass --harness CAD/Harness.step to include the exposed cables and plugs.
Use the placed Rev D controller, study rear, original slide tips and reference
front. Treat the exposed PCM12 actuator as mobile. The rest of the board stays
fixed. These are geometric checks, with no simulation of force or print shrink.
"""

import argparse
from pathlib import Path
import sys

import cadquery as cq

CASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CASE))
import params as P
import slide_tip

ORDER = CASE / "out" / "order"
# PCM12 nominal throw is 1.50 mm. The study also budgets 1.70 mm of
# switch travel and the full 0.30 mm of lateral play in the driving fork.
NOMINAL = P.TIP_TRAVEL / 2
LIMIT = 1.70 / 2
EXTREME = LIMIT + P.TIP_POCKET_PLAY / 2
TOL = 1e-5


def read(path):
    return cq.importers.importStep(str(path)).val()


def at_x(shape, center):
    return shape.translate((center - shape.BoundingBox().center.x, 0, 0))


def fixed_and_moving(board, x, y):
    """Split only the edge-facing projection of the switch from the STEP.

    The library solid has a 1.30 mm full-height paddle plus a 0.20 mm
    half-height stem back to its housing. Split both at the housing face.
    Check the extraction so a replacement model cannot silently bypass a test.
    """
    end = P.BODY_H - y - P.SLIDE_PADDLE_Y_REL
    root = end + P.SLIDE_ACTUATOR_LEN + 0.20
    tool = cq.Solid.makeBox(4, root, 2, (x - 2, 0, -P.PCB_FRONT_Z + 0.1))
    nub = board.intersect(tool)
    if len(nub.Solids()) != 1:
        raise ValueError(f"Expected a single actuator near X {x}")
    b = nub.BoundingBox()
    if any(
        abs(a - want) > TOL
        for a, want in (
            (b.center.x, slide_tip.tip_site_x(x)),
            (b.ymin, end),
            (b.ymax, root),
            (b.xlen, P.SLIDE_ACTUATOR_W),
            (b.zlen, P.SLIDE_ACTUATOR_H),
        )
    ):
        raise ValueError(f"Actuator STEP has changed near X {x}")
    return board.cut(tool), nub


def sweep_envelope(tip, x, *, extra=0.0):
    """Continuous conservative sweep of crown/neck, flange and fork.

    Expand the bounding prism of each longitudinal slice by the full lateral
    travel. The filled fork channel is intentional for the fixed-part check.
    """
    if extra < 0:
        raise ValueError("Board play cannot reduce the required stroke")
    travel = EXTREME + extra
    centered = at_x(tip, x)
    bounds = centered.BoundingBox()
    stations = (bounds.ymin - 1, P.WALL - P.TIP_RAIL_T, P.WALL, bounds.ymax + 1)
    boxes = []
    for lo, hi in zip(stations, stations[1:]):
        clip = cq.Solid.makeBox(12, hi - lo, 9, (x - 6, lo, -9))
        b = centered.intersect(clip).BoundingBox()
        boxes.append(
            cq.Solid.makeBox(
                b.xlen + 2 * travel, b.ylen, b.zlen, (b.xmin - travel, b.ymin, b.zmin)
            )
        )
    sweep = boxes[0].fuse(*boxes[1:]).clean()
    if centered.cut(sweep).Volume() > TOL:
        raise ValueError("Tip geometry extends beyond the test envelope")
    return sweep


def clearance(moving, obstacle, name, allow_contact=False):
    gap = moving.distance(obstacle)
    if gap < TOL:
        intrusion = moving.intersect(obstacle).Volume()
        if intrusion > TOL or not allow_contact:
            raise ValueError(
                f"{name} interference or contact, {intrusion:.5f} mm³ overlap"
            )
    return gap


def roof_gap(tip, nub):
    """Measure Z clearance independently of the closer lateral fork faces."""
    b = nub.BoundingBox()
    probe = cq.Solid.makeBox(b.xlen, b.ylen, 4, (b.xmin, b.ymin, b.zmin))
    section = at_x(tip, b.center.x).intersect(probe)
    if len(section.Solids()) != 1:
        raise ValueError("Missing or interrupted fork roof over the actuator")
    roof = section.BoundingBox()
    if (
        abs(roof.zlen - 0.60) > TOL
        or abs(section.Volume() - roof.xlen * roof.ylen * roof.zlen) > TOL
    ):
        raise ValueError("Expected a flat 0.60 mm fork roof")
    return roof.zmin - b.zmax


def check_site(name, x, y, tip, original, front, back, pcb, harness=None):
    # Crop only the stationary geometry. This window exceeds all tested
    # positions and includes the housing, PCB edge and shell lip.
    window = cq.Solid.makeBox(12, 7, 9, (x - 6, -2, -9))
    sweep = sweep_envelope(tip, x)
    if harness is not None:
        gap = clearance(sweep, harness, f"{name} vs harness")
        print(f"{name} swept tip to harness ≥ {gap:.3f} mm")
    if sweep.cut(window).Volume() > TOL:
        raise ValueError("Test window no longer covers the full travel")
    old, face, rear, board = (s.intersect(window) for s in (original, front, back, pcb))
    fixed, nub = fixed_and_moving(board, x, y)
    baseline = read(ORDER / "preview" / f"tip_{name.lower()}.step")
    old_vol = at_x(baseline, x + NOMINAL).intersect(old).Volume()
    print(f"{name}   old front at +{NOMINAL:.2f} mm: {old_vol:.4f} mm³ interference")
    gap = roof_gap(tip, nub)
    print(f"  Roof gap: {roof_gap(baseline, nub):.3f} → {gap:.3f} mm, 0.60 mm roof")
    if gap < 0.20 - TOL:
        raise ValueError(f"{name} roof clears the paddle by less than 0.20 mm")
    print("  tip ΔX   nub ΔX   front    back    fixed PCB   fork to nub (mm)")
    for delta, actuator in (
        (-EXTREME, -LIMIT),
        (-NOMINAL, -NOMINAL),
        (0, 0),
        (NOMINAL, NOMINAL),
        (EXTREME, LIMIT),
    ):
        moving = at_x(tip, x + delta)
        paddle = at_x(nub, x + actuator)
        label = f"{name} {delta:+.2f}"
        gaps = [
            clearance(moving, obj, f"{label} vs {part}")
            for part, obj in (("front", face), ("back", rear), ("PCB", fixed))
        ]
        fork = clearance(moving, paddle, f"{label} vs actuator", allow_contact=True)
        if abs(delta) == EXTREME and fork > TOL:
            raise ValueError(f"{label} fails to engage the switch at full play")
        print(
            f"  {delta:+6.2f}   {actuator:+6.2f}   {gaps[0]:.3f}   {gaps[1]:.3f}"
            f"      {gaps[2]:.3f}       {fork:.3f}"
        )
    # Expand the paddle in tip-relative coordinates to test the complete range
    # of backlash, including reversal between the two driven sides.
    b = at_x(nub, x).BoundingBox()
    paddle_sweep = cq.Solid.makeBox(
        b.xlen + P.TIP_POCKET_PLAY,
        b.ylen,
        b.zlen,
        (b.xmin - P.TIP_POCKET_PLAY / 2, b.ymin, b.zmin),
    )
    clearance(at_x(tip, x), paddle_sweep, name + " fork sweep", allow_contact=True)
    # A swept prism checks the fixed clearances between the exact poses too.
    margins = [
        clearance(sweep, obj, f"{name} swept envelope vs {part}")
        for part, obj in (("front", face), ("back", rear), ("PCB", fixed))
    ]
    print(
        "  Continuous sweep lower bounds (front / back / fixed PCB) "
        + " / ".join(f"{gap:.3f}" for gap in margins)
        + " mm"
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--front", type=Path, required=True)
    parser.add_argument("--rear", type=Path, required=True)
    parser.add_argument("--power", type=Path, required=True)
    parser.add_argument("--mute", type=Path, required=True)
    parser.add_argument("--harness", type=Path)
    args = parser.parse_args()
    harness = read(args.harness) if args.harness else None
    if harness is not None and len(harness.Solids()) != 19:
        raise ValueError("Expected 11 conductors and 8 seated plug envelopes")

    parts = (
        read(ORDER / "shell_front.step"),
        read(args.front),
        read(args.rear),
        read(ORDER / "pcb_placed.step"),
        harness,
    )
    check_site("Power", P.POWER_SW_X, P.POWER_SW_Y, read(args.power), *parts)
    check_site("Mute", P.MUTE_SW_X, P.MUTE_SW_Y, read(args.mute), *parts)
    print(
        "PASS. Fork side contact at full play is intentional. Check printed fit, "
        "detents and stop loads on hardware."
    )


if __name__ == "__main__":
    main()
