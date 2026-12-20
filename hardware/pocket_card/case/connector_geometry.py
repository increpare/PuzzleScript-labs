"""JST GH controller-side envelopes in the coordinate system of the case."""
from dataclasses import dataclass
import math

import cadquery as cq

import params as P


H = P.BODY_H
PCB_BACK = -P.PCB_FRONT_Z - P.PCB_T
WIRE_Z = -8.30
WIRE_R = 0.50
CELL_EDGE = P.BATT_X + P.CELL_W + P.BATT_CLEAR
MODULE_EDGE = P.MOD_Y + P.MOD_H
TOL = 1e-6
# GH side entry. See JST eGH.pdf pages 2 and 3. Use the actual library
# mouth datum and the nominal assembled depth, measured from the housing.
MOUTH = 2.475
EXIT = 7.15 - 1.60
HOUSING_H = 4.35
PLUG_DEPTH = 5.70


def box(x, y, w, h, z, depth):
    """Plan coordinates from the front, then convert to the assembly axes."""
    return cq.Solid.makeBox(w, h, depth, (x, H - y - h, z))


def point(x, y, z=WIRE_Z):
    return cq.Vector(x, H - y, z)


@dataclass(frozen=True)
class Header:
    x: float
    y: float
    angle: float
    pins: int

    def place(self, shape):
        return shape.rotate((0, 0, 0), (0, 0, 1), self.angle).translate(
            (self.x, H - self.y, 0)
        )

    def envelope(self, width, lo, hi):
        local = cq.Solid.makeBox(
            width, hi - lo, HOUSING_H, (-width / 2, lo, PCB_BACK - HOUSING_H)
        )
        return self.place(local)

    def body(self):
        # Conservative header block plus contact tails to full height.
        return cq.Compound.makeCompound([
            self.envelope(1.25 * self.pins + 3.25, -1.60, MOUTH),
            self.envelope(1.25 * (self.pins - 1) + 0.60, -2.50, -1.60),
        ])

    def plug(self, insertion=False):
        end = MOUTH + PLUG_DEPTH if insertion else EXIT
        return self.envelope(1.25 * self.pins + 1.25, MOUTH, end)

    def wire_start(self, pin):
        offset = 1.25 * (pin - (self.pins + 1) / 2)
        a = math.radians(self.angle)
        return point(
            self.x + offset * math.cos(a) - EXIT * math.sin(a),
            self.y - offset * math.sin(a) - EXIT * math.cos(a),
        )


def headers():
    return {
        ref: Header(*position, P.CONN_ANGLES[ref], pins)
        for ref, position, pins in (
            ("J1", P.CONN_I2C, 4), ("J2", P.CONN_EXP, 4),
            ("J3", P.CONN_BAT_IN, 2), ("J4", P.CONN_BAT_OUT, 2),
        )
    }
