"""Run the production Pocket Card renderer against an in-memory ILI9341."""

import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
ENGINE = Path(os.environ.get("PUZZLESCRIPT_LABS_ENGINE_ROOT") or
              ROOT.parents[1])


class PocketCardRenderTests(unittest.TestCase):
    def test_lcd_matches_full_redraw(self):
        include = ENGINE / "native/include"
        if not (include / "puzzlescript/gba.h").is_file():
            self.skipTest("Set PUZZLESCRIPT_LABS_ENGINE_ROOT to the native engine checkout")
        cc = (shutil.which("cc") or shutil.which("gcc") or shutil.which("clang")
              or shutil.which(r"C:\msys64\mingw64\bin\gcc.exe"))
        if not cc:
            self.skipTest("A host GCC or Clang is required")

        with tempfile.TemporaryDirectory() as tmp:
            # Only the ESP-IDF headers are mocked. Their stand-ins are in the C fixture.
            for name in (
                "driver/gpio.h", "driver/i2c_master.h", "driver/spi_master.h",
                "esp_check.h", "esp_err.h", "esp_heap_caps.h", "esp_lcd_io_spi.h",
                "esp_lcd_panel_io.h", "esp_log.h", "freertos/FreeRTOS.h",
                "freertos/semphr.h", "freertos/task.h",
            ):
                header = Path(tmp) / name
                header.parent.mkdir(exist_ok=True)
                header.touch()
            binary = Path(tmp) / "pocket_card_render.exe"
            env = os.environ.copy()
            env["PATH"] = str(Path(cc).parent) + os.pathsep + env["PATH"]
            subprocess.run([
                cc, "-std=c11", "-I", tmp, "-I", include, "-I", ROOT / "main",
                ROOT / "tests/pocket_card_render.c", "-o", binary,
            ], cwd=tmp, env=env, check=True)
            subprocess.run([binary], cwd=tmp, env=env, check=True, stdout=subprocess.DEVNULL)


if __name__ == "__main__":
    unittest.main()
