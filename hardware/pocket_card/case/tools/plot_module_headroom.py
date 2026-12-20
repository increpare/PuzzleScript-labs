"""Headroom between the seated display PCB and the revised study tray.

The map samples vertical gaps at socket centres. Use the module fit and
harness checks for housing edges, plug envelopes and wire bends.

Run:  .venv/bin/python tools/plot_module_headroom.py
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import params as P            # noqa: E402
import shell_back             # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "out", "module_headroom.png")

REAR = -(P.MODULE_Z + P.MOD_FRONT_STACK)      # -7.50, module PCB rear plane

# Centres of the housing bounds in the placed es3c28p_3d mesh. Layout Y
# increases from the top of the case towards the slides. Side-entry
# housings extend 3.40 mm behind the board. JP3 is vertical and needs
# additional height for its mate and the first part of the speaker leads.
SIDE_HEIGHT = 3.40
SPEAKER_HEIGHT = P.DISPLAY_PLUG_MATED_H + P.DISPLAY_PLUG_CABLE
CONNECTORS = [
    ("JP1 power", 25.19738, 7.67012, SIDE_HEIGHT),
    ("P2 UART", 36.99025, 5.11763, SIDE_HEIGHT),
    ("JP3 speaker", P.DISPLAY_PLUG_X, P.DISPLAY_PLUG_Y, SPEAKER_HEIGHT),
    ("P4 I²C", 51.91782, 49.90113, SIDE_HEIGHT),
    ("P3 interrupt", 69.76785, 49.90113, SIDE_HEIGHT),
]


def headroom(nx=180, ny=110):
    """Depth from the module's rear plane to the first thing below it."""
    from OCP.gp import gp_Dir, gp_Lin, gp_Pnt
    from OCP.IntCurvesFace import IntCurvesFace_ShapeIntersector

    back = shell_back.to_model_space(shell_back.build_back(revised_interior=True))
    isec = IntCurvesFace_ShapeIntersector()
    isec.Load(back.val().wrapped, 1e-6)

    # Include the exact centres rather than the next grid point on a slope.
    xs = np.unique(np.r_[np.linspace(P.MOD_X, P.MOD_X + P.MOD_W, nx),
                         [c[1] for c in CONNECTORS]])
    ys = np.unique(np.r_[np.linspace(P.MOD_Y, P.MOD_Y + P.MOD_H, ny),
                         [c[2] for c in CONNECTORS]])
    room = np.full((len(ys), len(xs)), np.nan)
    for j, y in enumerate(ys):
        for i, x in enumerate(xs):
            isec.Perform(gp_Lin(gp_Pnt(float(x), float(y), REAR),
                                gp_Dir(0.0, 0.0, -1.0)), 0.0, 20.0)
            if isec.IsDone() and isec.NbPnt() > 0:
                top = max(isec.Pnt(k).Z() for k in range(1, isec.NbPnt() + 1))
                room[j, i] = REAR - top
    return xs, ys, room


def main():
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    xs, ys, room = headroom()

    fig, ax = plt.subplots(figsize=(11.5, 7.4))
    im = ax.pcolormesh(xs, ys, room, cmap="RdYlGn", vmin=0.0, vmax=7.0,
                       shading="gouraud")
    cs = ax.contour(xs, ys, room, levels=[SIDE_HEIGHT, SPEAKER_HEIGHT],
                    colors=["#7c2d12", "#000"],
                    linewidths=[1.0, 1.6])
    ax.clabel(cs, fmt={SIDE_HEIGHT: f"{SIDE_HEIGHT:.2f} side socket",
                       SPEAKER_HEIGHT: f"{SPEAKER_HEIGHT:.2f} JP3 with leads"}, fontsize=7)
    fig.colorbar(im, ax=ax, shrink=0.8, label="headroom below the module PCB (mm)")

    for name, x, y, h in CONNECTORS:
        i = int(np.clip(np.searchsorted(xs, x), 0, len(xs) - 1))
        j = int(np.clip(np.searchsorted(ys, y), 0, len(ys) - 1))
        r = room[j, i]
        short = h - r
        ok = short <= 0
        ax.plot(x, y, "o", ms=8, mfc="none", mew=1.8,
                mec="#065f46" if ok else "#7f1d1d")
        ax.annotate(f"{name}\n{r:.2f} have / {h:.2f} need"
                    + ("" if ok else f"\nshort {short:.2f}"),
                    xy=(x, y), xytext=(x, y + (12 if y < 25 else -14)),
                    ha="center", fontsize=7.5,
                    color="#065f46" if ok else "#7f1d1d",
                    arrowprops=dict(arrowstyle="->", lw=0.9,
                                    color="#065f46" if ok else "#7f1d1d"))

    ax.set_xlim(xs[0], xs[-1])
    ax.set_ylim(ys[-1], ys[0])
    ax.set_aspect("equal")
    ax.set_xlabel("x (mm)", fontsize=9)
    ax.set_ylabel("y (mm)", fontsize=9)
    ax.set_title("Display module headroom in the revised tray\n"
                 f"Vertical gaps at socket centres, PCB rear at Z = {REAR:.2f} mm",
                 fontsize=11)
    fig.tight_layout()
    fig.savefig(OUT, dpi=160)
    print(f"wrote {OUT}")

    finite = room[np.isfinite(room)]
    print(f"headroom over the module footprint: {finite.min():.2f} .. "
          f"{finite.max():.2f} mm  (plateau value "
          f"{REAR - shell_back.FLOOR_Z:.2f})")
    for name, x, y, h in CONNECTORS:
        i = int(np.clip(np.searchsorted(xs, x), 0, len(xs) - 1))
        j = int(np.clip(np.searchsorted(ys, y), 0, len(ys) - 1))
        print(f"   {name:8s} at ({x:5.2f}, {y:4.1f})  have {room[j, i]:.2f}  "
              f"need {h:.2f}  -> short {h - room[j, i]:+.2f}")


if __name__ == "__main__":
    main()
