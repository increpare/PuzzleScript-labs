#pragma once

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    uint16_t resume_level;
    uint16_t best_level;
    bool has_resume;
    bool completed;
} ps_persistence_progress_t;

bool ps_persistence_init(void);
bool ps_persistence_load_progress(uint64_t source_hash, ps_persistence_progress_t *progress);
bool ps_persistence_record_level(uint64_t source_hash, uint16_t level_index);
bool ps_persistence_record_completion(uint64_t source_hash, uint16_t level_count);
bool ps_persistence_clear_resume(uint64_t source_hash);
bool ps_persistence_clear_progress(uint64_t source_hash);
bool ps_persistence_load_last_game(uint64_t *source_hash);
bool ps_persistence_store_last_game(uint64_t source_hash);
bool ps_persistence_load(uint64_t source_hash, uint16_t *level_index);
bool ps_persistence_store(uint64_t source_hash, uint16_t level_index);
bool ps_persistence_clear(uint64_t source_hash);
bool ps_persistence_clear_all(void);

#ifdef __cplusplus
}
#endif
