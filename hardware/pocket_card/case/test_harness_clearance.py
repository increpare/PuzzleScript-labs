"""Small analytic fixtures for the placed harness screening tool."""
from pathlib import Path
from contextlib import redirect_stdout
from io import StringIO
import tempfile
import unittest

import cadquery as cq
import numpy as np

from tools.check_harness_clearance import (
    Surface, Wire, check, load_wires, plug_intersection, wire_pair, wire_surface,
)


def block(p=(0, 0, 0), size=(1, 1, 1)):
    return Surface.from_shape(cq.Solid.makeBox(*size, p))


class HarnessClearanceTest(unittest.TestCase):
    def test_strict_wires(self):
        with tempfile.TemporaryDirectory() as folder:
            data = Path(folder) / 'paths.json'
            data.write_text('{"J1.1":{"radius":0.4,"points":[[2,2,2],[2,2.1,2]]}}')
            with self.assertRaises(ValueError):
                load_wires(data, partial=False)
            self.assertIn('J1.1', load_wires(data, partial=True))
        with self.assertRaises(ValueError):
            Wire([[0, 0, 0], [1, 1, 1]], .4)

    def test_module_registration(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'module.npz'
            np.savez(path, xyz=[[0, 10, -5], [1, 10, -5], [0, 11, -5]], f=[[0, 1, 2]])
            module = Surface.from_module(path)
            np.testing.assert_allclose(module.xyz[0], [0, 83, -4.98518])

    def test_segments_can_cross_between_clear_samples(self):
        wire = Wire([[0, 0, 0], [.10, 0, 0]], .01)
        other = Wire([[.05, -.05, 0], [.05, .05, 0]], .01)
        self.assertAlmostEqual(wire_pair(wire, other)[0], -.02)
        obstacle = block((.045, -.2, -.2), (.01, .4, .4))
        self.assertLess(wire_surface(wire, obstacle)[0], 0.)

    def test_wire_interior_and_extents(self):
        shape = block()
        inside = Wire([[.5, .5, .5], [.5, .5, .6]], .1)
        self.assertLess(wire_surface(inside, shape)[0], 0.)
        outside = Wire([[.5, .5, 1.5], [.5, .5, 1.6]], .1)
        self.assertAlmostEqual(wire_surface(outside, shape)[0], .4)

    def test_attachment_is_local_and_bidirectional(self):
        shape = block()
        path = [[.4, .4, x] for x in (1, 1.09, 1.18, 1.27, 1.36)]
        for direction in (path, path[::-1]):
            self.assertGreater(wire_surface(Wire(direction, .1), shape, own=True)[0], 0.)
        self.assertLess(wire_surface(Wire(path + path[-2::-1], .1), shape, own=True)[0], 0.)

    def test_payload_exemption_only_applies_to_the_correct_terminal(self):
        lead = Wire([[.5, .5, z] for z in np.linspace(1., 1.8, 11)], .1)
        cell = block()
        speaker = block((0., 0., 1.8))
        with redirect_stdout(StringIO()):
            self.assertTrue(check({'J3.1': lead}, {'cell': cell}, {}))
            self.assertTrue(check({'SP.1': lead}, {'speaker': speaker}, {}))
            self.assertFalse(check({'SP.1': lead}, {'cell': cell}, {}))
            self.assertFalse(check({'J3.1': lead}, {'speaker': speaker}, {}))
            self.assertFalse(check({}, {'cell': cell}, {'J3': block((.5, .5, .5))}))

    def test_flush_seat_allowed_but_interpenetration_fails(self):
        plug = block()
        self.assertIsNone(plug_intersection(plug, block((.1, 1, .1))))
        self.assertIsNotNone(plug_intersection(plug, block((.1, .999, .1))))
        self.assertIsNotNone(plug_intersection(plug, block((-.5, -.5, -.5), (2, 2, 2))))
        # Neither object has a vertex inside its counterpart.
        self.assertIsNotNone(plug_intersection(plug, block((-1, .4, -1), (3, .2, 3))))
