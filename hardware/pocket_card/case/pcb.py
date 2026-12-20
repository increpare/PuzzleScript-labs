"""Generate the controller PCB from params.py.

Every switch sits at the coordinate the shell drills its collar at, because both
come from the same file. The board and the enclosure cannot disagree.

KiCad's PCB coordinates are Y-down, the same convention params.py uses for the
face layout, so positions transfer with no transform. Component side is F.Cu
(buttons / expander / slides). Module IO JSTs live on B.Cu in the right-rear
wiring pocket per the SKQG amendatory spec. Decorative silk (brick / rules /
logo / labels) comes from silk.py.

Default path is a headless S-expression writer (stdlib only) that inlines
`.kicad_mod` footprints. Optional pcbnew path when a real GUI session is
available:

  USE_PCBNEW=1 /Users/<you>/Applications/KiCad/KiCad.app/Contents/Frameworks/\\
      Python.framework/Versions/3.9/bin/python3 pcb.py

Headless (any Python 3):

  python3 pcb.py
"""
import os
import re
import sys
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import params as P
import pcb_connectivity as C

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out", "pcb")
os.makedirs(OUT, exist_ok=True)

FP_ROOT = ("/Users/stephenlavelle/Applications/KiCad/KiCad.app/Contents/"
           "SharedSupport/footprints")

# Alps SKQGABE010 — □5.2 × 1.5 mm with stem. KiCad land pattern embeds the
# F.Cu keepouts beside the stem; see checks.check_skqg_keepouts.
TACT = ("Button_Switch_SMD", "SW_SPST_SKQG_WithStem")
SLIDE = (P.SLIDE_FP_LIB, P.SLIDE_FP_NAME)
EXPANDER = ("Package_SO", "SOIC-28W_7.5x17.9mm_P1.27mm")    # MCP23017
# Land pattern = genuine JST GH R/A. JLCPCB populates GH-compatible XUNPU
# wafers (params.CONN_*_LCSC) — see export_smt.py / BOM.csv.
JST4 = ("Connector_JST", "JST_GH_SM04B-GHS-TB_1x04-1MP_P1.25mm_Horizontal")
JST2 = ("Connector_JST", "JST_GH_SM02B-GHS-TB_1x02-1MP_P1.25mm_Horizontal")
MHOLE = ("MountingHole", "MountingHole_2.7mm_M2.5")   # clears the Ø2.4 post

PCB_MOUNTS = P.PCB_MOUNTS

# Module interconnects: anchors on B.Cu (P.CONN_*).
CONNECTORS = [
    ("J_I2C1", 4, *P.CONN_I2C, "3V3/GND/SCL/SDA -- to module I2C"),
    ("J_EXP1", 4, *P.CONN_EXP, "IO2 interrupt -- to module expansion"),
    ("J_BAT_IN1", 2, *P.CONN_BAT_IN, "from cell"),
    ("J_BAT_OUT1", 2, *P.CONN_BAT_OUT, "to module BAT"),
]

_LAYER_PAIRS = (
    ("F.Cu", "B.Cu"),
    ("F.SilkS", "B.SilkS"),
    ("F.Mask", "B.Mask"),
    ("F.Paste", "B.Paste"),
    ("F.Fab", "B.Fab"),
    ("F.CrtYd", "B.CrtYd"),
    ("F.Adhes", "B.Adhes"),
)


def _uid():
    return str(uuid.uuid4())


def set_footprint_uuid(footprint, ref, pcbnew_module):
    """Apply the schematic component UUID through pcbnew's supported API."""
    setter = getattr(footprint, "SetUuid", None)
    if not callable(setter):
        setter = getattr(footprint, "SetUUID", None)
    if not callable(setter):
        raise RuntimeError(
            "cannot set canonical UUID for %s: pcbnew footprint exposes "
            "neither SetUuid nor SetUUID" % ref)

    kiid = getattr(pcbnew_module, "KIID", None)
    if not callable(kiid):
        raise RuntimeError(
            "cannot set canonical UUID for %s: pcbnew.KIID is unavailable" % ref)
    try:
        setter(kiid(C.component_uuid(ref)))
    except Exception as error:
        raise RuntimeError(
            "cannot set canonical UUID for %s via pcbnew: %s" % (ref, error)
        ) from error


def set_footprint_path(footprint, ref, pcbnew_module):
    """Link a board footprint to its schematic symbol through KiCad's path."""
    setter = getattr(footprint, "SetPath", None)
    if not callable(setter):
        raise RuntimeError(
            "cannot link %s to its schematic symbol: pcbnew footprint "
            "does not expose SetPath" % ref)

    kiid_path = getattr(pcbnew_module, "KIID_PATH", None)
    if not callable(kiid_path):
        raise RuntimeError(
            "cannot link %s to its schematic symbol: pcbnew.KIID_PATH "
            "is unavailable" % ref)
    try:
        setter(kiid_path("/" + C.component_uuid(ref)))
    except Exception as error:
        raise RuntimeError(
            "cannot link %s to its schematic symbol via pcbnew: %s" %
            (ref, error)
        ) from error


def _mod_path(lib, name):
    return os.path.join(FP_ROOT, lib + ".pretty", name + ".kicad_mod")


def _flip_layers(text):
    """Legacy layer swap only. It omits pad reflection and cannot place rear parts.

    The native controller uses KiCad's Flip operation for the GH footprints.
    Never transfer rear geometry from this historical generator to that board.
    """
    for a, b in _LAYER_PAIRS:
        text = text.replace('"%s"' % a, '"__TMP_%s__"' % a)
    for a, b in _LAYER_PAIRS:
        text = text.replace('"%s"' % b, '"%s"' % a)
    for a, b in _LAYER_PAIRS:
        text = text.replace('"__TMP_%s__"' % a, '"%s"' % b)
    return text


def _set_property_ref(body, ref, rot):
    """Replace Reference property value and stamp rotation on text ats."""
    body = re.sub(
        r'(\(property "Reference" ")[^"]*(")',
        r'\g<1>%s\2' % ref,
        body,
        count=1,
    )
    # Library property/fp_text ats are `(at x y 0)`. Pad ats have no angle.
    body = re.sub(
        r'\(at ([-\d.]+) ([-\d.]+) (?:[-\d.]+)?\)(\s*\n\s*\(layer)',
        lambda m: "(at %s %s %s)%s" % (
            m.group(1), m.group(2), rot if rot else 0, m.group(3)),
        body,
    )
    return body


def _remove_direct_uuid_forms(text):
    """Remove UUID forms that are direct children of the library footprint."""
    removals = []
    depth = 0
    quoted = False
    escaped = False
    index = 0
    while index < len(text):
        char = text[index]
        if quoted:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                quoted = False
            index += 1
            continue
        if char == '"':
            quoted = True
            index += 1
            continue
        if char == "(" and depth == 1 and re.match(
                r'\(\s*uuid(?=\s|\))', text[index:]):
            end = index
            form_depth = 0
            form_quoted = False
            form_escaped = False
            while end < len(text):
                form_char = text[end]
                if form_quoted:
                    if form_escaped:
                        form_escaped = False
                    elif form_char == "\\":
                        form_escaped = True
                    elif form_char == '"':
                        form_quoted = False
                elif form_char == '"':
                    form_quoted = True
                elif form_char == "(":
                    form_depth += 1
                elif form_char == ")":
                    form_depth -= 1
                    if form_depth == 0:
                        end += 1
                        break
                end += 1
            line_start = text.rfind("\n", 0, index) + 1
            start = line_start if not text[line_start:index].strip() else index
            if end < len(text) and text[end] == "\n":
                end += 1
            removals.append((start, end))
            index = end
            continue
        if char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
        index += 1

    for start, end in reversed(removals):
        text = text[:start] + text[end:]
    return text


def footprint_sexpr(lib, name, x, y, ref, rot=0, back=False):
    path = _mod_path(lib, name)
    if not os.path.exists(path):
        raise RuntimeError("missing footprint: %s" % path)
    with open(path, encoding="utf-8") as handle:
        raw = handle.read().strip()
    if not raw.startswith("(footprint "):
        raise RuntimeError("bad mod: %s" % path)

    # Drop library metadata KiCad omits when embedding on a board.
    raw = re.sub(r'\n\t\(version [^\n]+', '', raw, count=1)
    raw = re.sub(r'\n\t\(generator [^\n]+', '', raw, count=1)
    raw = re.sub(r'\n\t\(generator_version [^\n]+', '', raw, count=1)
    raw = re.sub(r'\n\t\(layer "[FB]\.Cu"\)', '', raw, count=1)

    if back:
        raw = _flip_layers(raw)

    raw = _remove_direct_uuid_forms(raw)
    raw = re.sub(r'\(uuid "[^"]+"\)', lambda _m: '(uuid "%s")' % _uid(), raw)
    raw = _set_property_ref(raw, ref, rot)
    # Decorative silk owns the board — hide footprint ref/value legends.
    for prop in ("Reference", "Value"):
        raw = re.sub(
            r'(\(property "%s"[^\n]*\n'
            r'\t+\(at[^\n]*\n'
            r'\t+\(layer[^\n]*\n)'
            r'(?!\t+\(hide yes\))' % prop,
            r'\1\t\t(hide yes)\n',
            raw,
            count=1,
        )

    layer = "B.Cu" if back else "F.Cu"
    at = "(at %s %s)" % (x, y) if not rot else "(at %s %s %s)" % (x, y, rot)

    # Library mod body lines are indented with one tab. Board instances use
    # two tabs for the footprint body and one tab on the opening line.
    lines = raw.splitlines()
    body = lines[1:]  # skip "(footprint ..."
    out = [
        '\t(footprint "%s"' % name,
        '\t\t(layer "%s")' % layer,
        '\t\t(uuid "%s")' % C.component_uuid(ref),
        '\t\t(path "/%s")' % C.component_uuid(ref),
        '\t\t%s' % at,
    ]
    for ln in body:
        out.append("\t" + ln if ln else ln)
    return "\n".join(out)


def _notch_intervals():
    """Return sorted (x0, x1) notch spans on the south edge (device X)."""
    half = P.SLIDE_NOTCH_W / 2
    spans = [
        (P.POWER_SW_X - half, P.POWER_SW_X + half),
        (P.MUTE_SW_X - half, P.MUTE_SW_X + half),
    ]
    return sorted(spans)


def _append_pt(pts, pt):
    if not pts or pt != pts[-1]:
        pts.append(pt)


def outline_points():
    """Corner points only (sharp). Prefer outline_edges() for fab Edge.Cuts."""
    x0, y0 = P.PCB_X, P.PCB_Y
    x1, y1 = P.PCB_X + P.PCB_W, P.PCB_Y + P.PCB_H
    pts = []
    _append_pt(pts, (x0, y0))
    _append_pt(pts, (x1, y0))
    nx = getattr(P, "PCB_DRIVER_NOTCH_X", None)
    ny = getattr(P, "PCB_DRIVER_NOTCH_Y", None)
    if nx is not None and ny is not None:
        # Driver notch (sharp variant): drop the bottom-right corner.
        _append_pt(pts, (x1, ny))
        _append_pt(pts, (nx, ny))
        south_x = nx
    else:
        _append_pt(pts, (x1, y1))
        south_x = x1
    _append_pt(pts, (south_x, y1))
    # Optional south-edge notches (D=0: pegs need unbroken FR4 under the slides).
    if P.SLIDE_NOTCH_D > 1e-6:
        yn = y1 - P.SLIDE_NOTCH_D
        cursor = south_x
        for nx0, nx1 in reversed(_notch_intervals()):
            if cursor > nx1:
                _append_pt(pts, (cursor, y1))
                _append_pt(pts, (nx1, y1))
            for pt in ((nx1, yn), (nx0, yn), (nx0, y1)):
                _append_pt(pts, pt)
            cursor = nx0
        _append_pt(pts, (cursor, y1))
    else:
        _append_pt(pts, (x0, y1))
    _append_pt(pts, (x0, y0))
    return pts


def _arc_mid(cx, cy, x0, y0, x1, y1):
    """Midpoint on the minor arc from (x0,y0) to (x1,y1) about (cx,cy)."""
    import math
    a0 = math.atan2(y0 - cy, x0 - cx)
    a1 = math.atan2(y1 - cy, x1 - cx)
    da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
    am = a0 + 0.5 * da
    r = math.hypot(x0 - cx, y0 - cy)
    return (cx + r * math.cos(am), cy + r * math.sin(am))


def outline_edges():
    """Edge.Cuts primitives: ('line', a, b) or ('arc', start, mid, end).

    Top corners use PCB_CORNER_R; bottom corners use PCB_BOTTOM_R so the shell
    side-arc carve can pull in (side-arc ergonomics spec).
    """
    x0, y0 = P.PCB_X, P.PCB_Y
    x1, y1 = P.PCB_X + P.PCB_W, P.PCB_Y + P.PCB_H
    rt = min(getattr(P, "PCB_CORNER_R", 2.0), P.PCB_W / 2 - 0.1, P.PCB_H / 2 - 0.1)
    rb = min(getattr(P, "PCB_BOTTOM_R", rt), P.PCB_W / 2 - 0.1, P.PCB_H / 2 - 0.1)
    # Notches force a polyline (no bottom arcs) — rare; SLIDE_NOTCH_D is 0.
    if P.SLIDE_NOTCH_D > 1e-6 or (rt < 0.2 and rb < 0.2):
        pts = outline_points()
        return [("line", a, b) for a, b in zip(pts, pts[1:])]

    edges = []
    # CW from top edge, Y-down board coords.
    # top-left arc centre
    tl = (x0 + rt, y0 + rt)
    tr = (x1 - rt, y0 + rt)
    br = (x1 - rb, y1 - rb)
    bl = (x0 + rb, y1 - rb)

    def arc(c, a, b):
        return ("arc", a, _arc_mid(c[0], c[1], a[0], a[1], b[0], b[1]), b)

    # top edge
    edges.append(("line", (tl[0], y0), (tr[0], y0)))
    edges.append(arc(tr, (tr[0], y0), (x1, tr[1])))

    nx = getattr(P, "PCB_DRIVER_NOTCH_X", None)
    ny = getattr(P, "PCB_DRIVER_NOTCH_Y", None)
    if nx is not None and ny is not None:
        # Driver notch: the whole bottom-right corner goes (the driver's back
        # dips 0.5 mm below the board-front plane). Swallows the old BR arc.
        r = min(getattr(P, "PCB_NOTCH_R", 2.0), 4.0)
        c = (nx + r, ny + r)   # concave corner fillet centre
        edges.append(("line", (x1, tr[1]), (x1, ny)))
        edges.append(("line", (x1, ny), (nx + r, ny)))
        edges.append(arc(c, (nx + r, ny), (nx, ny + r)))
        edges.append(("line", (nx, ny + r), (nx, y1)))
        edges.append(("line", (nx, y1), (bl[0], y1)))
    else:
        # right edge
        edges.append(("line", (x1, tr[1]), (x1, br[1])))
        edges.append(arc(br, (x1, br[1]), (br[0], y1)))
        # bottom edge
        edges.append(("line", (br[0], y1), (bl[0], y1)))
    edges.append(arc(bl, (bl[0], y1), (x0, bl[1])))
    # left edge
    edges.append(("line", (x0, bl[1]), (x0, tl[1])))
    edges.append(arc(tl, (x0, tl[1]), (tl[0], y0)))
    return edges


def outline_sexpr():
    parts = []
    for edge in outline_edges():
        if edge[0] == "line":
            _, a, b = edge
            parts.append(
                "\t(gr_line\n"
                "\t\t(start %s %s)\n"
                "\t\t(end %s %s)\n"
                "\t\t(stroke\n"
                "\t\t\t(width 0.1)\n"
                "\t\t\t(type default)\n"
                "\t\t)\n"
                "\t\t(layer \"Edge.Cuts\")\n"
                "\t\t(uuid \"%s\")\n"
                "\t)" % (a[0], a[1], b[0], b[1], _uid())
            )
        else:
            _, a, m, b = edge
            parts.append(
                "\t(gr_arc\n"
                "\t\t(start %s %s)\n"
                "\t\t(mid %s %s)\n"
                "\t\t(end %s %s)\n"
                "\t\t(stroke\n"
                "\t\t\t(width 0.1)\n"
                "\t\t\t(type default)\n"
                "\t\t)\n"
                "\t\t(layer \"Edge.Cuts\")\n"
                "\t\t(uuid \"%s\")\n"
                "\t)" % (a[0], a[1], m[0], m[1], b[0], b[1], _uid())
            )
    return "\n".join(parts)


def board_header():
    # Keep layer stack compatible with the existing routed board / KiCad 10.
    return """(kicad_pcb
\t(version 20260206)
\t(generator "pcb.py")
\t(generator_version "1.0")
\t(general
\t\t(thickness {th})
\t\t(legacy_teardrops no)
\t)
\t(paper "A4")
\t(layers
\t\t(0 "F.Cu" signal)
\t\t(2 "B.Cu" signal)
\t\t(9 "F.Adhes" user "F.Adhesive")
\t\t(11 "B.Adhes" user "B.Adhesive")
\t\t(13 "F.Paste" user)
\t\t(15 "B.Paste" user)
\t\t(5 "F.SilkS" user "F.Silkscreen")
\t\t(7 "B.SilkS" user "B.Silkscreen")
\t\t(1 "F.Mask" user)
\t\t(3 "B.Mask" user)
\t\t(17 "Dwgs.User" user "User.Drawings")
\t\t(19 "Cmts.User" user "User.Comments")
\t\t(21 "Eco1.User" user "User.Eco1")
\t\t(23 "Eco2.User" user "User.Eco2")
\t\t(25 "Edge.Cuts" user)
\t\t(27 "Margin" user)
\t\t(31 "F.CrtYd" user "F.Courtyard")
\t\t(29 "B.CrtYd" user "B.Courtyard")
\t\t(35 "F.Fab" user)
\t\t(33 "B.Fab" user)
\t)
\t(setup
\t\t(pad_to_mask_clearance 0)
\t\t(allow_soldermask_bridges_in_footprints no)
\t\t(pcbplotparams
\t\t\t(layerselection 0x00000000_00000000_55555555_5755f5ff)
\t\t\t(plot_on_all_layers_selection 0x00000000_00000000_00000000_00000000)
\t\t\t(disableapertmacros no)
\t\t\t(usegerberextensions no)
\t\t\t(usegerberattributes yes)
\t\t\t(usegerberadvancedattributes yes)
\t\t\t(creategerberjobfile yes)
\t\t\t(subtractmaskfromsilk yes)
\t\t\t(svgprecision 4)
\t\t\t(outputformat 1)
\t\t\t(mirror no)
\t\t\t(drillshape 1)
\t\t\t(scaleselection 1)
\t\t\t(outputdirectory "")
\t\t)
\t)
""".format(th=P.PCB_T)


def build_sexpr():
    """Placement-only board: footprints + edge. Routing is Task 3b."""
    parts = [board_header().rstrip()]
    placed = []

    switches = [
        ("SW_UP1", P.DIR_CX, P.DIR_CY - P.DIR_RADIUS),
        ("SW_DOWN1", P.DIR_CX, P.DIR_CY + P.DIR_RADIUS),
        ("SW_LEFT1", P.DIR_CX - P.DIR_RADIUS, P.DIR_CY),
        ("SW_RIGHT1", P.DIR_CX + P.DIR_RADIUS, P.DIR_CY),
        ("SW_UNDO1", P.UNDO_X, P.UNDO_Y),
        ("SW_ACTION1", P.ACT_X, P.ACT_Y),
        ("SW_RESET1", P.RESET_X, P.RESET_Y),
        ("SW_MENU1", P.MENU_X, P.MENU_Y),
    ]
    for ref, x, y in switches:
        parts.append(footprint_sexpr(TACT[0], TACT[1], x, y, ref))
        placed.append((ref, TACT[1], x, y, "F.Cu"))

    parts.append(footprint_sexpr(EXPANDER[0], EXPANDER[1], 45.0, 72.0, "U1"))
    placed.append(("U1", EXPANDER[1], 45.0, 72.0, "F.Cu"))
    parts.append(footprint_sexpr(
        SLIDE[0], SLIDE[1], P.POWER_SW_X, P.POWER_SW_Y, "SW_PWR1"))
    placed.append(("SW_PWR1", SLIDE[1], P.POWER_SW_X, P.POWER_SW_Y, "F.Cu"))
    parts.append(footprint_sexpr(
        SLIDE[0], SLIDE[1], P.MUTE_SW_X, P.MUTE_SW_Y, "SW_MUTE1"))
    placed.append(("SW_MUTE1", SLIDE[1], P.MUTE_SW_X, P.MUTE_SW_Y, "F.Cu"))

    for index, (ref, ways, x, y, _note) in enumerate(CONNECTORS, 1):
        lib, name = (JST4 if ways == 4 else JST2)
        parts.append(footprint_sexpr(
            lib, name, x, y, ref, rot=P.CONN_ANGLES[f"J{index}"], back=True))
        placed.append((ref, name, x, y, "B.Cu"))

    for i, (x, y) in enumerate(PCB_MOUNTS):
        ref = "H%d" % (i + 1)
        parts.append(footprint_sexpr(MHOLE[0], MHOLE[1], x, y, ref))
        placed.append((ref, MHOLE[1], x, y, "F.Cu"))

    parts.append(outline_sexpr())
    import silk
    parts.append(silk.silk_sexpr())
    parts.append("\t(embedded_fonts no)")
    parts.append(")")
    return "\n".join(parts) + "\n", placed


def build_pcbnew():
    """Optional path: requires KiCad's Python + a live wx.App (GUI session)."""
    import wx
    _app = wx.App(False)  # noqa: F841
    import pcbnew

    def mm(v):
        return pcbnew.FromMM(v)

    def at(x, y):
        return pcbnew.VECTOR2I(mm(x), mm(y))

    def place(board, lib, name, x, y, ref, rot=0, back=False):
        fp = pcbnew.FootprintLoad(os.path.join(FP_ROOT, lib + ".pretty"), name)
        if fp is None:
            raise RuntimeError("missing footprint: %s / %s" % (lib, name))
        fp.SetPosition(at(x, y))
        if rot:
            fp.SetOrientationDegrees(rot)
        if back:
            fp.Flip(fp.GetPosition(), False)
        fp.SetReference(ref)
        set_footprint_uuid(fp, ref, pcbnew)
        set_footprint_path(fp, ref, pcbnew)
        board.Add(fp)
        return fp

    board = pcbnew.CreateEmptyBoard()
    for edge in outline_edges():
        seg = pcbnew.PCB_SHAPE(board)
        seg.SetLayer(pcbnew.Edge_Cuts)
        seg.SetWidth(mm(0.1))
        if edge[0] == "line":
            _, a, b = edge
            seg.SetShape(pcbnew.SHAPE_T_SEGMENT)
            seg.SetStart(at(*a))
            seg.SetEnd(at(*b))
        else:
            _, a, m, b = edge
            seg.SetShape(pcbnew.SHAPE_T_ARC)
            seg.SetStart(at(*a))
            if hasattr(seg, "SetArcGeometry"):
                seg.SetArcGeometry(at(*a), at(*m), at(*b))
            else:
                seg.SetMid(at(*m))
                seg.SetEnd(at(*b))
        board.Add(seg)

    switches = [
        ("SW_UP1", P.DIR_CX, P.DIR_CY - P.DIR_RADIUS),
        ("SW_DOWN1", P.DIR_CX, P.DIR_CY + P.DIR_RADIUS),
        ("SW_LEFT1", P.DIR_CX - P.DIR_RADIUS, P.DIR_CY),
        ("SW_RIGHT1", P.DIR_CX + P.DIR_RADIUS, P.DIR_CY),
        ("SW_UNDO1", P.UNDO_X, P.UNDO_Y),
        ("SW_ACTION1", P.ACT_X, P.ACT_Y),
        ("SW_RESET1", P.RESET_X, P.RESET_Y),
        ("SW_MENU1", P.MENU_X, P.MENU_Y),
    ]
    for ref, x, y in switches:
        place(board, TACT[0], TACT[1], x, y, ref)
    place(board, EXPANDER[0], EXPANDER[1], 45.0, 72.0, "U1")
    place(board, SLIDE[0], SLIDE[1], P.POWER_SW_X, P.POWER_SW_Y, "SW_PWR1")
    place(board, SLIDE[0], SLIDE[1], P.MUTE_SW_X, P.MUTE_SW_Y, "SW_MUTE1")
    for index, (ref, ways, x, y, _note) in enumerate(CONNECTORS, 1):
        lib, name = (JST4 if ways == 4 else JST2)
        place(board, lib, name, x, y, ref, P.CONN_ANGLES[f"J{index}"], back=True)
    for i, (x, y) in enumerate(PCB_MOUNTS):
        place(board, MHOLE[0], MHOLE[1], x, y, "H%d" % (i + 1))
    return board


if __name__ == "__main__":
    path = os.path.join(OUT, "pocket_card_controller.kicad_pcb")
    if os.environ.get("USE_PCBNEW") == "1":
        b = build_pcbnew()
        b.Save(path)
        import pcbnew
        print("saved %s (pcbnew)" % path)
        for f in b.GetFootprints():
            p = f.GetPosition()
            side = "B.Cu" if f.IsFlipped() else "F.Cu"
            print("   %-10s %-46s (%6.2f, %6.2f)  %s" % (
                f.GetReference(), str(f.GetFPID().GetLibItemName()),
                pcbnew.ToMM(p.x), pcbnew.ToMM(p.y), side))
    else:
        text, placed = build_sexpr()
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        print("saved %s (sexpr headless)" % path)
        print("outline %.2f x %.2f mm at (%.2f, %.2f)" % (
            P.PCB_W, P.PCB_H, P.PCB_X, P.PCB_Y))
        print("footprints placed: %d" % len(placed))
        for ref, name, x, y, side in placed:
            print("   %-10s %-46s (%6.2f, %6.2f)  %s" % (ref, name, x, y, side))
