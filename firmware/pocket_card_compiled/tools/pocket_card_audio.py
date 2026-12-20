#!/usr/bin/env python3
"""Pack exported PuzzleScript sounds into a memory-mapped Pocket Card bank.

PPR1 is little-endian. The header holds magic, rate, seed count and block size
in frames. Entries (signed seed, absolute byte offset, decoded frame count)
are sorted by seed for binary search. Each four-byte-aligned stream stores
the original PCM16 losslessly using fixed predictors and Rice coding.
"""

from __future__ import annotations

import argparse
import itertools
import json
import struct
import wave
from pathlib import Path


RATE = 16000
BLOCK_FRAMES = 64
HEADER = struct.Struct("<4sIII")
ENTRY = struct.Struct("<iII")


def read_pcm(path: Path) -> bytes:
    try:
        with wave.open(str(path), "rb") as wav:
            if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (1, 2, RATE):
                raise ValueError(f"{path}: expected mono 16-bit PCM at {RATE} Hz")
            frames = wav.getnframes()
            pcm = wav.readframes(frames)
    except (wave.Error, EOFError) as error:
        raise ValueError(f"{path}: invalid WAV file") from error
    if not frames or len(pcm) != frames * 2:
        raise ValueError(f"{path}: empty or truncated PCM")
    return pcm


def read_sounds(generated: Path) -> dict[int, bytes]:
    """Load reference PCM by seed, independent of the on-device encoding."""
    manifest = json.loads((generated / "catalog_manifest.json").read_text(encoding="utf-8"))
    sounds: dict[int, bytes] = {}
    # Other folders can belong to previous builds kept as a compile cache.
    for index, game in enumerate(manifest["cartridges"]):
        directory = generated / "cartridges" / f"{index:02d}-{game['id']}" / "audio"
        files = list(directory.glob("seed_*.wav"))
        expected = game["sound_seed_count"]
        if len(files) != expected:
            raise ValueError(f"{directory}: expected {expected} sound files, found {len(files)}")
        for path in files:
            seed = int(path.stem.removeprefix("seed_"))
            if path.stem != f"seed_{seed}" or not -(2**31) <= seed < 2**31:
                raise ValueError(f"{path}: invalid int32 sound seed")
            pcm = read_pcm(path)
            if sounds.setdefault(seed, pcm) != pcm:
                raise ValueError(f"{path}: conflicting audio for seed {seed}")
    return sounds


def encode_pcm(pcm: bytes) -> bytes:
    """Encode one effect. Only the start of the effect resets predictor history."""
    frames = len(pcm) // 2
    values = struct.unpack(f"<{frames}h", pcm)
    # Compute orders 0 to 5 over the whole effect, including any raw blocks.
    # Zigzag maps 0, -1, 1, -2, ... to unsigned 0, 1, 2, 3, ...
    residuals = []
    for order in range(6):
        if order:
            values = [x - prev for x, prev in zip(values, itertools.chain((0,), values))]
        residuals.append([(x << 1) ^ (x >> 31) for x in values])

    stream = bytearray()
    for start in range(0, frames, BLOCK_FRAMES):
        end = min(start + BLOCK_FRAMES, frames)
        size = end - start
        # A tie favors raw PCM, then lower predictor orders and smaller k.
        best_bits, tag = 16 * size, 0xFF
        for order, row in enumerate(residuals):
            block = row[start:end]
            total = sum(block)
            center = (total // size).bit_length()
            for k in range(max(0, center - 2), min(16, center + 1)):
                # Shifting the sum instead of individual values adds at most
                # size - 1 carries. Skip a scan if even the lower bound loses.
                if size * k + (total >> k) + 1 >= best_bits:
                    continue
                cost = size * (1 + k) + sum(value >> k for value in block)
                if cost < best_bits:
                    best_bits, tag = cost, (order << 4) | k
        stream.append(tag)
        if tag == 0xFF:
            stream.extend(pcm[2 * start:2 * end])
            continue

        # Pack LSB-first: unary zero run, stop bit, k low bits. Each block
        # starts at a byte boundary, even when the previous block ends mid-byte.
        order, k = divmod(tag, 16)
        mask = (1 << k) - 1
        bits = pos = 0
        for value in residuals[order][start:end]:
            pos += value >> k
            bits |= (1 | ((value & mask) << 1)) << pos
            pos += k + 1
        stream.extend(bits.to_bytes((best_bits + 7) // 8, "little"))
    return bytes(stream)


def build_audio_bank(generated: Path) -> bytes:
    sounds = read_sounds(generated)

    bank = bytearray(HEADER.pack(b"PPR1", RATE, len(sounds), BLOCK_FRAMES))
    bank.extend(bytes(ENTRY.size * len(sounds)))
    offsets: dict[bytes, int] = {}
    for index, (seed, pcm) in enumerate(sorted(sounds.items())):
        if pcm not in offsets:
            offsets[pcm] = len(bank)
            bank.extend(encode_pcm(pcm))
            bank.extend(bytes(-len(bank) % 4))
        ENTRY.pack_into(bank, HEADER.size + index * ENTRY.size, seed, offsets[pcm], len(pcm) // 2)
    return bytes(bank)


def write_audio_bank(generated: Path) -> None:
    bank = build_audio_bank(generated)
    output = generated / "pocket_audio.bin"
    if not output.exists() or output.read_bytes() != bank:
        output.write_bytes(bank)
    count = HEADER.unpack_from(bank)[2]
    print(f"Pocket Card audio bank contains {count} seeds in {len(bank)} bytes.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--generated", type=Path, required=True)
    write_audio_bank(parser.parse_args().generated)
