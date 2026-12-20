#pragma once

#include "ps_runtime.h"

void ps_serial_init(void);
void ps_serial_poll(ps_game_t *game);
void ps_serial_poll_automatic(ps_game_t *game);
void ps_serial_print_state(const ps_game_t *game);
void ps_serial_run_move(ps_game_t *game, ps_dir_t direction, const char *direction_name);
void ps_serial_run_action(ps_game_t *game);
void ps_serial_undo(ps_game_t *game);
void ps_serial_restart(ps_game_t *game);
void ps_serial_open_browser(ps_game_t *game);
