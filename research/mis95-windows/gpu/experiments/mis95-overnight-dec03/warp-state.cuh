// One warp cooperates on the state of one active successor.
__global__ void restore_warp(Layout layout, Query* queries, u32* states, u32* ops,
    const u32* pristine, const u32* keys, const u32* packed, u32 kw,
    u32 capacity, u32 count, u32 parents, u32 actions) {
    const u32 task = blockIdx.x, tid = threadIdx.x, slots = parents * 5;
    if (task >= count * slots) return;
    const u32 qi = task / slots, a = task % slots;
    auto& query = queries[qi];
    if (tid == 0) ops[task] = nil;
    if (query.status != Running || (query.stage == Root ? a != 0 :
        a >= query.batch_count * 5 || a % 5 >= actions)) return;
    auto& lane = query.lanes[a];
    if (lane.phase != Execute) return;
    const u32 fresh = __shfl_sync(0xffffffffu, tid == 0 ? lane.fresh : 0u, 0);
    if (fresh) {
        const u32 os = layout.CELL_CAP * layout.OBJ_WORDS, ms = layout.CELL_CAP * layout.MOV_WORDS;
        const u32* root = pristine + size_t(qi) * kw;
        const bool compact = layout.compact_nodes && fresh != 2 && query.stage != Root;
        const u32 stride = compact ? 8 + os : kw;
        const u32* key = fresh == 2 ? packed + size_t(task) * kw :
            query.stage == Root ? root : keys + (size_t(qi) * capacity + search_parent(query,a)) * stride;
        const u32* rng = (compact ? root : key) + 8;
        const u32* objects = key + (compact ? 8 : 72);
        const u32* restart = (compact ? root : key) + 72 + os + ms;
        u32* state = states + size_t(task) * layout.STATE_WORDS;
        for (u32 j = tid; j < 128; j += 32) state[j] = 0;
        __syncwarp();
        if (tid == 0) {
            state[4]=key[0]; state[5]=key[1]; state[8]=key[2]; state[71]=key[3];
            state[70]=key[4]; state[6]=key[5]; state[7]=key[6];
        }
        for (u32 j = tid; j < 256; j += 32) state[128+j] = (rng[j/4] >> (8*(j%4))) & 255u;
        for (u32 j = tid; j < os; j += 32) {
            state[layout.BOARD+j] = objects[j];
            state[layout.RESTART_BOARD+j] = restart[j];
        }
        for (u32 j = tid; j < ms; j += 32) state[layout.MOVEMENTS+j] = compact ? 0 : key[72+os+j];
        if (tid == 0) lane.fresh = 0;
    }
    if (tid == 0) ops[task] = lane.op;
}

__global__ void pack_warp(Layout layout, const u32* pristine, u32 slots,
    const u32* states, const u32* ops, u32* status, u32* packed,
    uint64_t* hashes, u32 kw, u32 count, uint64_t mask) {
    const u32 task = blockIdx.x, tid = threadIdx.x;
    if (task >= count || ops[task] == nil || status[task] != 1) return;
    const u32* state = states + size_t(task) * layout.STATE_WORDS;
    u32* key = packed + size_t(task) * kw;
    const u32* root = pristine + size_t(task/slots) * kw;
    const u32 os = layout.CELL_CAP * layout.OBJ_WORDS, ms = layout.CELL_CAP * layout.MOV_WORDS;
    if (tid == 0) {
        key[0]=state[4]; key[1]=state[5]; key[2]=state[8]; key[3]=state[71];
        key[4]=state[70]; key[5]=state[6]; key[6]=state[7]; key[7]=0;
    }
    bool valid = true;
    const bool check = layout.compact_nodes && !state[4] && !state[5];
    for (u32 j = tid; j < 64; j += 32) {
        const u32* p = state + 128 + 4*j;
        const u32 v = p[0] | p[1]<<8 | p[2]<<16 | p[3]<<24;
        key[8+j] = v;
        if (check) valid &= v == root[8+j];
    }
    for (u32 j = tid; j < ms; j += 32) {
        const u32 v = state[layout.MOVEMENTS+j];
        key[72+os+j] = v;
        if (check) valid &= v == 0;
    }
    for (u32 j = tid; j < os; j += 32) {
        key[72+j] = state[layout.BOARD+j];
        const u32 v = state[layout.RESTART_BOARD+j];
        key[72+os+ms+j] = v;
        if (check) valid &= v == root[72+os+ms+j];
    }
    if (!__all_sync(0xffffffffu,valid)) { if (tid == 0) status[task] = 2; return; }
    __syncwarp();
    if (layout.parallel_io == 1) {
        if (tid == 0) hashes[task] = hash_key(key,kw,mask);
        return;
    }
    // Hashes select a bucket only. Exact state equality decides every match.
    uint64_t h = 0;
    for (u32 j = tid; j < kw; j += 32) {
        uint64_t v = (uint64_t(j)<<32) | key[j];
        v ^= v>>30; v *= 0xbf58476d1ce4e5b9ull;
        v ^= v>>27; v *= 0x94d049bb133111ebull;
        h ^= v ^ (v>>31);
    }
    for (int offset=16;offset>0;offset/=2) h ^= __shfl_down_sync(0xffffffffu,h,offset);
    if (tid == 0) hashes[task] = h & mask;
}
