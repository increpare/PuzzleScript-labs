"""Optional 50 × 34 × 5 mm inert envelope in the 93 mm Pocket.

Run from the case directory in a fresh process. --parts is the Rev D study
CAD folder. --front is the Q1-corrected 93 mm STEP. This does not export
order files or change the display, PCB, switches or exterior dimensions.
"""
import argparse
from pathlib import Path
import sys

CASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CASE))
from tools import study_pack_height as fit
from tools import pocket_harness as h
from tools import check_harness_clearance as clearance
import params as P
import cadquery as cq
import numpy as np


def compact_layout():
    if (P.BODY_W, P.BODY_H, P.CELL_W, P.CELL_H, P.CELL_T) != (90, 93, 50, 30, 5):
        raise ValueError("Check baseline size and use a fresh process")
    P.CELL_H = 34.0
    P.BATT_X, P.BATT_Y, P.BATT_CLEAR = 9.5, 55.45, 0.40
    P.PCB_RIB_X0 = P.BATT_X - P.BATT_CLEAR - 1.2
    P.PCB_RIB_X1 = P.BATT_X + P.CELL_W + P.BATT_CLEAR + 1.2
    P.PCB_RIB_Y1 = P.BATT_Y - P.BATT_CLEAR
    P.PCB_RIB_Y0 = P.PCB_RIB_Y1 - 1.4
    if not (P.PCB_RIB_X0 < P.DIR_CX < 46.8 and P.PCB_RIB_Y0 >= P.PCB_Y):
        raise ValueError("Check bearing below Up")


def rear_with_channel(*, textured=False):
    import shell_back as back
    body = back.build_back(revised_interior=True, apply_rear_texture=textured).val()
    # Open from the PCB toward the rear, so the cover can descend onto
    # already seated wires. Retain the root of the rib below the channel.
    cutter = (cq.Workplane("XY").box(10.2, 1.8, 7.30)
              .edges("|Y and <Z").fillet(.40)
              .translate((51.9, P.BODY_H - 54.35, -9.60)).val())
    return body.cut(cutter).clean()


def return_bend(pin):
    """Reuse the path up to the final P4 turn, replacing only the U bend."""
    base = h.i2c(pin)
    start, end = base.pieces[-3]
    x, y, z = start
    u, mouth, depth = base.p
    if not np.allclose([x, y, z, end[1], mouth, depth],
                       [u, 52.7, 12.3, 53.66, 53.302, 9.2], atol=1e-5, rtol=0):
        raise ValueError("Recheck P4 return and first tangent")
    path = h.Route(base.r, base.pieces[0][0])
    for segment in base.pieces[:-3]:
        if len(segment) == 2:
            path.line(segment[1])
        else:
            _, dest, origin, _, tangent, _ = segment
            path.arc(dest, origin, tangent / np.linalg.norm(tangent))
    # All dimensions refer to the centreline. The 0.12 straight is a
    # geometric assumption pending the actual crimp and minimum bend data.
    lower, upper, straight = 1.05, 1.40, 0.12
    turn = mouth + straight + lower
    path.line((x, turn - upper, z))
    path.arc((x, turn, z - upper), (x, turn - upper, z - upper))
    path.line((x, turn, depth + lower))
    path.arc((x, turn - lower, depth), (x, turn - lower, depth + lower))
    return path.line(base.p)


def compact_routes():
    paths = h.routes()
    for pin in range(1, 5):
        paths[f"J1.{pin}"] = return_bend(pin)
    h.check_contacts(paths)
    return paths


def compare_sizes():
    """Hold the right edge, top edge, insulation and extra thickness fixed."""
    from unittest.mock import patch
    import shell_back as back
    import side_arc

    skin = side_arc._envelope().Shells()[0]
    for w, t in ((50, 5.0), (50, 5.2), (52, 5.0)):
        with patch.multiple(P, CELL_W=w, BATT_X=59.5 - w, CELL_T=t):
            stock = skin.distance(back.cell_floor_relief().val().Shells()[0])
            print(f"Corner screen {w} × 34 × {t:g} mm, X{P.BATT_X}..59.5, "
                  f"floor to smooth exterior {stock:.5f} mm (target ≥1.20)")


def run(args):
    out, parts = args.out.resolve(), args.parts.resolve()
    if out == parts or out.is_relative_to(CASE / "out") or args.front.resolve().parent == out:
        raise ValueError("Use a separate, non-production output directory")
    out.mkdir(parents=True, exist_ok=True)
    compact_layout()
    print("93 mm shell, 50 × 34 × 5 dummy. Plain rear with no decorative cuts.")
    print("Support under Up 1.40 mm, channel X46.8–57.0 mm, depth to 13.25 mm")
    compare_sizes()
    rear = fit.save(rear_with_channel(), out / "rear.step")
    verify_assembly(out, parts, args.front, args.module, rear)


def verify_assembly(out, parts, front_path, module_path, rear, *, seated=False):
    """Check either 93 mm rear using its own configured floor and profile."""
    from assemble_pocket_face import check_rear_fit, colour
    from check_pocket_travel import check_site
    front, pcb, fasteners = map(fit.step, (front_path, parts / "pcb_placed.step",
                                         parts / "fasteners_placed.step"))
    options = {}
    caps_for_face = fit.cap_study
    if seated:
        from tools import fit_buttons, fit_speaker
        caps_for_face = fit_buttons.cap_study
        options['jp3_mated'] = fit_speaker.MATED
    plugs = h.plugs(**options)
    fit.pack_fit(rear, pcb, plugs["J3"], out)
    expanded = fit.box(P.BATT_CLEAR, P.CELL_SWELL)
    fit.check_volume("Expanded envelope / board", expanded, pcb)
    fit.check_volume("Expanded envelope / fasteners", expanded, fasteners)
    fit.check_front(front, pcb, parts / "front.step")
    display = check_rear_fit(front, rear, pcb, fasteners)
    caps = caps_for_face(out, front, pcb, None)
    paths = compact_routes()
    if seated:
        paths = fit_speaker.routes(paths)
        fit_speaker.verify(rear, module_path, paths)
    h.export(out, wires=paths, **options)
    wires = h.solids(paths)
    for name, cable in wires.items():
        path = paths[name]
        print(f"{name} exposed {path.length:.3f} mm, min radius {path.minimum:.3f} mm")
        if not name.startswith("J3."):
            gap = cable.distance(expanded)
            print(f"  wire / enlarged envelope {gap:.4f} mm")
            if gap < .1:
                raise ValueError("Expanded pack cable margin")
    for name, plug in plugs.items():
        if plug.distance(expanded) < .1:
            raise ValueError(f"{name} / expanded pack margin")
    payload = h.payload()
    for name, obj in payload.items():
        fit.check_volume(name + " / rear", obj, rear)
        fit.check_volume(name + " / front", obj, front)
    bodies = {"front": front, "rear": rear, "pcb_placed": pcb, "fasteners_placed": fasteners,
              "speaker": payload["Speaker"], "cell": payload["Inert_cell"]}
    bundle = cq.Compound.makeCompound([*plugs.values(), *wires.values()])
    for pin in range(1, 5):
        lead = wires[f"J1.{pin}"]
        fit.check_volume(f"J1.{pin} / P4", lead, plugs["P4"])
        print(f"J1.{pin} / new rear {lead.distance(rear):.5f} mm")
        # A channel needs to clear the cable while the lid descends.
        # The channel opens straight toward the board, perpendicular to it.
        if lead.distance(rear) < .1:
            raise ValueError("Check P4 return to rear")
    fit.check_volume("Harness / rear", bundle, rear)
    fit.check_volume("Harness / caps", bundle, caps)
    surfaces = {name: clearance.Surface.from_shape(s) for name, s in bodies.items()}
    surfaces["display"] = clearance.Surface.from_module(module_path)
    leads = {name: clearance.Wire(q.sample(.05) * [1, -1, -1] + [0, P.BODY_H, 0], q.r)
             for name, q in paths.items()}
    plug_mesh = {k: clearance.Surface.from_shape(s) for k, s in plugs.items()}
    if not clearance.check(leads, surfaces, plug_mesh):
        raise ValueError("Review lead paths")
    print("PASS 11 nominal wires and 8 plug envelopes, excluding supplier leads")
    old = fit.step(CASE / "out/order/shell_front.step")
    tips = {}
    for key, x, y in (("Power", P.POWER_SW_X, P.POWER_SW_Y),
                      ("Mute", P.MUTE_SW_X, P.MUTE_SW_Y)):
        tips[key] = fit.step(parts / f"{key.lower()}.step")
        check_site(key, x, y, tips[key], old, front, rear, pcb, bundle)

    asm = cq.Assembly(name="93 mm seated controller study" if seated else "93 mm compact battery study")
    colours = {"front": "78509c", "rear": "ebe7dd", "pcb_placed": "42765a",
               "fasteners_placed": "8e939d", "cell": "d0b988", "speaker": "37353c",
               "Display PCB proxy": "45625c"}
    for key, obj in {**bodies, "Display PCB proxy": display}.items():
        asm.add(obj, name=key, color=colour(colours[key]))
    for key, obj in {**plugs, **wires}.items():
        asm.add(obj, name=key, color=h.cable_colour(key))
    for key, obj in {**tips, "Caps": caps}.items():
        asm.add(obj, name=key, color=colour("ffffff"))
    dest = out / "fit-only.step"
    asm.export(str(dest))
    check = fit.step(dest)
    print("Assembly STEP reloaded", len(check.Solids()), "valid solids")
    if len(check.Solids()) != sum(len(item.obj.Solids()) for item in asm.children):
        raise ValueError("Assembly changed on export")
    print("PASS geometry only. Do not fit a live cell.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("parts", "module", "front", "out"):
        parser.add_argument("--" + key, type=Path, required=True)
    run(parser.parse_args())
