#include "ps_serial.h"

#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

#include "driver/usb_serial_jtag.h"
#include "driver/usb_serial_jtag_vfs.h"
#include "esp_check.h"
#include "esp_system.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "ps_ambient_led.h"
#include "ps_audio.h"
#include "ps_input.h"
#include "ps_persistence.h"
#include "ps_profile.h"
#include "ps_render.h"

static char command_line[64];
static size_t command_length;

void ps_serial_print_state(const ps_game_t *game)
{
    ps_gba_status status = {0};
    ps_game_status_get(game, &status);
    int32_t player_x = -1;
    int32_t player_y = -1;
    ps_game_first_player_position(game, &player_x, &player_y);
    const uint16_t cartridge = ps_game_cartridge_index(game);
    const char *cartridge_id = ps_game_cartridge_id(cartridge);
    ps_cartridge_progress_t progress = {0};
    (void)ps_game_cartridge_progress(cartridge, &progress);
    printf("state moves=%lu won=%d hash=%08lx mode=%s text_confirm=%s win_pause=%d cartridge=%u cartridges=%u game_id=%s level=%u width=%u height=%u player_x=%ld player_y=%ld pending_again=%d again_ms=%lu realtime_ms=%lu repeat_ms=%lu has_save=%d saved_level=%u best_level=%u completion_percent=%u completed=%d continue_selected=%d\n",
        (unsigned long)game->moves,
        game->won ? 1 : 0,
        (unsigned long)ps_game_hash(game),
        ps_game_mode_name(game),
        ps_game_text_transition_name(game),
        ps_game_win_pause_active(game) ? 1 : 0,
        (unsigned int)cartridge,
        (unsigned int)ps_game_cartridge_count(),
        cartridge_id == NULL ? "none" : cartridge_id,
        (unsigned int)status.current_level,
        (unsigned int)status.width,
        (unsigned int)status.height,
        (long)player_x,
        (long)player_y,
        status.pending_again ? 1 : 0,
        (unsigned long)game->again_interval_ms,
        (unsigned long)game->realtime_interval_ms,
        (unsigned long)game->key_repeat_interval_ms,
        progress.has_save ? 1 : 0,
        (unsigned int)progress.saved_level,
        (unsigned int)progress.best_level,
        (unsigned int)progress.completion_percent,
        progress.completed ? 1 : 0,
        game->continue_selected ? 1 : 0);
}

static void print_games(void)
{
    const uint16_t count = ps_game_cartridge_count();
    printf("games count=%u\n", (unsigned int)count);
    for (uint16_t index = 0; index < count; ++index) {
        ps_cartridge_progress_t progress = {0};
        (void)ps_game_cartridge_progress(index, &progress);
        printf("game index=%u id=%s title=\"%s\" author=\"%s\" has_save=%d saved_level=%u best_level=%u completion_percent=%u completed=%d\n",
            (unsigned int)index,
            ps_game_cartridge_id(index),
            ps_game_cartridge_title(index),
            ps_game_cartridge_author(index),
            progress.has_save ? 1 : 0,
            (unsigned int)progress.saved_level,
            (unsigned int)progress.best_level,
            (unsigned int)progress.completion_percent,
            progress.completed ? 1 : 0);
    }
}

void ps_serial_poll_automatic(ps_game_t *game)
{
    ps_gba_status before = {0};
    ps_game_status_get(game, &before);
    const char *kind = game->browser_active
        ? "browser" : ps_game_win_pause_active(game)
        ? "win" : (before.pending_again ? "again" : "realtime");
    ps_profile_sample_t profile;
    ps_profile_begin(&profile);
    ps_move_result_t result;
    if (!ps_game_poll_automatic(game, &result)) return;
    ps_profile_mark_update_done(&profile);
    if (result.moved || result.won || result.transitioned || result.restarted) {
        ps_render_after_move(game);
    }
    ps_profile_mark_render_done(&profile);
    int32_t player_x = -1;
    int32_t player_y = -1;
    ps_game_first_player_position(game, &player_x, &player_y);
    printf("tick kind=%s changed=%d won=%d transitioned=%d hash=%08lx player_x=%ld player_y=%ld update_us=%lld render_us=%lld\n",
        kind,
        result.moved ? 1 : 0,
        result.won ? 1 : 0,
        result.transitioned ? 1 : 0,
        (unsigned long)result.hash,
        (long)player_x,
        (long)player_y,
        (long long)profile.update_us,
        (long long)profile.render_us);
}

void ps_serial_run_move(ps_game_t *game, ps_dir_t direction, const char *direction_name)
{
    ps_profile_sample_t profile;
    ps_profile_begin(&profile);
    ps_move_result_t result = ps_game_move(game, direction);
    ps_profile_mark_update_done(&profile);
    ps_render_after_move(game);
    ps_profile_mark_render_done(&profile);
    printf("move dir=%s moved=%d moves=%lu won=%d hash=%08lx update_us=%lld render_us=%lld\n",
        direction_name,
        result.moved ? 1 : 0,
        (unsigned long)result.moves,
        result.won ? 1 : 0,
        (unsigned long)result.hash,
        (long long)profile.update_us,
        (long long)profile.render_us);
}

void ps_serial_run_action(ps_game_t *game)
{
    ps_profile_sample_t profile;
    ps_profile_begin(&profile);
    ps_move_result_t result = ps_game_step(game, PS_INPUT_ACTION);
    ps_profile_mark_update_done(&profile);
    ps_render_after_move(game);
    ps_profile_mark_render_done(&profile);
    printf("action changed=%d moves=%lu won=%d hash=%08lx mode=%s text_confirm=%s update_us=%lld render_us=%lld\n",
        result.moved ? 1 : 0,
        (unsigned long)result.moves,
        result.won ? 1 : 0,
        (unsigned long)result.hash,
        ps_game_mode_name(game),
        ps_game_text_transition_name(game),
        (long long)profile.update_us,
        (long long)profile.render_us);
}

void ps_serial_undo(ps_game_t *game)
{
    const bool changed = ps_game_undo(game);
    if (changed) ps_render_after_move(game);
    printf("undo changed=%d ", changed ? 1 : 0);
    ps_serial_print_state(game);
}

void ps_serial_restart(ps_game_t *game)
{
    const bool changed = ps_game_restart(game);
    if (changed) ps_render_after_move(game);
    ps_serial_print_state(game);
}

void ps_serial_open_browser(ps_game_t *game)
{
    const bool changed = ps_game_open_browser(game);
    if (changed) ps_render_draw_full(game);
    printf("browser changed=%d selected=%u count=%u\n",
        changed ? 1 : 0,
        (unsigned int)ps_game_cartridge_index(game),
        (unsigned int)ps_game_cartridge_count());
}

static void process_command(ps_game_t *game)
{
    command_line[command_length] = '\0';

    if (strcmp(command_line, "ping") == 0) {
        printf("ok pong\n");
    } else if (strcmp(command_line, "state") == 0) {
        ps_serial_print_state(game);
    } else if (strcmp(command_line, "games") == 0) {
        print_games();
    } else if (strcmp(command_line, "browser") == 0) {
        ps_serial_open_browser(game);
    } else if (strncmp(command_line, "select ", 7) == 0) {
        unsigned int index = 0;
        const bool selected = sscanf(command_line + 7, "%u", &index) == 1
            && index < ps_game_cartridge_count()
            && ps_game_select_cartridge(game, (uint16_t)index);
        if (selected) ps_render_draw_full(game);
        printf("select changed=%d selected=%u\n", selected ? 1 : 0,
            (unsigned int)ps_game_cartridge_index(game));
    } else if (strcmp(command_line, "restart") == 0) {
        ps_serial_restart(game);
    } else if (strcmp(command_line, "action") == 0) {
        ps_serial_run_action(game);
    } else if (strcmp(command_line, "undo") == 0) {
        ps_serial_undo(game);
    } else if (strcmp(command_line, "erase save") == 0) {
        const bool cleared = ps_game_clear_save(game);
        ps_render_draw_full(game);
        printf("save cleared=%d\n", cleared ? 1 : 0);
    } else if (strcmp(command_line, "erase progress") == 0) {
        const ps_gba_game_view *view = ps_game_selected_view(game);
        const bool cleared = view != NULL
            && ps_persistence_clear_progress(view->source_hash);
        printf("progress cleared=%d scope=game reboot_required=1\n", cleared ? 1 : 0);
    } else if (strcmp(command_line, "reboot") == 0) {
        printf("ok rebooting\n");
        fflush(stdout);
        vTaskDelay(pdMS_TO_TICKS(50));
        esp_restart();
    } else if (strcmp(command_line, "move up") == 0) {
        ps_serial_run_move(game, PS_DIR_UP, "up");
    } else if (strcmp(command_line, "move down") == 0) {
        ps_serial_run_move(game, PS_DIR_DOWN, "down");
    } else if (strcmp(command_line, "move left") == 0) {
        ps_serial_run_move(game, PS_DIR_LEFT, "left");
    } else if (strcmp(command_line, "move right") == 0) {
        ps_serial_run_move(game, PS_DIR_RIGHT, "right");
    } else if (strcmp(command_line, "profile") == 0) {
        ps_profile_print_memory();
    } else if (strncmp(command_line, "bench ", 6) == 0) {
        unsigned int index;
        ps_benchmark_t sample;
        if (sscanf(command_line + 6, "%u", &index) == 1 && index < ps_game_cartridge_count()
            && ps_game_benchmark(game, (uint16_t)index, &sample)) {
            printf("bench index=%u game_id=%s level=%u steps=%u trace=%08lx total_us=%lu max_us=%lu\n",
                index, ps_game_cartridge_id(index), sample.level, sample.steps,
                (unsigned long)sample.trace, (unsigned long)sample.total_us, (unsigned long)sample.max_us);
        } else {
            printf("bench error=need_browser_and_valid_game\n");
        }
    } else if (strcmp(command_line, "render") == 0) {
        ps_render_print_status();
    } else if (strcmp(command_line, "screen") == 0) {
        ps_render_print_text_screen(game);
    } else if (strcmp(command_line, "art") == 0) {
        ps_render_print_browser_art(game);
    } else if (strcmp(command_line, "input") == 0) {
        ps_input_print_status();
    } else if (strcmp(command_line, "audio") == 0) {
        ps_audio_print_status();
    } else if (strncmp(command_line, "sound ", 6) == 0) {
        unsigned seed;
        char extra;
        if (sscanf(command_line + 6, "%u%c", &seed, &extra) == 1 && seed <= INT32_MAX) {
            ps_audio_play((int32_t)seed);
            printf("sound seed=%u\n", seed);
        } else {
            printf("err code=invalid_seed\n");
        }
    } else if (strncmp(command_line, "volume ", 7) == 0) {
        unsigned value;
        char extra;
        if (sscanf(command_line + 7, "%3u%c", &value, &extra) == 1 && value <= 100) {
            ps_audio_set_volume(value);
            ps_audio_print_status();
        } else {
            printf("err code=invalid_volume\n");
        }
    } else if (strcmp(command_line, "ambient") == 0) {
        ps_ambient_led_print_status(game);
    } else if (command_length > 0) {
        printf("err code=unknown_command message=%s\n", command_line);
    }
}

void ps_serial_init(void)
{
    usb_serial_jtag_driver_config_t usb_config = USB_SERIAL_JTAG_DRIVER_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(usb_serial_jtag_driver_install(&usb_config));
    usb_serial_jtag_vfs_use_driver();
    usb_serial_jtag_vfs_set_rx_line_endings(ESP_LINE_ENDINGS_LF);
    usb_serial_jtag_vfs_set_tx_line_endings(ESP_LINE_ENDINGS_LF);

    setvbuf(stdin, NULL, _IONBF, 0);
    setvbuf(stdout, NULL, _IONBF, 0);
    const int flags = fcntl(STDIN_FILENO, F_GETFL, 0);
    if (flags >= 0) {
        fcntl(STDIN_FILENO, F_SETFL, flags | O_NONBLOCK);
    }
}

void ps_serial_poll(ps_game_t *game)
{
    char incoming[32];
    const ssize_t bytes_read = read(STDIN_FILENO, incoming, sizeof(incoming));
    if (bytes_read <= 0) {
        return;
    }

    for (ssize_t index = 0; index < bytes_read; ++index) {
        const unsigned char character = (unsigned char)incoming[index];
        if (character == '\n') {
            process_command(game);
            command_length = 0;
        } else if (character == '\r') {
            continue;
        } else if (((character >= 'a' && character <= 'z')
            || (character >= '0' && character <= '9') || character == ' ')
            && command_length < sizeof(command_line) - 1) {
            command_line[command_length++] = (char)character;
        }
    }
}
