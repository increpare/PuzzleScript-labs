"""Half a millimetre of additional floor clearance in the 93 mm fit study.

Run in a fresh process. Only the lower return, matching pocket, local H2
entry and the texture conforming to that return differ from the compact
layout. Side engraving is applied to rear-base.stl by finish_pocket_rear.py.
"""
import argparse
import math
from pathlib import Path
import sys

CASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CASE))
from tools import study_compact_pack as compact
from tools import study_pack_height as fit
import params as P
import shell_back as back
import side_arc
import joints

ADDED_DEPTH = .50


def configure():
    # Set parameters before the first cached envelope, section or ray query.
    if side_arc._envelope.cache_info().currsize or P.DECK_TAIL_EXTRA:
        raise RuntimeError("Run the clearance study in a fresh process")
    compact.compact_layout()
    P.DECK_TAIL_EXTRA = ADDED_DEPTH
    fall = P.DECK_H - ADDED_DEPTH
    phi = 2 * math.atan(fall / P.DECK_TAPER_RUN)
    P.DECK_TAPER_PHI = math.degrees(phi)
    P.DECK_TAPER_R = fall / (2 * (1 - math.cos(phi)))
    # These are additional clearances beyond the original 0.50 allowance.
    # Do not inflate the nominal or expanded cell model to change the pocket.
    back.CELL_FLOOR_RESERVE += ADDED_DEPTH
    back.CELL_FENCE_RESERVE += ADDED_DEPTH


def check_profile():
    print(f"Lower taper radius {P.DECK_TAPER_R:.5f} mm, angle {P.DECK_TAPER_PHI:.5f} degrees")
    for y in (51.8281, 55.45, 65, 72, 80.33, 84, 89.45, 93):
        old = side_arc._s_curve_depth(y - P.DECK_PLATEAU_Y1, P.DECK_TAPER_RUN,
                                      P.DECK_H, rising=False)
        new = side_arc.rear_deck_extra_at(y)
        print(f"Y{y:7.3f} nominal depth before perimeter roll {P.BODY_T+new:.5f}, "
              f"added {new-old:+.5f} mm")
    for j in joints.back_joints():
        g = j.machine_screw
        lo, hi = j.uncut_skin_range()
        print(f"{j.kind} ({j.x}, {j.y}) M2x{g.length:g} seat Z{j.seat_z:.5f} "
              f"straight depth {g.seat_depth:.5f} tip {g.tip_protrusion:.5f} "
              f"uncut skin Z{lo:.5f} to {hi:.5f}")
    skin = side_arc._envelope().Shells()[0]
    stock = skin.distance(back.cell_floor_relief().val().Shells()[0])
    print(f"Floor cutter to outer envelope {stock:.5f} mm")
    if stock < 1.20:
        raise ValueError("Insufficient stock at rolled corner")


def generate(out):
    from pocket_rear import export_mesh
    if out.resolve().is_relative_to(CASE / "out"):
        raise ValueError("Use a separate non-production study directory")
    out.mkdir(exist_ok=True, parents=True)
    configure()
    check_profile()
    print("Constructing textured lower deck with the compact cable channel")
    rear = fit.save(compact.rear_with_channel(textured=True), out / "rear.step")
    print(f"Round trip volume {rear.Volume():.4f} mm³")
    export_mesh(rear, out / "rear-base.stl")


def assemble(out, parts, module):
    """Re-use the compact board, controls, wires and the corrected face."""
    if out.resolve().is_relative_to(CASE / "out") or out.resolve() == parts.resolve():
        raise ValueError("Use a new non-production output directory")
    configure()
    compact.verify_assembly(out, parts, parts / "front.step", module,
                            fit.step(out / "rear.step"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--parts", type=Path, help="Compact CAD folder to assemble after generation")
    parser.add_argument("--module", type=Path, help="Measured module mesh for the assembly check")
    args = parser.parse_args()
    if bool(args.parts) != bool(args.module):
        parser.error("Pass --parts and --module together")
    if args.parts:
        assemble(args.out, args.parts, args.module)
    else:
        generate(args.out)
