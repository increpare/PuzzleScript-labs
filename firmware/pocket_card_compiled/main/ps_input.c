#include "ps_input.h"

#include <stdint.h>
#include <stdio.h>

#include "driver/gpio.h"
#include "driver/i2c_master.h"
#include "esp_check.h"
#include "esp_err.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "pocket_card_board.h"
#include "ps_audio.h"

#define MCP23017_REG_IODIRA 0x00
#define MCP23017_REG_IODIRB 0x01
#define MCP23017_REG_GPPUA 0x0c
#define MCP23017_REG_GPPUB 0x0d
#define MCP23017_REG_GPIOA 0x12
#define MCP23017_REG_GPIOB 0x13

static const char *TAG = "ps_input";
static i2c_master_bus_handle_t input_bus;
static i2c_master_dev_handle_t mcp_device;
static bool mcp_initialized;
static esp_err_t touch_disable_status = ESP_ERR_INVALID_STATE;
static esp_err_t bus_status = ESP_ERR_INVALID_STATE;
static esp_err_t mcp_status = ESP_ERR_INVALID_STATE;

static uint8_t mcp_address;
static uint8_t last_gpio_a = 0xff;
static uint8_t last_gpio_b = 0xff;
static uint8_t physical_last_raw_mask;
static uint8_t physical_stable_mask;
static uint8_t physical_debounce_count;
static ps_input_action_t physical_held_action;
static int64_t physical_last_repeat_us;

static esp_err_t disable_touch_controller(void)
{
    const gpio_config_t reset_config = {
        .pin_bit_mask = 1ULL << PC_TOUCH_RST_GPIO,
        .mode = GPIO_MODE_OUTPUT,
    };
    ESP_RETURN_ON_ERROR(gpio_config(&reset_config), TAG, "touch reset GPIO");
    return gpio_set_level(PC_TOUCH_RST_GPIO, 0);
}

static esp_err_t init_input_bus(void)
{
    if (input_bus != NULL) {
        return ESP_OK;
    }

    const i2c_master_bus_config_t bus_config = {
        .i2c_port = PC_INPUT_I2C_PORT,
        .sda_io_num = PC_INPUT_SDA_GPIO,
        .scl_io_num = PC_INPUT_SCL_GPIO,
        .clk_source = I2C_CLK_SRC_DEFAULT,
        .glitch_ignore_cnt = 7,
        .flags.enable_internal_pullup = true,
    };
    return i2c_new_master_bus(&bus_config, &input_bus);
}

static esp_err_t mcp_write(uint8_t register_address, uint8_t value)
{
    const uint8_t payload[2] = { register_address, value };
    return i2c_master_transmit(mcp_device, payload, sizeof(payload), 100);
}

static esp_err_t mcp_read(uint8_t register_address, uint8_t *value)
{
    return i2c_master_transmit_receive(mcp_device, &register_address, 1, value, 1, 100);
}

static esp_err_t mcp_read_gpio(uint8_t *gpio_a, uint8_t *gpio_b)
{
    ESP_RETURN_ON_ERROR(mcp_read(MCP23017_REG_GPIOA, gpio_a), TAG, "MCP23017 GPIOA");
    return mcp_read(MCP23017_REG_GPIOB, gpio_b);
}

static uint8_t logical_button_mask(uint8_t gpio_a)
{
    // GPA0-GPA7 are Up, Down, Left, Right, Action, Undo, Games, and Restart.
    return (uint8_t)~gpio_a;
}

static esp_err_t init_mcp23017(void)
{
    bool found = false;
    for (uint8_t address = PC_MCP23017_ADDRESS_MIN;
         address <= PC_MCP23017_ADDRESS_MAX;
         ++address) {
        if (i2c_master_probe(input_bus, address, 100) == ESP_OK) {
            mcp_address = address;
            found = true;
            break;
        }
    }
    if (!found) {
        return ESP_ERR_NOT_FOUND;
    }

    const i2c_device_config_t device_config = {
        .dev_addr_length = I2C_ADDR_BIT_LEN_7,
        .device_address = mcp_address,
        .scl_speed_hz = PC_MCP23017_I2C_FREQ_HZ,
    };
    ESP_RETURN_ON_ERROR(
        i2c_master_bus_add_device(input_bus, &device_config, &mcp_device),
        TAG,
        "MCP23017 I2C device");
    ESP_RETURN_ON_ERROR(mcp_write(MCP23017_REG_IODIRA, 0xff), TAG, "MCP23017 IODIRA");
    ESP_RETURN_ON_ERROR(mcp_write(MCP23017_REG_IODIRB, 0xff), TAG, "MCP23017 IODIRB");
    ESP_RETURN_ON_ERROR(mcp_write(MCP23017_REG_GPPUA, 0xff), TAG, "MCP23017 GPPUA");
    ESP_RETURN_ON_ERROR(mcp_write(MCP23017_REG_GPPUB, 0xff), TAG, "MCP23017 GPPUB");
    ESP_RETURN_ON_ERROR(mcp_read_gpio(&last_gpio_a, &last_gpio_b), TAG, "MCP23017 initial GPIO");

    physical_stable_mask = logical_button_mask(last_gpio_a);
    physical_last_raw_mask = physical_stable_mask;
    if (mcp_address != PC_MCP23017_ADDRESS_DEFAULT) {
        ESP_LOGW(TAG, "MCP23017 at 0x%02x (expected 0x20)", mcp_address);
    }
    ESP_LOGI(TAG, "detected MCP23017 at 0x%02x", mcp_address);
    return ESP_OK;
}

static ps_input_action_t action_for_button_mask(uint8_t mask)
{
    if (mask & PC_BUTTON_UP_MASK) return PS_INPUT_MOVE_UP;
    if (mask & PC_BUTTON_DOWN_MASK) return PS_INPUT_MOVE_DOWN;
    if (mask & PC_BUTTON_LEFT_MASK) return PS_INPUT_MOVE_LEFT;
    if (mask & PC_BUTTON_RIGHT_MASK) return PS_INPUT_MOVE_RIGHT;
    if (mask & PC_BUTTON_ACTION_MASK) return PS_INPUT_GAME_ACTION;
    if (mask & PC_BUTTON_UNDO_MASK) return PS_INPUT_UNDO;
    if (mask & PC_BUTTON_GAMES_MASK) return PS_INPUT_GAMES;
    if (mask & PC_BUTTON_RESTART_MASK) return PS_INPUT_RESTART;
    return PS_INPUT_NONE;
}

void ps_input_init(void)
{
    touch_disable_status = disable_touch_controller();
    bus_status = init_input_bus();
    if (bus_status == ESP_OK) {
        mcp_status = init_mcp23017();
        mcp_initialized = mcp_status == ESP_OK;
    } else {
        mcp_status = bus_status;
    }

    printf("input mode=%s initialized=%d err=%s touch=disabled touch_err=%s "
           "mcp_initialized=%d mcp_err=%s mcp_addr=0x%02x gpio_a=0x%02x gpio_b=0x%02x\n",
        mcp_initialized ? "mcp23017" : "none",
        mcp_initialized ? 1 : 0,
        esp_err_to_name(mcp_status),
        esp_err_to_name(touch_disable_status),
        mcp_initialized ? 1 : 0,
        esp_err_to_name(mcp_status),
        mcp_address,
        last_gpio_a,
        last_gpio_b);
}

static bool action_can_repeat(const ps_game_t *game, ps_input_action_t action)
{
    if (game != NULL && ps_game_win_pause_active(game)) return false;
    if (action >= PS_INPUT_MOVE_UP && action <= PS_INPUT_MOVE_RIGHT) return true;
    if (action != PS_INPUT_GAME_ACTION || game == NULL || game->norepeat_action
        || game->browser_active || game->text_transition != PS_TEXT_TRANSITION_NONE
        || ps_game_win_pause_active(game)) return false;
    ps_gba_status status = {0};
    return ps_game_status_get(game, &status) && status.mode == PS_FULL_STATE_MODE_LEVEL;
}

static bool emit_physical_action(ps_input_action_t value, ps_input_action_t *action)
{
    *action = value;
    printf("input source=mcp23017 action=%s addr=0x%02x gpio_a=0x%02x gpio_b=0x%02x\n",
        ps_input_action_name(*action),
        mcp_address,
        last_gpio_a,
        last_gpio_b);
    return true;
}

static void poll_volume(uint8_t gpio_b)
{
    // Debounce independently so volume changes never interrupt held movement.
    static uint8_t previous, stable, samples;
    const uint8_t buttons = ~gpio_b & (PC_BUTTON_VOLUME_UP_MASK | PC_BUTTON_VOLUME_DOWN_MASK);
    if (previous != buttons) {
        previous = buttons;
        samples = 1;
    } else if (samples < PC_BUTTON_DEBOUNCE_SAMPLES) {
        ++samples;
    }
    if (samples < PC_BUTTON_DEBOUNCE_SAMPLES || stable == buttons) return;
    stable = buttons;
    if (buttons == PC_BUTTON_VOLUME_UP_MASK) ps_audio_set_volume(ps_audio_volume() + 5);
    if (buttons == PC_BUTTON_VOLUME_DOWN_MASK) ps_audio_set_volume(ps_audio_volume() - 5);
}

static bool poll_mcp23017(const ps_game_t *game, ps_input_action_t *action)
{
    uint8_t gpio_a = 0xff;
    uint8_t gpio_b = 0xff;
    mcp_status = mcp_read_gpio(&gpio_a, &gpio_b);
    if (mcp_status != ESP_OK) {
        return false;
    }
    last_gpio_a = gpio_a;
    last_gpio_b = gpio_b;
    poll_volume(gpio_b);

    const uint8_t raw_mask = logical_button_mask(gpio_a);
    if (raw_mask == physical_last_raw_mask) {
        if (physical_debounce_count < PC_BUTTON_DEBOUNCE_SAMPLES) {
            ++physical_debounce_count;
        }
    } else {
        physical_last_raw_mask = raw_mask;
        physical_debounce_count = 0;
    }

    const int64_t now = esp_timer_get_time();
    if (physical_debounce_count >= PC_BUTTON_DEBOUNCE_SAMPLES
        && physical_stable_mask != raw_mask) {
        physical_stable_mask = raw_mask;
        physical_held_action = action_for_button_mask(physical_stable_mask);
        physical_last_repeat_us = now;

        if (game != NULL && ps_game_win_pause_active(game)) {
            return false;
        }

        if (physical_held_action == PS_INPUT_NONE) {
            return false;
        }
        return emit_physical_action(physical_held_action, action);
    }

    if (game != NULL && ps_game_win_pause_active(game)) {
        // Keep held controls from spilling immediately into the next level.
        physical_last_repeat_us = now;
        return false;
    }

    if (physical_held_action != PS_INPUT_NONE
        && action_can_repeat(game, physical_held_action)) {
        const uint32_t repeat_ms = game == NULL ? 150 : game->key_repeat_interval_ms;
        if (now - physical_last_repeat_us >= (int64_t)repeat_ms * 1000) {
            physical_last_repeat_us = now;
            return emit_physical_action(physical_held_action, action);
        }
    }
    return false;
}

bool ps_input_poll(const ps_game_t *game, ps_input_action_t *action)
{
    *action = PS_INPUT_NONE;
    return mcp_initialized && poll_mcp23017(game, action);
}

void ps_input_print_status(void)
{
    printf("input mode=%s initialized=%d bus_err=%s touch=disabled touch_err=%s "
           "mcp_initialized=%d mcp_err=%s mcp_addr=0x%02x gpio_a=0x%02x gpio_b=0x%02x "
           "buttons=0x%02x volume_up=%d volume_down=%d\n",
        mcp_initialized ? "mcp23017" : "none",
        mcp_initialized ? 1 : 0,
        esp_err_to_name(bus_status),
        esp_err_to_name(touch_disable_status),
        mcp_initialized ? 1 : 0,
        esp_err_to_name(mcp_status),
        mcp_address,
        last_gpio_a,
        last_gpio_b,
        physical_stable_mask,
        (last_gpio_b & PC_BUTTON_VOLUME_UP_MASK) == 0 ? 1 : 0,
        (last_gpio_b & PC_BUTTON_VOLUME_DOWN_MASK) == 0 ? 1 : 0);
}

const char *ps_input_action_name(ps_input_action_t action)
{
    switch (action) {
    case PS_INPUT_MOVE_UP:
        return "up";
    case PS_INPUT_MOVE_DOWN:
        return "down";
    case PS_INPUT_MOVE_LEFT:
        return "left";
    case PS_INPUT_MOVE_RIGHT:
        return "right";
    case PS_INPUT_GAME_ACTION:
        return "action";
    case PS_INPUT_UNDO:
        return "undo";
    case PS_INPUT_RESTART:
        return "restart";
    case PS_INPUT_GAMES:
        return "games";
    default:
        return "none";
    }
}
