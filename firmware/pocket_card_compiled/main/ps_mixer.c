#include "ps_mixer.h"

#include <string.h>

// See tools/pocket_card_audio.py. Decode explicitly to avoid relying on the
// alignment or effective type of the embedded byte array.
enum { HEADER_BYTES = 16, ENTRY_BYTES = 12, BLOCK = 64, RAW = 255 };

static uint32_t read_u32(const uint8_t *p)
{
    return (uint32_t)p[0] | (uint32_t)p[1] << 8 |
        (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24;
}

bool ps_mixer_init(ps_mixer_t *m, const uint8_t *bank, size_t bytes)
{
    *m = (ps_mixer_t){0};
    if (!bank || bytes < HEADER_BYTES || bytes % 4 || memcmp(bank, "PPR1", 4) != 0 ||
        read_u32(bank + 4) != PS_MIXER_SAMPLE_RATE || read_u32(bank + 12) != BLOCK) return false;

    const size_t count = read_u32(bank + 8);
    if (count > (bytes - HEADER_BYTES) / ENTRY_BYTES) return false;
    const size_t payload = HEADER_BYTES + count * ENTRY_BYTES;
    int32_t previous = 0;
    size_t previous_offset = 0;
    bool ordered = true;
    for (size_t i = 0; i < count; ++i) {
        const uint8_t *entry = bank + HEADER_BYTES + i * ENTRY_BYTES;
        const int32_t seed = (int32_t)read_u32(entry);
        const size_t offset = read_u32(entry + 4);
        const size_t samples = read_u32(entry + 8);
        // Even all-zero PCM needs one bit per sample and one header per block.
        const size_t tail = samples % BLOCK;
        const size_t minimum = samples / BLOCK * (1 + BLOCK / 8) + (tail ? 1 + (tail + 7) / 8 : 0);
        if ((i && seed <= previous) || offset % 4 || offset < payload || offset > bytes ||
            !samples || minimum > bytes - offset) return false;
        if (offset <= previous_offset) ordered = false;
        previous_offset = offset;
        previous = seed;
    }
    m->bank = bank;
    m->end = bank + bytes;
    m->ordered = ordered;
    m->sample_count = count;
    return true;
}

static const uint8_t *effect_end(const ps_mixer_t *m, const uint8_t *entry)
{
    const uint8_t *index = m->bank + HEADER_BYTES;
    const uint8_t *last = index + m->sample_count * ENTRY_BYTES;
    if (m->ordered) {
        return entry + ENTRY_BYTES == last ? m->end : m->bank + read_u32(entry + ENTRY_BYTES + 4);
    }
    // Deduplicated effects can point back to an earlier stream.
    const uint32_t start = read_u32(entry + 4);
    const uint8_t *end = m->end;
    for (const uint8_t *p = index; p < last; p += ENTRY_BYTES) {
        const uint32_t offset = read_u32(p + 4);
        if (offset > start && m->bank + offset < end) end = m->bank + offset;
    }
    return end;
}

bool ps_mixer_play(ps_mixer_t *m, int32_t seed)
{
    size_t lo = 0, hi = m->sample_count;
    while (lo < hi) {
        const size_t mid = lo + (hi - lo) / 2;
        const uint8_t *entry = m->bank + HEADER_BYTES + mid * ENTRY_BYTES;
        const int32_t key = (int32_t)read_u32(entry);
        if (key < seed) {
            lo = mid + 1;
        } else if (key > seed) {
            hi = mid;
        } else {
            // Keep active voices in launch order and steal the oldest on overflow.
            if (m->voice_count == PS_MIXER_VOICES) {
                --m->voice_count;
                memmove(m->voices, m->voices + 1, m->voice_count * sizeof(ps_voice_t));
            }
            m->voices[m->voice_count++] = (ps_voice_t){
                .next = m->bank + read_u32(entry + 4),
                .end = effect_end(m, entry),
                .remaining = read_u32(entry + 8),
            };
            return true;
        }
    }
    return false;
}

void ps_mixer_stop(ps_mixer_t *m)
{
    m->voice_count = 0;
}

bool ps_mixer_active(const ps_mixer_t *m)
{
    return m->voice_count != 0;
}

static inline unsigned trailing_zeros(unsigned byte)
{
#if defined(__GNUC__) || defined(__clang__)
    return __builtin_ctz(byte);
#else
    static const uint8_t zeros[16] = {4, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0};
    return (byte & 15) ? zeros[byte & 15] : 4 + zeros[byte >> 4];
#endif
}

// Decode directly into the accumulator. Caller blocks can split a Rice code
// stream anywhere between samples. Only the unused bits of one byte survive.
static bool mix_voice(ps_voice_t *v, int32_t *mix, size_t frames)
{
    const uint8_t *p = v->next;
    while (frames && v->remaining) {
        if (!v->block_left) {
            if (p == v->end) return false;
            v->meta = *p++;
            if (v->meta != RAW && (v->meta >> 4) > 5) return false;
            v->block_left = v->remaining < BLOCK ? v->remaining : BLOCK;
            // The encoder falls back to raw if Rice would take more bytes.
            // This also bounds the unary run length on malformed input.
            const size_t max_bytes = 2 * v->block_left;
            v->block_end = (size_t)(v->end - p) < max_bytes ? v->end : p + max_bytes;
            v->valid = v->bits = 0;
        }
        const size_t n = frames < v->block_left ? frames : v->block_left;
        const unsigned order = v->meta >> 4, k = v->meta & 15;
        const uint32_t mask = (1u << k) - 1;
        uint32_t bits = v->bits;
        unsigned valid = v->valid;
        int32_t *d = v->history;
        for (size_t j = 0; j < n; ++j) {
            int32_t sample;
            if (v->meta == RAW) {
                if (v->block_end - p < 2) return false;
                sample = (int16_t)(p[0] | (uint16_t)p[1] << 8);
                p += 2;
            } else {
                unsigned q = 0;
                while (!bits) {
                    if (p == v->block_end) return false;
                    q += valid;
                    bits = *p++;
                    valid = 8;
                }
                // bits is nonzero and holds at most eight bits.
                const unsigned zeros = trailing_zeros(bits);
                q += zeros;
                bits >>= zeros + 1;
                valid -= zeros + 1;
                while (valid < k) {
                    if (p == v->block_end) return false;
                    bits |= (uint32_t)*p++ << valid;
                    valid += 8;
                }
                const uint32_t u = (q << k) | (bits & mask);
                bits >>= k;
                valid -= k;
                sample = (int32_t)(u >> 1) ^ -(int32_t)(u & 1);
                for (unsigned r = 0; r < order; ++r) sample += d[r];
                if (sample < INT16_MIN || sample > INT16_MAX) return false;
            }
            *mix++ += sample;
            // Keep the five successive differences even across raw blocks.
            for (unsigned r = 0; r < 5; ++r) {
                const int32_t previous = d[r];
                d[r] = sample;
                sample -= previous;
            }
        }
        v->bits = bits;
        v->valid = valid;
        v->block_left -= n;
        v->remaining -= n;
        frames -= n;
    }
    v->next = p;
    return v->remaining != 0;
}

uint16_t ps_mixer_render(ps_mixer_t *m, int16_t *stereo, size_t frames, unsigned volume)
{
    const int32_t gain = volume > 100 ? 100 : (int32_t)volume;
    uint16_t peak = 0;
    while (frames && m->voice_count) {
        // Mix in short contiguous runs so flash is read sequentially per voice.
        int32_t mix[BLOCK] = {0};
        const size_t count = frames < BLOCK ? frames : BLOCK;
        unsigned active = 0;
        for (unsigned i = 0; i < m->voice_count; ++i) {
            if (mix_voice(&m->voices[i], mix, count)) {
                if (active != i) m->voices[active] = m->voices[i];
                ++active;
            }
        }
        m->voice_count = active;
        for (size_t j = 0; j < count; ++j) {
            // Eight full-scale voices times 100 still fit in a signed 32-bit sum.
            int32_t sample = mix[j] * gain / 100;
            if (sample < INT16_MIN) sample = INT16_MIN;
            if (sample > INT16_MAX) sample = INT16_MAX;
            const int32_t magnitude = sample < 0 ? -sample : sample;
            if (magnitude > peak) peak = (uint16_t)magnitude;
            *stereo++ = (int16_t)sample;
            *stereo++ = (int16_t)sample;
        }
        frames -= count;
    }
    if (frames) memset(stereo, 0, frames * 2 * sizeof(*stereo));
    return peak;
}
