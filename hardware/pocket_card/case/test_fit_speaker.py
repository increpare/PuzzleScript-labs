"""JP3 fit checks. The measured display mesh is exercised at assembly time."""
import unittest

import numpy as np

from tools import fit_speaker as sp
from tools import pocket_harness as h


class SpeakerFitTest(unittest.TestCase):
    def test_stack_limit_includes_the_bend(self):
        sp.check_height(sp.exit_height(5.75, .50, .50))
        for height in (sp.exit_height(5.75, .68, .52),
                       sp.exit_height(5.75, .50, .50, straight=.05), 7.30,
                       float("nan")):
            with self.subTest(height=height), self.assertRaises(ValueError):
                sp.check_height(height)
        with self.assertRaises(ValueError):
            sp.exit_height(5.75, .50, .25)

    def test_drift_applies_in_both_axes(self):
        bounds = sp.keepout(7.50).BoundingBox()
        self.assertAlmostEqual(bounds.xlen, 7.65 + 2 * .30)
        self.assertAlmostEqual(bounds.ylen, 3.70 + 2 * .30)
        self.assertAlmostEqual(bounds.zmin, -14.00)
        self.assertAlmostEqual(bounds.zmax, -7.50)

    def test_paired_exits_and_independent_reference_harness(self):
        original = h.routes()
        routes = sp.routes(original)
        h.check_contacts(original)
        with self.assertRaisesRegex(ValueError, "SP.1"):
            h.check_contacts(routes)
        plug = h.plugs(jp3_mated=sp.MATED)["JP3"]
        self.assertAlmostEqual(plug.BoundingBox().zmin, -13.25)
        self.assertAlmostEqual(h.plugs()["JP3"].BoundingBox().zmin, -13.20)
        for name, old in original.items():
            if not name.startswith("SP."):
                self.assertIs(routes[name], old)
        pair = [routes[name] for name in ("SP.1", "SP.2")]
        for path in pair:
            start, end = path.pieces[-1][:2]
            np.testing.assert_allclose(end - start, [0, .50, -.50], atol=1e-6)
            self.assertAlmostEqual(path.r, .25)
            self.assertAlmostEqual(path.minimum, .50)
            lead = path.solid()
            self.assertLess(lead.distance(plug), 1e-5)
            self.assertLess(lead.intersect(plug).Volume(), 1e-6)
        self.assertGreater(pair[0].solid().distance(pair[1].solid()), .15)


if __name__ == "__main__":
    unittest.main()
