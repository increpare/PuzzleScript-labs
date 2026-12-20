#!/usr/bin/env python3
"""Inventory the curated good-games corpus for the Pocket Card compact runtime."""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import subprocess
import tempfile
from pathlib import Path

from pocket_card_catalog import safe_identifier


GOOD_GAMES_CORPUS_RELATIVE = Path("src/tests/good_games")


def good_game_sources(engine_root: Path) -> list[Path]:
    root = engine_root / GOOD_GAMES_CORPUS_RELATIVE
    if not root.is_dir():
        raise FileNotFoundError(f"PuzzleScript good-games corpus does not exist: {root}")
    return sorted(
        root.rglob("*.txt"),
        key=lambda path: path.relative_to(root).as_posix().casefold(),
    )


def source_metadata(path: Path) -> tuple[str, str]:
    title = path.stem.replace("_", " ").title()
    author = ""
    for raw_line in path.read_text(encoding="utf-8-sig", errors="replace").splitlines():
        line = raw_line.strip()
        lower = line.lower()
        if lower.startswith("title "):
            title = line[6:].strip()
        elif lower.startswith("author "):
            author = line[7:].strip()
        if lower == "objects":
            break
    return title, author


def export_manifest(exporter: Path, source: Path) -> dict[str, object]:
    with tempfile.TemporaryDirectory(prefix="pocket-card-scan-") as temporary:
        output = Path(temporary)
        result = subprocess.run(
            [str(exporter), "export-gba", str(source), "--out", str(output),
             "--no-mmutil", "--no-lcd-contrast"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        manifest_path = output / "gba_manifest.json"
        manifest = (
            json.loads(manifest_path.read_text(encoding="utf-8"))
            if result.returncode == 0 and manifest_path.is_file()
            else None
        )
        return {
            "export_ok": result.returncode == 0 and manifest is not None,
            "exit_code": result.returncode,
            "manifest": manifest,
            "diagnostics": (result.stdout + "\n" + result.stderr).strip().splitlines()[-20:],
        }


def write_catalog_from_result(
    result: dict[str, object], catalog_path: Path, catalog_limit: int | None
) -> int:
    eligible = sorted(
        (game for game in result["games"] if game["eligible"]),
        key=lambda game: (game["estimated_rom_input_bytes"], game["source_name"].lower()),
    )
    selected = eligible[:catalog_limit] if catalog_limit is not None else eligible
    catalog = {
        "schema_version": 1,
        "generated_from": "good_games",
        "source_corpus": str(result.get("corpus", GOOD_GAMES_CORPUS_RELATIVE.as_posix())),
        "sort": "estimated_rom_input_bytes_ascending",
        "eligible_sample_count": len(eligible),
        "selected_game_count": len(selected),
        "games": [
            {
                "id": game["id"],
                "title": game["title"],
                "author": game["author"],
                "source": f'engine:{game["engine_relative_source"]}',
            }
            for game in selected
        ],
    }
    catalog_path.parent.mkdir(parents=True, exist_ok=True)
    catalog_path.write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf-8")
    return len(selected)


def scan(
    engine_root: Path,
    exporter: Path,
    handheld_report: Path,
    report_path: Path,
    catalog_path: Path,
    jobs: int,
    catalog_limit: int | None = None,
) -> dict[str, object]:
    sources = good_game_sources(engine_root)
    command = [str(handheld_report), "--display", "320x240"]
    for source in sources:
        command.extend(("--source", str(source)))
    layout_result = subprocess.run(
        command,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    layout = json.loads(layout_result.stdout)
    layout_by_source = {
        str(Path(game["source"]).resolve()).lower(): game for game in layout.get("games", [])
    }

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, jobs)) as executor:
        exports = list(executor.map(lambda source: export_manifest(exporter, source), sources))

    games: list[dict[str, object]] = []
    used_ids: set[str] = set()
    for source, exported in zip(sources, exports):
        title, author = source_metadata(source)
        identifier = safe_identifier(source.stem)
        base_identifier = identifier
        suffix = 2
        while identifier in used_ids:
            identifier = f"{base_identifier}_{suffix}"
            suffix += 1
        used_ids.add(identifier)

        layout_game = layout_by_source.get(str(source.resolve()).lower())
        reasons: list[str] = []
        if layout_game is None:
            reasons.append("missing_layout_report")
        else:
            if not layout_game.get("compile_ok", False):
                reasons.append("compile_failed")
            if not layout_game.get("session_ok", False):
                reasons.append("session_failed")
            levels = layout_game.get("levels", [])
            if not levels:
                reasons.append("no_levels")
            if any(not level.get("load_ok", False) for level in levels):
                reasons.append("level_load_failed")
            board_levels = [level for level in levels if level.get("kind") == "board"]
            if any(not level.get("fits", False) or level.get("degraded", False) for level in board_levels):
                reasons.append("display_degraded")
        if not exported["export_ok"]:
            reasons.append("compact_export_failed")

        manifest = exported["manifest"] or {}
        if exported["export_ok"] and manifest.get("runtime_profile") != "generated_compact":
            reasons.append("unsupported_runtime_profile")
        if exported["export_ok"] and manifest.get("level_count", 0) == 0:
            reasons.append("no_exported_levels")

        games.append({
            "id": identifier,
            "source": str(source),
            "source_name": source.name,
            "engine_relative_source": source.relative_to(engine_root).as_posix(),
            "source_bytes": source.stat().st_size,
            "title": title,
            "author": author,
            "eligible": not reasons,
            "reasons": reasons,
            "object_count": manifest.get("object_count"),
            "level_count": manifest.get("level_count"),
            "estimated_session_bytes": manifest.get("estimated_session_bytes"),
            "estimated_ewram_bytes": manifest.get("estimated_ewram_bytes"),
            "estimated_static_data_bytes": manifest.get("estimated_static_data_bytes"),
            "estimated_rom_input_bytes": manifest.get("estimated_rom_input_bytes"),
            "generated_rule_source_bytes": manifest.get("generated_rule_source_bytes"),
            "diagnostics": manifest.get("diagnostics", exported["diagnostics"]),
        })

    eligible = sorted(
        (game for game in games if game["eligible"]),
        key=lambda game: (game["estimated_rom_input_bytes"], game["source_name"].lower()),
    )
    result = {
        "schema_version": 1,
        "display": "320x240",
        "corpus": GOOD_GAMES_CORPUS_RELATIVE.as_posix(),
        "engine_root": str(engine_root),
        "summary": {
            "sample_count": len(games),
            "eligible_count": len(eligible),
            "ineligible_count": len(games) - len(eligible),
            "eligible_estimated_rom_input_bytes": sum(
                int(game["estimated_rom_input_bytes"]) for game in eligible
            ),
        },
        "games": games,
        "eligible_size_sorted": [game["id"] for game in eligible],
    }
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")

    write_catalog_from_result(result, catalog_path, catalog_limit)
    return result


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine-root", type=Path)
    parser.add_argument("--exporter", type=Path)
    parser.add_argument("--handheld-report", type=Path)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument(
        "--reuse-report",
        action="store_true",
        help="rewrite --catalog from the existing compiled --report without rescanning",
    )
    parser.add_argument(
        "--catalog-limit",
        type=int,
        help="write only the smallest N eligible games to --catalog",
    )
    args = parser.parse_args()
    if args.catalog_limit is not None and args.catalog_limit < 1:
        parser.error("--catalog-limit must be at least 1")
    if args.reuse_report:
        result = json.loads(args.report.resolve().read_text(encoding="utf-8"))
        selected_count = write_catalog_from_result(
            result, args.catalog.resolve(), args.catalog_limit
        )
        print(
            f"Pocket Card catalog reused compiled report: {selected_count} selected from "
            f'{result["summary"]["eligible_count"]} eligible curated games'
        )
        return 0
    missing = [
        option
        for option, value in (
            ("--engine-root", args.engine_root),
            ("--exporter", args.exporter),
            ("--handheld-report", args.handheld_report),
        )
        if value is None
    ]
    if missing:
        parser.error(f'{", ".join(missing)} required unless --reuse-report is used')
    result = scan(
        args.engine_root.resolve(),
        args.exporter.resolve(),
        args.handheld_report.resolve(),
        args.report.resolve(),
        args.catalog.resolve(),
        args.jobs,
        args.catalog_limit,
    )
    summary = result["summary"]
    print(
        "Pocket Card sample scan: "
        f'{summary["eligible_count"]}/{summary["sample_count"]} eligible, '
        f'{summary["eligible_estimated_rom_input_bytes"]} estimated ROM-input bytes, '
        f'catalog limit={args.catalog_limit or summary["eligible_count"]}'
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
