# PuzzleScript Pocket controller · Rev D

**Disconnected fit study only.** Use the [matching case study](../case/CASE_STUDY.md)
and an inert pack. Hold fabrication, battery connection and charging. The
[power and control design](REV_B.md) and its open qualification checks
carry forward. [Rev C](REV_C.md) records the first, partial cable model.

**Current enclosure.** Use the [seated controller study](../case/CASE_STUDY.md#current-93-mm-study-with-a-seated-controller)
for the 93 mm raised-grip case. It retains this board, adds internal guides
and uses a 50 × 34 × 5 mm inert envelope. The JP3 fit trial routes both
speaker leads together. Verify the real module and leads before ordering.
The 50 × 30 mm dimensions below apply to the earlier continuous rail.

**Fit history.** A controller-to-front check found that Q1 overlaps the
H1 nut chute in the archived 93 mm study. The revised study generator
relieves this wall for both heights. See [battery and control fit](../case/CASE_STUDY.md#battery-and-control-fit)
before using any earlier CAD. The alternative 97 mm shell keeps the same
PCB. Its 1,000 mAh candidate needs a different lead assembly.

## What moved

The old rib crossed all four P4 returns. The new rail is 1.4 mm thick
at Y 57–58.4, 4 mm closer to the sliders. It still supports Up and closes
the top of the pack fence. This requires a **50 × 30 × 5 mm maximum dummy**
including its wrapper. The previous 50 × 34 mm envelope occupies the new
cable bay. No replacement cell has been selected. The Action support
is Ø4.2 mm at (80.50, 55.35). The study rear has local relief for P3 at
H1 and for the UART housing, USB socket and display edges. Exterior
contours and the white controls are unchanged.

J4 previously faced P3, and its leads could not leave the plug in the
space available. J4 now exits right. The two wires loop back above it
and pass inside the display mounting screw. J2 faces the sliders. Its
single interrupt lead passes over the I²C bundle on its way to P3.
The [board](pocket_card_controller.kicad_pcb), [schematic](pocket_card_controller.kicad_sch)
and [mechanical contract](mechanical_contract.json) agree. Only J2 and
J4 changed footprint placement. The pin assignments and 36 schematic
nets, including isolated contacts, are unchanged. KiCad ERC, DRC, parity
and Peter's additional clearance check all passed. There are no waivers.

The north edge of J4’s courtyard is now 2.37 mm from the controller
edge. The old 3.00 mm approach rule still applies to north-facing plugs.
For this side-entry orientation the case check requires 1.50 mm from
the P3 projection including 0.30 mm of drift. The model gives 1.768 mm.

## Trace the cables

Read coordinates in mm from the front with the screen above the controls,
Y increasing towards the sliders. The connectors are on the reverse face.
The rear view in the wiring viewer reverses left and right.

| Ref | Anchor X, Y | Angle | Intended destination and continuity |
|---|---|---:|---|
| J1 | 64.05, 65.20 | −90° | P4 pins 1–4 in order · 3V3, GND, SCL (GPIO15), SDA (GPIO16) |
| J2 | 78.20, 65.64 | 180° | P3 pin 1 only · INT (GPIO2). Leave 2–4 empty |
| J3 | 64.55, 73.75 | 151° | Pack lead · 1 BAT_P, 2 GND. Use inert leads for fit |
| J4 | 71.85, 58.85 | −90° | JP1 · 1 BAT_SW to BAT+, 2 GND to GND |
| SP | Assumed terminal tabs | — | Two speaker terminals to JP3. Tab numbers are geometric labels. Verify the pair on the sample |

Use the [module schematic](https://www.lcdwiki.com/res/ES3C28P/2.8inch_ESP32-S3_Display_Schematic.pdf)
and [JST GH drawing](https://www.jst.com/wp-content/uploads/2025/06/eGH.pdf)
with a physical module and its matching cables. The display model locates
the sockets but cannot establish plug family, contact orientation, latch,
wire exit or actual polarity. In particular P3 and P4 have the same pitch
and pin count. The module-side contact order in CAD is provisional.
Leave the P2 UART socket unconnected.

The model assumes 1.30 mm exposed plug projection at P4, P3 and JP1.
At JP3 it assumes a 5.70 mm stack above the module PCB. The four bus
leads turn through 180° at a 1.55 mm radius by P4. The speaker leads
turn immediately at JP3 with only a 0.52 mm centreline radius. Verify
that a preformed exit can do this without stressing the crimps. The
dummy leads have only 4.19 and 2.86 mm exposed. Their entry positions
and lack of service slack are especially sensitive to the real pack.
The model lists free lengths in Wire-study.csv. Allow for terminations,
exit stiffness and slack before specifying any wires.

| Rev D nominal check | Minimum gap |
|---|---:|
| Loose controller plug insertion to another header | 0.350 mm |
| Loose controller plug insertion to another seated plug | 2.497 mm |
| I²C to interrupt wire, solid sweeps | 0.155 mm |
| Interrupt lead to rear, sampled | 0.123 mm |
| Speaker leads to front, sampled | 0.120 mm |
| P3 plug to recessed H1 support | 0.393 mm |
| P3 with its box expanded by 0.30 mm on each face | 0.031 mm |
| Expanded dummy at the fence limit, finished rear | 0.010 mm |

These are separate checks. No full manufacturing tolerance stack, cable
elasticity or lid-closing force is modelled. With USB and power disconnected,
check pin numbers and continuity on the loose harness. Fit the leads while
both boards are accessible. Check that the contacts latch and release and
that the rear can be fitted and removed without force or trapped wires.
Verify support under the direction cluster, H1 clamping and Menu cap reach
and retention. Continue the [power review](REV_B.md#power-and-charging)
before using a real pack. The [case instructions](../case/CASE_STUDY.md#files-and-rebuild)
include the full CAD checks.

## Player

The [power and timing notes](../../../firmware/pocket_card/POWER.md)
cover the subsequent event-driven player, `realtime` and `again` turns,
backlight options and current budget.

[Game input and completion](../../../firmware/pocket_card/main/pocket_gameplay.hpp)
now handle two states the previous player missed. Menu blocks movement
and Action. Undo and Restart remain available. A direction held through
the overlay needs a fresh press after closing. Finishing the last level
shows **GAME COMPLETE** and **ACTION TO PLAY AGAIN**. Action reloads
level one after the completion frame has been drawn. A press queued in
the winning input batch cannot dismiss it.

The [host replay](../electronics_pipeline/tests/player_host.cpp) solves
the two-level game twice, checks the completion frame and tests replay,
messages, held keys and Menu. Both ESP32-S3 targets built under ESP-IDF
5.4.4 in isolation. The checkout still pins 5.5.4. No device was flashed.
Check real button feel, the display, speaker and bus on hardware separately.
Keep this firmware off the August controller.

From the repository root, with KiCad on PATH, run the following.

```sh
make pocket_card_electronics_tests PYTHON=python3
make pocket_card_kicad PYTHON=python3
python3 -B -m hardware.pocket_card.electronics_pipeline.exports --check-current
node hardware/pocket_card/test_pin_contract.js
```
