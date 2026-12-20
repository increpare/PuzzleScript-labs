import json
import math
import struct
import sys
import tempfile
import unittest
import wave
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import pocket_card_audio as audio


class PocketCardAudioTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.generated = Path(temp.name)

    def manifest(self, *games):
        entries = [{"id": name, "sound_seed_count": count} for name, count in games]
        (self.generated / "catalog_manifest.json").write_text(
            json.dumps({"schema_version": 1, "cartridges": entries}), encoding="utf-8"
        )

    def wav(self, folder, seed, samples, rate=16000):
        path = self.generated / "cartridges" / folder / "audio" / f"seed_{seed}.wav"
        path.parent.mkdir(parents=True, exist_ok=True)
        with wave.open(str(path), "wb") as file:
            file.setparams((1, 2, rate, 0, "NONE", "not compressed"))
            file.writeframes(struct.pack(f"<{len(samples)}h", *samples))
        return path

    def test_lossless_sorted_aligned_bank_uses_only_active_cartridges(self):
        self.manifest(("alpha", 2), ("beta", 2))
        self.wav("00-alpha", 10, [60, -1])
        self.wav("00-alpha", -7, [-32768, 0, 32767])
        self.wav("01-beta", 10, [60, -1])
        self.wav("01-beta", 2, [60, -1])
        self.wav("00-stale", 10, [44])
        self.wav("02-beta", 11, [44])
        # The first stream uses raw PCM. The next two seeds share the same
        # Rice stream (order 0, k = 5). Each stream ends in one padding byte.
        expected = (
            struct.pack("<4sIII", b"PPR1", 16000, 3, 64)
            + struct.pack("<iII", -7, 52, 3)
            + struct.pack("<iII", 2, 60, 2)
            + struct.pack("<iII", 10, 60, 2)
            + struct.pack("<Bhhhx", 0xFF, -32768, 0, 32767)
            + bytes.fromhex("05 88 07 00")
        )
        audio.write_audio_bank(self.generated)
        self.assertEqual((self.generated / "pocket_audio.bin").read_bytes(), expected)
        self.assertEqual(audio.read_sounds(self.generated)[10], struct.pack("<hh", 60, -1))

    def test_single_game_and_silent_rebuild(self):
        self.manifest(("test", 1))
        self.wav("00-test", 36, [-23])
        expected = struct.pack("<4sIIIiII", b"PPR1", 16000, 1, 64, 36, 28, 1) + bytes.fromhex("04 6c 00 00")
        self.assertEqual(audio.build_audio_bank(self.generated), expected)
        self.manifest(("silent", 0))
        self.assertEqual(audio.build_audio_bank(self.generated), struct.pack("<4sIII", b"PPR1", 16000, 0, 64))

    def test_raw_block_updates_history_for_next_predictor(self):
        raw = struct.pack("<hh", -32768, 32767) * 32
        # The last raw sample predicts the entire next block exactly.
        pcm = raw + struct.pack("<h", 32767) * 64
        self.assertEqual(audio.encode_pcm(pcm), b"\xff" + raw + b"\x10" + b"\xff" * 8)

    def test_ramp_keeps_history_across_byte_aligned_blocks(self):
        # The second differences of a ramp are zero after the first change.
        # The first 66 encoded bits occupy nine bytes, followed by a new tag.
        self.assertEqual(
            audio.encode_pcm(struct.pack("<128h", *range(128))),
            bytes.fromhex("20 f9 ff ff ff ff ff ff ff 03 20 ff ff ff ff ff ff ff ff"),
        )

    def test_fifth_order_predictor_in_a_partial_block(self):
        samples = [0] * 64 + [math.comb(n, 4) for n in range(32)]
        self.assertEqual(
            audio.encode_pcm(struct.pack("<96h", *samples)),
            bytes.fromhex("00 ff ff ff ff ff ff ff ff 50 cf ff ff ff 03"),
        )

    def test_conflicting_shared_seed(self):
        self.manifest(("alpha", 1), ("beta", 1))
        self.wav("00-alpha", 15, [1])
        self.wav("01-beta", 15, [-1])
        with self.assertRaisesRegex(ValueError, "conflicting audio for seed 15"):
            audio.build_audio_bank(self.generated)

    def test_missing_and_invalid_sounds_fail_during_generation(self):
        self.manifest(("alpha", 1))
        with self.assertRaisesRegex(ValueError, "expected 1 sound files"):
            audio.build_audio_bank(self.generated)
        self.wav("00-alpha", 17, [2], rate=22050)
        with self.assertRaisesRegex(ValueError, "16000 Hz"):
            audio.build_audio_bank(self.generated)
        path = self.wav("00-alpha", 17, [1, 2])
        path.write_bytes(path.read_bytes()[:-2])
        with self.assertRaisesRegex(ValueError, "truncated PCM"):
            audio.build_audio_bank(self.generated)


if __name__ == "__main__":
    unittest.main()
