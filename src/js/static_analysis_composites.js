'use strict';

// Coordinates are ordered by level, then x, then y. A fixed translation
// preserves this order, so testing corresponding points is a full bijection.
// In particular no nearest-neighbor pairing is needed for touching copies.
function pointKey(point, dx = 0, dy = 0) {
    return `${point.level}:${point.x + dx}:${point.y + dy}`;
}

function translations(base, points) {
    if (!points.length || points.length % base.length) return null;
    const remaining = new Set(points.map(point => pointKey(point)));
    const offsets = [];
    // A role can occur several times in one unit. The first unmatched
    // occurrence has to be the first point of the next translated copy
    // of the anchor set. Subtract the whole copy before trying the next.
    for (const point of points) {
        if (!remaining.has(pointKey(point))) continue;
        const dx = point.x - base[0].x, dy = point.y - base[0].y;
        for (const anchor of base) {
            if (!remaining.delete(pointKey(anchor, dx, dy))) return null;
        }
        offsets.push({ dx, dy });
    }
    return offsets;
}

function connected(cells) {
    const seen = new Set([cells[0]]);
    for (const cell of seen) {
        for (const other of cells) {
            if (Math.abs(cell.dx - other.dx) + Math.abs(cell.dy - other.dy) === 1) seen.add(other);
        }
    }
    return seen.size === cells.length;
}

function authoredPositions(tagged, state) {
    const parts = new Map();
    for (const object of tagged.objects) {
        if (object.layer === state.backgroundlayer || object.tags.static !== false) continue;
        parts.set(object.name, { ...object, points: [], companions: new Set() });
    }
    // Same-cell partners must share an authored glyph. Their precise offsets
    // are verified separately, including when a role occurs several times.
    for (const property of tagged.properties) {
        if (property.kind !== 'aggregate') continue;
        const members = property.members.map(name => parts.get(name)).filter(Boolean);
        for (const part of members) for (const other of members) {
            if (part !== other && part.layer !== other.layer) part.companions.add(other);
        }
    }
    for (const [level, board] of state.levels.entries()) {
        if (board.message !== undefined) continue;
        for (let cell = 0; cell < board.n_tiles; cell++) {
            const mask = board.getCell(cell);
            for (const part of parts.values()) {
                if (!mask.get(part.id)) continue;
                part.points.push({ level, x: Math.floor(cell / board.height), y: cell % board.height });
            }
        }
    }
    return parts;
}

// A common direction assigned to adjacent concrete objects provides a
// semantic link when there is no dedicated legend property for the unit.
function coordinatedGroups(tagged, parts) {
    const links = new Map();
    function link(a, b, ruleId) {
        if (!links.has(a)) links.set(a, new Map());
        links.get(a).set(b, ruleId);
    }
    for (const section of tagged.rule_sections || []) for (const group of section.groups) {
        for (const rule of group.rules) for (const row of rule.rhs) {
            let previous = [];
            for (const cell of row) {
                const current = cell.filter(term => term.kind === 'present' && term.ref.type === 'object'
                    && term.movement && !['stationary', 'action', 'randomdir'].includes(term.movement));
                for (const left of previous) for (const right of current) {
                    const a = parts.get(left.ref.name), b = parts.get(right.ref.name);
                    if (!a || !b || a === b || a.layer !== b.layer || a.player !== b.player
                        || left.movement !== right.movement) continue;
                    link(a, b, rule.id);
                    link(b, a, rule.id);
                }
                previous = current;
            }
        }
    }
    const groups = [], visited = new Set();
    for (const first of links.keys()) {
        if (visited.has(first)) continue;
        const members = new Set([first]), evidence = new Set();
        for (const part of members) {
            visited.add(part);
            for (const [other, ruleId] of links.get(part)) {
                members.add(other);
                evidence.add(ruleId);
            }
        }
        groups.push({ members: [...members], proof: 'coordinated_movement_rule', evidence: [...evidence] });
    }
    return groups;
}

function candidateFor(group) {
    const members = group.members.filter(part => part.points.length)
        .sort((a, b) => a.points.length - b.points.length);
    const first = members[0];
    if (!first || first.points.length < 2 || members.some(part => part.player !== first.player)) return null;
    const base = first.points;
    if (!base.some(point => point.x !== base[0].x || point.y !== base[0].y)) return null;
    const occupied = new Set();
    const byOffset = new Map();
    for (const part of members) {
        const offsets = translations(base, part.points);
        if (!offsets) return null;
        for (const point of part.points) occupied.add(pointKey(point));
        for (const offset of offsets) {
            const key = `${offset.dx}:${offset.dy}`;
            if (!byOffset.has(key)) byOffset.set(key, { ...offset, parts: [] });
            const cell = byOffset.get(key);
            if (cell.parts.some(other => !other.companions.has(part))) return null;
            cell.parts.push(part);
        }
    }
    // Several layers of one glyph can coincide. Distinct translated copies
    // of the footprint may touch, but may never share a board coordinate.
    const cells = [...byOffset.values()];
    if (occupied.size !== cells.length * base.length || !connected(cells)) return null;

    // One overlay can occupy several different offsets in every instance.
    // Matching the entire set also rules out extra occurrences, including
    // in otherwise empty levels.
    const companions = new Set(members.flatMap(part => [...part.companions]));
    const proof = ['fixed_offsets_on_all_authored_starts', 'multiple_distinct_placements'];
    if (members.length > 1) proof.push(group.proof);
    for (const part of companions) {
        if (members.includes(part) || (part.player && !first.player)) continue;
        const offsets = translations(base, part.points);
        if (!offsets) continue;
        const positions = offsets.map(({ dx, dy }) => byOffset.get(`${dx}:${dy}`));
        if (!positions.every(cell => cell && cell.parts.every(other => other.companions.has(part)))) continue;
        for (const cell of positions) cell.parts.push(part);
    }
    const byId = (a, b) => a.id - b.id;
    const objects = [...new Set(cells.flatMap(cell => cell.parts))].sort(byId);
    if (objects.length < 2) return null;
    if (objects.length > members.length) proof.push('exact_same_cell_companions');
    const left = Math.min(...cells.map(cell => cell.dx));
    const top = Math.min(...cells.map(cell => cell.dy));
    const shape = cells.map(cell => ({
        dx: cell.dx - left, dy: cell.dy - top,
        objects: cell.parts.sort(byId).map(part => part.name),
    })).sort((a, b) => a.dy - b.dy || a.dx - b.dx);
    const levels = new Map();
    for (const { level } of base) levels.set(level, (levels.get(level) || 0) + 1);
    return {
        subjects: { objects: objects.map(part => part.name), levels: [...levels.keys()] },
        value: {
            invariant: 'authored_composite', cells: shape, instances: base.length,
            player: first.player,
            width: 1 + Math.max(...shape.map(cell => cell.dx)),
            height: 1 + Math.max(...shape.map(cell => cell.dy)),
            levels: Array.from(levels, ([level_index, instances]) => ({ level_index, instances })),
        },
        proof,
        evidence: group.evidence.concat(Array.from(levels.keys(), index => `level_${index}`)),
    };
}

// Two proposed units sharing a role cannot be moved independently. Accept
// their union only if all of its positions pass the same translation test.
function disjointCandidates(candidates, parts) {
    const result = [];
    const pending = new Set(candidates);
    for (const candidate of pending) {
        pending.delete(candidate);
        const related = new Set([candidate]);
        const names = new Set();
        for (const item of related) {
            for (const name of item.subjects.objects) names.add(name);
            for (const other of pending) {
                if (!other.subjects.objects.some(name => names.has(name))) continue;
                pending.delete(other);
                related.add(other);
            }
        }
        if (related.size === 1) result.push(candidate);
        else {
            const combined = candidateFor({
                members: Array.from(names, name => parts.get(name)),
                proof: 'linked_role_groups', evidence: [...names],
            });
            if (combined) result.push(combined);
        }
    }
    return result;
}

// The generator may reuse rule/role metadata from an arbitrary-board
// analysis, but the samples must always come from real authored boards.
function findAuthoredComposites(tagged, state) {
    const parts = authoredPositions(tagged, state);
    const playerRole = tagged.properties.find(property => property.canonical_name === 'player');
    for (const part of parts.values()) {
        part.player = part.canonical_name === 'player' || !!playerRole?.members.includes(part.name);
    }
    const seeds = [];
    for (const property of tagged.properties) {
        if (property.kind !== 'property') continue;
        const members = property.members.map(name => parts.get(name)).filter(Boolean);
        if (members.filter(part => part.points.length).length < 2) continue;
        seeds.push({ members, proof: 'shared_legend_property', evidence: [property.name] });
    }
    seeds.push(...coordinatedGroups(tagged, parts));
    for (const part of parts.values()) {
        if (part.companions.size) seeds.push({ members: [part], evidence: [] });
    }
    let candidates = seeds.map(candidateFor).filter(Boolean);
    // A union may account for every occurrence of a previously separate
    // overlay. Recheck after each merge, which strictly reduces the list.
    while (true) {
        candidates.sort((a, b) => b.subjects.objects.length - a.subjects.objects.length);
        const maximal = [];
        for (const candidate of candidates) {
            if (maximal.some(other => candidate.subjects.objects.every(name => other.subjects.objects.includes(name)))) continue;
            maximal.push(candidate);
        }
        candidates = disjointCandidates(maximal, parts);
        if (candidates.length === maximal.length) return candidates;
    }
}

function deriveCompositeFacts(tagged, state, fact) {
    if (!tagged.levels.some(level => level.kind === 'level' && level.object_counts)) return [];
    return findAuthoredComposites(tagged, state).map((candidate, index) =>
        fact('authored_composites', `authored_composite_${index}`, 'candidate', candidate));
}

module.exports = { deriveCompositeFacts, findAuthoredComposites };
