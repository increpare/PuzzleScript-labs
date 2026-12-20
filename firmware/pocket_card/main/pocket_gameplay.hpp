#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <limits>

#include "probe_config.hpp"
#include "ps_touch_gestures.hpp"
#include "ps_ui_draw.hpp"
#include "puzzlescript/puzzlescript.h"

namespace pocket_card {

inline int interval_ms(const ps_game* game, const char* key, int fallback, int zero_ms) {
    const char* value = ps_game_metadata_value(game, key);
    if (!value) return fallback;
    char* end = nullptr;
    const double ms = std::strtod(value, &end) * 1000.0;
    if (end == value || *end != '\0' || !std::isfinite(ms) || ms < 0 ||
        ms > std::numeric_limits<int>::max()) return fallback;
    // A zero again_interval requests another turn as soon as possible. Still
    // yield between turns. Zero realtime_interval disables periodic turns.
    if (ms == 0) return zero_ms;
    return std::max(1, static_cast<int>(std::round(ms)));
}

// The player supplies monotonic milliseconds. No wall clock reads or RTOS
// dependencies here, so the exact timing policy can be exercised on the host.
class PocketGameplay {
public:
    static constexpr int64_t kNoTimer = -1;

    PocketGameplay(const ps_game* game, ps_full_state* state, int64_t now_ms = 0)
        : game_(game), state_(state),
          again_ms_(interval_ms(game, "again_interval", 150, 1)),
          realtime_ms_(interval_ms(game, "realtime_interval", 0, 0)) {
        reschedule(now_ms);
    }

    bool menu_open() const { return menu_open_; }

    int64_t wait_ms(int64_t now_ms) const {
        if (menu_open_ || due_ms_ == kNoTimer) return kNoTimer;
        return std::max<int64_t>(0, due_ms_ - now_ms);
    }

    // Consume a single deadline. A slow render must not produce a burst of
    // catch-up steps. Pending AGAIN owns the timer until its chain ends.
    bool tick_if_due(int64_t now_ms) {
        if (wait_ms(now_ms) != 0) return false;
        turn(PS_INPUT_TICK, now_ms);
        return true;
    }

    bool take_redraw(bool muted) {
        const bool redraw = dirty_ || (menu_open_ && muted != last_muted_);
        dirty_ = false;
        last_muted_ = muted;
        return redraw;
    }

    // Ignored inputs are normal. Only a failed level reload is an error.
    bool handle_input(ps_probe::PlayerAction action, bool repeated = false, int64_t now_ms = 0) {
        using Action = ps_probe::PlayerAction;
        ps_full_state_status_info status{};
        ps_full_state_status(state_, &status);
        if (status.mode == PS_FULL_STATE_MODE_TITLE) {
            // A second queued press must not skip the completion screen.
            if (!completion_shown_ || action != Action::Action) return true;
            completion_shown_ = false;
            ps_error* error = nullptr;
            const bool loaded = ps_full_state_load_level(state_, 0, &error);
            ps_free_error(error);
            if (loaded) {
                dirty_ = true;
                reschedule(now_ms);
            }
            return loaded;
        }

        if (action == Action::OpenMenu || action == Action::CloseMenu) {
            if (!menu_open_ && action == Action::CloseMenu) return true;
            if (menu_open_) {
                if (due_ms_ != kNoTimer) due_ms_ += now_ms - paused_ms_;
            } else {
                paused_ms_ = now_ms;
            }
            menu_open_ = !menu_open_;
            dirty_ = true;
            repeat_allowed_ = false;
            return true;
        }
        if (action == Action::Undo || action == Action::Restart) {
            const bool ok = action == Action::Undo ? ps_full_state_undo(state_)
                                                   : ps_full_state_restart(state_);
            if (ok) {
                dirty_ = true;
                repeat_allowed_ = false;
                reschedule(menu_open_ ? paused_ms_ : now_ms);
            }
            return true;
        }
        if (menu_open_ || (repeated && !repeat_allowed_)) return true;
        // Match the browser: user turns cannot interrupt a pending AGAIN.
        if (status.mode == PS_FULL_STATE_MODE_LEVEL && ps_full_state_pending_again(state_)) return true;
        if (action == Action::Action) {
            if (status.mode != PS_FULL_STATE_MODE_MESSAGE && ps_game_has_metadata(game_, "noaction")) {
                return true;
            }
        } else {
            if (status.mode != PS_FULL_STATE_MODE_LEVEL) return true;
            if (action != Action::MoveUp && action != Action::MoveDown &&
                action != Action::MoveLeft && action != Action::MoveRight) return true;
            repeat_allowed_ = true;
        }
        turn(ps_probe::player_action_to_ps_input(action), now_ms);
        return true;
    }

    void draw_completion(uint16_t* pixels) {
        constexpr int w = kDisplayWidth, h = kDisplayHeight;
        ps_probe::ui_fill_rect(pixels, w, h, 0, 0, w, h, 0x1082);
        ps_probe::ui_draw_centered_text(pixels, w, h, h / 2 - 30, "GAME COMPLETE", 0xFFFF, 3);
        ps_probe::ui_draw_centered_text(pixels, w, h, h / 2 + 14, "ACTION TO PLAY AGAIN", 0xC618, 2);
        completion_shown_ = true;
        repeat_allowed_ = false;
    }

private:
    void reschedule(int64_t now_ms, bool preserve_realtime = false) {
        ps_full_state_status_info status{};
        ps_full_state_status(state_, &status);
        if (status.mode != PS_FULL_STATE_MODE_LEVEL) {
            due_ms_ = kNoTimer;
        } else if (ps_full_state_pending_again(state_)) {
            due_ms_ = now_ms + again_ms_;
        } else if (!preserve_realtime) {
            due_ms_ = realtime_ms_ ? now_ms + realtime_ms_ : kNoTimer;
        }
    }

    void turn(ps_input input, int64_t now_ms) {
        const auto result = ps_full_state_turn(state_, input);
        dirty_ |= result.changed || result.transitioned || result.won || result.restarted;
        if (result.transitioned || result.restarted) repeat_allowed_ = false;
        // Ordinary input must not postpone a periodic tick indefinitely.
        reschedule(now_ms, input != PS_INPUT_TICK && !result.transitioned && !result.restarted);
    }

    const ps_game* game_;
    ps_full_state* state_;
    const int again_ms_;
    const int realtime_ms_;
    int64_t due_ms_ = kNoTimer;
    int64_t paused_ms_ = 0;
    bool menu_open_ = false;
    bool completion_shown_ = false;
    bool repeat_allowed_ = false;
    bool dirty_ = true;
    bool last_muted_ = true;
};

} // namespace pocket_card
