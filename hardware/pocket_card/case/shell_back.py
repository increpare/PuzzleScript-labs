"""Back shell and controller PCB outline.

Deeper back tray (LID_T) with a shaped full-perimeter lip into the front
cavity. Owns the USB-C aperture. Closes on the module posts / PCB shoulders.

The PCB outline is generated here rather than drawn in KiCad, so it derives
from the enclosure instead of the other way round. It exports DXF for import
as a board outline.

Run:  .venv/bin/python shell_back.py
"""
import functools
import math
import os

import cadquery as cq

import joints
import params as P
import side_arc

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
os.makedirs(OUT, exist_ok=True)


def published_rear_shell_paths(out=OUT):
    """Canonical STL/STEP destinations for the published rear shell."""
    order = os.path.join(out, "order")
    return (
        os.path.join(out, "shell_back.stl"),
        os.path.join(out, "shell_back.step"),
        os.path.join(order, "shell_back.stl"),
        os.path.join(order, "shell_back.step"),
    )


def export_published_rear_shell(back, out=OUT):
    """Export one built rear shell to every published STL/STEP alias."""
    paths = published_rear_shell_paths(out)
    for path in paths:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        cq.exporters.export(back, path)
    return paths


CORNER_R = 4.5
SHELL_DEPTH = P.BODY_T - P.LID_T       # front shell ends here
LID_Z0 = -P.BODY_T                     # outer back surface
LID_Z1 = -SHELL_DEPTH                  # meets the front shell
DECK_Z0 = -P.DECK_ZONE_T               # deepest outer back on the lower deck
# Inner face of the back floor (WALL thick). Internal ribs rise from here.
# Start internals at the deepest deck floor, then clip them to the profiled
# envelope.  Using the nominal floor left pads/backstops floating wherever the
# lower taper moved the real floor away from them.
FLOOR_Z = P.DECK_FLOOR_Z
# Split-line lap geometry (LAP_*) lives in params.py — the front shell cuts
# the matching rebate from the same numbers.
# Screw shaft/head/land geometry lives in joints.py (single spec per site).
FENCE_T = 1.2
FENCE_H = 2.0                          # driver fence: the driver is only 3.5 thick
# Cell fence from the floor up to the board's rear (doubles as a ledge).
_PCB_BACK = P.PCB_FRONT_Z + P.PCB_T
CELL_FENCE_H = max((-FLOOR_Z) - _PCB_BACK, 0.8)  # FLOOR_Z→PCB in +Z


def cell_keepout(margin: float = 0.0):
    """Volume the battery may occupy (cell + BATT_CLEAR + margin), to floor."""
    pcb_back = P.PCB_FRONT_Z + P.PCB_T
    z_top = -(pcb_back + P.PET_T) + 0.5          # a hair past the cell front
    m = P.BATT_CLEAR + margin
    return (cq.Workplane("XY")
            .box(P.CELL_W + 2 * m, P.CELL_H + 2 * m, z_top - (FLOOR_Z - 0.5),
                 centered=False)
            .translate((P.BATT_X - m, P.BATT_Y - m, FLOOR_Z - 0.5)))


def split_tongue():
    """The tray's half of the lap: the inner LAP_T of the wall, run up past
    the split into the front shell's rebate.

    This is wall, not a lip inboard of it. The predecessor stood proud of the
    inner wall by RIM_CLEAR, which put it over the cavity rather than over the
    tray wall — it was a free-floating ring (lid() came out as two solids) and
    it ran straight through the module PCB. Living in the wall thickness costs
    no interior at all, and the tongue's inner face is the inner wall itself.

    Both faces are straight prisms at the split section, so the tongue has no
    draft: see side_arc.section_prism.
    """
    outer = side_arc.section_prism(P.WALL - P.LAP_T, LID_Z1,
                                   LID_Z1, LID_Z1 + P.LAP_H)
    inner = side_arc.section_prism(P.WALL, LID_Z1,
                                   LID_Z1 - 0.5, LID_Z1 + P.LAP_H + 0.5)
    return outer.cut(inner).cut(cell_keepout())


def lid(*, revised_interior=False):
    """Hollow tray: shaped outer band, WALL floor/sides, open at the split.

    Both the band and void span the lower deck's maximum depth.  The profiled
    envelope clips them locally, so a void taken from DECK_FLOOR_Z follows the
    thin upper plane, full plug plateau, and gentle lower return without a
    separate pocket that could drift away from the exterior.
    """
    body = side_arc.shaped_outer_band(DECK_Z0, LID_Z1, CORNER_R)
    # Void from above the floor through the open face (into the front a hair).
    cav = side_arc.shaped_cavity_xy(P.WALL, P.DECK_FLOOR_Z, LID_Z1 + 0.5,
                                   CORNER_R, normal_rise=revised_interior)
    body = body.cut(cav)
    if revised_interior:
        body = body.cut(upper_socket_relief())
        body = body.cut(cell_floor_relief())
    tray = body.union(split_tongue())
    if revised_interior:
        # Ø3.0 posts in Ø3.2 holes permit 0.10 radial movement. Reserve
        # another 0.05 at the two upper corners before adding the bearing
        # surfaces. Only the inside of the lip changes locally (0.50 min).
        tray = tray.cut(display_board_space(0.15, 0.15))
        tray = tray.cut(usb_receptacle_relief())
    return tray


def upper_socket_relief():
    """Recess the inside of the top roll behind the display UART housing.

    The placed four-way shell spans X 33.615..40.365 and starts at layout
    Y 3.018. Its bevel approaches the inner curve even with no cable fitted.
    Follow the existing roll centre to leave 1.23 mm of wall normal to the
    skin. The short arc stays below the split tongue and clear of JP1.
    """
    roll = P.BACK_ROLL_N
    radius = roll - 1.23

    def floor(y):
        return (y, roll - P.BODY_T - math.sqrt(radius**2 - (roll - y)**2))

    return (cq.Workplane("YZ", origin=(32.8, 0, 0))
            .moveTo(2.2, LID_Z1).lineTo(*floor(2.2))
            .threePointArc(floor(3.55), floor(4.9))
            .lineTo(4.9, LID_Z1).close().extrude(8.4))


def usb_receptacle_relief():
    """Widen the two inside jambs without enlarging the exterior opening.

    The module's receptacle is wider than the plug. The original ±0.23 mm
    lateral allowance can put a corner of that shell inside the side wall.
    Follow the existing roll, retaining a 0.80 mm outer rim and the original
    split tongue. Stop above the lowest part of the window, where the
    receptacle itself is rounded and already clears both sides.
    """
    roll = P.BACK_ROLL_SIDE
    radius = roll - 0.80
    width = P.USB_W + 0.40
    # Keep a continuous ledge under the split tongue. The lowest rounded
    # corner of the receptacle runs inboard of the end of the flare.
    ledge = 1.20
    z0 = roll - P.BODY_T - math.sqrt(radius**2 - (roll - ledge)**2)
    z1 = -10.20

    def jamb(z):
        return (roll - math.sqrt(radius**2 - (z + P.BODY_T - roll)**2), z)

    return (cq.Workplane("XZ", origin=(0, P.USB_Y + width / 2, 0))
            .moveTo(P.USB_CUT_X, P.USB_Z1)
            .lineTo(ledge, P.USB_Z1).lineTo(ledge, z0)
            .threePointArc(jamb((z0 + z1) / 2), jamb(z1))
            .lineTo(P.USB_CUT_X, z1).close().extrude(width))


def display_board_space(clearance, extra_depth):
    """Display PCB insertion envelope in top-origin layout coordinates."""
    z = -(P.MODULE_Z + P.MOD_FRONT_STACK + extra_depth)
    return (cq.Workplane("XY")
            .box(P.MOD_W + 2 * clearance, P.MOD_H + 2 * clearance,
                 -P.FACE_T - z, centered=False)
            .translate((P.MOD_X - clearance, P.MOD_Y - clearance, z))
            .edges("|Z").fillet(P.MOD_CORNER_R + clearance))


def p3_plug_relief():
    """Keep the P3 mate clear while lowering the rear over the wired display.

    The seated plug starts at X 66.393, reaches layout Y 53.302 and
    extends to Z -10.65. Open the notch through the controller bearing
    face for straight assembly. Round the inside corner and floor, leaving
    the screw bore, the full head seat and its outside wall untouched.
    """
    return (cq.Workplane("XY").box(8, 3.2, 6, centered=False)
            .translate((66.0, 50.5, -11.2))
            .edges("|Z").fillet(0.25)
            .faces("<Z").edges().fillet(0.20))


CELL_TEST_MARGIN = 0.30
CELL_FLOOR_RESERVE = 0.10
CELL_FENCE_RESERVE = 0.01


def cell_floor_relief():
    """Keep the entire swollen cell box clear, including its rear corners.

    Run the cutter only inside the fence, before the retaining ribs are added.
    The existing cavity is deeper than the cutter toward the display. At
    the switch edge a short ramp leaves extra stock inside the corner roll.
    """
    m = P.BATT_CLEAR
    if m <= CELL_TEST_MARGIN:
        raise ValueError("Cell fence leaves no space for the relief ramp")
    depth = P.PCB_FRONT_Z + P.PCB_T + P.PET_T + P.CELL_T + P.CELL_SWELL
    y = P.BATT_Y + P.CELL_H
    z = -depth - CELL_FLOOR_RESERVE
    section = [(P.BATT_Y, z), (y + CELL_TEST_MARGIN, z),
               (y + m, -depth - CELL_FENCE_RESERVE),
               (y + m, LID_Z1 + 0.5), (P.BATT_Y, LID_Z1 + 0.5)]
    return (cq.Workplane("YZ").polyline(section).close()
            .extrude(P.CELL_W + 2 * m)
            .translate((P.BATT_X - m, 0, 0)))


def battery_fence():
    """Ribs that stop the cell sliding. Open on one side for the lead."""
    x = P.BATT_X - P.BATT_CLEAR
    y = P.BATT_Y - P.BATT_CLEAR
    w = P.CELL_W + 2 * P.BATT_CLEAR
    h = P.CELL_H + 2 * P.BATT_CLEAR
    outer = (cq.Workplane("XY")
             .box(w + 2 * FENCE_T, h + 2 * FENCE_T, CELL_FENCE_H,
                  centered=(False, False, False))
             .translate((x - FENCE_T, y - FENCE_T, FLOOR_Z)))
    pocket = (cq.Workplane("XY")
              .box(w, h, CELL_FENCE_H + 1, centered=(False, False, False))
              .translate((x, y, FLOOR_Z - 0.5)))
    fence = outer.cut(pocket)
    # open at the top: the PCB support rib sits in that strip and retains the
    # cell from above, so a fence rib there would be a second feature competing
    # for space that does not exist
    fence = fence.cut(
        cq.Workplane("XY")
        .box(w + 2 * FENCE_T + 2, FENCE_T + 1, CELL_FENCE_H + 1,
             centered=(False, False, False))
        .translate((x - FENCE_T - 1, y - FENCE_T - 0.5, FLOOR_Z - 0.5)))
    # Gap on the RIGHT wall: cell → J3 on the controller (B.Cu right-rear
    # pocket). J4 then runs to the module BAT — the lead does not go
    # left/direct to the module.
    gap_y = P.CELL_LEAD_SLOT_Y   # J3 exits diagonally toward the lower corner
    gap = (cq.Workplane("XY")
           .box(FENCE_T + 1, P.CELL_LEAD_SLOT_H, CELL_FENCE_H + 1, centered=(False, True, False))
           .translate((x + w - 0.5, gap_y, FLOOR_Z - 0.5)))
    return fence.cut(gap)


def driver_housing():   # NO LONGER USED -- the driver lives in the front shell
    """Ring behind the driver, pressing it forward against the grille chamber.

    Relieved wherever a screw boss encroaches. The ring only has to hold the
    driver against the chamber, so it does not need to be continuous -- which
    saves moving the grille every time the bottom-right corner gets crowded.
    """
    w, h = P.DRIVER_W + 0.6, P.DRIVER_H + 0.6
    outer = (cq.Workplane("XY")
             .box(w + 2 * FENCE_T, h + 2 * FENCE_T, FENCE_H,
                  centered=(True, True, False))
             .translate((P.GRILLE_X, P.GRILLE_Y, LID_Z1)))
    pocket = (cq.Workplane("XY")
              .box(w, h, FENCE_H + 1, centered=(True, True, False))
              .translate((P.GRILLE_X, P.GRILLE_Y, LID_Z1 - 0.5)))
    ring = outer.cut(pocket)
    for bx, by in P.EXTRA_BOSSES:
        ring = ring.cut(
            cq.Workplane("XY").circle(3.0).extrude(FENCE_H + 1)
            .translate((bx, by, LID_Z1 - 0.5)))
    return ring


def driver_backstop():
    """Pedestal under the driver, through the board notch, almost touching.

    The driver hangs on its face adhesive with nothing behind it since the
    board notch. This column rises from the tray floor to DRIVER_BACKSTOP_CLR
    behind the driver's back: a drop lands the driver on the pedestal instead
    of peeling the bond. Deliberately not touching — preload would hold the
    driver off the very face it must stick to. Ø10 stays >2.5 mm inside the
    notch so the board still seats past it.
    """
    top = -(P.FACE_T + P.DRIVER_T + P.DRIVER_BACKSTOP_CLR)
    return (cq.Workplane("XY").circle(P.DRIVER_BACKSTOP_D / 2)
            .extrude(top - FLOOR_Z)
            .translate((P.GRILLE_X, P.GRILLE_Y, FLOOR_Z)))


MOD_PCB_BACK = P.MODULE_Z + P.MOD_FRONT_STACK       # 7.50


def usb_opening():
    """USB-C window in the left wall, cut as a prism along the plug axis.

    Sized off the module's receptacle, not off a plug overmold — see the USB-C
    block in params.py for why the overmold never reaches the case, and why
    sizing for it would cut a hole taller than the wall has room for.

    Two things the shape has to respect. The top edge is the split seam: the
    receptacle's top is 0.20 under it, so a window that stops short leaves a
    knife-edge ledge of tray wall beneath the joint. The cutter's top therefore
    runs a hair PAST the seam, both to avoid a coincident-plane sliver and
    because the front shell's skirt is what forms the port's upper edge; it
    costs 0.1 off the tongue's bottom over the port's span and nothing else.

    And it is a prism along +x rather than a hole normal to the skin, because
    the wall sweeps 1 deg to 40 deg across the port — the port sits wholly
    inside the back roll. It has to outrun the wall's inner face at the bottom
    of that sweep, which is what P.USB_CUT_X is for.
    """
    return (cq.Workplane("XY")
            .box(P.USB_CUT_X + 1.5, P.USB_W, (P.USB_Z1 + 0.1) - P.USB_Z0,
                 centered=(False, True, False))
            .translate((-1.5, P.USB_Y, P.USB_Z0)))


def pcb_support_rib():
    """Bears on the controller PCB's rear, above the cell.

    The direction cluster is 54 mm from the nearest mounting screw and the cell
    sits directly behind it. The continuous rail locates the cell and supports
    the board directly below Up. The 4.5 mm bay between the display edge and
    this rail is for the plug and the return bend in the four P4 conductors.
    """
    pcb_back = P.PCB_FRONT_Z + P.PCB_T
    h = max((-FLOOR_Z) - pcb_back, 0.8)
    return (cq.Workplane("XY")
            .box(P.PCB_RIB_X1 - P.PCB_RIB_X0, P.PCB_RIB_Y1 - P.PCB_RIB_Y0, h,
                 centered=(False, False, False))
            .translate((P.PCB_RIB_X0, P.PCB_RIB_Y0, FLOOR_Z)))


def pcb_support_pads():
    """Pads bearing on the board's rear where a through-pillar cannot go.

    The top-right corner is inside Action's collar footprint, so nothing can
    come up through the board there. A pad from behind has no such problem: the
    collars are in front of the board and the press force is toward the back.
    """
    pcb_back = P.PCB_FRONT_Z + P.PCB_T
    h = max((-FLOOR_Z) - pcb_back, 0.8)
    pads = cq.Workplane("XY")
    for x, y in P.PCB_SUPPORT_PADS:
        pads = pads.union(
            cq.Workplane("XY").circle(P.PCB_PAD_D / 2).extrude(h)
            .translate((x, y, FLOOR_Z)))
    return pads


@functools.lru_cache(maxsize=1)
def rear_texture_logo_prism():
    """Five-row PuzzleScript man protected inside the rear medallion."""
    z0 = -P.DECK_ZONE_T - 1.0
    z_span = P.DECK_ZONE_T - P.BODY_T + 2.0
    rows = P.GRILLE_BITMAP
    cell = P.REAR_TEX_LOGO_CELL
    x0 = P.REAR_TEX_LOGO_X - len(rows[0]) * cell / 2.0
    y0 = P.REAR_TEX_LOGO_Y - len(rows) * cell / 2.0
    points = [
        (x0 + (column + 0.5) * cell, y0 + (row + 0.5) * cell)
        for row, bitmap_row in enumerate(rows)
        for column, value in enumerate(bitmap_row)
        if value == "1"
    ]
    return (
        cq.Workplane("XY")
        .workplane(offset=z0)
        .pushPoints(points)
        .rect(cell, cell)
        .extrude(z_span, combine=True)
    )


@functools.lru_cache(maxsize=1)
def rear_texture_pattern_prism():
    """Legacy partial mortar band plus its logo-negative medallion."""
    x0 = P.REAR_TEX_X0
    x1 = P.REAR_TEX_X1
    y0 = P.REAR_TEX_Y0
    y1 = P.REAR_TEX_Y1
    z0 = -P.DECK_ZONE_T - 1.0
    z_span = P.DECK_ZONE_T - P.BODY_T + 2.0

    horizontal_y = []
    y = y0
    while y < y1 - 1e-9:
        horizontal_y.append(y)
        y += P.REAR_TEX_ROW_H
    horizontal_y.append(y1)
    horizontal = (
        cq.Workplane("XY")
        .workplane(offset=z0)
        .pushPoints([((x0 + x1) / 2.0, y) for y in horizontal_y])
        .rect(x1 - x0, P.REAR_TEX_LINE)
        .extrude(z_span, combine=False)
    )

    vertical_points = []
    row = 0
    y = y0 + P.REAR_TEX_ROW_H / 2.0
    while y < y1 - P.REAR_TEX_ROW_H / 2.0 + 1e-9:
        x = x0 + (row % 2) * P.REAR_TEX_BRICK_W / 2.0
        while x <= x1 + 1e-9:
            vertical_points.append((x, y))
            x += P.REAR_TEX_BRICK_W
        row += 1
        y += P.REAR_TEX_ROW_H
    vertical = (
        cq.Workplane("XY")
        .workplane(offset=z0)
        .pushPoints(vertical_points)
        .rect(
            P.REAR_TEX_LINE,
            P.REAR_TEX_ROW_H + P.REAR_TEX_LINE + 0.02,
        )
        .extrude(z_span, combine=False)
    )

    # The slight vertical overlap makes the complete grid one Boolean operand
    # instead of hundreds of disconnected boxes.  Clip the boundary-centred
    # lines back to the measured legacy field before composing the medallion.
    field_clip = (
        cq.Workplane("XY")
        .workplane(offset=z0)
        .box(x1 - x0, y1 - y0, z_span, centered=(False, False, False))
        .translate((x0, y0, 0))
    )
    pattern = horizontal.union(vertical).intersect(field_clip)

    medallion_clear = (
        cq.Workplane("XY")
        .workplane(offset=z0)
        .circle(P.REAR_TEX_MEDALLION_CLEAR_D / 2.0)
        .extrude(z_span)
        .translate((P.REAR_TEX_MEDALLION_X, P.REAR_TEX_MEDALLION_Y, 0))
    )
    medallion = (
        cq.Workplane("XY")
        .workplane(offset=z0)
        .circle(P.REAR_TEX_MEDALLION_D / 2.0)
        .extrude(z_span)
        .translate((P.REAR_TEX_MEDALLION_X, P.REAR_TEX_MEDALLION_Y, 0))
    )
    pattern = (
        pattern
        .cut(medallion_clear)
        .union(medallion)
        .cut(rear_texture_logo_prism())
    )
    keepout_r = P.REAR_TEX_SCREW_CLEAR + joints.HEAD_D / 2.0
    for joint in joints.back_joints():
        keepout = (
            cq.Workplane("XY")
            .workplane(offset=z0)
            .center(joint.x, joint.y)
            .circle(keepout_r)
            .extrude(z_span)
        )
        pattern = pattern.cut(keepout)
    return pattern


@functools.lru_cache(maxsize=1)
def rear_texture_cutters():
    """Mortar recesses clipped to the true outer shell skin.

    Subtracting the inward-offset envelope leaves a constant-depth skin that
    follows the rear deck and perimeter roll.  Intersecting the grid with that
    skin prevents a flat Z cutter from disappearing into the deep bulge or
    breaking through the shallower wall.
    """
    outer = cq.Workplane(side_arc._envelope(0.0))
    inner = cq.Workplane(side_arc._envelope(P.REAR_TEX_DEPTH))
    outer_skin = outer.cut(inner)
    return rear_texture_pattern_prism().intersect(outer_skin)


def to_model_space(shape):
    """See shell_front.to_model_space -- layout y is down, model y is up."""
    return shape.mirror("XZ").translate((0, P.BODY_H, 0))


def interior_crop():
    """Where back-shell internals are allowed to exist.

    Below the split: anywhere inside the envelope (fusing into the tray wall
    is fine — it is solid). Above the split: inboard of the tongue's inner
    face, so nothing pokes into the front wall's landing zone — the battery
    fence corner used to cross it at the bottom-left round and jam the case
    shut. Straight, not rolled: the roll only opens the front wall away from
    this line as z rises, so the split section bounds the whole climb.
    """
    below = side_arc.shaped_cavity_xy(0.0, DECK_Z0 - 1.0, LID_Z1, CORNER_R)
    above = side_arc.section_prism(P.WALL, LID_Z1, LID_Z1 - 0.1, -P.FACE_T)
    return below.union(above)


def build_back(*, apply_rear_texture=True, revised_interior=False):
    """Fixed pipeline: tray → union ALL material → cut ALL voids → clip.

    Screw geometry (lands, seats, pockets, bores) comes entirely from
    joints.back_joints(); lands are sized against the pockets by construction
    so boolean order within each group cannot open holes. The old
    module_support / pcb_shoulders / screw_* functions are absorbed there.
    """
    js = joints.back_joints()
    crop = interior_crop()
    s = lid(revised_interior=revised_interior)
    lands = []
    for j in js:
        land = j.material()
        if revised_interior and j.kind == "pcb":
            # H1 used to reach 0.35 mm across the display board edge.
            # Trim the unsupported overhang only, above the head pocket
            # and short of the controller's top edge at layout Y 53.
            land = land.cut(display_board_space(0.30, 0.30))
            if (j.x, j.y) == P.PCB_MOUNTS[0]:
                land = land.cut(p3_plug_relief())
        lands.append(land)
    for m in (battery_fence(), pcb_support_rib(), pcb_support_pads(),
              driver_backstop(), *lands):
        s = s.union(m.intersect(crop))
    # The right screw land meets the rolled inner wall. Heal its edge
    # tolerances before cutting the holes or clipping can empty the tray.
    s = _checked_tray(s)
    for v in (usb_opening(), *[j.voids() for j in js]):
        s = s.cut(v)
    # Internals must not poke through the curved side scoops.
    s = side_arc.clip_to_envelope(s)
    if apply_rear_texture:
        s = s.cut(rear_texture_cutters())
    # OCC can leave invalid edge tolerances after clipping the patterned
    # shell. Heal before STEP/STL export and reject changes to the solid.
    return _checked_tray(to_model_space(s))


def _checked_tray(result):
    original = result.val()
    if len(original.Solids()) != 1:
        raise ValueError(f"Expected one connected rear shell, got {len(original.Solids())}")
    if original.isValid():
        return result
    healed = original.fix()
    if (not healed.isValid() or len(healed.Solids()) != 1
            or abs(healed.Volume() - original.Volume()) > 0.005):
        raise ValueError(
            f"Rear shell healing failed: valid={healed.isValid()}, "
            f"solids={len(healed.Solids())}, ΔV={healed.Volume()-original.Volume():.6f} mm³"
        )
    return cq.Workplane(obj=healed)


def pcb_outline_wire():
    """Controller outline; larger bottom radii free lower side-wall carve.

    Bottom-right corner is notched away for the driver: the board front sits
    at 4.5 and the 3.5 mm driver reaches 5.0, so it must dip through the board
    plane. Keep in sync with pcb.outline_edges (fab Edge.Cuts).
    """
    board = (cq.Workplane("XY")
             .box(P.PCB_W, P.PCB_H, 1.6, centered=(False, False, False))
             .translate((P.PCB_X, P.PCB_Y, 0)))
    # Top corners (min Y in layout): small fillet. Bottom (max Y): larger.
    top_r = getattr(P, "PCB_CORNER_R", 2.0)
    bot_r = getattr(P, "PCB_BOTTOM_R", top_r)
    if top_r > 0:
        board = board.edges("|Z and <Y").fillet(top_r)
    if bot_r > 0:
        board = board.edges("|Z and >Y").fillet(bot_r)
    nx = getattr(P, "PCB_DRIVER_NOTCH_X", None)
    ny = getattr(P, "PCB_DRIVER_NOTCH_Y", None)
    if nx is not None and ny is not None:
        board = board.cut(
            cq.Workplane("XY")
            .box(P.PCB_X + P.PCB_W - nx + 1, P.PCB_Y + P.PCB_H - ny + 1, 4,
                 centered=False)
            .translate((nx, ny, -1)))
        r = getattr(P, "PCB_NOTCH_R", 2.0)
        if r > 0:
            try:
                board = (board.edges(cq.selectors.BoxSelector(
                    (nx - 0.4, ny - 0.4, -1), (nx + 0.4, ny + 0.4, 3)))
                    .fillet(r))
            except Exception:
                pass   # sharp inner corner still exports; fab adds mill radius
    return to_model_space(board)


if __name__ == "__main__":
    back = build_back()
    export_published_rear_shell(back)
    bb = back.val().BoundingBox()
    print(f"shell_back   {bb.xlen:.2f} x {bb.ylen:.2f} x {bb.zlen:.2f}")
    print("  wrote root/order shell_back STL and STEP aliases")
    print(f"  battery fence  {P.CELL_W} x {P.CELL_H} cell at "
          f"({P.BATT_X}, {P.BATT_Y}), {P.BATT_CLEAR} clearance")

    pcb = pcb_outline_wire()
    cq.exporters.export(pcb, os.path.join(OUT, "pcb_outline.stl"))
    cq.exporters.export(pcb, os.path.join(OUT, "pcb_outline.step"))
    cq.exporters.export(pcb.faces("<Z").wires(), os.path.join(OUT, "pcb_outline.dxf"))
    pb = pcb.val().BoundingBox()
    print(f"pcb_outline  {pb.xlen:.2f} x {pb.ylen:.2f}  "
          f"at ({P.PCB_X}, {P.PCB_Y})  -> DXF for KiCad")
