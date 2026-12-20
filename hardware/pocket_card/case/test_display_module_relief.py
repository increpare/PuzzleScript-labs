"""Revised tray clearances in layout millimetres, including the USB mouth."""
import unittest

import cadquery as cq

import params as P
import shell_back as back
import side_arc


class DisplayModuleReliefTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tray = back.lid(revised_interior=True).cut(back.usb_opening()).val()

    def test_unplugged_uart_housing_and_upper_roll(self):
        # Conservative YZ hull of the placed es3c28p_3d P2 housing. Include
        # the bevel at the mouth, which controls fit against the upper roll.
        # Sweep local placement ±0.30 in both axes, including the rear depth
        # of the original Blender module before seating on the screw lands.
        d = 0.30
        profile = [(3.01 - d, -7.50), (3.01 - d, -10.535),
                   (4.10 - d, -10.93), (7.23 + d, -10.93), (7.23 + d, -7.50)]
        uart = (cq.Workplane("YZ", origin=(33.60 - d, 0, 0))
                .polyline(profile).close().extrude(6.78 + 2 * d).val())
        self.assertGreater(self.tray.distance(uart), 0.15)
        outside = side_arc._envelope().Shells()[0]
        self.assertGreater(back.upper_socket_relief().val().distance(outside), 1.22)

    def test_usb_receptacle_and_plug(self):
        # Receptacle metal starts at X 1.636, spans Y 23.039..31.980
        # and has R1.40 lower corners. Cover X movement of 0.10 towards
        # the wall and Y movement of 0.30 either way at the same time.
        usb = (cq.Workplane("XY").box(4.0, 8.96 + 0.60, 3.28, centered=False)
               .edges("|X and <Z").fillet(1.39)
               .translate((1.53, 23.03 - 0.30, -10.77)).val())
        self.assertGreater(self.tray.distance(usb), 0.02)
        outside = side_arc._envelope().Shells()[0]
        rim = back.usb_receptacle_relief().val().distance(outside)
        self.assertGreaterEqual(rim, 0.80 - 1e-5)
        # The exposed plug shell travels through the original aperture.
        plug = (cq.Workplane("XY")
                .box(P.USB_PLUG_L, P.USB_PLUG_W + 0.60, P.USB_PLUG_H + 0.60)
                .translate((P.MOD_X - P.USB_PLUG_L / 2, P.USB_Y,
                            (P.USB_REC_Z0 + P.USB_REC_Z1) / 2)).val())
        self.assertGreater(self.tray.distance(plug), 0.20)

    def test_display_corner_play_and_local_lip_thickness(self):
        # A board can move by (3.2 - 3.0) / 2 on its posts. Expand the
        # outline radially so the sweep covers oblique translations too.
        swept = back.display_board_space(0.10, 0.0).val()
        self.assertGreaterEqual(self.tray.distance(swept), 0.05 - 1e-5)
        # The lip mating face is a straight prism through the split.
        # Extend the measuring surface past the board at both ends.
        outer = side_arc.section_prism(P.WALL - P.LAP_T, back.LID_Z1,
                                       back.LID_Z1 - 1, 0).val().Shells()[0]
        relief = back.display_board_space(0.15, 0.15).val()
        self.assertGreaterEqual(relief.distance(outer), 0.50 - 1e-5)
