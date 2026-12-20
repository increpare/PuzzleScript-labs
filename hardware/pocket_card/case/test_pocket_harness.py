"""Regression tests for the physical Rev D harness, in millimetres."""

import unittest
from itertools import combinations
from unittest.mock import patch

import numpy as np

import params as P
import shell_back as back
from tools import pocket_harness as harness
from tools.check_harness_clearance import LEADS, PLUGS


class PocketHarnessTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.routes = harness.routes()
        cls.parts = harness.solids(cls.routes)

    def test_connections_match_all_fitted_pins_and_pitch(self):
        self.assertEqual(set(self.routes), LEADS)
        self.assertEqual(tuple(harness.plugs()), PLUGS)
        harness.check_contacts(self.routes)
        for name, route in self.routes.items():
            samples = route.sample()
            lengths = np.linalg.norm(np.diff(samples, axis=0), axis=1)
            with self.subTest(wire=name):
                self.assertLessEqual(max(lengths), 0.100001)
                self.assertLess(abs(lengths.sum() - route.length), 0.01)
                self.assertGreater(route.minimum, route.r)
                self.assertAlmostEqual(
                    self.parts[name].Volume(),
                    np.pi * route.r**2 * route.length,
                    places=4,
                )

    def test_rev_c_header_directions_would_miss_contacts(self):
        for ref in ("J2", "J4"):
            with self.subTest(ref=ref), patch.dict(P.CONN_ANGLES, {ref: 0.0}):
                with self.assertRaisesRegex(ValueError, ref):
                    harness.check_contacts(self.routes)

    def test_old_rail_blocks_every_p4_return(self):
        def rail():
            return back.to_model_space(back.pcb_support_rib()).val()

        current = rail()
        with patch.object(P, "PCB_RIB_Y0", 53.0), patch.object(P, "PCB_RIB_Y1", 54.4):
            old = rail()
        self.assertAlmostEqual(P.PCB_RIB_Y1, P.BATT_Y - P.BATT_CLEAR)
        self.assertAlmostEqual(P.PCB_RIB_Y0 - (P.MOD_Y + P.MOD_H), 4.5)
        for i in range(1, 5):
            wire = self.parts[f"J1.{i}"]
            with self.subTest(pin=i):
                self.assertGreater(wire.intersect(old).Volume(), 0.1)
                self.assertGreater(wire.distance(current), 1.0)

    def test_swept_wires_do_not_intersect(self):
        for a, b in combinations(self.parts, 2):
            with self.subTest(a=a, b=b):
                self.assertGreater(self.parts[a].distance(self.parts[b]), 0.15)

    def test_terminations_are_flush(self):
        payload = harness.payload()
        plugs = harness.plugs()
        for name, lead in self.parts.items():
            ref = name.split(".")[0]
            start = payload["Speaker"] if ref == "SP" else plugs[ref]
            end = payload["Inert_cell"] if ref == "J3" else plugs[harness.MATES[ref]]
            with self.subTest(lead=name):
                for terminal in (start, end):
                    self.assertLess(lead.distance(terminal), 1e-5)
                    self.assertLess(lead.intersect(terminal).Volume(), 1e-6)


if __name__ == "__main__":
    unittest.main()
