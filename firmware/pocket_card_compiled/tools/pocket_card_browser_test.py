import argparse
import re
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


def integer_field(line, name):
    match = re.search(rf"(?:^| ){re.escape(name)}=(\d+)(?: |$)", line)
    if match is None:
        raise RuntimeError(f"Expected integer field {name!r} in: {line}")
    return int(match.group(1))


def game_field(line, name):
    match = re.search(rf"(?:^| ){re.escape(name)}=([^ ]+)(?: |$)", line)
    if match is None:
        raise RuntimeError(f"Expected field {name!r} in: {line}")
    return match.group(1)


def quoted_field(line, name):
    match = re.search(rf'(?:^| ){re.escape(name)}="([^"]*)"(?: |$)', line)
    if match is None:
        raise RuntimeError(f"Expected quoted field {name!r} in: {line}")
    return match.group(1)


def advance_to_level(port, maximum_actions=6):
    for _ in range(maximum_actions):
        send(port, "action")
        line = read_until(port, "action ")
        if "mode=level" in line:
            return line
        if "text_confirm=title" in line:
            time.sleep(0.38)
        elif "text_confirm=message" in line:
            time.sleep(0.2)
        elif "mode=message" not in line:
            raise RuntimeError(f"Expected a level or introductory message: {line}")
        send(port, "state")
        state = read_until(port, "state ")
        if "mode=level" in state:
            return state
        if "mode=message" not in state:
            raise RuntimeError(f"Expected a level or introductory message after confirmation: {state}")
    raise RuntimeError("Introductory messages did not reach a level")


def read_text_screen(port, expected_mode, expected_confirm=None):
    send(port, "screen")
    header = read_until(port, "textscreen ")
    expect_fields(header, f"mode={expected_mode}", "active=1", "columns=34", "rows=13")
    if expected_confirm is not None:
        expect_fields(header, f"text_confirm={expected_confirm}")
    rows = [quoted_field(read_until(port, "textrow "), "text") for _ in range(13)]
    if any(len(row) != 34 for row in rows):
        raise RuntimeError(f"Expected 34-column terminal rows: {rows}")
    return rows


def read_browser_art(port, selected_index):
    send(port, f"select {selected_index}")
    expect_fields(read_until(port, "select "), "changed=1", f"selected={selected_index}")
    send(port, "art")
    header = read_until(port, "browserart ")
    expect_fields(
        header,
        "active=1",
        f"selected={selected_index}",
        f"first={(selected_index // 8) * 8}",
        "background_source=compiler_ir",
        "scrollbar=win31",
        "scrollbar_colors=428bdd-0f192a",
        "scrollbar_separator=1",
        "list_panel=black1px",
        "row_x=6",
        "row_width=290",
        "scrollbar_x=298",
    )
    rows = [read_until(port, "artrow ") for _ in range(integer_field(header, "visible"))]
    by_index = {integer_field(line, "index"): line for line in rows}
    if selected_index not in by_index:
        raise RuntimeError(f"Selected game is absent from its browser-art page: {rows}")
    return header, by_index[selected_index]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", required=True)
    parser.add_argument("--baud", type=int, default=115200)
    parser.add_argument("--expected-games", type=int, default=0)
    args = parser.parse_args()

    with serial.Serial(args.port, args.baud, timeout=0.25) as port:
        time.sleep(1.0)
        port.reset_input_buffer()
        send(port, "ping")
        read_until(port, "ok pong")
        send(port, "render")
        expect_fields(
            read_until(port, "render "),
            "mode=lcd",
            "initialized=1",
            "err=ESP_OK",
            "width=320",
            "height=240",
            "orientation=landscape",
            "rotation=ccw",
            "panel_madctl=0xa8",
            "text_ui=vanilla",
            "terminal=34x13",
            "text_cells=6x13",
            "text_scale=1",
            "text_bounds=204x169",
            "text_margin_x=58",
            "text_margin_top=35",
            "text_margin_bottom=36",
            "title_confirm_ms=300",
            "message_confirm_ms=150",
            "browser_ui=sprite_tiles",
            "browser_title=Puzzle-Pocket",
            "browser_chrome=brick4x",
            "browser_background=0f192a-162339",
            "browser_highlight=ffa500",
            "browser_subordinate=ae81ff",
            "browser_scrollbar=win31",
            "browser_scrollbar_colors=428bdd-0f192a",
            "browser_scrollbar_separator=1",
            "browser_list_panel=black1px",
            "browser_rows=8",
            "browser_page_step=8",
            "browser_background_scale=2",
            "browser_player_target=9",
            "browser_progress=pie-medal",
            "browser_title_clip=ellipsis",
            "browser_title_marquee_ms=750",
            "browser_title_step_ms=180",
        )
        send(port, "input")
        input_status = read_until(port, "input ")
        expect_fields(
            input_status,
            "mode=mcp23017",
            "touch=disabled",
            "touch_err=ESP_OK",
            "mcp_initialized=1",
            "mcp_err=ESP_OK",
            "gpio_a=",
            "gpio_b=",
        )
        send(port, "browser")
        read_until(port, "browser ")
        send(port, "games")
        games_header = read_until(port, "games ")
        game_count = integer_field(games_header, "count")
        if args.expected_games and game_count != args.expected_games:
            raise RuntimeError(f"Expected {args.expected_games} games, got {game_count}")
        if game_count < 3:
            raise RuntimeError(f"Expected a multi-game catalog, got {game_count}")
        listed = [read_until(port, "game ") for _ in range(game_count)]
        titles = [quoted_field(line, "title") for line in listed]
        if titles != sorted(titles, key=str.casefold):
            raise RuntimeError("Game catalog is not sorted alphabetically by title")
        by_id = {game_field(line, "id"): integer_field(line, "index") for line in listed}
        long_title_id = (
            "individuals_can_produce_a_society_but_can_a_society_produce_individuals"
        )
        for identifier in ("whaleworld", "bouncers", long_title_id):
            if identifier not in by_id:
                raise RuntimeError(f"Required smoke-test game {identifier!r} is not in the catalog")

        long_header, _ = read_browser_art(port, by_id[long_title_id])
        expect_fields(
            long_header,
            "page_step=8",
            "progress=pie-medal",
            "title_clipped=1",
            "title_offset=0",
            "marquee_frame=0",
        )
        time.sleep(1.3)
        send(port, "art")
        marquee_header = read_until(port, "browserart ")
        expect_fields(marquee_header, "title_clipped=1")
        if integer_field(marquee_header, "title_offset") <= 0:
            raise RuntimeError(f"Selected long title did not begin scrolling: {marquee_header}")
        for _ in range(integer_field(marquee_header, "visible")):
            read_until(port, "artrow ")

        whaleworld_art_header, whaleworld_art = read_browser_art(port, by_id["whaleworld"])
        expect_fields(
            whaleworld_art,
            'background="background"',
            'player="player"',
        )
        if integer_field(whaleworld_art, "player_scale") < 1:
            raise RuntimeError(f"Whale World player artwork is not integer-scaled: {whaleworld_art}")
        send(port, "ambient")
        ambient_status = read_until(port, "ambient ")
        expect_fields(
            ambient_status,
            "initialized=1",
            "err=ESP_OK",
            "gpio=42",
            "brightness_cap=25",
            "game_id=whaleworld",
            "source=metadata",
            "red=60",
            "green=35",
            "blue=13",
        )
        for channel in ("red", "green", "blue"):
            value = integer_field(ambient_status, channel)
            if value > 64:
                raise RuntimeError(f"Ambient {channel} channel exceeds 25% cap: {value}")

        bouncers_art_header, bouncers_art = read_browser_art(port, by_id["bouncers"])
        expect_fields(
            bouncers_art,
            'background="bg"',
            'player="selection"',
        )
        if integer_field(bouncers_art, "player_scale") < 1:
            raise RuntimeError(f"Bouncers player artwork is not integer-scaled: {bouncers_art}")
        if integer_field(bouncers_art_header, "scroll_thumb_y") <= integer_field(
            whaleworld_art_header, "scroll_thumb_y"
        ):
            raise RuntimeError(
                "Browser scrollbar thumb did not advance between artwork pages: "
                f"{whaleworld_art_header} / {bouncers_art_header}"
            )

        send(port, "select 0")
        expect_fields(read_until(port, "select "), "changed=1", "selected=0")

        first_id = game_field(listed[0], "id")
        last_id = game_field(listed[-1], "id")
        last_index = game_count - 1
        send(port, "state")
        initial = read_until(port, "state ")
        expect_fields(initial, "mode=browser", f"cartridges={game_count}", f"game_id={first_id}")

        send(port, "move right")
        expect_fields(read_until(port, "move dir=right "), "moved=1")
        send(port, "state")
        expect_fields(read_until(port, "state "), "mode=browser", "cartridge=8")
        send(port, "move left")
        expect_fields(read_until(port, "move dir=left "), "moved=1")
        send(port, "state")
        expect_fields(read_until(port, "state "), "mode=browser", "cartridge=0")

        send(port, "move up")
        browser_move = read_until(port, "move dir=up ")
        expect_fields(browser_move, "moved=1", "render_us=")
        if integer_field(browser_move, "render_us") > 150000:
            raise RuntimeError(f"Sprite browser render exceeded 150 ms: {browser_move}")
        send(port, "state")
        expect_fields(read_until(port, "state "), "mode=browser", f"cartridge={last_index}", f"game_id={last_id}")
        send(port, "move down")
        expect_fields(read_until(port, "move dir=down "), "moved=1")

        send(port, f"select {by_id['whaleworld']}")
        expect_fields(read_until(port, "select "), "changed=1", f"selected={by_id['whaleworld']}")
        send(port, "action")
        expect_fields(read_until(port, "action "), "changed=1", "mode=title")
        expect_fields(advance_to_level(port), "mode=level")

        send(port, "browser")
        expect_fields(read_until(port, "browser "), "changed=1", f"count={game_count}")
        send(port, f"select {by_id['bouncers']}")
        expect_fields(read_until(port, "select "), "changed=1", f"selected={by_id['bouncers']}")
        send(port, "state")
        selected = read_until(port, "state ")
        expect_fields(selected, "mode=browser", f"cartridge={by_id['bouncers']}", "game_id=bouncers")
        send(port, "ambient")
        property_ambient = read_until(port, "ambient ")
        expect_fields(
            property_ambient,
            "game_id=bouncers",
            "source=background_object",
            "color_bgr555=0x0842",
            "red=4",
            "green=4",
            "blue=4",
        )
        send(port, "erase save")
        read_until(port, "save cleared=")

        send(port, "action")
        expect_fields(read_until(port, "action "), "changed=1", "mode=title")
        send(port, "ambient")
        title_ambient = read_until(port, "ambient ")
        expect_fields(
            title_ambient,
            "game_id=bouncers",
            "source=background_object",
            "red=4",
            "green=4",
            "blue=4",
        )
        send(port, "action")
        expect_fields(
            read_until(port, "action "),
            "changed=1",
            "mode=title",
            "text_confirm=title",
        )
        confirming_title_rows = read_text_screen(port, "title", "title")
        if not any("Bouncers" in row for row in confirming_title_rows):
            raise RuntimeError(f"Vanilla title screen omitted the game title: {confirming_title_rows}")
        if not any("start game" in row and "#" in row for row in confirming_title_rows):
            raise RuntimeError(f"Title confirmation animation row is missing: {confirming_title_rows}")
        if not any("A to action" in row for row in confirming_title_rows):
            raise RuntimeError(f"Pocket Card action label missing from title controls: {confirming_title_rows}")
        time.sleep(0.38)
        send(port, "state")
        expect_fields(read_until(port, "state "), "mode=message", "text_confirm=none")
        message_rows = read_text_screen(port, "message")
        if not any("place bouncers, hit play" in row for row in message_rows):
            raise RuntimeError(f"Vanilla message screen omitted its centered text: {message_rows}")
        if not any("A to continue" in row for row in message_rows):
            raise RuntimeError(f"Vanilla message screen omitted its continue prompt: {message_rows}")
        send(port, "action")
        expect_fields(
            read_until(port, "action "),
            "changed=1",
            "mode=message",
            "text_confirm=message",
        )
        closing_message_rows = read_text_screen(port, "message", "message")
        if any("A to continue" in row for row in closing_message_rows):
            raise RuntimeError(f"Message prompt remained visible while closing: {closing_message_rows}")
        time.sleep(0.2)
        send(port, "state")
        expect_fields(read_until(port, "state "), "mode=level", "text_confirm=none")
        send(port, "profile")
        profile = read_until(port, "profile ")
        expect_fields(profile, "heap_free=", "psram_free=", "stack_main=")

        send(port, "browser")
        read_until(port, "browser ")
        progress_header, progress_art = read_browser_art(port, by_id["bouncers"])
        expect_fields(
            progress_header,
            "progress=pie-medal",
        )
        expect_fields(
            progress_art,
            "has_save=1",
            "saved_level=1",
            "best_level=1",
            "completed=0",
        )
        if integer_field(progress_art, "completion_percent") <= 0:
            raise RuntimeError(f"Bouncers completion pie did not advance: {progress_art}")
        send(port, f"select {last_index}")
        expect_fields(read_until(port, "select "), "changed=1", f"selected={last_index}")
        send(port, "action")
        expect_fields(read_until(port, "action "), "changed=1", "mode=title")
        expect_fields(advance_to_level(port), "mode=level")
        send(port, "profile")
        large_profile = read_until(port, "profile ")
        expect_fields(large_profile, "heap_free=", "psram_free=", "stack_main=")
        send(port, "browser")
        read_until(port, "browser ")
        send(port, f"select {by_id['whaleworld']}")
        expect_fields(read_until(port, "select "), "changed=1", f"selected={by_id['whaleworld']}")
        send(port, "ambient")
        final_ambient = read_until(port, "ambient ")
        expect_fields(final_ambient, "game_id=whaleworld", "red=60", "green=35", "blue=13")
        send(port, "reboot")
        read_until(port, "ok rebooting")
        time.sleep(1.2)
        port.reset_input_buffer()
        send(port, "ping")
        read_until(port, "ok pong")
        send(port, "state")
        restored_selection = read_until(port, "state ")
        expect_fields(
            restored_selection,
            "mode=browser",
            f"cartridge={last_index}",
            f"game_id={last_id}",
        )
        print(f"browser_test initial={initial}")
        print(f"browser_test input={input_status}")
        print(f"browser_test ambient={ambient_status}")
        print(f"browser_test title_ambient={title_ambient}")
        print(f"browser_test property_ambient={property_ambient}")
        print(f"browser_test final_ambient={final_ambient}")
        print(f"browser_test selected={selected}")
        print(f"browser_test whaleworld_art={whaleworld_art_header}")
        print(f"browser_test bouncers_art={bouncers_art_header}")
        print(f"browser_test progress_art={progress_art}")
        print(f"browser_test marquee={marquee_header}")
        print(f"browser_test browser_move={browser_move}")
        print(f"browser_test profile={profile}")
        print(f"browser_test last_game={last_id} restored={restored_selection} large_profile={large_profile}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"browser_test failed: {exc}", file=sys.stderr)
        raise SystemExit(1)
