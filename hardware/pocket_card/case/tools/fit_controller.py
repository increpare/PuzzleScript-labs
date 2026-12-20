"""Edge registration for the 93 mm Rev D wrap study, in assembled mm.

All layout coordinates have Y increasing toward the switches. STEP has its
origin at the switch end and Z decreasing into the case. Dimensions below are
targets for fitted parts. Measure the actual PCB and dress the lands before
closing the case. The screw shanks are not the locating features.
"""
from dataclasses import dataclass
from itertools import combinations
from math import sqrt, degrees, asin

import cadquery as cq
import numpy as np
import params as P


SIDE_GAP = 0.070
AXIAL_GAP = 0.040
SEAT = P.PCB_FRONT_Z - AXIAL_GAP
TIP = 5.60
LEAD = .25
CENTER = (40., 71.)
PADS = ((8.5, P.PCB_FRONT_STOP_Y, 1.20),
        (11.2, 54.35, 1.10), (36.5, 54.35, 1.10), (81.15, 54.20, .90))


@dataclass(frozen=True)
class Guide:
    side: str
    x: float
    y: float
    length: float
    width: float

    @property
    def normal(self):
        # Unit vector from the edge toward the PCB interior.
        return {'W': (1, 0), 'E': (-1, 0), 'N': (0, 1), 'S': (0, -1)}[self.side]

    def solid(self, gap=SIDE_GAP):
        nx, ny = self.normal
        dx, dy = (self.width, self.length) if nx else (self.length, self.width)
        x = self.x - nx*(gap+self.width/2)
        y = self.y - ny*(gap+self.width/2)
        # Lead only at the entering edge. The working face stays vertical for
        # 0.85 mm beyond the nominal PCB front. Leave the lap above it intact.
        selector = {'W': '>X', 'E': '<X', 'N': '<Y', 'S': '>Y'}[self.side]
        return (cq.Workplane('XY').box(dx, dy, TIP-1.25)
                .edges('<Z and '+selector).chamfer(LEAD)
                .translate((x, P.BODY_H-y, -(1.25+TIP)/2)).val())

    def row(self):
        nx, ny = self.normal
        return nx, ny, nx*(CENTER[1]-self.y) + ny*(self.x-CENTER[0])


# Sample only straight runs of the actual outline. The two north guides
# straddle the screen glass, in front of the projecting display PCB.
X0, Y0 = P.PCB_X, P.PCB_Y
X1, Y1 = X0+P.PCB_W, Y0+P.PCB_H
GUIDES = (
    Guide('W', X0, 57, 3.2, 1.15), Guide('W', X0, 74, 3.2, 1.15),
    Guide('E', X1, 56, 2.0, 1.35), Guide('E', X1, 66.6, 2.0, 1.35),
    Guide('E', P.PCB_DRIVER_NOTCH_X, 73, 2.4, 1.00),
    Guide('N', 8.35, Y0, 2.4, 1.15), Guide('N', 80.8, Y0, 1.8, 1.15),
    Guide('S', 26.5, Y1, 3., 1.8), Guide('S', 65.4, Y1, 3., 1.8),
)


def pads():
    for x, y, radius in PADS:
        yield cq.Solid.makeCylinder(radius, SEAT-1.25, (x, P.BODY_H-y, -SEAT))
    # Add material on the roofs only. Retain the staged nut openings, the
    # clearance bore and a relief larger than the nonplated hole + motion.
    for x, y in P.PCB_MOUNTS:
        yield (cq.Workplane('XY').circle(2.35).circle(1.55)
               .extrude(SEAT-4.16).translate((x, P.BODY_H-y, -SEAT)).val())


def features():
    return [g.solid() for g in GUIDES]+list(pads())


def seat(front):
    additions = features()
    updated = front.fuse(*additions).clean()
    if not updated.isValid() or len(updated.Solids()) != 1:
        raise ValueError('A registration feature is detached from the face')
    print(f'{len(GUIDES)} edge guides, {len(PADS)+len(P.PCB_MOUNTS)} axial lands, '
          f'added {updated.Volume()-front.Volume():.3f} mm³')
    return updated


def motion_vertices(gap=SIDE_GAP):
    """Outer bound on inverse PCB poses (dx, dy, sin(theta)) at CENTER.

    At each guide midpoint the transformed point must remain outside the
    straight PCB edge. Dropping (cos(theta)-1) * (point-CENTER) makes each
    inequality weaker, as CENTER lies inside all nine supporting planes.
    Intersect triples of planes. This convex bound concerns seated, rigid
    in-plane motion only. Extra contact and tooth width can only reduce it.
    """
    if gap <= 0 or gap > .25:
        raise ValueError('Use a positive fitted gap no larger than 0.25 mm')
    a = np.array([g.row() for g in GUIDES])
    poses = []
    for rows in combinations(a, 3):
        if abs(np.linalg.det(rows)) < 1.e-8:
            continue
        p = np.linalg.solve(rows, np.full(3, gap))
        if (a @ p <= gap + 1.e-10).all():
            poses.append(p)
    poses = np.unique(np.round(poses, 12), axis=0)
    # The supporting points must stay on the straight edge segments. These
    # bounds are well inside the contact runs, including at the R2 corner.
    if len(poses) < 4 or np.max(abs(poses[:, 2])) > .01:
        raise ValueError('Recheck guide geometry and contact spans')
    return poses


def bound(poses, x, y):
    """Component and radial displacement limits at a fixed layout point.

    Norm of inverse displacement equals forward displacement at that point.
    Component limits apply to the inverse map. The last term conservatively
    covers the quadratic rotation contribution across all poses.
    """
    radius = np.array([x, y])-CENTER
    linear = poses[:, :2] + poses[:, 2:] * (-radius[1], radius[0])
    c = 1 - sqrt(1 - np.max(abs(poses[:, 2]))**2)
    return np.r_[abs(linear).max(axis=0)+abs(radius)*c,
                 np.linalg.norm(linear, axis=1).max()+np.linalg.norm(radius)*c]


def region(poses, x0, x1, y0, y1):
    return np.max([bound(poses, x, y) for x in (x0, x1) for y in (y0, y1)], axis=0)


def limits():
    import sculpted_buttons as buttons
    poses = motion_vertices()
    print(f'{len(poses)} limiting poses, yaw ≤ {degrees(asin(max(abs(poses[:,2])))):.5f}°')
    for s in buttons.STATIONS:
        b = bound(poses, s.x, s.y)
        print(f'{s.role:7} controller shift ≤ {b[2]:.5f} mm')
        if b[2] > .15:
            raise ValueError('Cap allowance exceeded')
    return poses


def datum_plate(controller):
    """Use the routed outline and holes, with the specified *finished* thickness.

    The exported dielectric core is only 1.51 mm. Surface lands and solder
    stacks vary. Do not assign the missing 0.09 mm to movement in the cradle.
    """
    core = max(controller.Solids(), key=lambda s: s.Volume())
    face = max((f for f in core.Faces() if f.Center().z > -P.PCB_FRONT_Z-.001),
               key=lambda f: f.Area())
    if abs(face.Center().z+P.PCB_FRONT_Z) > 1e-5 or face.Area() < 2500:
        raise ValueError('Check the Rev D board datum')
    plate = cq.Solid.extrudeLinear(face.outerWire(), face.innerWires(), (0, 0, -P.PCB_T))
    if not plate.isValid() or abs(plate.BoundingBox().zlen-P.PCB_T) > 1e-5:
        raise ValueError('Check controller gauge')
    print(f'Dielectric STEP {core.BoundingBox().zlen:.4f}, gauge {P.PCB_T:.4f} mm')
    return plate


def gauge():
    """Open fixture with the working faces in their actual relative positions."""
    def block(x0, x1, y0, y1, end=1.45):
        return cq.Solid.makeBox(x1-x0, y1-y0, end, (x0, P.BODY_H-y1, -end))
    frame = block(.70, 85.2, 51.05, 56.15)
    segments = [block(.70, 3.65, 55, 75.95), block(80.0, 85.2, 55, 70.0),
                block(7, 10, 55, 91.95), block(7, 68.5, 88, 92.4),
                block(61.5, 67.5, 52.75, 89), block(65.5, 70.0, 68.0, 74.95),
                block(68., 85.2, 67.65, 70.3)]
    frame = frame.fuse(*segments).clean()
    for x, y in P.PCB_MOUNTS:
        frame = frame.fuse(cq.Solid.makeCylinder(2.35, 3.1, (x, P.BODY_H-y, -4.25)))
        frame = frame.cut(cq.Solid.makeCylinder(1.55, 5, (x, P.BODY_H-y, -4.5)))
    frame = seat(frame).clean()
    return frame


def coupon(folder):
    from tools.study_grip_wrap import publish
    folder.mkdir(exist_ok=True, parents=True)
    publish(gauge(), folder, 'Controller-seat')
    (folder/'README.md').write_text(
        '# Controller edge fixture\n\n'
        'Use the same process, orientation and finish as the front. The open frame '
        'duplicates the nine registration faces, six support heights and two hole '
        'centres. It omits the nut chutes, rear and controls.\n\n'
        '1. With the fixture flat and its guides up, offer the disconnected Rev D '
        'board with the switch side down. The notch faces the short inner guide. '
        'A bare PCB works for the first fit. Do not force a warped frame or board.\n'
        '2. Check that it sits flat and drops in and out without scraping. Measure '
        'opposite pairs and edge offsets against the layout. Target 0.07 mm per '
        'side, or 0.14 mm total between parallel edges. Correct the print or dress '
        'a tight face before proceeding. Recheck centring and yaw.\n'
        '3. Check all six pad tops against 4.46 mm from the flat base. Measure '
        'the finished board at these sites, including mask and legend. The matching '
        'rear lands are 6.10 mm from the face. The 1.64 mm span is for a measured '
        '1.60 mm board. Adjust and retest if the board rocks, binds, or differs '
        'in thickness. Never pull the halves together with the screws.\n'
        '4. Repeat on the finished shell with both sliders and the Up sample. '
        'The fixture alone cannot qualify real print tolerances or clamping.\n')


def clear(label, a, b):
    volume = a.intersect(b).Volume()
    print(f'{label} overlap {volume:.7f} mm³')
    if volume > 1.e-6:
        raise ValueError(label)


def test_seats(front, rear, board, fasteners, fixture, plate):
    import nut_traps
    import shell_front
    pieces = features()
    added = cq.Compound.makeCompound(pieces)
    for i, part in enumerate(pieces):
        d = part.distance(board)
        target = SIDE_GAP if i < len(GUIDES) else AXIAL_GAP
        print(f'Feature {i+1:2} closest PCB gap {d:.5f} mm')
        if abs(d-target) > 1.e-5 or part.cut(front).Volume() > 1.e-6:
            raise ValueError(f'Check face feature {i+1}')
        if part.cut(fixture).Volume() > 1.e-6:
            raise ValueError(f'Gauge misses feature {i+1}')
    clear('Fixture / controller', fixture, board)
    clear('Plate / rear', plate, rear)
    clear('Plate / controller screws', plate, fasteners)
    clear('Front lands / fasteners', added, fasteners)
    clear('Front at limit / plate', front, plate.translate((0, 0, AXIAL_GAP)))
    for i, site in enumerate(nut_traps.sites()[4:6]):
        load = shell_front.to_model_space(nut_traps.controller_loading_sweep(site)).val()
        clear(f'H{i+1} loading / front', load, front)
    # Verify actual flat opposing faces at all six seats. Offset the two
    # witnesses from the hole centres to put them on supported laminate.
    for x, y in [(x, y) for x, y, r in PADS]+[(x+1.93, y) for x, y in P.PCB_MOUNTS]:
        for label, obj, d in (('front', front, SEAT-.05), ('rear', rear, 6.10)):
            witness = cq.Solid.makeCylinder(.06, .05, (x, P.BODY_H-y, -d-.05))
            if witness.cut(obj).Volume() > 1e-7:
                raise ValueError(f'Check {label} support at {x},{y}')
        print(f'Opposed supports X{x:.2f} Y{y:.2f} depth {SEAT:.2f} to 6.10')
    # Reproduce the original failure mode against the new guides.
    for dx, dy in ((-.34, 0), (.34, 0), (0, -.34), (0, .34)):
        clash = plate.translate((dx, dy, 0)).intersect(added).Volume()
        print(f'Misregistration {dx:+.2f},{dy:+.2f} physically blocked by {clash:.5f} mm³')
        if clash < .05:
            raise ValueError('Missing registration constraint')


def check_screen(module_path):
    """Check all measured module component bounding boxes against new material."""
    with np.load(module_path, allow_pickle=False) as data:
        xyz, labels = data['xyz'].astype(float), data['labels']
    xyz += np.array([2., 2.5, -7.5])-xyz[labels == 0].min(axis=0)
    # Keep sub-parts grouped by mesh label. Only test boxes near the front
    # modifications. A filled PCB box includes holes and rounded corners.
    guides = [p.BoundingBox() for p in features()]
    lo = np.array([(b.xmin, P.BODY_H-b.ymax, b.zmin) for b in guides])
    hi = np.array([(b.xmax, P.BODY_H-b.ymin, b.zmax) for b in guides])
    margin = np.array([.1, .1, 0])
    mins = np.full((labels.max()+1,3), np.inf)
    maxs = -mins.copy()
    np.minimum.at(mins, labels, xyz)
    np.maximum.at(maxs, labels, xyz)
    delta = np.maximum(mins[:, None, :]-hi, lo-maxs[:, None, :])-margin
    gap = np.linalg.norm(np.maximum(delta, 0), axis=2).min()
    print(f'Display bounds ±0.10 XY to added seats ≥ {gap:.5f} mm')
    if not gap > .1:
        raise ValueError('Check guide to screen clearance')


def tilt_planes():
    """Plane bounds on a flat 1.60 mm board between six opposed lands.

    Use a point on each supported annulus, plus the four pad centres. Model
    movement toward the screen as z0 + sx*(x-40) + sy*(y-71). Requiring the
    minimum vertical thickness of the plate is conservative for small tilts.
    """
    points = [(x, y) for x, y, _ in PADS]+[(x+1.93, y) for x, y in P.PCB_MOUNTS]
    a = np.array([(1., x-CENTER[0], y-CENTER[1]) for x, y in points])
    rows = np.vstack([a, -a])
    rhs = np.r_[np.full(len(a), AXIAL_GAP), np.zeros(len(a))]
    vertices = []
    for ii in combinations(range(len(rows)), 3):
        q = rows[list(ii)]
        if abs(np.linalg.det(q)) < .00001:
            continue
        v = np.linalg.solve(q, rhs[list(ii)])
        if np.all(rows @ v <= rhs+1e-10):
            vertices.append(v)
    return np.unique(np.round(vertices, 12), axis=0)


def tilt_range(planes, x, y):
    z = planes @ (1., x-CENTER[0], y-CENTER[1])
    return np.min(z), np.max(z)


def check_stack(poses):
    from tools import fit_buttons
    from sculpted_buttons import STATIONS
    stack = fit_buttons.Stack()
    planes = tilt_planes()
    slope = np.linalg.norm(planes[:, 1:], axis=1).max()
    print(f'Maximum seated plate slope {slope:.6f} mm/mm')
    if slope > .002:
        raise ValueError('Recheck tilt approximation')
    for s in STATIONS:
        # Extra 1 mm around the stem centre covers lateral movement and
        # stem contact location. A 2 mm stem leans less than 0.004 mm.
        z = np.array([tilt_range(planes, s.x+i, s.y+j)
                      for i in (-1, 1) for j in (-1, 1)])
        nearest, farthest = z.max()+.0001, z.min()-.0001
        release, high = stack.margins(stack.height, nearest)
        _, low = stack.margins(stack.height, farthest)
        print(f'{s.role:7} with tilt, nominal release ≥ {release:.5f}, '
              f'plunger room {low:.5f} to {high:.5f} mm')
        if (bound(poses, s.x, s.y)[2]+.005 > fit_buttons.XY or
                release <= .085 or low <= P.TACT_TRAVEL or high > .35):
            raise ValueError(f'Check tilt envelope {s.role}')


def check_tips(out, poses, front, rear, board):
    """Expand the whole travel sweep by registration error in both directions."""
    from tools.study_pack_height import step
    from check_pocket_travel import (sweep_envelope, fixed_and_moving, clearance,
                                      at_x, EXTREME)
    for name, x, y in [('power', P.POWER_SW_X, P.POWER_SW_Y),
                       ('mute', P.MUTE_SW_X, P.MUTE_SW_Y)]:
        tip = step(out / (name+'.step'))
        window = cq.Solid.makeBox(12, 7, 9, (x-6, -2, -9))
        fixed, nub = fixed_and_moving(board.intersect(window), x, y)
        # Displacement of any paddle point, plus inverse/forward axis
        # rotation, tilt through the actuator height and rounding.
        dx, dy, radial = region(poses, x-4, x+4, 85, 91)
        extra = dx+.007
        sweep = sweep_envelope(tip, x, extra=extra)
        gaps = [clearance(sweep, obj.intersect(window), name+' housing')
                for obj in (front, rear)]
        # Relative to the switch, the fork follows X. Bound the fixed part
        # clearance by deducting the full relative displacement and tilt.
        base = sweep_envelope(tip, x)
        fixed_gap = base.distance(fixed)-np.hypot(radial+.007, .060)
        print(f'{name} limit ±{EXTREME+extra:.5f} including take-up, '
              f'front ≥ {gaps[0]:.5f}, rear ≥ {gaps[1]:.5f}, '
              f'fixed switch ≥ {fixed_gap:.5f} mm')
        if min(gaps[0], gaps[1], fixed_gap) <= 0:
            raise ValueError('Check slide sweep')
        # Conservative stationary channel check over the full Y and Z
        # tolerance range. X reaches intentional side contact on reversal.
        b = at_x(nub, x).BoundingBox()
        pad = dy+.007
        pocket = P.SLIDE_ACTUATOR_W+P.TIP_POCKET_PLAY
        paddle = cq.Solid.makeBox(pocket, b.ylen+2*pad, b.zlen+.070,
                                  (x-pocket/2, b.ymin-pad, b.zmin-.010))
        clear(name+' fork / moving nub limits', at_x(tip, x), paddle)


def check_plug(poses, plate, front, rear, board):
    from tools import fit_speaker, pocket_harness, study_pack_height as fit
    expanded = fit.box(P.BATT_CLEAR, P.CELL_SWELL)
    plug = pocket_harness.plugs(jp3_mated=fit_speaker.MATED)['J3']
    b = plug.BoundingBox()
    shift = region(poses, b.xmin, b.xmax, P.BODY_H-b.ymax, P.BODY_H-b.ymin)[2]
    # Include 6 mm of lever arm at ≤0.002 slope and the full local Z
    # allowance. Euclidean displacement bounds the loss of separation.
    allowance = np.hypot(shift+.012, .060)
    nominal = expanded.distance(plug)
    margin = nominal-allowance
    print(f'J3 to expanded pack {nominal:.5f} centred, movement ≤ {allowance:.5f}, '
          f'remaining ≥ {margin:.5f} mm')
    if margin <= .10:
        raise ValueError('J3 to full pack allowance')
    print(f'Corrected 1.60 plate to pack {plate.distance(expanded):.5f} mm')
    clear('Plate / expanded pack', plate, expanded)
    for name, obj in [('front', front), ('rear', rear)]:
        gap = plug.distance(obj)
        print(f'J3 to {name} with movement ≥ {gap-allowance:.5f} mm')
        if gap <= allowance:
            raise ValueError('Check battery plug to shell')
    for s in board.Solids():
        b = s.BoundingBox()
        if abs(b.center.x-54.15)+abs(b.center.y-36.15) < .02:
            gap = front.distance(s)
            lower = gap-np.hypot(region(poses, 52, 56, 55, 59)[2]+.01, .06)
            print(f'Q1 to front with movement ≥ {lower:.5f} mm')
            if lower <= 0:
                raise ValueError('Check Q1')
            return
    raise ValueError('No Q1 on this PCB')


def inspect(out, module_path):
    from tools.study_pack_height import step
    poses = limits()
    check_stack(poses)
    check_screen(module_path)
    front, rear, board, fasteners = [step(out/(s+'.step')) for s in
                                     ('front', 'rear', 'pcb_placed', 'fasteners_placed')]
    plate = datum_plate(board)
    fixture = step(out.parent/'Board-coupon/Controller-seat.step')
    check_tips(out, poses, front, rear, board)
    check_plug(poses, plate, front, rear, board)
    test_seats(front, rear, board, fasteners, fixture, plate)
    print('PASS rigid geometric checks for a fitted board. Print and switch tests remain.')
