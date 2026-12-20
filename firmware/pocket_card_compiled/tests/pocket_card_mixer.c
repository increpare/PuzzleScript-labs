#include "ps_mixer.h"

#include <assert.h>
#include <stdio.h>
#include <string.h>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

static void check_frames(const int16_t *out, size_t frames, int16_t expected)
{
    for (size_t i = 0; i < frames * 2; ++i) assert(out[i] == expected);
}

int main(void)
{
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
#endif
    uint8_t bank[1024];
    const size_t bytes = fread(bank, 1, sizeof(bank), stdin);
    ps_mixer_t m;
    int16_t out[300];
    assert(bytes > 64 && bytes < sizeof(bank));
    assert(!ps_mixer_init(&m, bank, 15));
    assert(!ps_mixer_init(&m, bank, bytes - 1));
    assert(!ps_mixer_play(&m, 5));
    // Corrupt magic, rate, count, sort order, offset and length in turn.
    const uint8_t bad[] = {0, 4, 11, 12, 19, 20, 27};
    for (size_t i = 0; i < sizeof(bad); ++i) {
        bank[bad[i]] ^= 0xff;
        assert(!ps_mixer_init(&m, bank, bytes));
        bank[bad[i]] ^= 0xff;
    }
    bank[8] = 0;
    assert(ps_mixer_init(&m, bank, 16));
    assert(!ps_mixer_active(&m) && !ps_mixer_play(&m, 5));
    bank[8] = 5;
    assert(ps_mixer_init(&m, bank, bytes) && m.sample_count == 5);

    // The encoder switches from raw to predicted samples, then to third
    // differences in a short last block. Split each block across calls.
    assert(ps_mixer_play(&m, 15));
    for (int i = 0; i < 152; ++i) {
        int value = i < 64 && !(i & 1) ? -30000 : 30000;
        if (i >= 128) value -= (i - 128) * (i - 128);
        ps_mixer_render(&m, out, 1, 100);
        check_frames(out, 1, value);
    }
    assert(!ps_mixer_active(&m));

    // Apply gain before saturating. Negative full scale has magnitude 32768.
    assert(ps_mixer_play(&m, -2) && ps_mixer_play(&m, -2));
    assert(ps_mixer_render(&m, out, 1, 25) == 16383);
    check_frames(out, 1, 16383);
    assert(ps_mixer_render(&m, out, 4, 100) == 32768);
    check_frames(out, 1, INT16_MIN);
    check_frames(out + 2, 3, 0);
    assert(!ps_mixer_active(&m));
    assert(ps_mixer_play(&m, -2) && ps_mixer_play(&m, -2));
    assert(ps_mixer_render(&m, out, 1, 200) == 32767);
    check_frames(out, 1, INT16_MAX);
    ps_mixer_stop(&m);

    // Stagger the voices, crossing both internal and caller block boundaries.
    assert(ps_mixer_play(&m, 12));
    assert(ps_mixer_render(&m, out, 65, 0) == 0);
    check_frames(out, 65, 0);
    assert(ps_mixer_play(&m, 9));
    assert(ps_mixer_render(&m, out, 140, 50) == 250);
    check_frames(out, 65, 250);
    check_frames(out + 130, 65, -250);
    check_frames(out + 260, 10, 0);
    assert(!ps_mixer_active(&m));

    // A missing seed leaves existing voices alone. A ninth steals the oldest.
    assert(ps_mixer_play(&m, 9));
    for (int i = 1; i < PS_MIXER_VOICES; ++i) assert(ps_mixer_play(&m, 5));
    assert(!ps_mixer_play(&m, 6));
    assert(ps_mixer_render(&m, out, 1, 100) == 6500);
    assert(ps_mixer_play(&m, 5));
    assert(ps_mixer_render(&m, out, 1, 100) == 8000);
    ps_mixer_stop(&m);
    memset(out, 1, sizeof(out));
    assert(ps_mixer_render(&m, out, 150, 100) == 0);
    check_frames(out, 150, 0);

    // Reject malformed blocks without silencing another voice. The first
    // stream is 3 PCM samples plus a tag and one byte of alignment padding.
    const size_t start = 16 + 5 * 12;
    assert(bank[start] == 255);
    bank[24] = 8; // Truncated raw must not spill into the next stream.
    assert(ps_mixer_init(&m, bank, bytes) && ps_mixer_play(&m, -2));
    ps_mixer_render(&m, out, 8, 100);
    check_frames(out + 6, 5, 0);
    assert(!ps_mixer_active(&m));
    bank[24] = 3;
    const uint8_t corrupt[][7] = {
        {0x60},        // invalid predictor order
        {0},           // unterminated unary code
        {0x0f, 0x04},  // residual above signed 16-bit range
    };
    for (size_t i = 0; i < sizeof(corrupt) / sizeof(*corrupt); ++i) {
        memcpy(bank + start, corrupt[i], sizeof(*corrupt));
        assert(ps_mixer_init(&m, bank, bytes));
        assert(ps_mixer_play(&m, -2) && ps_mixer_play(&m, 5));
        assert(ps_mixer_render(&m, out, 1, 100) == 1000);
        assert(m.voice_count == 1);
        ps_mixer_render(&m, out, 129, 100);
        check_frames(out, 129, 1000);
        assert(!ps_mixer_active(&m));
    }
    return 0;
}
