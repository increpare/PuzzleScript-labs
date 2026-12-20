#pragma once

#include "driver/gpio.h"
#include "driver/i2c_master.h"
#include "driver/spi_master.h"

// LCDWiki ES3C28P / FBBA0125-AAB. The native 240x320 ILI9341V panel is
// presented 90 degrees counter-clockwise as a 320x240 landscape display.
#define PC_LCD_HOST SPI3_HOST
#define PC_LCD_WIDTH 320
#define PC_LCD_HEIGHT 240
#define PC_LCD_PIXEL_CLOCK_HZ (40 * 1000 * 1000)
#define PC_LCD_MOSI_GPIO GPIO_NUM_11
#define PC_LCD_SCLK_GPIO GPIO_NUM_12
#define PC_LCD_CS_GPIO GPIO_NUM_10
#define PC_LCD_DC_GPIO GPIO_NUM_46
// LCD reset is wired to the ESP32-S3 EN signal and is not a controllable GPIO.
#define PC_LCD_BACKLIGHT_GPIO GPIO_NUM_45

// ES3C28P onboard WS2812-compatible ambient RGB LED.
#define PC_AMBIENT_LED_GPIO GPIO_NUM_42
#define PC_AMBIENT_LED_BRIGHTNESS_PERCENT 25

#define PC_INPUT_I2C_PORT I2C_NUM_0
#define PC_INPUT_I2C_FREQ_HZ (400 * 1000)
#define PC_INPUT_SDA_GPIO GPIO_NUM_16
#define PC_INPUT_SCL_GPIO GPIO_NUM_15

// ES8311 shares I2C with the controls. GPIO8 feeds the codec's DSDIN.
#define PC_AUDIO_AMP_SHUTDOWN_GPIO GPIO_NUM_1
#define PC_AUDIO_MCLK_GPIO GPIO_NUM_4
#define PC_AUDIO_BCLK_GPIO GPIO_NUM_5
#define PC_AUDIO_WS_GPIO GPIO_NUM_7
#define PC_AUDIO_DOUT_GPIO GPIO_NUM_8

// Keep the FT6336G in reset: release input is physical-controls-only.
#define PC_TOUCH_RST_GPIO GPIO_NUM_18

// MCP23017 breadboard controls share the display module's I2C bus. Address
// pins A0/A1/A2 should be tied to ground for 0x20, but firmware probes every
// valid MCP23017 address so alternate straps still work.
#define PC_MCP23017_ADDRESS_DEFAULT 0x20
#define PC_MCP23017_ADDRESS_MIN 0x20
#define PC_MCP23017_ADDRESS_MAX 0x27
#define PC_MCP23017_I2C_FREQ_HZ PC_INPUT_I2C_FREQ_HZ

// Buttons are active-low and use the MCP23017's internal pull-ups.
#define PC_BUTTON_UP_MASK 0x01
#define PC_BUTTON_DOWN_MASK 0x02
#define PC_BUTTON_LEFT_MASK 0x04
#define PC_BUTTON_RIGHT_MASK 0x08
#define PC_BUTTON_ACTION_MASK 0x10
#define PC_BUTTON_UNDO_MASK 0x20
#define PC_BUTTON_GAMES_MASK 0x40
// Restart is wired to GPA7, matching the physical controller prototype.
#define PC_BUTTON_RESTART_MASK 0x80
#define PC_BUTTON_VOLUME_UP_MASK 0x01
#define PC_BUTTON_VOLUME_DOWN_MASK 0x02
#define PC_BUTTON_DEBOUNCE_SAMPLES 3

#define PC_BOARD_AREA_HEIGHT PC_LCD_HEIGHT
