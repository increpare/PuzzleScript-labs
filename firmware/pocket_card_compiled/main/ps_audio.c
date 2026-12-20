#include "ps_audio.h"

#include <stdatomic.h>
#include <stdio.h>

#include "driver/i2s_std.h"
#include "esp_codec_dev_defaults.h"
#include "esp_rom_crc.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "pocket_card_board.h"
#include "ps_mixer.h"

extern const uint8_t bank_start[] asm("_binary_pocket_audio_bin_start");
extern const uint8_t bank_end[] asm("_binary_pocket_audio_bin_end");

enum { BLOCK_FRAMES = 64, QUEUE_SIZE = 64 };
typedef struct {
    int32_t seed;
    bool stop;
} audio_command_t;

static ps_mixer_t mixer;
static QueueHandle_t commands;
static i2s_chan_handle_t tx;
static atomic_int volume = 35, last_seed;
static atomic_uint played, missing, active, peak, errors, sent, crc;
static atomic_uint max_mix_us, max_voices;
static unsigned dropped;

// Inspect completed DMA buffers before auto-clear. Skip idle silence so the
// cumulative stereo CRC can be checked against exported WAVs over USB.
static bool IRAM_ATTR on_sent(i2s_chan_handle_t channel, i2s_event_data_t *event, void *ctx)
{
    const uint32_t *frames = event->dma_buf;
    for (size_t i = 0; i < event->size / sizeof(*frames); ++i) {
        if (frames[i]) {
            crc = esp_rom_crc32_le(crc, event->dma_buf, event->size);
            sent = sent + 1;
            break;
        }
    }
    return false;
}

static void audio_worker(void *arg)
{
    int16_t pcm[BLOCK_FRAMES * 2];
    for (;;) {
        // Sleep between effects. Only this task can block on I2S or touch
        // the mixer. DMA auto-clear keeps sending zeroes while idle.
        audio_command_t cmd;
        TickType_t wait = ps_mixer_active(&mixer) ? 0 : portMAX_DELAY;
        while (xQueueReceive(commands, &cmd, wait) == pdTRUE) {
            wait = 0;
            if (cmd.stop) {
                ps_mixer_stop(&mixer);
            } else if (ps_mixer_play(&mixer, cmd.seed)) {
                last_seed = cmd.seed;
                ++played;
            } else {
                ++missing;
            }
        }
        if (!ps_mixer_active(&mixer)) {
            active = 0;
            continue;
        }
        active = mixer.voice_count;
        if (mixer.voice_count > max_voices) max_voices = mixer.voice_count;
        const int64_t start = esp_timer_get_time();
        const unsigned block_peak = ps_mixer_render(&mixer, pcm, BLOCK_FRAMES, volume);
        const unsigned elapsed = (unsigned)(esp_timer_get_time() - start);
        if (elapsed > max_mix_us) max_mix_us = elapsed;
        size_t bytes = 0;
        if (i2s_channel_write(tx, pcm, sizeof(pcm), &bytes, 100) != ESP_OK || bytes != sizeof(pcm)) {
            ++errors;
            ps_mixer_stop(&mixer);
        } else if (block_peak > peak) {
            peak = block_peak;
        }
        active = mixer.voice_count;
    }
}

static bool start_i2s(void)
{
    i2s_chan_config_t channel = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
    channel.dma_desc_num = 3;
    channel.dma_frame_num = BLOCK_FRAMES;
    channel.auto_clear_after_cb = true;
    const i2s_std_config_t format = {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(PS_MIXER_SAMPLE_RATE),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO),
        .gpio_cfg = {
            .mclk = PC_AUDIO_MCLK_GPIO, .bclk = PC_AUDIO_BCLK_GPIO,
            .ws = PC_AUDIO_WS_GPIO, .dout = PC_AUDIO_DOUT_GPIO, .din = I2S_GPIO_UNUSED,
        },
    };
    const i2s_event_callbacks_t callbacks = { .on_sent = on_sent };
    return i2s_new_channel(&channel, &tx, NULL) == ESP_OK
        && i2s_channel_init_std_mode(tx, &format) == ESP_OK
        && i2s_channel_register_event_callback(tx, &callbacks, NULL) == ESP_OK
        && i2s_channel_enable(tx) == ESP_OK;
}

bool ps_audio_init(void)
{
    // Keep the active-low amplifier off until the DAC has clocks and gain.
    const int shutdown = PC_AUDIO_AMP_SHUTDOWN_GPIO;
    gpio_set_level(shutdown, 1);
    if (gpio_set_direction(shutdown, GPIO_MODE_OUTPUT) != ESP_OK) return false;
    if (!ps_mixer_init(&mixer, bank_start, bank_end - bank_start) || !mixer.sample_count) return false;
    i2c_master_bus_handle_t bus;
    if (i2c_master_get_bus_handle(PC_INPUT_I2C_PORT, &bus) != ESP_OK
        || i2c_master_probe(bus, ES8311_CODEC_DEFAULT_ADDR >> 1, 100) != ESP_OK) return false;

    const audio_codec_ctrl_if_t *ctrl = NULL;
    const audio_codec_if_t *codec = NULL;
    if (!start_i2s()) goto fail;
    audio_codec_i2c_cfg_t i2c = {
        .port = PC_INPUT_I2C_PORT, .addr = ES8311_CODEC_DEFAULT_ADDR, .bus_handle = bus,
    };
    ctrl = audio_codec_new_i2c_ctrl(&i2c);
    if (!ctrl) goto fail;
    es8311_codec_cfg_t cfg = {
        .ctrl_if = ctrl, .codec_mode = ESP_CODEC_DEV_WORK_MODE_DAC,
        .use_mclk = true, .mclk_div = 256, .pa_pin = -1,
        .hw_gain = { .pa_voltage = 5.0f, .codec_dac_voltage = 3.3f },
    };
    codec = es8311_codec_new(&cfg);
    esp_codec_dev_sample_info_t format = {
        .bits_per_sample = 16, .channel = 2, .channel_mask = 3, .sample_rate = PS_MIXER_SAMPLE_RATE,
    };
    if (!codec || codec->set_fs(codec, &format) != ESP_CODEC_DEV_OK
        || codec->enable(codec, true) != ESP_CODEC_DEV_OK
        || codec->set_vol(codec, -8.0f) != ESP_CODEC_DEV_OK) goto fail;

    commands = xQueueCreate(QUEUE_SIZE, sizeof(audio_command_t));
    if (!commands || xTaskCreatePinnedToCore(audio_worker, "ps_audio", 4096, NULL, 5, NULL, 1) != pdPASS)
        goto fail;
    gpio_set_level(shutdown, 0);
    return true;

fail:
    if (commands) vQueueDelete(commands);
    commands = NULL;
    if (codec) audio_codec_delete_codec_if(codec);
    if (ctrl) audio_codec_delete_ctrl_if(ctrl);
    if (tx) {
        i2s_channel_disable(tx);
        i2s_del_channel(tx);
    }
    return false;
}

void ps_audio_play(int32_t seed)
{
    const audio_command_t cmd = { .seed = seed };
    if (commands && xQueueSend(commands, &cmd, 0) != pdTRUE) ++dropped;
}

void ps_audio_stop(void)
{
    if (!commands) return;
    xQueueReset(commands);
    const audio_command_t cmd = { .stop = true };
    xQueueSend(commands, &cmd, 0);
}

void ps_audio_set_volume(int value)
{
    volume = value < 0 ? 0 : value > 100 ? 100 : value;
}

int ps_audio_volume(void)
{
    return volume;
}

void ps_audio_print_status(void)
{
    printf("audio ready=%d rate=%d samples=%u volume=%d active=%u played=%u last=%d "
           "dropped=%u missing=%u errors=%u peak=%u block=%d sent=%u crc=%08x "
           "max_mix_us=%u max_voices=%u\n",
        commands != NULL, PS_MIXER_SAMPLE_RATE, (unsigned)mixer.sample_count, volume, active,
        played, last_seed, dropped, missing, errors, peak, BLOCK_FRAMES, sent, crc,
        max_mix_us, max_voices);
}
