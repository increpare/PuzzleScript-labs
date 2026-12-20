"""Regression probes for the two separate shells of the raised grip study."""
from pathlib import Path
import math
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parent / "tools"))
from tools import study_grip_wrap as grip
from tools import pocket_face as front
import params as P


class GripWrapTest(unittest.TestCase):
    def test_developed_roll(self):
        for h in (grip.ROOT, 0, front.GRIP_HEIGHT):
            for i in range(41):
                s = grip.ROLL + grip.R * math.pi * i / 80
                x, depth = grip.profile_point(s, h)
                self.assertAlmostEqual(math.hypot(x - grip.ROLL, depth + grip.R),
                                       grip.R + h)
            for s in (grip.ROLL, grip.SIDE):
                left = grip.profile_point(s - .0001, h)
                mid = grip.profile_point(s, h)
                right = grip.profile_point(s + .0001, h)
                a, b = ([p - q for p, q in zip(pt, mid)] for pt in (left, right))
                self.assertAlmostEqual(sum(i*j for i, j in zip(a, b)) /
                                       (math.hypot(*a) * math.hypot(*b)), -1, places=7)

    def test_front_returns(self):
        tiles = list(front.grip_tiles(wrap=True))
        for right in (False, True):
            x = P.BODY_W + .12 if right else -.12
            for i in range(10):
                y = 13.44 + i*3.05
                seam = [t for t in tiles if t.isInside((x, y, -7.29))]
                self.assertEqual(len(seam), 1)
                bb = seam[0].BoundingBox()
                self.assertAlmostEqual(bb.ylen, 2.45, places=4)
                self.assertAlmostEqual(bb.zmin, -7.30, places=4)
                self.assertLessEqual(bb.xlen - front.GRIP_HEIGHT, P.LAP_FRONT_T)

    def test_alternating_courses(self):
        # Both left and right sides must continue the front rows. Probe the
        # first two courses, which are free of medallion and upper fasteners.
        for i in (0, 1):
            y = 13.44 + i*3.05
            solids = list(grip.course(i))
            def inside(x, z):
                return any(s.isInside((x, y, z)) for s in solids)
            d = P.BODY_T + grip.side_arc.rear_deck_extra_at(P.BODY_H - y)
            for sign in (-1, 1):
                self.assertTrue(inside(45 + sign*45.15, -7.31))
                self.assertFalse(inside(45 + sign*45.35, -7.31))
                for s in (12, 15, 30, 33, 36, 39, 42, 45, 48):
                    x, depth = grip.profile_point(s, .15)
                    gap = s % 6 == 3*i
                    self.assertEqual(inside(45 + sign*x, -d - depth), not gap, (i, sign, s))


if __name__ == "__main__":
    unittest.main()
