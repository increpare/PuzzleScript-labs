#pragma once

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

bool ps_audio_init(void);
void ps_audio_play(int32_t seed);
void ps_audio_stop(void);
void ps_audio_set_volume(int volume);
int ps_audio_volume(void);
void ps_audio_print_status(void);

#ifdef __cplusplus
}
#endif
