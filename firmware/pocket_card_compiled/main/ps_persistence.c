#include "ps_persistence.h"

#include "esp_err.h"
#include <stddef.h>
#include "nvs.h"
#include "nvs_flash.h"

#define PS_NVS_NAMESPACE "pocket_ps"
#define PS_NVS_PROGRESS_KEY "progress"
#define PS_NVS_HASH_KEY "source_hash"
#define PS_NVS_LEVEL_KEY "level"
#define PS_NVS_LAST_GAME_KEY "last_game"
#define PS_PROGRESS_MAGIC 0x50535047u
#define PS_PROGRESS_VERSION 2u
#define PS_PROGRESS_VERSION_LEGACY_TABLE 1u
#define PS_PROGRESS_CAPACITY 128u
#define PS_PROGRESS_FLAG_COMPLETED 0x0001u

typedef struct {
    uint64_t source_hash;
    uint16_t resume_level;
    uint16_t best_level;
    uint16_t flags;
    uint16_t reserved;
} ps_progress_entry_t;

typedef struct {
    uint32_t magic;
    uint16_t version;
    uint16_t count;
    ps_progress_entry_t entries[PS_PROGRESS_CAPACITY];
} ps_progress_table_t;

static ps_progress_table_t progress_table;
static bool persistence_ready;

static bool load_table(nvs_handle_t handle, ps_progress_table_t *table, bool *migrated)
{
    *table = (ps_progress_table_t){0};
    *migrated = false;
    size_t size = sizeof(*table);
    if (nvs_get_blob(handle, PS_NVS_PROGRESS_KEY, table, &size) != ESP_OK
        || size > sizeof(*table)
        || size < offsetof(ps_progress_table_t, entries)
        || table->magic != PS_PROGRESS_MAGIC
        || (table->version != PS_PROGRESS_VERSION
            && table->version != PS_PROGRESS_VERSION_LEGACY_TABLE)
        || table->count > PS_PROGRESS_CAPACITY
        || size < offsetof(ps_progress_table_t, entries)
            + table->count * sizeof(table->entries[0])) {
        return false;
    }
    if (table->version == PS_PROGRESS_VERSION_LEGACY_TABLE) {
        // Version 1 used the same 16-byte entry with only the first uint16_t
        // populated. Preserve that resume point as the initial lifetime best.
        for (uint16_t index = 0; index < table->count; ++index) {
            table->entries[index].best_level = table->entries[index].resume_level;
            table->entries[index].flags = 0;
            table->entries[index].reserved = 0;
        }
        table->version = PS_PROGRESS_VERSION;
        *migrated = true;
    }
    return true;
}

static void initialize_table(ps_progress_table_t *table)
{
    *table = (ps_progress_table_t){
        .magic = PS_PROGRESS_MAGIC,
        .version = PS_PROGRESS_VERSION,
    };
}

static int find_entry(uint64_t source_hash)
{
    for (uint16_t index = 0; index < progress_table.count; ++index) {
        if (progress_table.entries[index].source_hash == source_hash) return index;
    }
    return -1;
}

static int ensure_entry(uint64_t source_hash, bool *added)
{
    const int found = find_entry(source_hash);
    if (found >= 0) {
        *added = false;
        return found;
    }
    if (progress_table.count >= PS_PROGRESS_CAPACITY) return -1;
    const int index = progress_table.count++;
    progress_table.entries[index] = (ps_progress_entry_t){
        .source_hash = source_hash,
    };
    *added = true;
    return index;
}

static esp_err_t erase_if_present(nvs_handle_t handle, const char *key)
{
    const esp_err_t error = nvs_erase_key(handle, key);
    return error == ESP_ERR_NVS_NOT_FOUND ? ESP_OK : error;
}

static bool write_cached_table(void)
{
    nvs_handle_t handle;
    if (!persistence_ready
        || nvs_open(PS_NVS_NAMESPACE, NVS_READWRITE, &handle) != ESP_OK) return false;
    esp_err_t error = nvs_set_blob(
        handle, PS_NVS_PROGRESS_KEY, &progress_table, sizeof(progress_table));
    if (error == ESP_OK) error = nvs_commit(handle);
    nvs_close(handle);
    return error == ESP_OK;
}

bool ps_persistence_init(void)
{
    esp_err_t error = nvs_flash_init();
    if (error == ESP_ERR_NVS_NO_FREE_PAGES || error == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        error = nvs_flash_erase();
        if (error == ESP_OK) error = nvs_flash_init();
    }
    if (error != ESP_OK) return false;

    nvs_handle_t handle;
    if (nvs_open(PS_NVS_NAMESPACE, NVS_READWRITE, &handle) != ESP_OK) return false;
    bool migrated = false;
    if (!load_table(handle, &progress_table, &migrated)) {
        initialize_table(&progress_table);
    }

    uint64_t legacy_hash = 0;
    uint16_t legacy_level = 0;
    if (nvs_get_u64(handle, PS_NVS_HASH_KEY, &legacy_hash) == ESP_OK
        && nvs_get_u16(handle, PS_NVS_LEVEL_KEY, &legacy_level) == ESP_OK) {
        bool added = false;
        const int index = ensure_entry(legacy_hash, &added);
        if (index >= 0) {
            progress_table.entries[index].resume_level = legacy_level;
            if (legacy_level > progress_table.entries[index].best_level) {
                progress_table.entries[index].best_level = legacy_level;
            }
            migrated = true;
        }
    }

    if (migrated) {
        error = nvs_set_blob(handle, PS_NVS_PROGRESS_KEY,
            &progress_table, sizeof(progress_table));
        if (error == ESP_OK) error = erase_if_present(handle, PS_NVS_HASH_KEY);
        if (error == ESP_OK) error = erase_if_present(handle, PS_NVS_LEVEL_KEY);
        if (error == ESP_OK) error = nvs_commit(handle);
    }
    nvs_close(handle);
    persistence_ready = error == ESP_OK;
    return persistence_ready;
}

bool ps_persistence_load_progress(uint64_t source_hash, ps_persistence_progress_t *progress)
{
    if (!persistence_ready || progress == NULL) return false;
    *progress = (ps_persistence_progress_t){0};
    const int index = find_entry(source_hash);
    if (index < 0) return true;
    const ps_progress_entry_t *entry = &progress_table.entries[index];
    progress->resume_level = entry->resume_level;
    progress->best_level = entry->best_level;
    progress->has_resume = entry->resume_level > 0;
    progress->completed = (entry->flags & PS_PROGRESS_FLAG_COMPLETED) != 0;
    return true;
}

bool ps_persistence_record_level(uint64_t source_hash, uint16_t level_index)
{
    if (!persistence_ready || level_index == 0) return false;
    bool added = false;
    const int index = ensure_entry(source_hash, &added);
    if (index < 0) return false;
    const ps_progress_entry_t previous = progress_table.entries[index];
    progress_table.entries[index].resume_level = level_index;
    if (level_index > progress_table.entries[index].best_level) {
        progress_table.entries[index].best_level = level_index;
    }
    if (write_cached_table()) return true;
    if (added) {
        --progress_table.count;
        progress_table.entries[progress_table.count] = (ps_progress_entry_t){0};
    } else {
        progress_table.entries[index] = previous;
    }
    return false;
}

bool ps_persistence_record_completion(uint64_t source_hash, uint16_t level_count)
{
    if (!persistence_ready) return false;
    bool added = false;
    const int index = ensure_entry(source_hash, &added);
    if (index < 0) return false;
    const ps_progress_entry_t previous = progress_table.entries[index];
    progress_table.entries[index].resume_level = 0;
    if (level_count > progress_table.entries[index].best_level) {
        progress_table.entries[index].best_level = level_count;
    }
    progress_table.entries[index].flags |= PS_PROGRESS_FLAG_COMPLETED;
    if (write_cached_table()) return true;
    if (added) {
        --progress_table.count;
        progress_table.entries[progress_table.count] = (ps_progress_entry_t){0};
    } else {
        progress_table.entries[index] = previous;
    }
    return false;
}

bool ps_persistence_clear_resume(uint64_t source_hash)
{
    if (!persistence_ready) return false;
    const int index = find_entry(source_hash);
    if (index < 0 || progress_table.entries[index].resume_level == 0) return true;
    const uint16_t previous = progress_table.entries[index].resume_level;
    progress_table.entries[index].resume_level = 0;
    if (write_cached_table()) return true;
    progress_table.entries[index].resume_level = previous;
    return false;
}

bool ps_persistence_clear_progress(uint64_t source_hash)
{
    if (!persistence_ready) return false;
    const int index = find_entry(source_hash);
    if (index < 0) return true;
    const ps_progress_entry_t removed = progress_table.entries[index];
    for (uint16_t next = (uint16_t)index + 1; next < progress_table.count; ++next) {
        progress_table.entries[next - 1] = progress_table.entries[next];
    }
    --progress_table.count;
    progress_table.entries[progress_table.count] = (ps_progress_entry_t){0};
    if (write_cached_table()) return true;

    for (uint16_t previous = progress_table.count; previous > (uint16_t)index; --previous) {
        progress_table.entries[previous] = progress_table.entries[previous - 1];
    }
    progress_table.entries[index] = removed;
    ++progress_table.count;
    return false;
}

bool ps_persistence_load_last_game(uint64_t *source_hash)
{
    if (!persistence_ready || source_hash == NULL) return false;
    nvs_handle_t handle;
    if (nvs_open(PS_NVS_NAMESPACE, NVS_READONLY, &handle) != ESP_OK) return false;
    const bool loaded = nvs_get_u64(handle, PS_NVS_LAST_GAME_KEY, source_hash) == ESP_OK;
    nvs_close(handle);
    return loaded;
}

bool ps_persistence_store_last_game(uint64_t source_hash)
{
    if (!persistence_ready) return false;
    nvs_handle_t handle;
    if (nvs_open(PS_NVS_NAMESPACE, NVS_READWRITE, &handle) != ESP_OK) return false;
    esp_err_t error = nvs_set_u64(handle, PS_NVS_LAST_GAME_KEY, source_hash);
    if (error == ESP_OK) error = nvs_commit(handle);
    nvs_close(handle);
    return error == ESP_OK;
}

bool ps_persistence_load(uint64_t source_hash, uint16_t *level_index)
{
    if (level_index == NULL) return false;
    ps_persistence_progress_t progress;
    if (!ps_persistence_load_progress(source_hash, &progress) || !progress.has_resume) return false;
    *level_index = progress.resume_level;
    return true;
}

bool ps_persistence_store(uint64_t source_hash, uint16_t level_index)
{
    return ps_persistence_record_level(source_hash, level_index);
}

bool ps_persistence_clear(uint64_t source_hash)
{
    return ps_persistence_clear_resume(source_hash);
}

bool ps_persistence_clear_all(void)
{
    nvs_handle_t handle;
    const esp_err_t open_error = nvs_open(PS_NVS_NAMESPACE, NVS_READWRITE, &handle);
    if (open_error != ESP_OK) return open_error == ESP_ERR_NVS_NOT_FOUND;
    esp_err_t error = nvs_erase_all(handle);
    if (error == ESP_OK) error = nvs_commit(handle);
    nvs_close(handle);
    if (error == ESP_OK) initialize_table(&progress_table);
    return error == ESP_OK;
}
