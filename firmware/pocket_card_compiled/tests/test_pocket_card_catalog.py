import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import pocket_card_catalog as catalog
import pocket_card_sample_scan as sample_scan


class PocketCardCatalogTests(unittest.TestCase):
    RULES = """#include "runtime/compiled_rules.hpp"
namespace {
puzzlescript::PersistentLevelState ps_gba_level_state;
puzzlescript::Scratch ps_gba_scratch;
char ps_gba_pending_message_storage[1024]{};
ps_audio_event ps_gba_pending_audio[PS_GBA_MAX_AUDIO_EVENTS]{};
ps_audio_event ps_gba_pending_ui_audio[PS_GBA_MAX_AUDIO_EVENTS]{};
MaskWord ps_gba_pending_created[2]{};
const bool profileCompactTurn = !probeOnly && runtimeCountersEnabled();
const bool useInputSpecialization = inputSpecializationEnabled();
}
"""

    def test_only_session_storage_is_shared(self):
        source = catalog.specialize_pocket_rules(self.RULES)
        shared, local = source.split("namespace {")
        self.assertIn("inline puzzlescript::Scratch ps_gba_scratch;", shared)
        self.assertEqual(source.count("ps_gba_scratch;"), 1)
        self.assertIn("ps_gba_pending_created[2]", local)
        self.assertIn("profileCompactTurn = false;", local)
        self.assertIn("useInputSpecialization = true;", local)

    def test_unrecognized_kernel_layout_fails_before_link(self):
        with self.assertRaisesRegex(ValueError, "compact rule layout"):
            catalog.specialize_pocket_rules(self.RULES.replace("[1024]", "[512]"))

    def test_pocket_preserves_authored_colours_and_rejects_transparent_background_override(self):
        def fake_export(args, **kwargs):
            self.assertIn("--no-lcd-contrast", args)
            directory = Path(args[args.index("--out") + 1])
            directory.mkdir()
            for name in catalog.GENERATED_FILES:
                (directory / name).write_text(self.RULES, encoding="utf-8")
            # Simulate an exporter ignoring the flag.
            (directory / "gba_manifest.json").write_text(
                json.dumps({"lcd_contrast": {"applied": True}}), encoding="utf-8"
            )

        with tempfile.TemporaryDirectory() as temporary, \
                patch.object(catalog, "read_cartridge_ir", return_value={"game": {
                    "background": {"id": 0}, "objects": [{"id": 0}]}}), \
                patch.object(catalog.subprocess, "run", side_effect=fake_export):
            root = Path(temporary)
            with self.assertRaisesRegex(ValueError, "GBA contrast"):
                catalog.generate(root / "exporter", root, root, root / "generated", None, root / "a.ps")

    def test_seed_scan_requires_incremental_updates_and_no_intersection_masks(self):
        source = self.RULES + """
constexpr bool compact_turn_needs_movement_row_all_masks_0 = false;
constexpr bool compact_turn_needs_movement_column_all_masks_0 = false;
scratch.rowMovementMasks[static_cast<size_t>(y * compact_turn_movement_stride_0 + word)] |= value;
scratch.columnMovementMasks[static_cast<size_t>(x * compact_turn_movement_stride_0 + word)] |= value;
scratch.boardMovementMask[static_cast<size_t>(word)] |= value;
bool compact_turn_seed_player_movements_0() {
    compact_turn_note_movement_cell_written_0(dimensions, scratch, tileIndex, beforeMovements, movementCell);
}
if (seededInput) (void)compact_turn_rebuild_movement_derived_state_0(dimensions, scratch);
(void)compact_turn_rebuild_movement_derived_state_0(dimensions, scratch);
"""
        fast = catalog.specialize_pocket_rules(source)
        self.assertNotIn("if (seededInput)", fast)
        self.assertEqual(fast.count("compact_turn_rebuild_movement_derived_state_0"), 1)
        for variant in (
            source.replace("row_all_masks_0 = false", "row_all_masks_0 = true"),
            source.replace("column_all_masks_0 = false", "column_all_masks_0 = true"),
            source.replace("note_movement_cell_written", "unrecognized_hook"),
            source.replace("boardMovementMask", "unknownMask"),
        ):
            self.assertIn("if (seededInput)", catalog.specialize_pocket_rules(variant))

    def test_safe_identifier_normalizes_for_c_symbols(self):
        self.assertEqual(catalog.safe_identifier("Atlas Shrank!"), "atlas_shrank")
        self.assertEqual(catalog.safe_identifier("7 Rooms"), "game_7_rooms")

    def test_namespace_export_renames_public_symbols(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            for name in catalog.GENERATED_FILES:
                (directory / name).write_text(
                    (self.RULES if name == "generated_rules.cpp" else "")
                    + "ps_gba_generated_game ps_gba_generated_turn\n", encoding="utf-8"
                )
            game_symbol, turn_symbol = catalog.namespace_export(directory, "drop-swap")
            self.assertEqual(game_symbol, "ps_gba_game_drop_swap")
            self.assertEqual(turn_symbol, "ps_gba_turn_drop_swap")
            for name in catalog.GENERATED_FILES:
                source = (directory / name).read_text(encoding="utf-8")
                self.assertIn(game_symbol, source)
                self.assertIn(turn_symbol, source)
                self.assertNotIn("ps_gba_generated_", source)

    def test_catalog_resolves_repo_and_engine_sources(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            repo = root / "repo"
            engine = root / "engine"
            (repo / "games").mkdir(parents=True)
            (engine / "src" / "demo").mkdir(parents=True)
            (repo / "games" / "one.ps").write_text("title One\n", encoding="utf-8")
            (engine / "src" / "demo" / "two.txt").write_text("title Two\n", encoding="utf-8")
            path = root / "catalog.json"
            path.write_text(json.dumps({
                "schema_version": 1,
                "games": [
                    {"id": "one", "source": "repo:games/one.ps"},
                    {"id": "two", "title": "Second", "source": "engine:src/demo/two.txt"},
                ],
            }), encoding="utf-8")

            games = catalog.read_catalog(path, repo, engine)
            self.assertEqual([entry["id"] for entry in games], ["one", "two"])
            self.assertEqual(games[1]["title"], "Second")
            self.assertEqual(games[0]["source"], (repo / "games" / "one.ps").resolve())
            self.assertEqual(games[1]["source"], (engine / "src" / "demo" / "two.txt").resolve())

    def test_catalog_title_sort_is_case_insensitive_and_deterministic(self):
        games = [
            {"id": "zulu", "title": "Zulu"},
            {"id": "beta", "title": "apple"},
            {"id": "alpha", "title": "Apple"},
            {"id": "fallback", "title": None},
        ]

        ordered = sorted(games, key=catalog.catalog_title_sort_key)

        self.assertEqual(
            [entry["id"] for entry in ordered],
            ["alpha", "beta", "fallback", "zulu"],
        )

    def test_background_id_uses_compiler_resolved_property_choice(self):
        document = {
            "game": {
                "background": {"id": 3, "layer": 0},
                "objects": [
                    {"id": 3, "name": "floor"},
                    {"id": 4, "name": "water"},
                ],
            }
        }

        self.assertEqual(catalog.background_object_id_from_ir(document), 3)

    def test_background_id_rejects_missing_object(self):
        with self.assertRaisesRegex(ValueError, "not in the object table"):
            catalog.background_object_id_from_ir({
                "game": {"background": {"id": 9}, "objects": []}
            })

    def test_sample_scan_uses_only_good_games_corpus(self):
        with tempfile.TemporaryDirectory() as temporary:
            engine = Path(temporary)
            good_games = engine / sample_scan.GOOD_GAMES_CORPUS_RELATIVE
            demo = engine / "src" / "demo"
            solver = engine / "src" / "tests" / "solver_tests"
            nested = good_games / "nested"
            nested.mkdir(parents=True)
            demo.mkdir(parents=True)
            solver.mkdir(parents=True)
            (good_games / "Zulu.txt").write_text("title Zulu\n", encoding="utf-8")
            (nested / "alpha.txt").write_text("title Alpha\n", encoding="utf-8")
            (demo / "blank.txt").write_text("title Blank\n", encoding="utf-8")
            (solver / "solver_fixture.txt").write_text("title Test Fixture\n", encoding="utf-8")

            sources = sample_scan.good_game_sources(engine)

            self.assertEqual(
                [path.relative_to(good_games).as_posix() for path in sources],
                ["nested/alpha.txt", "Zulu.txt"],
            )

    def test_sample_catalog_uses_smallest_good_game_exports(self):
        result = {
            "corpus": "src/tests/good_games",
            "games": [
                {
                    "id": "large",
                    "title": "Large",
                    "author": "A",
                    "source_name": "large.txt",
                    "engine_relative_source": "src/tests/good_games/large.txt",
                    "eligible": True,
                    "estimated_rom_input_bytes": 200,
                },
                {
                    "id": "small",
                    "title": "Small",
                    "author": "B",
                    "source_name": "small.txt",
                    "engine_relative_source": "src/tests/good_games/small.txt",
                    "eligible": True,
                    "estimated_rom_input_bytes": 100,
                },
            ],
        }
        with tempfile.TemporaryDirectory() as temporary:
            output = Path(temporary) / "games.json"

            count = sample_scan.write_catalog_from_result(result, output, 1)
            document = json.loads(output.read_text(encoding="utf-8"))

            self.assertEqual(count, 1)
            self.assertEqual(document["generated_from"], "good_games")
            self.assertEqual(document["games"][0]["id"], "small")
            self.assertEqual(
                document["games"][0]["source"],
                "engine:src/tests/good_games/small.txt",
            )

if __name__ == "__main__":
    unittest.main()
