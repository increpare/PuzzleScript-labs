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


def read_until(port, prefix, timeout_s=8.0):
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
        if line.startswith(prefix):
            return line
    raise RuntimeError(f"Timed out waiting for {prefix!r}; last lines: {seen[-8:]}")


def expect_fields(line, *fields):
    for field in fields:
        if field not in line:
            raise RuntimeError(f"Expected {field!r} in: {line}")


def confirm_title(port):
    send(port, "action")
    expect_fields(
        read_until(port, "action "),
        "changed=1",
        "mode=title",
        "text_confirm=title",
    )
    time.sleep(0.38)
    send(port, "state")
    return read_until(port, "state ")


def reboot(port):
    send(port, "reboot")
    read_until(port, "ok rebooting")
    time.sleep(1.2)
    port.reset_input_buffer()
    send(port, "ping")
    read_until(port, "ok pong")


def solve_first_level(port, prior_best=0, prior_percent=0):
    send(port, "move right")
    expect_fields(read_until(port, "move dir=right "), "moved=1", "won=0")
    win_started = time.monotonic()
    send(port, "move right")
    expect_fields(read_until(port, "move dir=right "), "moved=1", "won=1")

    send(port, "state")
    solved = read_until(port, "state ")
    expect_fields(
        solved,
        "mode=level",
        "level=0",
        "player_x=3",
        "win_pause=1",
        "has_save=0",
        f"best_level={prior_best}",
        f"completion_percent={prior_percent}",
        "completed=0",
    )

    # Vanilla PuzzleScript ignores input while `winning`; the solved board
    # must remain visible until the delayed automatic transition.
    send(port, "move left")
    expect_fields(read_until(port, "move dir=left "), "moved=0", "won=0")
    transition = read_until(port, "tick kind=win ")
    expect_fields(transition, "transitioned=1")
    elapsed = time.monotonic() - win_started
    if elapsed < 0.45:
        raise RuntimeError(f"Win transition fired too early after {elapsed:.3f}s")

    send(port, "state")
    saved = read_until(port, "state ")
    expect_fields(
        saved,
        "level=1",
        "win_pause=0",
        "has_save=1",
        "saved_level=1",
        "best_level=1",
        "completion_percent=50",
        "completed=0",
    )
    return solved, saved, elapsed


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", required=True)
    parser.add_argument("--baud", type=int, default=115200)
    args = parser.parse_args()

    with serial.Serial(args.port, args.baud, timeout=0.25) as port:
        time.sleep(1.0)
        port.reset_input_buffer()
        send(port, "ping")
        read_until(port, "ok pong")

        # The lifetime medal is deliberately stronger than "erase save", so
        # start this temporary cartridge from clean per-game progress without
        # disturbing saves or achievements belonging to the main catalog.
        send(port, "erase progress")
        expect_fields(
            read_until(port, "progress cleared="),
            "cleared=1",
            "scope=game",
            "reboot_required=1",
        )
        reboot(port)
        expect_fields(confirm_title(port), "mode=level", "text_confirm=none")

        solved, saved, elapsed = solve_first_level(port)
        reboot(port)
        send(port, "state")
        title = read_until(port, "state ")
        expect_fields(
            title,
            "mode=title",
            "has_save=1",
            "saved_level=1",
            "best_level=1",
            "completion_percent=50",
            "completed=0",
            "continue_selected=1",
        )

        # Starting over clears only the resumable checkpoint. Lifetime best
        # progress remains visible in the browser dial.
        send(port, "move up")
        expect_fields(read_until(port, "move dir=up "), "moved=1")
        expect_fields(confirm_title(port), "mode=level", "text_confirm=none")
        send(port, "state")
        new_game = read_until(port, "state ")
        expect_fields(
            new_game,
            "mode=level",
            "level=0",
            "has_save=0",
            "best_level=1",
            "completion_percent=50",
            "completed=0",
        )

        # Re-establish the checkpoint and prove Continue still resumes it.
        _, _, second_elapsed = solve_first_level(port, prior_best=1, prior_percent=50)
        reboot(port)
        expect_fields(confirm_title(port), "mode=level", "text_confirm=none")
        send(port, "state")
        continued = read_until(port, "state ")
        expect_fields(
            continued,
            "mode=level",
            "level=1",
            "has_save=1",
            "saved_level=1",
            "best_level=1",
            "completion_percent=50",
            "completed=0",
        )

        # Complete the final level (walk once, then push twice).
        for move_index in range(3):
            send(port, "move right")
            move = read_until(port, "move dir=right ")
            expect_fields(move, "moved=1")
            if move_index < 2:
                expect_fields(move, "won=0")
            else:
                expect_fields(move, "won=1")
        expect_fields(read_until(port, "tick kind=win "), "transitioned=1")
        send(port, "state")
        completed = read_until(port, "state ")
        expect_fields(
            completed,
            "mode=title",
            "has_save=0",
            "saved_level=0",
            "best_level=2",
            "completion_percent=100",
            "completed=1",
            "continue_selected=0",
        )

        # The medal is an achievement, so it survives reboot and a new run.
        reboot(port)
        send(port, "state")
        medal_title = read_until(port, "state ")
        expect_fields(
            medal_title,
            "mode=title",
            "has_save=0",
            "completion_percent=100",
            "completed=1",
        )
        expect_fields(confirm_title(port), "mode=level", "text_confirm=none")
        send(port, "state")
        medal_new_game = read_until(port, "state ")
        expect_fields(
            medal_new_game,
            "mode=level",
            "level=0",
            "has_save=0",
            "completion_percent=100",
            "completed=1",
        )

        print(f"persistence_test title={title}")
        print(f"persistence_test solved={solved}")
        print(f"persistence_test saved={saved}")
        print(f"persistence_test win_delay_s={elapsed:.3f}")
        print(f"persistence_test second_win_delay_s={second_elapsed:.3f}")
        print(f"persistence_test new_game={new_game}")
        print(f"persistence_test continued={continued}")
        print(f"persistence_test completed={completed}")
        print(f"persistence_test medal_title={medal_title}")
        print(f"persistence_test medal_new_game={medal_new_game}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"persistence_test failed: {exc}", file=sys.stderr)
        raise SystemExit(1)
