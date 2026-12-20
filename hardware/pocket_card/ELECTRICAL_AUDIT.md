# Pocket Card Controller Electrical Audit

The current board is [Rev D](electronics/REV_D.md). It turns J2 and J4,
reroutes their connections and retains the [Rev B switch and control
map](electronics/REV_B.md). The August audit below is historical.
Fabrication and battery connection remain on hold pending physical qualification.

**Hold fabrication and battery connection on the August 29 controller.**
The [December review of Peter's schematic and PCB notes](../../docs/superpowers/reviews/2026-12-19-pocket-card-electrical-review.md)
shows the rear connector pad mismatch, the power switch rating conflict,
the unsupported Action input and the firmware mapping errors. It includes
KiCad comparisons and a proposed order for resolving the findings.

The [native KiCad project](electronics/) is the editable source. The notes
below document the original August 5 reconstruction. Do not copy its pin
allocation into firmware or regenerate the native board from it.

## August 5 verification scope

The deterministic generator and its tests verify the schematic on temporary copies with KiCad 10. The checks upgrade the copy, run error-severity ERC with violation exit codes, export and parse the netlist, and export both PDF and SVG. The netlist check covers all 16 canonical nets and their exact 52 physical component endpoints, as well as all 14 declared no-connect pins. The two PWR_FLAG annotations on +3V3 and GND declare that those rails are supplied externally through the connectors; they are excluded from simulation, the BOM, and board transfer.

A zero-error ERC result establishes that the file is syntactically consistent with its declared electrical pin types. It does not resolve or approve the electrical audit findings below. The automated test requires a valid, nonempty PDF export. For final presentation QA, the PDF is rendered to PNG and manually inspected for overlap, clipping, label placement, no-connect marker clarity, and glyph rendering. This manual visual review is not an electrical qualification.

## August 5 findings

| Finding | Current | Disposition |
| --- | --- | --- |
| MCP23017 decoupling | There is no local bypass capacitor at the MCP23017 supply pins. | Add a 100 nF capacitor near pins 9/10 in the next reviewed revision. |
| Factory access | There are no dedicated test points. | Add 3V3, GND, SDA, SCL, INT, and a representative input as accessible test pads. |
| I2C pull-ups | The controller relies on pull-ups provided by the ES3C28P module. | Measure and confirm the module pull-ups before adding any parallel pull-ups. |
| Input map | The legacy `schematic/connectivity.json` records nine control signals. | Superseded by the December review. Move Action off GPA7 before finalizing the firmware map. |
| Interrupt/reset/address | INTA is routed to module IO2, RESET is held high, and A0-A2 are held low. | Verify GPIO2 suitability, including power-up behavior. |
| Mechanical copper | JST MP pads and the mute switch mechanical pads are tied to GND. | Confirm the footprints and vendor guidance before production. |
