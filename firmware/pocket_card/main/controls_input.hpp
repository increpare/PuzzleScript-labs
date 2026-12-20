#pragma once

#include <array>
#include <cstdint>
#include <optional>
#include <vector>

#include "controls_map.hpp"
#include "esp_err.h"

namespace pocket_card {

struct ControlsUpdate {
    bool readable;
    bool muted;
    std::vector<ps_probe::TouchGestureEvent> presses;
    bool direction_held = false;
    std::optional<ps_probe::TouchGestureEvent> repeat;
};

class ControlsInput {
public:
    esp_err_t init();
    void set_repeat_interval_ms(int interval_ms);
    void poll();
    bool last_read_ok() const { return last_read_ok_; }
    bool muted() const { return muted_; }
    ControlsUpdate drain_update();
    std::vector<ps_probe::TouchGestureEvent> drain_events();

private:
    struct ButtonState {
        bool pressed = false;
        uint8_t changed_samples = 0;
    };

    void emit_edge(ps_probe::PlayerAction action);
    void interrupt_holds();
    void invalidate_sample();
    void update_mute(bool closed);

    bool last_read_ok_ = false;
    int64_t last_sample_ms_ = 0;
    bool muted_ = true;
    int open_samples_ = 0;

    std::array<ButtonState, kButtonCount> buttons_{};
    int repeat_interval_ms_ = 150;
    std::size_t repeat_button_ = kButtonCount;
    std::optional<ps_probe::TouchGestureEvent> pending_repeat_;
    int64_t last_repeat_ms_ = 0;
    int64_t restart_deadline_ms_ = 0;
    std::vector<ps_probe::TouchGestureEvent> pending_;
};

} // namespace pocket_card
