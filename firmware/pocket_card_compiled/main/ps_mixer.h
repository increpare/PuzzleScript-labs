#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

enum { PS_MIXER_SAMPLE_RATE = 16000, PS_MIXER_VOICES = 8 };

typedef struct {
    const uint8_t *next;
    const uint8_t *end;
    const uint8_t *block_end;
    int32_t history[5];
    uint32_t remaining;
    uint8_t block_left, meta, bits, valid;
} ps_voice_t;

typedef struct {
    const uint8_t *bank;
    const uint8_t *end;
    uint32_t sample_count;
    unsigned voice_count;
    bool ordered;
    ps_voice_t voices[PS_MIXER_VOICES];
} ps_mixer_t;

// One task owns the mixer. The caller keeps the immutable PPR1 bank alive.
bool ps_mixer_init(ps_mixer_t *m, const uint8_t *bank, size_t bytes);
bool ps_mixer_play(ps_mixer_t *m, int32_t seed);
void ps_mixer_stop(ps_mixer_t *m);
bool ps_mixer_active(const ps_mixer_t *m);

// Write interleaved dual mono, including trailing silence. Volume is 0..100.
// Returns the peak absolute PCM magnitude (0..32768) in this block.
uint16_t ps_mixer_render(ps_mixer_t *m, int16_t *stereo, size_t frames, unsigned volume);

#ifdef __cplusplus
}
#endif
