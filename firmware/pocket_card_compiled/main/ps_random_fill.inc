// Included inside a generated kernel only for an isolated, single-cell
// [Property] -> [random Property] rule with two choices in one layer.
// The compiler selects the matching tiles in the usual scan order.
static inline unsigned pocket_binary_choice(RandomState& rng) {
    const unsigned first = compact_turn_next_random_byte_0(rng);
    // Keep the native binary64 rounding just below the halfway point.
    // All other first bytes determine the choice without a conversion.
    if (first == 127) {
        uint64_t draw = first;
        for (int i = 1; i < 7; ++i) draw = (draw << 8) | compact_turn_next_random_byte_0(rng);
        return static_cast<double>(draw) >= 0x1p55;
    }
    for (int i = 1; i < 7; ++i) (void)compact_turn_next_random_byte_0(rng);
    return first >> 7;
}

static bool pocket_random_fill(LevelDimensions dimensions, PersistentLevelState& levelState,
                               Scratch& scratch, const int32_t (&choices)[2],
                               MaskWord layerMask, MaskWord movementMask) {
    static_assert(compact_turn_object_stride_0 == 1 && compact_turn_movement_stride_0 == 1);
    auto& matches = scratch.singleRowMatchScratch;
    const size_t count = matches.size();
    const MaskWord options[] = {maskBit(choices[0]), maskBit(choices[1])};
    // Reuse the match vector's capacity across turns. Store just the changing
    // layer after the tile indices. A cleared movement also forces another pass.
    matches.resize(2 * count);
    bool changed = false;
    for (size_t i = 0; i < count; ++i) {
        const auto tile = matches[i];
        matches[count + i] = *compact_turn_cell_objects_0(levelState, tile) & layerMask;
        auto* movement = compact_turn_cell_movements_0(scratch, tile);
        if (*movement & movementMask) {
            const MaskWord before = *movement;
            *movement &= ~movementMask;
            compact_turn_note_movement_cell_written_0(dimensions, scratch, tile, &before, movement);
            changed = true;
        }
    }
    // Every replacement still matches. Preserve the exact random sequence,
    // first unchanged pass and 200-pass cap, including a final return to the
    // original board. Only the final state is visible outside this group.
    bool anyChange = false;
    for (int pass = 0; pass < 200; ++pass) {
        for (size_t i = count; i < 2 * count; ++i) {
            const MaskWord next = options[pocket_binary_choice(levelState.rng)];
            changed |= matches[i] != next;
            matches[i] = next;
        }
        if (!changed) break;
        anyChange = true;
        changed = false;
    }
    for (size_t i = 0; i < count; ++i) {
        const auto tile = matches[i];
        auto* cell = compact_turn_cell_objects_0(levelState, tile);
        const MaskWord before = *cell;
        *cell = (before & ~layerMask) | matches[count + i];
        if (*cell != before)
            compact_turn_note_replacement_object_cell_written_0(dimensions, scratch, tile, &before, cell);
    }
    matches.resize(count);
    return anyChange;
}
