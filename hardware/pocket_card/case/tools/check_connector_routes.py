"""Check loose controller insertion and Rev D seated wire sweeps in assembly axes.

    python tools/check_connector_routes.py --rear CAD/rear.step --board CAD/pcb_placed.step

Use --step for an optional coloured STEP of the exposed plugs and wires. Also
run check_harness_clearance.py for the actual display mesh, fasteners, front,
full payload and per-wire margins. Dimensions are provisional, in millimetres.
"""

import argparse
import sys
from itertools import combinations
from pathlib import Path

import cadquery as cq

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from connector_geometry import MOUTH, TOL, H, headers, point

from tools import pocket_harness as harness

HEADERS = headers()


def pack_wire(pin):
    return harness.pack(pin).solid()


def read(path):
    return cq.importers.importStep(str(path)).val()


def compound(shapes):
    return cq.Compound.makeCompound(list(shapes))


def check_headers(board):
    """Match the four placed GH solids to position, type and mouth direction."""
    solids = [s for s in board.Solids() if abs(s.BoundingBox().zmin + 10.34) < 0.01]
    if len(solids) != 4:
        raise ValueError(f"Expected four placed GH headers, got {len(solids)}")
    for name, h in HEADERS.items():
        expected = 1.25 * h.pins + 3.25
        solid = min(
            solids, key=lambda s: (s.BoundingBox().center - point(h.x, h.y)).Length
        )
        solids.remove(solid)
        local = solid.translate((-h.x, h.y - H, 0)).rotate(
            (0, 0, 0), (0, 0, 1), -h.angle
        )
        b = local.BoundingBox()
        if any(
            abs(actual - target) > 0.01
            for actual, target in (
                (b.xmin, -expected / 2),
                (b.xmax, expected / 2),
                (b.ymin, -2.4754),
                (b.ymax, MOUTH),
                (b.zmax, -6.09),
            )
        ):
            raise ValueError(f"{name} pose or model differs from route study")
        # A reversed header has almost the same bounds. A cross section
        # on the mouth side must contain housing, including more than the tails.
        section = cq.Solid.makeBox(12, 0.05, 5, (-6, 2.40, -11))
        if local.intersect(section).Volume() < 0.50:
            raise ValueError(f"{name} mouth faces the wrong direction")
        print(f"{name} placed housing and mouth match")


def check(args):
    plugs = {name: h.plug() for name, h in HEADERS.items()}
    bodies = {name: h.body() for name, h in HEADERS.items()}
    routes = harness.routes()
    harness.check_contacts(routes)
    leads = harness.solids(routes)
    seated = harness.plugs()
    print("All 11 Rev D wires. Controller insertion checked with the PCB loose.")
    print("Verify actual crimps, latch access, cable samples and service access.")
    for name, header in HEADERS.items():
        print(f"{name} X{header.x:.2f} Y{header.y:.2f} {header.angle} deg")
    failures = []

    def collision(name, a, b):
        volume = a.intersect(b).Volume()
        print(f"{name} overlap {volume:.7f} mm³")
        if volume > TOL:
            failures.append(name)
            if name == "Rear STEP":
                labels = {f"{key} body": shape for key, shape in bodies.items()}
                for label, shape in {**labels, **seated, **leads}.items():
                    overlap = shape.intersect(b).Volume()
                    if overlap > TOL:
                        print(f"  {label} overlap {overlap:.7f} mm³")

    def separation(name, pairs):
        d, which = min((a.distance(b), label) for label, a, b in pairs)
        print(f"{name} minimum {d:.4f} mm ({which})")
        if d < TOL:
            failures.append(f"{name} at {which}")

    # The loose PCB can be plugged before the cell, rear and display are in
    # position. Test the stroke against all other fixed headers. Do not model
    # threading the loose wires through a fully assembled handheld.
    separation(
        "Loose board insertion vs other headers",
        (
            (f"{n}/{m}", h.plug(insertion=True), other)
            for n, h in HEADERS.items()
            for m, other in bodies.items()
            if n != m
        ),
    )
    separation(
        "Loose board insertion vs other seated plugs",
        (
            (f"{n}/{m}", h.plug(insertion=True), other)
            for n, h in HEADERS.items()
            for m, other in plugs.items()
            if n != m
        ),
    )
    separation(
        "Seated plugs vs one another",
        ((f"{n}/{m}", a, b) for (n, a), (m, b) in combinations(plugs.items(), 2)),
    )
    separation(
        "Wire to wire",
        ((f"{n}/{m}", a, b) for (n, a), (m, b) in combinations(leads.items(), 2)),
    )
    separation(
        "Wires vs plugs other than their own",
        (
            (f"{n}/{m}", a, b)
            for n, a in leads.items()
            for m, b in seated.items()
            if m not in (n.split(".")[0], harness.MATES[n.split(".")[0]])
        ),
    )
    separation(
        "Wires vs all headers",
        ((f"{n}/{m}", a, b) for n, a in leads.items() for m, b in bodies.items()),
    )
    # A full-height post at each mounting centre is a conservative proxy.
    # Also test the actual support solids in the imported shell, below.
    posts = {
        label: cq.Solid.makeCylinder(r, 8, (x, H - y, -14))
        for label, x, y, r in (
            ("H1", 64.5, 56, 3.85),
            ("H2", 64.5, 84, 3.85),
            ("Action", 80.5, 55.35, 2.10),
            ("Driver", 76, 80, 5),
        )
    }
    for name, post in posts.items():
        separation(f"Wires vs {name}", ((n, wire, post) for n, wire in leads.items()))
    all_routes = compound([*bodies.values(), *seated.values(), *leads.values()])
    rear = read(args.rear)
    if not rear.Solids() or rear.BoundingBox().zmax >= 0:
        raise ValueError("Check rear STEP in assembly coordinates")
    collision("Rear STEP", all_routes, rear)
    for name, shape in harness.payload().items():
        collision(name, all_routes, shape)
    for name, plug in seated.items():
        collision(f"{name} vs wires", plug, compound(leads.values()))
    if args.board:
        board = read(args.board)
        check_headers(board)
        collision("Wires vs placed controller", compound(leads.values()), board)
        collision(
            "Exposed plugs vs placed controller", compound(seated.values()), board
        )
    if args.step:
        harness.assembly(seated, leads, args.step)
    if failures:
        raise ValueError("Interference: " + ", ".join(failures))
    print("PASS for these nominal local envelopes only.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--rear", type=Path, required=True, help="Placed rear shell STEP"
    )
    parser.add_argument("--board", type=Path, help="Placed controller STEP")
    parser.add_argument("--step", type=Path, help="Export exposed plugs and wires")
    check(parser.parse_args())
