#pragma once

#include "mcp23017.hpp"
#include "ps_touch_gestures.hpp"

namespace pocket_card {

struct ButtonDef {
    uint8_t port_mask;
    bool port_b;
    ps_probe::PlayerAction action;
    const char* label;
};

// Rev B. Presses confirmed in the same poll are delivered in this order.
inline constexpr ButtonDef kButtons[] = {
    {0x01, true,  ps_probe::PlayerAction::MoveUp,    "up"},
    {0x01, false, ps_probe::PlayerAction::MoveDown,  "down"},
    {0x08, false, ps_probe::PlayerAction::MoveLeft,  "left"},
    {0x10, false, ps_probe::PlayerAction::MoveRight, "right"},
    {0x02, true,  ps_probe::PlayerAction::Action,    "action"},
    {0x20, false, ps_probe::PlayerAction::Undo,      "undo"},
    {0x04, false, ps_probe::PlayerAction::OpenMenu,  "menu"},
    {0x02, false, ps_probe::PlayerAction::Restart,   "reset"},
};

inline constexpr uint8_t kMuteMaskA = 0x40;
inline constexpr auto kButtonCount = sizeof(kButtons) / sizeof(kButtons[0]);

constexpr bool mute_closed(Mcp23017GpioSnapshot sample) {
    return (sample.gpio_a & kMuteMaskA) == 0;
}

constexpr uint32_t button_mask(Mcp23017GpioSnapshot sample) {
    uint32_t mask = 0;
    for (unsigned i = 0; i < kButtonCount; ++i) {
        const auto& button = kButtons[i];
        if (((button.port_b ? sample.gpio_b : sample.gpio_a) & button.port_mask) == 0) {
            mask |= 1U << i;
        }
    }
    return mask;
}

} // namespace pocket_card
