#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <mutex>
#include <optional>

#include "controls_input.hpp"

namespace pocket_card {

// Only the sampler touches the expander. The player takes a bounded snapshot
// and releases the lock before running any game, rendering or display code.
class ControlsMailbox {
public:
    struct Batch {
        std::array<ps_probe::TouchGestureEvent, 32> events{};
        std::size_t count = 0;
        uint32_t dropped = 0;
        uint32_t read_errors = 0;
        bool muted = true;
        bool is_repeat = false;  // A repeat is always the only event in a batch.
    };

    // A held, debounced level by itself never wakes the renderer.
    bool publish(const ControlsUpdate& update) {
        const std::lock_guard lock(mutex_);
        const bool mute = !update.readable || update.muted;
        const bool changed = mute != pending_.muted || readable_ != update.readable;
        readable_ = update.readable;
        pending_.muted = mute;
        if (!update.readable) {
            ++pending_.read_errors;
            discard_pending();
            return changed;
        }
        // A slow frame may span many repeat deadlines. Keep a single repeat
        // only while still held and never let it compete with real presses.
        const auto& events = update.presses;
        bool new_repeat = false;
        if (!update.direction_held || !events.empty()) {
            repeat_.reset();
        } else if (pending_.count == 0 && update.repeat) {
            new_repeat = !repeat_.has_value();
            repeat_ = update.repeat;
        }
        // After a prolonged stall, discard the stale backlog as a unit.
        // Keep the new sample's simultaneous presses together and in order.
        if (events.size() > pending_.events.size() - pending_.count) {
            discard_pending();
        }
        if (events.size() > pending_.events.size()) {
            pending_.dropped += events.size();
            return true;
        }
        for (const auto& event : events) {
            pending_.events[pending_.count++] = event;
        }
        return changed || new_repeat || !events.empty();
    }

    Batch drain() {
        const std::lock_guard lock(mutex_);
        Batch result = pending_;
        if (repeat_) {
            result.is_repeat = true;
            result.events[result.count++] = *repeat_;
            repeat_.reset();
        }
        pending_.count = 0;
        pending_.dropped = 0;
        pending_.read_errors = 0;
        return result;
    }

private:
    void discard_pending() {
        repeat_.reset();
        pending_.dropped += pending_.count;
        pending_.count = 0;
    }
    std::mutex mutex_;
    Batch pending_;
    bool readable_ = true;
    std::optional<ps_probe::TouchGestureEvent> repeat_;
};

} // namespace pocket_card
