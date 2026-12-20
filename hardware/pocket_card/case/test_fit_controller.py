"""Seated study. These checks are independent of prior STEP exports."""
import unittest
from math import hypot

import cadquery as cq
import numpy as np

from tools import fit_controller as seat
import sculpted_buttons


class RegistrationTest(unittest.TestCase):
    def test_walls_face_the_routed_edges_and_have_drop_lead(self):
        for guide in seat.GUIDES:
            with self.subTest(guide=guide):
                # Walk along the interior normal with a probe on the PCB edge.
                nx, ny = guide.normal
                def probe(d, depth):
                    return cq.Vector(guide.x-nx*d, seat.P.BODY_H-guide.y+ny*d, -depth)
                block = guide.solid()
                self.assertFalse(block.isInside(probe(.065, 4.7)))
                self.assertTrue(block.isInside(probe(.075, 4.7)))
                self.assertFalse(block.isInside(probe(.075, seat.TIP-.01)))

    def test_positive_edge_registration_independent_of_screw_shank(self):
        a = np.array([g.row() for g in seat.GUIDES])
        self.assertEqual(len(seat.GUIDES), 9)
        for axis in (0, 1):
            for sign in (-1, 1):
                move = np.zeros(3)
                move[axis] = .34*sign
                self.assertTrue((a @ move > seat.SIDE_GAP).any())
                self.assertTrue((a @ (move*.2) <= seat.SIDE_GAP).all())
        poses = seat.motion_vertices()
        self.assertTrue((a @ poses.T <= seat.SIDE_GAP+1.e-8).all())
        self.assertLess(np.max(abs(poses[:, 2])), .0026)
        for s in sculpted_buttons.STATIONS:
            self.assertLess(seat.bound(poses, s.x, s.y)[2], .13)

    def test_full_detents_and_cell_reserve(self):
        poses = seat.motion_vertices()
        for x in (20, 58):
            dx = seat.region(poses, x-4, x+4, 85, 91)[0]
            self.assertLess(dx + .007 + .85 + .15, 1.125)
        shift = seat.region(poses, 58, 67, 70, 78)[2]
        self.assertGreater(.31939-hypot(shift+.012, .060), .18)

    def test_allowance_includes_axial_tilt_at_menu(self):
        self.assertAlmostEqual(seat.SEAT, 4.46)
        planes = seat.tilt_planes()
        low, high = seat.tilt_range(planes, 39.60, 85.40)
        self.assertLess(low, 0)
        self.assertGreater(high, seat.AXIAL_GAP)
        self.assertLess(high, .045)
        seat.check_stack(seat.motion_vertices())

    def test_thin_step_does_not_inflate_axial_slack(self):
        core = cq.Solid.makeBox(80.5, 37, 1.51, (2.5, 3, -6.01))
        gauge = seat.datum_plate(core)
        self.assertAlmostEqual(gauge.BoundingBox().zmin, -6.10)
        self.assertAlmostEqual(gauge.BoundingBox().zmax, -4.50)

    def test_fixture_includes_every_guide_and_seat(self):
        fixture = seat.gauge()
        self.assertTrue(fixture.isValid())
        self.assertEqual(len(fixture.Solids()), 1)
        for feature in seat.features():
            self.assertLess(feature.cut(fixture).Volume(), 1.e-6)
