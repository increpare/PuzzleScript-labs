"""Generate the Rev D fit study's exposed cable lengths and seated proxies.

Run from case/ with python tools/pocket_harness.py --out CAD. Layout coordinates
are millimetres from the upper left viewed through the controls, depth positive.
Convert once to the assembly axes when exporting. The end contacts, projections,
insulation and radii at the module are assumptions for a dry fit, not cut lengths,
a crimp specification or evidence of polarity. See ../electronics/REV_D.md.
"""

import argparse
import csv
import json
import sys
from math import acos, ceil, cos, pi, sin, sqrt, tan
from pathlib import Path

import cadquery as cq
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import params as P
from connector_geometry import H, box, headers, point

# Coordinate datum for each assumed exit. The display model has nominally
# side-facing P4, P3 and JP1 and vertical JP3. The projection is exposed length
# outside the modelled receptacle, not the overall length of a connector.
MODULE_X = {"P4": 51.91782, "P3": 69.76785, "JP1": 25.19738, "JP3": P.DISPLAY_PLUG_X}
SIDE_MOUTHS = {"P4": (52.002, 6.75), "P3": (52.002, 6.75), "JP1": (9.771, 4.25)}
SIDE_EXTENSION = 1.30
PITCH = 1.25
SPEAKER_X = (74.75, 76.0)
MATES = {"J1": "P4", "J2": "P3", "J3": "Dummy", "J4": "JP1", "SP": "JP3"}
COLOURS = {
    "J1": (0.26, 0.42, 0.65),
    "J2": (0.16, 0.48, 0.40),
    "J3": (0.73, 0.39, 0.25),
    "J4": (0.46, 0.33, 0.57),
    "SP": (0.78, 0.58, 0.24),
}


def assembly_point(p):
    return point(float(p[0]), float(p[1]), -float(p[2]))


def controller_exit(ref, pin):
    pt = headers()[ref].wire_start(pin)
    return (pt.x, H - pt.y, -pt.z)


def module_exit(ref, pin, *, jp3_mated=P.DISPLAY_PLUG_MATED_H):
    count = 4 if ref in ("P4", "P3") else 2
    x = MODULE_X[ref] + PITCH * ((count + 1) / 2 - pin)
    if ref == "JP3":
        depth = P.MODULE_Z + P.MOD_FRONT_STACK + jp3_mated
        return x, round(P.DISPLAY_PLUG_Y, 3), depth
    return x, SIDE_MOUTHS[ref][0] + SIDE_EXTENSION, 9.20


def unit(p):
    if np.linalg.norm(p) < 1e-10:
        raise ValueError("Degenerate direction")
    return p / np.linalg.norm(p)


class Route:
    """Continuous circular bends and lines, sampled only for mesh tests and viewing."""

    def __init__(self, rad, start):
        self.r = rad
        self.p = np.array(start, float)
        self.pieces = []
        self.length = 0
        self.minimum = 1e5

    def line(self, end):
        end = np.array(end, float)
        if np.linalg.norm(self.p - end) > 1e-6:
            self.length += np.linalg.norm(end - self.p)
            self.pieces.append((self.p, end))
            self.p = end
        return self

    def arc(self, end, center, axis=None):
        a, b, o = self.p, np.array(end, float), np.array(center, float)
        u = a - o
        v = b - o
        r = np.linalg.norm(u)
        angle = acos(np.clip((unit(u) @ unit(v)), -1.0, 1.0))
        if abs(np.linalg.norm(v) - r) >= 1e-5 or r <= self.r:
            raise ValueError(f"Bad arc at {a}")
        t = unit(v - (v @ u) * u / r**2) if axis is None else np.array(axis, float)
        self.minimum = min(r, self.minimum)
        self.length += r * angle
        self.pieces.append((a, b, o, u, t * r, angle))
        self.p = b
        return self

    def rounded(self, *corners):
        # Quarter-rounds or tangent circular blends through the indicated control polygon.
        pts = [self.p] + [np.array(t[:3], float) for t in corners]
        for i, k in enumerate(corners[:-1], 1):
            q = pts[i]
            enter = unit(q - pts[i - 1])
            leave = unit(pts[i + 1] - q)
            angle = acos(np.clip(enter @ leave, -1.0, 1.0))
            if angle < 1e-5:
                continue
            r = k[3]
            d = r * tan(angle / 2)
            a = q - enter * d
            b = q + leave * d
            if (a - self.p) @ enter < -1e-5:
                raise ValueError(f"Bends overlap at {q}")
            center = a + r * unit(leave - (enter @ leave) * enter)
            self.line(a).arc(b, center)
        if np.dot(pts[-1] - self.p, pts[-1] - pts[-2]) < -1e-5:
            raise ValueError("Bend overshoots exit")
        return self.line(pts[-1])

    def sample(self, step=0.1):
        ps = []
        last = None
        for seg in self.pieces:
            a, b = seg[:2]
            if len(seg) == 2:
                m = ceil(np.linalg.norm(b - a) / step)
                ps.append(np.linspace(a, b, m, endpoint=False))
                d = e = unit(b - a)
            else:
                o, u, v, ang = seg[2:]
                m = ceil(np.linalg.norm(u) * ang / step)
                t = np.linspace(0, ang, m, endpoint=False)[:, None]
                ps.append(o + np.cos(t) * u + np.sin(t) * v)
                d = unit(v)
                e = unit(v * cos(ang) - u * sin(ang))
            if last is not None and d @ last < 0.99999:
                raise ValueError(f"Discontinuous tangent at {a}")
            last = e
        return np.vstack([*ps, self.p])

    def solid(self):
        edges = []
        for a, b, *arc in self.pieces:
            if arc:
                o, u, v, ang = arc
                mid = o + cos(ang / 2) * u + sin(ang / 2) * v
                edge = cq.Edge.makeThreePointArc(
                    assembly_point(a), assembly_point(mid), assembly_point(b)
                )
            else:
                edge = cq.Edge.makeLine(assembly_point(a), assembly_point(b))
            edges.append(edge)
        path = cq.Wire.assembleEdges(edges)
        plane = cq.Plane(origin=edges[0].startPoint(), normal=edges[0].tangentAt(0))
        result = cq.Workplane(plane).circle(self.r).sweep(path, isFrenet=True).val()
        if (
            len(result.Solids()) != 1
            or not result.isValid()
            or abs(result.Volume() - pi * self.r**2 * self.length) > 1e-4
        ):
            raise ValueError("Invalid or truncated harness sweep")
        return result.Solids()[0]


def i2c(p):
    # Rise behind the connector row and cross the display edge above the
    # seated module plugs. Return on a vertical half-circle at the P4 mouth.
    i = p - 1
    y = 63.325 + 1.25 * i
    z = 12.3
    r = (z - 8.3) / 2
    a = 69.95
    x = a + 2 * r
    route = Route(0.425, (69.6, y, 8.3)).line((a, y, 8.3))
    route.arc((a + r, y, 8.3 + r), (a, y, 8.3 + r)).arc((x, y, z), (x, y, z - r))
    y1 = 61.95
    span = 6.5
    r1 = y - y1
    r2 = span - r1
    x2 = x + 3.93
    y2 = y1 - sqrt(span**2 - (x2 - x) ** 2)
    mid = (x + (x2 - x) * r1 / span, y1 + (y2 - y1) * r1 / span, z)
    a2 = x2 - r2
    route.arc(mid, (x, y1, z)).arc((a2, y2, z), (x2, y2, z))
    # Nested bends over the headers, at constant pitch.
    h = 50.4 - i * 1.25
    u = 53.79282 - i * 1.25
    route.rounded((a2, h, z, 2.4 + i * 1.25), (u, h, z, 2.3 + i * 1.25), (u, 53.66, z))
    route.arc((u, 53.66, 9.2), (u, 53.66, 10.75), (0, 1, 0)).line((u, 53.302, 9.2))
    return route


def irq():
    # Keep the rise shallow until the back roll opens up. Clear the bus
    # bundle on the rear side before folding down into the P3 exit.
    x, y = 80.075, 71.19
    z = 13.29
    u = 71.64285
    q = Route(0.41, (x, y, 8.30)).line((x, 72.05, 8.3))
    q.arc((x, 72.05, 11.50), (x, 72.05, 9.90), (0, 1, 0))
    q.rounded(
        (x, 70.2, 11.50, 1.65),
        (77.65, 70.2, 11.5, 1.65),
        (71.27, 70.2, 12.38, 1.65),
        (71.27, 62, z, 2.8),
        (71.75, 60, z, 2.4),
        (74.65, 55.0, z, 2.25),
        (74.65, 51.8, z, 1.5),
        (u, 51.8, z, 1.15),
        (u, 53.515, z),
    )
    q.arc((u, 53.515, 9.2), (u, 53.515, (z + 9.2) / 2), (0, 1, 0)).line(
        (u, 53.302, 9.2)
    )
    return q


def power(p):
    # Double back through Z over the switch-side plug. The two leads run
    # along the inside of the module screw and never swap position.
    i = p - 1
    y = 58.225 + 1.25 * i
    x = 77.4 - 1.25 * i
    u = 25.82238 - 1.25 * i
    z = 11.15
    q = Route(0.5, (77.40, y, 8.30)).line((81.0, y, 8.30))
    q.arc((81.0, y, z), (81.0, y, (8.30 + z) / 2), (1, 0, 0))
    q.rounded(
        (x, y, z, 1.85 + 1.25 * i),
        (x, 38.0 + i * 1.3, z, 7 + 1.25 * i),
        (u, 38.0 + i * 1.3, z, 7 + 1.25 * i),
        (u, 19, z, 4),
        (u, 14, 9.2, 3),
        (u, 11.071, 9.2),
    )
    return q


def audio(p, *, jp3_mated=P.DISPLAY_PLUG_MATED_H, od=0.68, bend=0.52, paired=False):
    # Assumed tabs on the bottom edge of the stadium driver. Both variants
    # avoid H1. The tight final turn needs a physical sample.
    i = p - 1
    u, y, depth = module_exit("JP3", p, jp3_mated=jp3_mated)
    z = depth + bend
    if paired:
        # Both wires leave JP3 towards the screen. Nested 90° turns keep
        # them parallel at contact pitch until clear of the display edge.
        lane = 48.25 - i * PITCH
        radius = 1.05 + i * PITCH
        corner = y - bend
    else:
        lane = 51.55 - i * 3.65
        radius = 1.05
        corner = y + (1 - 2 * i) * bend
    x = SPEAKER_X[i]
    q = Route(od / 2, (x, 90, 4.35)).line((x, 90.04, 4.35))
    q.arc((x, 90.04, 6.35), (x, 90.04, 5.35), (0, 1, 0))
    a = 68.95 + 1.2 * i
    q.rounded(
        (x, 88.4 - i * 0.40, 6.35, 1.35),
        (a, 86.6 - i * 1.45, 7.2, 2),
        (a, 77, 9.2, 3),
        (a, 69.3, 11.8, 3),
        (a, 62, 13.2, 3),
        (a, lane, 13.42, 3.8 + i),
        (49, lane, 13.42, 2),
        (44, lane, z, 2),
        (u, lane, z, radius),
        (u, corner, z),
    )
    q.arc((u, y, depth), (u, corner, depth))
    return q


def pack(p):
    # Model the free segment to a nominal pack boundary, including the slot.
    h = headers()["J3"]
    a = pi * (180 - h.angle) / 180.0
    v = h.wire_start(p)
    pos = np.array((v.x, H - v.y, -v.z))
    start = pos + np.array([-sin(a), cos(a), 0]) * 0.5
    radius = 2.75 if p == 1 else 1.50
    center = start + np.array([-cos(a), -sin(a), 0]) * radius
    end = center + [0, radius, 0]
    return (
        Route(0.5, pos)
        .line(start)
        .arc(end, center)
        .line((P.BATT_X + P.CELL_W, end[1], 8.3))
    )


def plugs(*, jp3_mated=P.DISPLAY_PLUG_MATED_H):
    ps = {n: h.plug() for n, h in headers().items()}
    for n, (y, w) in SIDE_MOUTHS.items():
        ps[n] = box(MODULE_X[n] - w / 2, y, w, SIDE_EXTENSION, -10.65, 2.9)
    # Only the part beyond the 4.70 mm tall header is added. Keep the
    # existing 0.001 mm separation from the seated display mesh.
    _, y, depth = module_exit("JP3", 1, jp3_mated=jp3_mated)
    ps["JP3"] = box(
        MODULE_X["JP3"] - 2.125,
        y - 1.6,
        4.25,
        3.2,
        -depth,
        jp3_mated - 4.701,
    )
    return ps


def payload():
    cell = box(
        P.BATT_X,
        P.BATT_Y,
        P.CELL_W,
        P.CELL_H,
        -(P.PCB_FRONT_Z + P.PCB_T + P.PET_T + P.CELL_T),
        P.CELL_T,
    )
    speaker = box(69, 77, 14, 6, -5, 3.5)
    for y in (77, 83):
        speaker = speaker.fuse(cq.Solid.makeCylinder(7, 3.5, point(76, y, -5)))
    for x in SPEAKER_X:
        speaker = speaker.fuse(box(x - 0.35, 89.6, 0.7, 0.4, -4.7, 0.7))
    return {"Inert_cell": cell, "Speaker": speaker.clean().Solids()[0]}


def routes():
    return {
        **{"J1." + str(i): i2c(i) for i in range(1, 5)},
        "J2.1": irq(),
        "J3.1": pack(1),
        "J3.2": pack(2),
        "J4.1": power(1),
        "J4.2": power(2),
        "SP.1": audio(1),
        "SP.2": audio(2),
    }


def solids(wires):
    """Sweep a circular section along the exact composite line and arc spine."""
    return {key: route.solid() for key, route in wires.items()}


def check_contacts(wires, *, jp3_mated=P.DISPLAY_PLUG_MATED_H):
    for name, q in wires.items():
        ref, pin = name.split(".")
        pin = int(pin)
        a = q.pieces[0][0]
        if ref != "SP":
            expected = controller_exit(ref, pin)
        else:
            expected = (SPEAKER_X[pin - 1], P.GRILLE_Y + P.DRIVER_H / 2, 4.35)
        if not np.allclose(a, expected, rtol=0, atol=1e-5):
            raise ValueError(f"{name} has moved away from its terminal")
        if ref == "J3":
            if (
                abs(q.p[0] - (P.BATT_X + P.CELL_W)) > 1e-5
                or not P.BATT_Y < q.p[1] < P.BATT_Y + P.CELL_H
            ):
                raise ValueError("Check cell position and lead exits")
        elif not np.allclose(q.p, module_exit(MATES[ref], pin, jp3_mated=jp3_mated),
                             rtol=0, atol=1e-5):
            raise ValueError(f"{name} ends away from its assumed contact")
        q.sample()  # also checks tangent continuity


def check_step(path, expected):
    seq = cq.importers.importStep(str(path)).val().Solids()
    if len(seq) != len(expected):
        raise ValueError(f"Incomplete export to {path}")
    for obj, original in zip(seq, expected):
        if (
            not obj.isValid()
            or obj.Volume() <= 0
            or abs(obj.Volume() - original.Volume()) > 1e-4
            or (obj.Center() - original.Center()).Length > 1e-4
        ):
            raise ValueError(f"Geometry or order changed in {path}")
    print(path.name, len(seq), "valid positive-volume solids")


def cable_colour(name):
    ref = name.split(".")[0]
    group = next((k for k, v in MATES.items() if v == ref), ref)
    return cq.Color(*COLOURS[group])


def assembly(ps, leads, path):
    asm = cq.Assembly(name="Rev D seated harness")
    for n, shape in {**ps, **leads}.items():
        asm.add(shape, name=n, color=cable_colour(n))
    asm.export(str(path))
    check_step(path, [*ps.values(), *leads.values()])


def export(out, *, wires=None, jp3_mated=P.DISPLAY_PLUG_MATED_H):
    out.mkdir(parents=True, exist_ok=True)
    if wires is None:
        wires = routes()
    check_contacts(wires, jp3_mated=jp3_mated)
    ps = plugs(jp3_mated=jp3_mated)
    for filename, objs in [("plugs.step", ps), ("payload.step", payload())]:
        parts = list(objs.values())
        cq.exporters.export(cq.Compound.makeCompound(parts), str(out / filename))
        check_step(out / filename, parts)
    assembly(ps, solids(wires), out / "Harness.step")
    data = {
        n: {
            "radius": q.r,
            "points": (q.sample() * [1, -1, -1] + [0, H, 0]).round(6).tolist(),
        }
        for n, q in wires.items()
    }
    (out / "paths.json").write_text(json.dumps(data))
    with (out / "Wire-study.csv").open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(
            [
                "From",
                "To (assumed)",
                "Insulated OD mm",
                "Exposed path mm (no slack or crimps)",
                "Smallest centreline radius mm",
            ]
        )
        for n, q in wires.items():
            ref, pin = n.split(".")
            values = [
                n,
                MATES[ref] + "." + pin,
                round(q.r * 2, 3),
                round(q.length, 3),
                round(q.minimum, 3),
            ]
            writer.writerow(values)
            print(*values)
    print(
        "Nominal geometry only. Run check_harness_clearance.py against both shells and the display."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    export(parser.parse_args().out)
