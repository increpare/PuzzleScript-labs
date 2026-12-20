'use strict';

const { countDeltaConstraints } = require('./static_analysis_deltas');

// Bound discovery on large games with many simultaneous transformations.
// The verifier always uses the complete set of rule outcomes.
const MAX_TERMS = 8;
const MAX_WEIGHT = 16;
const MAX_COMBINATIONS = 4096;

function gcd(a, b) {
    while (b) [a, b] = [b, a % b];
    return a;
}

function dot(weights, counts) {
    let value = 0;
    for (const [object, coefficient] of weights) value += coefficient * (counts.get(object) || 0);
    return value;
}

function constraints(tagged, rules) {
    const layers = new Map(tagged.objects.map(o => [o.name, o.layer]));
    const forbidden = new Set(tagged.objects.filter(o =>
        !tagged.collision_layers[o.layer]?.tags.layer_exclusivity_proved).map(o => o.name));
    const rows = [];
    for (const rule of rules) {
        if (!rule.tags.object_mutating) continue;
        const { delta, alternativeDeltas, unknown } = countDeltaConstraints(tagged, rule, layers);
        for (const name of unknown) forbidden.add(name);
        for (const counts of [delta, ...alternativeDeltas]) {
            if (counts.size) rows.push({ counts, rule: rule.id });
        }
    }
    // With an unknown delta only a zero coefficient is safe. Keep all other
    // coordinates of the very same rule, even when only one remains.
    const affected = new Map();
    for (const row of rows) {
        for (const name of row.counts.keys()) {
            if (forbidden.has(name)) continue;
            if (!affected.has(name)) affected.set(name, []);
            affected.get(name).push(row);
        }
    }
    return { rows, affected };
}

function combine(a, b, parity) {
    const weights = new Map();
    for (const [vector, scale] of [[a.weights, Math.abs(b.change)], [b.weights, Math.abs(a.change)]]) {
        for (const [name, coefficient] of vector) {
            const value = (weights.get(name) || 0) + coefficient * scale;
            if (!Number.isSafeInteger(value)) return null;
            if (parity && value % 2 === 0) weights.delete(name);
            else weights.set(name, parity ? 1 : value);
        }
    }
    if (!weights.size || weights.size > MAX_TERMS) return null;
    // Divide out common factors before applying the coefficient bound.
    const factor = [...weights.values()].reduce(gcd);
    for (const [name, value] of weights) {
        if (value / factor > MAX_WEIGHT) return null;
        weights.set(name, value / factor);
    }
    return weights;
}

// Start from individual counts. Pair opposite changes in the ratio that
// cancels them. A pure gain or loss cannot suggest a positive cancellation,
// but may turn a weighted equality into a congruence, so leave those rows
// for verification. Over F2, eliminate odd changes using one odd pivot.
function discover(rows, names, parity) {
    // Index surviving vectors by object. A local substitution only
    // requires revisiting the candidates that mention one of its objects.
    const vectors = new Map();
    let order = 0;
    const index = new Map(names.map(name => [name, new Set()]));
    function insert(weights) {
        vectors.set(weights, order++);
        for (const name of weights.keys()) index.get(name).add(weights);
    }
    for (const name of names) insert(new Map([[name, 1]]));
    let budget = MAX_COMBINATIONS;
    for (const { counts } of rows) {
        const touched = new Set(), positive = [], negative = [];
        for (const name of counts.keys()) {
            for (const weights of index.get(name) || []) touched.add(weights);
        }
        // Choose pivots in discovery order (singletons first), independently
        // of the order of terms in a cell or of the sparse index traversal.
        for (const weights of [...touched].sort((a, b) => vectors.get(a) - vectors.get(b))) {
            const change = dot(weights, counts);
            if (parity ? change % 2 === 0 : change === 0) continue;
            if (parity ? positive.length === 0 : change > 0) positive.push({ weights, change });
            else negative.push({ weights, change });
        }
        if (!parity && (!positive.length || !negative.length)) continue;
        for (const { weights } of positive.concat(negative)) {
            vectors.delete(weights);
            for (const name of weights.keys()) index.get(name).delete(weights);
        }
        const seen = new Set();
        pairs: for (const a of positive) {
            for (const b of negative) {
                if (--budget < 0) break pairs;
                const weights = combine(a, b, parity);
                if (!weights) continue;
                // A sum containing an already conserved subset cannot be
                // support-minimal. Discard it to avoid reporting mixtures.
                if (!parity && containsSmallerSupport(weights, index)) continue;
                const key = JSON.stringify([...weights.keys()].sort().map(k => [k, weights.get(k)]));
                if (seen.has(key)) continue;
                seen.add(key);
                insert(weights);
            }
        }
        if (!vectors.size) break;
    }
    return vectors.keys();
}

function containsSmallerSupport(weights, index) {
    for (const name of weights.keys()) {
        for (const other of index.get(name)) {
            if (other.size < weights.size && [...other.keys()].every(k => weights.has(k))) return true;
        }
    }
    return false;
}

function deriveConservationFacts(tagged, rules, fact) {
    const { rows, affected } = constraints(tagged, rules);
    const names = [...affected.keys()].sort();
    const weighted = [], modular = [], seen = new Set();
    const levels = tagged.levels.filter(l => l.kind === 'level' && l.object_counts);
    function verify(weights) {
        // Only disjoint rows have been omitted here. The GCD is zero for
        // exact conservation, one for no residue, or the largest valid modulus.
        const relevant = new Set();
        for (const name of weights.keys()) for (const row of affected.get(name)) relevant.add(row);
        let modulus = 0;
        for (const { counts } of relevant) {
            const change = dot(weights, counts);
            if (!Number.isSafeInteger(change)) return;
            modulus = gcd(modulus, Math.abs(change));
            if (modulus === 1) return;
        }
        const exact = modulus === 0;
        // Unit sums already have their own family. Avoid noncanonical
        // residues, e.g. 2·Crystal + Shard mod 2 is just Shard mod 2.
        if (exact && [...weights.values()].every(n => n === 1)) return;
        if (!exact && [...weights.values()].some(n => n >= modulus)) return;
        const objects = [...weights.keys()].sort();
        const terms = objects.map(object => ({ object, coefficient: weights.get(object) }));
        const key = JSON.stringify(terms);
        if (seen.has(key)) return;
        seen.add(key);
        const invariant = exact ? 'weighted_count' : 'count_modulo';
        const value = { invariant, terms, levels: [] };
        if (!exact) value.modulus = modulus;
        for (const level of levels) {
            const sum = terms.reduce((n, t) => n + t.coefficient * (level.object_counts[t.object] || 0), 0);
            if (!Number.isSafeInteger(sum)) return;
            value.levels.push({ level_index: level.index, value: exact ? sum : sum % modulus });
        }
        const family = exact ? 'weighted_count_invariants' : 'modular_count_invariants';
        const id = invariant + '_' + terms.map(t => t.coefficient + '*' + t.object).join('+') + (exact ? '' : '%' + modulus);
        const results = exact ? weighted : modular;
        results.push(fact(family, id, 'proved', {
            subjects: { objects }, value,
            proof: ['exclusive_collision_layer', 'all_rule_count_alternatives_checked',
                exact ? 'weighted_delta_zero' : 'every_delta_divisible_by_modulus'],
            evidence: [...new Set([...relevant].map(row => row.rule))].sort(),
        }));
    }
    for (const name of names) verify(new Map([[name, 1]]));
    for (const parity of [false, true]) {
        for (const weights of discover(rows, names, parity)) {
            if (weights.size > 1) verify(weights);
        }
    }
    return { weighted, modular };
}

module.exports = { deriveConservationFacts };
