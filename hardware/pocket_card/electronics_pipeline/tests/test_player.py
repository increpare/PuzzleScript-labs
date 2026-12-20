"""Replay the embedded Pocket game through the player using the real runtime."""

import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from hardware.pocket_card.electronics_pipeline.paths import REPO_ROOT


class PlayerTest(unittest.TestCase):
    def test_menu_completion_and_replay(self):
        compiler = shutil.which("c++")
        if not compiler:
            self.skipTest("C++ host compiler unavailable")
        main = REPO_ROOT / "firmware/pocket_card/main"
        fixture = main / "sokoban_basic.ir.json"
        shared = REPO_ROOT / "firmware/esp32p4/main"
        native = REPO_ROOT / "native"
        simdjson = native / "third_party/simdjson"
        runtime = native / "src/runtime"
        sources = ("c_api", "compiled_rules", "core", "hash", "json",
                   "layout_metrics", "locality_survey", "simd")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            # Only the unused touchscreen repeat code depends on ESP timing.
            (root / "esp_timer.h").write_text("inline long long esp_timer_get_time() { return 0; }\n")
            message = json.loads(fixture.read_text())
            message["game"]["levels"].insert(0, {"kind": "message", "message": "Start"})
            intro = root / "intro.ir.json"
            intro.write_text(json.dumps(message))
            executable = root / "player"
            subprocess.run([
                compiler, "-std=c++20", "-DPS_MASK_WORD_BITS=32", "-DPS_INTERPRETER_OBJECT_CELL_INDEX=1",
                "-I", root, "-I", main, "-I", shared, "-I", native / "include",
                "-I", native / "src", "-I", simdjson,
                Path(__file__).with_name("player_host.cpp"),
                shared / "ps_ui_draw.cpp", shared / "ps_touch_gestures.cpp",
                *(runtime / f"{name}.cpp" for name in sources),
                simdjson / "simdjson.cpp", "-o", executable,
            ], check=True)
            # Regenerate in this folder with the native compiler:
            # puzzlescript_cpp compile pocket_tick.txt --emit-ir-json > pocket_tick.ir.json
            ticker = Path(__file__).with_name("pocket_tick.ir.json")
            # An input can start a finite chain in an otherwise untimed game.
            variants = []
            for name, interval in (("default", None), ("zero", "0")):
                data = json.loads(ticker.read_text())
                game = data["game"]
                metadata = game["metadata_map"]
                del metadata["realtime_interval"]
                if interval is None:
                    del metadata["again_interval"]
                else:
                    metadata["again_interval"] = interval
                game["metadata_pairs"] = [s for item in metadata.items() for s in item]
                game["metadata_lines"] = {k: game["metadata_lines"][k] for k in metadata}
                path = root / f"again-{name}.ir.json"
                path.write_text(json.dumps(data))
                variants.append(path)
            subprocess.run([executable, fixture, intro, ticker, *variants], check=True)
