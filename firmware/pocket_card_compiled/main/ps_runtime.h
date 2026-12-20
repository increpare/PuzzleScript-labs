#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "puzzlescript/gba.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
    PS_DIR_UP,
    PS_DIR_DOWN,
    PS_DIR_LEFT,
    PS_DIR_RIGHT,
} ps_dir_t;

typedef enum {
    PS_TEXT_TRANSITION_NONE,
    PS_TEXT_TRANSITION_TITLE,
    PS_TEXT_TRANSITION_MESSAGE,
} ps_text_transition_t;

typedef struct {
    ps_gba_session *session;
    ps_gba_game_view session_view;
    ps_gba_turn_kernel source_turn_kernel;
    void *arena;
    size_t arena_size;
    uint32_t moves;
    uint32_t again_interval_ms;
    uint32_t realtime_interval_ms;
    uint32_t key_repeat_interval_ms;
    uint16_t saved_level;
    uint16_t best_level;
    uint16_t cartridge_index;
    int64_t last_again_us;
    int64_t last_realtime_us;
    int64_t text_transition_started_us;
    int64_t win_pause_started_us;
    int64_t browser_selection_started_us;
    bool won;
    bool initialized;
    bool norepeat_action;
    bool has_save;
    bool completed;
    bool continue_selected;
    bool browser_active;
    bool deferred_kernel_win;
    bool win_pause_active;
    bool win_advance_requested;
    ps_text_transition_t text_transition;
    uint8_t text_transition_frame;
    uint16_t browser_animation_frame;
} ps_game_t;

typedef struct {
    uint16_t saved_level;
    uint16_t best_level;
    uint8_t completion_percent;
    bool has_save;
    bool completed;
} ps_cartridge_progress_t;

typedef struct {
    bool moved;
    bool won;
    bool transitioned;
    bool restarted;
    uint32_t moves;
    uint32_t hash;
} ps_move_result_t;

typedef struct {
    uint32_t trace;
    uint32_t total_us;
    uint32_t max_us;
    uint16_t level;
    uint16_t steps;
} ps_benchmark_t;

bool ps_game_benchmark(ps_game_t *game, uint16_t index, ps_benchmark_t *out);
bool ps_game_init(ps_game_t *game);
void ps_game_destroy(ps_game_t *game);
ps_move_result_t ps_game_move(ps_game_t *game, ps_dir_t dir);
ps_move_result_t ps_game_step(ps_game_t *game, ps_input input);
bool ps_game_poll_automatic(ps_game_t *game, ps_move_result_t *result);
bool ps_game_undo(ps_game_t *game);
bool ps_game_restart(ps_game_t *game);
bool ps_game_clear_save(ps_game_t *game);
bool ps_game_open_browser(ps_game_t *game);
bool ps_game_select_cartridge(ps_game_t *game, uint16_t index);
uint16_t ps_game_cartridge_count(void);
uint16_t ps_game_cartridge_index(const ps_game_t *game);
const char *ps_game_cartridge_id(uint16_t index);
const char *ps_game_cartridge_title(uint16_t index);
const char *ps_game_cartridge_author(uint16_t index);
bool ps_game_cartridge_has_save(uint16_t index, uint16_t *level_index);
bool ps_game_cartridge_progress(uint16_t index, ps_cartridge_progress_t *progress);
const ps_gba_game_view *ps_game_cartridge_view(uint16_t index);
const ps_gba_object *ps_game_cartridge_background_object(uint16_t index);
const ps_gba_game_view *ps_game_selected_view(const ps_game_t *game);
uint32_t ps_game_hash(const ps_game_t *game);
bool ps_game_status_get(const ps_game_t *game, ps_gba_status *status);
const ps_gba_game_view *ps_game_view(const ps_game_t *game);
bool ps_game_cell_has_object(const ps_game_t *game, int32_t x, int32_t y, int32_t object_id);
bool ps_game_first_player_position(const ps_game_t *game, int32_t *x, int32_t *y);
const char *ps_game_cartridge_metadata(const ps_game_t *game, const char *key);
const char *ps_game_mode_name(const ps_game_t *game);
const char *ps_game_text_transition_name(const ps_game_t *game);
bool ps_game_win_pause_active(const ps_game_t *game);

#ifdef __cplusplus
}
#endif
