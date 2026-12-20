"""Play exported effects from the library and verify completed I2S DMA blocks."""

import argparse
from pathlib import Path
import struct
import time
import zlib

import serial

from pocket_card_audio import RATE, read_sounds
from pocket_card_benchmark import request


def expected_blocks(pcm, volume, frames):
    """Recreate the dual-mono transfer, including zero padding and C division."""
    data = bytearray()
    for (sample,) in struct.iter_unpack("<h", pcm):
        scaled = abs(sample) * volume // 100
        if sample < 0:
            scaled = -scaled
        data.extend(struct.pack("<hh", scaled, scaled))
    size = 4 * frames
    data.extend(bytes(-len(data) % size))
    for offset in range(0, len(data), size):
        block = data[offset:offset + size]
        if any(block):
            yield block


def run(port, samples, seeds):
    if request(port, "state")["mode"] != "browser":
        raise RuntimeError("Return to the game library before testing audio")
    status = request(port, "audio")
    if status["ready"] != "1" or int(status["rate"]) != RATE or int(status["samples"]) != len(samples):
        raise RuntimeError(f"Device not ready or different audio bank: {status}")
    volume = int(status["volume"])
    if not volume or int(status["active"]):
        raise RuntimeError("Audio must be idle and unmuted")
    frames = int(status["block"])
    crc, sent = int(status["crc"], 16), int(status["sent"])
    initial = sent
    for index, seed in enumerate(seeds or sorted(samples), 1):
        pcm = samples[seed]
        request(port, f"sound {seed}")
        for block in expected_blocks(pcm, volume, frames):
            crc = zlib.crc32(block, crc)
            sent += 1
        # Allow the last buffer to leave the DMA ring before reading counters.
        time.sleep(len(pcm) / (2 * RATE) + 5 * frames / RATE)
        after = request(port, "audio")
        if (int(after["crc"], 16) != crc or int(after["sent"]) != sent
                or int(after["played"]) != int(status["played"]) + 1
                or int(after["last"]) != seed or after["active"] != "0"
                or any(status[k] != after[k] for k in ("volume", "errors", "dropped", "missing"))):
            raise RuntimeError(f"Seed {seed} expected sent={sent} crc={crc:08x}, got {after}")
        status = after
        if index % 20 == 0:
            print(f"Checked {index} effects", flush=True)
    print(f"Matched {len(seeds or samples)} effects at {volume}% across "
          f"{sent - initial} non-silent stereo blocks, CRC {crc:08x}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", required=True)
    parser.add_argument("--generated", type=Path, default=Path(__file__).resolve().parents[1] / "generated")
    parser.add_argument("--seed", type=int, action="append", help="Repeat to limit playback to specific seeds")
    args = parser.parse_args()
    # Compare against the exporter's PCM, so this also checks the firmware decoder.
    samples = read_sounds(args.generated)
    with serial.Serial(args.port, 115200, timeout=0.25) as port:
        run(port, samples, args.seed)
