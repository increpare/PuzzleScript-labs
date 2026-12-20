"""Compile the Pocket Card mixer on the host and feed it a real PPR1 bank."""

import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import wave


ROOT = Path(__file__).resolve().parents[1]
MAIN = ROOT / "main"
sys.path.insert(0, str(ROOT / "tools"))

from pocket_card_audio import build_audio_bank


class PocketCardMixerTests(unittest.TestCase):
    def test_mix_exported_bank(self):
        cc = (shutil.which("cc") or shutil.which("gcc") or shutil.which("clang")
              or shutil.which(r"C:\msys64\mingw64\bin\gcc.exe"))
        if not cc:
            self.skipTest("A host GCC or Clang is required")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            audio = path / "cartridges/00-test/audio"
            audio.mkdir(parents=True)
            sounds = {
                -2: [32767, -32768, 0],
                5: [1000] * 130,
                9: [-500] * 130,
                12: [1000] * 130,  # shares the earlier stream
                15: [-30000, 30000] * 32 + [30000] * 64 + [30000 - i*i for i in range(24)],
            }
            for seed, pcm in sounds.items():
                with wave.open(str(audio / f"seed_{seed}.wav"), "wb") as wav:
                    wav.setparams((1, 2, 16000, 0, "NONE", ""))
                    wav.writeframes(struct.pack(f"<{len(pcm)}h", *pcm))
            (path / "catalog_manifest.json").write_text(json.dumps({
                "cartridges": [{"id": "test", "sound_seed_count": len(sounds)}]
            }), encoding="utf-8")
            binary = path / "test.exe"
            env = os.environ.copy()
            env["PATH"] = str(Path(cc).parent) + os.pathsep + env["PATH"]
            subprocess.run([
                cc, "-std=c11", "-O2", "-Wall", "-Wextra", "-Werror", "-I", MAIN,
                MAIN / "ps_mixer.c", ROOT / "tests/pocket_card_mixer.c", "-o", binary,
            ], cwd=tmp, env=env, check=True)
            subprocess.run([binary], input=build_audio_bank(path), cwd=tmp, env=env, check=True)


if __name__ == "__main__":
    unittest.main()
