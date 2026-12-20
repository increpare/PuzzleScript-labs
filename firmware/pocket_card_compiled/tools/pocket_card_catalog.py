#!/usr/bin/env python3
"""Export and namespace a set of PuzzleScript cartridges for Pocket Card."""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path

from pocket_card_audio import write_audio_bank


GENERATED_FILES = ("generated_game.hpp", "generated_game.cpp", "generated_rules.cpp")


def specialize_random_fills(source: str, game: dict) -> str:
    """Batch stable, single-rule random fills. All other rules use the original kernel."""
    if ("_random_entity_choices[]" not in source or game.get("sfx_creation_masks") != []
            or game.get("sfx_destruction_masks") != []):
        return source
    strides = game.get("strides", {})
    if strides.get("object") != 1 or strides.get("movement") != 1:
        return source
    include = '#include "ps_random_fill.inc"\n'
    for index, group in enumerate(game.get("rules", [])):
        if len(group) != 1:
            continue
        rule = group[0]
        rows = rule.get("patterns", [])
        if (len(rows) != 1 or len(rows[0]) != 1 or rule.get("is_random") is not False
                or rule.get("rigid") is not False or rule.get("commands") != []
                or rule.get("aggregate_bindings") != [] or rule.get("property_bindings") != []):
            continue
        pattern = rows[0][0]
        replacement = pattern.get("replacement") or {}
        masks = replacement.get("random_entity_mask") or []
        if len(masks) != 1:
            continue
        mask = masks[0]
        if mask <= 0 or mask.bit_count() != 2:
            continue
        layers = [i for i, words in enumerate(game.get("layer_masks", []))
                  if len(words) == 1 and words[0] & mask == mask]
        if len(layers) != 1:
            continue
        layer = game["layer_masks"][layers[0]][0]
        movement = 31 << (5 * layers[0])
        # Require the full known pattern and replacement shape. Extra conditions,
        # side effects or a newer compiler representation disable the shortcut.
        if pattern != {
            "kind": "cell_pattern", "any_objects_present": [[mask]], "any_movements_present": [],
            "objects_present": [0], "objects_missing": [0], "movements_present": [0],
            "movements_missing": [0], "layer_coupled_movement_masks": [],
            "replacement": {
                "objects_clear": [layer], "objects_set": [0], "movements_clear": [0],
                "movements_set": [0], "movements_layer_mask": [movement],
                "random_entity_mask": [mask], "random_dir_mask": [0],
                "inferred_aggregate_bindings": [], "inferred_property_bindings": [],
                "inferred_property_sources": [], "layer_coupled_movement_replacements": [],
                "rhs_property_preserve_mask": [],
            },
        }:
            continue
        choices = f"ctp_0_e_{index}_0_0_0_random_entity_choices"
        ids = ", ".join(str(i) for i in range(32) if mask & (1 << i))
        if f"constexpr int32_t {choices}[] = {{{ids}}};" not in source:
            continue
        # Keep the exported matcher, banned-group checks and final index repair.
        # The helper now executes the entire fixed-point loop in one invocation.
        start = source.find(f"\nbool ctr_0_e_{index}_0_apply(")
        end = source.find("\n}", start)
        tail = source.find("\n    bool changed = false;\n    for (size_t matchIndex", start, end)
        outer = source.find(f"\nbool ctg_0_e_{index}_apply(", end)
        outer_end = source.find("\n}", outer)
        limit = "while (madeChangeThisLoop && loopCount++ < 200)"
        if (min(start, end, tail, outer, outer_end) < 0 or choices not in source[tail:end]
                or "matches = scratch.singleRowMatchScratch;" not in source[start:tail]
                or "constexpr size_t activeGroupLength = 1;" not in source[outer:outer_end]
                or limit not in source[outer:outer_end]):
            continue
        source = (source[:start] + "\n" + include + source[start:tail]
                  + "\n    return pocket_random_fill(dimensions, levelState, scratch, "
                  + f"{choices}, {layer}, {movement});" + source[end:outer]
                  + source[outer:outer_end].replace(limit, "while (madeChangeThisLoop && loopCount++ < 1)")
                  + source[outer_end:])
        include = ""
    return source


def specialize_pocket_rules(source: str, game: dict | None = None) -> str:
    """Adapt compact rule kernels to the single-session ESP32-S3 runtime."""
    # The Pocket runs a single session. Each new level reattaches its board and
    # snapshots, resets Scratch and reloads the RNG. Keep game-sized masks local.
    shared = (
        "puzzlescript::Scratch ps_gba_scratch;",
        "puzzlescript::PersistentLevelState ps_gba_level_state;",
        "char ps_gba_pending_message_storage[1024]{};",
        "ps_audio_event ps_gba_pending_audio[PS_GBA_MAX_AUDIO_EVENTS]{};",
        "ps_audio_event ps_gba_pending_ui_audio[PS_GBA_MAX_AUDIO_EVENTS]{};",
    )
    marker = "namespace {\n"
    if marker not in source or any(source.count("\n" + line + "\n") != 1 for line in shared):
        raise ValueError("unexpected compact rule layout, rebuild the native export-gba tool")
    for line in shared:
        source = source.replace("\n" + line + "\n", "\n")
    declarations = "".join(f"inline {line}\n" for line in shared)
    source = source.replace(marker, declarations + "\n" + marker, 1)
    # Same constants as gba/rule_runtime_stubs.cpp without GBA telemetry.
    # Expose them here so the optimizer can discard counters in every rule.
    source = source.replace(
        "const bool profileCompactTurn = !probeOnly && runtimeCountersEnabled();",
        "constexpr bool profileCompactTurn = false;",
    ).replace(
        "const bool useInputSpecialization = inputSpecializationEnabled();",
        "constexpr bool useInputSpecialization = true;",
    )
    if "constexpr bool profileCompactTurn = false;" in source:
        # With no scope writing the counter pointer the inlined per-cell
        # counter helpers fold away, including in out-of-line rule functions.
        source = source.replace("CompactTurnRuntimeCounterScope_0 runtimeCounterScope(profileCompactTurn);", "")

    # Seeding starts with cleared movements, and note_movement_cell_written
    # already ORs each new movement into its row, column and board. Only ALL
    # (intersection) masks need a full rescan. Keep the exporter's general
    # path for those games, probe restoration, and unfamiliar kernel shapes.
    markers = (
        "constexpr bool compact_turn_needs_movement_row_all_masks_0 = false;",
        "constexpr bool compact_turn_needs_movement_column_all_masks_0 = false;",
        "scratch.rowMovementMasks[static_cast<size_t>(y * compact_turn_movement_stride_0 + word)] |= value;",
        "scratch.columnMovementMasks[static_cast<size_t>(x * compact_turn_movement_stride_0 + word)] |= value;",
        "scratch.boardMovementMask[static_cast<size_t>(word)] |= value;",
    )
    seed = source.partition("bool compact_turn_seed_player_movements_0(")[2].partition("\n}")[0]
    if all(marker in source for marker in markers) and (
        "compact_turn_note_movement_cell_written_0(dimensions, scratch, tileIndex, beforeMovements, movementCell);" in seed
    ):
        source = source.replace(
            "if (seededInput) (void)compact_turn_rebuild_movement_derived_state_0(dimensions, scratch);",
            "// Pocket: seeding updated all required movement masks.",
        )
    # Binary64 is software-emulated on the S3. The first six bytes (48 bits)
    # are exactly representable. Assemble all seven before the sole rounding
    # step, consuming the same bytes and retaining the exporter's denominator.
    # Leave unused helpers in deterministic cartridges alone.
    if any(token in source for token in (
        "_random_entity_choice_count = ", "_random_dir_layers", "totalCandidateCount",
    )):
        source = source.replace(
            """double compact_turn_random_uniform_0(RandomState& state) {
    double output = 0.0;
    for (int32_t index = 0; index < 7; ++index) {
        output *= 256.0;
        output += compact_turn_next_random_byte_0(state);
    }
    return output / 72057594037927935.0;
}""",
            """double compact_turn_random_uniform_0(RandomState& state) {
    uint64_t output = 0;
    for (int32_t index = 0; index < 7; ++index) {
        output = (output << 8) | compact_turn_next_random_byte_0(state);
    }
    return static_cast<double>(output) / 72057594037927935.0;
}""",
        )
    return specialize_random_fills(source, game) if game else source


def safe_identifier(value: str) -> str:
    identifier = re.sub(r"[^a-zA-Z0-9]+", "_", value).strip("_").lower()
    if not identifier:
        raise ValueError(f"invalid empty cartridge id from {value!r}")
    if identifier[0].isdigit():
        identifier = "game_" + identifier
    return identifier


def catalog_title_sort_key(entry: dict[str, object]) -> tuple[str, str, str, str]:
    """Sort like the browser displays entries, with deterministic duplicate titles."""
    display_title = str(entry.get("title") or entry["id"])
    identifier = str(entry["id"])
    return (
        display_title.casefold(),
        display_title,
        identifier.casefold(),
        identifier,
    )


def resolve_source(value: str, repo_root: Path, engine_root: Path) -> Path:
    if value.startswith("repo:"):
        source = repo_root / value[5:]
    elif value.startswith("engine:"):
        source = engine_root / value[7:]
    else:
        source = Path(value)
        if not source.is_absolute():
            source = repo_root / source
    source = source.resolve()
    if not source.is_file():
        raise FileNotFoundError(f"PuzzleScript source does not exist: {source}")
    return source


def namespace_export(directory: Path, identifier: str, game: dict | None = None) -> tuple[str, str]:
    suffix = safe_identifier(identifier)
    game_symbol = f"ps_gba_game_{suffix}"
    turn_symbol = f"ps_gba_turn_{suffix}"
    for filename in GENERATED_FILES:
        path = directory / filename
        source = path.read_text(encoding="utf-8")
        if filename == "generated_rules.cpp":
            source = specialize_pocket_rules(source, game)
        source = source.replace("ps_gba_generated_game", game_symbol)
        source = source.replace("ps_gba_generated_turn", turn_symbol)
        path.write_text(source, encoding="utf-8", newline="\n")
    return game_symbol, turn_symbol


def background_object_id_from_ir(document: dict[str, object]) -> int:
    """Return the compiler-resolved object chosen for PuzzleScript's Background."""
    game = document.get("game")
    if not isinstance(game, dict):
        raise ValueError("compiler IR is missing its game object")
    background = game.get("background")
    objects = game.get("objects")
    if not isinstance(background, dict) or not isinstance(objects, list):
        raise ValueError("compiler IR is missing its resolved Background")
    object_id = background.get("id")
    if not isinstance(object_id, int) or object_id < 0:
        raise ValueError("compiler IR has an invalid resolved Background object id")
    if not any(isinstance(obj, dict) and obj.get("id") == object_id for obj in objects):
        raise ValueError(f"resolved Background object id {object_id} is not in the object table")
    if object_id > 0xFFFF:
        raise ValueError(f"resolved Background object id {object_id} exceeds the registry format")
    return object_id


def read_cartridge_ir(exporter: Path, source: Path) -> dict:
    """Use compiler-resolved backgrounds, masks and rules from the same export."""
    result = subprocess.run(
        [str(exporter), "compile", str(source), "--emit-ir-json"],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def read_catalog(path: Path, repo_root: Path, engine_root: Path) -> list[dict[str, object]]:
    document = json.loads(path.read_text(encoding="utf-8"))
    if document.get("schema_version") != 1 or not isinstance(document.get("games"), list):
        raise ValueError(f"unsupported Pocket Card catalog: {path}")
    games: list[dict[str, object]] = []
    seen: set[str] = set()
    for entry in document["games"]:
        identifier = safe_identifier(str(entry["id"]))
        if identifier in seen:
            raise ValueError(f"duplicate cartridge id: {identifier}")
        seen.add(identifier)
        games.append({
            "id": identifier,
            "source": resolve_source(str(entry["source"]), repo_root, engine_root),
            "title": str(entry["title"]) if entry.get("title") else None,
            "author": str(entry["author"]) if entry.get("author") else None,
        })
    if not games:
        raise ValueError("Pocket Card catalog contains no games")
    return games


def write_registry(output: Path, cartridges: list[dict[str, str]]) -> None:
    header = """#pragma once

#include <stdint.h>
#include "puzzlescript/gba.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct ps_cartridge_entry {
    const char *id;
    const char *display_title;
    const char *display_author;
    const ps_gba_game_view *game;
    uint16_t background_object_id;
} ps_cartridge_entry;

extern const ps_cartridge_entry ps_cartridges[];
extern const uint16_t ps_cartridge_count;

#ifdef __cplusplus
}
#endif
"""
    declarations = "\n".join(
        f'extern "C" const ps_gba_game_view {entry["game_symbol"]};'
        for entry in cartridges
    )
    rows = "\n".join(
        "    {"
        + json.dumps(entry["id"])
        + ", "
        + (json.dumps(entry["title"]) if entry.get("title") else "nullptr")
        + ", "
        + (json.dumps(entry["author"]) if entry.get("author") else "nullptr")
        + f', &{entry["game_symbol"]}, {entry["background_object_id"]}}},'
        for entry in cartridges
    )
    source = f"""// Generated by tools/pocket_card_catalog.py. Do not edit.
#include "generated_registry.hpp"

{declarations}

extern "C" const ps_cartridge_entry ps_cartridges[] = {{
{rows}
}};

extern "C" const uint16_t ps_cartridge_count =
    sizeof(ps_cartridges) / sizeof(ps_cartridges[0]);
"""
    (output / "generated_registry.hpp").write_text(header, encoding="utf-8", newline="\n")
    (output / "generated_registry.cpp").write_text(source, encoding="utf-8", newline="\n")
    source_rows: list[str] = []
    for entry in cartridges:
        directory = entry["directory"]
        source_rows.append(f'    "${{PS_CARTRIDGE_DIR}}/cartridges/{directory}/generated_game.cpp"')
        source_rows.append(f'    "${{PS_CARTRIDGE_DIR}}/cartridges/{directory}/generated_rules.cpp"')
    source_manifest = "set(PS_CARTRIDGE_SOURCES\n" + "\n".join(source_rows) + "\n)\n"
    (output / "generated_sources.cmake").write_text(
        source_manifest, encoding="utf-8", newline="\n"
    )


def sync_tree(source: Path, destination: Path) -> None:
    """Copy changed generated files while preserving timestamps of identical files."""
    destination.mkdir(parents=True, exist_ok=True)
    source_files = {path.relative_to(source) for path in source.rglob("*") if path.is_file()}
    destination_files = {
        path.relative_to(destination) for path in destination.rglob("*") if path.is_file()
    }
    for relative in destination_files - source_files:
        # Keep inactive cartridge exports as a local compile cache. The generated
        # source manifest is authoritative, so stale directories are never linked.
        if relative.parts and relative.parts[0] == "cartridges":
            continue
        (destination / relative).unlink()
    for relative in source_files:
        source_file = source / relative
        destination_file = destination / relative
        destination_file.parent.mkdir(parents=True, exist_ok=True)
        if destination_file.is_file() and destination_file.read_bytes() == source_file.read_bytes():
            continue
        shutil.copy2(source_file, destination_file)
    for directory in sorted(
        (path for path in destination.rglob("*") if path.is_dir()),
        key=lambda path: len(path.parts),
        reverse=True,
    ):
        try:
            directory.rmdir()
        except OSError:
            pass


def generate(
    exporter: Path,
    repo_root: Path,
    engine_root: Path,
    output: Path,
    catalog: Path | None,
    game: Path | None,
) -> None:
    if game is not None:
        games = [{"id": safe_identifier(game.stem), "source": game.resolve(), "title": None, "author": None}]
    elif catalog is not None:
        games = sorted(
            read_catalog(catalog, repo_root, engine_root),
            key=catalog_title_sort_key,
        )
    else:
        raise ValueError("either --catalog or --game is required")

    staging = output.with_name(output.name + ".staging")
    if staging.exists():
        shutil.rmtree(staging)
    cartridge_root = staging / "cartridges"
    cartridge_root.mkdir(parents=True)

    registry: list[dict[str, str]] = []
    manifests: list[dict[str, object]] = []
    for index, entry in enumerate(games):
        identifier = str(entry["id"])
        source = Path(entry["source"])
        destination = cartridge_root / f"{index:02d}-{identifier}"
        ir = read_cartridge_ir(exporter, source)
        background_object_id = background_object_id_from_ir(ir)
        subprocess.run(
            # The GBA default is for unlit LCDs. It discards layer zero,
            # replaces title colours, and lightens every sprite on this TFT.
            [str(exporter), "export-gba", str(source), "--out", str(destination),
             "--no-mmutil", "--no-lcd-contrast"],
            check=True,
        )
        game_symbol, _ = namespace_export(destination, identifier, ir["game"])
        manifest = json.loads((destination / "gba_manifest.json").read_text(encoding="utf-8"))
        if manifest.get("lcd_contrast", {}).get("applied"):
            raise ValueError(f"{identifier}: exporter applied GBA contrast to Pocket Card art")
        manifests.append({"id": identifier, **manifest})
        registry.append({
            "id": identifier,
            "game_symbol": game_symbol,
            "directory": destination.name,
            "title": entry.get("title"),
            "author": entry.get("author"),
            "background_object_id": background_object_id,
        })

    write_registry(staging, registry)
    (staging / "catalog_manifest.json").write_text(
        json.dumps({"schema_version": 1, "cartridges": manifests}, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    write_audio_bank(staging)
    sync_tree(staging, output)
    shutil.rmtree(staging)
    print(f"Pocket Card catalog generated: {len(registry)} cartridge(s) in {output}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exporter", type=Path, required=True)
    parser.add_argument("--repo-root", type=Path, required=True)
    parser.add_argument("--engine-root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    selection = parser.add_mutually_exclusive_group(required=True)
    selection.add_argument("--catalog", type=Path)
    selection.add_argument("--game", type=Path)
    args = parser.parse_args()
    generate(
        args.exporter.resolve(),
        args.repo_root.resolve(),
        args.engine_root.resolve(),
        args.out.resolve(),
        args.catalog.resolve() if args.catalog else None,
        args.game.resolve() if args.game else None,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
