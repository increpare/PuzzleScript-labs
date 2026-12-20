#include "ps_render.h"

#include <stdbool.h>
#include <ctype.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "esp_check.h"
#include "esp_heap_caps.h"
#include "esp_lcd_io_spi.h"
#include "esp_lcd_panel_io.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "generated_puzzlescript_font.h"
#include "pocket_card_board.h"
#include "ps_ambient_led.h"

#define LCD_CMD_SWRESET 0x01
#define LCD_CMD_SLPOUT 0x11
#define LCD_CMD_INVON 0x21
#define LCD_CMD_DISPON 0x29
#define LCD_CMD_CASET 0x2a
#define LCD_CMD_RASET 0x2b
#define LCD_CMD_RAMWR 0x2c
#define LCD_CMD_MADCTL 0x36
#define LCD_CMD_COLMOD 0x3a
#define LCD_MADCTL_MY 0x80
#define LCD_MADCTL_MV 0x20
#define LCD_MADCTL_BGR 0x08
#define LCD_MADCTL_ROTATE_CCW (LCD_MADCTL_MY | LCD_MADCTL_MV | LCD_MADCTL_BGR)

typedef struct {
    uint8_t command;
    uint8_t data[15];
    uint8_t data_length;
    uint16_t delay_ms;
} panel_init_command_t;

// LCDWiki's official ILI9341V initialization sequence for ES3C28P.
static const panel_init_command_t PANEL_INIT_COMMANDS[] = {
    {LCD_CMD_SWRESET, {0}, 0, 120},
    {0xcf, {0x00, 0xc1, 0x30}, 3, 0},
    {0xed, {0x64, 0x03, 0x12, 0x81}, 4, 0},
    {0xe8, {0x85, 0x00, 0x78}, 3, 0},
    {0xcb, {0x39, 0x2c, 0x00, 0x34, 0x02}, 5, 0},
    {0xf7, {0x20}, 1, 0},
    {0xea, {0x00, 0x00}, 2, 0},
    {0xc0, {0x13}, 1, 0},
    {0xc1, {0x13}, 1, 0},
    {0xc5, {0x22, 0x35}, 2, 0},
    {0xc7, {0xbd}, 1, 0},
    {LCD_CMD_INVON, {0}, 0, 0},
    {LCD_CMD_MADCTL, {LCD_MADCTL_ROTATE_CCW}, 1, 0},
    {0xb6, {0x0a, 0xa2}, 2, 0},
    {LCD_CMD_COLMOD, {0x55}, 1, 0},
    {0xf6, {0x01, 0x30}, 2, 0},
    {0xb1, {0x00, 0x1b}, 2, 0},
    {0xf2, {0x00}, 1, 0},
    {0x26, {0x01}, 1, 0},
    {0xe0, {0x0f, 0x35, 0x31, 0x0b, 0x0e, 0x06, 0x49, 0xa7, 0x33, 0x07, 0x0f, 0x03, 0x0c, 0x0a, 0x00}, 15, 0},
    {0xe1, {0x00, 0x0a, 0x0f, 0x04, 0x11, 0x08, 0x36, 0x58, 0x4d, 0x07, 0x10, 0x0c, 0x32, 0x34, 0x0f}, 15, 0},
    {LCD_CMD_SLPOUT, {0}, 0, 120},
    {LCD_CMD_DISPON, {0}, 0, 20},
};

static const char *TAG = "ps_render";
static esp_lcd_panel_io_handle_t panel_io;
static SemaphoreHandle_t transfer_done;
static uint16_t *framebuffer;
// Full-width bands DMA straight from the framebuffer. Narrow windows need
// tightly packed scanlines because the panel has no source stride setting.
enum { PACKED_PIXELS = 8192, MAX_WINDOWS = 24 };
static uint16_t *packed_pixels;
typedef struct {
    int x, y, width, height;
} window_t;
static window_t windows[MAX_WINDOWS];
static int window_count;
static bool full_refresh;
static bool render_initialized;
static esp_err_t render_status = ESP_ERR_INVALID_STATE;

#define BOOT_MASCOT_WIDTH 16
#define BOOT_MASCOT_HEIGHT 16

// Precomputed from src/images/mascot_16.png. Each source pixel occupies two
// bits: 0 = transparent, 1 = gray, 2 = orange, 3 = white.
static const uint32_t BOOT_MASCOT_ROWS[BOOT_MASCOT_HEIGHT] = {
    0x00014000u,
    0x00055000u,
    0x00155400u,
    0x00141400u,
    0x00000000u,
    0x050aa050u,
    0x152eb854u,
    0x542aa815u,
    0x542be815u,
    0x152be854u,
    0x050aa050u,
    0x00000000u,
    0x00141400u,
    0x00155400u,
    0x00055000u,
    0x00014000u,
};

IRAM_ATTR static bool notify_transfer_done(esp_lcd_panel_io_handle_t io,
    esp_lcd_panel_io_event_data_t *event,
    void *user_ctx)
{
    (void)io;
    (void)event;
    BaseType_t higher_task_woken = pdFALSE;
    xSemaphoreGiveFromISR((SemaphoreHandle_t)user_ctx, &higher_task_woken);
    // IDF's SPI panel callback ignores our return value. Wake app_main now
    // instead of rounding every short window up to the next scheduler tick.
    if (higher_task_woken) portYIELD_FROM_ISR();
    return higher_task_woken == pdTRUE;
}

static uint16_t rgb565_wire(uint8_t red, uint8_t green, uint8_t blue)
{
    uint16_t value = (uint16_t)(((red & 0xf8u) << 8) | ((green & 0xfcu) << 3) | (blue >> 3));
    return (uint16_t)((value << 8) | (value >> 8));
}

static uint16_t bgr555_wire(uint16_t color)
{
    const uint8_t red = (uint8_t)((color & 0x1fu) << 3);
    const uint8_t green = (uint8_t)(((color >> 5) & 0x1fu) << 3);
    const uint8_t blue = (uint8_t)(((color >> 10) & 0x1fu) << 3);
    return rgb565_wire(red, green, blue);
}

static void frame_rect(int x, int y, int width, int height, uint16_t color)
{
    if (x < 0) {
        width += x;
        x = 0;
    }
    if (y < 0) {
        height += y;
        y = 0;
    }
    if (x + width > PC_LCD_WIDTH) {
        width = PC_LCD_WIDTH - x;
    }
    if (y + height > PC_LCD_HEIGHT) {
        height = PC_LCD_HEIGHT - y;
    }
    if (width <= 0 || height <= 0) {
        return;
    }

    for (int row = y; row < y + height; ++row) {
        uint16_t *destination = framebuffer + row * PC_LCD_WIDTH + x;
        for (int column = 0; column < width; ++column) {
            destination[column] = color;
        }
    }
}

static int draw_boot_mascot(void)
{
    const int maximum_width_scale = PC_LCD_WIDTH / BOOT_MASCOT_WIDTH;
    const int maximum_height_scale = PC_LCD_HEIGHT / BOOT_MASCOT_HEIGHT;
    const int target_height = (PC_LCD_HEIGHT * 2) / 3;
    int scale = (target_height + BOOT_MASCOT_HEIGHT / 2) / BOOT_MASCOT_HEIGHT;
    if (maximum_width_scale < scale) scale = maximum_width_scale;
    if (maximum_height_scale < scale) scale = maximum_height_scale;

    const int width = BOOT_MASCOT_WIDTH * scale;
    const int height = BOOT_MASCOT_HEIGHT * scale;
    const int left = (PC_LCD_WIDTH - width) / 2;
    const int top = (PC_LCD_HEIGHT - height) / 2;
    const uint16_t palette[] = {
        rgb565_wire(0, 0, 0),
        rgb565_wire(157, 157, 157),
        rgb565_wire(235, 137, 49),
        rgb565_wire(255, 255, 255),
    };

    frame_rect(0, 0, PC_LCD_WIDTH, PC_LCD_HEIGHT, palette[0]);
    for (int row = 0; row < BOOT_MASCOT_HEIGHT; ++row) {
        const uint32_t pixels = BOOT_MASCOT_ROWS[row];
        for (int column = 0; column < BOOT_MASCOT_WIDTH; ++column) {
            const uint8_t color = (uint8_t)((pixels >> (column * 2)) & 0x03u);
            if (color != 0) {
                frame_rect(left + column * scale, top + row * scale, scale, scale, palette[color]);
            }
        }
    }

    return scale;
}

static esp_err_t panel_command(uint8_t command, const uint8_t *data, size_t data_length)
{
    return esp_lcd_panel_io_tx_param(panel_io, command, data, data_length);
}

static esp_err_t flush_window(window_t r)
{
    const uint16_t *pixels = framebuffer + r.y * PC_LCD_WIDTH;
    if (r.width < PC_LCD_WIDTH && packed_pixels && r.width * r.height <= PACKED_PIXELS) {
        for (int row = 0; row < r.height; ++row) {
            memcpy(packed_pixels + row * r.width, pixels + row * PC_LCD_WIDTH + r.x,
                r.width * sizeof(*pixels));
        }
        pixels = packed_pixels;
    } else {
        r.x = 0;
        r.width = PC_LCD_WIDTH;
    }
    const int last_column = r.x + r.width - 1;
    const int last_row = r.y + r.height - 1;
    const uint8_t columns[] = {r.x >> 8, r.x & 0xff, last_column >> 8, last_column & 0xff};
    const uint8_t rows[] = {r.y >> 8, r.y & 0xff, last_row >> 8, last_row & 0xff};

    ESP_RETURN_ON_ERROR(panel_command(LCD_CMD_CASET, columns, sizeof(columns)), TAG, "set columns");
    ESP_RETURN_ON_ERROR(panel_command(LCD_CMD_RASET, rows, sizeof(rows)), TAG, "set rows");
    xSemaphoreTake(transfer_done, 0);
    ESP_RETURN_ON_ERROR(esp_lcd_panel_io_tx_color(panel_io,
                            LCD_CMD_RAMWR,
                            pixels,
                            r.width * r.height * sizeof(*pixels)),
        TAG,
        "frame transfer");
    return xSemaphoreTake(transfer_done, pdMS_TO_TICKS(1000)) == pdTRUE ? ESP_OK : ESP_ERR_TIMEOUT;
}

static esp_err_t flush_frame(void)
{
    return flush_window((window_t){0, 0, PC_LCD_WIDTH, PC_LCD_HEIGHT});
}

static void mark_window(int x, int y, int width, int height)
{
    if (full_refresh) return;
    if (!packed_pixels || width * height > PACKED_PIXELS) {
        x = 0;
        width = PC_LCD_WIDTH;
    }
    // Coalesce neighbours, but avoid shipping the empty space between distant
    // changes (e.g. the ten independent players in Microban x 10).
    for (int i = window_count - 1; i >= 0; --i) {
        const window_t r = windows[i];
        const int x0 = x < r.x ? x : r.x;
        const int y0 = y < r.y ? y : r.y;
        const int x1 = x + width > r.x + r.width ? x + width : r.x + r.width;
        const int y1 = y + height > r.y + r.height ? y + height : r.y + r.height;
        const int area = (x1 - x0) * (y1 - y0);
        if ((area <= PACKED_PIXELS || x1 - x0 == PC_LCD_WIDTH)
            && area <= width * height + r.width * r.height + 128) {
            windows[i] = (window_t){x0, y0, x1 - x0, y1 - y0};
            return;
        }
    }
    if (window_count == MAX_WINDOWS) {
        full_refresh = true;
        return;
    }
    windows[window_count++] = (window_t){x, y, width, height};
}

static esp_err_t reset_and_init_panel(void)
{
    const gpio_config_t output_config = {
        .pin_bit_mask = 1ULL << PC_LCD_BACKLIGHT_GPIO,
        .mode = GPIO_MODE_OUTPUT,
    };
    ESP_RETURN_ON_ERROR(gpio_config(&output_config), TAG, "LCD GPIO config");
    gpio_set_level(PC_LCD_BACKLIGHT_GPIO, 0);

    for (size_t index = 0; index < sizeof(PANEL_INIT_COMMANDS) / sizeof(PANEL_INIT_COMMANDS[0]); ++index) {
        const panel_init_command_t *entry = &PANEL_INIT_COMMANDS[index];
        ESP_RETURN_ON_ERROR(panel_command(entry->command, entry->data, entry->data_length), TAG, "panel init command");
        if (entry->delay_ms > 0) {
            vTaskDelay(pdMS_TO_TICKS(entry->delay_ms));
        }
    }

    return ESP_OK;
}

static esp_err_t init_lcd(void)
{
    transfer_done = xSemaphoreCreateBinary();
    if (transfer_done == NULL) {
        return ESP_ERR_NO_MEM;
    }

    const size_t framebuffer_bytes = PC_LCD_WIDTH * PC_LCD_HEIGHT * sizeof(*framebuffer);
    // ESP32-S3's SPI DMA engine can read aligned buffers from PSRAM. Keep the
    // full frame there so large generated catalogs do not compete with the LCD
    // for the much smaller internal DMA heap.
    framebuffer = heap_caps_aligned_alloc(64, framebuffer_bytes, MALLOC_CAP_DMA | MALLOC_CAP_SPIRAM);
    if (framebuffer == NULL) {
        framebuffer = heap_caps_malloc(framebuffer_bytes, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
    }
    if (framebuffer == NULL) {
        return ESP_ERR_NO_MEM;
    }
    packed_pixels = heap_caps_malloc(PACKED_PIXELS * sizeof(*packed_pixels),
        MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);

    const spi_bus_config_t bus_config = {
        .sclk_io_num = PC_LCD_SCLK_GPIO,
        .mosi_io_num = PC_LCD_MOSI_GPIO,
        .miso_io_num = GPIO_NUM_NC,
        .quadwp_io_num = GPIO_NUM_NC,
        .quadhd_io_num = GPIO_NUM_NC,
        .max_transfer_sz = PC_LCD_WIDTH * PC_LCD_HEIGHT * sizeof(*framebuffer),
    };
    ESP_RETURN_ON_ERROR(spi_bus_initialize(PC_LCD_HOST, &bus_config, SPI_DMA_CH_AUTO), TAG, "SPI bus init");

    const esp_lcd_panel_io_spi_config_t io_config = {
        .cs_gpio_num = PC_LCD_CS_GPIO,
        .dc_gpio_num = PC_LCD_DC_GPIO,
        .spi_mode = 0,
        .pclk_hz = PC_LCD_PIXEL_CLOCK_HZ,
        .trans_queue_depth = 1,
        .on_color_trans_done = notify_transfer_done,
        .user_ctx = transfer_done,
        .lcd_cmd_bits = 8,
        .lcd_param_bits = 8,
        .flags.psram_dma_direct = true,
    };
    ESP_RETURN_ON_ERROR(esp_lcd_new_panel_io_spi((esp_lcd_spi_bus_handle_t)PC_LCD_HOST, &io_config, &panel_io),
        TAG,
        "LCD panel IO");
    ESP_RETURN_ON_ERROR(reset_and_init_panel(), TAG, "LCD panel init");

    return ESP_OK;
}


static const uint8_t *font_glyph(uint32_t codepoint)
{
    size_t left = 0;
    size_t right = PS_FONT_GLYPH_COUNT;
    while (left < right) {
        const size_t middle = left + (right - left) / 2;
        if (PS_FONT_GLYPHS[middle].codepoint < codepoint) left = middle + 1;
        else right = middle;
    }
    return left < PS_FONT_GLYPH_COUNT && PS_FONT_GLYPHS[left].codepoint == codepoint
        ? PS_FONT_GLYPHS[left].rows : NULL;
}

static uint32_t font_composed_codepoint(uint32_t base, uint32_t combining_mark)
{
    for (size_t index = 0; index < PS_FONT_COMPOSITION_COUNT; ++index) {
        const ps_font_composition_t *composition = &PS_FONT_COMPOSITIONS[index];
        if (composition->base == base && composition->combining_mark == combining_mark) {
            return composition->composed;
        }
    }
    return 0;
}

static bool utf8_continuation(uint8_t byte)
{
    return (byte & 0xc0u) == 0x80u;
}

static uint32_t utf8_next_codepoint(const char **cursor)
{
    const uint8_t *bytes = (const uint8_t *)*cursor;
    const uint8_t first = bytes[0];
    if (first == 0) return 0;
    if (first < 0x80u) {
        *cursor += 1;
        return first;
    }
    if (first >= 0xc2u && first <= 0xdfu && utf8_continuation(bytes[1])) {
        *cursor += 2;
        return ((uint32_t)(first & 0x1fu) << 6) | (uint32_t)(bytes[1] & 0x3fu);
    }
    if (first >= 0xe0u && first <= 0xefu
        && bytes[1] != 0 && utf8_continuation(bytes[1])
        && bytes[2] != 0 && utf8_continuation(bytes[2])) {
        const uint32_t codepoint = ((uint32_t)(first & 0x0fu) << 12)
            | ((uint32_t)(bytes[1] & 0x3fu) << 6)
            | (uint32_t)(bytes[2] & 0x3fu);
        if (codepoint >= 0x800u && (codepoint < 0xd800u || codepoint > 0xdfffu)) {
            *cursor += 3;
            return codepoint;
        }
    }
    if (first >= 0xf0u && first <= 0xf4u
        && bytes[1] != 0 && utf8_continuation(bytes[1])
        && bytes[2] != 0 && utf8_continuation(bytes[2])
        && bytes[3] != 0 && utf8_continuation(bytes[3])) {
        const uint32_t codepoint = ((uint32_t)(first & 0x07u) << 18)
            | ((uint32_t)(bytes[1] & 0x3fu) << 12)
            | ((uint32_t)(bytes[2] & 0x3fu) << 6)
            | (uint32_t)(bytes[3] & 0x3fu);
        if (codepoint >= 0x10000u && codepoint <= 0x10ffffu) {
            *cursor += 4;
            return codepoint;
        }
    }
    *cursor += 1;
    return 0xfffdu;
}

static bool display_next_character(const char **cursor, uint32_t *character)
{
    while (cursor != NULL && *cursor != NULL && **cursor != '\0') {
        uint32_t codepoint = utf8_next_codepoint(cursor);
        if (codepoint == 0x00a0u) codepoint = ' ';

        const char *lookahead = *cursor;
        const uint32_t combining_mark = utf8_next_codepoint(&lookahead);
        const uint32_t composed = combining_mark >= 0x0300u && combining_mark <= 0x036fu
            ? font_composed_codepoint(codepoint, combining_mark) : 0;
        if (composed != 0) {
            codepoint = composed;
            *cursor = lookahead;
        }

        if (font_glyph(codepoint) != NULL) {
            *character = codepoint;
            return true;
        }
        if (codepoint >= 0x0300u && codepoint <= 0x036fu) continue;
        *character = '?';
        return true;
    }
    return false;
}

static int display_text_length(const char *text, int maximum)
{
    const char *cursor = text == NULL ? "" : text;
    uint32_t character = 0;
    int length = 0;
    while (length < maximum && display_next_character(&cursor, &character)) ++length;
    return length;
}

static void draw_character(int x, int y, uint32_t character, int scale, uint16_t color)
{
    const uint8_t *glyph = font_glyph(character);
    if (glyph == NULL) glyph = font_glyph('?');
    if (glyph == NULL) return;
    for (int row = 0; row < 12; ++row) {
        const uint8_t bits = glyph[row];
        for (int column = 0; column < 5; ++column) {
            if ((bits & (1u << (4 - column))) != 0) {
                frame_rect(x + column * scale, y + row * scale, scale, scale, color);
            }
        }
    }
}

static void draw_text(int x, int y, const char *text, int scale, int max_characters, uint16_t color)
{
    const char *cursor = text == NULL ? "" : text;
    uint32_t character = 0;
    for (int index = 0; index < max_characters
         && display_next_character(&cursor, &character); ++index) {
        draw_character(x + index * 6 * scale, y, character, scale, color);
    }
}

static void draw_centered_text(int y, const char *text, int scale, uint16_t color)
{
    const int maximum = PC_LCD_WIDTH / (6 * scale);
    const int length = display_text_length(text, maximum);
    draw_text((PC_LCD_WIDTH - length * 6 * scale) / 2, y, text, scale, length, color);
}

static void draw_outlined_character(int x, int y, uint32_t character,
    uint16_t outline, uint16_t color)
{
    const uint8_t *glyph = font_glyph(character);
    if (glyph == NULL) return;
    // Expand the glyph by one pixel in each direction in a single pass.
    unsigned above = 0, current = 0;
    for (int row = -1; row <= 12; ++row) {
        const unsigned below = row < 11 ? glyph[row + 1] : 0;
        const unsigned vertical = above | current | below;
        const unsigned mask = vertical | (vertical << 1) | (vertical << 2);
        for (unsigned bits = mask; bits; bits &= bits - 1) {
            const int bit = __builtin_ctz(bits);
            frame_rect(x + 5 - bit, y + row, 1, 1,
                (current << 1) & (1u << bit) ? color : outline);
        }
        above = current;
        current = below;
    }
}

#define TEXT_SCREEN_COLUMNS 34
#define TEXT_SCREEN_ROWS 13
#define TEXT_CELL_WIDTH 6
#define TEXT_CELL_HEIGHT 13
#define TEXT_SOURCE_WIDTH (TEXT_SCREEN_COLUMNS * TEXT_CELL_WIDTH)
#define TEXT_SOURCE_HEIGHT (TEXT_SCREEN_ROWS * TEXT_CELL_HEIGHT)

typedef uint32_t text_row_t[TEXT_SCREEN_COLUMNS + 1];
typedef text_row_t text_screen_t[TEXT_SCREEN_ROWS];
static text_screen_t previous_text;

static void text_row_clear(text_row_t row)
{
    for (int column = 0; column < TEXT_SCREEN_COLUMNS; ++column) row[column] = ' ';
    row[TEXT_SCREEN_COLUMNS] = 0;
}

static void text_screen_clear(text_screen_t rows)
{
    for (int row = 0; row < TEXT_SCREEN_ROWS; ++row) text_row_clear(rows[row]);
}

static int text_length(const uint32_t *text)
{
    int length = 0;
    while (text != NULL && text[length] != 0 && length < TEXT_SCREEN_COLUMNS) ++length;
    return length;
}

static void text_row_template(text_row_t row, const char *text)
{
    text_row_clear(row);
    for (int column = 0; text != NULL && text[column] != '\0'
         && column < TEXT_SCREEN_COLUMNS; ++column) {
        row[column] = (uint32_t)(text[column] == '.' ? ' ' : (uint8_t)text[column]);
    }
}

static void text_row_center(text_row_t row, const uint32_t *text)
{
    text_row_clear(row);
    const int length = text_length(text);
    const int left = (TEXT_SCREEN_COLUMNS - length) / 2;
    if (length > 0) memcpy(row + left, text, (size_t)length * sizeof(*row));
}

static void text_row_center_utf8(text_row_t row, const char *text)
{
    uint32_t composed[TEXT_SCREEN_COLUMNS + 1] = {0};
    const char *cursor = text == NULL ? "" : text;
    int length = 0;
    while (length < TEXT_SCREEN_COLUMNS
        && display_next_character(&cursor, &composed[length])) ++length;
    text_row_center(row, composed);
}

static void text_row_right(text_row_t row, const uint32_t *text)
{
    text_row_clear(row);
    const int length = text_length(text);
    // The JS terminal leaves one blank cell after a short author credit.
    const int right_padding = length < TEXT_SCREEN_COLUMNS - 1 ? 1 : 0;
    const int left = TEXT_SCREEN_COLUMNS - length - right_padding;
    if (length > 0) memcpy(row + left, text, (size_t)length * sizeof(*row));
}

static void text_row_left_utf8(text_row_t row, const char *text)
{
    text_row_clear(row);
    const char *cursor = text == NULL ? "" : text;
    int column = 1;
    while (column < TEXT_SCREEN_COLUMNS
        && display_next_character(&cursor, &row[column])) ++column;
}

static bool wrap_space(uint32_t character)
{
    return character == ' ' || character == '\t' || character == '\r' || character == '\n';
}

static int text_word_wrap(const char *text, text_row_t lines[], int max_lines)
{
    int line_count = 0;
    const char *cursor = text == NULL ? "" : text;
    while (*cursor != '\0' && line_count < max_lines) {
        while (*cursor != '\0') {
            const char *next = cursor;
            uint32_t character = 0;
            if (!display_next_character(&next, &character) || !wrap_space(character)) break;
            cursor = next;
        }
        if (*cursor == '\0') break;

        uint32_t composed[TEXT_SCREEN_COLUMNS];
        const char *scan = cursor;
        int available = 0;
        int last_space = -1;
        const char *after_last_space = NULL;
        bool newline = false;
        while (*scan != '\0' && available < TEXT_SCREEN_COLUMNS) {
            uint32_t character = 0;
            if (!display_next_character(&scan, &character)) break;
            if (character == '\n') {
                newline = true;
                break;
            }
            composed[available] = character;
            if (wrap_space(character)) {
                last_space = available;
                after_last_space = scan;
            }
            ++available;
        }

        int take = available;
        if (available == TEXT_SCREEN_COLUMNS && *scan != '\0'
            && *scan != '\n' && last_space > 0) {
            take = last_space;
            cursor = after_last_space;
        } else {
            cursor = scan;
        }
        while (take > 0 && wrap_space(composed[take - 1])) --take;

        text_row_clear(lines[line_count]);
        if (take > 0) {
            memcpy(lines[line_count], composed, (size_t)take * sizeof(composed[0]));
        }
        lines[line_count][take] = 0;
        ++line_count;
        if (!newline && *cursor == '\n') ++cursor;
    }
    return line_count;
}

static void text_animate_selection(text_row_t row, uint8_t animation_frame)
{
    int frame = animation_frame;
    const bool loading = frame > 12;
    if (loading) text_row_template(row, "------------ loading  ------------");
    frame %= 23;
    if (frame > 11) frame = 11 - (frame % 12);
    const int left = 11 - frame;
    const int right = 22 + frame;
    if (left < 0 || right >= TEXT_SCREEN_COLUMNS) return;
    if (!loading) {
        for (int index = 0; index < left; ++index) row[index] = ' ';
        for (int index = right + 1; index < TEXT_SCREEN_COLUMNS; ++index) row[index] = ' ';
    }
    row[left] = '#';
    row[right] = '#';
}

static void compose_title_screen(const ps_game_t *game,
    const ps_gba_game_view *view,
    text_screen_t rows)
{
    text_row_t title_lines[7];
    text_row_t author_lines[7];
    const char *title = view->title != NULL && view->title[0] != '\0'
        ? view->title : "PuzzleScript Game";
    int title_count = text_word_wrap(title, title_lines, 7);
    if (title_count == 0) {
        title_count = text_word_wrap("PuzzleScript Game", title_lines, 1);
    }

    int author_count = 0;
    if (view->author != NULL && view->author[0] != '\0') {
        char author[256];
        snprintf(author, sizeof(author), "by %s", view->author);
        author_count = text_word_wrap(author, author_lines, 7);
    }

    const char *controls[3];
    int control_count = 0;
    int extra_header_rows = 0;
    controls[control_count++] = "d-pad to move";
    if (!view->no_action) controls[control_count++] = "A to action";
    else ++extra_header_rows;
    if (!view->no_undo && !view->no_restart) controls[control_count++] = "B undo, R restart";
    else if (!view->no_undo) controls[control_count++] = "B to undo";
    else if (!view->no_restart) controls[control_count++] = "R to restart";
    else ++extra_header_rows;
    if (extra_header_rows > 1) {
        controls[control_count++] = "";
        --extra_header_rows;
    }

    const int header_size = 5 + extra_header_rows;
    while (title_count + author_count > header_size) {
        if (author_count > 1) --author_count;
        else if (title_count > 1) --title_count;
        else break;
    }

    int top = 0;
    int between = 0;
    int bottom = 0;
    int used = title_count + author_count;
    if (used + top + between + bottom < header_size) ++bottom;
    if (used + top + between + bottom < header_size) ++between;
    while (used + top + between + bottom < header_size) ++top;

    text_screen_clear(rows);
    int output = top;
    for (int line = 0; line < title_count && output < TEXT_SCREEN_ROWS; ++line) {
        text_row_center(rows[output++], title_lines[line]);
    }
    output += between;
    for (int line = 0; line < author_count && output < TEXT_SCREEN_ROWS; ++line) {
        text_row_right(rows[output++], author_lines[line]);
    }
    output += bottom;

    const bool selected = game->text_transition == PS_TEXT_TRANSITION_TITLE;
    int selection_row = -1;
    if (!game->has_save) {
        ++output;
        selection_row = output;
        if (output < TEXT_SCREEN_ROWS) text_row_template(rows[output++], selected
            ? "-----------.start game.-----------"
            : "..........#.start game.#..........");
        ++output;
    } else if (!game->continue_selected) {
        selection_row = output;
        if (output < TEXT_SCREEN_ROWS) text_row_template(rows[output++], selected
            ? "------------.new game.------------"
            : "...........#.new game.#...........");
        ++output;
        if (output < TEXT_SCREEN_ROWS) text_row_template(rows[output++], ".............continue.............");
    } else {
        if (output < TEXT_SCREEN_ROWS) text_row_template(rows[output++], ".............new game.............");
        ++output;
        selection_row = output;
        if (output < TEXT_SCREEN_ROWS) text_row_template(rows[output++], selected
            ? "------------.continue.------------"
            : "...........#.continue.#...........");
    }

    ++output;
    for (int control = 0; control < control_count && output < TEXT_SCREEN_ROWS; ++control) {
        text_row_left_utf8(rows[output++], controls[control]);
    }
    if (selected && selection_row >= 0 && selection_row < TEXT_SCREEN_ROWS) {
        text_animate_selection(rows[selection_row], game->text_transition_frame);
    }
}

static void compose_message_screen(const ps_game_t *game,
    const char *message,
    text_screen_t rows)
{
    text_row_t message_lines[12];
    const int count = text_word_wrap(message, message_lines, 12);
    text_screen_clear(rows);
    int offset = 5 - count / 2;
    if (offset < 0) offset = 0;
    for (int line = 0; line < count && offset + line < TEXT_SCREEN_ROWS; ++line) {
        text_row_center(rows[offset + line], message_lines[line]);
    }
    int prompt_row = 10;
    if (count >= 10) prompt_row = count < 12 ? count + 1 : 12;
    if (game->text_transition != PS_TEXT_TRANSITION_MESSAGE) {
        text_row_center_utf8(rows[prompt_row], "A to continue");
    }
}

static void draw_text_screen(const text_screen_t rows, uint16_t color, uint16_t background)
{
    // Vanilla PuzzleScript lays text out in 6x13 cells: a 5x12 glyph plus a
    // one-pixel inter-cell gutter. Use the largest whole-number scale that
    // fits so every source pixel remains a consistently sized square.
    int scale = PC_LCD_WIDTH / TEXT_SOURCE_WIDTH;
    const int vertical_scale = PC_LCD_HEIGHT / TEXT_SOURCE_HEIGHT;
    if (vertical_scale < scale) scale = vertical_scale;
    if (scale < 1) scale = 1;
    const int target_width = TEXT_SOURCE_WIDTH * scale;
    const int target_height = TEXT_SOURCE_HEIGHT * scale;
    const int origin_x = (PC_LCD_WIDTH - target_width) / 2;
    const int origin_y = (PC_LCD_HEIGHT - target_height) / 2;

    for (int row = 0; row < TEXT_SCREEN_ROWS; ++row) {
        if (!full_refresh && memcmp(previous_text[row], rows[row], sizeof(text_row_t)) == 0) continue;
        memcpy(previous_text[row], rows[row], sizeof(text_row_t));
        if (!full_refresh) {
            const int top = origin_y + row * TEXT_CELL_HEIGHT * scale;
            frame_rect(origin_x, top, target_width, TEXT_CELL_HEIGHT * scale, background);
            mark_window(origin_x, top, target_width, TEXT_CELL_HEIGHT * scale);
        }
        for (int column = 0; column < TEXT_SCREEN_COLUMNS; ++column) {
            const uint32_t character = rows[row][column];
            if (character == ' ') continue;
            const uint8_t *glyph = font_glyph(character);
            if (glyph == NULL) glyph = font_glyph('?');
            if (glyph == NULL) continue;
            for (int glyph_row = 0; glyph_row < 12; ++glyph_row) {
                const uint8_t bits = glyph[glyph_row];
                for (int glyph_column = 0; glyph_column < 5; ++glyph_column) {
                    if ((bits & (1u << (4 - glyph_column))) == 0) continue;
                    const int source_x = column * TEXT_CELL_WIDTH + glyph_column;
                    const int source_y = row * TEXT_CELL_HEIGHT + glyph_row;
                    frame_rect(origin_x + source_x * scale,
                        origin_y + source_y * scale,
                        scale,
                        scale,
                        color);
                }
            }
        }
    }
}

static void text_row_utf8(const text_row_t row,
    char output[TEXT_SCREEN_COLUMNS * 4 + 1])
{
    int offset = 0;
    for (int column = 0; column < TEXT_SCREEN_COLUMNS && row[column] != 0; ++column) {
        const uint32_t codepoint = row[column];
        if (codepoint < 0x80u) {
            output[offset++] = (char)codepoint;
        } else if (codepoint < 0x800u) {
            output[offset++] = (char)(0xc0u | (codepoint >> 6));
            output[offset++] = (char)(0x80u | (codepoint & 0x3fu));
        } else if (codepoint < 0x10000u) {
            output[offset++] = (char)(0xe0u | (codepoint >> 12));
            output[offset++] = (char)(0x80u | ((codepoint >> 6) & 0x3fu));
            output[offset++] = (char)(0x80u | (codepoint & 0x3fu));
        } else {
            output[offset++] = (char)(0xf0u | (codepoint >> 18));
            output[offset++] = (char)(0x80u | ((codepoint >> 12) & 0x3fu));
            output[offset++] = (char)(0x80u | ((codepoint >> 6) & 0x3fu));
            output[offset++] = (char)(0x80u | (codepoint & 0x3fu));
        }
    }
    output[offset] = '\0';
}

#define BROWSER_VISIBLE_ROWS 8
#define BROWSER_PANEL_X 4
#define BROWSER_PANEL_Y 47
#define BROWSER_PANEL_WIDTH 294
#define BROWSER_PANEL_HEIGHT (BROWSER_VISIBLE_ROWS * BROWSER_ROW_PITCH + 2)
#define BROWSER_ROW_X (BROWSER_PANEL_X + 2)
#define BROWSER_ROW_WIDTH (BROWSER_PANEL_WIDTH - 4)
#define BROWSER_ROW_TOP 49
#define BROWSER_ROW_HEIGHT 18
#define BROWSER_ROW_PITCH 20
#define BROWSER_BACKGROUND_SCALE 2
#define BROWSER_PLAYER_TARGET_HEIGHT 9
#define BROWSER_PLAYER_BOX_SIZE 16
#define BROWSER_LABEL_MAX_CHARACTERS 42
#define BROWSER_PROGRESS_SIZE 12
#define BROWSER_CHROME_PATTERN_SCALE 4
#define BROWSER_SCROLLBAR_X (BROWSER_PANEL_X + BROWSER_PANEL_WIDTH)
#define BROWSER_SCROLLBAR_Y BROWSER_ROW_TOP
#define BROWSER_SCROLLBAR_WIDTH 16
#define BROWSER_SCROLLBAR_HEIGHT (BROWSER_VISIBLE_ROWS * BROWSER_ROW_PITCH - 2)
#define BROWSER_SCROLLBAR_BUTTON_SIZE 16
#define BROWSER_SCROLLBAR_TRACK_Y (BROWSER_SCROLLBAR_Y + BROWSER_SCROLLBAR_BUTTON_SIZE)
#define BROWSER_SCROLLBAR_TRACK_HEIGHT \
    (BROWSER_SCROLLBAR_HEIGHT - 2 * BROWSER_SCROLLBAR_BUTTON_SIZE)
#define BROWSER_SCROLLBAR_MIN_THUMB_HEIGHT 14

typedef struct {
    int y;
    int height;
} browser_scroll_thumb_t;

static browser_scroll_thumb_t browser_scroll_thumb(uint16_t first, uint16_t count)
{
    const int inner_y = BROWSER_SCROLLBAR_TRACK_Y;
    const int inner_height = BROWSER_SCROLLBAR_TRACK_HEIGHT;
    uint16_t visible_count = count > first ? count - first : 0;
    if (visible_count > BROWSER_VISIBLE_ROWS) visible_count = BROWSER_VISIBLE_ROWS;
    int thumb_height = count == 0 ? inner_height
        : (inner_height * visible_count + count / 2) / count;
    if (thumb_height < BROWSER_SCROLLBAR_MIN_THUMB_HEIGHT) {
        thumb_height = BROWSER_SCROLLBAR_MIN_THUMB_HEIGHT;
    }
    if (thumb_height > inner_height) thumb_height = inner_height;
    const int maximum_first = count > visible_count ? count - visible_count : 0;
    const int travel = inner_height - thumb_height;
    const int thumb_offset = maximum_first == 0 ? 0
        : ((int)first * travel + maximum_first / 2) / maximum_first;
    return (browser_scroll_thumb_t){
        .y = inner_y + thumb_offset,
        .height = thumb_height,
    };
}

static void draw_browser_chrome_background(uint16_t dark, uint16_t light, window_t area)
{
    // 00010 / 11111 / 01000 / 11111 / 00010, enlarged to a 20x20 tile.
    static const uint8_t brick_rows[5] = {0x08, 0x1f, 0x02, 0x1f, 0x08};
    for (int y = area.y; y < area.y + area.height; ++y) {
        const int pattern_y = (y / BROWSER_CHROME_PATTERN_SCALE) % 5;
        uint16_t *destination = framebuffer + y * PC_LCD_WIDTH;
        for (int x = area.x; x < area.x + area.width; ++x) {
            const int pattern_x = (x / BROWSER_CHROME_PATTERN_SCALE) % 5;
            destination[x] = (brick_rows[pattern_y] & (1u << pattern_x)) != 0
                ? light : dark;
        }
    }
}

static int browser_characters(uint32_t *out, const char *text, int skip, int limit)
{
    uint32_t character;
    while (skip-- > 0 && display_next_character(&text, &character)) {}
    int count = 0;
    while (count < limit && display_next_character(&text, &out[count])) ++count;
    return count;
}

static void trim_unchanged(const uint32_t *old, const uint32_t *next, int *first, int *end)
{
    while (*first < *end && old[*first] == next[*first]) ++*first;
    while (*first < *end && old[*end - 1] == next[*end - 1]) --*end;
}

static void update_browser_caption(int y, const char *before, const char *after,
    uint16_t dark, uint16_t light, uint16_t color)
{
    enum { columns = PC_LCD_WIDTH / 6 };
    uint32_t old[columns], next[columns];
    const int old_length = browser_characters(old, before, 0, columns);
    const int length = browser_characters(next, after, 0, columns);
    // Centering only shifts the whole line when its length changes.
    const int extent = old_length > length ? old_length : length;
    int first = 0, end = extent;
    if (length == old_length) trim_unchanged(old, next, &first, &end);
    if (first == end) return;
    const int x = (PC_LCD_WIDTH - extent * 6) / 2 + 6 * first;
    const int width = (end - first) * 6;
    draw_browser_chrome_background(dark, light, (window_t){x, y, width, 12});
    for (int i = first; i < end && i < length; ++i) {
        draw_character((PC_LCD_WIDTH - length * 6) / 2 + i * 6, y, next[i], 1, color);
    }
    mark_window(x, y, width, 12);
}

static void draw_win31_bevel(int x, int y, int width, int height,
    uint16_t light, uint16_t dark)
{
    frame_rect(x, y, width, height, light);
    frame_rect(x, y, width, 1, light);
    frame_rect(x, y, 1, height, light);
    frame_rect(x, y + height - 1, width, 1, dark);
    frame_rect(x + width - 1, y, 1, height, dark);
    frame_rect(x + 1, y + height - 2, width - 2, 1, dark);
    frame_rect(x + width - 2, y + 1, 1, height - 2, dark);
}

static void draw_win31_arrow(int x, int y, bool points_up, uint16_t color)
{
    for (int row = 0; row < 5; ++row) {
        const int width = points_up ? 1 + row * 2 : 9 - row * 2;
        frame_rect(x + (BROWSER_SCROLLBAR_WIDTH - width) / 2,
            y + 5 + row, width, 1, color);
    }
}

static void draw_browser_scrollbar(uint16_t first, uint16_t count)
{
    const uint16_t light = rgb565_wire(0x42, 0x8b, 0xdd);
    const uint16_t dark = rgb565_wire(0x0f, 0x19, 0x2a);

    for (int y = 0; y < BROWSER_SCROLLBAR_TRACK_HEIGHT; ++y) {
        uint16_t *destination = framebuffer
            + (BROWSER_SCROLLBAR_TRACK_Y + y) * PC_LCD_WIDTH
            + BROWSER_SCROLLBAR_X;
        for (int x = 0; x < BROWSER_SCROLLBAR_WIDTH; ++x) {
            destination[x] = ((x + y) & 1) == 0 ? light : dark;
        }
    }

    draw_win31_bevel(BROWSER_SCROLLBAR_X, BROWSER_SCROLLBAR_Y,
        BROWSER_SCROLLBAR_WIDTH, BROWSER_SCROLLBAR_BUTTON_SIZE,
        light, dark);
    draw_win31_arrow(BROWSER_SCROLLBAR_X, BROWSER_SCROLLBAR_Y, true, dark);
    draw_win31_bevel(BROWSER_SCROLLBAR_X,
        BROWSER_SCROLLBAR_Y + BROWSER_SCROLLBAR_HEIGHT - BROWSER_SCROLLBAR_BUTTON_SIZE,
        BROWSER_SCROLLBAR_WIDTH, BROWSER_SCROLLBAR_BUTTON_SIZE,
        light, dark);
    draw_win31_arrow(BROWSER_SCROLLBAR_X,
        BROWSER_SCROLLBAR_Y + BROWSER_SCROLLBAR_HEIGHT - BROWSER_SCROLLBAR_BUTTON_SIZE,
        false, dark);

    const browser_scroll_thumb_t thumb = browser_scroll_thumb(first, count);
    draw_win31_bevel(BROWSER_SCROLLBAR_X, thumb.y,
        BROWSER_SCROLLBAR_WIDTH, thumb.height, light, dark);
}

typedef struct {
    const ps_gba_game_view *view;
    const ps_gba_object *background;
    const ps_gba_object *player;
    int background_id;
    int player_id;
} browser_art_t;

static browser_art_t browser_art(uint16_t cartridge_index)
{
    browser_art_t result = {
        .view = ps_game_cartridge_view(cartridge_index),
        .background = ps_game_cartridge_background_object(cartridge_index),
        .player = NULL,
        .background_id = -1,
        .player_id = -1,
    };
    if (result.view == NULL) return result;
    if (result.background != NULL) {
        result.background_id = (int)(result.background - result.view->objects);
    }
    if (result.view->player_mask == NULL) return result;
    for (uint16_t object_id = 0; object_id < result.view->object_count; ++object_id) {
        const uint32_t bit = 1u << (object_id % 32);
        if ((result.view->player_mask[object_id / 32] & bit) == 0) continue;
        result.player = &result.view->objects[object_id];
        result.player_id = object_id;
        break;
    }
    return result;
}

static uint16_t browser_palette_color(const ps_gba_game_view *view, uint8_t palette_index)
{
    if (view == NULL || view->palette == NULL || palette_index >= view->palette_count) {
        return view == NULL ? rgb565_wire(7, 14, 25) : bgr555_wire(view->background_color);
    }
    return bgr555_wire(view->palette[palette_index]);
}

static void draw_tiled_browser_background(const browser_art_t *art, int row_y, window_t area)
{
    const uint16_t solid = art->view == NULL
        ? rgb565_wire(7, 14, 25) : bgr555_wire(art->view->background_color);
    const ps_gba_object *object = art->background;
    if (object == NULL || object->sprite_pixels == NULL
        || object->sprite_width == 0 || object->sprite_height == 0) {
        frame_rect(area.x, area.y, area.width, area.height, solid);
        return;
    }

    // Expand one repeat in SRAM, anchored to the row even for partial label
    // updates. Copy each finished scanline to the PSRAM framebuffer once.
    uint16_t line[BROWSER_ROW_WIDTH];
    const int period = object->sprite_width * BROWSER_BACKGROUND_SCALE;
    int last_source_y = -1;
    for (int y = area.y; y < area.y + area.height; ++y) {
        const int source_y = ((y - row_y) / BROWSER_BACKGROUND_SCALE) % object->sprite_height;
        if (source_y != last_source_y) {
            last_source_y = source_y;
            int filled = 0;
            for (; filled < period && filled < area.width; ++filled) {
                const int offset = area.x - BROWSER_ROW_X + filled;
                const int source_x = (offset / BROWSER_BACKGROUND_SCALE) % object->sprite_width;
                const int pixel = source_y * object->sprite_width + source_x;
                line[filled] = pixel >= 32 || (object->transparent_pixels & (1u << pixel))
                    ? solid : browser_palette_color(art->view, object->sprite_pixels[pixel]);
            }
            while (filled < area.width) {
                const int left = area.width - filled;
                const int n = filled < left ? filled : left;
                memcpy(line + filled, line, n * sizeof(*line));
                filled += n;
            }
        }
        memcpy(framebuffer + y * PC_LCD_WIDTH + area.x, line, area.width * sizeof(*line));
    }
}

static int browser_player_scale(const ps_gba_object *object)
{
    if (object == NULL || object->sprite_width == 0 || object->sprite_height == 0) return 0;
    int scale = (BROWSER_PLAYER_TARGET_HEIGHT + object->sprite_height / 2)
        / object->sprite_height;
    if (scale < 1) scale = 1;
    while (scale > 1
        && (object->sprite_width * scale > BROWSER_PLAYER_BOX_SIZE
            || object->sprite_height * scale > BROWSER_PLAYER_BOX_SIZE)) {
        --scale;
    }
    return scale;
}

static void draw_browser_player(const browser_art_t *art, int x, int y, int box_size)
{
    const ps_gba_object *object = art->player;
    const int scale = browser_player_scale(object);
    if (scale == 0 || object->sprite_pixels == NULL) return;
    const int width = object->sprite_width * scale;
    const int height = object->sprite_height * scale;
    const int origin_x = x + (box_size - width) / 2;
    const int origin_y = y + (box_size - height) / 2;
    for (int source_y = 0; source_y < object->sprite_height; ++source_y) {
        for (int source_x = 0; source_x < object->sprite_width; ++source_x) {
            const int source_pixel = source_y * object->sprite_width + source_x;
            if (source_pixel >= 32
                || (object->transparent_pixels & (1u << source_pixel)) != 0) continue;
            frame_rect(origin_x + source_x * scale, origin_y + source_y * scale,
                scale, scale,
                browser_palette_color(art->view, object->sprite_pixels[source_pixel]));
        }
    }
}

static int browser_title_offset(uint16_t frame, int title_characters, int available)
{
    if (frame == 0 || title_characters <= available) return 0;
    const int travel = title_characters - available;
    const int cycle = travel * 2 + 4;
    const int phase = (frame - 1) % cycle;
    if (phase < 2) return 0;
    if (phase < travel + 2) return phase - 1;
    if (phase < travel + 4) return travel;
    return travel * 2 + 3 - phase;
}

static int browser_label(uint32_t *label, uint16_t index, uint16_t frame)
{
    char prefix[8];
    snprintf(prefix, sizeof(prefix), "%u. ", (unsigned int)(index + 1));
    int count = browser_characters(label, prefix, 0, 8);
    const int available = BROWSER_LABEL_MAX_CHARACTERS - count;
    const char *title = ps_game_cartridge_title(index);
    const int title_characters = display_text_length(title, 512);
    if (title_characters > available && !frame) {
        count += browser_characters(label + count, title, 0, available - 3);
        for (int i = 0; i < 3; ++i) label[count++] = '.';
    } else {
        count += browser_characters(label + count, title,
            browser_title_offset(frame, title_characters, available), available);
    }
    return count;
}

static void draw_browser_label(const browser_art_t *art, uint16_t index, int row_y,
    uint16_t previous_frame, uint16_t frame, uint16_t outline, uint16_t color, bool redraw_rows)
{
    const int x = BROWSER_ROW_X + 23, y = row_y + 5;
    uint32_t label[BROWSER_LABEL_MAX_CHARACTERS];
    const int length = browser_label(label, index, frame);
    int first = 0, end = length;
    if (!redraw_rows) {
        // A marquee keeps the same width, including its initial ellipsis.
        uint32_t old[BROWSER_LABEL_MAX_CHARACTERS];
        browser_label(old, index, previous_frame);
        trim_unchanged(old, label, &first, &end);
        if (first == end) return;
        const window_t area = {x + first * 6 - 1, y - 1, (end - first) * 6 + 1, 14};
        draw_tiled_browser_background(art, row_y, area);
        mark_window(area.x, area.y, area.width, area.height);
        // Adjacent outlined letters share one pixel column.
        if (first > 0) --first;
        if (end < length) ++end;
    }
    for (int i = first; i < end; ++i) {
        draw_outlined_character(x + i * 6, y, label[i], outline, color);
    }
}

static void draw_browser_progress(const ps_cartridge_progress_t *progress,
    int x, int y, uint16_t outline, uint16_t empty, uint16_t fill,
    uint16_t medal)
{
    if (progress == NULL) return;
    if (progress->completed) {
        // A tiny ribboned medal: dark silhouette, warm inset, two tails.
        frame_rect(x + 3, y + 6, 2, 5, outline);
        frame_rect(x + 7, y + 6, 2, 5, outline);
        frame_rect(x + 2, y + 1, 8, 5, outline);
        frame_rect(x + 3, y, 6, 7, outline);
        frame_rect(x + 4, y + 7, 1, 3, medal);
        frame_rect(x + 7, y + 7, 1, 3, medal);
        frame_rect(x + 3, y + 2, 6, 3, medal);
        frame_rect(x + 4, y + 1, 4, 5, medal);
        return;
    }
    if (progress->best_level == 0) return;

    // Clockwise percentage thresholds, beginning at twelve o'clock. 255 marks
    // pixels outside the 11x11 circle. Keeping this table integer-only avoids
    // trigonometry in every browser redraw while producing a conventional pie.
    static const uint8_t pie_threshold[11][11] = {
        {255, 255, 255, 255, 255,   0, 255, 255, 255, 255, 255},
        {255, 255,  89,  92,  96,   0,   3,   7,  10, 255, 255},
        {255,  85,  87,  90,  94,   0,   5,   9,  12,  14, 255},
        {255,  82,  84,  87,  92,   0,   7,  12,  15,  17, 255},
        {255,  78,  80,  82,  87,   0,  12,  17,  19,  21, 255},
        { 75,  75,  75,  75,  75,   0,  25,  25,  25,  25,  25},
        {255,  71,  69,  67,  62,  50,  37,  32,  30,  28, 255},
        {255,  67,  65,  62,  57,  50,  42,  37,  34,  32, 255},
        {255,  64,  62,  59,  55,  50,  44,  40,  37,  35, 255},
        {255, 255,  60,  57,  53,  50,  46,  42,  39, 255, 255},
        {255, 255, 255, 255, 255,  50, 255, 255, 255, 255, 255},
    };
    for (int pie_y = 0; pie_y < 11; ++pie_y) {
        for (int pie_x = 0; pie_x < 11; ++pie_x) {
            const int dx = pie_x - 5;
            const int dy = pie_y - 5;
            const int radius_squared = dx * dx + dy * dy;
            if (pie_threshold[pie_y][pie_x] == 255) continue;
            const uint16_t color = radius_squared >= 17 ? outline
                : (pie_threshold[pie_y][pie_x] < progress->completion_percent
                    ? fill : empty);
            frame_rect(x + pie_x, y + pie_y, 1, 1, color);
        }
    }
}

static void draw_browser_border(int row_y, uint16_t color, bool redraw_rows)
{
    const int x = BROWSER_ROW_X - 1, w = BROWSER_ROW_WIDTH + 2;
    const window_t edges[] = {
        {x, row_y - 1, w, 1}, {x, row_y + BROWSER_ROW_HEIGHT, w, 1},
        {x, row_y, 1, BROWSER_ROW_HEIGHT}, {x + w - 1, row_y, 1, BROWSER_ROW_HEIGHT},
    };
    for (int i = 0; i < 4; ++i) {
        const window_t e = edges[i];
        frame_rect(e.x, e.y, e.width, e.height, color);
        if (!redraw_rows) mark_window(e.x, e.y, e.width, e.height);
    }
}

static void draw_browser(const ps_game_t *game)
{
    static uint16_t last_selected;
    static uint16_t last_animation_frame;
    const uint16_t background_dark = rgb565_wire(0x0f, 0x19, 0x2a);
    const uint16_t background_light = rgb565_wire(0x16, 0x23, 0x39);
    const uint16_t foreground = rgb565_wire(232, 240, 248);
    const uint16_t highlight = rgb565_wire(0xff, 0xa5, 0x00);
    const uint16_t subordinate = rgb565_wire(0xae, 0x81, 0xff);
    const uint16_t count = ps_game_cartridge_count();
    const uint16_t selected = ps_game_cartridge_index(game);
    const uint16_t visible = BROWSER_VISIBLE_ROWS;
    const uint16_t first = (selected / visible) * visible;
    const uint16_t previous = last_selected;
    const uint16_t previous_frame = last_animation_frame;
    last_selected = selected;
    last_animation_frame = game->browser_animation_frame;
    const bool redraw_rows = full_refresh || previous / visible != selected / visible;
    if (!redraw_rows && previous == selected && previous_frame == last_animation_frame) return;

    if (full_refresh) {
        draw_browser_chrome_background(background_dark, background_light,
            (window_t){0, 0, PC_LCD_WIDTH, PC_LCD_HEIGHT});
        const char *browser_title = "Puzzle-Pocket";
        const int browser_title_length = (int)strlen(browser_title);
        const int browser_title_x = (PC_LCD_WIDTH - browser_title_length * 12) / 2;
        draw_text(browser_title_x + 2, 10, browser_title, 2,
            browser_title_length, background_dark);
        draw_text(browser_title_x, 8, browser_title, 2,
            browser_title_length, highlight);
    }
    if (full_refresh || selected != previous) {
        char browser_status[32], old_status[32];
        snprintf(browser_status, sizeof(browser_status), "%u/%u - PRESS A",
            (unsigned int)(selected + 1), (unsigned int)count);
        const char *author = ps_game_cartridge_author(selected);
        if (full_refresh) {
            draw_centered_text(31, browser_status, 1, subordinate);
            draw_centered_text(222, author, 1, subordinate);
        } else {
            snprintf(old_status, sizeof(old_status), "%u/%u - PRESS A",
                (unsigned int)(previous + 1), (unsigned int)count);
            update_browser_caption(31, old_status, browser_status, background_dark, background_light, subordinate);
            update_browser_caption(222, ps_game_cartridge_author(previous), author,
                background_dark, background_light, subordinate);
        }
    }

    // Rows sit on a black inset panel. The selection occupies its inner pixel;
    // the remaining outer pixel forms a stable margin and, on the right, a
    // separator that keeps the selection edge distinct from the scrollbar.
    if (redraw_rows) {
        // A page switch changes the list and scrollbar, but leaves the title
        // and margins untouched. The two captions were handled separately.
        mark_window(0, BROWSER_PANEL_Y, PC_LCD_WIDTH, BROWSER_PANEL_HEIGHT);
        frame_rect(BROWSER_PANEL_X, BROWSER_PANEL_Y,
            BROWSER_PANEL_WIDTH, BROWSER_PANEL_HEIGHT, rgb565_wire(0, 0, 0));
        draw_browser_scrollbar(first, count);
    }

    for (uint16_t row = 0; row < visible && first + row < count; ++row) {
        const uint16_t index = first + row;
        if (!redraw_rows && index != selected && index != previous) continue;
        const int row_y = BROWSER_ROW_TOP + row * BROWSER_ROW_PITCH;
        if (selected != previous || redraw_rows) {
            draw_browser_border(row_y, index == selected ? highlight : rgb565_wire(0, 0, 0), redraw_rows);
        }
        const uint16_t old_frame = index == previous ? previous_frame : 0;
        const uint16_t frame = index == selected ? game->browser_animation_frame : 0;
        if (!redraw_rows && old_frame == frame) continue;
        const browser_art_t art = browser_art(index);
        const uint16_t game_background = art.view == NULL
            ? background_dark : bgr555_wire(art.view->background_color);
        const uint16_t game_foreground = art.view == NULL
            ? foreground : bgr555_wire(art.view->foreground_color);
        if (redraw_rows) {
            draw_tiled_browser_background(&art, row_y,
                (window_t){BROWSER_ROW_X, row_y, BROWSER_ROW_WIDTH, BROWSER_ROW_HEIGHT});
            draw_browser_player(&art, BROWSER_ROW_X + 2,
                row_y + (BROWSER_ROW_HEIGHT - BROWSER_PLAYER_BOX_SIZE) / 2,
                BROWSER_PLAYER_BOX_SIZE);
        }
        draw_browser_label(&art, index, row_y, old_frame, frame, game_background, game_foreground, redraw_rows);
        if (!redraw_rows) continue;
        ps_cartridge_progress_t progress = {0};
        (void)ps_game_cartridge_progress(index, &progress);
        draw_browser_progress(&progress,
            BROWSER_ROW_X + BROWSER_ROW_WIDTH - BROWSER_PROGRESS_SIZE - 1,
            row_y + 3, rgb565_wire(0, 0, 0), background_dark,
            rgb565_wire(0x42, 0x8b, 0xdd), highlight);
    }

}

static int parse_viewport(const char *value, int *width, int *height)
{
    if (value == NULL) return 0;
    int numbers[2] = {0};
    int count = 0;
    while (*value != '\0' && count < 2) {
        while (*value != '\0' && (*value < '0' || *value > '9')) ++value;
        while (*value >= '0' && *value <= '9') numbers[count] = numbers[count] * 10 + (*value++ - '0');
        if (numbers[count] > 0) ++count;
    }
    if (count != 2) return 0;
    *width = numbers[0];
    *height = numbers[1];
    return 1;
}

static uint8_t background_palette_index(const ps_gba_game_view *view)
{
    for (uint16_t index = 0; index < view->palette_count; ++index) {
        if (view->palette[index] == view->background_color) return (uint8_t)index;
    }
    return 0;
}

// Cache the visible cell words, not hashes. This includes non-player changes,
// undo and camera scrolling. Out-of-bounds flickscreen cells are empty.
static uint32_t *previous_cells;
static size_t previous_capacity;
static int previous_width, previous_height;

static void composite_sprite(uint8_t pixels[25], const ps_gba_object *object)
{
    const int width = object->sprite_width;
    const int height = object->sprite_height;
    if (!width || !height) return;
    if (width == 5 && height == 5) {
        uint32_t visible = ~object->transparent_pixels & 0x1ffffffu;
        if (visible == 0x1ffffffu) {
            memcpy(pixels, object->sprite_pixels, 25);
        } else {
            for (; visible; visible &= visible - 1) {
                const int pixel = __builtin_ctz(visible);
                pixels[pixel] = object->sprite_pixels[pixel];
            }
        }
        return;
    }
    for (int sy = 0; sy < 5; ++sy) {
        for (int sx = 0; sx < 5; ++sx) {
            const int pixel = (sy * height / 5) * width + sx * width / 5;
            if (pixel < 32 && (object->transparent_pixels & (1u << pixel)) == 0) {
                pixels[sy * 5 + sx] = object->sprite_pixels[pixel];
            }
        }
    }
}

static void draw_board(const ps_game_t *game, const ps_gba_game_view *view, const ps_gba_status *status)
{
    int view_width = status->width;
    int view_height = status->height;
    int min_x = 0;
    int min_y = 0;
    const char *viewport = ps_game_cartridge_metadata(game, "flickscreen");
    const bool flick = viewport != NULL;
    if (!flick) viewport = ps_game_cartridge_metadata(game, "zoomscreen");
    if (parse_viewport(viewport, &view_width, &view_height)) {
        if (view_width > status->width) view_width = status->width;
        if (view_height > status->height) view_height = status->height;
        int32_t player_x = 0;
        int32_t player_y = 0;
        if (ps_game_first_player_position(game, &player_x, &player_y)) {
            if (flick) {
                min_x = (player_x / view_width) * view_width;
                min_y = (player_y / view_height) * view_height;
            } else {
                min_x = player_x - view_width / 2;
                min_y = player_y - view_height / 2;
                if (min_x < 0) min_x = 0;
                if (min_y < 0) min_y = 0;
                if (min_x + view_width > status->width) min_x = status->width - view_width;
                if (min_y + view_height > status->height) min_y = status->height - view_height;
            }
        }
    }
    if (view_width <= 0 || view_height <= 0) {
        full_refresh = true;
        previous_width = 0;
        frame_rect(0, 0, PC_LCD_WIDTH, PC_LCD_HEIGHT, bgr555_wire(view->background_color));
        return;
    }
    int tile = PC_LCD_WIDTH / view_width;
    const int vertical_tile = PC_BOARD_AREA_HEIGHT / view_height;
    if (vertical_tile < tile) tile = vertical_tile;
    if (tile >= 5) tile = (tile / 5) * 5;
    if (tile < 1) {
        full_refresh = true;
        previous_width = 0;
        frame_rect(0, 0, PC_LCD_WIDTH, PC_LCD_HEIGHT, bgr555_wire(view->background_color));
        draw_centered_text(92, "LEVEL TOO LARGE", 2, bgr555_wire(view->foreground_color));
        return;
    }
    const int origin_x = (PC_LCD_WIDTH - view_width * tile) / 2;
    const int origin_y = (PC_BOARD_AREA_HEIGHT - view_height * tile) / 2;
    const uint8_t background_index = background_palette_index(view);
    const uint32_t *board = ps_gba_board_words(game->session);
    const size_t words = view->object_word_count;
    const size_t needed = view_width * view_height * words;
    if (needed > previous_capacity) {
        heap_caps_free(previous_cells);
        previous_cells = heap_caps_malloc(needed * sizeof(uint32_t), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
        previous_capacity = previous_cells ? needed : 0;
        full_refresh = true;
    }
    if (!previous_cells || previous_width != view_width || previous_height != view_height) {
        full_refresh = true;
    }
    previous_width = view_width;
    previous_height = view_height;
    if (full_refresh) frame_rect(0, 0, PC_LCD_WIDTH, PC_LCD_HEIGHT, bgr555_wire(view->background_color));
    for (int x = 0; x < view_width; ++x) {
        for (int y = 0; y < view_height; ++y) {
            const uint32_t *cell = board && min_x + x < status->width && min_y + y < status->height
                ? board + ((min_x + x) * status->height + min_y + y) * words : NULL;
            if (previous_cells) {
                uint32_t *cached = previous_cells + (x * view_height + y) * words;
                bool changed = full_refresh;
                for (size_t w = 0; w < words; ++w) {
                    const uint32_t value = cell ? cell[w] : 0;
                    if (full_refresh || cached[w] != value) {
                        cached[w] = value;
                        changed = true;
                    }
                }
                if (!changed) continue;
            }
            mark_window(origin_x + x * tile, origin_y + y * tile, tile, tile);
            uint8_t composite[25];
            memset(composite, background_index, sizeof(composite));
            for (size_t w = 0; cell && w < words; ++w) {
                for (uint32_t bits = cell[w]; bits; bits &= bits - 1) {
                    const size_t object_id = w * 32 + __builtin_ctz(bits);
                    if (object_id >= view->object_count) break;
                    composite_sprite(composite, &view->objects[object_id]);
                }
            }
            if (tile >= 5) {
                const int scale = tile / 5;
                for (int sy = 0; sy < 5; ++sy) {
                    for (int sx = 0; sx < 5; ++sx) {
                        uint8_t palette_index = composite[sy * 5 + sx];
                        if (palette_index >= view->palette_count) palette_index = background_index;
                        frame_rect(origin_x + x * tile + sx * scale,
                            origin_y + y * tile + sy * scale,
                            scale,
                            scale,
                            bgr555_wire(view->palette[palette_index]));
                    }
                }
            } else {
                for (int py = 0; py < tile; ++py) {
                    for (int px = 0; px < tile; ++px) {
                        uint8_t palette_index = composite[(py * 5 / tile) * 5 + px * 5 / tile];
                        if (palette_index >= view->palette_count) palette_index = background_index;
                        frame_rect(origin_x + x * tile + px, origin_y + y * tile + py,
                            1, 1, bgr555_wire(view->palette[palette_index]));
                    }
                }
            }
        }
    }
}

static void draw_game(const ps_game_t *game)
{
    enum { NO_FRAME = -1, BROWSER_FRAME = -2 };
    static int previous_mode = NO_FRAME;
    static uint16_t previous_cartridge;
    if (game != NULL && game->browser_active) {
        if (previous_mode != BROWSER_FRAME) full_refresh = true;
        previous_mode = BROWSER_FRAME;
        draw_browser(game);
        return;
    }
    const ps_gba_game_view *view = ps_game_view(game);
    ps_gba_status status = {0};
    if (view == NULL || !ps_game_status_get(game, &status)) {
        previous_mode = NO_FRAME;
        return;
    }
    if (previous_mode != (int)status.mode || previous_cartridge != game->cartridge_index) {
        full_refresh = true;
    }
    previous_mode = status.mode;
    previous_cartridge = game->cartridge_index;
    const uint16_t background = bgr555_wire(view->background_color);
    const uint16_t foreground = bgr555_wire(view->foreground_color);
    if (full_refresh && status.mode != PS_FULL_STATE_MODE_LEVEL) {
        frame_rect(0, 0, PC_LCD_WIDTH, PC_LCD_HEIGHT, background);
    }

    if (status.mode == PS_FULL_STATE_MODE_TITLE) {
        text_screen_t rows;
        compose_title_screen(game, view, rows);
        draw_text_screen(rows, foreground, background);
    } else if (status.mode == PS_FULL_STATE_MODE_MESSAGE) {
        text_screen_t rows;
        compose_message_screen(game, status.message, rows);
        draw_text_screen(rows, foreground, background);
    } else {
        draw_board(game, view, &status);
    }

}

void ps_render_init(void)
{
    if (render_initialized) {
        return;
    }

    render_status = init_lcd();
    if (render_status != ESP_OK) {
        ESP_LOGE(TAG, "LCD init failed: %s", esp_err_to_name(render_status));
        printf("render mode=none initialized=0 err=%s\n", esp_err_to_name(render_status));
        return;
    }

    render_initialized = true;
    const int boot_mascot_scale = draw_boot_mascot();
    render_status = flush_frame();
    if (render_status != ESP_OK) {
        render_initialized = false;
        ESP_LOGE(TAG, "LCD test frame failed: %s", esp_err_to_name(render_status));
        return;
    }
    gpio_set_level(PC_LCD_BACKLIGHT_GPIO, 1);
    printf("render pattern=mascot-16x16 scale=%d ms=400\n", boot_mascot_scale);
    vTaskDelay(pdMS_TO_TICKS(400));
    printf("render mode=lcd initialized=1 width=%d height=%d orientation=landscape rotation=ccw panel_madctl=0x%02x tile=dynamic text_ui=vanilla terminal=34x13 text_cells=6x13 text_scale=1 text_bounds=204x169 text_margin_x=58 text_margin_top=35 text_margin_bottom=36 title_confirm_ms=300 message_confirm_ms=150 browser_ui=sprite_tiles browser_title=Puzzle-Pocket browser_chrome=brick4x browser_background=0f192a-162339 browser_highlight=ffa500 browser_subordinate=ae81ff browser_scrollbar=win31 browser_scrollbar_colors=428bdd-0f192a browser_scrollbar_separator=1 browser_list_panel=black1px browser_rows=%d browser_page_step=%d browser_background_scale=%d browser_player_target=%d browser_progress=pie-medal browser_title_clip=ellipsis browser_title_marquee_ms=750 browser_title_step_ms=180\n",
        PC_LCD_WIDTH,
        PC_LCD_HEIGHT,
        LCD_MADCTL_ROTATE_CCW,
        BROWSER_VISIBLE_ROWS,
        BROWSER_VISIBLE_ROWS,
        BROWSER_BACKGROUND_SCALE,
        BROWSER_PLAYER_TARGET_HEIGHT);
}

static void refresh(const ps_game_t *game, bool force)
{
    (void)ps_ambient_led_sync(game);
    if (!render_initialized) {
        return;
    }

    window_count = 0;
    full_refresh = force || render_status != ESP_OK;
    draw_game(game);
    if (full_refresh) {
        render_status = flush_frame();
    } else {
        for (int i = 0; i < window_count; ++i) {
            render_status = flush_window(windows[i]);
            if (render_status != ESP_OK) break;
        }
    }
    if (render_status != ESP_OK) {
        ESP_LOGE(TAG, "LCD refresh failed: %s", esp_err_to_name(render_status));
    }
}

void ps_render_draw_full(const ps_game_t *game)
{
    refresh(game, true);
}

void ps_render_after_move(const ps_game_t *game)
{
    refresh(game, false);
}

void ps_render_print_status(void)
{
    printf("render mode=%s initialized=%d err=%s width=%d height=%d orientation=landscape rotation=ccw panel_madctl=0x%02x tile=dynamic text_ui=vanilla terminal=34x13 text_cells=6x13 text_scale=1 text_bounds=204x169 text_margin_x=58 text_margin_top=35 text_margin_bottom=36 title_confirm_ms=300 message_confirm_ms=150 browser_ui=sprite_tiles browser_title=Puzzle-Pocket browser_chrome=brick4x browser_background=0f192a-162339 browser_highlight=ffa500 browser_subordinate=ae81ff browser_scrollbar=win31 browser_scrollbar_colors=428bdd-0f192a browser_scrollbar_separator=1 browser_list_panel=black1px browser_rows=%d browser_page_step=%d browser_background_scale=%d browser_player_target=%d browser_progress=pie-medal browser_title_clip=ellipsis browser_title_marquee_ms=750 browser_title_step_ms=180\n",
        render_initialized ? "lcd" : "none",
        render_initialized ? 1 : 0,
        esp_err_to_name(render_status),
        PC_LCD_WIDTH,
        PC_LCD_HEIGHT,
        LCD_MADCTL_ROTATE_CCW,
        BROWSER_VISIBLE_ROWS,
        BROWSER_VISIBLE_ROWS,
        BROWSER_BACKGROUND_SCALE,
        BROWSER_PLAYER_TARGET_HEIGHT);
}

void ps_render_print_browser_art(const ps_game_t *game)
{
    const uint16_t count = ps_game_cartridge_count();
    const uint16_t selected = ps_game_cartridge_index(game);
    const uint16_t first = (selected / BROWSER_VISIBLE_ROWS) * BROWSER_VISIBLE_ROWS;
    const browser_scroll_thumb_t thumb = browser_scroll_thumb(first, count);
    uint16_t visible = count > first ? count - first : 0;
    if (visible > BROWSER_VISIBLE_ROWS) visible = BROWSER_VISIBLE_ROWS;
    const char *selected_title = ps_game_cartridge_title(selected);
    char selected_prefix[8];
    snprintf(selected_prefix, sizeof(selected_prefix), "%u. ",
        (unsigned int)(selected + 1));
    const int title_available = BROWSER_LABEL_MAX_CHARACTERS
        - display_text_length(selected_prefix, 8);
    const int title_characters = display_text_length(selected_title, 512);
    const int title_offset = browser_title_offset(
        game == NULL ? 0 : game->browser_animation_frame, title_characters, title_available);
    printf("browserart active=%d selected=%u first=%u visible=%u background_source=compiler_ir scrollbar=win31 scrollbar_colors=428bdd-0f192a scrollbar_separator=1 list_panel=black1px row_x=%d row_width=%d scrollbar_x=%d scroll_thumb_y=%d scroll_thumb_height=%d page_step=%d progress=pie-medal title_clipped=%d title_offset=%d marquee_frame=%u\n",
        game != NULL && game->browser_active ? 1 : 0,
        (unsigned int)selected,
        (unsigned int)first,
        (unsigned int)visible,
        BROWSER_ROW_X,
        BROWSER_ROW_WIDTH,
        BROWSER_SCROLLBAR_X,
        thumb.y,
        thumb.height,
        BROWSER_VISIBLE_ROWS,
        title_characters > title_available ? 1 : 0,
        title_offset,
        game == NULL ? 0 : (unsigned int)game->browser_animation_frame);
    for (uint16_t row = 0; row < visible; ++row) {
        const uint16_t index = first + row;
        const browser_art_t art = browser_art(index);
        const int player_scale = browser_player_scale(art.player);
        ps_cartridge_progress_t progress = {0};
        (void)ps_game_cartridge_progress(index, &progress);
        printf("artrow index=%u background_id=%d background=\"%s\" player_id=%d player=\"%s\" "
               "player_scale=%d foreground=0x%04x background_color=0x%04x has_save=%d saved_level=%u best_level=%u completion_percent=%u completed=%d\n",
            (unsigned int)index,
            art.background_id,
            art.background == NULL || art.background->name == NULL ? "" : art.background->name,
            art.player_id,
            art.player == NULL || art.player->name == NULL ? "" : art.player->name,
            player_scale,
            art.view == NULL ? 0 : (unsigned int)art.view->foreground_color,
            art.view == NULL ? 0 : (unsigned int)art.view->background_color,
            progress.has_save ? 1 : 0,
            (unsigned int)progress.saved_level,
            (unsigned int)progress.best_level,
            (unsigned int)progress.completion_percent,
            progress.completed ? 1 : 0);
    }
}

void ps_render_print_text_screen(const ps_game_t *game)
{
    ps_gba_status status = {0};
    const ps_gba_game_view *view = ps_game_view(game);
    if (view == NULL || !ps_game_status_get(game, &status)
        || (status.mode != PS_FULL_STATE_MODE_TITLE
            && status.mode != PS_FULL_STATE_MODE_MESSAGE)) {
        printf("textscreen mode=%s active=0 columns=%d rows=%d\n",
            ps_game_mode_name(game), TEXT_SCREEN_COLUMNS, TEXT_SCREEN_ROWS);
        return;
    }

    text_screen_t rows;
    if (status.mode == PS_FULL_STATE_MODE_TITLE) compose_title_screen(game, view, rows);
    else compose_message_screen(game, status.message, rows);
    printf("textscreen mode=%s active=1 columns=%d rows=%d text_confirm=%s\n",
        ps_game_mode_name(game), TEXT_SCREEN_COLUMNS, TEXT_SCREEN_ROWS,
        ps_game_text_transition_name(game));
    for (int row = 0; row < TEXT_SCREEN_ROWS; ++row) {
        char encoded[TEXT_SCREEN_COLUMNS * 4 + 1];
        text_row_utf8(rows[row], encoded);
        printf("textrow index=%d text=\"%s\"\n", row, encoded);
    }
}
