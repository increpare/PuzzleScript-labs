"""Optional Pocket face, built from the Rev B shell in assembled millimetres.

Run with the case Python, e.g. python tools/pocket_face.py --out /tmp/face.
The standard case builder and order pack retain their original geometry.
"""

import argparse
import math
from pathlib import Path
import sys
import tempfile

import cadquery as cq

CASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CASE))
import params as P
import shell_front
import slide_tip
from pocket_mute_tip import stl_bounds

# Tip centre can run 0.85 mm each way plus 0.15 mm fork play.
MAX_THROW = 1.7
RUNNING_GAP = 0.20
SPAN = MAX_THROW + P.TIP_POCKET_PLAY + 2 * RUNNING_GAP
GRIP_HEIGHT = 0.30
GRIP_LAND = 1.30
ROW_HEIGHT = 2.45
COURSE = 3.05
FIRST_COURSE = 13.44
COURSE_COUNT = 10
JOINT_WIDTH = 0.56
EDGE_ROUND = 0.15
DEBOSS = 0.22
EMBLEM_DEPTH = 0.24
MARK_DEPTH = 0.20
FONT = CASE.parents[2] / "tools/puzzlescriptmis-app/data/font/Share/Share-Bold.ttf"
PIXELS = CASE.parents[2] / "src/js/font.js"


def q1_recess(front):
    """Relieve only the upper part of the end wall of the H1 loading chute.

    The mouth faces left, beside Q1. Keep the end closed for the entire
    width up to depth 2.90. The residual wall is 1.40 mm tall. The notch
    spans less than the nominal 4.0 mm nut width. No screw cage is cut.
    """
    # The controller moves with the bottom edge in both height studies.
    h1_x, h1_y = P.PCB_MOUNTS[0]
    cutter = (cq.Workplane("XY").box(2.0, 3.75, 2.1)
              .edges("|X and >Z").fillet(0.10)
              .translate((h1_x - 9.5, P.BODY_H - h1_y - 0.85, -3.95)).val())
    return front.cut(cutter).clean()


def blank():
    """Centre the openings on the slider travel, independently of the STEP pose."""
    cuts = [
        slide_tip.tip_cavity_at(x, y, centre=x, span=SPAN)
        for x, y in ((P.POWER_SW_X, P.POWER_SW_Y), (P.MUTE_SW_X, P.MUTE_SW_Y))
    ]
    return q1_recess(shell_front.build(slide_openings=cuts[0].union(cuts[1])).val())


def prism(outline, depth):
    return (
        cq.Workplane("XY")
        .polyline(outline)
        .close()
        .extrude(depth + 0.1)
        .translate((0, 0, -depth))
        .val()
    )


def bitmap(rows, pitch, grow, depth):
    """Expand horizontal runs to connect diagonal pixels in a real engraving."""
    import re

    runs = []
    for row, line in enumerate(rows):
        for run in re.finditer("1+", line):
            x0, x1 = run.span()
            runs.append(
                cq.Solid.makeBox(
                    (x1 - x0) * pitch + 2 * grow,
                    pitch + 2 * grow,
                    depth + 0.1,
                    (
                        (x0 - len(line) / 2) * pitch - grow,
                        (len(rows) / 2 - row - 1) * pitch - grow,
                        -depth,
                    ),
                )
            )
    return runs[0].fuse(*runs[1:]).clean()


def wordmark():
    """Use the game engine's own five-column type. Read the bitmap data only."""
    import re

    glyphs = dict(re.findall(r"'([a-zA-Z])':\s*`([01\n]+)`", PIXELS.read_text()))
    word = "PuzzlePocket"
    pitch = 0.588
    advance = 6.35 * pitch
    for i, char in enumerate(word):
        rows = glyphs[char].strip().splitlines()[3:10]
        if len(rows) != 7 or any(len(row) != 5 for row in rows):
            raise ValueError(f"Unexpected font.js metrics for {char}")
        glyph = bitmap(rows, pitch, 0.117, MARK_DEPTH)
        yield glyph.rotate((0, 0, 0), (0, 0, 1), 90).translate(
            (8.95, P.BODY_H - 27.5 + (i - (len(word) - 1) / 2) * advance, 0)
        )


def legend(label, x, y):
    if not FONT.is_file():
        raise FileNotFoundError(FONT)
    text = (
        cq.Workplane("XY")
        .text(label, 3.04, DEBOSS + 0.1, fontPath=str(FONT), combine=False, clean=False)
        .val()
    )
    b = text.BoundingBox()
    return text.translate(
        (x - (b.xmin + b.xmax) / 2, P.BODY_H - y - (b.ymin + b.ymax) / 2, -DEBOSS)
    )


def artwork():
    yield from wordmark()
    for title, x, y in [
        ("UNDO", P.UNDO_X, P.UNDO_Y - 8.55),
        ("ACTION", P.ACT_X, P.ACT_Y + 8.45),
        ("MENU", P.MENU_X, P.MENU_Y + 4.05),
        ("RESTART", P.RESET_X, P.RESET_Y + 7.05),
    ]:
        yield legend(title, x, y)

    # Stepped arrows and the little open-mouthed Pocket face.
    mx, my = 42.35, P.BODY_H - 63.0
    face = ("0111110", "1111111", "1011101", "1111111", "1100011", "1100011", "0111110")
    yield bitmap(face, 0.74, 0, EMBLEM_DEPTH).translate((mx, my, 0))
    arrow = bitmap(("0011100", "0111110", "1100011"), 0.74, 0, EMBLEM_DEPTH)
    for angle in range(0, 360, 90):
        yield (
            arrow.translate((0, 4.84, 0))
            .rotate((0, 0, 0), (0, 0, 1), angle)
            .translate((mx, my, 0))
        )

    # Power and speaker pictograms read directly from the south edge.
    power = (
        cq.Workplane("XY")
        .circle(1.43)
        .circle(1.02)
        .extrude(0.32)
        .cut(cq.Workplane("XY").box(1.12, 2, 1).translate((0, 1.48, 0)))
        .val()
    )
    bar = (
        cq.Workplane("XY")
        .slot2D(1.48, 0.43, 90)
        .extrude(0.32)
        .translate((0, 0.82, 0))
        .val()
    )
    horn = prism(
        [
            (-1.65, -0.56),
            (-1.02, -0.56),
            (-0.10, -1.31),
            (-0.10, 1.31),
            (-1.02, 0.56),
            (-1.65, 0.56),
        ],
        DEBOSS,
    ).translate((0, 0, DEBOSS))
    cross = (
        cq.Workplane("XY")
        .box(1.72, 0.38, 0.32)
        .union(cq.Workplane("XY").box(0.38, 1.72, 0.32))
    )
    cross = cross.rotate((0, 0, 0), (0, 0, 1), 45).translate((1.1, 0, 0.16)).val()
    for piece, sx in [
        (power, P.POWER_SW_X),
        (bar, P.POWER_SW_X),
        (horn, P.MUTE_SW_X),
        (cross, P.MUTE_SW_X),
    ]:
        yield piece.rotate((0, 0, 0), (1, 0, 0), 90).translate(
            (sx - 5.85, DEBOSS, P.SLIDE_ACTUATOR_Z_ABOVE_PCB - P.PCB_FRONT_Z)
        )


def rounded_brick(start, end, lower, y):
    """An L over the front chamfer, or a flat short brick on either leg."""
    h, inset = GRIP_HEIGHT, 0.14
    knee = P.EDGE_CHAMFER + (math.sqrt(2) - 1) * h
    if start == 0:
        profile = [
            (-h, lower),
            (-h, -knee),
            (knee, h),
            (end, h),
            (end, -inset),
            (P.EDGE_CHAMFER, -inset),
            (inset, -P.EDGE_CHAMFER),
            (inset, lower),
        ]
        tile = (
            cq.Workplane("XZ")
            .polyline(profile)
            .close()
            .extrude(ROW_HEIGHT)
            .edges("|Y")
            .fillet(0.18)
            .edges("not |Y")
            .fillet(0.105)
        )
    else:
        tile = (
            cq.Workplane("XY")
            .box(end - start, ROW_HEIGHT, h + inset, centered=False)
            .edges("|Z")
            .fillet(0.30)
            .edges(">Z")
            .fillet(EDGE_ROUND)
            .translate((start, -ROW_HEIGHT, -inset))
        )
        if start < 0:
            tile = tile.rotate((0, 0, 0), (0, 1, 0), -90)
    return tile.translate((0, y + ROW_HEIGHT / 2, 0)).val()


def course_centre(i):
    """Model Y from the switch end, common to both halves of the wrap."""
    return FIRST_COURSE + i * COURSE


def grip_tiles(*, wrap=False):
    # The return of each brick follows the perimeter bevel. Keep the lap and
    # lower corner rolls clear. Limit the nearest *edge*, not just the centre.
    for right in (False, True):
        controls = (
            [(P.ACT_X, P.ACT_Y, P.AB_CAP_D / 2), (P.GRILLE_X, P.GRILLE_Y, 7.5)]
            if right
            else [(P.DIR_CX - P.DIR_RADIUS, P.DIR_CY, P.DIR_CAP_D / 2)]
        )
        for i in range(COURSE_COUNT):
            y = course_centre(i)
            extent = 8.6
            if right and abs(y - (P.BODY_H - P.ACT_Y - 8.45)) < 3.5:
                extent = 6.65  # also clear the ACTION legend
            for x, cy, r in controls:
                dy = max(0, abs(y - (P.BODY_H - cy)) - ROW_HEIGHT / 2)
                radius = r + P.CAP_CLEAR + GRIP_LAND
                if dy < radius:
                    edge = P.BODY_W - x if right else x
                    extent = min(extent, edge - math.sqrt(radius**2 - dy**2))
            joint = 2.45 if i % 2 else 5.35
            split = extent - joint >= 2.05
            tiles = [
                rounded_brick(
                    0, joint if split else extent, -5.97 if i % 2 else -3.08, y
                )
            ]
            if split:
                tiles.append(rounded_brick(joint + JOINT_WIDTH, extent, 0, y))
            if wrap:
                # The split crosses a brick, not a mortar joint. Trim it
                # after rounding so both halves have the same section at
                # the split. No added material reaches the sliding lap.
                split_z = -(P.BODY_T - P.LID_T)
                end = -((5.97 if i % 2 else 3.08) + JOINT_WIDTH)
                tail = rounded_brick(split_z - .5, end, 0, y)
                tiles.append(tail.intersect(cq.Solid.makeBox(
                    2, COURSE, 5, (-1, y - COURSE/2, split_z))))
            elif not i % 2:
                tiles.append(rounded_brick(-5.97, -3.64, 0, y))
            for tile in tiles:
                yield tile.mirror("YZ", (P.BODY_W / 2, 0, 0)) if right else tile


def validate(s):
    if len(s.Solids()) != 1 or not s.isValid():
        raise ValueError("Invalid front solid")
    return s


def finish(base, *, wrap=False):
    validate(base)
    tiles = list(grip_tiles(wrap=wrap))
    print("Grip bricks", len(tiles))
    grip = validate(base.fuse(*tiles).clean())
    engraving = list(artwork())
    boxes = [tile.BoundingBox() for tile in tiles]
    for cutter in engraving:
        if not cutter.isValid():
            raise ValueError(f"Invalid engraving at {cutter.Center()}")
        bb = cutter.BoundingBox()
        for bt in boxes:
            if (
                bb.xmin < bt.xmax + 0.90
                and bb.xmax > bt.xmin - 0.90
                and bb.ymin < bt.ymax + 0.90
                and bb.ymax > bt.ymin - 0.90
            ):
                raise ValueError(f"Engraving too close to grip at {cutter.Center()}")
    print("Cutting", len(engraving), "marks")
    face = validate(grip.cut(*engraving).clean())
    removed = grip.Volume() - face.Volume()
    if not 10 < removed < 200:
        raise ValueError(f"Unexpected engraving volume {removed}")
    print(
        f"Relief {grip.Volume() - base.Volume():.2f} mm³, engraving {removed:.2f} mm³"
    )
    return face


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    out = parser.parse_args().out
    out.mkdir(parents=True, exist_ok=True)
    face = finish(blank())
    with tempfile.TemporaryDirectory(dir=out) as stage:
        step, stl = (Path(stage) / name for name in ("front.step", "front.stl"))
        cq.exporters.export(face, str(step))
        loaded = validate(cq.importers.importStep(str(step)).val())
        if abs(loaded.Volume() - face.Volume()) > 0.01:
            raise ValueError("STEP volume changed")
        # Mesh the published STEP. This also isolates the tessellator from
        # any old triangulations held by OCC during the original booleans.
        loaded.exportStl(
            str(stl), tolerance=0.009, angularTolerance=0.14, relative=False
        )
        print("Closed STL, bounds", stl_bounds(stl, check=True))
        for path in (step, stl):
            path.replace(out / path.name)


if __name__ == "__main__":
    main()
