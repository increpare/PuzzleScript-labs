# Puzzle Pocket compiled game library

This ESP32-S3 build runs the 99-game library tested on the LCDWiki ES3C28P.
The [existing Pocket Card firmware](../pocket_card) has its own build,
controller mapping and power management. See the [Rev D hardware notes](../../hardware/pocket_card/electronics/REV_D.md)
for the current controller study. The measurements here used the display
module over USB with no speaker connected.

## Hardware

This target is the LCDWiki ES3C28P (`FBBA0125-AAB`): ESP32-S3R8, 16 MB
flash, 8 MB OPI PSRAM, a native 240x320 ILI9341V LCD presented as a full-screen
320x240 landscape display, and an external MCP23017 for physical controls. The
onboard FT6336G is held in reset and is not an input source.

## Architecture

The board does not parse or compile PuzzleScript source. The normal workflow is:

```text
.ps source
  -> canonical native C++ compiler/optimizer on the host
  -> generated, namespaced C++ cartridges and catalog registry
  -> platform-neutral compact interpreter on the ESP32-S3
  -> Pocket Card game browser, landscape display, physical controls,
     persistence, and serial adapter
```

The wrapper uses the native engine in the repository containing this
directory. Pass `-EngineRoot` or set `PUZZLESCRIPT_LABS_ENGINE_ROOT` to use
another checkout.

The host command is currently named `export-gba`, but its output is not tied to
GBA hardware: the Pocket Card build reuses the generated cartridge plus the
compact C++ session core. It does not link the compiler, source parser, JSON
loader, solver, or search code. After every build, the wrapper checks the linker
map and fails if any of those host-only modules leaked into the firmware.

The default library is declared in `games.json`. Entries
can use `repo:` paths relative to this firmware directory or `engine:` paths for the canonical
engine checkout. Each game is exported independently and its public symbols are
namespaced before a generated registry links them into one firmware image.

The generated files live in `generated` and are ignored by
Git. They should be treated as build output, not as another handwritten engine.
Generation is content-stable, so unchanged cartridges keep their timestamps and
do not get recompiled on each build.

## Build, flash, and test

Use the Windows ESP-IDF 6.0.2 installation configured in `tools\esp-env.ps1`
and a native `puzzlescript_cpp` exporter built with 32-bit mask words.
Run the commands below from `firmware\pocket_card_compiled`. The Python
host tests use a C and C++ compiler, the native headers and the exporter
in `build-32\native\Release`.

```powershell
python -m unittest discover -s tests -p "test_pocket_card_*.py" -v
```

```powershell
# Compile the default 99-game, size-selected curated catalog and build firmware
.\tools\pocket-card.ps1 -Action build

# Build and flash (auto-detects a sole serial port)
.\tools\pocket-card.ps1 -Action flash

# Build a single-game developer/test image instead of the catalog
.\tools\pocket-card.ps1 -Action flash -Port COM5 -Game games\smoke-sokoban.ps

# Flash and exercise browsing, switching, a normal game, and the largest game
.\tools\pocket-card-browser-test.ps1 -Port COM5

# Run the on-device semantic and telemetry smoke test. This temporarily flashes
# one game, then restores the default catalog.
.\tools\pocket-card-test.ps1 -Port COM5

# Keep the single-game image after the test only when deliberately debugging it
.\tools\pocket-card-test.ps1 -Port COM5 -NoRestore

# Analyze and export a representative canonical compatibility set
.\tools\pocket-card-compat.ps1

# Exercise timed turns or NVS progress, restoring the catalog afterward
.\tools\pocket-card-timing-test.ps1 -Port COM5
.\tools\pocket-card-persistence-test.ps1 -Port COM5
```

To rescan the hand-curated `src\tests\good_games` corpus and regenerate the
smallest-first catalog, run `tools\pocket_card_sample_scan.py` with the engine
root, exporter, `puzzlescript_handheld_report`, report/catalog paths, and
`--catalog-limit 99`. The ignored JSON report records every source's compile,
compact-export, session-load, display-fit, and estimated-size result. Once a
report exists, `--reuse-report` can quickly write a different prefix for a
link-size proof without recompiling the corpus.

The native engine's `puzzlescript_cpp` exporter must already be built. If the
engine is elsewhere:

```powershell
.\tools\pocket-card.ps1 -Action build -EngineRoot C:\path\to\PuzzleScript-labs
```

### Measuring turn performance

The current build uses the compact ABI 9 exporter and runtime. See the
[ESP32-S3 measurements](docs/2026-12-20-pocket-card-performance.md) for the
hardware results and the build settings to check on older installations.
With the device at the library, run the following in the ESP-IDF environment
and substitute the board's actual port.

```powershell
python tools/pocket_card_benchmark.py --port COM4 --out tmp/before.json
# After flashing a new build, rerun with the original trace as a check.
python tools/pocket_card_benchmark.py --port COM4 --out tmp/after.json --compare tmp/before.json
```

The serial command `bench N` exercises the first board of zero-based
cartridge N. It requires the library screen and leaves progress and selection
alone. Each trial starts a fresh session and times up to 32 compact turns,
including the first turn and any pending `again` ticks. It stops on leaving
that board. Display, serial output, hashing and save writes are outside the
timed region. Use the existing `move` telemetry to measure drawing as well.

## Controls

- Physical controls use a shared I2C bus on SDA GPIO 16 and SCL GPIO 15. The
  MCP23017 is normally at `0x20`; firmware also detects `0x21` through `0x27`.
- MCP23017 GPIOA bits 0-7 are Up, Down, Left, Right, Action, Undo, Games, and
  Restart. Buttons are active-low to ground with internal pull-ups, matching
  the physical prototype.
- GPIOB bits 0 and 1 are Volume Up and Volume Down. Each press changes
  volume by five percentage points. Volume starts at 35% on every boot.
- The onboard GPIO 42 RGB LED follows the selected cartridge. An explicit
  `background_color` is used when present; otherwise firmware chooses the
  darkest nontransparent color in the compiler-resolved `Background` object.
  This also handles a `Background` property containing several differently
  named objects. Output is capped at 25% per channel, and black turns the LED
  fully off.
- Arrow buttons: move.
- `A`: action; on the title screen it starts the game.
- `U`: undo.
- `R`: restart the current level. Like undo, it activates on a normal press.
- `G`: return to the game library from any game.

The library uses Up/Down to select a game, Left/Right to jump one complete
eight-row page, and `A` to launch it. The heading shows the current position
(for example, `37/99`). A conventional blue pie chart shows lifetime
completion, and an orange medal replaces it after completion. The current
catalog is the first 99 eligible games
from the hand-curated `src\tests\good_games`
corpus selected by the compact exporter's `estimated_rom_input_bytes`, then
presented alphabetically by display title (case-insensitive, with cartridge ID
as the duplicate-title tie-breaker). No filename/title deduplication or content
heuristic is applied: membership in `good_games` is the curation boundary.

The library chrome tiles the supplied 5x5 brick motif at 4x scale, using
`#0f192a` for dark cells and `#162339` for light cells. `Puzzle-Pocket` is drawn
in `#ffa500` with a two-pixel dark drop shadow; the selected-row frame and
completion medal use the same orange. Completion pies use the scrollbar blue.
The position/action line and author credit use
`#ae81ff`. Game rows retain their own compiler-resolved background artwork and
foreground/background text colours. Rows sit inside a black panel: its outer
1-pixel margin remains black while the selection outline occupies the next
pixel, leaving the complete orange right edge visible before a 1-pixel black
scrollbar separator. The scrollbar thumb shows the currently visible section
of the complete catalog. It retains the Windows 3.1-style raised 16-pixel arrow
buttons, dithered trough, and beveled thumb, now using only `#428bdd` for light
and `#0f192a` for dark.

Titles that do not fit end in an ellipsis. If a clipped row remains selected
for 750 ms, its title begins a slow character-step marquee and pauses at both
ends. Launching a game records it as the current cartridge; returning to the
library keeps that selection, and the same game is selected again after reboot.

Holding an arrow repeats it using `key_repeat_interval` (150 ms by default).
Holding `A` also repeats during play unless the game declares
`norepeat_action`. Title, message, and browser actions remain edge-triggered so
one held press cannot skip through multiple screens. If saved progress exists,
Up/Down selects New Game or Continue on the title screen.

On a win, the compact runtime now mirrors vanilla JavaScript PuzzleScript's
`timer / 1000 > 0.5` transition: the solved board remains visible for just over
500 ms before the next level loads. Gameplay, automatic realtime/`again` ticks,
and physical-button repeats are suppressed during that interval, including
held inputs that would otherwise spill into the next level.

The display renders the cartridge's actual object sprites and palettes, plus
title and message screens. Text screens use PuzzleScript's canonical 34x13
terminal layout, 6x13 cells, and 5x12 font: wrapped/centered messages, centered titles,
right-aligned author credits, metadata-aware control hints, animated menu
selection, and the original 300 ms title / 150 ms message confirmation delays.
The physical labels replace the desktop key names (`A` action, `B` undo, hold
`R` restart). The 204x169 terminal block uses the largest whole-number scale
that fits the panel (1x), keeping every source pixel square and identically
sized. It is centred with 58-pixel side margins and 35/36-pixel vertical
margins; the game background still fills the complete 320x240 surface. The
panel is rotated 90 degrees counter-clockwise.
`flickscreen` and `zoomscreen` metadata are honored.

The USB serial line protocol accepts `move up`, `move down`, `move left`,
`move right`, `action`, `undo`, `restart`, `browser`, `games`, `select N`,
`state`, `profile`, `bench N`, `render`, `screen`, `art`, `input`, `ambient`,
`audio`, `volume N`, `sound N`, `erase save`,
`erase progress`, `reboot`, and `ping`. `erase progress` is a diagnostic that
clears only the selected cartridge's record. `screen` prints the normalized
34x13 title or message rows for hardware-independent layout checks.
Responses are structured `key=value` text lines.

The `input` command reports `touch=disabled`, the detected MCP23017 address,
raw `gpio_a`/`gpio_b` values, and the debounced button mask. With no buttons
pressed both raw GPIO values should normally be `0xff`.

The `ambient` command reports the selected cartridge, color source, raw BGR555
color, capped RGB output, GPIO, and driver status.

## Sound effects

The standard build packs the exported 16 kHz, 16-bit mono WAVs into
`generated/pocket_audio.bin`. The current catalog has sound in 93 of 99
games. The bank shares samples across games and stores 217 distinct seeds
in 827,904 bytes including the index, down from 2,195,436 bytes. Effects
remain pre-rendered. The mixer decompresses only the active sounds on
the second core, 64 samples (4 ms) at a time. Each block uses lossless
Rice coding of sample differences or raw PCM if that is smaller. There
is no per-game synthesis or sample cache to fill at launch. The mixer
plays up to eight voices, replacing the oldest if necessary. Opening
the library stops game audio.

The [ES3C28P pin map](https://www.lcdwiki.com/2.8inch_ESP32-S3_Display#ESP32_Pin_Parameters)
routes the ES8311 control interface to the same I²C bus as the buttons.
MCLK, BCLK, WS and the ESP32's data output use GPIO 4, 5, 7 and 8.
GPIO 1 goes low to enable the amplifier after DAC setup. The firmware
duplicates mono samples on both I²S channels. Connect an external speaker
to hear the result. If the codec is absent, games still run silently.

Use `audio` to check readiness and the last sound seed. The `max_mix_us`
and `max_voices` fields show the longest block render and highest number
of simultaneous voices since boot. Set `volume 0`
to mute or choose a percentage up to 100. From the library, `sound 60661308`
plays the start sound from 2D Whale World. To check a build without a
speaker, leave the library idle and run the following from the ESP-IDF
environment. This plays every effect at the current volume.

```powershell
python tools/pocket_card_audio_check.py --port COM4
```

The check compares the count and cumulative CRC32 of non-silent stereo
blocks in the I²S transmit completion callback with the expected PCM
from the local WAVs. It also checks for dropped or missing events and
write errors. This verifies digital playback up to the I²S transmitter.
The analog output and speaker still need a listening test.

## Compatibility boundary

This is now the compiled PuzzleScript runtime path, rather than the original
five-symbol Sokoban shim. It supports compiled rules and win conditions,
multiple playable and message levels, title/message transitions, action, undo,
restart, interval-delayed `again`, `realtime_interval`, checkpoints,
deterministic RNG state, sprites, palettes, viewport metadata, metadata-driven
button repeat, the vanilla half-second solved-board pause, and word-wrapped
message punctuation.

NVS holds up to 128 source-hash-scoped game records, so every catalog game
retains an independent resumable level, lifetime best level, and completion
medal; a changed cartridge cannot consume an old record. Choosing New Game
clears only the resumable checkpoint. Best percentage and completion survive
new runs and reboots. Existing progress-table and legacy single-save records
are migrated in place. A separate source hash remembers the last launched game.
The title screen offers New Game and Continue whenever a checkpoint exists.

The drawable playfield is the full 320x240 landscape display. A level can show
at most 320x240 cells at one LCD pixel per cell; at the source sprite resolution
of 5x5, up to 64x48 cells fit without scaling below one source pixel. Larger
logical levels can still work when their `flickscreen` or `zoomscreen` viewport
fits.

Remaining gaps before claiming universal PuzzleScript compatibility include
externally supplied title images, scanline presentation,
`throttle_movement`, hot-loading new cartridges without a firmware rebuild, and
much broader on-device corpus validation. The current compact exporter also caps each source sprite at 32
total pixels and undo history at 32 snapshots. Its generated rule code still
uses dynamic C++ containers, so each substantially larger game needs an export
diagnostic and on-device memory test.

`pocket-card-compat.ps1` currently analyzes 13 games containing 55 board levels
and 27 text levels. All 13 compile, export, and fit the 320x240 playfield without
a degraded level. This set covers ordinary Sokoban rules, action/no-action,
messages, `again`, realtime ticks, flickscreen, zoomscreen, and a near-limit
149-object cartridge. The generated JSON report and cartridges are ignored
build artifacts under `compat`.

The full curated `src\tests\good_games` scan analyzes 178 sources. On
2026-07-14, all 178 compiled, exported to the compact profile, and loaded every
level into a session; 177 are eligible and fit the 320x240 display directly or
through declared viewport metadata. `BIAXIAL INVASION OF SATURN.txt` is the
sole exclusion because a board degrades at this display limit.

Sorting the 177 eligible exports by estimated generated ROM input and linking
successively gave a maximum prefix of 99 in July 2026. That build's
executable text is `0x7edc98`, leaving 74,568 bytes in the ESP32-S3's fixed
`0x7fffe0` mapped instruction region. The earlier proof build that added the
100th game, Legend of Zokoban, already overflowed by 41,744 bytes before later
shared UI/runtime additions. Larger curated games remain available for
single-game or smaller custom-catalog images.

## Known-good result

On 2026-07-14 the 99-game curated firmware was built, flashed to COM5, and
hash-verified. Live validation enumerated the complete alphabetic library from
`15 push pull levels` through `You Complete Me`, wrapped at both ends, and
launched 2D Whale World, Bouncers, and You Complete Me. The serial test also
confirmed the compiler-resolved Background/Player art on multiple browser
pages, 25%-capped metadata and Background-object LED colours, the centred
34x13 title/message screens and confirmation delays, and the physical-input
configuration (`MCP23017` at `0x27`, idle ports `0xff`, touch disabled). The
library heading is `Puzzle-Pocket`. The same pass verified eight-row paging,
ellipsis-to-marquee title behavior, progress diagnostics, and restoration of
the last launched game after reboot.

Dedicated two-level, realtime, and `again` fixtures also verified that a win
reports `win_pause=1` while the final board is still present, ignores input,
and advances on a separate `kind=win` tick. The observed automatic-pause times
were 0.500 s for realtime and 0.516 s for `again` (the serial move fixture,
which included an extra ignored-input redraw, observed 0.579 s).

The persistence fixture separately verified a 50% checkpoint, New Game
retaining that lifetime best, Continue resuming level two, promotion to a 100%
medal at final completion, and that medal surviving both reboot and another
new run. Its two solved-board pauses, including serial redraw overhead, were
0.641 s and 0.640 s.

- 99-game firmware application: 9,023,712 bytes (`0x89b0e0`) in the single
  `0xff0000` factory partition.
- Executable text: `0x7edc98` of the ESP32-S3's `0x7fffe0` mapped instruction
  region, leaving 74,568 bytes; the earlier 100-game proof build had already
  failed by 41,744 bytes before subsequent shared additions.
- Bouncers free heap: 8,288,676 bytes; free PSRAM: 8,193,544 bytes.
- Final-cartridge free heap: 8,286,076 bytes; free PSRAM: 8,195,592 bytes.
- Main-task stack headroom: 3,264 bytes in both launch profiles.
- Decorated browser frames observed during paging/marquee checks: 59.9-69.9 ms.

### Earlier 80-game development history

On 2026-07-14 the physical-control-only landscape firmware was built, flashed,
and queried on the attached card. Runtime telemetry reports a full-screen
`320x240` LCD surface with `rotation=ccw`, the FT6336 held disabled, and the
MCP23017 healthy at `0x27` with idle `gpio_a=0xff` and `gpio_b=0xff`. The browser
test enumerated all 80 cartridges and completed its launch/switch/profile pass.
The display's physical viewing direction and individual switch actuation remain
manual checks because the host cannot see the panel or press the controls.

After the first landscape transform was visually reported in the wrong
direction, the panel transform was flipped 180 degrees from `0x68` to `0xa8`.
The catalog registry was also changed to case-insensitive title order. The
replacement image was flashed and hash-verified; live validation confirmed all
80 titles in order from 2D Whale World through Zen Puzzle Garden, retained save
markers by source hash, and reported the new `panel_madctl=0xa8` transform.

The GPIO 42 ambient LED continuation was then built and flashed on 2026-07-14.
Live diagnostics confirmed the WS2812 driver initialized successfully, 2D Whale
World's explicit orange resolved to `(60,35,13)`, Block Faker's explicit white
was capped at `(64,64,64)` in both the browser and title screen, and Blank's
missing metadata fell back to its black `Background` object and turned the LED
off. The full browser launch/switch/profile test still passed afterward.

The vanilla text-screen continuation was also built, flashed, and exercised on
2026-07-14. The final layout preserves the original 6x13 cell proportions in a
pixel-perfect, centred 204x169 block at 1x integer scale. Live `screen` output
confirmed the full 34x13 Block Faker title,
right-aligned author credit, hardware-specific controls, animated Bouncers
start row, centered introductory message, visible `A to continue` prompt, and
prompt removal during the 150 ms close delay. The complete 80-game browser,
input, ambient, launch, message, and memory-profile pass succeeded; the main
task retained at least 3,920 bytes of stack in that run.

Earlier on 2026-07-14 the portrait catalog firmware with combined
touch/MCP23017 input was built, flashed, and queried on the attached card. The
expander responded at `0x27`
(rather than the conventional `0x20`) with idle `gpio_a=0xff` and
`gpio_b=0xff`; touch and LCD initialization also remained healthy. The browser
test enumerated all 80 cartridges and completed its launch/switch/profile pass.
Individual switch actuation remains a manual check because the host cannot
physically press the controls.

The final browser firmware was flashed and exercised on the physical board on
2026-07-14. It boots into the 80-game library, wraps from entry 1 to entry 80,
launches and switches between cartridges, preserves independent save markers,
and returns to the library with `G`. Automated hardware validation enumerated
all 80 entries and launched Simple Block Pushing Game, Bouncers, and the final
Rigid Body fixture with the ILI9341 renderer explicitly verified active.

Each library row now tiles the compiler-resolved `Background` sprite at 2x,
draws the first object in the compiled Player mask at the nearest integer scale
to the outlined text height, and uses the game's foreground/background colors
for the label and its one-pixel outline. The resolved Background object ID is
precomputed into the cartridge registry (two bytes per cartridge), then shared
with the ambient LED fallback. On-device diagnostics confirmed that Bouncers'
`Background = Bg or HudBG` property selects `bg`, while its Player property
selects `selection`. A decorated browser navigation frame measured 86.4 ms.

- 80-game firmware application: 8,934,144 bytes (`0x885300`) in the single
  `0xff0000` factory partition.
- Executable text: `0x7f2458` of the ESP32-S3's `0x7fffe0` mapped instruction
  region; the 81-game proof build fails by 212,432 bytes.
- Bouncers free heap: 8,349,828 bytes; free PSRAM: 8,193,544 bytes.
- Final-cartridge free heap: 8,366,212 bytes; free PSRAM: 8,209,928 bytes.
- Full PSRAM-backed framebuffer flush during the validation run: approximately
  46-67 ms.
- The 153.6 KB LCD framebuffer is DMA-capable PSRAM with an internal-RAM
  fallback, preventing large catalog globals from starving the display.

The original single-game semantic baseline remains:

On 2026-07-13, `games\smoke-sokoban.ps` was compiled by the canonical C++
engine, flashed to the attached board, and solved through the generated push
rule with two right inputs. The user also confirmed the LCD and touch controls
working visually.

- Firmware application: 306,032 bytes in the earlier 7 MB application partition.
- Free heap after startup: 8,512,044 bytes.
- Free PSRAM after startup: 8,369,432 bytes.
- Main-task stack headroom: 6,064 bytes.
- Measured ordinary turn: 694 us; winning turn with NVS cleanup: 3,347 us.
- Full LCD flush: approximately 36.6-39.9 ms.
- Realtime fixture: two separately scheduled 100 ms ticks to win.
- Again fixture: three separately scheduled 50 ms ticks to win.
- Persistence fixture: save, reboot, Continue to level 1, then New Game to
  level 0, all verified on the physical board.
