#include "pocket_gameplay.hpp"
#include "pocket_frame.hpp"

#include <algorithm>
#include <cassert>
#include <fstream>
#include <iterator>
#include <string>
#include <vector>

namespace {

using Action = ps_probe::PlayerAction;

void exercise(const char* path, bool with_message) {
    std::ifstream input(path);
    const std::string ir(std::istreambuf_iterator<char>(input), {});
    ps_game* game = nullptr;
    ps_full_state* state = nullptr;
    ps_error* error = nullptr;
    assert(ps_load_ir_json(ir.data(), ir.size(), &game, &error));
    assert(ps_full_state_create(game, &state, &error));
    assert(ps_full_state_load_level(state, 0, &error));
    pocket_card::PocketGameplay player(game, state);
    const auto status = [&] {
        ps_full_state_status_info result{};
        ps_full_state_status(state, &result);
        return result;
    };
    const auto at = [&](int x, int y) {
        int32_t px, py;
        assert(ps_full_state_first_player_position(state, &px, &py));
        assert(px == x && py == y);
    };
    const auto send = [&](Action action, bool repeated = false) {
        assert(player.handle_input(action, repeated));
    };
    const auto walk = [&](const std::string& path) {
        for (char c : path) {
            switch (c) {
                case 'U': send(Action::MoveUp); break;
                case 'D': send(Action::MoveDown); break;
                case 'L': send(Action::MoveLeft); break;
                case 'R': send(Action::MoveRight); break;
                default: assert(false);
            }
        }
    };

    assert(player.take_redraw(false));
    assert(!player.take_redraw(false));
    assert(player.wait_ms(600000) == player.kNoTimer);
    assert(!player.tick_if_due(600000));
    if (with_message) {
        // The unmodified demo has no gameplay Action rule. A message makes
        // it possible to observe whether Action leaks through Menu.
        send(Action::OpenMenu);
        send(Action::Action);
        assert(status().mode == PS_FULL_STATE_MODE_MESSAGE);
        send(Action::CloseMenu);
        send(Action::Action);
        assert(status().mode == PS_FULL_STATE_MODE_LEVEL);
        at(2, 3);
    } else {
        at(2, 3);
        send(Action::MoveUp);
        send(Action::MoveUp, true);
        at(2, 1);
        send(Action::OpenMenu);
        send(Action::MoveDown);
        send(Action::MoveDown, true);
        at(2, 1);
        send(Action::Undo);
        at(2, 2);
        send(Action::Restart);
        at(2, 3);
        assert(player.menu_open());
        send(Action::OpenMenu);
        assert(!player.menu_open());
        send(Action::MoveDown, true);  // Still held after closing Menu.
        at(2, 3);
        send(Action::MoveDown);
        at(2, 4);
        send(Action::Restart);

        for (int pass = 0; pass < 2; ++pass) {
            walk("DLURRRDLULLDDRULURUULDRDDRRULDLUU");
            assert(status().current_level_index == 1);
            at(3, 2);
            send(Action::MoveUp, true);  // Held across level transition.
            at(3, 2);
            walk("RDDLRUULDUULLDDR");
            assert(status().mode == PS_FULL_STATE_MODE_TITLE);
            assert(player.wait_ms(600000) == player.kNoTimer);
            send(Action::Action);  // Already in the winning batch.
            send(Action::OpenMenu);
            assert(status().mode == PS_FULL_STATE_MODE_TITLE && !player.menu_open());
            constexpr int w = pocket_card::kDisplayWidth;
            std::vector<uint16_t> pixels(w * pocket_card::kDisplayHeight);
            player.draw_completion(pixels.data());
            // Both the heading and the replay instruction must be visible.
            const auto ink = [&](uint16_t pixel) { return pixel != pixels.front(); };
            assert(std::any_of(pixels.begin(), pixels.begin() + w * 120, ink));
            assert(std::any_of(pixels.begin() + w * 120, pixels.end(), ink));
            send(Action::Restart);
            send(Action::Undo);
            assert(status().mode == PS_FULL_STATE_MODE_TITLE);
            send(Action::Action);
            send(Action::MoveRight, true);
            assert(status().mode == PS_FULL_STATE_MODE_LEVEL);
            assert(status().current_level_index == 0 && !status().can_undo);
            at(2, 3);
        }
    }

    ps_full_state_destroy(state);
    ps_free_game(game);
}

void exercise_timers(const char* path, int again_only_ms = 0) {
    std::ifstream input(path);
    const std::string ir(std::istreambuf_iterator<char>(input), {});
    ps_game* game = nullptr;
    ps_full_state* state = nullptr;
    ps_error* error = nullptr;
    assert(ps_load_ir_json(ir.data(), ir.size(), &game, &error));
    assert(ps_full_state_create(game, &state, &error));
    assert(ps_full_state_load_level(state, 0, &error));
    // Keep absolute time above the 32-bit millisecond range.
    constexpr int64_t base = 1LL << 33;
    pocket_card::PocketGameplay player(game, state, base);
    const auto at = [&](int expected) {
        int32_t x, y;
        assert(ps_full_state_first_player_position(state, &x, &y));
        assert(x == expected && y == 0);
    };
    const auto step = [&](int64_t ms, int expected, int wait, bool redraw) {
        assert(player.tick_if_due(base + ms));
        at(expected);
        assert(player.take_redraw(false) == redraw);
        assert(!player.tick_if_due(base + ms));
        assert(player.wait_ms(base + ms) == wait);
    };
    assert(player.take_redraw(false));
    if (again_only_ms) {
        assert(player.wait_ms(base) == player.kNoTimer);
        assert(!player.tick_if_due(base + 60000));
        assert(player.handle_input(Action::Action, false, base + 60000));
        at(1);
        assert(player.take_redraw(false));
        for (int i = 1; i <= 3; ++i) {
            const auto deadline = 60000 + i * again_only_ms;
            assert(player.wait_ms(base + deadline - 1) == 1);
            assert(!player.tick_if_due(base + deadline - 1));
            step(deadline, i + 1, i == 3 ? player.kNoTimer : again_only_ms, true);
        }
        assert(!ps_full_state_pending_again(state));
        assert(!player.tick_if_due(base + 120000));
        assert(!player.take_redraw(false));
        ps_full_state_destroy(state);
        ps_free_game(game);
        return;
    }
    assert(player.wait_ms(base) == 100);
    assert(!player.tick_if_due(base + 99));
    assert(!player.take_redraw(false));
    // P....  with  right [ Player | no Player ] -> [ > Player | ] again
    step(100, 1, 40, true);
    assert(ps_full_state_pending_again(state));
    assert(player.handle_input(Action::MoveLeft, false, base + 105));
    at(1);
    assert(!player.take_redraw(false));
    assert(!player.tick_if_due(base + 139));
    step(140, 2, 40, true);
    assert(player.handle_input(Action::OpenMenu, false, base + 150));
    assert(player.wait_ms(base + 151) == player.kNoTimer);
    assert(player.take_redraw(false));
    assert(!player.take_redraw(false));
    assert(player.take_redraw(true));   // Mute indication visible on Menu.
    assert(!player.tick_if_due(base + 2150));
    at(2);
    assert(player.handle_input(Action::CloseMenu, false, base + 2150));
    assert(player.take_redraw(true));
    assert(!player.take_redraw(false));
    assert(player.wait_ms(base + 2150) == 30);
    step(2180, 3, 40, true);
    step(2220, 4, 100, true);
    assert(!ps_full_state_pending_again(state));
    // This turn can't move. It mustn't keep postponing periodic updates.
    assert(player.handle_input(Action::MoveRight, false, base + 2310));
    assert(player.wait_ms(base + 2310) == 10);
    (void)player.take_redraw(false);
    step(2320, 4, 100, false);
    step(9999, 4, 100, false);  // No catch-up storm.
    assert(player.handle_input(Action::Restart, false, base + 10000));
    at(0);
    assert(player.wait_ms(base + 10000) == 100);
    ps_full_state_destroy(state);
    ps_free_game(game);
}

void exercise_display() {
    using namespace pocket_card;
    std::vector<uint16_t> pixels(kDisplayWidth * kDisplayHeight, 0);
    auto previous = pixels;
    PocketFrame frame(previous.data());
    int writes = 0, count = 0;
    const auto send = [&](const uint16_t* data, int y, int rows) {
        assert(y >= 0 && rows > 0 && y + rows <= kDisplayHeight);
        assert(data == pixels.data() + kDisplayWidth * y);
        ++writes;
        count += kDisplayWidth * rows;
        return true;
    };
    assert(frame.present(pixels.data(), send));
    assert(count == pixels.size()); // First frame always initializes panel RAM.
    count = writes = 0;
    assert(frame.present(pixels.data(), send));
    assert(writes == 0);
    pixels.front() = pixels.back() = 0xffff;
    assert(frame.present(pixels.data(), send));
    assert(writes == 2 && count == 2 * PocketFrame::kRows * kDisplayWidth && previous == pixels);
    pixels[20] = 15;
    assert(!frame.present(pixels.data(), [](const uint16_t*, int, int) { return false; }));
    count = 0;
    assert(frame.present(pixels.data(), send));
    assert(count == pixels.size());
    PocketFrame fallback(nullptr);
    count = writes = 0;
    assert(fallback.present(pixels.data(), send));
    assert(writes == 1 && count == pixels.size());
}

} // namespace

int main(int argc, char** argv) {
    assert(argc == 6);
    exercise_display();
    exercise_timers(argv[3]);
    exercise_timers(argv[4], 150);
    exercise_timers(argv[5], 1);
    exercise(argv[1], false);
    exercise(argv[2], true);
}
