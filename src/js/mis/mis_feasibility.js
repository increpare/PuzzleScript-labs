'use strict';

const { spatialDeficit } = require('./mis_spatial');

// A necessary condition for winning, evaluated before projection into the
// solver model. A null result always hands the board to the ordinary solver.
// Neither authored counts nor the inferred piece shapes are premises.
function compileGoalPlan(model, state, report, bounds, sums) {
    if (!state.winconditions?.length || report.ps_tagged.game.tags.has_random) return null;
    for (const groups of [state.rules, state.lateRules]) {
        for (const group of groups || []) for (const rule of group) {
            if (rule.randomRule || rule.commands?.some(command => command[0] === 'win')) return null;
        }
    }
    const names = new Map();
    for (const object of report.ps_tagged.objects) {
        const original = model.objects[object.id];
        if (!original || original.name !== object.canonical_name || original.layer !== object.layer
            || names.has(object.name)) return null;
        names.set(object.name, object.id);
    }
    if (names.size !== model.objectCount) return null;
    const transport = Array(model.objectCount).fill(null);
    for (const bound of bounds) {
        const id = names.get(bound.object);
        if (id === undefined) continue;
        transport[id] = { fixed: bound.fixed, row: bound.row, column: bound.column, adjacent: bound.adjacent,
            barriers: bound.fixed ? [] : bound.barriers.map(n => names.get(n)).filter(i => i !== undefined) };
    }
    const totals = [];
    for (const sum of sums) {
        const terms = sum.terms.map(t => ({ id: names.get(t.object), weight: t.coefficient }));
        if (terms.length && terms.every(t => t.id !== undefined && Number.isSafeInteger(t.weight) && t.weight > 0)) {
            totals.push({ terms, modulus: sum.modulus });
        }
    }
    // Read the engine's masks, including the two AND flags. The display
    // text and static report alone cannot disambiguate AND from OR here.
    function side(mask, aggregate) {
        const ids = [];
        for (let id = 0; id < model.objectCount; id++) if (mask.get(id)) ids.push(id);
        const all = !!aggregate && ids.length > 1;
        const fixed = ids.every(id => transport[id]?.fixed);
        const conserved = ids.every(id => transport[id]);
        const oneLayer = new Set(ids.map(id => model.objects[id].layer)).size === 1;
        const expressions = [];
        if (!all) for (const [index, sum] of totals.entries()) {
            const inside = sum.terms.filter(t => ids.includes(t.id));
            if (!inside.length) continue;
            // Each occupied tile accounts for at most this much conserved
            // material. Across layers several terms can occupy one tile.
            const layers = new Map();
            for (const { id, weight } of inside) {
                const layer = model.objects[id].layer;
                layers.set(layer, Math.max(layers.get(layer) || 0, weight));
            }
            expressions.push({ index,
                lower: inside.length === sum.terms.length ? [...layers.values()].reduce((a, b) => a + b, 0) : 0,
                upper: !sum.modulus && inside.length === ids.length ? Math.min(...inside.map(t => t.weight)) : 0 });
        }
        const label = ids.map(id => model.objects[id].display).join(all ? ' and ' : ' or ');
        return { ids, all, fixed, conserved, oneLayer, expressions, label };
    }
    // Drop goals whose bounds can never contradict them. A conserved
    // background alone should not trigger an extra scan of every board.
    const hasMinimum = side => side.fixed || (side.conserved && !side.all) || side.expressions.some(e => e.lower);
    const hasMaximum = side => side.conserved || side.expressions.some(e => e.upper);
    const goals = [];
    for (const [q, a, b, line, andA, andB] of state.winconditions) {
        const left = side(a, andA), right = side(b, andB);
        if (!left.ids.length || !right.ids.length) continue;
        const plain = !right.all && right.ids.length === model.objectCount;
        if (q === 1 && (plain || !hasMinimum(left) || !hasMaximum(right))) continue;
        if (q === 0 && !hasMaximum(left) && (plain || !hasMaximum(right))) continue;
        if (q === -1 && (!hasMinimum(left) || (!plain && !hasMinimum(right)))) continue;
        goals.push({ q, line, left, right: plain ? null : right });
    }
    const canRepair = goals.some(({ q, left, right }) => q === 1 && right
        && left.fixed !== right.fixed && left.conserved && right.conserved
        && !left.all && !right.all && (left.fixed || left.oneLayer));
    return goals.length ? { goals, transport, totals, canRepair } : null;
}

// Collect all occurrence lists in one pass. Malformed boards (including
// stray high bits in the last word) invalidate the layer proof assumptions.
function indexBoard(model, board) {
    const { w, h, cells } = board;
    const { stride, objects, objectCount, backgroundLayer, layerCount } = model;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w * h > 65536
        || cells?.length !== w * h * stride) return null;
    const positions = Array.from({ length: objectCount }, () => []);
    const seen = new Int32Array(layerCount).fill(-1);
    for (let tile = 0; tile < w * h; tile++) {
        for (let word = 0; word < stride; word++) {
            let bits = cells[tile * stride + word];
            if (!Number.isInteger(bits) || bits < -2147483648 || bits > 0xffffffff) return null;
            while (bits) {
                const id = (word << 5) + 31 - Math.clz32(bits & -bits);
                const layer = objects[id]?.layer;
                if (!(layer >= 0 && layer < layerCount) || seen[layer] === tile) return null;
                seen[layer] = tile;
                positions[id].push(tile);
                bits &= bits - 1;
            }
        }
        if (seen[backgroundLayer] !== tile) return null;
    }
    return positions;
}

function fixedTiles(side, positions) {
    if (side.ids.length === 1) return positions[side.ids[0]];
    if (!side.all) return Array.from(new Set(side.ids.flatMap(id => positions[id])));
    let matches = positions[side.ids[0]];
    for (const id of side.ids.slice(1)) {
        const here = new Set(positions[id]);
        matches = matches.filter(tile => here.has(tile));
    }
    return matches;
}

function limits(side, positions, values, size) {
    if (side.fixed) {
        const tiles = fixedTiles(side, positions);
        return { min: tiles.length, max: tiles.length, tiles };
    }
    const limit = { min: 0, max: size };
    if (side.conserved) {
        const counts = side.ids.map(id => positions[id].length);
        const total = counts.reduce((a, b) => a + b, 0);
        if (side.all) limit.max = Math.min(...counts);
        else {
            limit.min = side.oneLayer ? total : Math.max(...counts);
            limit.max = Math.min(total, size);
        }
    }
    for (const { index, lower, upper } of side.expressions) {
        const value = values[index];
        // Non-negative weights imply that a nonzero residue also supplies
        // a lower bound. A residue never provides an upper bound.
        if (lower && Math.ceil(value / lower) > limit.min) {
            limit.min = Math.ceil(value / lower);
            limit.lower = index;
        }
        if (upper && Math.floor(value / upper) < limit.max) {
            limit.max = Math.floor(value / upper);
            limit.upper = index;
        }
    }
    return limit;
}

function checkFeasibility(model, plan, board) {
    if (!plan || !board) return null;
    const positions = indexBoard(model, board);
    if (!positions) return null;
    const values = [];
    for (const { terms, modulus } of plan.totals) {
        let n = 0;
        for (const { id, weight } of terms) n += weight * positions[id].length;
        if (!Number.isSafeInteger(n)) return null;
        values.push(modulus ? n % modulus : n);
    }
    const size = board.w * board.h;
    // All moving types in one layer share the same permanent blockers.
    // Expand their positions once, even when a property has many members.
    const walls = new Map();
    function supply(id) {
        const bounds = plan.transport[id];
        const layer = model.objects[id].layer;
        if (!bounds.fixed && !walls.has(layer)) {
            walls.set(layer, bounds.barriers.flatMap(i => positions[i]));
        }
        return { ...bounds, tiles: positions[id], barriers: bounds.fixed ? [] : walls.get(layer) };
    }
    for (const { q, left, right, line } of plan.goals) {
        const a = limits(left, positions, values, size);
        const b = right && limits(right, positions, values, size);
        function deficit(message, index) {
            let kind = 'count';
            if (index !== undefined) {
                const { terms, modulus } = plan.totals[index];
                kind = modulus ? 'modular' : 'weighted';
                const formula = terms.map(t => (t.weight === 1 ? '' : t.weight + '×') + model.objects[t.id].display).join(' + ');
                message += ' ' + formula + (modulus ? ' mod ' + modulus : '') + ' stays at ' + values[index] + '.';
            }
            return { kind, line, message: 'Line ' + line + ' — ' + message };
        }
        if (q === -1) {
            if (!b && a.min) return deficit('At least ' + a.min + (a.min === 1 ? ' tile' : ' tiles') +
                ' must contain ' + left.label + ', but none may remain.', a.lower);
            if (b && a.min + b.min > size) return deficit(left.label + ' and ' + right.label + ' cannot fit on disjoint tiles.', a.lower ?? b.lower);
        } else if (q === 0) {
            if (!a.max) return deficit('The level needs ' + left.label + ', but none can appear.', a.upper);
            if (b && !b.max) return deficit('The level needs ' + right.label + ', but none can appear.', b.upper);
        } else if (q === 1 && b) {
            if (a.min > b.max) {
                return deficit('At least ' + a.min + ' ' + left.label + (a.min === 1 ? ' tile' : ' tiles') +
                    ' must be covered. ' + right.label + ' can cover at most ' + b.max + '.', b.upper ?? a.lower);
            }
            if (!a.max) continue; // ALL over an empty subject succeeds.
            // Fixed subjects need one distinct resource per tile. Conversely,
            // moving subjects on one exclusive layer each need their own
            // fixed target. Cross-layer OR subjects may share a target.
            const reverse = !left.fixed;
            const moving = reverse ? left : right;
            const demands = reverse ? b.tiles : a.tiles;
            if (!demands || !moving.conserved || moving.all || (reverse && !moving.oneLayer)) continue;
            const supplies = moving.ids.filter(id => positions[id].length).map(supply);
            const gap = spatialDeficit(board, supplies, demands, reverse);
            if (gap) {
                const x = Math.floor(gap.example / board.h) + 1, y = gap.example % board.h + 1;
                const location = '(' + x + ', ' + y + ')';
                const message = gap.need === 1
                    ? (reverse ? 'The ' + left.label + ' at ' + location + ' cannot reach any ' + right.label + '.'
                        : 'No ' + right.label + ' can reach the ' + left.label + ' at ' + location + '.')
                    : gap.need + ' required ' + left.label + ' tiles, including ' + location + ', have only ' +
                        gap.available + ' reachable ' + right.label + (gap.available === 1 ? ' placement.' : ' placements.');
                return { kind: 'region', line, ...gap, message: 'Line ' + line + ' — ' + message };
            }
        }
    }
    return null;
}

// Intercept the original generator's assessment request after deduplication
// and its transform gate, before dispatch to JS, WASM, CPU or CUDA. This
// preserves the generator's budgeting, retries, counters and async adapter.
function createCheckedGenerator(generator, options, plan) {
    if (!plan) return generator.create(options);
    const backend = options.backend;
    const stats = { goalChecked: 0, goalRejected: 0 };
    const checked = generator.create({ ...options, backend: {
        ...backend,
        assess(board, limits) {
            if (options.gate && !limits.facts) return backend.assess(board, limits);
            stats.goalChecked++;
            const issue = checkFeasibility(options.model, plan, board);
            if (!issue) return backend.assess(board, limits);
            stats.goalRejected++;
            stats.goalReason = issue.message;
            return { status: 'unsolvable', expanded: 0, ms: 0 };
        },
    } });
    const generatorStats = checked.stats;
    checked.stats = () => ({ ...generatorStats(), ...stats });
    return checked;
}

module.exports = { compileGoalPlan, checkFeasibility, createCheckedGenerator };
