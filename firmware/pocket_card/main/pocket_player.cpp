#include "pocket_player.hpp"

#include <algorithm>
#include <atomic>
#include <memory>
#include <string>

#include "ambient_led.hpp"
#include "board_display.hpp"
#include "board_pins.hpp"
#include "controls_input.hpp"
#include "controls_mailbox.hpp"
#include "pocket_gameplay.hpp"
#include "pocket_frame.hpp"
#include "probe_config.hpp"
#include "ps_dot_font.hpp"
#include "ps_framebuffer.hpp"
#include "ps_renderer.hpp"
#include "ps_text_screen.hpp"
#include "ps_touch_gestures.hpp"
#include "ps_ui_draw.hpp"

#include "puzzlescript/puzzlescript.h"

#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

extern const uint8_t embedded_ir_start[] asm("_binary_sokoban_basic_ir_json_start");
extern const uint8_t embedded_ir_end[] asm("_binary_sokoban_basic_ir_json_end");

namespace pocket_card {
namespace {

constexpr const char* kTag = "pocket_player";
constexpr uint16_t kUiText = 0xFFFF;
constexpr uint16_t kUiMuted = 0xC618;

struct GameDeleter {
    void operator()(ps_game* game) const { ps_free_game(game); }
};
struct StateDeleter {
    void operator()(ps_full_state* state) const { ps_full_state_destroy(state); }
};
using GamePtr = std::unique_ptr<ps_game, GameDeleter>;
using StatePtr = std::unique_ptr<ps_full_state, StateDeleter>;

class ControlsSampler {
public:
    esp_err_t start(int repeat_ms) {
        const esp_err_t status = controls_.init();
        if (status != ESP_OK) {
            return status;
        }
        controls_.set_repeat_interval_ms(repeat_ms);
        stopped_ = xSemaphoreCreateBinary();
        if (!stopped_) {
            return ESP_ERR_NO_MEM;
        }
        changed_ = xSemaphoreCreateBinary();
        if (!changed_) {
            vSemaphoreDelete(stopped_);
            stopped_ = nullptr;
            return ESP_ERR_NO_MEM;
        }
        // The worker is the sole owner of controls_ from this point on.
        if (xTaskCreate(run, "pocket_input", 4096, this, uxTaskPriorityGet(nullptr) + 1,
                        nullptr) != pdPASS) {
            vSemaphoreDelete(changed_);
            vSemaphoreDelete(stopped_);
            stopped_ = nullptr;
            return ESP_ERR_NO_MEM;
        }
        return ESP_OK;
    }

    ~ControlsSampler() {
        if (stopped_) {
            stop_requested_.store(true);
            // Let the worker complete any I2C transaction and disable audio
            // before destroying the mailbox or the controls.
            xSemaphoreTake(stopped_, portMAX_DELAY);
            vSemaphoreDelete(changed_);
            vSemaphoreDelete(stopped_);
        }
    }

    // A binary signal latches input arriving during SPI or before the wait.
    // The mailbox, not the signal, owns the ordered presses and repeats.
    void wait(int64_t ms) {
        TickType_t delay = portMAX_DELAY;
        if (ms >= 0) {
            const auto ticks = (ms * configTICK_RATE_HZ + 999) / 1000;
            // Even a very short realtime/again interval can expire during
            // simulation with no DMA wait. Give the idle task a turn in that
            // case. An already latched input still returns immediately.
            delay = static_cast<TickType_t>(std::clamp<int64_t>(ticks, 1, portMAX_DELAY - 1));
        }
        (void)xSemaphoreTake(changed_, delay);
    }

    ControlsMailbox::Batch drain() { return mailbox_.drain(); }

private:
    static void run(void* context) {
        auto& self = *static_cast<ControlsSampler*>(context);
        constexpr TickType_t period = pdMS_TO_TICKS(5);
        static_assert(period > 0, "Pocket input requires at least a 200 Hz FreeRTOS tick");
        TickType_t wake = xTaskGetTickCount();
        // init() already took the first sample. Space the next one normally.
        while (!self.stop_requested_.load()) {
            if (xTaskDelayUntil(&wake, period) == pdFALSE) {
                // A slow read may span several periods. Never count a burst
                // of catch-up reads as several debounce samples.
                wake = xTaskGetTickCount();
                continue;
            }
            if (self.stop_requested_.load()) break;
            self.controls_.poll();
            if (self.mailbox_.publish(self.controls_.drain_update())) {
                xSemaphoreGive(self.changed_);
            }
        }
        ESP_ERROR_CHECK(gpio_set_level(kAmpEnableN, 1));
        xSemaphoreGive(self.stopped_);
        vTaskDelete(nullptr);
    }

    ControlsInput controls_;
    ControlsMailbox mailbox_;
    std::atomic<bool> stop_requested_{false};
    SemaphoreHandle_t changed_ = nullptr;
    SemaphoreHandle_t stopped_ = nullptr;
};

int64_t now_ms() {
    return esp_timer_get_time() / 1000;
}

uint16_t game_background_rgb565(const ps_game* game) {
    const char* color = ps_game_background_color(game);
    if (color == nullptr || color[0] != '#') {
        return 0x0000;
    }
    const auto hex = [](char ch) -> int {
        if (ch >= '0' && ch <= '9') {
            return ch - '0';
        }
        if (ch >= 'a' && ch <= 'f') {
            return 10 + ch - 'a';
        }
        if (ch >= 'A' && ch <= 'F') {
            return 10 + ch - 'A';
        }
        return 0;
    };
    if (color[1] == '\0') {
        return 0x0000;
    }
    if (color[4] != '\0' && color[7] == '\0') {
        const int r = (hex(color[1]) << 4) | hex(color[2]);
        const int g = (hex(color[3]) << 4) | hex(color[4]);
        const int b = (hex(color[5]) << 4) | hex(color[6]);
        return ps_probe::rgb565(static_cast<uint8_t>(r), static_cast<uint8_t>(g), static_cast<uint8_t>(b));
    }
    return 0x0000;
}

bool load_embedded_game(GamePtr& game, StatePtr& state, std::string& error_message) {
    const std::uintptr_t start_address = reinterpret_cast<std::uintptr_t>(embedded_ir_start);
    const std::uintptr_t end_address = reinterpret_cast<std::uintptr_t>(embedded_ir_end);
    if (!(end_address > start_address)) {
        error_message = "missing embedded game";
        return false;
    }

    ps_game* raw_game = nullptr;
    ps_error* error = nullptr;
    const std::size_t ir_size = static_cast<std::size_t>(end_address - start_address);
    if (!ps_load_ir_json(reinterpret_cast<const char*>(embedded_ir_start), ir_size, &raw_game, &error)) {
        error_message = "load_ir_failed";
        ps_free_error(error);
        ps_free_game(raw_game);
        return false;
    }
    game.reset(raw_game);

    ps_full_state* raw_state = nullptr;
    if (!ps_full_state_create(game.get(), &raw_state, &error)) {
        error_message = "create_runtime_failed";
        ps_free_error(error);
        return false;
    }
    state.reset(raw_state);

    if (!ps_full_state_load_level(state.get(), 0, &error)) {
        error_message = "load_level_failed";
        ps_free_error(error);
        return false;
    }
    return true;
}

void draw_message_screen(uint16_t* framebuffer, const ps_game* game, const ps_full_state* state) {
    const uint16_t bg = game_background_rgb565(game);
    const uint16_t fg = bg == 0x0000 ? kUiText : static_cast<uint16_t>(~bg);
    const auto rows = ps_probe::generate_message_rows(state);
    ps_probe::draw_text_rows(framebuffer, ps_probe::kNativeWidth, ps_probe::kNativeHeight, rows, fg, bg);
}

void draw_menu_overlay(uint16_t* framebuffer, uint16_t bg, uint16_t fg) {
    ps_probe::ui_dim_rect(
        framebuffer,
        ps_probe::kNativeWidth,
        ps_probe::kNativeHeight,
        0,
        0,
        ps_probe::kNativeWidth,
        ps_probe::kNativeHeight,
        bg,
        2);
    ps_probe::ui_draw_centered_text(
        framebuffer,
        ps_probe::kNativeWidth,
        ps_probe::kNativeHeight,
        ps_probe::kNativeHeight - 72,
        "UNDO  RESTART",
        fg,
        2);
    ps_probe::ui_draw_centered_text(
        framebuffer,
        ps_probe::kNativeWidth,
        ps_probe::kNativeHeight,
        ps_probe::kNativeHeight - 36,
        "MENU closes",
        kUiMuted,
        1);
}

void draw_error_screen(uint16_t* framebuffer, const char* message) {
    ps_probe::ui_fill_rect(
        framebuffer,
        ps_probe::kNativeWidth,
        ps_probe::kNativeHeight,
        0,
        0,
        ps_probe::kNativeWidth,
        ps_probe::kNativeHeight,
        0xF800);
    ps_probe::ui_draw_centered_text(
        framebuffer,
        ps_probe::kNativeWidth,
        ps_probe::kNativeHeight,
        100,
        "Error",
        kUiText,
        2);
    ps_probe::ui_draw_centered_text(
        framebuffer,
        ps_probe::kNativeWidth,
        ps_probe::kNativeHeight,
        140,
        message,
        kUiText,
        1);
}

void render_frame(
    uint16_t* framebuffer,
    const GamePtr& game,
    const StatePtr& state,
    PocketGameplay& gameplay,
    bool muted) {
    const uint16_t game_bg = game_background_rgb565(game.get());
    const uint16_t game_fg = game_bg == 0x0000 ? kUiText : static_cast<uint16_t>(~game_bg);

    ps_full_state_status_info status{};
    ps_full_state_status(state.get(), &status);
    if (status.mode == PS_FULL_STATE_MODE_TITLE) {
        gameplay.draw_completion(framebuffer);
    } else if (status.mode == PS_FULL_STATE_MODE_MESSAGE) {
        draw_message_screen(framebuffer, game.get(), state.get());
    } else {
        const ps_probe::RenderResult rendered = ps_probe::render_level_to_native_framebuffer(
            game.get(),
            state.get(),
            framebuffer,
            ps_probe::kNativeWidth,
            ps_probe::kNativeHeight);
        if (!rendered.ok) {
            draw_error_screen(framebuffer, "render failed");
            return;
        }
    }

    if (gameplay.menu_open()) {
        draw_menu_overlay(framebuffer, game_bg, game_fg);
        if (muted) {
            ps_probe::ui_draw_text(framebuffer, ps_probe::kNativeWidth, ps_probe::kNativeHeight,
                                   6, 6, "MUTE", game_fg, 1);
        }
    }
}

} // namespace

void run_pocket_player() {
    ESP_LOGI(kTag, "starting pocket player");

    if (board::init_display() != ESP_OK) {
        ESP_LOGE(kTag, "display init failed");
        return;
    }

    if (!ps_probe::dot_font_init()) {
        ESP_LOGW(kTag, "dot font init failed; text screens may be blank");
    }
    (void)ambient_led_init();

    using FrameBuffer = std::unique_ptr<uint16_t, decltype(&heap_caps_free)>;
    FrameBuffer frame(static_cast<uint16_t*>(heap_caps_malloc(
        ps_probe::kNativeFramebufferBytes, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)), heap_caps_free);
    if (!frame) {
        frame.reset(static_cast<uint16_t*>(heap_caps_malloc(ps_probe::kNativeFramebufferBytes, MALLOC_CAP_8BIT)));
    }
    if (!frame) {
        ESP_LOGE(kTag, "framebuffer alloc failed");
        return;
    }
    FrameBuffer shadow(static_cast<uint16_t*>(heap_caps_malloc(
        ps_probe::kNativeFramebufferBytes, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)), heap_caps_free);
    PocketFrame panel(shadow.get());
    const auto present = [&] {
        return panel.present(frame.get(), [](const uint16_t* pixels, int y, int rows) {
            const esp_err_t draw = board::draw_rgb565(pixels, 0, y, ps_probe::kNativeWidth, rows);
            if (draw != ESP_OK) ESP_LOGE(kTag, "display transfer failed: %s", esp_err_to_name(draw));
            return draw == ESP_OK;
        });
    };

    GamePtr game;
    StatePtr state;
    std::string error_message;
    if (!load_embedded_game(game, state, error_message)) {
        draw_error_screen(frame.get(), error_message.c_str());
        (void)present();
        return;
    }

    ControlsSampler sampler;
    const esp_err_t start = sampler.start(
        interval_ms(game.get(), "key_repeat_interval", 150, 150));
    if (start != ESP_OK) {
        ESP_LOGE(kTag, "controls unavailable: %s", esp_err_to_name(start));
        draw_error_screen(frame.get(), "controls unavailable");
        (void)present();
        return;
    }

    // Background is per game. The LED holds its last colour without refresh.
    (void)ambient_led_apply_background(ps_game_background_color(game.get()));
    PocketGameplay gameplay(game.get(), state.get(), now_ms());
    uint32_t errors = 0;
    uint32_t dropped = 0;
    TickType_t last_report = xTaskGetTickCount() - pdMS_TO_TICKS(1000);
    while (true) {
        const auto batch = sampler.drain();
        errors += batch.read_errors;
        dropped += batch.dropped;
        const TickType_t now = xTaskGetTickCount();
        if ((errors || dropped) && now - last_report >= pdMS_TO_TICKS(1000)) {
            ESP_LOGW(kTag, "control read errors=%u dropped events=%u",
                     static_cast<unsigned>(errors), static_cast<unsigned>(dropped));
            errors = dropped = 0;
            last_report = now;
        }
        for (std::size_t i = 0; i < batch.count; ++i) {
            if (!gameplay.handle_input(batch.events[i].action, batch.is_repeat, now_ms())) {
                ESP_LOGE(kTag, "game replay failed");
                draw_error_screen(frame.get(), "game replay failed");
                (void)present();
                return;
            }
        }

        gameplay.tick_if_due(now_ms());
        if (gameplay.take_redraw(batch.muted)) {
            render_frame(frame.get(), game, state, gameplay, batch.muted);
            if (!present()) return;
        }
        sampler.wait(gameplay.wait_ms(now_ms()));
    }
}

} // namespace pocket_card
