#pragma once

#include <stdbool.h>

#include "ps_runtime.h"

typedef enum {
    PS_INPUT_NONE,
    PS_INPUT_MOVE_UP,
    PS_INPUT_MOVE_DOWN,
    PS_INPUT_MOVE_LEFT,
    PS_INPUT_MOVE_RIGHT,
    PS_INPUT_GAME_ACTION,
    PS_INPUT_UNDO,
    PS_INPUT_RESTART,
    PS_INPUT_GAMES,
} ps_input_action_t;

void ps_input_init(void);
bool ps_input_poll(const ps_game_t *game, ps_input_action_t *action);
void ps_input_print_status(void);
const char *ps_input_action_name(ps_input_action_t action);
