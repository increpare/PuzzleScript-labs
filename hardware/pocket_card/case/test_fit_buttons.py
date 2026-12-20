"""Button seat, calibration and interference regressions for the 93 mm study."""

import unittest

import cadquery as cq

from tools import fit_buttons as fit


class FitButtonTest(unittest.TestCase):
    def test_matched_caps_span_height_range_and_board_motion(self):
        for height, post in ((1.40, .55), (1.50, .45), (1.70, .25)):
            with self.subTest(height=height):
                stack = fit.Stack(height)
                self.assertAlmostEqual(stack.stroke, .45)
                self.assertAlmostEqual(stack.flange, .95)
                self.assertAlmostEqual(stack.post, post)
                for shift in (0, .04):
                    free, available = stack.margins(height, shift)
                    self.assertAlmostEqual(free, .15 - shift)
                    self.assertAlmostEqual(available, .30 + shift)
                    self.assertAlmostEqual(free + available, stack.stroke)

    def test_one_post_length_cannot_cover_the_drawing(self):
        default = fit.Stack()
        self.assertLess(default.margins(1.70, 0)[0], 0)
        self.assertLess(default.margins(1.40, .04)[1], fit.P.TACT_TRAVEL)

    def test_calibration_spends_only_the_measured_window(self):
        stack = fit.calibrated(1.56, .23, .36, .02)
        self.assertLess(stack.margins(1.56, .04)[1] + .02, .36)
        self.assertGreater(stack.margins(1.56, 0)[1] - .02, .23)
        for args in ((1.5, .25, .33, .02), (1.5, .25, .40, -.01),
                     (1.5, .30, .29, 0), (1.5, .30, float("inf"), .02),
                     (1.71, .25, .38, .02), (1.5, .25, .60, .12)):
            with self.subTest(args=args), self.assertRaises(ValueError):
                fit.calibrated(*args)

    def test_guides_cover_all_shapes_without_changing_crowns(self):
        outside = cq.Solid.makeBox(20, 20, 4, (-10, -10, -1.44))
        stack = fit.Stack()
        for role in ("up", "undo", "action", "reset", "menu"):
            with self.subTest(role=role):
                part = fit.cap(role, stack)
                old = fit.buttons.cap(role).val()
                self.assertTrue(part.isValid())
                self.assertEqual(len(part.Solids()), 1)
                for a, b in ((old, part), (part, old)):
                    self.assertLess(a.cut(b).intersect(outside).Volume(), fit.TOL)
                offset = fit.movement(role) + fit.XY
                self.assertGreater(fit.POST_R, offset)
                self.assertLess(fit.POST_R + offset, 1)
                fit.check_guide(role, part, 0, 0, fit.coupon_face(role), stack)

    def test_calibrated_flange_and_tip_change_actual_geometry(self):
        face = fit.coupon_face()
        for height, press in ((1.40, .45), (1.70, .15)):
            with self.subTest(height=height, press=press):
                stack = fit.Stack(height, press)
                part = fit.cap("up", stack)
                self.assertAlmostEqual(-part.BoundingBox().zmin,
                                       fit.P.PCB_FRONT_Z - height - fit.FREE, places=5)
                fit.check_guide("up", part, 0, 0, face, stack)


if __name__ == "__main__":
    unittest.main()
