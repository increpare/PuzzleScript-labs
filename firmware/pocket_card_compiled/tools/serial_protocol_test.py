import argparse
import sys
import time

import serial
import serial.tools.list_ports


for stream in (sys.stdout, sys.stderr):
    if hasattr(stream, "reconfigure"):
        stream.reconfigure(errors="replace")


def resolve_port(requested):
    if requested:
        return requested

    ports = sorted(port.device for port in serial.tools.list_ports.comports())
    if len(ports) == 1:
        return ports[0]

    if not ports:
        raise RuntimeError("No serial ports detected. Pass --port COMx.")

    raise RuntimeError(f"Multiple serial ports detected: {', '.join(ports)}. Pass --port COMx.")


def read_until_match(port, pattern, timeout_s=8.0):
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        raw = port.readline()
        if not raw:
            continue
        line = raw.decode("utf-8", "replace").strip()
        print(line)
        if pattern in line:
            return line
    raise RuntimeError(f"Timed out waiting for {pattern!r}")


def send(port, command):
    port.write((command + "\n").encode("ascii"))
    port.flush()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port")
    parser.add_argument("--baud", type=int, default=115200)
    parser.add_argument("--start-with-action", action="store_true")
    args = parser.parse_args()
    port_name = resolve_port(args.port)

    with serial.Serial(port_name, args.baud, timeout=0.5) as port:
        time.sleep(1.0)
        port.reset_input_buffer()
        send(port, "ping")
        read_until_match(port, "ok pong")

        send(port, "render")
        render = read_until_match(port, "render ")
        if "mode=lcd" not in render or "initialized=1" not in render:
            raise RuntimeError("Expected LCD renderer to be initialized")

        if args.start_with_action:
            send(port, "action")
            started = read_until_match(port, "action ")
            if "changed=1" not in started or "mode=title" not in started or "text_confirm=title" not in started:
                raise RuntimeError("Expected action to confirm the title selection")
            started_transition = read_until_match(port, "transitioned=1")
            if "changed=1" not in started_transition:
                raise RuntimeError("Expected title confirmation to enter the first level")

        send(port, "restart")
        initial = read_until_match(port, "state ")

        send(port, "move right")
        after_right = read_until_match(port, "move dir=right")
        if "moved=1" not in after_right:
            raise RuntimeError("Expected first right move to move the player")
        if "update_us=" not in after_right or "render_us=" not in after_right:
            raise RuntimeError("Expected move response to include timing fields")

        send(port, "move right")
        after_second_right = read_until_match(port, "move dir=right")
        if "won=1" not in after_second_right:
            raise RuntimeError("Expected the second right move to win the smoke puzzle")
        if "update_us=" not in after_second_right or "render_us=" not in after_second_right:
            raise RuntimeError("Expected winning move response to include timing fields")

        send(port, "state")
        solved = read_until_match(port, "state ")
        for field in ("mode=level", "level=0", "player_x=3", "win_pause=1"):
            if field not in solved:
                raise RuntimeError(f"Expected solved board field {field!r}: {solved}")

        transition_started = time.monotonic()
        transition = read_until_match(port, "tick kind=win ")
        if "transitioned=1" not in transition:
            raise RuntimeError("Expected delayed win tick to finish the level")
        if time.monotonic() - transition_started < 0.40:
            raise RuntimeError("Expected roughly half a second of solved-board display time")

        replay_state = None
        if args.start_with_action:
            send(port, "action")
            replay = read_until_match(port, "action ")
            if "changed=1" not in replay or "mode=title" not in replay or "text_confirm=title" not in replay:
                raise RuntimeError("Expected action to confirm replay on the completed title screen")
            replay_transition = read_until_match(port, "transitioned=1")
            if "transitioned=1" not in replay_transition:
                raise RuntimeError("Expected title confirmation to replay the completed game")
            send(port, "state")
            replay_state = read_until_match(port, "state ")
            if "won=0" not in replay_state or "level=0" not in replay_state:
                raise RuntimeError("Expected replay to reset completion and load level zero")

        send(port, "profile")
        profile = read_until_match(port, "profile ")
        for field in ("heap_free=", "heap_min=", "psram_free=", "stack_main="):
            if field not in profile:
                raise RuntimeError(f"Expected profile response to include {field}")

        print(f"serial_test initial={initial}")
        print(f"serial_test final={after_second_right}")
        print(f"serial_test solved={solved}")
        print(f"serial_test transition={transition}")
        print(f"serial_test profile={profile}")
        print(f"serial_test render={render}")
        if replay_state is not None:
            print(f"serial_test replay={replay_state}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"serial_test failed: {exc}", file=sys.stderr)
        sys.exit(1)
