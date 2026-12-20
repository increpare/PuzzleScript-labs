"""Fit review and colour STEP assembly for the optional Pocket enclosure.

The STEP contains the case, guided controls, controller PCB and fasteners.
Add --harness for a second file with the Rev D cables, inert pack, speaker and
display PCB proxy. The populated module mesh is checked separately.
"""

import argparse
from pathlib import Path
import sys
import tempfile

import cadquery as cq

CASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CASE))
import params as P
import joints
import shell_back
import sculpted_buttons as buttons
import place_preview
from pocket_finishes import BUTTONS, IVORY, VIOLET, button_options

ORDER = CASE / "out" / "order"


def read(path):
    return cq.importers.importStep(str(path)).val()


def colour(code):
    return cq.Color(*(int(code[k : k + 2], 16) / 255 for k in (0, 2, 4)))


def check_caps(front, caps):
    for role, part in caps.items():
        b = part.BoundingBox()
        # The flange contacts the stop at the end of travel. Shared faces
        # are expected. Any positive volume of interference is a failure.
        block = cq.Solid.makeBox(
            b.xlen + 2, b.ylen + 2, 6, (b.xmin - 1, b.ymin - 1, -4)
        )
        local = front.intersect(block)
        volumes = []
        for dz in (0, -P.HARD_STOP_AT / 2, -P.HARD_STOP_AT):
            current = part.translate((0, 0, dz))
            volumes.append(current.intersect(local).Volume())
        print(
            f"{role} max overlap {max(volumes):.6f} mm³ at rest, half and full travel"
        )
        if max(volumes) > 1e-5:
            raise ValueError(f"{role} intersects the front")


def check_rear_fit(front, rear, controller, fasteners):
    """Include the full display PCB, its holes and the upper controller land."""
    z = -(P.MODULE_Z + P.MOD_FRONT_STACK)
    board = (cq.Workplane("XY").box(P.MOD_W, P.MOD_H, P.MOD_PCB_T, centered=False)
             .translate((P.MOD_X, P.MOD_Y, z)).edges("|Z").fillet(P.MOD_CORNER_R))
    for j in joints.back_joints():
        if j.kind == "module":
            board = board.cut(cq.Workplane("XY").circle(P.MOUNT_HOLE_D / 2)
                              .extrude(P.MOD_PCB_T + 2).translate((j.x, j.y, z-1)))
    display = shell_back.to_model_space(board).val()
    for label, a, b in (("display / front", display, front),
                        ("display / rear", display, rear),
                        ("controller / front", controller, front),
                        ("controller / rear", controller, rear),
                        ("fasteners / rear", fasteners, rear),
                        ("front / rear", front, rear)):
        overlap = a.intersect(b).Volume()
        print(f"{label} overlap {overlap:.8f} mm³")
        if overlap > 1e-6:
            raise ValueError(f"{label} interference")
    return display


def add_harness(parts, display):
    from tools import pocket_harness as harness

    wires = harness.routes()
    harness.check_contacts(wires)
    parts.add(display, name="Display PCB proxy", color=colour("38685a"))
    cables = {**harness.plugs(), **harness.solids(wires)}
    payload = harness.payload()
    for title, solids in (("Harness", cables), ("Payload", payload)):
        shape = cq.Compound.makeCompound(list(solids.values()))
        for item in parts.children:
            overlap = shape.intersect(item.obj).Volume()
            if overlap > 1e-6:
                raise ValueError(f"{title} / {item.name} overlap {overlap:.7f} mm³")
        print(f"{title} clears case, controls, controller, fasteners and display PCB proxy")
    for name, shape in payload.items():
        parts.add(shape, name=name, color=colour("ccc6ba" if name == "Inert_cell" else "424446"))
    for name, shape in cables.items():
        parts.add(shape, name=name, color=harness.cable_colour(name))


def assemble(folder, buttons_colour="white", with_harness=False):
    place_preview._require_exports()
    front = read(folder / "front.step")
    rear = read(folder / "rear.step")
    controller = read(ORDER / "pcb_placed.step")
    fasteners = read(ORDER / "fasteners_placed.step")
    display = check_rear_fit(front, rear, controller, fasteners)
    caps = {s.role: buttons.placed_cap(s).val() for s in buttons.STATIONS}
    check_caps(front, caps)
    parts = cq.Assembly(name="Pocket study")
    violet, ivory = colour(VIOLET), colour(IVORY)
    parts.add(front, name="Front", color=violet)
    parts.add(rear, name="Rear", color=ivory)
    parts.add(controller, name="Controller", color=colour("247659"))
    parts.add(fasteners, name="Fasteners", color=colour("85817e"))
    tips = {name: read(folder / (name + ".step")) for name in ("mute", "power")}
    for finish in button_options(buttons_colour):
        variant = cq.Assembly(name="Pocket study")
        for item in parts.children:
            variant.add(item.obj, name=item.name, color=item.color)
        for name, part in {**tips, **caps}.items():
            variant.add(part, name=name, color=colour(BUTTONS[finish]))
        filename = "Pocket-assembly.step" if finish == "white" else "Pocket-yellow.step"
        export(folder, variant, filename)
        if with_harness:
            add_harness(variant, display)
            export(folder, variant, filename.replace(".step", "-wired.step"), 82)


def export(folder, parts, filename, count=60):
    with tempfile.TemporaryDirectory(dir=folder) as temp:
        path = Path(temp) / filename
        parts.export(str(path))
        assembly = read(path)
        if len(assembly.Solids()) != count or any(not obj.isValid() or obj.Volume() <= 0 for obj in assembly.Solids()):
            raise ValueError("Unexpected STEP assembly part count")
        print(f"Exported {len(assembly.Solids())} solids in {filename}")
        path.replace(folder / path.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parts", type=Path, required=True)
    parser.add_argument("--buttons", choices=(*BUTTONS, "both"), default="white")
    parser.add_argument("--harness", action="store_true", help="Also write a wired STEP fit study")
    args = parser.parse_args()
    assemble(args.parts, args.buttons, args.harness)
