# PuzzleScript Pocket controller · Rev C

**Historical study. [Rev D](REV_D.md) supersedes this layout, cable geometry and firmware.**

J1's wires now pass beside the upper screw instead of running into it. Turning
J1 alone blocked the battery plug. Moving J3 as well gives that plug a clear
approach and puts the leads through the right-hand fence. The case exterior,
switch positions, component list and electrical connections are unchanged.
Use the [revised case study](../case/CASE_STUDY.md) for the front, rear and
two white sliders. The standard order pack still has the earlier interior.

[KiCad project](pocket_card_controller.kicad_pro) ·
[Schematic](../case/out/pcb/pocket_card_controller.pdf) ·
[Controller STEP](../case/out/pcb/pocket_card_controller.step) ·
[Validation](../case/out/pcb/validation.json) ·
[Earlier electrical review](REV_B.md)

## Wiring and placement

Read these anchors from the controls side in KiCad, with the display above
and Y increasing downwards. All four headers are on the back. Left and right
reverse when looking at the connector side. Use the actual pad numbers.

| Ref | X, Y (mm) | Angle | Plug exits toward | Intended contacts in order |
|---|---|---:|---|---|
| J1 | 64.05, 65.20 | −90° | Right | P4 · 1 +3V3, 2 GND, 3 SCL (IO15), 4 SDA (IO16) |
| J2 | 78.20, 65.64 | 0° | Display | P3 · 1 INT (IO2), 2–4 open |
| J3 | 64.55, 73.75 | 151° | Lower left | Pack · 1 BAT_P positive, 2 GND |
| J4 | 71.85, 59.20 | 0° | Display | JP1 · 1 BAT_SW positive, 2 GND |

Use the [module drawing](https://www.lcdwiki.com/res/ES3C28P/2.8inch_ESP32-S3_Display_Schematic.pdf)
to verify the actual module revision, socket family, key and numbering.
Label both ends before assembly. P3 and P4 can be confused. JP3 is for
the speaker. Leave the UART power connection out of the harness.

For the first fit, disconnect USB and use a pack dummy with inert leads.
Mate the controller plugs on a loose board. Start with J2 and J4, then J3,
then lay J1's four wires over J2/J4 towards the display. Lower the board into
the tray and inspect both sides of the cable slot before closing it. Confirm
that each latch fully seats and releases, nothing pulls on the crimps, and
no screw, post or edge pinches insulation. Check disconnected continuity
end to end. The model tests each plug stroke against the other headers and
seated housings. Loose wires and fingers can still obstruct that motion.

### What fits in CAD

The [JST GH drawing, pp. 1–3](https://www.jst.com/wp-content/uploads/2025/06/eGH.pdf)
gives the wire range and side-entry dimensions. The study uses 1.00 mm wire
OD, 5.70 mm plug length and 7.15 mm nominal mated depth. The actual placed
board STEP confirms all four openings. The local model includes nine wire
sweeps, ending at the display PCB edge and the rightmost possible cell edge.

| Check | Smallest nominal separation |
|---|---:|
| Plug approach to another header, J2/J4 | 0.350 mm |
| Plug approach to another seated plug | 1.539 mm |
| Wire to wire | 0.250 mm |
| Wire to another connector body or plug | 0.750 mm |
| Wires to H1 / H2 screw lands | 2.804 / 0.539 mm |
| Wires to Action support | 0.575 mm |
| J3 positive lead to fence | 1.239 mm |

The 10 mm slot moved 1.50 mm down to Y 72.50–82.50. The old fence intercepted
0.148 mm³ of the J3 positive lead. The revised shell, placed board, pack,
speaker and display board show zero overlap with the modelled harness.
These are nominal dimensions. J1 starts turning after only 0.30 mm, with
a 1.70 mm out-of-plane radius and a minimum 1.375 mm planar radius.
J3 uses 1.50 and 2.75 mm radii. These bends and the wire exit heights are
assumptions to prove with real leads. The far-end crimps, strain relief,
service access and manufacturing tolerances remain open.

## Player and bench

- The player samples the MCP23017 on its own task every 5 ms at the configured
  1 kHz tick. Each key needs three successive samples. A short press can
  still fall below that threshold. Holding Up and tapping Action preserves
  both inputs without adding an Up press.
- Only the last accepted direction repeats. Up to 32 real presses wait for
  the player. A slow frame can receive at most one automatic repeat and only
  while the direction remains held and no real presses are queued. Overflow
  drops the stale batch together and reports the count.
- Restart requires 650 ms after confirmation. A raw release, failed read or
  gap over 20 ms interrupts holds. Read failures also clear pending input
  and mute the amplifier. Three valid open samples re-enable it.
- The [expander driver](../../../firmware/pocket_card/main/mcp23017.cpp)
  restores the register bank and input polarity, checks IOCON and reads A/B
  in one sequential transfer. See the [MCP23017 data sheet](https://ww1.microchip.com/downloads/aemDocuments/documents/APID/ProductDocuments/DataSheets/MCP23017-MCP23S17-16-Bit-IO-Expander-with-Serial-Interface-DS20001952.pdf).
  Action remains GPB1. **Keep this firmware off the August controller**
  because it configures both bit-7 pins as outputs.
- Display writes use a 16-row DMA buffer. Each strip completes before reuse.
  A failed or timed-out transfer stops presentation. Verify colours and
  frame timing on the panel.
- The [PowerShell bench helper](../../../scripts/pocket_card_mcp_bench.ps1)
  uses a separate build directory, configuration and lock file, and checks
  the selected app. Use `-BuildOnly` for a compile without flashing.

## Checks and next trial

KiCad 10.0.4 passed ERC, DRC, schematic parity and the case contract.
A second DRC using Peter's supplied rules was clean. All 31 fitted parts
match the placement files. Confirm the assembler's bottom-side preview,
especially J3 at 151°, and panel handling before release. Leave D1, R16,
R2 and R3 unpopulated. Both battery runs still use 0.60 mm copper.
The [power and charging checks](REV_B.md#power-and-charging) remain open.

Both ESP32-S3 modes built in isolation under ESP-IDF 5.4.4. The repository
lock records 5.5.4. Host tests exercised presses during a 95 ms render pause,
chords, repeat backlog, Restart, mute, a bus fault and recovery. No hardware
was flashed. On a qualified bench setup check boot mute, I²C edges, taps,
holds, repeat cadence, display colours and recovery on the actual module.
The existing Menu cap still needs its separate reach and retention trial.

From the repository root with KiCad on PATH, run the following checks, then
follow the [case rebuild](../case/CASE_STUDY.md#files-and-rebuild) for the
lead study and placed STEP checks.

```sh
make pocket_card_electronics_tests PYTHON=python3
make pocket_card_kicad PYTHON=python3
python3 -B -m hardware.pocket_card.electronics_pipeline.exports --check-current
node hardware/pocket_card/test_pin_contract.js
```
