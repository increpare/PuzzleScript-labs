#include "board_display.hpp"

#include <algorithm>

#include "board_pins.hpp"
#include "probe_config.hpp"

#include "sdkconfig.h"
#include "driver/gpio.h"
#include "driver/ledc.h"
#include "driver/spi_master.h"
#include "esp_attr.h"
#include "esp_lcd_ili9341.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_panel_vendor.h"
#include "esp_check.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"

namespace pocket_card::board {
namespace {

constexpr const char* kTag = "board_display";
constexpr int kSpiHost = SPI2_HOST;
constexpr int kPixelClockHz = 40 * 1000 * 1000;
constexpr int kStripRows = 16;
constexpr int kBacklightPercent = CONFIG_POCKET_CARD_BACKLIGHT_PERCENT;
constexpr unsigned kBacklightDuty = (1024 * kBacklightPercent + 50) / 100;
constexpr auto kSpeed = LEDC_LOW_SPEED_MODE;
constexpr auto kBacklightChannel = LEDC_CHANNEL_0;
bool g_pwm = false;

esp_err_t init_backlight_pwm() {
    // XTAL does not follow CPU/APB frequency changes. No automatic light sleep.
    ledc_timer_config_t timer{};
    timer.speed_mode = kSpeed;
    timer.duty_resolution = LEDC_TIMER_10_BIT;
    timer.timer_num = LEDC_TIMER_0;
    timer.freq_hz = 5000;
    timer.clk_cfg = LEDC_USE_XTAL_CLK;
    ESP_RETURN_ON_ERROR(ledc_timer_config(&timer), kTag, "backlight timer");
    ledc_channel_config_t channel{};
    channel.gpio_num = kLcdBacklight;
    channel.speed_mode = kSpeed;
    channel.channel = kBacklightChannel;
    channel.timer_sel = LEDC_TIMER_0;
    channel.intr_type = LEDC_INTR_DISABLE;
    return ledc_channel_config(&channel);
}

esp_lcd_panel_io_handle_t g_io = nullptr;
esp_lcd_panel_handle_t g_panel = nullptr;
SemaphoreHandle_t g_transfer_done = nullptr;
// SPI never owns the caller's PSRAM framebuffer. A strip also avoids
// allocating a full 150 KiB internal bounce buffer for each DMA transfer.
DMA_ATTR uint16_t g_strip[kDisplayWidth * kStripRows];
bool g_ready = false;
bool g_transfer_failed = false;

bool IRAM_ATTR transfer_complete(esp_lcd_panel_io_handle_t, esp_lcd_panel_io_event_data_t*, void* context) {
    BaseType_t wake = pdFALSE;
    xSemaphoreGiveFromISR(static_cast<SemaphoreHandle_t>(context), &wake);
    return wake == pdTRUE;
}

} // namespace

esp_err_t init_display() {
    if (g_transfer_failed) {
        return ESP_ERR_INVALID_STATE;
    }
    if (g_ready) {
        return ESP_OK;
    }

    gpio_config_t backlight_config = {
        .pin_bit_mask = 1ULL << kLcdBacklight,
        .mode = GPIO_MODE_OUTPUT,
        .pull_up_en = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    ESP_RETURN_ON_ERROR(gpio_config(&backlight_config), kTag, "backlight gpio");
    gpio_set_level(kLcdBacklight, 0);

    spi_bus_config_t bus_config = {
        .mosi_io_num = kLcdMosi,
        .miso_io_num = kLcdMiso,
        .sclk_io_num = kLcdSck,
        .quadwp_io_num = -1,
        .quadhd_io_num = -1,
        .max_transfer_sz = sizeof(g_strip),
    };
    ESP_RETURN_ON_ERROR(spi_bus_initialize(static_cast<spi_host_device_t>(kSpiHost), &bus_config, SPI_DMA_CH_AUTO), kTag, "spi bus");

    g_transfer_done = xSemaphoreCreateBinary();
    ESP_RETURN_ON_FALSE(g_transfer_done, ESP_ERR_NO_MEM, kTag, "transfer signal");
    esp_lcd_panel_io_spi_config_t io_config = {
        .cs_gpio_num = kLcdCs,
        .dc_gpio_num = kLcdDc,
        .spi_mode = 0,
        .pclk_hz = kPixelClockHz,
        .trans_queue_depth = 1,
        .on_color_trans_done = transfer_complete,
        .user_ctx = g_transfer_done,
        .lcd_cmd_bits = 8,
        .lcd_param_bits = 8,
    };
    ESP_RETURN_ON_ERROR(
        esp_lcd_new_panel_io_spi(static_cast<esp_lcd_spi_bus_handle_t>(kSpiHost), &io_config, &g_io),
        kTag,
        "panel io");

    esp_lcd_panel_dev_config_t panel_config = {
        .reset_gpio_num = -1,
        .rgb_ele_order = LCD_RGB_ELEMENT_ORDER_BGR,
        .bits_per_pixel = 16,
    };
    ESP_RETURN_ON_ERROR(esp_lcd_new_panel_ili9341(g_io, &panel_config, &g_panel), kTag, "panel");

    ESP_RETURN_ON_ERROR(esp_lcd_panel_reset(g_panel), kTag, "panel reset");
    ESP_RETURN_ON_ERROR(esp_lcd_panel_init(g_panel), kTag, "panel init");
    ESP_RETURN_ON_ERROR(esp_lcd_panel_invert_color(g_panel, true), kTag, "panel invert");
    ESP_RETURN_ON_ERROR(esp_lcd_panel_mirror(g_panel, true, false), kTag, "panel mirror");
    ESP_RETURN_ON_ERROR(esp_lcd_panel_swap_xy(g_panel, true), kTag, "panel swap");
    ESP_RETURN_ON_ERROR(esp_lcd_panel_disp_on_off(g_panel, true), kTag, "panel on");

    if (kBacklightPercent < 100) {
        g_pwm = init_backlight_pwm() == ESP_OK;
        if (!g_pwm) {
            ESP_LOGW(kTag, "PWM unavailable, reverting to full backlight");
            ESP_RETURN_ON_ERROR(gpio_config(&backlight_config), kTag, "backlight fallback");
        }
    }
    set_backlight(true);
    g_ready = true;
    ESP_LOGI(kTag, "ILI9341 ready (320x240 landscape)");
    return ESP_OK;
}

esp_err_t draw_rgb565(const uint16_t* pixels, int x, int y, int width, int height) {
    if (!g_ready || g_transfer_failed) {
        return ESP_ERR_INVALID_STATE;
    }
    if (!pixels || x < 0 || y < 0 || width <= 0 || height <= 0 ||
        width > kDisplayWidth - x || height > kDisplayHeight - y) {
        return ESP_ERR_INVALID_ARG;
    }
    for (int row = 0; row < height; row += kStripRows) {
        const int rows = std::min(kStripRows, height - row);
        for (int i = 0; i < width * rows; ++i) {
            // ILI9341 RAMWR takes the high byte first on the SPI wire.
            g_strip[i] = __builtin_bswap16(pixels[row * width + i]);
        }
        const esp_err_t queued = esp_lcd_panel_draw_bitmap(
            g_panel, x, y + row, x + width, y + row + rows, g_strip);
        // The panel driver can return before DMA completes, even on the last
        // strip. After an error leave the strip and callback alive and never
        // overwrite in-flight data, even if a late interrupt arrives.
        if (queued != ESP_OK || xSemaphoreTake(g_transfer_done, pdMS_TO_TICKS(100)) != pdTRUE) {
            g_transfer_failed = true;
            return queued == ESP_OK ? ESP_ERR_TIMEOUT : queued;
        }
    }
    return ESP_OK;
}

void set_backlight(bool enabled) {
    if (g_pwm) {
        ESP_ERROR_CHECK(ledc_set_duty_and_update(kSpeed, kBacklightChannel,
                                                enabled ? kBacklightDuty : 0, 0));
    } else {
        ESP_ERROR_CHECK(gpio_set_level(kLcdBacklight, enabled ? 1 : 0));
    }
}

} // namespace pocket_card::board
