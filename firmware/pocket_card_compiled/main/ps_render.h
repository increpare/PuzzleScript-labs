#pragma once

#include "ps_runtime.h"

void ps_render_init(void);
void ps_render_draw_full(const ps_game_t *game);
void ps_render_after_move(const ps_game_t *game);
void ps_render_print_status(void);
void ps_render_print_text_screen(const ps_game_t *game);
void ps_render_print_browser_art(const ps_game_t *game);
