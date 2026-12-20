#pragma once

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <cstring>

#include "probe_config.hpp"

namespace pocket_card {

// The panel retains its pixels. Compare full-width strips so a rule that
// changes internal state without changing the image costs no LCD transfer.
// The optional shadow is in PSRAM, never a DMA source.
class PocketFrame {
public:
    static constexpr int kRows = 16;

    explicit PocketFrame(uint16_t* shadow) : shadow_(shadow) {}

    template<class Write>
    bool present(const uint16_t* frame, Write write) {
        if (!shadow_) return write(frame, 0, kDisplayHeight);
        for (int y = 0; y < kDisplayHeight; y += kRows) {
            const int rows = std::min(kRows, kDisplayHeight - y);
            const size_t bytes = rows * kDisplayWidth * sizeof(*frame);
            const auto* pixels = frame + y * kDisplayWidth;
            auto* previous = shadow_ + y * kDisplayWidth;
            if (valid_ && std::memcmp(previous, pixels, bytes) == 0) continue;
            if (!write(pixels, y, rows)) {
                valid_ = false;
                return false;
            }
            std::memcpy(previous, pixels, bytes);
        }
        valid_ = true;
        return true;
    }

private:
    uint16_t* shadow_;
    bool valid_ = false;
};

} // namespace pocket_card
