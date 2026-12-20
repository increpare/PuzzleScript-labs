#include <stdbool.h>
#include <stdio.h>

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "ps_ambient_led.h"
#include "ps_audio.h"
#include "ps_input.h"
#include "ps_persistence.h"
#include "ps_render.h"
#include "ps_runtime.h"
#include "ps_serial.h"

void app_main(void)
{
    if (!ps_persistence_init()) {
        printf("Pocket Card progress persistence initialization failed\n");
    }
    ps_serial_init();
    ps_ambient_led_init();

    printf("Pocket Card PuzzleScript runner booting\n");
    ps_render_init();
    ps_input_init();
    if (!ps_audio_init()) printf("Pocket Card audio unavailable, continuing silently\n");
    ps_game_t game;
    if (!ps_game_init(&game)) {
        printf("Pocket Card cartridge runtime initialization failed\n");
        abort();
    }
    ps_render_draw_full(&game);
    printf("Pocket Card PuzzleScript runner ready\n");
    ps_serial_print_state(&game);

    while (true) {
        ps_serial_poll(&game);

        ps_input_action_t action;
        if (ps_input_poll(&game, &action)) {
            switch (action) {
            case PS_INPUT_MOVE_UP:
                ps_serial_run_move(&game, PS_DIR_UP, "up");
                break;
            case PS_INPUT_MOVE_DOWN:
                ps_serial_run_move(&game, PS_DIR_DOWN, "down");
                break;
            case PS_INPUT_MOVE_LEFT:
                ps_serial_run_move(&game, PS_DIR_LEFT, "left");
                break;
            case PS_INPUT_MOVE_RIGHT:
                ps_serial_run_move(&game, PS_DIR_RIGHT, "right");
                break;
            case PS_INPUT_RESTART:
                ps_serial_restart(&game);
                break;
            case PS_INPUT_GAME_ACTION:
                ps_serial_run_action(&game);
                break;
            case PS_INPUT_UNDO:
                ps_serial_undo(&game);
                break;
            case PS_INPUT_GAMES:
                ps_serial_open_browser(&game);
                break;
            default:
                break;
            }
        }

        ps_serial_poll_automatic(&game);

        // A pre-existing 100 Hz sdkconfig must still yield for at least a tick.
        const TickType_t poll_ticks = pdMS_TO_TICKS(4);
        vTaskDelay(poll_ticks ? poll_ticks : 1);
    }
}
