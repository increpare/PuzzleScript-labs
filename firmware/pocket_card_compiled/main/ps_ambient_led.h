#pragma once

#include "esp_err.h"
#include "ps_runtime.h"

#ifdef __cplusplus
extern "C" {
#endif

esp_err_t ps_ambient_led_init(void);
esp_err_t ps_ambient_led_sync(const ps_game_t *game);
void ps_ambient_led_print_status(const ps_game_t *game);

#ifdef __cplusplus
}
#endif
