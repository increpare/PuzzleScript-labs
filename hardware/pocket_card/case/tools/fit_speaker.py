"""JP3 fit study for the 93 mm case. All dimensions in millimetres.

The display mesh agrees with the 53398-0271 envelope. Verify the header,
keying, crimp and wire exit on the actual module. A compatible wire OD alone
does not validate the electrical rating or the turn immediately at the plug.

Sources for the candidate, not an identification of the fitted connector
* Header dimensions and 5.75 mated reference with 51021, sheets 1 and 2
  https://www.molex.com/content/dam/molex/molex-dot-com/products/automated/en-us/salesdrawingpdf/533/53398/533980271_sd.pdf
* 50058-8000 accepts 28–32 AWG, insulation 0.50 to 1.00
  https://www.molex.com/en-us/products/part-detail/0500588000
* UL1571 30 AWG, 7 strands of 0.10, nominal OD 0.50
  https://www.cables.com.tw/product-detail-2157404.html
* Keep loads off the connector and avoid excessive bends. See §10-3
  https://www.molex.com/content/dam/molex/molex-dot-com/products/automated/en-us/applicationspecificationspdf/510/51021/510210000-AS-000.pdf?inline=#page=27
"""
import math

import numpy as np

import params as P
from tools import pocket_harness as h


MATED = 5.75
OD = 0.50
BEND = 0.50  # Test hypothesis only. No supplier bend radius established.
BOARD = P.MODULE_Z + P.MOD_FRONT_STACK
DRIFT = 0.30  # Match the local placement sweep in check_pocket_shoulder.
MAX_HEIGHT = 6.50  # Installed, including the wire, measured from the PCB rear.
MIN_RESERVE = 0.15  # Study criterion at the most restrictive swept corner.


def exit_height(mated, od, bend, straight=0.0):
    """Total height with an upright stub followed by a 90° circular turn."""
    if (not all(math.isfinite(x) for x in (mated, od, bend, straight))
            or min(mated, od) <= 0 or straight < 0 or bend <= od / 2):
        raise ValueError("Invalid JP3 exit geometry")
    return mated + straight + bend + od / 2


def check_height(measured):
    """Measure the unforced, dressed lead at its highest point above the PCB."""
    if not (0 < measured <= MAX_HEIGHT):
        raise ValueError(f"JP3 stack {measured:.3f} mm outside the {MAX_HEIGHT:.2f} mm limit")


def routes(paths):
    """Replace only the speaker pair. Keep the compact study's P4 bends."""
    result = dict(paths)
    for pin in (1, 2):
        result[f"SP.{pin}"] = h.audio(pin, jp3_mated=MATED, od=OD, bend=BEND, paired=True)
    h.check_contacts(result, jp3_mated=MATED)
    return result


def check_module(module_path):
    """Check the header and both contacts in the display's measured mesh."""
    with np.load(module_path, allow_pickle=False) as data:
        xyz, labels = data["xyz"].astype(float), data["labels"]
    # Use the same placement datums as check_pocket_module.screen. Keep
    # the small original Z difference for a second, conservative check.
    shift = np.array([P.MOD_X, P.MOD_Y, -BOARD]) - xyz[labels == 0].min(axis=0)
    if not np.all(np.abs(shift) < 0.02):
        raise ValueError("Check display board datum for JP3")
    body = xyz[labels == 1947] + shift
    size = np.ptp(body, axis=0)
    centre = body.min(axis=0) + size / 2
    expected = [P.DISPLAY_PLUG_X, P.DISPLAY_PLUG_Y, -BOARD - 4.70 / 2]
    if (not np.allclose(size, [7.65, 3.60, 4.70], atol=0.01, rtol=0)
            or not np.allclose(centre, expected, atol=0.02, rtol=0)):
        raise ValueError("Check JP3 header size and location")
    for pin, label in enumerate((1931, 1932), start=1):
        contact = xyz[labels == label] + shift
        x = (contact[:, 0].min() + contact[:, 0].max()) / 2
        if abs(x - h.module_exit("JP3", pin)[0]) > 0.02:
            raise ValueError("Check JP3 contact spacing")
    return BOARD + max(0.0, shift[2])


def keepout(board_depth):
    """Entire 6.50 mm stack swept ±0.30 in both axes over the header footprint."""
    w, d = P.DISPLAY_PLUG_BODY_L + 2 * DRIFT, P.DISPLAY_PLUG_BODY_W + 2 * DRIFT
    return h.box(P.DISPLAY_PLUG_X - w / 2, P.DISPLAY_PLUG_Y - d / 2,
                 w, d, -board_depth - MAX_HEIGHT, MAX_HEIGHT)


def verify(rear, module_path, paths):
    """Check real rear geometry, candidate exits and all of each nominal lead."""
    check_height(exit_height(MATED, OD, BEND))
    h.check_contacts(paths, jp3_mated=MATED)
    original = check_module(module_path)
    for depth in (BOARD, original):
        gap = rear.distance(keepout(depth))
        print(f"JP3 ±{DRIFT:.2f} XY, full {MAX_HEIGHT:.2f} stack at PCB depth "
              f"{depth:.5f}, rear gap {gap:.5f} mm")
        if not gap >= MIN_RESERVE:
            raise ValueError("Insufficient clearance over the swept JP3 stack")
    mate = h.plugs(jp3_mated=MATED)["JP3"]
    for name in ("SP.1", "SP.2"):
        path = paths[name]
        if (abs(path.r * 2 - OD) > 1e-6 or path.minimum < BEND - 1e-6
                or abs(np.linalg.norm(path.pieces[-1][3]) - BEND) > 1e-6):
            raise ValueError(f"Check {name} wire and exit turn")
        lead = path.solid()
        if lead.distance(mate) > 1e-5 or lead.intersect(mate).Volume() > 1e-6:
            raise ValueError(f"Check {name} termination on JP3")
        gap = lead.distance(rear)
        print(f"{name} nominal OD {OD:.2f}, turn R{BEND:.2f}, rear gap {gap:.5f} mm")
        if not gap >= MIN_RESERVE:
            raise ValueError(f"Insufficient clearance above {name}")
    print("JP3 fit study only. Verify family, crimp, current and bend. "
          "Reject an unforced stack above 6.50 mm including insulation.")
