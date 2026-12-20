# PuzzleScript Pocket controller · Rev B

> **Historical layout.** Use [Rev C](REV_C.md) for J1/J3 placement,
> plugging the harness and current firmware behavior. The project, PDF,
> STEP and validation links below track the current board. The two
> KiCad renders show Rev B.

**19 December 2026 · Engineering review only. Hold fabrication and battery connection.**

The three decisions to review first are the electronic battery switch, the
polarity and fit of all four leads, and the change to Action on GPB1. The
[original audit](../../../docs/superpowers/reviews/2026-12-19-pocket-card-electrical-review.md)
records Peter's comments and the faults found in the August design. The
tables below use the same S01–S18 and PCB 1–13 numbers.

[Native KiCad project](pocket_card_controller.kicad_pro) ·
[Schematic PDF](../case/out/pcb/pocket_card_controller.pdf) ·
[Board STEP](../case/out/pcb/pocket_card_controller.step) ·
[Validation](../case/out/pcb/validation.json)

![Front of Rev B showing the controls, U1, power stage and probe pads](../../../docs/superpowers/reviews/2026-12-19-pocket-rev-b-front.png)

![Rear of Rev B with connector mouths facing the display, viewed from the connector side](../../../docs/superpowers/reviews/2026-12-19-pocket-rev-b-rear.png)

## Power and charging

I kept the existing slide, external case, and switch travel. This changes
the July requirement for a physical battery break. OFF now relies on two
MOSFETs, with a continuous ground and some leakage. **USB may still run the
module in OFF.** The module charger remains in place. SW9 controls whether
the cell can exchange current with it. Unplug the battery and USB for service.

- J3.1 → Q1 drain, Q1 and Q2 sources joined, Q2 drain → J4.1.
  The two [AO3401A P-channel devices](https://www.aosmd.com/pdfs/datasheet/AO3401A.pdf)
  have opposing body diodes. See also [TI's reverse-current blocking example](https://www.ti.com/tool/TIDA-00514).
- R6 (100 kΩ) pulls the gates to their common source for OFF. Closing
  SW9 pins 1–2 pulls the gates towards ground through R7 (1 kΩ). At a
  4.2 V source, steady slide current is about 42 µA (4.2 V / 101 kΩ).
  Check contact reliability at that low load and the gate transient at turn-on.
- This takes the charge and discharge path off the [0.3 A slide](https://www.littelfuse.com/assetdocs/littelfuse-ck-slide-pcm-series-datasheet?assetguid=d2f6a96c-7a9a-4c4e-a5aa-4fe3075dffe5).
  The **1 A path is a design target**. Using the [AO3401A data sheet, p. 2](https://www.aosmd.com/sites/default/files/res/datasheets/AO3401A.pdf#page=2)
  value of 85 mΩ per device at −2.5 V gate drive and 25 °C gives an
  illustrative 170 mV drop and 170 mW total for the pair at 1 A. This
  estimate excludes the wiring, connectors, copper and hot-device effects.
  Qualify voltage drop and heating
  across both FETs, interconnects, copper and vias at the lowest working
  gate drive, maximum load and temperature. Verify peak and fault ratings.
  The switch provides no cell protection, current regulation or charge termination.
- Review the [module schematic](https://www.lcdwiki.com/res/ES3C28P/2.8inch_ESP32-S3_Display_Schematic.pdf)
  and [module specification](https://www.lcdwiki.com/res/ES3C28P/ES3C28P_ES2N28P_Specification_V1.0.pdf#page=7)
  against the actual module revision, protected cell and charge limits.
  No current, leakage or thermal measurements have been taken.

## Harness and fit · S01, S02, S12, S18, PCB 9

All four headers are on B.Cu at 0°, facing the display. Coordinates below
are board editor anchors in mm with Y increasing downwards. Pin numbers
refer to the contacts, independent of the viewing side. The two MP tabs
are grounded mechanical anchors. Use pin 2 for the return on J1, J3 and J4.

| Ref | Former ref | Centre | Destination and intended continuity |
| --- | --- | --- | --- |
| J1 | J_I2C1 | 65.40, 65.80 | Module P4, 1 +3V3, 2 GND, 3 SCL / IO15, 4 SDA / IO16 |
| J2 | J_EXP1 | 78.20, 65.64 | Module P3, 1 INT / IO2. Controller 2–4 open |
| J3 | J_BAT_IN1 | 63.60, 76.00 | Protected single-cell lead, 1 BAT_P positive, 2 GND |
| J4 | J_BAT_OUT1 | 71.85, 59.20 | Module JP1, 1 BAT_SW positive to 1, 2 GND to 2 |

The BOM specifies JST [SM04B-GHS-TB(LF)(SN)](https://www.lcsc.com/product-detail/C189895.html)
and [SM02B-GHS-TB(LF)(SN)](https://www.lcsc.com/product-detail/C189893.html)
to match the lands and models. Check GHR-04V-S and GHR-02V-S housings,
terminals, wire gauge and module compatibility against the
[JST GH drawing, pp. 1–3](https://www.jst.com/wp-content/uploads/2025/06/eGH.pdf).
JST gives 1 A with AWG 26. Qualify purchased leads separately. Label P3 and
P4 at both ends. Swapping them could put a supply on a GPIO.

Native KiCad flipping puts the signal row at local Y +1.85 and the hold-downs
at −1.35. The mechanical check now verifies the pad sizes, numbers and
positions even when the schematic and PCB agree. Both former cell keepout
exceptions are gone. The internal rear support under Action moved from
(76, 60) to (79.9, 56). The exterior, outline, mounts, controls and U1 stayed put.

The seated-housing check uses the 7.15 mm dimension in the JST drawing.
**J4's courtyard clears the H1 screw land by only 0.02 mm.** This is a
layout boundary. The nominal J4 header solid clears the rear shell by
about 0.68 mm. J1 clears it by about 0.48 mm. The models omit flexible
wires, manufacturing variation and the motion needed to operate a latch.
Trial-fit every lead together, including insertion and removal, before
freezing the case. Check J1 by the fence and H1, J2 at the support, the
J3 lead slot, and J4 by H1 and the module.

## Inputs and firmware · S04, S06, S09–S11, S17, PCB 7

Use the [shared Rev B mapping](../../../firmware/pocket_card/main/controls_map.hpp)
for the bench app and the player. **Keep this firmware off the August board.**
That board can short GPA7 to ground through Action. Both bit-7 pins are
outputs and left open in Rev B, following [Microchip's guidance](https://support.microchip.com/s/article/GPA7---GPB7-Cannot-Be-Used-as-Inputs-In-MCP23017).

| Ref | Former ref | Function | U1 port | Fitted pull-up |
| --- | --- | --- | --- | --- |
| SW1 | SW_UP1 | Up | GPB0 | R1 |
| SW2 | SW_DOWN1 | Down | GPA0 | R8 |
| SW3 | SW_LEFT1 | Left | GPA3 | R9 |
| SW4 | SW_RIGHT1 | Right | GPA4 | R10 |
| SW5 | SW_ACTION1 | Action | GPB1 | R11 |
| SW6 | SW_UNDO1 | Undo | GPA5 | R12 |
| SW7 | SW_RESET1 | Restart game after 650 ms | GPA1 | R13 |
| SW8 | SW_MENU1 | Menu | GPA2 | R14 |
| SW9 | SW_PWR1 | Power, 1–2 closed for ON | Q1/Q2 gate control | R6 to common source |
| SW10 | SW_MUTE1 | Mute, 1–2 closed to mute | GPA6 | R15 |

The nine active-low inputs have individual 10 kΩ pull-ups to +3V3.
A0–A2 are grounded for 0x20. U1 RESET is tied high. Spare GPB2–6 use internal
pull-ups. On both slides pin 2 is ground and pin 3 is open. Verify physical
detents against the tip markings.

R4 (1 kΩ) limits contention between INTA and GPIO2. R5 (22 kΩ) pulls the
host end high because the software selects mirrored active-low, open-drain
interrupts. The [MCP23017 configuration](../../../firmware/pocket_card/main/mcp23017.cpp)
enables changes on A0–6 and B0–1. Both ports are polled and read to clear
interrupts. GPIO2 is configured as an input at app startup. Check reset and
boot levels on the actual module. INTB is available separately on TP7.

The player handles Mute as a persistent level. It disables the active-low
GPIO1 amplifier on a closed switch or a failed read and waits for three
open samples before enabling it. An unreadable input cancels repeat and
restart timing. The bench app keeps the amplifier disabled. This change
controls the amplifier and menu status. It adds no audio synthesis.

## Other schematic and layout decisions

| Peter's notes | Rev B disposition |
| --- | --- |
| S03, S13, S14, S16 | Redrew the functional groups on a 1.27 mm electrical grid with visible power wiring and two external supply flags at P4. Single battery path. |
| S05 | Kept H1 and H2 on the sheet for board parity. Both use 2.7 mm non-plated holes and are excluded from assembly. |
| S07, S08 | C1 is a fitted 100 nF X7R by U1 pins 9/10. Optional D1 and R16 (1 kΩ) indicate +3V3, including USB power. Leave both unpopulated. |
| S15 | R2 and R3 are unpopulated I²C options. The module drawing shows 4.7 kΩ pull-ups. Measure the assembled bus before fitting any more. |
| PCB 1–3 | Kept the case coordinates and H1 datum at (64.5, 56). Use Fit Board for a centred view. New parts respect mechanical clearances ahead of grid preferences. The Gerbers, drills and placements share one origin. |
| PCB 4–6, 8, 12 | Rerouted both layers. The two obsolete battery stubs and vias are gone. Ground pours use thermal reliefs. Minimum spacing and width are 0.2032 mm, edge clearance 0.5 mm. Signals use 0.23 mm, battery paths 0.60 mm. Inspect C1 return, switch spokes and copper junctions in the filled Gerbers. |
| PCB 10, 11, 13 | Replaced the old clipped legends with native front labels, mirrored rear pin and polarity marks and a small Pocket signature. Omitted the overlapping arrow artwork. |

## Validation record

- KiCad 10.0.4 reported **zero ERC or DRC errors, warnings, unconnected
  items or parity differences**. No warning waivers. 44 linked footprints,
  22 named nets. All 44 pad patterns were compared with their libraries.
- All 20 rear lands including MP tabs matched the bottom Gerber. The
  [31 fitted parts](../case/out/pcb/BOM_JLCPCB.csv) and [placements](../case/out/pcb/CPL.csv)
  agree with the board. The position export now preserves X on both sides.
  The two assembly CSVs use LF. Review actual assembler rotations before release.
- 279 electronics tests passed, including a host C++ test driven from KiCad
  pins for each of the eight buttons in both Mute positions. CAD tests check
  the two shells, screw hardware and pressed caps against all 35 component
  solids including the optional parts. The tactile plungers intentionally
  contact the cap bosses. Reference STEP geometry takes precedence over
  the Blender preview, whose template reported a missing HelveticaNeue-Bold.otf.
- Both ESP32-S3 player and expander bench images built in isolation with
  ESP-IDF 5.4.4. The repository lock records 5.5.4. Three empty build inputs
  were restored from `3aae41c94` (`idf_component.yml`, `probe_log.cpp` and
  `probe_log.hpp`). No device was flashed.

Run the electrical checks from the repository root with KiCad on PATH.

```sh
make pocket_card_electronics_tests
make pocket_card_kicad
python3 -B -m hardware.pocket_card.electronics_pipeline.exports --check-current
```

With the case dependencies available, run the focused fit checks in
`hardware/pocket_card/case` after refreshing board and enclosure exports.

```sh
python -m unittest test_controller_clearance test_rear_profile.PublishedRearShellArtifactsTest
```

## Remaining release checks

1. **Before ordering a prototype**, have Peter review the charging path,
   failure modes, protection, switch loading and current margin. Check the
   actual component drawings, assembler pin 1 and polarity previews, cable
   samples, case tolerances and artwork. Record approved part substitutions.
2. **Before applying power**, check the disconnected harness end to end,
   confirm cell polarity independently of wire colour, check rail isolation
   and verify both slide contacts with the assembly unpowered. Keep the cell
   disconnected. Check the populated board for shorts and swapped parts.
3. **At a current-limited bench**, have the engineer verify both directions
   of current with suitable battery simulation equipment. Test USB insertion
   and removal in both detents, startup peaks, low-voltage operation,
   off leakage, voltage drop and heating. Verify charger termination and
   protection with the selected pack before use. Record the measured limits.
4. **With the final harness**, probe TP1–TP7 (+3V3, GND, SCL, SDA, INT,
   Up, INTB). Check the [I²C Fast-mode limits](https://www.nxp.com/docs/en/user-guide/UM10204.pdf#page=44)
   at 400 kHz, including ≤300 ns rise time and low levels at both ends.
   Check both interrupt banks together, all controls in both Mute positions,
   boot/reset audio, sustained holds and read failure. Verify cap travel,
   cable bends and strain relief with the case closed. Record results
   before any production release.
