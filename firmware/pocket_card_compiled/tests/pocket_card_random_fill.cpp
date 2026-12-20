#include <cstdio>
#include <string>
#include <vector>
#include "generated_game.hpp"

int main() {
    auto game = ps_gba_game_riverpuzzle;
    auto level = game.levels[0];
    const auto *initial = level.object_words;
    std::vector<uint32_t> board(level.width * level.height);
    game.levels = &level;
    game.level_count = 1;
    level.object_words = board.data();
    std::vector<uint8_t> arena(ps_gba_session_required_bytes(&game));
    const ps_input inputs[] = {PS_INPUT_RIGHT, PS_INPUT_LEFT, PS_INPUT_DOWN, PS_INPUT_UP,
                               PS_INPUT_ACTION, PS_INPUT_LEFT, PS_INPUT_RIGHT, PS_INPUT_UP};
    // Both water variants belong to layer zero. Fewer tiles exercise early
    // convergence, while the normal board usually hits the 200-pass limit.
    for (int water : {0, 1, 2, 3, 6, 7, 10, 35}) {
        int remaining = water;
        for (size_t t = 0; t < board.size(); ++t) {
            board[t] = initial[t];
            if ((board[t] & 6) && --remaining < 0) board[t] = (board[t] & ~7u) | 1u;
        }
        for (int run = 0; run < 8; ++run) {
            auto *session = ps_gba_session_init(arena.data(), arena.size(), &game);
            if (!ps_gba_load_level_with_seed(session, 0, std::to_string(run).c_str())) return 1;
            for (int t = 0; t < 40; ++t) {
                if (t == 15) ps_gba_undo(session);
                if (t == 30) ps_gba_restart(session);
                ps_gba_status status{};
                ps_gba_status_get(session, &status);
                const auto input = status.pending_again ? PS_INPUT_TICK : inputs[(t + run) % 8];
                const auto step = ps_gba_step(session, input);
                ps_gba_rng_state state{};
                ps_gba_random_state_get(session, &state);
                std::printf("%d %d %d %d%d%d%d %d %d ", water, run, t, step.changed,
                            step.transitioned, step.won, step.restarted, state.i, state.j);
                for (auto byte : state.s) std::printf("%02x", byte);
                for (size_t i = 0; i < board.size(); ++i)
                    std::printf(" %x", ps_gba_board_words(session)[i]);
                for (size_t i = 0; i < step.audio_event_count; ++i)
                    std::printf(" s%d", step.audio_events[i].seed);
                for (size_t i = 0; i < step.ui_audio_event_count; ++i)
                    std::printf(" u%d", step.ui_audio_events[i].seed);
                std::puts("");
            }
        }
    }
}
