#include "ps_runtime.h"

#include <cmath>
#include <cstdlib>
#include <cstring>
#include <limits>

#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "generated_registry.hpp"
#include "ps_audio.h"
#include "ps_persistence.h"

namespace {

constexpr int64_t kTitleConfirmUs = 300000;
constexpr int64_t kMessageConfirmUs = 150000;
constexpr int64_t kTitleAnimationFrameUs = 30000;
constexpr int64_t kBrowserMarqueeDelayUs = 750000;
constexpr int64_t kBrowserMarqueeFrameUs = 180000;
constexpr int kBrowserPageRows = 8;
constexpr int kBrowserLabelCharacters = 42;
// Vanilla PuzzleScript advances once timer / 1000 > 0.5 while `winning`.
constexpr int64_t kWinPauseUs = 500000;

// The compact GBA core normally advances from inside ps_gba_step(), before a
// frontend can draw the solved board. Pocket Card has one live session, so its
// game view uses this small kernel adapter to defer only that transition.
ps_game_t *g_kernel_game = nullptr;

void playNamed(const ps_gba_game_view *view, const char *name) {
    for (uint16_t i = 0; i < view->sound_count; ++i) {
        if (std::strcmp(view->sounds[i].name, name) == 0) {
            ps_audio_play(view->sounds[i].seed);
            return;
        }
    }
}

void playLevelEntry(const ps_gba_game_view *view, uint16_t index) {
    playNamed(view, view->levels[index].kind == PS_GBA_LEVEL_MESSAGE ? "showmessage" : "startlevel");
}

ps_gba_kernel_result pocketTurnKernel(
    uint32_t *boardWords,
    uint32_t boardWordCount,
    uint32_t *turnSnapshotWords,
    uint32_t *probeSnapshotWords,
    uint32_t snapshotWordCapacity,
    uint32_t *objectCellIndexWords,
    uint32_t objectCellIndexWordCapacity,
    uint16_t width,
    uint16_t height,
    uint16_t levelIndex,
    ps_input input,
    ps_gba_rng_state *rng,
    bool resetScratch,
    bool levelStart) {
    ps_game_t *game = g_kernel_game;
    if (game == nullptr) return ps_gba_kernel_result{};

    if (game->win_advance_requested) {
        game->win_advance_requested = false;
        ps_gba_kernel_result result{};
        result.handled = true;
        result.won = true;
        return result;
    }

    if (game->source_turn_kernel == nullptr) return ps_gba_kernel_result{};
    ps_gba_kernel_result result = game->source_turn_kernel(
        boardWords, boardWordCount, turnSnapshotWords, probeSnapshotWords,
        snapshotWordCapacity, objectCellIndexWords, objectCellIndexWordCapacity,
        width, height, levelIndex, input, rng,
        resetScratch, levelStart);
    // Copy seeds here, including start rules on Continue and Restart where
    // there is no step result. The compact kernel reuses both event arrays.
    if (result.handled && !result.discard) {
        for (uint8_t i = 0; i < result.audio_event_count; ++i)
            ps_audio_play(result.audio_events[i].seed);
        for (uint8_t i = 0; i < result.ui_audio_event_count; ++i)
            ps_audio_play(result.ui_audio_events[i].seed);
    }
    // run_rules_on_level_start wins are deliberately ignored by both the JS
    // runtime and the compact core. A restart also takes precedence over win.
    if (!levelStart && result.won && !result.restarted) {
        game->deferred_kernel_win = true;
        result.won = false;
        result.pending_again = false;
        result.checkpoint = false;
        result.message = nullptr;
    }
    return result;
}

ps_move_result_t resultFor(const ps_game_t *game, const ps_step_result& step) {
    return ps_move_result_t{
        step.changed,
        game->won,
        step.transitioned,
        step.restarted,
        game->moves,
        ps_game_hash(game),
    };
}

void updateWon(ps_game_t *game, bool turnWon) {
    ps_gba_status status{};
    ps_gba_status_get(game->session, &status);
    game->won = turnWon || status.completed;
}

uint32_t parseIntervalMs(const char *value, uint32_t fallback) {
    if (value == nullptr || value[0] == '\0') return fallback;
    char *end = nullptr;
    const double seconds = std::strtod(value, &end);
    while (end != nullptr && *end == ' ') ++end;
    if (end == value || (end != nullptr && *end != '\0') || seconds < 0.0 || !std::isfinite(seconds)) {
        return fallback;
    }
    const double milliseconds = seconds * 1000.0;
    if (milliseconds >= static_cast<double>(std::numeric_limits<uint32_t>::max())) {
        return std::numeric_limits<uint32_t>::max();
    }
    return static_cast<uint32_t>(milliseconds);
}

void resetAutomaticTimers(ps_game_t *game) {
    const int64_t now = esp_timer_get_time();
    game->last_again_us = now;
    game->last_realtime_us = now;
}

void clearTextTransition(ps_game_t *game) {
    game->text_transition = PS_TEXT_TRANSITION_NONE;
    game->text_transition_started_us = 0;
    game->text_transition_frame = 0;
}

void clearWinPause(ps_game_t *game) {
    game->deferred_kernel_win = false;
    game->win_pause_active = false;
    game->win_advance_requested = false;
    game->win_pause_started_us = 0;
}

int utf8Characters(const char *text) {
    int count = 0;
    for (const unsigned char *cursor = reinterpret_cast<const unsigned char *>(
             text == nullptr ? "" : text);
         *cursor != 0; ++cursor) {
        if ((*cursor & 0xc0U) != 0x80U) ++count;
    }
    return count;
}

int decimalCharacters(uint16_t value) {
    if (value >= 100) return 3;
    if (value >= 10) return 2;
    return 1;
}

bool browserTitleNeedsMarquee(const ps_game_t *game) {
    if (game == nullptr || game->cartridge_index >= ps_cartridge_count) return false;
    const char *title = ps_game_cartridge_title(game->cartridge_index);
    const int prefix = decimalCharacters(static_cast<uint16_t>(game->cartridge_index + 1)) + 2;
    return utf8Characters(title) > kBrowserLabelCharacters - prefix;
}

void resetBrowserAnimation(ps_game_t *game) {
    game->browser_selection_started_us = esp_timer_get_time();
    game->browser_animation_frame = 0;
}

ps_move_result_t changedResult(const ps_game_t *game) {
    ps_step_result changed{};
    changed.changed = true;
    return resultFor(game, changed);
}

const ps_gba_game_view *selectedView(const ps_game_t *game) {
    if (game == nullptr || game->cartridge_index >= ps_cartridge_count) return nullptr;
    return ps_cartridges[game->cartridge_index].game;
}

void refreshBrowserSelection(ps_game_t *game) {
    if (game == nullptr) return;
    ps_cartridge_progress_t progress{};
    (void)ps_game_cartridge_progress(game->cartridge_index, &progress);
    game->has_save = progress.has_save;
    game->saved_level = progress.saved_level;
    game->best_level = progress.best_level;
    game->completed = progress.completed;
    game->continue_selected = game->has_save;
    game->again_interval_ms = 150;
    game->realtime_interval_ms = 0;
    game->key_repeat_interval_ms = 150;
    game->norepeat_action = false;
    game->moves = 0;
    game->won = false;
    clearTextTransition(game);
    clearWinPause(game);
    resetBrowserAnimation(game);
}

void releaseSession(ps_game_t *game) {
    if (game == nullptr) return;
    if (g_kernel_game == game) g_kernel_game = nullptr;
    heap_caps_free(game->arena);
    game->arena = nullptr;
    game->arena_size = 0;
    game->session = nullptr;
}

void loadSavedProgress(ps_game_t *game);

bool resetSession(ps_game_t *game) {
    const ps_gba_game_view *view = selectedView(game);
    if (view == nullptr) return false;
    game->session_view = *view;
    game->source_turn_kernel = view->turn_kernel;
    game->session_view.turn_kernel = pocketTurnKernel;
    g_kernel_game = game;
    game->session = ps_gba_session_init(game->arena, game->arena_size, &game->session_view);
    if (game->session == nullptr) return false;
    game->moves = 0;
    game->won = false;
    clearTextTransition(game);
    clearWinPause(game);
    resetAutomaticTimers(game);
    return true;
}

bool allocateArena(ps_game_t *game, const ps_gba_game_view *view) {
    game->arena_size = ps_gba_session_required_bytes(view);
    if (game->arena_size == 0) return false;
    // The board, movement indices and turn snapshots are traversed repeatedly.
    // Keep them in SRAM when the whole session fits with room for drivers
    // and rule scratch. Larger games still get their complete undo history.
    constexpr uint32_t internal = MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT;
    constexpr size_t reserve = 64 * 1024;
    if (heap_caps_get_free_size(internal) >= game->arena_size + reserve) {
        game->arena = heap_caps_malloc(game->arena_size, internal);
    }
    if (game->arena == nullptr) {
        game->arena = heap_caps_malloc(game->arena_size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    }
    if (game->arena == nullptr) game->arena = heap_caps_malloc(game->arena_size, MALLOC_CAP_8BIT);
    return game->arena != nullptr;
}

bool launchSelected(ps_game_t *game) {
    const ps_gba_game_view *view = selectedView(game);
    if (view == nullptr) return false;
    releaseSession(game);
    if (!allocateArena(game, view) || !resetSession(game)) {
        releaseSession(game);
        game->browser_active = true;
        return false;
    }
    game->browser_active = false;
    game->again_interval_ms = parseIntervalMs(ps_game_cartridge_metadata(game, "again_interval"), 150);
    game->realtime_interval_ms = parseIntervalMs(ps_game_cartridge_metadata(game, "realtime_interval"), 0);
    game->key_repeat_interval_ms = parseIntervalMs(ps_game_cartridge_metadata(game, "key_repeat_interval"), 150);
    game->norepeat_action = ps_game_cartridge_metadata(game, "norepeat_action") != nullptr;
    (void)ps_persistence_store_last_game(view->source_hash);
    loadSavedProgress(game);
    updateWon(game, false);
    playNamed(view, "titlescreen");
    return true;
}

void loadSavedProgress(ps_game_t *game) {
    const ps_gba_game_view *view = ps_gba_game(game->session);
    ps_persistence_progress_t progress{};
    const bool loaded = view != nullptr
        && ps_persistence_load_progress(view->source_hash, &progress);
    game->has_save = loaded && progress.has_resume
        && progress.resume_level < view->level_count;
    game->saved_level = game->has_save ? progress.resume_level : 0;
    game->best_level = loaded ? progress.best_level : 0;
    game->completed = loaded && progress.completed;
    game->continue_selected = game->has_save;
}

void saveProgressAfterStep(ps_game_t *game, const ps_step_result& step, const ps_gba_status& status) {
    const ps_gba_game_view *view = ps_gba_game(game->session);
    if (view == nullptr) return;
    if (status.completed) {
        if (ps_persistence_record_completion(view->source_hash, view->level_count)) {
            game->has_save = false;
            game->saved_level = 0;
            game->best_level = view->level_count;
            game->completed = true;
            game->continue_selected = false;
        }
    } else if (step.transitioned && status.current_level > 0
        && status.current_level < view->level_count
        && ps_persistence_record_level(view->source_hash, status.current_level)) {
        game->has_save = true;
        game->saved_level = status.current_level;
        if (status.current_level > game->best_level) game->best_level = status.current_level;
        game->continue_selected = true;
    }
}

ps_move_result_t stepImmediately(ps_game_t *game, ps_input input) {
    ps_gba_status before{};
    ps_gba_status_get(game->session, &before);

    if (before.mode == PS_FULL_STATE_MODE_TITLE && input == PS_INPUT_ACTION) {
        if (game->has_save && game->continue_selected) {
            if (ps_gba_load_level(game->session, game->saved_level)) {
                playLevelEntry(selectedView(game), game->saved_level);
                game->moves = 0;
                game->won = false;
                resetAutomaticTimers(game);
                ps_step_result continued{};
                continued.changed = true;
                continued.transitioned = true;
                return resultFor(game, continued);
            }
            ps_game_clear_save(game);
        } else {
            if (game->has_save) ps_game_clear_save(game);
            if (before.completed && !resetSession(game)) return ps_move_result_t{};
            ps_gba_status_get(game->session, &before);
        }
    }

    const bool completingWinPause = game->win_advance_requested;
    ps_step_result step = ps_gba_step(game->session, input);
    if (game->deferred_kernel_win) {
        game->deferred_kernel_win = false;
        game->win_pause_active = true;
        playNamed(selectedView(game), "endlevel");
        game->win_pause_started_us = esp_timer_get_time();
        // Preserve the compact core's visible result contract even for a
        // command-only win whose board did not otherwise change.
        step.changed = true;
        step.won = true;
    } else if (completingWinPause) {
        // This is the delayed transition, not a second winning turn.
        step.won = false;
    }

    ps_gba_status after{};
    ps_gba_status_get(game->session, &after);
    if (step.transitioned) {
        if (after.completed) {
            playNamed(selectedView(game), "endgame");
        } else if (before.mode == PS_FULL_STATE_MODE_TITLE || before.current_level != after.current_level) {
            // Closing a rule's message resumes the same board.
            playLevelEntry(selectedView(game), after.current_level);
        }
    }
    if (before.mode == PS_FULL_STATE_MODE_TITLE && after.mode == PS_FULL_STATE_MODE_LEVEL) {
        game->moves = 0;
    } else if (before.mode == PS_FULL_STATE_MODE_LEVEL && input != PS_INPUT_TICK && step.changed) {
        ++game->moves;
    }
    resetAutomaticTimers(game);
    updateWon(game, step.won);
    saveProgressAfterStep(game, step, after);
    return resultFor(game, step);
}

} // namespace

bool ps_game_init(ps_game_t *game) {
    if (game == nullptr) return false;
    std::memset(game, 0, sizeof(*game));
    if (ps_cartridge_count == 0) return false;
    game->initialized = true;
    game->again_interval_ms = 150;
    game->key_repeat_interval_ms = 150;
    game->browser_active = ps_cartridge_count > 1;
    uint64_t last_game_hash = 0;
    if (game->browser_active && ps_persistence_load_last_game(&last_game_hash)) {
        for (uint16_t index = 0; index < ps_cartridge_count; ++index) {
            if (ps_cartridges[index].game->source_hash == last_game_hash) {
                game->cartridge_index = index;
                break;
            }
        }
    }
    if (game->browser_active) refreshBrowserSelection(game);
    return game->browser_active || launchSelected(game);
}

void ps_game_destroy(ps_game_t *game) {
    if (game == nullptr) return;
    releaseSession(game);
    std::memset(game, 0, sizeof(*game));
}

bool ps_game_benchmark(ps_game_t *game, uint16_t index, ps_benchmark_t *out) {
    // Sharing rule scratch precludes concurrent sessions. Only run from the
    // browser, where the previous session will never be resumed in memory.
    if (!game || !out || !game->browser_active || index >= ps_cartridge_count) return false;
    const ps_gba_game_view *view = ps_cartridges[index].game;
    uint16_t level = 0;
    while (level < view->level_count && view->levels[level].kind != PS_GBA_LEVEL_BOARD) ++level;
    if (level == view->level_count) return false;
    releaseSession(game);
    ps_game_t trial{};
    trial.initialized = true;
    if (!allocateArena(&trial, view)) return false;
    trial.session = ps_gba_session_init(trial.arena, trial.arena_size, view);
    if (!trial.session || !ps_gba_load_level(trial.session, level)) {
        releaseSession(&trial);
        return false;
    }

    // Use the raw engine so no saves, last-game selection, or LCD state
    // change. Include the cold first turn. Hashing is outside the timer.
    constexpr ps_input inputs[] = {PS_INPUT_RIGHT, PS_INPUT_LEFT, PS_INPUT_DOWN,
        PS_INPUT_UP, PS_INPUT_ACTION, PS_INPUT_LEFT, PS_INPUT_RIGHT, PS_INPUT_UP};
    *out = {};
    out->level = level;
    out->trace = ps_game_hash(&trial);
    for (unsigned i = 0; i < 32; ++i) {
        ps_gba_status status{};
        ps_gba_status_get(trial.session, &status);
        if (status.mode != PS_FULL_STATE_MODE_LEVEL || status.current_level != level) break;
        const ps_input input = status.pending_again ? PS_INPUT_TICK : inputs[i % 8];
        const int64_t start = esp_timer_get_time();
        const ps_step_result step = ps_gba_step(trial.session, input);
        const uint32_t elapsed = esp_timer_get_time() - start;
        ++out->steps;
        out->total_us += elapsed;
        if (elapsed > out->max_us) out->max_us = elapsed;
        const uint32_t flags = step.changed | step.won << 1 | step.transitioned << 2 |
            step.restarted << 3 | status.pending_again << 4;
        out->trace = ((out->trace ^ ps_game_hash(&trial)) * 16777619U ^ flags) * 16777619U;
    }
    releaseSession(&trial);
    return true;
}

ps_move_result_t ps_game_step(ps_game_t *game, ps_input input) {
    if (game == nullptr || !game->initialized) return ps_move_result_t{};
    if (game->browser_active) {
        if (input != PS_INPUT_ACTION || !launchSelected(game)) return ps_move_result_t{};
        ps_step_result launched{};
        launched.changed = true;
        return resultFor(game, launched);
    }
    if (game->session == nullptr) return ps_move_result_t{};
    if (game->text_transition != PS_TEXT_TRANSITION_NONE) return ps_move_result_t{};
    if (game->win_pause_active) return ps_move_result_t{};
    ps_gba_status before{};
    ps_gba_status_get(game->session, &before);

    if (input == PS_INPUT_ACTION && (before.mode == PS_FULL_STATE_MODE_TITLE
        || before.mode == PS_FULL_STATE_MODE_MESSAGE)) {
        game->text_transition = before.mode == PS_FULL_STATE_MODE_TITLE
            ? PS_TEXT_TRANSITION_TITLE : PS_TEXT_TRANSITION_MESSAGE;
        playNamed(selectedView(game), before.mode == PS_FULL_STATE_MODE_TITLE ? "startgame" : "closemessage");
        game->text_transition_started_us = esp_timer_get_time();
        game->text_transition_frame = game->text_transition == PS_TEXT_TRANSITION_TITLE ? 2 : 0;
        return changedResult(game);
    }
    return stepImmediately(game, input);
}

ps_move_result_t ps_game_move(ps_game_t *game, ps_dir_t dir) {
    if (game == nullptr || !game->initialized) return ps_move_result_t{};
    if (game->browser_active) {
        const int count = ps_cartridge_count;
        int selected = game->cartridge_index;
        if (dir == PS_DIR_UP) --selected;
        else if (dir == PS_DIR_DOWN) ++selected;
        else if (dir == PS_DIR_LEFT) selected -= kBrowserPageRows;
        else selected += kBrowserPageRows;
        while (selected < 0) selected += count;
        game->cartridge_index = static_cast<uint16_t>(selected % count);
        refreshBrowserSelection(game);
        ps_step_result selection{};
        selection.changed = true;
        return resultFor(game, selection);
    }
    if (game->text_transition != PS_TEXT_TRANSITION_NONE) return ps_move_result_t{};
    if (game->win_pause_active) return ps_move_result_t{};
    ps_gba_status status{};
    ps_gba_status_get(game->session, &status);
    if (status.mode == PS_FULL_STATE_MODE_TITLE && game->has_save
        && (dir == PS_DIR_UP || dir == PS_DIR_DOWN)) {
        const bool selected = dir == PS_DIR_DOWN;
        const bool changed = game->continue_selected != selected;
        game->continue_selected = selected;
        ps_step_result selection{};
        selection.changed = changed;
        return resultFor(game, selection);
    }
    static constexpr ps_input inputs[] = {
        PS_INPUT_UP,
        PS_INPUT_DOWN,
        PS_INPUT_LEFT,
        PS_INPUT_RIGHT,
    };
    return ps_game_step(game, inputs[dir]);
}

bool ps_game_poll_automatic(ps_game_t *game, ps_move_result_t *result) {
    if (game == nullptr || result == nullptr || !game->initialized) return false;
    if (game->browser_active) {
        if (!browserTitleNeedsMarquee(game)) return false;
        const int64_t elapsed = esp_timer_get_time() - game->browser_selection_started_us;
        if (elapsed < kBrowserMarqueeDelayUs) return false;
        const uint16_t frame = static_cast<uint16_t>(
            (elapsed - kBrowserMarqueeDelayUs) / kBrowserMarqueeFrameUs + 1);
        if (frame == game->browser_animation_frame) return false;
        game->browser_animation_frame = frame;
        *result = changedResult(game);
        return true;
    }
    if (game->text_transition != PS_TEXT_TRANSITION_NONE) {
        const int64_t now = esp_timer_get_time();
        const int64_t elapsed = now - game->text_transition_started_us;
        const int64_t duration = game->text_transition == PS_TEXT_TRANSITION_TITLE
            ? kTitleConfirmUs : kMessageConfirmUs;
        if (elapsed >= duration) {
            clearTextTransition(game);
            *result = stepImmediately(game, PS_INPUT_ACTION);
            return true;
        }
        if (game->text_transition == PS_TEXT_TRANSITION_TITLE) {
            const uint8_t frame = static_cast<uint8_t>(elapsed / kTitleAnimationFrameUs + 2);
            if (frame != game->text_transition_frame) {
                game->text_transition_frame = frame;
                *result = changedResult(game);
                return true;
            }
        }
        return false;
    }
    if (game->win_pause_active) {
        const int64_t now = esp_timer_get_time();
        if (now - game->win_pause_started_us <= kWinPauseUs) return false;
        game->win_pause_active = false;
        game->win_pause_started_us = 0;
        game->win_advance_requested = true;
        *result = stepImmediately(game, PS_INPUT_TICK);
        return true;
    }
    ps_gba_status status{};
    ps_gba_status_get(game->session, &status);
    if (status.mode != PS_FULL_STATE_MODE_LEVEL) return false;

    const int64_t now = esp_timer_get_time();
    if (status.pending_again) {
        const int64_t interval = static_cast<int64_t>(game->again_interval_ms) * 1000;
        if (now - game->last_again_us < interval) return false;
    } else {
        if (game->realtime_interval_ms == 0) return false;
        const int64_t interval = static_cast<int64_t>(game->realtime_interval_ms) * 1000;
        if (now - game->last_realtime_us < interval) return false;
    }

    *result = ps_game_step(game, PS_INPUT_TICK);
    return true;
}

bool ps_game_undo(ps_game_t *game) {
    if (game == nullptr || !game->initialized || game->browser_active
        || game->win_pause_active
        || game->session == nullptr || !ps_gba_undo(game->session)) return false;
    playNamed(selectedView(game), "undo");
    if (game->moves > 0) --game->moves;
    resetAutomaticTimers(game);
    updateWon(game, false);
    return true;
}

bool ps_game_restart(ps_game_t *game) {
    if (game == nullptr || !game->initialized || game->browser_active
        || game->win_pause_active
        || game->session == nullptr || !ps_gba_restart(game->session)) return false;
    playNamed(selectedView(game), "restart");
    game->moves = 0;
    resetAutomaticTimers(game);
    updateWon(game, false);
    return true;
}

bool ps_game_clear_save(ps_game_t *game) {
    if (game == nullptr) return false;
    const ps_gba_game_view *view = selectedView(game);
    if (view == nullptr) return false;
    const bool cleared = ps_persistence_clear_resume(view->source_hash);
    game->has_save = false;
    game->saved_level = 0;
    game->continue_selected = false;
    return cleared;
}

bool ps_game_open_browser(ps_game_t *game) {
    if (game == nullptr || !game->initialized || game->win_pause_active
        || ps_cartridge_count < 2) return false;
    ps_audio_stop();
    game->browser_active = true;
    refreshBrowserSelection(game);
    resetAutomaticTimers(game);
    return true;
}

bool ps_game_select_cartridge(ps_game_t *game, uint16_t index) {
    if (game == nullptr || !game->initialized || game->win_pause_active
        || index >= ps_cartridge_count) return false;
    ps_audio_stop();
    game->cartridge_index = index;
    game->browser_active = true;
    refreshBrowserSelection(game);
    return true;
}

uint16_t ps_game_cartridge_count(void) {
    return ps_cartridge_count;
}

uint16_t ps_game_cartridge_index(const ps_game_t *game) {
    return game == nullptr ? 0 : game->cartridge_index;
}

const char *ps_game_cartridge_id(uint16_t index) {
    return index < ps_cartridge_count ? ps_cartridges[index].id : nullptr;
}

const char *ps_game_cartridge_title(uint16_t index) {
    if (index >= ps_cartridge_count) return nullptr;
    return ps_cartridges[index].display_title != nullptr
        ? ps_cartridges[index].display_title : ps_cartridges[index].game->title;
}

const char *ps_game_cartridge_author(uint16_t index) {
    if (index >= ps_cartridge_count) return nullptr;
    return ps_cartridges[index].display_author != nullptr
        ? ps_cartridges[index].display_author : ps_cartridges[index].game->author;
}

bool ps_game_cartridge_has_save(uint16_t index, uint16_t *level_index) {
    ps_cartridge_progress_t progress{};
    if (!ps_game_cartridge_progress(index, &progress) || !progress.has_save) return false;
    if (level_index != nullptr) *level_index = progress.saved_level;
    return true;
}

bool ps_game_cartridge_progress(uint16_t index, ps_cartridge_progress_t *progress) {
    if (index >= ps_cartridge_count || progress == nullptr) return false;
    *progress = ps_cartridge_progress_t{};
    const ps_gba_game_view *view = ps_cartridges[index].game;
    ps_persistence_progress_t stored{};
    if (!ps_persistence_load_progress(view->source_hash, &stored)) return false;
    progress->has_save = stored.has_resume
        && stored.resume_level > 0 && stored.resume_level < view->level_count;
    progress->saved_level = progress->has_save ? stored.resume_level : 0;
    progress->best_level = stored.best_level;
    progress->completed = stored.completed;
    if (stored.completed) {
        progress->completion_percent = 100;
    } else if (view->level_count > 0) {
        uint32_t percent = static_cast<uint32_t>(stored.best_level) * 100U
            / view->level_count;
        if (percent > 99U) percent = 99U;
        progress->completion_percent = static_cast<uint8_t>(percent);
    }
    return true;
}

const ps_gba_game_view *ps_game_cartridge_view(uint16_t index) {
    return index < ps_cartridge_count ? ps_cartridges[index].game : nullptr;
}

const ps_gba_object *ps_game_cartridge_background_object(uint16_t index) {
    if (index >= ps_cartridge_count) return nullptr;
    const ps_cartridge_entry& cartridge = ps_cartridges[index];
    if (cartridge.game == nullptr || cartridge.background_object_id >= cartridge.game->object_count) {
        return nullptr;
    }
    return &cartridge.game->objects[cartridge.background_object_id];
}

const ps_gba_game_view *ps_game_selected_view(const ps_game_t *game) {
    return selectedView(game);
}

uint32_t ps_game_hash(const ps_game_t *game) {
    uint32_t hash = 2166136261U;
    if (game == nullptr || !game->initialized) return hash;
    if (game->browser_active) return (hash ^ game->cartridge_index) * 16777619U;
    ps_gba_status status{};
    ps_gba_status_get(game->session, &status);
    const uint32_t fields[] = {
        static_cast<uint32_t>(status.mode), status.current_level, status.width, status.height,
        game->moves, game->won ? 1U : 0U,
    };
    for (const uint32_t value : fields) hash = (hash ^ value) * 16777619U;
    const uint32_t *board = ps_gba_board_words(game->session);
    const ps_gba_game_view *view = ps_gba_game(game->session);
    const size_t words = board == nullptr || view == nullptr ? 0
        : static_cast<size_t>(status.width) * status.height * view->object_word_count;
    for (size_t index = 0; index < words; ++index) hash = (hash ^ board[index]) * 16777619U;
    return hash;
}

bool ps_game_status_get(const ps_game_t *game, ps_gba_status *status) {
    if (game == nullptr || status == nullptr || !game->initialized
        || game->browser_active || game->session == nullptr) return false;
    ps_gba_status_get(game->session, status);
    return true;
}

const ps_gba_game_view *ps_game_view(const ps_game_t *game) {
    return game == nullptr || !game->initialized || game->browser_active
        || game->session == nullptr ? nullptr : ps_gba_game(game->session);
}

bool ps_game_cell_has_object(const ps_game_t *game, int32_t x, int32_t y, int32_t object_id) {
    return game != nullptr && game->initialized && !game->browser_active && game->session != nullptr
        && ps_gba_cell_has_object(game->session, x, y, object_id);
}

bool ps_game_first_player_position(const ps_game_t *game, int32_t *x, int32_t *y) {
    return game != nullptr && game->initialized && !game->browser_active && game->session != nullptr
        && ps_gba_first_player_position(game->session, x, y);
}

const char *ps_game_cartridge_metadata(const ps_game_t *game, const char *key) {
    const ps_gba_game_view *view = ps_game_view(game);
    if (view == nullptr || key == nullptr) return nullptr;
    for (uint16_t index = 0; index < view->metadata_count; ++index) {
        if (std::strcmp(view->metadata[index].key, key) == 0) return view->metadata[index].value;
    }
    return nullptr;
}

const char *ps_game_mode_name(const ps_game_t *game) {
    if (game != nullptr && game->browser_active) return "browser";
    ps_gba_status status{};
    if (!ps_game_status_get(game, &status)) return "invalid";
    if (status.mode == PS_FULL_STATE_MODE_LEVEL) return "level";
    if (status.mode == PS_FULL_STATE_MODE_MESSAGE) return "message";
    return "title";
}

const char *ps_game_text_transition_name(const ps_game_t *game) {
    if (game == nullptr || game->text_transition == PS_TEXT_TRANSITION_NONE) return "none";
    return game->text_transition == PS_TEXT_TRANSITION_TITLE ? "title" : "message";
}

bool ps_game_win_pause_active(const ps_game_t *game) {
    return game != nullptr && game->win_pause_active;
}
