"""Optional, isolated 97 mm fit study for 50 or 52 x 34 x 5 mm inert packs.

Run once per pack in a fresh Python process. The Rev D CAD directory and
mod.npz are read-only inputs. No production, artwork or print export is made.
"""
import argparse
import os
from pathlib import Path
import sys

for var in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "VECLIB_MAXIMUM_THREADS",
            "VTK_SMP_MAX_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
    os.environ[var] = "1"

import cadquery as cq
import numpy as np
from OCP.BOPAlgo import BOPAlgo_Options
from OCP.OSD import OSD_Parallel

BOPAlgo_Options.SetParallelMode_s(False)
OSD_Parallel.SetUseOcctThreads_s(True)

CASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CASE))
import params as P
from tools import pocket_harness as harness
from tools import check_harness_clearance as clearance

DELTA = 4.0
BASE_HEIGHT = 93.0


def layout(width):
    # Apply to this worker only, before any rear envelope is constructed.
    # Preserve both arc radii, the rise and the original length of the
    # taper. The added length is entirely in the flat maximum-depth band.
    if P.BODY_H != BASE_HEIGHT or P.BODY_T != 13.3 or P.CELL_H != 30:
        raise ValueError("Check Rev D dimensions before reusing this study")
    for key in ("BODY_H", "DECK_PLATEAU_Y1", "DECK_TAPER_Y0", "DECK_TAPER_Y1",
                "DISPLAY_PLUG_MODEL_Y", "DIR_CY", "UNDO_Y", "ACT_Y", "RESET_Y",
                "MENU_Y", "PCB_Y", "PCB_DRIVER_NOTCH_Y", "GRILLE_Y",
                "PCB_FRONT_STOP_Y", "POWER_SW_Y", "MUTE_SW_Y", "CELL_LEAD_SLOT_Y"):
        setattr(P, key, getattr(P, key) + DELTA)
    for key in ("PCB_SUPPORT_PADS", "PCB_MOUNTS", "EXTRA_BOSSES"):
        setattr(P, key, tuple((x, y + DELTA) for x, y in getattr(P, key)))
    P.CELL_W, P.CELL_H = width, 34.0
    if width == 52:
        P.BATT_X, P.BATT_Y, P.BATT_CLEAR = 7.5, 58.0, 0.4
        P.PCB_FRONT_STOP_X = 6.5
    P.PCB_RIB_X0 = P.BATT_X - P.BATT_CLEAR - 1.2
    P.PCB_RIB_X1 = P.BATT_X + P.CELL_W + P.BATT_CLEAR + 1.2
    P.PCB_RIB_Y1 = P.BATT_Y - P.BATT_CLEAR
    P.PCB_RIB_Y0 = P.PCB_RIB_Y1 - 1.4


def box(margin, extra):
    """Expanded pack in placed STEP coordinates, with front insulation retained."""
    left, top = P.BATT_X - margin, P.BATT_Y - margin
    w, h = P.CELL_W + 2 * margin, P.CELL_H + 2 * margin
    t = P.CELL_T + extra
    return cq.Solid.makeBox(w, h, t, (left, P.BODY_H - top - h,
                                      -(P.PCB_FRONT_Z + P.PCB_T + P.PET_T + t)))


def step(path):
    body = cq.importers.importStep(str(path)).val()
    if not body.Solids() or not body.isValid():
        raise ValueError(f"Invalid STEP {path.name}")
    return body


def save(obj, path):
    if not obj.isValid() or len(obj.Solids()) != 1:
        raise ValueError(f"Invalid solid for {path.name}")
    cq.exporters.export(obj, str(path))
    restored = step(path)
    if abs(restored.Volume() - obj.Volume()) > 0.1:
        raise ValueError(f"Volume changed in {path.name}")
    return restored


def check_volume(name, a, b, *, diagnose=False):
    hit = a.intersect(b)
    volume = hit.Volume()
    print(f"{name} overlap {volume:.7f} mm³")
    if volume > 1e-5:
        for solid in hit.Solids():
            bb = solid.BoundingBox()
            print(f"  Witness X {bb.xmin:.3f}..{bb.xmax:.3f}, "
                  f"layout Y {P.BODY_H-bb.ymax:.3f}..{P.BODY_H-bb.ymin:.3f}, "
                  f"Z {bb.zmin:.3f}..{bb.zmax:.3f}")
        if not diagnose:
            raise ValueError(name)
    return volume


def pack_fit(rear, pcb, j3, out):
    import shell_back as back
    import side_arc
    skin = side_arc._envelope().Shells()[0]
    stock = skin.distance(back.cell_floor_relief().val().Shells()[0])
    print(f"Case 90 x {P.BODY_H:g}, upper {P.BODY_T:.1f}, crest {P.DECK_ZONE_T:.1f} mm")
    print(f"Flat crest Y {P.DECK_PLATEAU_Y0:.4f} to {P.DECK_PLATEAU_Y1:.4f}, "
          f"taper radius {P.DECK_TAPER_R:.4f} mm")
    print(f"Dummy X {P.BATT_X:g}..{P.BATT_X+P.CELL_W:g}, "
          f"Y {P.BATT_Y:g}..{P.BATT_Y+P.CELL_H:g}, depth 6.30..11.30")
    print(f"Floor cutter to outer envelope {stock:.5f} mm")
    bearing = P.PCB_RIB_Y1 - max(P.PCB_RIB_Y0, P.PCB_Y)
    print(f"Rail Y {P.PCB_RIB_Y0:.2f}..{P.PCB_RIB_Y1:.2f}, PCB edge Y {P.PCB_Y:.2f}, "
          f"nominal bearing width {bearing:.2f} mm")
    if stock < 1.20 or bearing <= 0:
        raise ValueError("Check outside stock and controller bearing")
    for m, reserve in ((back.CELL_TEST_MARGIN, back.CELL_FLOOR_RESERVE),
                       (P.BATT_CLEAR, back.CELL_FENCE_RESERVE)):
        pack = box(m, P.CELL_SWELL + reserve - 1e-5)
        check_volume(f"Dummy +0.50 thickness +{reserve:.2f} reserve, ±{m:.2f} / rear", pack, rear)
    expanded = box(P.BATT_CLEAR, P.CELL_SWELL)
    check_volume("Expanded dummy / J3", expanded, j3)
    print(f"Expanded dummy to seated J3 {expanded.distance(j3):.5f} mm")
    print(f"Expanded dummy to controller {expanded.distance(pcb):.5f} mm")
    save(box(0, 0), out / "dummy.step")
    save(expanded, out / "expanded-envelope.step")


def build(out):
    import pocket_face
    import shell_back as back
    print("Omitting surface decoration on both mechanical shells")
    front = save(pocket_face.blank(), out / "front.step")
    rear = save(back.build_back(revised_interior=True, apply_rear_texture=False).val(),
                out / "rear.step")
    return front, rear


def check_front(front, pcb, reference):
    import shell_front
    import nut_traps
    site = nut_traps.sites()[4]
    h1 = shell_front.to_model_space(nut_traps.controller_loading_sweep(site)).val()
    check_volume("H1 nut loading sweep / study front", h1, front)
    stop = shell_front.to_model_space(shell_front.pcb_front_stop()).val()
    if stop.cut(front).Volume() > 1e-6:
        raise ValueError("Check front stop")
    print(f"Front stop X{P.PCB_FRONT_STOP_X:g} opposite left fence. "
          f"Gap to board {stop.distance(pcb):.5f} mm")
    q1 = [s for s in pcb.Solids()
          if abs(s.BoundingBox().center.x - 54.15) < .02
          and abs(s.BoundingBox().center.y - 36.15) < .02]
    if len(q1) != 1:
        raise ValueError("Check Q1 position")
    part = q1[0]
    print(f"Q1 to recessed wall {front.distance(part):.5f} mm")
    for label, path in (("Rev D", reference), ("Standard", CASE / "out/order/shell_front.step")):
        previous = step(path)
        print(f"{label} unchanged reference / Q1 "
              f"{previous.intersect(part).Volume():.7f} mm³, "
              f"reversed {part.intersect(previous).Volume():.7f} mm³")


def longer(route):
    """Insert 4 mm of straight lead through the wider board gap.

    These routes are still in the original harness layout frame, with Y
    measured from the original display edge. The upper ends move to Y-4.
    """
    for i, segment in enumerate(route.pieces):
        a, b = segment[:2]
        if (len(segment) == 2 and a[1] > b[1] and 51 < a[1] < 60
                and abs(a[0] - b[0]) + abs(a[2] - b[2]) < 1e-6):
            break
    else:
        raise ValueError(f"No straight vertical run from {route.pieces[0][0]}")
    delta = np.array([0, -DELTA, 0])
    for k in range(i, len(route.pieces)):
        a, b, *arc = route.pieces[k]
        if arc:
            arc[0] = arc[0] + delta
        route.pieces[k] = (a if k == i else a + delta, b + delta, *arc)
    route.length += DELTA
    route.p = route.p + delta
    return route


def audio(pin):
    # The long section is sloped, so recompute its two tangent blends.
    i = pin - 1
    x, u = harness.SPEAKER_X[i], 38.9976 - 1.25 * i
    a = 68.95 + 1.2 * i
    turn, end = 51.55 - i * 3.65 - DELTA, 49.922 - DELTA
    y = end + (1 - 2 * i) * 0.52
    q = harness.Route(0.34, (x, 90, 4.35)).line((x, 90.04, 4.35))
    q.arc((x, 90.04, 6.35), (x, 90.04, 5.35), (0, 1, 0))
    q.rounded((x, 88.4 - i * 0.40, 6.35, 1.35), (a, 86.6 - i * 1.45, 7.2, 2),
              (a, 77, 9.2, 3), (a, 69.3, 11.8, 3), (a, 62, 13.2, 3),
              (a, turn, 13.42, 3.8 + i), (49, turn, 13.42, 2), (44, turn, 13.72, 2),
              (u, turn, 13.72, 1.05), (u, y, 13.72))
    return q.arc((u, end, 13.2), (u, y, 13.2))


def wires():
    result = harness.routes()
    for name, route in result.items():
        ref, pin = name.split(".")
        if ref == "J3":
            continue
        route = audio(int(pin)) if ref == "SP" else longer(route)
        expected = np.array(harness.module_exit(harness.MATES[ref], int(pin))) - (0, DELTA, 0)
        if not np.allclose(route.p, expected, rtol=0, atol=1e-5):
            raise ValueError(f"Check exit at {name}")
        result[name] = route
    return result


def hardware(parts):
    # STEP Y is bottom-origin. Display fasteners move +4 in this frame.
    # Controller fasteners, board, speaker and sliders are bottom referenced.
    fasteners = step(parts / "fasteners_placed.step").Solids()
    upper = [s for s in fasteners if s.Center().y > 40]
    if len(upper) != 8 or len(fasteners) != 12:
        raise ValueError("Check the fastening pattern")
    return cq.Compound.makeCompound([s.translate((0, DELTA, 0))
                                     if s.Center().y > 40 else s for s in fasteners])


def compare_envelopes():
    """Local corner sensitivity on the same smooth shell, not a component selection."""
    from unittest.mock import patch
    import shell_back as back
    import side_arc

    skin = side_arc._envelope().Shells()[0]
    print("97 mm shell. Candidate, X/Y origin, fence allowance, floor cutter to exterior in mm")
    for w, h, t, x, y, play in ((50, 34, 5, 9, 59, .60),
                                 (52, 34, 5, 7, 59, .60),
                                 (52, 34, 5, 7.5, 58, .60),
                                 (52, 34, 5, 7.5, 58, .40),
                                 (52.5, 34.5, 5.2, 7, 58, .40),
                                 (48, 30, 5.5, 11, 63, .60)):
        with patch.multiple(P, CELL_W=w, CELL_H=h, CELL_T=t, BATT_X=x,
                            BATT_Y=y, BATT_CLEAR=play):
            stock = skin.distance(back.cell_floor_relief().val().Shells()[0])
            print(f"{w:g} × {h:g} × {t:g} at {x:g}, {y:g} play ±{play:.2f} stock {stock:.5f}")


def cap_study(out, front, board, front93):
    from assemble_pocket_face import check_caps
    from study_cap_motion import verify_caps

    caps = CASE / "out/sculpted_buttons/placed"
    roles = ("up", "down", "left", "right", "undo", "action", "reset", "menu")
    raw = {role: step(caps / f"cap_{role}.step") for role in roles}
    fronts = {f"{P.BODY_H:g} mm": front}
    if front93:
        fronts["93 mm"] = step(front93)
    revised = verify_caps(raw, fronts, board, out, save)
    check_caps(front, revised)
    return cq.Compound.makeCompound(list(revised.values()))


def controls(parts, front, rear):
    from check_pocket_travel import check_site

    old = step(CASE / "out/order/shell_front.step")
    board = step(parts / "pcb_placed.step")
    plugs = [s if k in ("J1", "J2", "J3", "J4") else s.translate((0, DELTA, 0))
             for k, s in harness.plugs().items()]
    cables = cq.Compound.makeCompound([*plugs, *harness.solids(wires()).values()])
    for name, x, y in (("Power", P.POWER_SW_X, P.POWER_SW_Y),
                       ("Mute", P.MUTE_SW_X, P.MUTE_SW_Y)):
        check_site(name, x, y, step(parts / f"{name.lower()}.step"),
                   old, front, rear, board, cables)
    print("PASS control fit and slide motion")


def run(args):
    out = args.out.resolve()
    parts = args.parts.resolve()
    if out == parts or out.is_relative_to(CASE / "out"):
        raise ValueError("Use a separate study folder")
    out.mkdir(parents=True, exist_ok=True)
    layout(args.width)
    if args.check_existing or args.controls_only:
        front, rear = (step(out / name) for name in ("front.step", "rear.step"))
    else:
        front, rear = build(out)
    pcb = step(parts / "pcb_placed.step")
    caps = cap_study(out, front, pcb, args.front93)
    if args.controls_only:
        compare_envelopes()
        controls(parts, front, rear)
        return
    fasteners = hardware(parts)
    plugs = {k: (s if k in ("J1", "J2", "J3", "J4") else s.translate((0, DELTA, 0)))
             for k, s in harness.plugs().items()}
    pack_fit(rear, pcb, plugs["J3"], out)
    from assemble_pocket_face import check_rear_fit
    display = check_rear_fit(front, rear, pcb, fasteners)
    check_front(front, pcb, parts / "front.step")
    speaker = harness.payload()["Speaker"]
    check_volume("Speaker / rear", speaker, rear)
    overlap = check_volume("Speaker / front", speaker, front, diagnose=True)
    check_volume("J3 plug / rear", plugs["J3"], rear)
    check_volume("J3 plug / controller", plugs["J3"], pcb)
    for pin in (1, 2):
        wire = harness.pack(pin)
        print(f"Assumed J3 pin {pin} exit X{wire.p[0]:.3f}, Y{wire.p[1]+DELTA:.3f}, "
              f"depth {wire.p[2]:.3f}, length {wire.length:.3f} mm")
        check_volume(f"J3.{pin} / rear", wire.solid(), rear)
    print("PASS for inert dummy geometry only")

    # Use the same triangle-based clearance routine as the 93 mm study.
    # The display transform is the only change in placed STEP coordinates.
    bodies = {"front": front, "rear": rear, "pcb_placed": pcb, "fasteners_placed": fasteners,
              "cell": box(0, 0), "speaker": speaker}
    print("Checking the longer harness")
    paths = wires()
    leads = {name: clearance.Wire(q.sample() * [1, -1, -1] + [0, BASE_HEIGHT, 0], q.r)
             for name, q in paths.items()}
    surfaces = {name: clearance.Surface.from_shape(s) for name, s in bodies.items()}
    with np.load(args.module, allow_pickle=False) as data:
        xyz = data["xyz"].astype(float)
        xyz[:, 1] = P.BODY_H - xyz[:, 1]
        xyz[:, 2] += 0.01482
        surfaces["display"] = clearance.Surface(xyz, data["f"], data["labels"])
    plug_mesh = {name: clearance.Surface.from_shape(s) for name, s in plugs.items()}
    passed = clearance.check(leads, surfaces, plug_mesh)
    print("PASS" if passed else "FAIL", "11 nominal wires and 8 plug envelopes, excluding supplier leads")
    for key, route in paths.items():
        print(f"{key} exposed {route.length:.3f} mm, minimum radius {route.minimum:.3f} mm")

    asm = cq.Assembly(name="97 mm disconnected fit study")
    colours = {"front": "78509c", "rear": "ebe7dd", "pcb_placed": "42765a",
               "fasteners_placed": "8e939d", "cell": "d0b988", "speaker": "37353c",
               "Display PCB proxy": "45625c"}
    from assemble_pocket_face import colour
    for key, shape in {**bodies, "Display PCB proxy": display}.items():
        asm.add(shape, name=key, color=colour(colours[key]))
    for name, obj in {**plugs, **harness.solids(paths)}.items():
        asm.add(obj, name=name, color=harness.cable_colour(name))
    asm.add(caps, name="Caps", color=colour("ffffff"))
    for key, path in (("Mute", parts / "mute.step"), ("Power", parts / "power.step")):
        asm.add(step(path), name=key, color=colour("ffffff"))
    dest = out / "fit-only.step"
    asm.export(str(dest))
    check = step(dest)
    print("Assembly STEP reloaded", len(check.Solids()), "valid solids")
    if not passed or overlap > 1e-5:
        raise ValueError("Review the reported interferences before further use")
    compare_envelopes()
    controls(parts, front, rear)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--parts", type=Path, required=True)
    parser.add_argument("--module", type=Path, required=True)
    parser.add_argument("--width", choices=(50, 52), type=int, required=True)
    parser.add_argument("--front93", type=Path, help="Additional placed 93 mm face for cap checks")
    parser.add_argument("--check-existing", action="store_true")
    parser.add_argument("--controls-only", action="store_true")
    run(parser.parse_args())
