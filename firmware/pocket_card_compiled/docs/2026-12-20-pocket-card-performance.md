# Puzzle Pocket performance on the ESP32-S3

The 99-game firmware with sound took a median **1.67 ms** to update and
draw a move in a 128-input replay, down from **49.90 ms** on the original
image. Before enabling sound the same replay took **1.63 ms**. The 95th
percentile fell from 59.91 to 6.52 ms with sound. These are device timings
from dispatch through LCD transfer completion. They exclude input polling,
debounce, serial transport and the panel's own refresh cycle.

The latest changes cut the median time to move between library entries 40
and 41 from 15.21 to **2.41 ms** over 12 inputs. In a separate test that
stepped through all 99 entries including wraparound, the median page change
fell from **56.24 to 31.69 ms** after optimizing the page redraw. The
four-game replay stayed at 1.67 ms and all 128 move results still matched.

## Optimization replay before adding audio

Each row uses 32 serial moves from the same Continue point. Repeat Right,
Left, Down, Up, Left, Right, Up, Down four times. Levels are zero-based.
All move results, including the board hashes, matched the installed image.
The table gives medians in milliseconds. Each total uses the sum for each
individual move before taking the median.

| Game and level | Original update | Optimized update | Original draw | Optimized draw | Original total | Optimized total |
|---|---:|---:|---:|---:|---:|---:|
| 2D Whale World, 3 | 1.609 | 1.348 | 48.292 | 0.911 | 49.901 | 2.260 |
| MazezaM, 1 | 0.580 | 0.191 | 49.320 | 0.297 | 49.901 | 0.487 |
| Microban x 10, 2 | 4.376 | 3.517 | 55.525 | 1.657 | 59.901 | 5.062 |
| NIGHTMARECROBAN, 1 | 0.681 | 0.398 | 49.223 | 1.073 | 49.900 | 1.471 |

Moving between library entries 40 and 41 on the same page took 15.18 ms
instead of 69.91 ms over 12 inputs. At this stage, page changes and screen
transitions still needed full draws. Opening a title took roughly 36 ms.

## Optimization rounds

1. Updated the kernel adapter to compact ABI 9, shared scratch storage
   across cartridges, and enabled direct DMA from aligned PSRAM with an
   immediate wakeup at transfer completion. Full-screen drawing still
   dominated. The replay median was 41.56 ms.
2. Compared visible cell words and text rows, composited occupied objects
   in order and sent small changed rectangles to the LCD. Sessions prefer
   internal SRAM when 64 KiB can remain free. The replay median fell to
   1.94 ms. This build introduced the separate engine benchmark.
3. Removed disabled counter bookkeeping, skipped a redundant movement-mask
   scan in 77 games, doubled the instruction cache, and redrew only affected
   rows on same-page library navigation. The replay median was 1.67 ms.
4. Assembled the seven random bytes as an integer before converting to
   double, and specialized 5×5 sprite composition. The most expensive engine
   workload, Cliched River Puzzle, fell from 64.7 to 30.3 ms per step
   compared with round two.
5. Batched isolated single-cell rules of the form
   `[ Property ] -> [ random Property ]` when the two candidates belong to
   one collision layer. The compiler checks that there are no other
   conditions, commands, rigid groups or creation/destruction sounds. It
   retains the generated scan and defers the board and index writes until
   the group finishes. It still consumes every random draw and stops on
   the first unchanged pass or at the original 200-pass limit.
6. Updated the two selection outlines and changed text spans in place.
   Page switches refresh the list, scrollbar and changed captions. A
   single expanded scanline fills repeated background tiles. The original
   renderer and the incremental renderer agreed on 4,640 host-simulated
   frames with different tile sizes, transparency and marquee positions.

In the first River Puzzle board, the water animation ran 200 passes over
35 cells per turn. The host test compares the original and batched kernels
over 2,560 steps with eight seeds and eight water counts. It checks every
cell, random state, turn flags and sound seeds, including undo and restart.

The newer GBA exporter applied unlit-LCD contrast in intermediate builds.
That mode forces black text on white, lifts colours and hides layer zero.
The final build passes `--no-lcd-contrast`. The table above uses the
corrected image. Comparing the application binaries showed identical
foreground and background colours and identical background sprites in all
99 games. All previously populated object sprites matched. The newer
exporter also filled 22 previously empty object entries across 11 games.
The font and title layout are unchanged.

## Engine benchmark across all 99 games

With the device at the library screen, run from `firmware/pocket_card_compiled`
using Python with pyserial in the ESP-IDF environment.
The [reference results](2026-12-20-pocket-card-benchmark.json) include
the three final trial times, maximum individual step, prior builds' median
trial times in microseconds, and the expected trace per cartridge.

```powershell
python tools/pocket_card_benchmark.py --port COM4 --out tmp/pocket.json --compare docs/2026-12-20-pocket-card-benchmark.json
```

Each trial loads the first board with the compact engine's default seed.
It times up to 32 calls to `ps_gba_step`, including undo recording and any
pending `again` ticks, stopping at a screen or level transition. Each trace
combines board and status hashes with turn-result flags. Hashing, rendering,
NVS and serial output are outside this timing. All three trials per game
agreed, and all 99 traces matched across builds.

| Build | Steps per pass | Sum of per-game median times |
|---|---:|---:|
| Round 2, first build with the benchmark | 3,097 | 4,878.04 ms |
| Round 3 | 3,097 | 3,585.84 ms |
| Original artwork restored | 3,097 | 2,496.62 ms |
| Uncompressed audio | 3,097 | 2,497.30 ms |
| Lossless streaming and batched random fills | 3,097 | 1,673.10 ms |

The complete workload ran 1.49× faster than the uncompressed audio build.
Cliched River Puzzle accounts for the gain. Its average step in the median
trial fell from 30.34 to **4.38 ms**, a 6.93× speedup. The other 98 games
together took 1,532.98 ms, up 0.44% from 1,526.28 ms. The longest single
step observed across all games and trials was 5.137 ms.

Compared with round two, the workload ran 2.92× faster and the median of
individual game speedups was 2.61×. The original image lacked this command,
so the four-game replay is the direct comparison with that image.

## Build and verification

Tested on COM4, ESP32-S3 revision 0.2 with 8 MB embedded PSRAM, 240 MHz CPU,
40 MHz ILI9341V SPI clock, ESP-IDF 6.0.2, and the 32-bit mask exporter.
Existing local `sdkconfig` files override defaults. Check for a 32 KiB
instruction cache, 500 Hz FreeRTOS tick and 16 KiB main stack. The loop
polls every 4 ms and retains three debounce intervals and the game's own
repeat and transition timers.

Before adding audio the application shrank from 9,038,384 to 6,789,520 bytes. Executable text
uses `0x5cbf70` of `0x7fffe0`, leaving 2,310,256 bytes. The runtime-only
link check passed. The application was written at `0x10000` and verified by
esptool. Its SHA-256 is
`444c7404d8e8777b704552784269b5f8483605903573a9a886f7a414411fc139`.

All 99 catalog entries and their reported progress matched the pre-flash
listing, including 15 resumable games. Live checks covered library wrap and
paging, Continue, undo, restart, artwork and ambient colours. The host LCD
fixture compares incremental transfers with full redraws and checks failure
recovery. The physical screen was not independently inspected. The MCP23017
was undetected before and after flashing, so physical buttons and their
debounce timing remain unverified.

## First audio build with uncompressed PCM

The first sound-enabled build was 9,013,568 bytes with 46% of the app
partition free. The standard build
reproduced the flashed application byte for byte. Its SHA-256 is
`67b2ce24e48d8fc667c3bb128e465ea0604b5ca7cfc966ede758f98cbfaca9a8`.

The four-game replay triggered 57 sounds, with zero queue drops, missing
seeds or write errors. All 128 move results still matched the original.
Library navigation took 15.21 ms. Three engine-only passes over the 99 games
matched the reference traces and took 2,497.30 ms summed over each game's
median trial. This benchmark bypasses playback. The full catalog and all
15 resumable games matched the pre-flash listing.

At 35% volume the transmit completion check matched every one of the 217
seeds in ascending order, covering 16,125 non-silent stereo blocks of
64 frames each (CRC32 `5964de3d` from boot). In a separate run, continuing
2D Whale World, moving right, undoing, repeating the move and restarting
matched the expected mix across 286 blocks (CRC32 `466b3ce1`). The move
mixed seeds 69405107 and 32823307. Mute, overlapping sounds and stopping
on return to the library also passed. No speaker was attached.

## Lossless streaming

The [sound bank](../README.md#sound-effects)
shrank from 2,195,436 to 827,904 bytes, including the seed index. The
encoder chooses the order of the sample difference and the Rice parameter
for each 64-sample block. The eight voices maintain their own decode
positions and history. No game needs to buffer its full audio at startup.

The application occupies 7,648,176 bytes. The app partition has 54% free,
while the separate executable mapping uses `0x5d1b40` of `0x7fffe0`.
The application's SHA-256 is
`03eb0691762852523294a2c6b6831890590a8182158904a1422e4406fe67b74d`.

The final firmware reproduced all 217 effects at 35% volume across 16,125
non-silent stereo blocks (CRC32 `5964de3d`). During the gameplay replay and
eight-voice stress test, the slowest mix took 0.283 ms of the 4 ms buffer
period. There were no dropped requests, missing sounds or write errors.
The speaker was disconnected, so this verifies the digital output only.
All 30 host tests passed. After flashing, all 99 catalog entries and the
15 saves still matched the original listing.

On the initial compressed build, serial requests for 20 short effects
took a median 11.93 ms on first play and 12.05 ms on repeated play to
report a completed non-silent block. These include USB polling. The
uncompressed build measured 11.88 and 11.78 ms with the same test.

## Cost of synthesizing a game's audio at launch

Keep the pre-rendered bank for this catalog. The Legend of Zokoban has the
most distinct effects (eight) and the most audio (148,033 mono frames,
9.25 seconds at 16 kHz). Its cached PCM would occupy 296,066 bytes in PSRAM.
Even the faster prototype needed several seconds to prepare it.

The temporary benchmark ran on one core of the same ESP32-S3 at 240 MHz,
with 80 MHz octal PSRAM, ESP-IDF 6.0.2 and GCC `-O2`. It allocated one
PSRAM buffer per game and generated each unique seed in ascending order.
The times include allocation, synthesis, filtering, resampling, the
exporter's mean removal, fade and peak limiting, and writing signed 16-bit
PCM to that buffer. Timers excluded sample comparison and USB output.
The benchmark ran in isolation with a 32 KiB main stack. A blocking game
launch would add these costs to the rest of the launch work.

The reference used `generateSfxrFromSeed(seed, 16000)` from the native
engine at `8ca85aad`. The prototype kept double precision for parameters
and pitch but used single precision for waveform generation and filters,
a polynomial sine approximation and integer resampling positions. The
reference reproduced the Zokoban PCM exactly. The prototype's RMS error
was 7.62 PCM units with a largest difference of 376 on the signed 16-bit
scale. Neither synthesizer ships in the Pocket firmware.

For Zokoban, the reference took **44.69 s**. The prototype took
**4.76 s**, of which 4.60 s went into synthesis, filtering and resampling
and 0.16 s into PCM preparation and storage. The three longest sounds
accounted for 91% of that cost. Zokoban figures are medians of three
trials per version. The other games each had one trial of the prototype.

| Game | Effects | PCM bytes | Faster prototype |
|---|---:|---:|---:|
| The Legend of Zokoban | 8 | 296,066 | 4.76 s |
| 2D Whale World | 7 | 246,632 | 7.58 s |
| Kettle | 7 | 57,576 | 1.13 s |
| NIGHTMARECROBAN | 2 | 22,166 | 0.35 s |

Total audio duration alone is a poor predictor of synthesis cost. In
2D Whale World the end-level effect alone took 5.39 seconds to prepare.
