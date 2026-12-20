#include "ps_ambient_led.h"

#include <cstdint>
#include <cstdio>
#include <cstring>

#include "led_strip.h"
#include "pocket_card_board.h"

namespace {

constexpr uint32_t kLedCount = 1;
constexpr uint32_t kRmtResolutionHz = 10 * 1000 * 1000;

enum class AmbientSource {
    None,
    Metadata,
    BackgroundObject,
    DefaultColor,
};

struct AmbientSelection {
    AmbientSource source = AmbientSource::None;
    uint16_t source_bgr555 = 0;
    uint8_t red = 0;
    uint8_t green = 0;
    uint8_t blue = 0;
};

led_strip_handle_t strip = nullptr;
esp_err_t ambient_status = ESP_ERR_INVALID_STATE;
AmbientSelection current_selection{};
bool last_output_valid = false;
uint8_t last_red = 0;
uint8_t last_green = 0;
uint8_t last_blue = 0;

constexpr uint8_t expand_5_to_8(const uint16_t channel) {
    return static_cast<uint8_t>((channel << 3) | (channel >> 2));
}

// Ceiling division preserves very dark nonzero colors while keeping every
// channel at or below 64/255 (approximately 25 percent output).
constexpr uint8_t quarter_brightness(const uint8_t channel) {
    return static_cast<uint8_t>((static_cast<uint16_t>(channel) + 3U) / 4U);
}

static_assert(quarter_brightness(255) == 64);
static_assert(quarter_brightness(1) == 1);

bool has_metadata(const ps_gba_game_view *view, const char *key) {
    if (view == nullptr || key == nullptr) return false;
    for (uint16_t index = 0; index < view->metadata_count; ++index) {
        if (std::strcmp(view->metadata[index].key, key) == 0) return true;
    }
    return false;
}

uint32_t perceived_luminance(const uint16_t bgr555) {
    const uint32_t red = expand_5_to_8(bgr555 & 0x1fU);
    const uint32_t green = expand_5_to_8((bgr555 >> 5) & 0x1fU);
    const uint32_t blue = expand_5_to_8((bgr555 >> 10) & 0x1fU);
    return 299U * red + 587U * green + 114U * blue;
}

bool darkest_background_object_color(const ps_gba_game_view *view,
    const ps_gba_object *object,
    uint16_t *color) {
    if (view == nullptr || object == nullptr || color == nullptr
        || view->palette == nullptr || object->sprite_pixels == nullptr) return false;
    bool found = false;
    uint16_t darkest = 0;
    uint32_t darkest_luminance = UINT32_MAX;
    const uint32_t pixel_count = static_cast<uint32_t>(object->sprite_width)
        * static_cast<uint32_t>(object->sprite_height);
    for (uint32_t pixel = 0; pixel < pixel_count && pixel < 32U; ++pixel) {
        if ((object->transparent_pixels & (uint32_t{1} << pixel)) != 0) continue;
        const uint8_t palette_index = object->sprite_pixels[pixel];
        if (palette_index >= view->palette_count) continue;
        const uint16_t candidate = view->palette[palette_index];
        const uint32_t luminance = perceived_luminance(candidate);
        if (!found || luminance < darkest_luminance
            || (luminance == darkest_luminance && candidate < darkest)) {
            found = true;
            darkest = candidate;
            darkest_luminance = luminance;
        }
    }
    if (found) *color = darkest;
    return found;
}

AmbientSelection resolve_ambient_color(const ps_gba_game_view *view,
    const ps_gba_object *background_object) {
    AmbientSelection result{};
    if (view == nullptr) return result;

    if (has_metadata(view, "background_color")) {
        result.source = AmbientSource::Metadata;
        result.source_bgr555 = view->background_color;
    } else if (darkest_background_object_color(view, background_object, &result.source_bgr555)) {
        result.source = AmbientSource::BackgroundObject;
    } else {
        result.source = AmbientSource::DefaultColor;
        result.source_bgr555 = view->background_color;
    }

    const uint8_t red = expand_5_to_8(result.source_bgr555 & 0x1fU);
    const uint8_t green = expand_5_to_8((result.source_bgr555 >> 5) & 0x1fU);
    const uint8_t blue = expand_5_to_8((result.source_bgr555 >> 10) & 0x1fU);
    result.red = quarter_brightness(red);
    result.green = quarter_brightness(green);
    result.blue = quarter_brightness(blue);
    return result;
}

const char *source_name(const AmbientSource source) {
    switch (source) {
    case AmbientSource::Metadata: return "metadata";
    case AmbientSource::BackgroundObject: return "background_object";
    case AmbientSource::DefaultColor: return "default";
    default: return "none";
    }
}

esp_err_t apply_selection(const AmbientSelection& selection) {
    if (strip == nullptr) return ESP_ERR_INVALID_STATE;
    if (last_output_valid && selection.red == last_red
        && selection.green == last_green && selection.blue == last_blue) {
        return ESP_OK;
    }

    esp_err_t status = ESP_OK;
    if (selection.red == 0 && selection.green == 0 && selection.blue == 0) {
        status = led_strip_clear(strip);
    } else {
        status = led_strip_set_pixel(strip, 0, selection.red, selection.green, selection.blue);
        if (status == ESP_OK) status = led_strip_refresh(strip);
    }
    if (status == ESP_OK) {
        last_output_valid = true;
        last_red = selection.red;
        last_green = selection.green;
        last_blue = selection.blue;
    }
    return status;
}

} // namespace

extern "C" esp_err_t ps_ambient_led_init(void) {
    if (strip != nullptr) return ambient_status;

    led_strip_config_t strip_config{};
    strip_config.strip_gpio_num = PC_AMBIENT_LED_GPIO;
    strip_config.max_leds = kLedCount;
    strip_config.led_model = LED_MODEL_WS2812;
    strip_config.color_component_format = LED_STRIP_COLOR_COMPONENT_FMT_GRB;

    led_strip_rmt_config_t rmt_config{};
    rmt_config.resolution_hz = kRmtResolutionHz;

    ambient_status = led_strip_new_rmt_device(&strip_config, &rmt_config, &strip);
    if (ambient_status == ESP_OK) {
        ambient_status = led_strip_clear(strip);
        if (ambient_status == ESP_OK) {
            last_output_valid = true;
            last_red = 0;
            last_green = 0;
            last_blue = 0;
        }
    }
    std::printf("ambient init initialized=%d err=%s gpio=%d brightness_cap=%d\n",
        ambient_status == ESP_OK ? 1 : 0,
        esp_err_to_name(ambient_status),
        PC_AMBIENT_LED_GPIO,
        PC_AMBIENT_LED_BRIGHTNESS_PERCENT);
    return ambient_status;
}

extern "C" esp_err_t ps_ambient_led_sync(const ps_game_t *game) {
    const uint16_t cartridge_index = ps_game_cartridge_index(game);
    current_selection = resolve_ambient_color(
        ps_game_selected_view(game),
        ps_game_cartridge_background_object(cartridge_index));
    ambient_status = apply_selection(current_selection);
    return ambient_status;
}

extern "C" void ps_ambient_led_print_status(const ps_game_t *game) {
    const esp_err_t status = ps_ambient_led_sync(game);
    const char *game_id = game == nullptr ? nullptr
        : ps_game_cartridge_id(ps_game_cartridge_index(game));
    std::printf("ambient initialized=%d err=%s gpio=%d brightness_cap=%d game_id=%s "
        "source=%s color_bgr555=0x%04x red=%u green=%u blue=%u\n",
        strip != nullptr && status == ESP_OK ? 1 : 0,
        esp_err_to_name(status),
        PC_AMBIENT_LED_GPIO,
        PC_AMBIENT_LED_BRIGHTNESS_PERCENT,
        game_id == nullptr ? "none" : game_id,
        source_name(current_selection.source),
        static_cast<unsigned int>(current_selection.source_bgr555),
        static_cast<unsigned int>(current_selection.red),
        static_cast<unsigned int>(current_selection.green),
        static_cast<unsigned int>(current_selection.blue));
}
