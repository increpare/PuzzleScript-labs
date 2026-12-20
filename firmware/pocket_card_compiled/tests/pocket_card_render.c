// Host fixture for test_pocket_card_render.py. Exercise the same draw and
// SPI-window code as the device, with synchronous transfers into panel RAM.
#include <assert.h>
#include <stdlib.h>
#include <string.h>

#include "ps_render.h"
#include "pocket_card_board.h"

typedef int esp_err_t, BaseType_t;
typedef void *esp_lcd_panel_io_handle_t, *SemaphoreHandle_t;
typedef void esp_lcd_panel_io_event_data_t;
enum { ESP_OK, ESP_ERR_INVALID_STATE, ESP_ERR_TIMEOUT, ESP_ERR_NO_MEM };
enum { pdFALSE, pdTRUE, GPIO_MODE_OUTPUT, GPIO_NUM_NC };
typedef struct { uint64_t pin_bit_mask; int mode; } gpio_config_t;
typedef struct {
    int sclk_io_num, mosi_io_num, miso_io_num, quadwp_io_num, quadhd_io_num, max_transfer_sz;
} spi_bus_config_t;
typedef struct {
    int cs_gpio_num, dc_gpio_num, spi_mode, pclk_hz, trans_queue_depth, lcd_cmd_bits, lcd_param_bits;
    bool (*on_color_trans_done)(void *, void *, void *);
    void *user_ctx;
    struct { bool psram_dma_direct; } flags;
} esp_lcd_panel_io_spi_config_t;
#define IRAM_ATTR
#define ESP_RETURN_ON_ERROR(expr, ...) do { int rc = (expr); if (rc) return rc; } while (0)
#define ESP_LOGE(...) ((void)0)
#define esp_err_to_name(rc) "mock"
#define heap_caps_malloc(n, caps) malloc(n)
#define heap_caps_aligned_alloc(a, n, caps) malloc(n)
#define heap_caps_free(p) free(p)
#define GPIO_NUM_45 45
#define GPIO_NUM_10 10
#define GPIO_NUM_46 46
#define GPIO_NUM_11 11
#define GPIO_NUM_12 12
#define gpio_config(...) ESP_OK
#define gpio_set_level(...) ((void)0)
#define spi_bus_initialize(...) ESP_OK
#define esp_lcd_new_panel_io_spi(...) ESP_OK
#define vTaskDelay(...) ((void)0)
#define xSemaphoreCreateBinary() ((void *)1)
#define xSemaphoreGiveFromISR(...) ((void)0)
#define xSemaphoreTake(s, timeout) pdTRUE
#define portYIELD_FROM_ISR() ((void)0)

static uint16_t panel[PC_LCD_HEIGHT][PC_LCD_WIDTH];
static size_t bytes_sent;
static int left, right, top, bottom;
static bool fail_next_write;

static int esp_lcd_panel_io_tx_param(void *io, int cmd, const uint8_t *p, size_t size)
{
    if (cmd == 0x2a || cmd == 0x2b) { // CASET and RASET use inclusive endpoints.
        assert(size == 4);
        int first = p[0] * 256 + p[1], last = p[2] * 256 + p[3];
        assert(first <= last);
        if (cmd == 0x2a) {
            left = first;
            right = last;
            assert(right < PC_LCD_WIDTH);
        } else {
            top = first;
            bottom = last;
            assert(bottom < PC_LCD_HEIGHT);
        }
    }
    return ESP_OK;
}

static int esp_lcd_panel_io_tx_color(void *io, int cmd, const void *pixels, size_t size)
{
    assert(cmd == 0x2c); // RAMWR
    size_t stride = (right - left + 1) * sizeof(uint16_t);
    assert(size == stride * (bottom - top + 1));
    if (fail_next_write) {
        fail_next_write = false;
        return ESP_ERR_TIMEOUT;
    }
    for (int y = top; y <= bottom; ++y) {
        memcpy(&panel[y][left], (const uint8_t *)pixels + (y - top) * stride, stride);
    }
    bytes_sent += size;
    return ESP_OK;
}

#include "ps_render.c"

// Two object words per column-major cell, including overlapping objects on
// opposite sides of the 32-bit boundary. The upper sprite has a transparent half.
enum { WIDTH = 21, HEIGHT = 15, WIDE_WIDTH = 81 };
static uint32_t board[WIDE_WIDTH * HEIGHT * 2];
static uint32_t *cell(int x, int y) { return board + (x * HEIGHT + y) * 2; }
static const uint16_t palette[] = {0, 0x1f, 0x3e0};
static const uint8_t floor_pixels[] = {1}, player_pixels[] = {2, 2};
static const uint8_t patterned_pixels[] = {1, 2, 0, 2, 1, 1};
static const uint32_t player_mask[] = {0, 2};
static const ps_gba_object objects[] = {
    [30] = {.sprite_width = 3, .sprite_height = 2, .sprite_pixels = patterned_pixels,
            .transparent_pixels = 4},
    [31] = {.sprite_width = 1, .sprite_height = 1, .sprite_pixels = floor_pixels},
    [33] = {.sprite_width = 2, .sprite_height = 1, .sprite_pixels = player_pixels,
            .transparent_pixels = 2},
};
static const ps_gba_game_view view = {
    .title = "Test", .foreground_color = 0x1f, .palette_count = 3, .palette = palette,
    .objects = objects, .object_count = 34, .object_word_count = 2, .player_mask = player_mask,
};
static struct ps_gba_session { int unused; } session;
static ps_game_t game = {.initialized = true, .session = &session};
static ps_gba_status status = {.mode = PS_FULL_STATE_MODE_LEVEL, .width = WIDTH, .height = HEIGHT};
static int player_x = 18, player_y = 5;
static const char *camera = "";

const uint32_t *ps_gba_board_words(const ps_gba_session *s) { return board; }
const ps_gba_game_view *ps_game_view(const ps_game_t *g) { return &view; }
bool ps_game_status_get(const ps_game_t *g, ps_gba_status *out) { *out = status; return true; }
bool ps_game_first_player_position(const ps_game_t *g, int32_t *x, int32_t *y)
{
    *x = player_x;
    *y = player_y;
    return true;
}
const char *ps_game_cartridge_metadata(const ps_game_t *g, const char *key)
{
    return strcmp(key, camera) == 0 ? "8x6" : NULL;
}
bool ps_game_cell_has_object(const ps_game_t *g, int32_t x, int32_t y, int32_t id)
{
    return x >= 0 && x < status.width && y >= 0 && y < HEIGHT &&
        (cell(x, y)[id / 32] & (1u << (id % 32)));
}
int ps_ambient_led_sync(const ps_game_t *g) { return ESP_OK; }
static const char *titles[] = {
    "Maze", "A surprisingly long title that needs to scroll across the display",
    "Key", "Lamp", "Bridge", "Floor", "Mirror", "Crate", "Island", "Lights",
};
uint16_t ps_game_cartridge_count(void) { return sizeof(titles) / sizeof(*titles); }
uint16_t ps_game_cartridge_index(const ps_game_t *g) { return g->cartridge_index; }
const ps_gba_game_view *ps_game_cartridge_view(uint16_t i) { return &view; }
const ps_gba_object *ps_game_cartridge_background_object(uint16_t i) { return i % 2 ? &objects[30] : NULL; }
const char *ps_game_cartridge_title(uint16_t i) { return titles[i]; }
const char *ps_game_cartridge_author(uint16_t i)
{
    const char *authors[] = {"The Very Long Name of a Group of Friends", "Joy", ""};
    return authors[i % 3];
}
bool ps_game_cartridge_progress(uint16_t i, ps_cartridge_progress_t *p) { return false; }
const char *ps_game_mode_name(const ps_game_t *g) { return ""; }
const char *ps_game_text_transition_name(const ps_game_t *g) { return ""; }

static void move_player(int x, int y)
{
    cell(player_x, player_y)[1] = 0;
    player_x = x;
    player_y = y;
    cell(x, y)[1] = 2;
}

enum transfer { ANY_UPDATE, PARTIAL_UPDATE, FULL_UPDATE };

static size_t check_update(enum transfer expected)
{
    static uint16_t actual[PC_LCD_HEIGHT][PC_LCD_WIDTH];
    bytes_sent = 0;
    ps_render_after_move(&game);
    const size_t transferred = bytes_sent;
    if (expected == PARTIAL_UPDATE) assert(bytes_sent > 0 && bytes_sent < sizeof(panel));
    if (expected == FULL_UPDATE) assert(bytes_sent == sizeof(panel));
    memcpy(actual, panel, sizeof(panel));
    memset(panel, 0xab, sizeof(panel));
    bytes_sent = 0;
    ps_render_draw_full(&game);
    assert(bytes_sent == sizeof(panel));
    assert(memcmp(actual, panel, sizeof(panel)) == 0);
    bytes_sent = 0;
    ps_render_after_move(&game);
    assert(bytes_sent == 0); // Full redraw also seeds the incremental cache.
    return transferred;
}

int main(void)
{
    uint8_t sprite[25], composite[25];
    memset(sprite, 2, sizeof(sprite));
    ps_gba_object layer = {.sprite_width = 5, .sprite_height = 5, .sprite_pixels = sprite};
    composite_sprite(composite, &layer);
    assert(memcmp(composite, sprite, sizeof(sprite)) == 0);
    layer.transparent_pixels = 0x1fffffeu;
    memset(sprite, 1, sizeof(sprite));
    composite_sprite(composite, &layer);
    assert(composite[0] == 1 && composite[1] == 2 && composite[24] == 2);

    ps_render_init();
    cell(18, 5)[0] = 1u << 31;
    move_player(18, 5);
    ps_render_draw_full(&game);
    // 15 px tiles, centered at (2,7). Check exact overlap and layer order
    // independently of the comparison between the two rendering paths.
    assert(panel[7 + 5 * 15][2 + 18 * 15] == bgr555_wire(palette[2]));
    assert(panel[7 + 5 * 15][2 + 18 * 15 + 14] == bgr555_wire(palette[1]));
    move_player(19, 5); // Both X addresses exceed 255.
    check_update(PARTIAL_UPDATE);
    move_player(18, 5); // Undo.
    check_update(PARTIAL_UPDATE);
    move_player(18, 6);
    ps_render_after_move(&game);
    move_player(18, 7); // Consecutive changes must erase the intermediate sprite.
    check_update(PARTIAL_UPDATE);
    move_player(18, 8);
    fail_next_write = true;
    ps_render_after_move(&game);
    assert(!fail_next_write);
    check_update(FULL_UPDATE); // The LCD missed the change. Retry even without another move.
    move_player(0, 14);
    check_update(ANY_UPDATE);
    // Exceed the pending-window budget with nonadjacent changes.
    for (int x = 0; x < WIDTH; x += 2) {
        for (int y = 0; y < HEIGHT; y += 2) cell(x, y)[0] = 1u << 31;
    }
    check_update(ANY_UPDATE);
    camera = "zoomscreen";
    check_update(ANY_UPDATE);
    move_player(10, 7);
    check_update(ANY_UPDATE);
    assert(panel[3 * 40][4 * 40] == bgr555_wire(palette[2]));
    camera = "flickscreen";
    check_update(ANY_UPDATE);
    assert(panel[1 * 40][2 * 40] == bgr555_wire(palette[2]));
    // Poison the data an unchecked x or y would reach past the visible board.
    cell(WIDTH, 12)[0] = 1u << 31;
    cell(17, 0)[0] = 1u << 31;
    move_player(20, 14); // Last page extends beyond the board on both axes.
    check_update(ANY_UPDATE);
    assert(panel[2 * 40][4 * 40] == bgr555_wire(palette[2]));
    assert(panel[0][5 * 40] == bgr555_wire(palette[0]));
    assert(panel[3 * 40][0] == bgr555_wire(palette[0]));
    status.mode = PS_FULL_STATE_MODE_TITLE;
    check_update(ANY_UPDATE);
    game.text_transition = PS_TEXT_TRANSITION_TITLE;
    game.text_transition_frame = 2;
    check_update(PARTIAL_UPDATE);
    game.text_transition_frame = 6;
    check_update(PARTIAL_UPDATE);
    game.text_transition = PS_TEXT_TRANSITION_NONE;
    status.mode = PS_FULL_STATE_MODE_MESSAGE;
    status.message = "Pause";
    check_update(ANY_UPDATE);
    game.text_transition = PS_TEXT_TRANSITION_MESSAGE;
    check_update(PARTIAL_UPDATE);
    game.text_transition = PS_TEXT_TRANSITION_NONE;
    status.mode = PS_FULL_STATE_MODE_LEVEL;
    check_update(ANY_UPDATE);
    // At 3 px per tile, the renderer samples the sprite instead of enlarging it.
    camera = "";
    status.width = WIDE_WIDTH;
    move_player(79, 10);
    check_update(ANY_UPDATE);
    assert(panel[97 + 10 * 3][38 + 79 * 3] == bgr555_wire(palette[2]));
    move_player(80, 10);
    check_update(PARTIAL_UPDATE);

    game.browser_active = true;
    check_update(ANY_UPDATE);
    game.cartridge_index = 1;
    const size_t selection = check_update(PARTIAL_UPDATE);
    assert(selection < 10000); // Includes clearing a long author credit.
    game.browser_animation_frame = 1; // Replace the ellipsis.
    const size_t ellipsis = check_update(PARTIAL_UPDATE);
    assert(ellipsis < 1000);
    game.browser_animation_frame = 2; // The initial marquee pause repeats the label.
    const size_t pause = check_update(ANY_UPDATE);
    assert(pause == 0);
    game.browser_animation_frame = 4;
    const size_t scroll = check_update(PARTIAL_UPDATE);
    assert(scroll < 7000);
    game.browser_animation_frame = 0;
    game.cartridge_index = 2; // Restore the ellipsis and clear the author.
    check_update(PARTIAL_UPDATE);
    game.cartridge_index = 5; // No author change, only the counter and two outlines.
    const size_t borders = check_update(PARTIAL_UPDATE);
    assert(borders < 3200);
    game.cartridge_index = 6;
    fail_next_write = true;
    ps_render_after_move(&game);
    assert(!fail_next_write);
    check_update(FULL_UPDATE);
    game.cartridge_index = 8; // Only two entries on the last page.
    assert(check_update(PARTIAL_UPDATE) < 116000);
    game.cartridge_index = 9; // Two-digit position changes the header width.
    check_update(PARTIAL_UPDATE);
    game.cartridge_index = 1; // Restore all eight entries and the thumb.
    assert(check_update(PARTIAL_UPDATE) < 116000);
    game.browser_active = false;
    check_update(ANY_UPDATE);
    return 0;
}
