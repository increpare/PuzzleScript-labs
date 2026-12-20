#pragma once

#include <stdint.h>

typedef struct {
    int64_t start_us;
    int64_t update_us;
    int64_t render_us;
} ps_profile_sample_t;

void ps_profile_begin(ps_profile_sample_t *sample);
void ps_profile_mark_update_done(ps_profile_sample_t *sample);
void ps_profile_mark_render_done(ps_profile_sample_t *sample);
void ps_profile_print_memory(void);
