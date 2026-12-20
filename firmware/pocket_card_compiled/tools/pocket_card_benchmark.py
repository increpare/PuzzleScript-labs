"""Time the compact engine on a Pocket Card already showing the game library."""

import argparse
import json
from pathlib import Path
from statistics import median
import time

import serial


def request(port, command):
    port.write((command + "\n").encode("ascii"))
    prefix = command.split()[0] + " "
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        line = port.readline().decode("utf-8", "replace").strip()
        if line.startswith(prefix):
            if "error=" in line:
                raise RuntimeError(line)
            return dict(field.split("=", 1) for field in line.split()[1:])
        if line.startswith(("err ", "Guru Meditation", "abort()")):
            raise RuntimeError(line)
    raise TimeoutError(f"No response to {command!r}")


def run(port, rounds):
    state = request(port, "state")
    if state["mode"] != "browser":
        raise RuntimeError("Return to the game library before benchmarking")
    games = []
    for index in range(int(state["cartridges"])):
        samples = [request(port, f"bench {index}") for _ in range(rounds)]
        first = samples[0]
        signature = {key: first[key] for key in ("index", "game_id", "level", "steps", "trace")}
        if int(first["index"]) != index or any(
            sample[key] != value for sample in samples for key, value in signature.items()
        ):
            raise RuntimeError(f"Inconsistent benchmark trace at cartridge {index}: {samples}")
        totals = [int(sample["total_us"]) for sample in samples]
        games.append({**signature, "total_us": totals,
                      "max_us": max(int(sample["max_us"]) for sample in samples)})
        print(f"{index:2} {first['game_id']} {first['steps']} turns "
              f"{median(totals):.0f} us trace={first['trace']}", flush=True)
    if request(port, "state") != state:
        raise RuntimeError("Library state changed during the benchmark")
    return {"games": games, "profile": request(port, "profile")}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", required=True)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--compare", type=Path)
    args = parser.parse_args()
    if args.rounds < 1:
        parser.error("--rounds must be positive")
    baseline = json.loads(args.compare.read_text(encoding="utf-8")) if args.compare else None
    with serial.Serial(args.port, 115200, timeout=0.25) as port:
        port.reset_input_buffer()
        result = run(port, args.rounds)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    games = result["games"]
    steps = sum(int(game["steps"]) for game in games)
    total = sum(median(game["total_us"]) for game in games)
    print(f"{len(games)} games, {steps} turns, sum of median times {total / 1000:.2f} ms")
    if baseline:
        old = baseline["games"]
        if len(old) != len(games):
            raise RuntimeError("Catalog size changed")
        mismatches = [game["game_id"] for game, ref in zip(games, old) if any(
            game[key] != ref[key] for key in ("game_id", "level", "steps", "trace")
        )]
        if mismatches:
            raise RuntimeError(f"Trace mismatch: {mismatches}")
        print(f"All traces match, {sum(median(game['total_us']) for game in old) / total:.2f}x speedup")


if __name__ == "__main__":
    main()
