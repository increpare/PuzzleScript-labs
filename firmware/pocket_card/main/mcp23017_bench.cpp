#include "mcp23017_bench.hpp"

#include "board_pins.hpp"
#include "controls_map.hpp"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

namespace pocket_card {

void run_mcp23017_bench() {
    constexpr auto tag = "mcp_bench";
    if (mcp23017_init(true) != ESP_OK) {
        ESP_LOGE(tag, "Check P4 and address straps (expected 0x20)");
        return;
    }
    // Leave the amplifier disabled throughout this continuity test.
    Mcp23017GpioSnapshot last{};
    bool first = true;
    while (true) {
        Mcp23017GpioSnapshot sample{};
        const int irq = gpio_get_level(kControlsInterrupt);
        if (mcp23017_read_gpio(&sample) != ESP_OK) {
            ESP_LOGE(tag, "Read failed");
            first = true;
            vTaskDelay(pdMS_TO_TICKS(500));
            continue;
        }
        const uint32_t mask = button_mask(sample);
        const uint32_t changed = mask ^ button_mask(last);
        if (first || changed || mute_closed(sample) != mute_closed(last)) {
            ESP_LOGI(tag, "A=%02X B=%02X INT before/after=%d/%d mute=%s",
                     sample.gpio_a, sample.gpio_b, irq, gpio_get_level(kControlsInterrupt),
                     mute_closed(sample) ? "closed" : "open");
            for (unsigned i = 0; i < kButtonCount; ++i) {
                if (first || (changed & (1U << i))) {
                    ESP_LOGI(tag, "%s %s", kButtons[i].label, mask & (1U << i) ? "pressed" : "released");
                }
            }
        }
        first = false;
        last = sample;
        vTaskDelay(pdMS_TO_TICKS(20));
    }
}

} // namespace pocket_card
