import argparse
import sys
import time

import serial


for stream in (sys.stdout, sys.stderr):
    if hasattr(stream, "reconfigure"):
        stream.reconfigure(errors="replace")


def send(port, command):
    port.write((command + "\n").encode("ascii"))
    port.flush()


def read_until(port, predicate, description, timeout_s=8.0):
    deadline = time.monotonic() + timeout_s
    seen = []
    while time.monotonic() < deadline:
        raw = port.readline()
        if not raw:
            continue
        line = raw.decode("utf-8", "replace").strip()
        if not line:
            continue
        print(line)
        seen.append(line)
        if predicate(line):
            return line, seen
    raise RuntimeError(f"Timed out waiting for {description}; last lines: {seen[-8:]}")


def synchronize(port):
    port.reset_input_buffer()
    send(port, "ping")
    read_until(port, lambda line: "ok pong" in line, "ping response")
    send(port, "action")
    started, _ = read_until(port, lambda line: line.startswith("action "), "title action")
    if "changed=1" not in started or "mode=title" not in started or "text_confirm=title" not in started:
        raise RuntimeError(f"Expected action to confirm the title selection: {started}")
    state, _ = read_until(
        port,
        lambda line: line.startswith("tick ") and "transitioned=1" in line,
        "title confirmation transition",
    )
    if "changed=1" not in state:
        raise RuntimeError(f"Expected title confirmation to enter a level: {state}")


def verify_win_pause(port, win_started, winning_kind):
    send(port, "state")
    solved, _ = read_until(port, lambda line: line.startswith("state "), "solved state")
    for field in ("mode=level", "win_pause=1"):
        if field not in solved:
            raise RuntimeError(f"Expected {field!r} while showing the solved board: {solved}")

    transition, lines = read_until(
        port,
        lambda line: line.startswith("tick kind=win ") and "transitioned=1" in line,
        "delayed win transition",
        timeout_s=2.0,
    )
    elapsed = time.monotonic() - win_started
    # The serial line is printed after rendering the winning frame, so part of
    # the 500 ms runtime interval has already elapsed when the host observes it.
    if elapsed < 0.40:
        raise RuntimeError(f"Win transition fired too early after {elapsed:.3f}s")
    unexpected = [line for line in lines if line.startswith(f"tick kind={winning_kind} ")]
    if unexpected:
        raise RuntimeError(f"Automatic {winning_kind} ticks continued during win pause: {unexpected}")
    return solved, transition, elapsed


def test_realtime(port):
    synchronize(port)
    final, lines = read_until(
        port,
        lambda line: line.startswith("tick kind=realtime ") and "won=1" in line,
        "winning realtime tick",
        timeout_s=4.0,
    )
    ticks = [line for line in lines if line.startswith("tick kind=realtime ")]
    if len(ticks) < 2:
        raise RuntimeError(f"Expected at least two realtime ticks, got {len(ticks)}")
    # Measure from observing the winning tick, excluding the preceding realtime
    # movement ticks from the half-second win delay.
    win_started = time.monotonic()
    solved, transition, elapsed = verify_win_pause(port, win_started, "realtime")
    print(
        f"timing_test mode=realtime ticks={len(ticks)} delay_s={elapsed:.3f} "
        f"solved={solved} final={final} transition={transition}"
    )


def test_again(port):
    synchronize(port)
    send(port, "move right")
    moved, _ = read_until(port, lambda line: line.startswith("move dir=right "), "initial right move")
    if "moved=1" not in moved:
        raise RuntimeError(f"Expected right input to start the again chain: {moved}")
    final, lines = read_until(
        port,
        lambda line: line.startswith("tick kind=again ") and "won=1" in line,
        "winning again tick",
        timeout_s=4.0,
    )
    ticks = [line for line in lines if line.startswith("tick kind=again ")]
    if len(ticks) < 2:
        raise RuntimeError(f"Expected at least two delayed again ticks, got {len(ticks)}")
    win_started = time.monotonic()
    solved, transition, elapsed = verify_win_pause(port, win_started, "again")
    print(
        f"timing_test mode=again ticks={len(ticks)} delay_s={elapsed:.3f} "
        f"solved={solved} final={final} transition={transition}"
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", required=True)
    parser.add_argument("--baud", type=int, default=115200)
    parser.add_argument("--mode", choices=("realtime", "again"), required=True)
    args = parser.parse_args()

    with serial.Serial(args.port, args.baud, timeout=0.25) as port:
        time.sleep(1.0)
        if args.mode == "realtime":
            test_realtime(port)
        else:
            test_again(port)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"timing_test failed: {exc}", file=sys.stderr)
        raise SystemExit(1)
