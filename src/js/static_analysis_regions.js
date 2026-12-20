'use strict';

// Prove regional counts by separating the rule's cell replacements from the
// engine's subsequent one-cell movement. Neither phase may cross the region.
// The global count and collision-layer proofs are prerequisites, not enough
// on their own: a count-preserving replacement can teleport an object.
function transportBounds(psTagged, helpers, forGeneration = false) {
    const { playerObjectNameSet, movementBitsForName, lhsCellExcludesObject, cellObjectWrites } = helpers;
    const players = playerObjectNameSet(psTagged);
    const cardinal = movementBitsForName('orthogonal');
    const danglingLayers = new Set();
    const bounds = new Map(psTagged.objects.map(object => [object.name, {
        object, directions: players.has(object.name) ? cardinal : 0,
        inherits: false, transferred: false, adjacent: true, known: true,
        evidence: new Set(),
    }]));
    for (const section of psTagged.rule_sections) for (const group of section.groups) for (const rule of group.rules) {
        if (!rule.rhs.length) continue;
        if (rule.summary.lhs_terms.concat(rule.summary.rhs_terms).some(term =>
            term.ref.type !== 'ellipsis' && !term.expanded_objects.length)) return new Map();
        // A bare RHS "no X" can delete X without clearing the movement
        // bits. A preserved property can also assign movement to a slot
        // vacated by an earlier overlapping row, without restoring X. Keep
        // a layer-wide cover for dynamic writes and ambiguous clears. An
        // ordinary concrete [ X ] -> [ ] clears the whole movement slot.
        for (const term of rule.summary.rhs_terms.concat(rule.summary.lhs_present)) {
            if (term.kind === 'present' && term.ref.type !== 'object_set') continue;
            for (const name of term.expanded_objects) danglingLayers.add(bounds.get(name).object.layer);
        }
        for (const term of rule.summary.rhs_movement) {
            const bits = movementBitsForName(term.movement) & cardinal;
            if (!bits) continue;
            for (const name of term.expanded_objects) {
                const bound = bounds.get(name);
                bound.directions |= bits;
                bound.evidence.add(rule.id);
            }
        }
        if (forGeneration) {
            // Generation needs a proof for every legal placement. Inspect
            // even identity and inactive replacements for implicit layer
            // clears, and do not net conflicting writes across matches.
            for (const { object } of helpers.ruleOverlapWriteConflicts(psTagged, rule)) {
                bounds.get(object).known = false;
            }
        } else if (!rule.tags.object_mutating) continue;
        if (rule.lhs.length !== rule.rhs.length) return new Map();
        for (const [row, lhsRow] of rule.lhs.entries()) {
            const rhsRow = rule.rhs[row];
            if (lhsRow.length !== rhsRow.length) return new Map();
            const changes = new Map();
            for (const [index, lhs] of lhsRow.entries()) {
                const rhs = rhsRow[index];
                // Include implicit erasures when another object takes over
                // this collision layer, even if the target is never named.
                const { sets, clears } = cellObjectWrites(psTagged, lhs, rhs);
                for (const name of new Set([...sets, ...clears])) {
                    const bound = bounds.get(name);
                    if (!bound.known) continue;
                    const present = lhs.some(term => term.kind === 'present'
                        && term.ref.type === 'object' && term.ref.name === name);
                    const excluded = lhsCellExcludesObject(psTagged, lhs, name);
                    const outputs = rhs.filter(term => (term.kind === 'present' || term.kind === 'random_object')
                        && term.expanded_objects.includes(name));
                    const definiteSet = outputs.length === 1 && outputs[0].kind === 'present'
                        && outputs[0].ref.type === 'object';
                    // A conditional property/random choice or unknown old
                    // occupancy cannot be assigned a definite local delta.
                    if (present === excluded || (sets.has(name) ? !definiteSet : outputs.length > 0)) {
                        bound.known = false;
                        continue;
                    }
                    const delta = Number(sets.has(name)) - Number(present);
                    if (!delta) continue;
                    if (forGeneration && !rule.tags.solver_state_active) {
                        // The count proof did not include this replacement.
                        bound.known = false;
                        continue;
                    }
                    if (delta > 0 && outputs[0].movement === null) bound.inherits = true;
                    if (!changes.has(name)) changes.set(name, []);
                    changes.get(name).push({ index, delta });
                }
            }
            for (const [name, cells] of changes) {
                const bound = bounds.get(name);
                // Distinct pattern rows have independent origins. They can
                // even overlap, so never net a source against a remote sink.
                const axis = ['left', 'right'].includes(rule.direction) ? 'horizontal'
                    : ['up', 'down'].includes(rule.direction) ? 'vertical' : null;
                if (!axis || rule.lhs.length !== 1 || cells.reduce((n, cell) => n + cell.delta, 0) !== 0) {
                    bound.known = false;
                    continue;
                }
                bound.transferred = true;
                bound.directions |= movementBitsForName(axis);
                bound.evidence.add(rule.id);
                // Every changed cell holds the target before or after and
                // therefore cannot be a permanent barrier. A run of adjacent
                // such cells is connected. A gap (including ...) could hide
                // a barrier, so each run must balance independently.
                let net = 0, previous = -1;
                for (const { index, delta } of cells) {
                    if (index !== previous + 1 && net !== 0) bound.adjacent = false;
                    net += delta;
                    previous = index;
                }
            }
        }
    }

    // Bits live on the layer. Both an unannotated replacement and a mover
    // stepping into a vacated cell may inherit a sibling's prior assignment.
    // Resolution revisits moving cells, so the latter can move twice.
    for (const layer of psTagged.collision_layers) {
        const members = layer.objects.map(name => bounds.get(name));
        const possible = members.reduce((bits, member) => bits | member.directions, 0);
        for (const member of members) {
            if (member.inherits || (member.directions && danglingLayers.has(layer.id))) {
                member.directions |= possible;
            }
        }
    }
    return bounds;
}

// These constraints do not depend on the authored board or any of its
// counts. The caller must establish one occupant per layer in the proposed
// start and compute its own component labels from the permanent barriers.
function deriveGenerationBounds(tagged, counts, helpers) {
    const proved = new Map(counts.filter(item => item.family === 'count_layer_invariants'
        && item.status === 'proved' && item.blockers.length === 0 && item.subjects.objects?.length === 1)
        .map(item => [item.id, item.subjects.objects[0]]));
    const bounds = transportBounds(tagged, helpers, true);
    const eligible = [...bounds.values()].filter(({ object, known }) => {
        const layer = tagged.collision_layers[object.layer];
        return known && layer.tags.layer_exclusivity_proved === true
            && layer.exclusivity_analysis.blockers.length === 0
            && object.tags.quantity?.never_increases && object.tags.quantity.never_decreases
            && proved.get(`object_${object.name}_count_preserved`) === object.name;
    });
    const fixedObjects = new Set(eligible.filter(({ object, directions, transferred }) =>
        !directions && !transferred && object.tags.static === true
        && proved.get(`object_${object.name}_static`) === object.name).map(bound => bound.object.name));
    const horizontal = helpers.movementBitsForName('horizontal');
    const vertical = helpers.movementBitsForName('vertical');
    const results = [];
    for (const { object, directions, adjacent } of eligible) {
        const fixed = fixedObjects.has(object.name);
        if (!fixed && !directions) continue;
        results.push({
            object: object.name,
            fixed,
            row: !(directions & vertical),
            column: !(directions & horizontal),
            adjacent,
            barriers: tagged.collision_layers[object.layer].objects
                .filter(name => name !== object.name && fixedObjects.has(name)),
        });
    }
    return results;
}

function connectedRegions(level, barriers, cells) {
    const { width, height } = level;
    const regions = new Array(width * height).fill(null);
    for (const name of barriers) for (const cell of cells.get(name)) regions[cell] = -1;
    let count = 0;
    const pending = [];
    function visit(index) {
        if (regions[index] !== null) return;
        regions[index] = count;
        pending.push(index);
    }
    // PuzzleScript indexes cells by x * height + y. Only cardinal neighbors
    // are connected, and the bottom of a column never wraps into the next.
    for (let start = 0; start < regions.length; start++) {
        if (regions[start] !== null) continue;
        visit(start);
        while (pending.length) {
            const cell = pending.pop();
            if (cell >= height) visit(cell - height);
            if (cell + height < regions.length) visit(cell + height);
            if (cell % height > 0) visit(cell - 1);
            if (cell % height < height - 1) visit(cell + 1);
        }
        count++;
    }
    return { component_by_cell: regions, component_count: count, barriers };
}

function regionalCounts(board, name, size, indexForCell) {
    const counts = new Array(size).fill(0);
    for (const cell of board.cells.get(name) || []) counts[indexForCell(cell)]++;
    return { level_index: board.level.index, counts };
}

function deriveRegionalCountFacts(psTagged, state, helpers) {
    const { fact, movementBitsForName } = helpers;
    const bounds = transportBounds(psTagged, helpers);
    const eligible = Array.from(bounds.values()).filter(({ object, known }) => known
        && psTagged.collision_layers[object.layer].tags.layer_exclusivity_proved
        && object.tags.quantity.never_increases && object.tags.quantity.never_decreases);
    const targets = eligible.filter(({ object, directions }) => directions && !object.tags.static
        && !object.tags.present_in_no_levels);
    if (!targets.length) return [];
    const barriers = eligible.filter(({ object, directions, transferred }) =>
        object.tags.static && !directions && !transferred);
    const boards = psTagged.levels.filter(level => level.kind === 'level' && level.object_counts).map(level => {
        const source = state.levels[level.index];
        const cells = new Map();
        const present = targets.concat(barriers).filter(({ object }) => level.object_counts[object.name] > 0);
        for (const { object } of present) cells.set(object.name, []);
        for (let index = 0; index < source.n_tiles; index++) {
            const mask = source.getCell(index);
            for (const { object } of present) {
                if (mask.get(object.id)) cells.get(object.name).push(index);
            }
        }
        return { level, cells, partitions: new Map() };
    });
    const results = [];
    for (const { object, directions, adjacent, evidence } of targets) {
        const { name, layer } = object;
        function emit(invariant, levels, proof, partition) {
            const subjects = { objects: [name], layers: [layer] };
            const value = { invariant, levels };
            let id = `object_${name}_${invariant}`;
            if (partition) {
                const index = levels[0].level_index;
                subjects.levels = [index];
                id = `level_${index}_${id}`;
                Object.assign(value, partition);
            }
            results.push(fact('regional_count_invariants', id, 'proved', {
                subjects, value, evidence: Array.from(evidence),
                proof: ['exclusive_collision_layer', 'object_count_preserved', ...proof],
            }));
        }
        if (!(directions & movementBitsForName('vertical'))) {
            emit('row_count_preserved', boards.map(board => regionalCounts(board, name,
                board.level.height, cell => cell % board.level.height)), ['all_transports_horizontal']);
        }
        if (!(directions & movementBitsForName('horizontal'))) {
            emit('column_count_preserved', boards.map(board => regionalCounts(board, name,
                board.level.width, cell => Math.floor(cell / board.level.height))), ['all_transports_vertical']);
        }
        if (!adjacent) continue;
        for (const board of boards) {
            if (!board.cells.has(name)) continue;
            if (!board.partitions.has(layer)) {
                const names = barriers.map(b => b.object)
                    .filter(b => b.layer === layer && board.cells.has(b.name)).map(b => b.name);
                board.partitions.set(layer, names.length ? connectedRegions(board.level, names, board.cells) : null);
            }
            const partition = board.partitions.get(layer);
            if (!partition || partition.component_count < 2) continue;
            const counts = regionalCounts(board, name, partition.component_count, cell => partition.component_by_cell[cell]);
            emit('component_count_preserved', [counts],
                ['static_same_layer_barriers', 'cardinal_movement_and_balanced_adjacent_replacements'], partition);
        }
    }
    return results;
}

module.exports = { deriveRegionalCountFacts, deriveGenerationBounds };
