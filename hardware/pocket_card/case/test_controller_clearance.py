"""Regression checks against the exported Pocket controller and enclosure."""

import unittest
from unittest import mock
from pathlib import Path

import cadquery as cq

import checks
import params as P
import place_preview

ORDER = Path(__file__).parent / "out" / "order"


def read_step(file):
    return cq.importers.importStep(str(file)).val()


class ControllerClearanceTest(unittest.TestCase):
    def test_connector_pocket(self):
        with mock.patch.object(checks, "FAILURES", []):
            checks.check_connector_pocket()
            checks.check_pcb_mounts()
            self.assertEqual(checks.FAILURES, [])

    def test_north_facing_bus_hits_the_upper_screw(self):
        with mock.patch.object(checks, "FAILURES", []), \
                mock.patch.object(P, "CONN_I2C", (65.4, 65.8)), \
                mock.patch.dict(P.CONN_ANGLES, {"J1": 0.0}):
            checks.check_connector_pocket()
            self.assertIn("J1 wire departure vs rear support", checks.FAILURES)

    def test_moving_only_the_bus_blocks_cell_plug_insertion(self):
        with mock.patch.object(checks, "FAILURES", []), \
                mock.patch.object(P, "CONN_I2C", (64.2, 65.2)), \
                mock.patch.object(P, "CONN_BAT_IN", (63.6, 76.0)), \
                mock.patch.dict(P.CONN_ANGLES, {"J3": 0.0}):
            checks.check_connector_pocket()
            self.assertIn("J3 insertion vs J1", checks.FAILURES)

    def test_pack_leads_clear_the_revised_slot(self):
        import shell_back
        from tools.check_connector_routes import pack_wire

        # The generator builds in Y-down plan coordinates before reflecting
        # the tray into assembly space. The full plug clears both versions.
        def fence():
            return shell_back.battery_fence().val().mirror("XZ").translate((0, P.BODY_H, 0))

        pack_fence = fence()
        for pin in (1, 2):
            self.assertGreater(pack_wire(pin).distance(pack_fence), 0.0)
        with mock.patch.object(P, "CELL_LEAD_SLOT_Y", 76.0):
            self.assertGreater(pack_wire(1).intersect(fence()).Volume(), 0.10)

    def test_components_clear_shells_and_caps(self):
        place_preview._require_exports()
        board = place_preview.kicad_pcb_to_model_space(
            read_step(place_preview.PCB_DIR / "pocket_card_controller.step")
        )
        front = read_step(ORDER / "shell_front.step")
        back = read_step(ORDER / "shell_back.step")
        caps = read_step(ORDER / "caps_placed.step").translate((0, 0, -P.HARD_STOP_AT))
        fasteners = read_step(ORDER / "fasteners_placed.step")
        # KiCad exports a solid per component, including the four DNP options.
        solids = list(board.Solids())
        solids.remove(max(solids, key=lambda solid: solid.Volume()))
        self.assertEqual(len(solids), 35)
        headers = 0
        for part in solids:
            bounds = part.BoundingBox()
            rear = bounds.zmax < -P.PCB_FRONT_Z - P.PCB_T / 2
            with self.subTest(x=round(bounds.center.x, 3), y=round(P.BODY_H - bounds.center.y, 3)):
                if rear:
                    headers += 1
                    self.assertGreater(part.distance(back), 0.0)
                else:
                    self.assertLess(part.intersect(front).Volume(), 1e-5)
                    # The moving bosses intentionally depress the tactile plungers.
                    # Check all other components through full cap travel.
                    is_tact = (abs(bounds.xlen - 6.4) < 0.01 and
                               abs(bounds.ylen - P.TACT_OUTLINE) < 0.01)
                    if not is_tact:
                        self.assertLess(part.intersect(caps).Volume(), 1e-5)
                self.assertLess(part.intersect(fasteners).Volume(), 1e-5)
        self.assertEqual(headers, 4)
