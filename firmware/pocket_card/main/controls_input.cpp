#include "controls_input.hpp"

#include "board_pins.hpp"

#include <algorithm>
#include <utility>

#include "esp_log.h"
#include "esp_timer.h"

namespace pocket_card {
namespace {

using Action = ps_probe::PlayerAction;
constexpr const char* kTag = "controls_input";
constexpr int kDebounceSamples = 3;  // 10 ms from first to third sample at 5 ms polling.
constexpr int kMaxSampleGapMs = 20;  // Allow jitter up to four nominal sample periods.
constexpr int kRestartHoldMs = 650;

bool repeatable_action(Action action) {
    return action == Action::MoveUp || action == Action::MoveDown ||
           action == Action::MoveLeft || action == Action::MoveRight;
}

} // namespace

esp_err_t ControlsInput::init() {
    invalidate_sample();
    const esp_err_t err = mcp23017_init();
    if (err != ESP_OK) {
        return err;
    }
    Mcp23017GpioSnapshot sample{};
    const esp_err_t read_err = mcp23017_read_gpio(&sample);
    if (read_err != ESP_OK) {
        return read_err;
    }
    last_read_ok_ = true;
    last_sample_ms_ = esp_timer_get_time() / 1000;
    update_mute(mute_closed(sample));
    // A key already held at boot must be released before its first press.
    const uint32_t raw = button_mask(sample);
    for (std::size_t i = 0; i < kButtonCount; ++i) {
        buttons_[i].pressed = (raw & (1U << i)) != 0;
    }
    ESP_LOGI(kTag, "MCP23017 controls ready (poll mode)");
    return ESP_OK;
}

void ControlsInput::set_repeat_interval_ms(int interval_ms) {
    repeat_interval_ms_ = std::max(50, interval_ms);
}

void ControlsInput::emit_edge(Action action) {
    pending_.push_back(ps_probe::TouchGestureEvent{action, 0, 0, 0});
}

void ControlsInput::interrupt_holds() {
    update_mute(true);
    repeat_button_ = kButtonCount;
    pending_repeat_.reset();
    restart_deadline_ms_ = 0;
    // Keep confirmed held keys latched, so reconnection cannot invent a press.
    for (auto& button : buttons_) button.changed_samples = 0;
}

void ControlsInput::invalidate_sample() {
    interrupt_holds();
    last_read_ok_ = false;
    pending_.clear();
}

void ControlsInput::update_mute(bool closed) {
    // Mute at once. Require consecutive open samples before enabling audio.
    open_samples_ = closed ? 0 : std::min(open_samples_ + 1, kDebounceSamples);
    const bool mute = open_samples_ < kDebounceSamples;
    if (mute != muted_) {
        ESP_ERROR_CHECK(gpio_set_level(kAmpEnableN, mute ? 1 : 0));
        muted_ = mute;
    }
}

void ControlsInput::poll() {
    Mcp23017GpioSnapshot sample{};
    if (mcp23017_read_gpio(&sample) != ESP_OK) {
        invalidate_sample();
        return;
    }
    const int64_t now = esp_timer_get_time() / 1000;
    // A delayed but successful read gives no evidence about the intervening
    // switch levels. Keep confirmed edges, but require a new continuous hold.
    if (last_read_ok_ && now - last_sample_ms_ > kMaxSampleGapMs) interrupt_holds();
    last_sample_ms_ = now;
    last_read_ok_ = true;
    update_mute(mute_closed(sample));
    const uint32_t raw = button_mask(sample);

    for (std::size_t i = 0; i < kButtonCount; ++i) {
        auto& button = buttons_[i];
        const Action action = kButtons[i].action;
        const bool pressed = (raw & (1U << i)) != 0;
        // A release at the deadline must stop a hold before debounce finishes.
        if (!pressed) {
            if (repeat_button_ == i) {
                repeat_button_ = kButtonCount;
                pending_repeat_.reset();
            }
            if (action == Action::Restart) restart_deadline_ms_ = 0;
        }
        if (pressed == button.pressed) {
            button.changed_samples = 0;
            continue;
        }
        if (++button.changed_samples < kDebounceSamples) continue;
        button.changed_samples = 0;
        button.pressed = pressed;
        if (!pressed) continue;

        if (action == Action::Restart) {
            restart_deadline_ms_ = now + kRestartHoldMs;
        } else {
            emit_edge(action);
            // Only the most recently accepted direction owns auto-repeat.
            if (repeatable_action(action)) {
                repeat_button_ = i;
                pending_repeat_.reset();
                last_repeat_ms_ = now;
            }
        }
    }

    if (repeat_button_ != kButtonCount && now - last_repeat_ms_ >= repeat_interval_ms_) {
        pending_repeat_ = ps_probe::TouchGestureEvent{kButtons[repeat_button_].action, 0, 0, 0};
        last_repeat_ms_ = now;
    }
    if (restart_deadline_ms_ && now >= restart_deadline_ms_) {
        emit_edge(Action::Restart);
        restart_deadline_ms_ = 0;
    }
}

ControlsUpdate ControlsInput::drain_update() {
    ControlsUpdate result{last_read_ok_, muted_, {}, repeat_button_ != kButtonCount, pending_repeat_};
    result.presses.swap(pending_);
    pending_repeat_.reset();
    return result;
}

std::vector<ps_probe::TouchGestureEvent> ControlsInput::drain_events() {
    auto update = drain_update();
    if (update.repeat) update.presses.push_back(*update.repeat);
    return std::move(update.presses);
}

} // namespace pocket_card
