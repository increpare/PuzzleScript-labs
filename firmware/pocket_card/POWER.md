# PuzzleScript Pocket · Idle power and timing

An ordinary untimed puzzle can sit on the same board indefinitely. The
[player](main/pocket_player.cpp) blocks on a latched control notification
or the next scheduled turn. The LCD retains the last picture and the
ambient LED keeps its colour. The backlight stays steady while the player
thinks.

## When the game runs

- A debounced press or held direction delivers input. While a level is
  waiting for an `again` turn, movement and Action cannot interrupt it.
  Menu, Undo and Restart remain accessible.
- A positive `realtime_interval` requests periodic turns. Ordinary input
  leaves the deadline alone. A pending `again` takes precedence and uses
  `again_interval` (150 ms by default). After the chain the periodic
  clock starts again. Both metadata fields are in seconds. A zero
  `again_interval` gets a 1 ms minimum.
- Menu saves the time left. Messages and completion have no timer.
  A late wake processes one timed turn. Even an already expired deadline
  yields for a scheduler tick unless a control notification is waiting.
- A separate task still reads the MCP23017 every 5 ms, including when
  J2's interrupt lead is absent. This preserves three-sample debounce,
  key repeat, mute handling and recovery after a failed read. A change
  in readability or mute can wake the player. A mute change only needs a
  redraw while Menu is showing. **Idle game time still costs power.**

The [frame cache](main/pocket_frame.hpp) uses an optional 150 KiB of PSRAM
for the last RGB565 image. It sends changed 16-row strips to the existing
DMA buffer. Without a shadow buffer it sends the full image when a redraw
is due. It never uses the shadow as a DMA source.

## Build and adjust

Use ESP-IDF with target ESP32-S3. The checkout locks 5.5.4. Use a fresh
configuration so an old bench or probe selection cannot override the player.
With that SDK activated, run from the project root.

```sh
cd firmware/pocket_card
idf.py -B build-player -DSDKCONFIG="$PWD/build-player.config" -DIDF_TARGET=esp32s3 menuconfig
idf.py -B build-player -DSDKCONFIG="$PWD/build-player.config" build
```

In **PuzzleScript Pocket Card**, select **Interactive player**.
The test builds used a temporary 5.4.4 SDK lock with the same component
versions. Neither mode was flashed.

- `CONFIG_POCKET_CARD_IDLE_DFS=y` enables [ESP-IDF dynamic frequency
  scaling](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/system/power_management.html).
  The tested configuration permits 40–240 MHz as driver locks allow.
  Automatic light sleep stays off. For a fixed-clock control build start
  from a fresh configuration and check that `CONFIG_PM_ENABLE` is off.
- `CONFIG_POCKET_CARD_BACKLIGHT_PERCENT=80` sets steady 5 kHz PWM using
  the crystal clock. The setting is duty cycle. Actual luminance and
  current need measuring. At 100 or if PWM setup fails the backlight uses
  the original full-on GPIO path. Bench mode defaults to 100.

## What was measured on the host

Run the firmware checks from the repository root.

```sh
python3 -B -m unittest -v hardware.pocket_card.electronics_pipeline.tests.test_player \
  hardware.pocket_card.electronics_pipeline.tests.test_controller
```

The [timing fixture](../../hardware/pocket_card/electronics_pipeline/tests/pocket_tick.txt)
starts a 40 ms `again` sequence on a 100 ms `realtime` tick. In variants
without periodic turns a single press starts the chain, which returns to
indefinite waiting with both default and zero `again_interval`. Tests
also exercise missed deadlines, pause and resume, a blocked input, a no-op tick,
lost reads and 12,000 unchanged control samples. The latter produce zero
new wake requests over the equivalent of one minute.

In a separate host replay of both embedded levels, 49 moves sent 2,365,440
pixel bytes against 7,526,400 for full frames at those same 49 redraws.
All 56 screen comparisons, including Menu, completion and replay, matched
an unconditional redraw. The saving of **68.6%** applies only to pixel
payload for this trace. The simulated one-minute pause after boot caused
no additional renders or transfers. These checks do not measure SPI overhead,
clock residency, physical response or battery life.

## How to decide on the case

The [design](../../docs/superpowers/specs/2026-07-12-puzzlescript-pocket-card-design.md)
asks for at least four hours at default brightness. Six hours is a comparison
target. At an illustrative 90% usable capacity, a 1,000 mAh pack allows
150 mA average for six hours. At the same draw a 750 mAh pack lasts
4.5 hours. At equal usable fraction and load the bigger pack buys one third
more time. Recalculate from measured usable capacity and whole-device
battery-side current. USB-side current and a charging-current rating cannot
answer this question.

Once the [power checks](../../hardware/pocket_card/electronics/REV_B.md#power-and-charging)
permit bench work, compare identical hardware and scenes. Start with the
previous player at full brightness, then the new one at 100% with scaling
off, at 100% with scaling on, and at 80% with scaling on. Record battery-side
voltage, charge drawn, elapsed time, mute position and visible brightness.
Use a stationary board, the same paced solution and an active timed game
as separate traces. Check short taps and mute during display transfers,
repeat timing, bus faults and PWM stability. Integrate the current over
a representative session including thinking time. Confirm runtime with
the chosen pack and load through the usable discharge range before
claiming a play time. Keep real cells out of the [fit study](../../hardware/pocket_card/case/CASE_STUDY.md).
