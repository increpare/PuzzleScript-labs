# PuzzleScript Pocket controller review · 19 December 2026

**Historical audit of `bae0fa348`.** “Current” and “pending” below describe the
board at the start of this review. Links into the working tree now point to
newer files. See [Rev B and the remaining tests](../../../hardware/pocket_card/electronics/REV_B.md)
for the disposition of all 31 callouts.

**Hold fabrication and battery connection on this revision.** Four rear
connectors have the wrong pad geometry for their placement. The battery
switch is rated at 0.3 A against the project's 1 A minimum.
Action is on a pin Microchip reserves for output, and only Undo
matches the player's input map. These are findings from checking the current
design. Peter's own comments are tracked [below](#peters-18-schematic-callouts).

## Which design to work from

Use the [native controller](../../../hardware/pocket_card/electronics/) at
`bae0fa348`, with the board last changed in `90f3712a9`. Peter's August 8
ZIP reviews the August 5 circuit. Preserve the newer enclosure, mounting
points, buttons and U1 placement. All proposed changes in this review are
pending. Only temporary copies were used for experiments.

| Check in KiCad 10.0.4 | Result |
| --- | --- |
| Current project, `make pocket_card_kicad` | Pass under existing waivers. Zero ERC errors, 90 warnings. Zero DRC errors, 14 warnings and zero unconnected items. Normalized schematic/PCB parity and mechanics pass. |
| Peter's schematic, exported netlist and ERC | 27 components against 17 board footprints. Five disconnected pins and two loose wire ends. |
| Peter's board aligned with ours at H1 | Subtract (113.3978, 42.6443) mm from his file to compare. Relative to that result our H2 is 1.5 mm left, Reset 2 mm left and U1 3.7 mm left and 3 mm up. The four connector centres coincide. |

Peter illustrated some suggestions with actual components. His C1 and R1–R6
have no corresponding board footprints. The boxed J1/SW1/J2 drawing shares
the existing battery net labels, so copying it would put **two switches in
parallel**. In the exported netlist U1.20 and R4.1 are separate open ends,
SW_MUTE1.1 is disconnected from SIG_MUTE, and two example power symbols
(#PWR04 and #PWR08) are unconnected. Recreate the intended connections on
the current sheet and check their endpoints. Do not import the examples
as a replacement circuit.

## 1. Fix the rear connectors before laying out any new tracks

Peter's PCB note 9 asks whether the plugs can actually go in. Checking
the unmated headers first revealed a more immediate problem. These are
bottom views of J_BAT_IN1. Look at the two narrow metal legs in the centre
of the lower edge of the housing.

| Current board | Fresh KiCad library footprint on the back at 0° |
| --- | --- |
| ![The two legs end on solder mask between the wide hold-down pads](2026-12-19-pocket-battery-as-routed.png) | ![The same two legs land on the two small solder pads](2026-12-19-pocket-battery-library.png) |

The right image is a **geometry comparison only**. KiCad placed the same
library part at the same centre and angle, using its native flip. The
tracks and legends in that temporary copy were left in their old locations.

### How to reproduce the mismatch

Load a fresh footprint by its library name, put it on a scratch board,
flip it to the back in KiCad, and set the angle to the board's value. Compare
each pad's number, centre relative to the anchor, and size. All 13 front
footprints match. Both GH sizes on the back fail at all four sites, including
the mounting pads. The [legacy layer swap](../../../hardware/pocket_card/case/pcb.py)
changes layer names without reflecting pad coordinates. The native board
retains that geometry. Its pad numbers and nets still agree with its schematic,
which explains why the project's parity check passes.

Coordinates below use the board editor's top view, in mm, with Y increasing
downward. The signal row is 3.70 mm away from the expected row. Hold-down
pad centres are at local Y +1.35 instead of −1.35.

| Site | Pad 1 net | Current pad 1 (X, Y) | Native back 0° pad 1 (X, Y) |
| --- | --- | --- | --- |
| J_BAT_IN1 | BAT_P | 62.375, 74.150 | 62.375, 77.850 |
| J_BAT_OUT1 | BAT_SW | 71.675, 56.650 | 71.675, 60.350 |
| J_I2C1 | +3V3 | 61.125, 61.150 | 61.125, 64.850 |
| J_EXP1 | INT | 76.125, 63.750 | 76.125, 67.450 |

The [bottom copper Gerber](../../../hardware/pocket_card/case/out/pcb/gerber/pocket_card_controller-B_Cu.gbr)
and the Gerber ZIP contain those same current pads, with the Gerber Y sign
reversed. The [placement file](../../../hardware/pocket_card/case/out/pcb/CPL.csv)
specifies bottom, 0°. At **180°** the metal lands would line up, but the
physical pin order would be reversed relative to the named pads. On the
two-pin parts that exchanges battery positive and ground relative to the
intended pin-1-to-pin-1 wiring. Changing the placement angle alone is unsafe.

**Proposed correction.** Retain the north-facing mouths and centres as the
first fit trial. Use true back-side footprints at 0°, reconnect by pin
number, reroute, refill and redo silk. Check the actual populated part against
its drawing before freezing the footprint. Repeat the pad comparison and
inspect the assembly preview and cable paths. Keep the two existing battery
keepout exceptions under review in the
[mechanical contract](../../../hardware/pocket_card/electronics/mechanical_contract.json).
Verify continuity on the disconnected, unpowered harness and board. Check
the pack's polarity separately before connecting it.

| Cable | Intended end-to-end continuity |
| --- | --- |
| Battery lead | Cell positive lead to J_BAT_IN1 pin 1, return to pin 2. Verify actual lead polarity independently of insulation colour. |
| Controller to module battery JP1 | J_BAT_OUT1 pin 1 to JP1 pin 1 BAT+, pin 2 to JP1 pin 2 GND. Check positive path through the switch in each position and continuous ground. |
| I²C to module P4 | 1 +3V3, 2 GND, 3 SCL/GPIO15, 4 SDA/GPIO16. |
| Expansion to module P3 | 1 INT/GPIO2. Controller pins 2–4 currently open. P3 carries GPIO3, GPIO14 and GPIO21 on those positions. |

The [module drawing](https://www.lcdwiki.com/res/ES3C28P/2.8inch_ESP32-S3_Display_Schematic.pdf)
defines these pin numbers. Confirm the mating face and cable order at each end.
Mark the two similar four-way leads distinctly. A swap can put power or
ground on GPIO lines. Check other look-alike module sockets during assembly.

## 2. Settle the battery switch and charging path

The actual circuit runs from J_BAT_IN1.1 through SW_PWR1.2 → SW_PWR1.1
to J_BAT_OUT1.1. Throw 3 is open. The switch carries battery discharge
and charge current. The [BOM](../../../hardware/pocket_card/case/out/pcb/BOM_JLCPCB.csv)
uses PCM12SMTR at both slides. [Littelfuse specifies 0.3 A at 6 V DC](https://www.littelfuse.com/assetdocs/littelfuse-ck-slide-pcm-series-datasheet?assetguid=d2f6a96c-7a9a-4c4e-a5aa-4fe3075dffe5).
This conflict concerns Power. Mute is a logic input.

- The [July power decision](../specs/2026-07-31-pocket-card-mechanical-controls-design.md#power)
  requires a physical disconnect rated at least 1 A DC. The [August slide design](../specs/2026-08-01-pocket-card-edge-slide-tips-design.md)
  assumes a logic-only switch. The routed board has no separate switching stage.
- [LCDWiki, sections 3.5–3.6](https://www.lcdwiki.com/res/ES3C28P/ES3C28P_ES2N28P_Specification_V1.0.pdf#page=7)
  lists 290 mA actual charging and 500 mA maximum. Its 560 mA figure is
  total module input at 5 V with display, speaker and charging active.
  It cannot establish current through the battery switch. We have no measured
  battery peaks or inrush for this assembly.
- **Preferred starting point** — preserve physical isolation. Find a switch
  rated for the specified DC load and switching duty, then check body height,
  travel, solder lands and tip clearance against the shell. Mute can retain
  its own part. If this cannot fit, review a bidirectional disconnect driven
  by the small slide with Peter. Verify charge and discharge paths, off-state
  leakage, reverse blocking and USB behaviour before changing the power model.
- Preserve the intended behaviour. With USB absent and Power off the cell is
  isolated. USB can run the module with Power off. The cell only charges with
  Power on. Check switch and connector ratings, protected pack limits, copper
  voltage drop and temperature with the actual load.

## 3. Assign supported inputs and make both firmware paths agree

U1 is the I²C MCP23017-E/SO. [Microchip DS20001952E, table 2-1](https://ww1.microchip.com/downloads/aemDocuments/documents/APID/ProductDocuments/DataSheets/MCP23017-MCP23S17-16-Bit-IO-Expander-with-Serial-Interface-DS20001952.pdf#page=11)
reserves **GPA7 and GPB7 for output only** on this device.
[Microchip explains the SDA corruption risk](https://support.microchip.com/s/article/GPA7---GPB7-Cannot-Be-Used-as-Inputs-In-MCP23017)
if the voltage changes during a read. Both drawings use GPA7 for Action.
The custom symbol calls it an input. A pull-up or software remap alone
cannot fix this assignment.

The table follows actual switch nets through U1 to the
[player](../../../firmware/pocket_card/main/controls_input.cpp) and
[bench utility](../../../firmware/pocket_card/main/mcp23017_bench.cpp).
The last column is a proposal that changes only one control's physical net.

| Physical control | U1 today | Player interprets low as | Bench label | Proposed U1 |
| --- | --- | --- | --- | --- |
| Up | GPB0 · 1 | Ignored | VolUp | GPB0 |
| Down | GPA0 · 21 | Up | Up | GPA0 |
| Reset | GPA1 · 22 | Down | Down | GPA1 |
| Menu | GPA2 · 23 | Left | Left | GPA2 |
| Left | GPA3 · 24 | Right | Right | GPA3 |
| Right | GPA4 · 25 | Action | Action | GPA4 |
| Undo | GPA5 · 26 | Undo | Undo | GPA5 |
| Mute | GPA6 · 27 | Menu | Menu | GPA6 |
| Action | GPA7 · 28 | Restart after hold, if read low | Restart | **GPB1 · 2** |

GPB1 is unused on this board and labelled VolDown in the old bench code.
Try routing it first. If another GPB1–GPB6 assignment is cleaner, settle the
map before changing firmware. Mark both bit-7 pins output-only in the symbol
and leave them unconnected. Never drive GPA7 against the existing switch.

Use one pin map for bench and player, tested against the exported **native**
netlist. Apply input direction and pull-up masks deliberately in both paths.
Read Mute independently at boot and on change as a persistent level. A held
slide must never consume the next gameplay event. Check every control with
the slide in each position, including Reset's 650 ms hold. Keep the amp
disabled until the state is known. [LCDWiki p. 11](https://www.lcdwiki.com/res/ES3C28P/ES3C28P_ES2N28P_Specification_V1.0.pdf#page=11)
specifies active-low amp enable on GPIO1. The slide is wired to the expander,
so firmware has to enforce mute.

## Peter's 18 schematic callouts

Numbers here follow the text boxes in file order. Peter drew R1 once as
an example for all eight buttons. His proposed R2 and R3 are marked
**do not populate** (DNP). Proposed actions below include my engineering
judgment where the drawing leaves a choice open.

| Note | Topic | Proposed action |
| --- | --- | --- |
| S01 | Short connector references | Use J1–J4 with functional names on the silk and in the assembly drawing. Keep an old-to-new map. See sequencing below. |
| S02 | JST GH alternative | Check the XUNPU parts against the JST drawings, contact numbering, pad dimensions, latch and available height. Correct the rear footprints first. |
| S03 | Off-grid connections | Rebuild the custom symbol pin endpoints and wiring on a common electrical grid. Compare exported endpoints after each block. KiCad currently reports 71 off-grid endpoints. |
| S04 | INTA contention | Provide series current limiting at U1 and define GPIO2 as an input from reset. Resolve pull direction, interrupt polarity and startup behaviour together. See below. |
| S05 | Mounting holes | Retain H1 and H2 as mechanical symbols for now. Removing them from the sheet would break exact footprint parity. Keep them out of the assembly BOM. |
| S06 | Short switch references | Use SW1–SW10 and retain legible function labels. Change alongside S01, preserving footprint and symbol identity. |
| S07 | Diagnostic power LED | Optional. Reserve an unpopulated LED and resistor if useful for bring-up. Check visibility and current across the supply range. An indicator on BAT_SW can see the module charger when USB is present. |
| S08 | Local bypass | Add C1, 100 nF ceramic, directly across U1.9 VDD and U1.10 VSS with a short return. Check enclosure height and reserve this area before routing signals. |
| S09 | Mute pull-up | Fit a 10 kΩ pull-up to 3.3 V. Verify which detent closes 1–2 and align the marking and firmware. Favour open/high for the usual state. Closed current through that resistor is 0.33 mA. |
| S10 | Spare INTB | Bring U1.19 to a labelled test pad for access. Use interrupt mirroring if both ports must wake the host over the existing single line. Avoid tying driven outputs together. |
| S11 | Address straps | Keep A0–A2 grounded for address 0x20. The module drawing gives 0x18 for audio and 0x38 for touch. Keep U1 RESET biased high. The Reset button is a game input. |
| S12 | Mating leads | Check the actual module sockets and pack lead before ordering. Prefer correct pre-crimped leads. Verify locking, wire gauge, end-to-end pin order and strain relief on samples. |
| S13 | Power and ground symbols | Draw supply up and ground down consistently. Check local-to-global label changes against the native netlist. |
| S14 | Power flags | Keep the external supply declarations on +3V3 and GND while powered from a passive connector. Place them by the source with a short explanation. [KiCad ERC documentation](https://docs.kicad.org/10.0/en/eeschema/eeschema.html#pwr-flag) |
| S15 | I²C pull-ups | Reserve SDA and SCL footprints. Leave both DNP for the ES3C28P initially. Confirm actual rise time before selecting any fitted value. |
| S16 | Visible wiring | Draw the complete battery path once, with the switch common and unused throw obvious. Wire the nearby parts in each functional group. |
| S17 | Pushbutton pull-ups | Fit a 10 kΩ pull-up per button as in Peter's example. Verify idle and held states before and after the firmware configures the expander. |
| S18 | Connector example | Show pin numbers, mating direction, cable destination, rails and unused contacts beside each connector. Distinguish mounting tabs from the current return. |

### Two circuit details to settle before routing

**Interrupt.** Peter shows 1 kΩ in series and 10 kΩ to ground at the
receiver. For an ideal driven 3.3 V high this gives 3.0 V at GPIO2. It
limits current if the pins disagree. It assumes an actively driven high.
The [MCP23017 IOCON register](https://ww1.microchip.com/downloads/aemDocuments/documents/APID/ProductDocuments/DataSheets/MCP23017-MCP23S17-16-Bit-IO-Expander-with-Serial-Interface-DS20001952.pdf#page=21)
defaults to active-low push-pull, with separate A/B interrupts. The custom
symbol describes the outputs as open collector. The [driver](../../../firmware/pocket_card/main/mcp23017.cpp)
polls both ports and never configures interrupt-on-change or polarity.

For Peter's network, review active-high push-pull and the idle-high interval
before configuration. Alternatively use active-low open-drain with a pull-up.
A pull-down alone provides no released high in that mode. Check actual
worst-case logic levels with the series resistor in circuit. Test power-on,
host-only reset, a held button, simultaneous A/B changes and clearing both
ports. Do not rely on INTA alone to reflect Up or the proposed Action
without enabling mirroring. GPIO2 is distinct from GPIO3, an
[ESP32-S3 strapping pin](https://documentation.espressif.com/esp32-s3_technical_reference_manual_en.pdf#page=534).

**I²C.** The [ES3C28P schematic](https://www.lcdwiki.com/res/ES3C28P/2.8inch_ESP32-S3_Display_Schematic.pdf)
shows R29 and R30 at 4.7 kΩ to 3.3 V on the touch lines shared with P4.
Both firmware paths use 400 kHz. With only 4.7 kΩ, the
[NXP rise-time approximation](https://www.nxp.com/docs/en/user-guide/UM10204.pdf#page=50)
gives about 75 pF of total bus capacitance for a 300 ns rise. This estimate
includes the cable and every device. Measure SDA and SCL at both ends of the assembled harness,
including any host pull-ups. Check the [Fast-mode limits](https://www.nxp.com/docs/en/user-guide/UM10204.pdf#page=44)
and low-level voltage under load. The nine switch pull-ups serve a separate
purpose. Internal expander pull-ups are enabled in software after startup.

### Parts and references

The BOM specifies XUNPU [C3029377](https://www.lcsc.com/product-detail/C3029377.html)
and [C3029379](https://www.lcsc.com/product-detail/C3029379.html). The CAD models
use JST SM02B-GHS-TB and SM04B-GHS-TB. [JST's GH drawing](https://www.jst-mfg.com/product/pdf/eng/eGH.pdf)
lists GHR-02V-S and GHR-04V-S housings and specifies 1 A with AWG 26.
A matching pitch alone does not establish mating or pin numbering.
Confirm the actual purchased parts. Keep the grounded JST mounting pads and
Mute mechanical pads under review with their manufacturers' drawings.

For S01/S06, first reconcile nets and placements using current references.
Then do a separate rename, updating the mechanical contract, export mappings,
silk, tests and assembly instructions together. Verify the same physical
parts, pad nets and positions after relabelling. Do not transfer Peter's
example duplicates or regenerate from the old JSON.

## Peter's 13 PCB notes

These numbers match the original list on `Cmts.User`.

| No. | Topic | Result and proposed action |
| --- | --- | --- |
| 1 | Centre the drawing | Centre the view or plotted page. Physical board coordinates are shared with the enclosure. Preserve them. |
| 2 | Set a datum | H1 at (64.5, 56.0) mm is a useful local reference. Keep drill, placement and Gerber origins consistent. Check any export change by overlay. |
| 3 | Placement grid | Snap new passives where possible. Retain the case-defined centre and angle of each locked feature unless CAD is revised too. |
| 4 | 8 mil clearance | Seven current violations with Peter's rules. Adopt 0.2032 mm clearance for the reroute and preserve the stricter existing 0.5 mm board-edge minimum. |
| 5 | Run DRC and inspect vias | Both flagged BAT_SW vias terminate short branches. A removal trial kept full connectivity. See measurements below. |
| 6 | Thermal reliefs | Retain switch ground reliefs. Inspect filled copper and spoke connections after rerouting. |
| 7 | Reassign inputs | Move Action off GPA7 first. Consider other changes only if they improve routing. Update the shared map and test all controls. |
| 8 | Acute copper angles | A 45° junction at (20, 64.6154) on B.Cu disappears with the via branch. Inspect remaining junctions and filled copper after the reroute. |
| 9 | Plug interference | Correct pad orientation first. Trial-fit all four leads together, including insertion and removal paths, latch access, cable bends, nearby screws and the cell. |
| 10 | Readable rear legends | Replace clipped pixel rectangles with native text. Aim for ≥0.178 mm stroke and ≥0.889 mm height. Review from the rear with parts fitted. Also clear the clipped front slide labels. |
| 11 | Down arrow overlap | Absent in the current front silk export with decorative silk off. Recheck if the arrows return. |
| 12 | 8 mil width | All 133 segments are 0.20 mm (7.87 mil). Peter permits that width. Consider 0.2032 mm or wider for new signals. Size the battery path separately for current and voltage drop. |
| 13 | Artwork | Keep a small signature or the optional Pocket art after the reference labels, connector orientation and polarity marks have space. |

The closest two connector centres are J_BAT_OUT1 and J_EXP1 at 9.11 mm.
The [case checks](../../../hardware/pocket_card/case/checks.py) include a
9 mm pitch test. It cannot certify insertion clearance. J_I2C1 and J_BAT_IN1
are in line at X = 63 mm. Try seating the leads before lowering the board
into the shell, then check servicing with the other leads already in place.

### Controlled DRC runs

Each row used a fresh copy or the stated variant, with
`kicad-cli pcb drc --refill-zones --format json`. All had zero unconnected
items. These are PCB-only checks, separate from schematic comparison.

| Variant | Errors | Warnings |
| --- | --- | --- |
| Current project | 0 | 14 |
| Current plus Peter's .kicad_dru | 7 clearance | 14 |
| Current with just the minimum width raised to 0.2032 mm | 133 width | 14 |
| Current minus two dangling vias and their stubs | 0 | 12 |
| Same removal plus Peter's .kicad_dru | 7 clearance | 12 |

Peter's file specifies 0.2032 mm copper clearance and 0.254 mm edge
clearance. The project already sets a 0.5 mm copper-edge minimum.
The seven spacing reports span 0.2016–0.2022 mm across five pairs.
SIG_MUTE/SIG_UNDO, +3V3/SIG_MENU and +3V3/SCL each account for one.
SIG_LEFT/BAT_SW and SIG_MENU/SIG_DOWN each account for two. The width
trial was separate because Peter's custom file does not enforce trace width.

The trial removed BAT_SW vias (20, 65) and (52, 58) and their short
B.Cu branches to (20, 64.6154) and (52, 58.2489). The via at
(18.839, 65.7764) carries the actual layer transition and stayed in place.
Pad nets, footprint inventory and outline were unchanged. The remaining
12 warnings concern silk edge clearance, silk overlaps and non-mirrored
back text, four each. Some flagged references are hidden. Inspect the
actual Gerber in addition to the editor view.

## Order of work and acceptance checks

1. **Connector and power review.** Confirm the actual mating parts, cable
   pinout and physical disconnect solution with Peter. Prove pad orientation
   and check all plugs and slide mechanics before routing.
2. **Native schematic.** Resolve the input assignment and interrupt mode.
   Add bypass, pull-ups, test access and explicit wiring. Include accessible
   pads for 3V3, GND, SDA, SCL, INT and a button. Compare exported nets,
   connector pin numbers and intended BOM, including DNP flags.
3. **Board and firmware.** Route from the corrected footprints, remove the
   two stubs, check ground returns, clearance and silk. Verify the shared
   input mapping, both Mute detents and power-up behaviour.
4. **Validation and release.** Re-run ERC, DRC, parity and mechanical checks.
   Review each changed waiver. The native validator pins counts and digests,
   so even fixing a waived warning requires an explicit policy update.
   The [list of project files](../../../hardware/pocket_card/electronics_pipeline/paths.py)
   omits `.kicad_dru`. Use project settings or add tested support throughout
   copying, validation and export before relying on a custom rule file.
5. **Bench qualification.** With the actual harness, verify passive continuity
   and polarity first. Review current-limited bring-up, battery protection and
   charging with the electrical engineer. Measure startup and load peaks,
   charging, off-state isolation, USB insertion/removal, I²C timing and all
   input states before releasing an assembly order.

**Export reproducibility.** The native project digest, STEP and Gerbers match
the saved manifest. The checkout fails `exports --check-current`. Restoring
CRLF in only BOM_JLCPCB.csv and CPL.csv in a temporary copy reproduced both
manifest hashes and passed the check. Standardize the exported line endings
and verify on a clean checkout before release. Never use these exports for
an order just because their hashes match.

No physical board, harness, cell or scope measurements were available in
this review. Both renders use the KiCad JST models. Actual XUNPU fit and
the real cable pin order remain to be verified.
