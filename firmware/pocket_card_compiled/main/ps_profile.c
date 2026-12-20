#include "ps_profile.h"

#include <stdio.h>

#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

void ps_profile_begin(ps_profile_sample_t *sample)
{
    sample->start_us = esp_timer_get_time();
    sample->update_us = 0;
    sample->render_us = 0;
}

void ps_profile_mark_update_done(ps_profile_sample_t *sample)
{
    sample->update_us = esp_timer_get_time() - sample->start_us;
}

void ps_profile_mark_render_done(ps_profile_sample_t *sample)
{
    sample->render_us = esp_timer_get_time() - sample->start_us - sample->update_us;
}

void ps_profile_print_memory(void)
{
    printf("profile heap_free=%lu heap_min=%lu psram_free=%lu stack_main=%u\n",
        (unsigned long)heap_caps_get_free_size(MALLOC_CAP_DEFAULT),
        (unsigned long)heap_caps_get_minimum_free_size(MALLOC_CAP_DEFAULT),
        (unsigned long)heap_caps_get_free_size(MALLOC_CAP_SPIRAM),
        (unsigned int)uxTaskGetStackHighWaterMark(NULL));
}
