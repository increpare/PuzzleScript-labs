# PuzzleScript Pocket · Rev D case study

**Use the matching study front, rear, Power tip and Mute tip for a
disconnected fit trial.** Keep fabrication and battery connection on hold
under the [Rev D review](../electronics/REV_D.md). The standard
`out/order/` files are still useful for comparison. Their slide slots,
display fit, shoulder and pack clearance differ from this study.

## Battery and control fit

**The archived 93 mm study front clashes with Q1.** The fitted transistor
overlaps the end of the H1 nut chute by 0.747 mm³. The standard front
used by the older component test did not have this overlap.
[The study generator](tools/pocket_face.py) now relieves a 2.0 × 3.75 mm
area inside the chute in both heights. It leaves 1.40 mm of wall height
and 0.315 mm to Q1. The H1 loading sweep clears the revised wall.
[Assembly checks](tools/assemble_pocket_face.py) now compare the actual
front with the entire populated controller. Keep the archived assemblies
as references only. The standard order parts remain separate.

### Current 93 mm study with a seated controller

Use the [seated study](tools/study_seated.py) with its own front, all eight
new caps, matching rear and white sliders. Keep the existing Rev D controller.
The [wrap](tools/study_grip_wrap.py) is the geometric input. It shares the
same exterior, including both halves of every raised brick. The seated
study changes the inside of the front and both speaker leads. Only use
the new `fit-only.step` for assembly review.

**Measure before closing.** Two M2 screws pass through Ø2.70 mm holes.
The 2.40 mm dimension in the old cap study describes a proposed pin that
is absent from the controller cages. A 0.34 mm shift left used to block
both slider endpoints and consume the J3 pack margin.

- [Nine guides](tools/fit_controller.py) now engage the board edges.
  Their 0.07 mm gaps are fitted targets. Six opposed seats span 4.46 to
  6.10 mm from the front. Measure the actual laminate, solder mask, legend
  and seats. A nominal 1.60 mm board has 0.04 mm axial room here. The
  KiCad dielectric STEP alone is 1.51 mm, so inspection also sweeps the
  full finished thickness with the original routed outline and holes.
- The inverse in-plane motion bound includes rotation. It gives ≤0.126 mm
  board movement at the buttons and ≥0.076 mm slider-to-front clearance
  at maximum throw with fork play. The separate rigid tilt calculation
  checks the contacts on the six lands. J3 retains ≥0.184 mm to the
  expanded envelope. The 50 × 34 × 5 mm dummy, 0.20 mm PET, 0.50 mm
  growth assumption and 0.51 mm depth reserve at ±0.40 mm stay unchanged.
- The [caps](tools/fit_buttons.py) have a 0.95 mm flange from the measured
  1.45 mm seat. Its 2.85 mm stop allows 0.45 mm total travel. The nominal
  Ø1 × 0.45 mm post gives at least 0.105 mm free movement and
  0.295–0.345 mm room after contact including modelled tilt. Use a matched
  stem sample. The [Alps height tolerance](https://tech.alpsalpine.com/cms.media/product_catalog_ta_02_skqg_en_d003713f01.pdf)
  spans 1.40–1.70 mm and the [travel test](https://tech.alpsalpine.com/cms.media/SKQGAB_KQG_719_EN_cc4e10226e.pdf#page=3)
  uses a specified force. Measure actual closure, release, off-axis force
  and safe overtravel before choosing post length. Include measured tilt
  beyond 0.04 mm and finish variation in the calibration error budget.
- The [JP3 routing](tools/fit_speaker.py) assumes a 5.75 mm mated
  [PicoBlade pair](https://www.molex.com/content/dam/molex/molex-dot-com/products/automated/en-us/salesdrawingpdf/533/53398/533980271_sd.pdf#page=2)
  with two 0.50 mm OD leads turning together at 0.50 mm centreline radius.
  Identify the real connector. Measure the whole unforced assembly from
  the rear PCB surface and reject anything taller than 6.50 mm. The tested
  stack retains 0.178 mm to the rear including the as-modelled board depth
  and ±0.30 mm local XY offset. The [terminal insulation range](https://www.molex.com/en-us/products/part-detail/0500588000)
  alone cannot establish electrical suitability, bend capability or contact
  retention. Verify the crimp and [handling requirements](https://www.molex.com/content/dam/molex/molex-dot-com/products/automated/en-us/applicationspecificationspdf/510/51021/510210000-AS-000.pdf?inline=#page=27).

Run in fresh processes from this directory. Use the previous wrap CAD
directory and its measured module NPZ as inputs. Set `trial` to an empty
study folder outside `out/`. The board and button samples go in sibling
folders beside the new CAD directory.

```sh
export PYTHONPATH="$PWD:$PWD/tools${PYTHONPATH:+:$PYTHONPATH}"
python -B tools/study_seated.py prepare --wrap "$wrap" --out "$trial/CAD"
python -B tools/study_seated.py coupon --out "$trial/CAD"
python -B tools/study_seated.py assemble --out "$trial/CAD" --module "$module"
python -B tools/study_seated.py inspect --out "$trial/CAD" --module "$module"
python -B tools/check_pack_depth.py --wrap --parts "$trial/CAD" --module "$module" --out "$trial/Checks"
python -B -m unittest -v test_fit_controller test_fit_buttons test_fit_speaker
blender -b out/order/pocket_card_complete.blend --disable-autoexec --python-exit-code 1 \
  -P tools/render_pocket_face.py -- --parts "$trial/CAD" --out "$trial/Views" \
  --views seats controller --width 1500 --samples 18
```

### Previous 93 mm study with raised brick grips

Use the [paired wrap](tools/study_grip_wrap.py) as the input for the seated
study. Both STEP and STL carry all of the grip geometry. **Do not run
the old Blender engraving pass on these shells.** Use the two matching
halves together. The body is 90 × 93 mm with a 15.70 mm crest. Raised
faces reach 90.60 mm across the grips and 16.00 mm behind the face plane.

The front and rear share ten rows on each side. Their centres start
13.44 mm from the switch end, with 3.05 mm pitch, 2.45 mm brick height
and 0.30 mm relief. The rear uses 6 mm running bond with 0.56 mm joints.
Distances continue from the centre of the back along the R6 rolls.
The bricks meet flush at the 7.30 mm split. Each remains part of its own
shell and leaves the 0.15 mm slip fit alone. A 4 mm radius around each
screw and the original clear circle around the recessed medallion stay
smooth. The rail, cable channel and expanded pack clearance are the same
as in the depth study below.

Run from the case directory with the case Python environment. Set
`depth` to the earlier depth study's CAD folder, `module` to its measured
display NPZ, and `wrap` and `checks` to new output directories. Both shell
commands run in fresh interpreters. The optional tray STEP lets repeated
texture iterations use the same unpatterned shell and medallion.

```sh
export PYTHONPATH="$PWD${PYTHONPATH:+:$PYTHONPATH}"
mkdir -p "$wrap" "$checks"
cp "$depth"/{power.*,mute.*,pcb_placed.step,fasteners_placed.step,cap_*.stl} "$wrap/"
python -B tools/study_grip_wrap.py front --out "$wrap"
python -B tools/study_grip_wrap.py base --out "$checks"
python -B tools/study_grip_wrap.py rear --base "$checks/tray.step" --out "$wrap"
python -B tools/study_grip_wrap.py assemble --out "$wrap" --module "$module"
python -B tools/check_pack_depth.py --wrap --parts "$wrap" --module "$module" --out "$checks"
python -B -m unittest -v test_grip_wrap
```

`fit-only.step` contains the assembly with its nominal harness, display
board proxy and inert dummy. `front.stl` and `rear.stl` are the finished
shells. The older assembly and engraving instructions below apply only
to the earlier variants.

### Previous 93 mm depth study with engraved rear

The [depth study](tools/study_pack_depth.py) keeps the compact layout
below, the corrected front, the
90 × 93 mm outline and the 15.70 mm maximum shell depth. The lower taper
uses two tangent R223.52 mm arcs and meets the existing R3.5 mm roll.
The outside gains 0.493 mm at the lower end of the dummy. The nominal
0.50 mm change is at the end of the taper before rounding.

The 50 × 34 × 5 mm dummy already has a separate 0.20 mm PET sheet and
0.50 mm assumed thickness growth in the clearance check. The additional
depth measured on the finished mesh is as follows.

| Allowed displacement in X and Y | Plain compact rear | New textured rear |
|---|---:|---:|
| ±0.30 mm | 0.10 mm | 0.60 mm |
| ±0.40 mm | 0.01 mm | 0.51 mm |

The closest distance from the floor relief to the smooth outer envelope
is 1.211 mm at the lower corner, beyond the brick band. The H2 opening
has a 45° lead-in. Its M2×10 screw, seat at Z −11.30 mm and 0.20 mm tip
protrusion stay in place. The front, cable channel and wire routes are
unchanged. The P4 bend and supplier lead checks below still apply.
Confirm the finished pack dimensions and growth allowance with the supplier.

Run each command in a fresh process from this directory. Use the compact
CAD folder below as input and a new directory for the depth study.

```sh
python -B tools/study_pack_depth.py --out "$depth"
blender -b ../../card/case/case_updated.blend --disable-autoexec \
  --python-exit-code 1 -P tools/finish_pocket_rear.py -- --parts "$depth"
python -B tools/study_pack_depth.py --out "$depth" --parts "$compact" --module "$module"
python -B tools/check_pack_depth.py --parts "$depth" --module "$module" --out "$checks"
```

The STEP contains the curved brickwork and logo. Blender transfers the
side engraving to **rear.stl**, the finished mesh. Keep rear-base.stl
as an intermediate only. Use the matching compact front, caps and slider
tips. The standard exports and all previous study files remain separate.

### Original 93 mm compact layout

The [compact study](tools/study_compact_pack.py) fits a **50 × 34 × 5 mm
inert pack** in the original 90 × 93 mm exterior. It uses the corrected
93 mm front, plain rear, revised caps and unchanged Rev D board. The
outer roll and thickness stay the same. This is a new internal layout.
The continuous rail and cables in the archived study do not fit this pack.

The box spans X 9.50–59.50, Y 55.45–89.45. The rib now spans Y 53.65–55.05,
retaining 1.40 mm of bearing under Up. An opening across X 46.8–57.0
allows the four wires from P4 to double back through the rib. The root
remains integral to the rear. The cables assume 0.85 mm outside diameter,
0.12 mm straight out of the plug, then 1.05 and 1.40 mm bend radii.
At ±0.40 mm displacement and 0.50 mm of extra thickness, the nearest
return is 0.153 mm away and the depth reserve is just 0.010 mm. The cut
retains 1.220 mm to the smooth exterior. Moving the left edge out 2 mm
for a 52 mm body leaves only 0.645 mm of wall in this placement.

Before choosing this size, verify the maximum protected pack dimensions,
the P4 mate and bend with a physical harness, and the actual J3 lead
exit and service loop. The short battery leads in this model are assumed
endpoints only. Both variants still need switch and lid fit checks. Use
an inert dummy only. Keep the 97 mm options as alternatives.

Run in the case directory with the Rev D study CAD folder, the measured
module mesh and the Q1-corrected 93 mm front. Use a new output directory.

```sh
python -B tools/study_compact_pack.py --parts "$cad" --front "$front93" \
  --module "$module" --out "$compact"
```

### Allowing another 4 mm

The optional [97 mm study](tools/study_pack_height.py) keeps the 90 mm
width, 13.3 mm upper depth and 15.7 mm maximum depth. It adds 4 mm of
straight crest and translates the lower curves without changing the
radii. The screen and USB port stay in place relative to the upper edge.
The controller, speaker and switches move together with the bottom edge.
The same KiCad board is used. Study shells omit the cosmetic finish.

The [YDL 1,000 mAh 503450](https://ydlbattery.com/products/3-7v-1000mah-503450-lithium-polymer-ion-battery)
defines a 52 × 34 × 5 mm body envelope. The [drawing](https://ydlbattery.com/cdn/shop/files/503450-1000_YDL_datasheet.pdf?v=15328469541449544913#page=8)
shows the lead exit near a corner. Its PH2.0 plug and roughly 50 mm
leads do not match J3 (JST GH, 1.25 mm pitch). The fit test assumes
custom leads with only 2.355 and 3.686 mm exposed. No service slack,
strain relief or adapter has been fitted. Obtain a dimensioned protected
pack and lead drawing, verify connector, pin order, flex and retention,
then repeat the fit and power checks. The [Adafruit 1,200 mAh example](https://cdn-shop.adafruit.com/datasheets/503562%201200mah.pdf#page=2)
measures 62.5 × 35.5 × 5.2 mm with protection and exceeds this pocket.

The 52 mm inert dummy sits at X 7.5–59.5, Y 58–92. Moving it up and
right preserves 1.229 mm of smooth wall at the lower corner. Extending
the old pocket straight left had left just 0.498 mm. With 0.50 mm of
extra thickness and ±0.40 mm of lateral movement, the depth reserve
at the fence is only 0.01 mm. Clearance to the seated J3 proxy is
0.319 mm. The support rib now bears on only 0.60 mm of PCB under Up,
down from 1.40 mm. Test flex and retention with a dummy. A positive
nominal clearance does not cover printing and assembly tolerances.

There is a second 97 mm layout for the **50 × 34 × 5 mm** nominal size
of [Accuswiss 25551](https://www.accuswiss.ch/en/Akku-503450-053450-3.7V-1000mAh-Li-Polymer-JST-GH-1.25mm-Stecker/25551).
The supplier lists a protected 1,000 mAh pack with a JST-GH plug, 0.5 A
continuous and 1 A peak. That peak is not a continuous rating. The listing
gives approximate dimensions. Verify the maximum wrapped dimensions, mating
part, pinout, lead geometry, charge limits and required peak duration.
At its nominal size the pocket restores the full 1.40 mm of bearing under
Up and the ±0.60 mm fence allowance. The smooth wall measures 1.207 mm at
its thinnest cut and the seated J3 proxy clears by 0.619 mm. Do not mix
front and rear variants. Each has a different front stop and matching fence.

The [study caps](tools/study_cap_motion.py) keep the visible white crowns.
The original Menu cap stopped short of switch contact at the intended
travel, and its flange could pass through the retaining lip. The other
posts reached the fixed switch shoulders during a press. The study adds
0.60 mm to the length and width of the hidden Menu flange and uses
Ø1.20 × 0.41 mm posts on all eight. Sweeps include guide clearance and
an assumed 0.15 mm radial board translation at the housing. This older
shell lacks the locating pins assumed in that check. The minimum modelled
shoulder margin is 0.112 mm. The nominal stack leaves only 0.01 mm of
travel past actuation. Verify the switch height, feel and allowable
overtravel with physical parts. Tilt, board rotation and flex remain open.

Use the [power budget](../../../firmware/pocket_card/POWER.md) to compare
the sizes. The remaining dimensions and the offline viewer below describe
the 93 mm Rev D reference.

To reproduce either 97 mm assembly, run from the case directory after
the [Rev D rebuild](#files-and-rebuild), with `study` and `cad` still
set. In the archived bundle the module file is in `Checks/`. Use separate
output directories and a new process per variant. Add `--front93` with
the corrected 93 mm front STEP to include that face in the cap checks.

```sh
study97="$study/height-97"
python -B tools/study_pack_height.py --width 50 --parts "$cad" \
  --module "$study/mod.npz" --out "$study97/nominal50"
python -B tools/study_pack_height.py --width 52 --parts "$cad" \
  --module "$study/mod.npz" --out "$study97/envelope52"
```

## What to look at

Open `Wiring.html` in the Rev D study bundle with a WebGL 2 browser. It
works offline. Select a cable to trace its ends. Drag to turn, scroll or
pinch to zoom and press Escape to reset. Enable **Rear shell** to see
the screws. The **Support rail** highlight marks an integral rib in
the rear. The colours identify circuits in the viewer only. Use the
pin map and a continuity check to identify physical leads.

The earlier `Pocket.html` viewer still illustrates the exterior finish.
Its internal views predate the Rev D rail, H1 recess and smaller dummy.

All eight caps and the Power and Mute tips are white. The front is violet
and the back is ivory. Leave the bezel, engraved wordmark, character, arrows and
legends in the front shell material. No paint fill or inserts are needed.
Changing this finish leaves the part geometry and clearances unchanged.

The PuzzlePocket lettering uses the game engine’s pixel alphabet. The
Action cap is convex and Undo is dished. Mute has two grooves to distinguish
it from the smooth Power slider by touch. Check the labels in room light on
a physical sample, especially Restart and Menu.

The wrap uses 54 rounded front pieces, including ten new returns to
the split. The front bevels retain at least
1.30 mm of smooth plastic around the adjacent button holes. They stand
0.30 mm proud, bringing the width across the grips to 90.60 mm. The base
measures 90 × 93 mm. The curved back, control positions, display opening,
controller board and fastening points stay in place.

## Harness and supports

Layout dimensions are millimetres from the upper left viewed through the
front. Y increases towards the slide switches. In assembly STEP files and
`paths.json`, Y is measured from the switch end and Z is negative towards
the rear.

| Leads | Route to inspect |
|---|---|
| J1 to P4, four | I²C turns back between the display edge and the continuous support rib. |
| J2 to P3, one | Interrupt uses pin 1 only. Its controller plug faces the speaker cutout. |
| J3 to dummy, two | Leads cross the right fence through the opening at Y 72.5–82.5. |
| J4 to JP1, two | Switched power exits to the right, doubles back and runs to the upper side-entry socket. |
| Speaker to JP3, two | The leads leave the lower tabs and turn into the vertical socket. |

**Controller support.** Both rears have a continuous 1.4 mm rib at
X 9–60.8, Y 57–58.4. It bears on the controller behind Up, retains the
dummy and leaves a 4.5 mm bay below the display edge at Y 52.5. A
Ø4.2 mm pad at (80.5, 55.35) supports the Action end. Check for board
flex under repeated presses and trapped wires on both sides of the rib.

**H1 and P3.** Trimming the display-board overhang alone left 0.888 mm³
of the assumed P3 mate inside the rear H1 support. A rounded notch in the
study rear starts at X 66.00, extends to Y 53.70 and reaches 11.20 mm
depth. It opens through the bearing face so the rear can descend over the
seated plug. Nominal clearance is 0.393 mm. A box expanded by 0.30 mm
on every side still clears by just 0.031 mm over that straight approach.
The model assumes 1.30 mm of plug projection beyond the module socket.

The support retains 1.643 mm of stock to the Ø2.4 bore, 2.10 mm in depth
between the recess floor and screw seat, and the full 1.20 mm outer wall
around the head pocket. Controller contact area, excluding the Ø2.7 PCB
hole, falls from 38.04 to 37.16 mm². The captive nut is in the front
shell. Its loading chute now has the Q1 relief described above. Check
clamp strength and cracking on a sample.

**Harness limits.** The seated check covers eleven round conductors and
eight simplified plug envelopes against the two boards, both shells,
fasteners, speaker and inert pack. It compares conductors with each other
and trims the immediate exit at each attached plug. The smallest sampled
gaps include 0.120 mm from the speaker leads to the front, 0.123 mm from
the interrupt lead to the rear and 0.155 mm between the interrupt and bus
leads. The separate solid sweep finds 0.350 mm minimum between each
incoming controller plug and other headers on the loose board. No
manufacturing allowance is included in these numbers.

Confirm P3 and P4 identities, pin order, actual projections, insulation
diameters, minimum bend radii, crimp exits, slack and latch access using
unpowered samples. In particular the JP3 turn assumes a 0.52 mm centreline
radius. Fit the plugs with the boards loose, then check seating, closing
and reopening without pinching or pulling a lead. The nominal check
does not simulate these operations, strain relief or assembly loads.

## Revised rear

The outer profile stays at 13.3 mm at the screen end and 15.7 mm across
the high band, 44.33 to 51.83 mm from the top. The lower taper runs into
the original bottom roll. The measurements below use
the standard and revised STEP files with the same Rev D dummy.

| Measurement in mm | Standard | Revised |
|---|---:|---:|
| Minimum sampled shoulder wall, perpendicular to the surface | 0.885 | 1.500 |
| Cell depth reserve with 0.50 expansion and ±0.30 placement | −0.1465 | +0.100 |
| Cell depth reserve at the ±0.60 fence limit, same expansion | −0.358 | +0.010 |
| Gap to the modelled lead exit, corrected socket position | 0.177 | 0.177 |

**Shoulder.** Translating the inner profile diagonally thinned the steep
part of the rise. The two new inner arcs keep the outer arc centres and
offset their radii in opposite directions. The wall is 1.50 mm across the
smooth rise in all four sampled sections. This figure excludes the side
rolls, artwork and battery relief.

**Speaker.** The previous 0.090 mm estimate used the wrong origin. The
socket centre is 43.078 mm from the switch edge, hence 49.922 mm from the
top. Measuring the connected housing in the assembled display mesh
confirms the location. The placement sweep covers ±0.30 mm simultaneously
in X and Y, a 5.70 mm mated stack and a further 0.80 mm for the leads.
The shortest gap is 0.191 mm with the nominal PCB rear depth of 7.500 mm,
or 0.177 mm using the original preview depth of 7.515 mm. No socket
recess was needed. The allowance does not simulate the actual wire bend.

**Display board.** The H1 support originally reached 0.35 mm across the
display PCB. Its local step now leaves 0.30 mm there. The study also
allows 0.15 mm at the upper corners. This covers 0.10 mm of radial post
play with 0.05 mm to spare, keeping at least 0.50 mm of mating lip. The
hidden P2 UART recess keeps 1.23 mm of wall in the upper roll. The USB
jambs flare on the inside, retaining a 0.80 mm outer rim and the original
external opening.

The finished STL probe seats the module at X 2, Y 2.5 and rear Z −7.50.
It checks all 337,253 vertices at nominal placement, selected edge and
deep features at 0.10 mm cardinal shifts, and local offsets of −0.10 mm
in X and ±0.30 mm in Y at JP1, P2 and USB. Nominal USB clearance is
0.240 mm, falling to 0.072 mm in the local test. P2 retains at least
0.199 mm in that test. The larger offsets describe socket uncertainty.
The post holes only allow the full board 0.10 mm of radial movement.
Vertex samples can miss a crossing between triangles. The complementary
solid sweeps cover the upper corners, UART housing and USB opening.

**Pack.** Use a 50 × 30 × 5 mm inert dummy at X 9–59, Y 59–89,
Z −11.30 to −6.30. The former 34 mm dimension would occupy the harness
bay. The extra 0.50 mm depth is an assumed allowance. The local floor
relief leaves at least 1.207 mm of stock to the smooth outside. The
finished STL has only 0.010 mm reserve with the expanded box against
the fence. Verify the actual envelope, retention, lead exit and floor
before selecting a pack. No live cell is qualified by this exercise.

**Verification.** The revised rear is one valid STEP solid. The display
board, controller, front shell and fasteners show no volume overlap with
it. The revised internal cuts preserve the outside profile. Check comfort,
rocking, material strength and the actual USB cable overmould on a print.

## Face and switch review

The old openings follow the actuator’s position in the library model,
0.58 mm left of the switch centre. At the positive end of the
[PCM12’s nominal 1.50 mm travel](https://datasheet.octopart.com/PCM12SMTR-ITT-datasheet-7274995.pdf#page=2),
each tip runs 0.38 mm into the front shell. The STEP intersection measures
1.349 mm³ per tip. Recentring the openings and widening them accounts for
1.70 mm of assumed switch travel, 0.30 mm of fork play and 0.20 mm of
clearance at each end.

| Dimension in mm | Original | Study |
|---|---:|---:|
| Slot width | 5.10 | 5.60 |
| Retainer chamber width | 8.00 | 8.50 |
| Gap above the modelled actuator | 0.065 | 0.240 |
| Fork roof thickness | 0.60 | 0.60 |

Across the ±1.00 mm sweep, both tips clear the front by at least 0.20 mm,
the back by 0.40 mm and the stationary PCB geometry by 0.22 mm. The fork
touches the actuator to drive it. All eight caps clear the face at rest,
half press and the 0.35 mm stop. The four replacement meshes are closed
and all 60 case assembly solids passed individual validity checks.
The full wired STEP adds 22 solids. The swept Power and Mute tips
clear the harness by at least 36.5 mm and 8.7 mm respectively.

Before release, check a physical sample for grip comfort, legibility after
finishing, button return, slider retention and both switch detents. Check
that moving the tips to the stops does not overload the actuators. Confirm
the fastener fit, screen, speaker, battery, cables and USB plug in the
assembled enclosure. The CAD checks omit print variation, friction and
loads. Follow the Rev D hold on fabrication and battery connection.

## Earlier wired study files and rebuild

- `CAD/front.step`, `rear.step`, `power.step` and `mute.step` are the four
  matching parts. `rear-base.stl` contains the shaped rear and recessed
  brick band. `rear.stl` adds the original side artwork.
- `CAD/Pocket-assembly-wired.step` contains all 82 solids in a single
  assembly, including a display PCB outline. The populated display
  appears in the viewer and in the separate mesh check.
- `CAD/Pocket-assembly.step` contains the two shells, white controls,
  controller and fasteners. Overlay `Harness.step` for plugs and wires,
  and `payload.step` for the inert pack and speaker. The display mesh
  is separate. All use assembled millimetres.
- `plugs.step` contains the same eight envelopes used in `Harness.step`.
  `paths.json` supplies the sampled wire centrelines and radii to the
  checker. `Wire-study.csv` records assumed outside diameters, exposed
  lengths and minimum centreline radii. These lengths omit slack, contacts
  and crimps. Do not cut leads to them.
- `Checks/` contains review evidence. `Wiring-source.zip` includes
  instructions to rebuild the offline wiring viewer.

First refresh the standard exports and placed assembly with
`make pocket_card_case` from the repository root. Then run the following
from `hardware/pocket_card/case` with the Python 3.12 case environment
active, CadQuery, SciPy, NumPy and VTK installed and Blender on PATH.
The output directory below is independent of `out/order/`.

```sh
export PYTHONPATH="$PWD${PYTHONPATH:+:$PYTHONPATH}"
study="$PWD/../../../build/pocket-case-study"
cad="$study/CAD"
mkdir -p "$cad" "$study/Checks"
cp out/order/pcb_placed.step out/order/fasteners_placed.step "$cad/"
python tools/pocket_face.py --out "$cad"
python tools/pocket_mute_tip.py --out "$cad"
python tools/pocket_rear.py --out "$cad"
blender -b ../../card/case/case_updated.blend --disable-autoexec \
  --python-exit-code 1 -P tools/finish_pocket_rear.py -- --parts "$cad"
python tools/pocket_harness.py --out "$cad"
python tools/assemble_pocket_face.py --parts "$cad" --buttons white --harness
python tools/check_pocket_travel.py --front "$cad/front.step" --rear "$cad/rear.step" \
  --power "$cad/power.step" --mute "$cad/mute.step" --harness "$cad/Harness.step"
python tools/check_pocket_shoulder.py --rear "$cad/rear.step" \
  --mesh "$cad/rear.stl" --out "$study/Checks" --strict
blender -b out/order/pocket_card_complete.blend --disable-autoexec \
  --python-exit-code 1 -P tools/extract_pocket_module.py -- --out "$study/mod.npz"
python tools/check_pocket_module.py --module "$study/mod.npz" --rear "$cad/rear.stl"
python tools/check_connector_routes.py --rear "$cad/rear.step" --board "$cad/pcb_placed.step"
python tools/check_harness_clearance.py --parts "$cad" --module "$study/mod.npz"
python -m unittest test_closure_layout test_pcb_front_stop \
  test_sculpted_buttons.SculptedButtonGeometryTest test_controller_clearance \
  test_rear_profile test_rear_texture test_display_module_relief test_harness_clearance test_pocket_harness
```

The module extractor reads the existing Blender assembly without saving
it. It checks mesh counts and registration before writing the 648,765
triangles and component labels. The harness check retains the measured
display X/Y position and adjusts Z by +0.01482 mm to seat the board.
The STL probe separately registers the PCB outline to the nominal datums.

The solid check covers controller insertion and seated wire sweeps.
The mesh check includes the display, fasteners and front. Its result
should read `COMPLETE PASS (11 wires, 8 plugs)`. Omitting `--rear` in
the shoulder test selects the standard rear, which fails the strict
shoulder and expanded dummy checks.

To refresh the optional exterior views from the same matching parts,
create the output directory and run the Blender renderer.

```sh
mkdir -p "$study/Views"
blender -b out/order/pocket_card_complete.blend --disable-autoexec \
  --python-exit-code 1 -P tools/render_pocket_face.py -- \
  --parts "$cad" --out "$study/Views" --width 1360 --samples 16 \
  --views inside hero underside switches profile rear --buttons white --save
```
