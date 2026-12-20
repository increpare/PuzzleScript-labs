"""Compare the specialized kernel with the native compact rule interpreter."""

import copy
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import pocket_card_catalog as catalog

ENGINE = Path(os.environ.get("PUZZLESCRIPT_LABS_ENGINE_ROOT") or
              ROOT.parents[1])


class PocketRandomFillTests(unittest.TestCase):
    def test_fixed_point_and_random_state(self):
        exporter = ENGINE / "build-32/native/Release/puzzlescript_cpp.exe"
        game = ENGINE / "src/tests/good_games/riverpuzzle.txt"
        cxx = (shutil.which("g++") or shutil.which("clang++")
               or shutil.which(r"C:\msys64\mingw64\bin\g++.exe"))
        if not (exporter.is_file() and game.is_file() and cxx):
            self.skipTest("Requires a 32-bit mask native exporter, game corpus and host C++ compiler")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            ir = catalog.read_cartridge_ir(exporter, game)["game"]
            subprocess.run([exporter, "export-gba", game, "--out", tmp, "--no-mmutil",
                            "--no-lcd-contrast"], check=True, stdout=subprocess.DEVNULL)
            catalog.namespace_export(path, "riverpuzzle")
            source = (path / "generated_rules.cpp").read_text(encoding="utf-8")
            optimized = catalog.specialize_random_fills(source, ir)
            self.assertEqual(optimized.count("return pocket_random_fill("), 1)
            for change in ("commands", "rigid", "condition", "group", "audio"):
                altered = copy.deepcopy(ir)
                group = next(g for g in altered["rules"] if any(
                    (c.get("replacement") or {}).get("random_entity_mask") == [6]
                    for rule in g for row in rule["patterns"] for c in row))
                if change == "commands":
                    group[0]["commands"] = [["sfx1"]]
                elif change == "rigid":
                    group[0]["rigid"] = True
                elif change == "condition":
                    group[0]["patterns"][0][0]["objects_missing"] = [16]
                elif change == "group":
                    group.append(group[0])
                else:
                    altered["sfx_creation_masks"] = [{}]
                self.assertEqual(catalog.specialize_random_fills(source, altered), source, change)

            env = os.environ.copy()
            env["PATH"] = str(Path(cxx).parent) + os.pathsep + env["PATH"]
            native = ENGINE / "native"
            outputs = []
            for name, rules in (("normal", source), ("batched", optimized)):
                cpp, binary = path / (name + ".cpp"), path / (name + ".exe")
                cpp.write_text(rules, encoding="utf-8")
                subprocess.run([
                    cxx, "-std=c++20", "-O2", "-DPS_MASK_WORD_BITS=32",
                    "-DPS_INTERPRETER_OBJECT_CELL_INDEX=1", "-I", native / "include",
                    "-I", native / "src", "-I", path, "-I", ROOT / "main",
                    cpp, ROOT / "tests/pocket_card_random_fill.cpp", path / "generated_game.cpp",
                    native / "src/gba/core.cpp", native / "src/gba/rule_runtime_stubs.cpp",
                    "-o", binary,
                ], cwd=tmp, env=env, check=True)
                outputs.append(subprocess.check_output([binary], cwd=tmp, env=env))
            self.assertEqual(len(outputs[0].splitlines()), 2560)
            self.assertTrue(outputs[0] == outputs[1], "Board, flags, sound or RNG state diverged")
