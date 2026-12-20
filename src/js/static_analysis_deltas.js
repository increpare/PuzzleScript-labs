'use strict';

function add(delta, name, amount) {
    if (name == null) return;
    const next = (delta.get(name) || 0) + amount;
    if (next) delta.set(name, next);
    else delta.delete(name);
}

// Each exclusive layer holds at most one object in a cell. Keep a negative
// guard distinct from an empty slot: "no Shard" still admits a Crystal.
function cellSlots(lhs, rhs, layers, rejectLayer) {
    const slots = new Map();
    const randomLayers = new Set();
    function slot(layer) {
        if (!slots.has(layer)) slots.set(layer, {
            required: null, absent: new Set(), cleared: new Set(),
            set: null, random: new Set(), preserved: false,
        });
        return slots.get(layer);
    }
    for (const [terms, before] of [[lhs, true], [rhs, false]]) {
        for (const term of terms) {
            if (term.ref.type === 'ellipsis') continue;
            const names = term.expanded_objects;
            if (!names?.length || names.some(name => !layers.has(name))) return null;
            if (term.kind === 'absent') {
                for (const name of names) {
                    const target = slot(layers.get(name));
                    (before ? target.absent : target.cleared).add(name);
                }
                continue;
            }
            const memberLayers = new Set(names.map(name => layers.get(name)));
            if (!before && term.kind === 'random_object') {
                for (const name of names) {
                    const layer = layers.get(name);
                    randomLayers.add(layer);
                    slot(layer).random.add(name);
                }
                continue;
            }
            if (term.kind !== 'present' || memberLayers.size !== 1) {
                // A captured cross-layer alias may clear a source or overwrite
                // a sink. Do not lose independent constraints on other layers.
                for (const layer of memberLayers) rejectLayer(layer);
                continue;
            }
            const layer = layers.get(names[0]);
            const target = slot(layer);
            if (before) {
                if (target.required) rejectLayer(layer);
                target.required = names;
            } else if (term.ref.type === 'object' && names.length === 1) {
                if (target.set !== null || target.preserved) rejectLayer(layer);
                target.set = names[0];
            } else if (term.ref.type === 'object_set' && lhs.some(left =>
                left.kind === 'present' && left.ref.type === 'object_set' && left.ref.source === term.ref.source)) {
                // A local, unexpanded property on both sides preserves the
                // captured object. It does not set every bit of its mask.
                if (target.set !== null || target.preserved) rejectLayer(layer);
                target.preserved = true;
            } else {
                rejectLayer(layer);
            }
        }
    }
    // All random terms in one cell supply a single pooled draw. A draw across
    // layers cannot be modelled as an independent set in each destination.
    for (const layer of randomLayers) {
        const target = slots.get(layer);
        if (randomLayers.size > 1 || target.set !== null || target.preserved) rejectLayer(layer);
    }
    for (const [layer, target] of slots) {
        if (target.required) {
            target.required = target.required.filter(name => !target.absent.has(name));
            if (!target.required.length) {
                // Don't infer anything about writes on other layers from a
                // contradictory or incompletely lowered guard.
                rejectLayer(layer);
                target.required = null;
            }
        }
        target.writes = target.set !== null || target.random.size > 0
            || (target.required !== null && !target.preserved) || target.cleared.size > 0;
    }
    return slots;
}

function mayCoincide(left, right, psTagged) {
    for (const [layer, a] of left) {
        const b = right.get(layer);
        if (!b || !psTagged.collision_layers[layer]?.tags.layer_exclusivity_proved) continue;
        if (a.required && !a.required.some(name => !b.absent.has(name) &&
            (!b.required || b.required.includes(name)))) return false;
        if (b.required && b.required.every(name => a.absent.has(name))) return false;
    }
    return true;
}

// Constraints for ONE matched tuple, after its ordered replacements. The
// engine rechecks later overlapping tuples before applying them. Within a
// tuple distinct cells of a row cannot alias, even with an ellipsis. Cells
// from different rows can alias and all their guards see the original board.
//
// A weight must be zero on unknown names and annihilate delta AND each
// alternativeDeltas vector, either exactly or modulo the requested modulus.
// Each alternative varies one local choice in the full reference vector.
// Their differences span simultaneous changes, so no Cartesian product is
// needed. Missing keys mean zero, including exact cancellations.
function countDeltaConstraints(psTagged, rule,
    layers = new Map(psTagged.objects.map(object => [object.name, object.layer]))) {
    const delta = new Map();
    const unknown = new Set();
    const alternativeDeltas = [];
    const result = { delta, unknown, alternativeDeltas };
    if (!rule.rhs.length) return result; // Commands alone have no cell writes.

    const rejected = new Set();
    const rejectLayer = layer => rejected.add(layer);
    const cells = [];
    function unsupported() {
        for (const name of layers.keys()) unknown.add(name);
        return result;
    }
    if (rule.lhs.length !== rule.rhs.length) return unsupported();
    for (const [row, lhs] of rule.lhs.entries()) {
        const rhs = rule.rhs[row];
        if (lhs.length !== rhs.length) return unsupported();
        for (const [index, before] of lhs.entries()) {
            const slots = cellSlots(before, rhs[index], layers, rejectLayer);
            if (slots === null) return unsupported();
            for (const [layer] of slots) {
                if (!psTagged.collision_layers[layer]?.tags.layer_exclusivity_proved) rejectLayer(layer);
            }
            if (row > 0) {
                for (const earlier of cells) {
                    if (earlier.row === row || !mayCoincide(earlier.slots, slots, psTagged)) continue;
                    for (const [layer, target] of slots) {
                        if (target.writes && earlier.slots.get(layer)?.writes) rejectLayer(layer);
                    }
                }
            }
            cells.push({ row, slots });
        }
    }
    if (rejected.size) {
        for (const [name, layer] of layers) if (rejected.has(layer)) unknown.add(name);
    }

    const choices = [];
    for (const { slots } of cells) {
        for (const [layer, target] of slots) {
            if (rejected.has(layer) || !target.writes) continue;
            const { required, absent, cleared, set, random, preserved } = target;
            if (required) {
                // Dropping a matched layer clears it even when the RHS names
                // only an unrelated "no" term. Concrete sets win over clears.
                choices.push({ sign: -1, names: required.map(name =>
                    preserved && !cleared.has(name) ? null : name) });
            } else {
                const erased = set !== null || random.size ? psTagged.collision_layers[layer].objects : cleared;
                for (const name of erased) if (!absent.has(name)) unknown.add(name);
            }
            if (set !== null) add(delta, set, 1);
            if (random.size) choices.push({ sign: 1, names: [...random] });
        }
    }
    for (const { sign, names } of choices) add(delta, names[0], sign);
    for (const name of unknown) delta.delete(name);
    for (const { sign, names } of choices) {
        const base = unknown.has(names[0]) ? null : names[0];
        for (const other of new Set(names.map(name => unknown.has(name) ? null : name))) {
            if (other === base) continue;
            const alternative = new Map(delta);
            add(alternative, base, -sign);
            add(alternative, other, sign);
            alternativeDeltas.push(alternative);
        }
    }
    return result;
}

module.exports = { countDeltaConstraints };
