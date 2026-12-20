'use strict';

const { tagSetupRules, deriveRuleSetupFacts } = require('./static_analysis_setup');
const { deriveConservationFacts } = require('./static_analysis_conservation');
const { deriveRegionalCountFacts, deriveGenerationBounds } = require('./static_analysis_regions');
const { deriveCompositeFacts, findAuthoredComposites } = require('./static_analysis_composites');

const SCHEMA = 'ps-static-analysis-v1';
const INERT_COMMANDS = new Set(['message', 'sfx0', 'sfx1', 'sfx2', 'sfx3', 'sfx4', 'sfx5', 'sfx6', 'sfx7', 'sfx8', 'sfx9', 'sfx10']);
const SEMANTIC_COMMANDS = new Set(['cancel', 'again', 'restart', 'win', 'checkpoint']);
const CARDINAL_MOVEMENTS = ['up', 'down', 'left', 'right'];
const MOVEMENT_BIT_MASKS = {
    up: 0x01,
    down: 0x02,
    left: 0x04,
    right: 0x08,
    action: 0x10,
};
const MOVEMENT_AGGREGATE_BIT_MASKS = {
    horizontal: MOVEMENT_BIT_MASKS.left | MOVEMENT_BIT_MASKS.right,
    horizontal_par: MOVEMENT_BIT_MASKS.left | MOVEMENT_BIT_MASKS.right,
    horizontal_perp: MOVEMENT_BIT_MASKS.left | MOVEMENT_BIT_MASKS.right,
    vertical: MOVEMENT_BIT_MASKS.up | MOVEMENT_BIT_MASKS.down,
    vertical_par: MOVEMENT_BIT_MASKS.up | MOVEMENT_BIT_MASKS.down,
    vertical_perp: MOVEMENT_BIT_MASKS.up | MOVEMENT_BIT_MASKS.down,
    moving: MOVEMENT_BIT_MASKS.up | MOVEMENT_BIT_MASKS.down | MOVEMENT_BIT_MASKS.left | MOVEMENT_BIT_MASKS.right | MOVEMENT_BIT_MASKS.action,
    orthogonal: MOVEMENT_BIT_MASKS.up | MOVEMENT_BIT_MASKS.down | MOVEMENT_BIT_MASKS.left | MOVEMENT_BIT_MASKS.right,
    randomdir: MOVEMENT_BIT_MASKS.up | MOVEMENT_BIT_MASKS.down | MOVEMENT_BIT_MASKS.left | MOVEMENT_BIT_MASKS.right,
};
const POSITIVE_MOVEMENT_STATES = CARDINAL_MOVEMENTS.concat(['action']);
const MOVEMENT_PREDICATES = POSITIVE_MOVEMENT_STATES.concat(
    Object.keys(MOVEMENT_AGGREGATE_BIT_MASKS).filter(name => name !== 'randomdir'), 'stationary');

// A movement predicate accepts any one of these five bits. Stationary
// accepts only zero, while a bare object has no movement predicate at all.
function movementBitsForName(movementName) {
    if (movementName === null || movementName === 'stationary') return 0;
    if (Object.prototype.hasOwnProperty.call(MOVEMENT_BIT_MASKS, movementName)) {
        return MOVEMENT_BIT_MASKS[movementName];
    }
    if (Object.prototype.hasOwnProperty.call(MOVEMENT_AGGREGATE_BIT_MASKS, movementName)) {
        return MOVEMENT_AGGREGATE_BIT_MASKS[movementName];
    }
    return MOVEMENT_AGGREGATE_BIT_MASKS.moving;
}

function concreteMovements(movementName) {
    const bits = movementBitsForName(movementName);
    return POSITIVE_MOVEMENT_STATES.filter(name => (bits & MOVEMENT_BIT_MASKS[name]) !== 0);
}

function movementMayMatch(assignment, predicate) {
    const assigned = movementBitsForName(assignment);
    const accepted = movementBitsForName(predicate);
    return accepted === 0 ? assigned === 0 : (assigned & accepted) !== 0;
}

const numericNameCollator = new Intl.Collator(undefined, { numeric: true });

function compareNumericNames(left, right) {
    return numericNameCollator.compare(left, right);
}

function uniqueSorted(values) {
    return Array.from(new Set(values)).sort(compareNumericNames);
}

function uniqueInOrder(values) {
    return Array.from(new Set(values));
}

function displayName(state, name) {
    return (state.original_case_names && state.original_case_names[name]) || name;
}

function objectInternalNamesFromMask(state, mask) {
    const bitMask = Array.isArray(mask) ? mask[1] : mask;
    const names = [];
    if (!bitMask || typeof bitMask.get !== 'function') {
        return names;
    }
    for (const [name, object] of Object.entries(state.objects)) {
        if (bitMask.get(object.id)) {
            names.push(name);
        }
    }
    return uniqueSorted(names);
}

function objectNamesFromMask(state, mask) {
    return objectInternalNamesFromMask(state, mask).map(name => displayName(state, name));
}

function buildObjects(state) {
    return Object.keys(state.objects)
        .map(name => ({
            id: state.objects[name].id,
            name: displayName(state, name),
            canonical_name: name,
            layer: state.objects[name].layer,
            colors: (state.objects[name].colors || []).slice(),
            spritematrix: (state.objects[name].spritematrix || []).map(row => row.slice()),
            tags: {},
        }))
        .sort((left, right) => left.id - right.id);
}

function buildProperties(state) {
    const properties = [];
    for (const [name, members] of Object.entries(state.propertiesDict || {})) {
        properties.push({
            name: displayName(state, name),
            canonical_name: name,
            kind: 'property',
            members: uniqueSorted(Array.from(members, member => displayName(state, member))),
            tags: {},
        });
    }
    for (const [name, target] of Object.entries(state.synonymsDict || {})) {
        properties.push({
            name: displayName(state, name),
            canonical_name: name,
            kind: 'synonym',
            members: [displayName(state, target)],
            tags: {},
        });
    }
    for (const [name, members] of Object.entries(state.aggregatesDict || {})) {
        properties.push({
            name: displayName(state, name),
            canonical_name: name,
            kind: 'aggregate',
            members: uniqueSorted(Array.from(members, member => displayName(state, member))),
            tags: {},
        });
    }
    return properties.sort((left, right) => compareNumericNames(left.name, right.name));
}

function buildCollisionLayers(state) {
    const canonicalLayerByObject = new Map(Object.entries(state.objects || {})
        .map(([name, object]) => [name, object.layer]));
    return Array.from(state.collisionLayers, (objects, id) => {
        const canonicalObjects = uniqueInOrder(Array.from(objects))
            .filter(name => canonicalLayerByObject.get(name) === id);
        return {
            id,
            objects: canonicalObjects.map(name => displayName(state, name)),
            canonical_objects: canonicalObjects,
            exclusivity_analysis: { blockers: [], evidence: [] },
            tags: {},
        };
    });
}

function buildWinconditions(state) {
    const objectCount = Object.keys(state.objects).length;
    return Array.from(state.winconditions, (condition, index) => {
        const targetNames = condition[2] ? objectInternalNamesFromMask(state, condition[2]) : [];
        // The default target matches any object. An explicit aggregate with
        // the same mask requires every member on this tile.
        const plainCondition = !condition[5] && targetNames.length === objectCount;
        const subjects = objectNamesFromMask(state, condition[1]);
        const targets = plainCondition ? [] : targetNames.map(name => displayName(state, name));
        const isNo = condition[0] === -1;
        return {
            id: `win_${index}`,
            quantifier: condition[0],
            source_line: condition[3],
            subjects,
            targets,
            tags: {
                plain: plainCondition,
                objects_matched: uniqueSorted((isNo ? [] : subjects).concat(targets)),
                subjects_matched: isNo ? [] : uniqueSorted(subjects),
                targets_matched: uniqueSorted(targets),
                object_absences_matched: isNo ? uniqueSorted(subjects) : [],
            },
        };
    });
}

function buildLevels(state, collisionLayers) {
    return Array.from(state.levels, (level, index) => {
        if (level.message !== undefined) {
            return { index, kind: 'message', objects_present: [], layers_present: [], tags: {} };
        }
        const objects = new Set();
        const layers = new Set();
        const objectCounts = Object.create(null);
        const cellLayers = new Set();
        for (let cellIndex = 0; cellIndex < level.n_tiles; cellIndex++) {
            const cell = level.getCell(cellIndex);
            cellLayers.clear();
            for (const name of objectInternalNamesFromMask(state, cell)) {
                const shownName = displayName(state, name);
                objects.add(shownName);
                objectCounts[shownName] = (objectCounts[shownName] || 0) + 1;
                const layer = state.objects[name].layer;
                layers.add(layer);
                if (cellLayers.has(layer)) {
                    recordLayerConflict(collisionLayers[layer], 'initial_same_layer_occupancy', `level_${index}`);
                }
                cellLayers.add(layer);
            }
        }
        return {
            index,
            kind: 'level',
            width: level.width,
            height: level.height,
            objects_present: uniqueSorted(Array.from(objects)),
            object_counts: objectCounts,
            layers_present: Array.from(layers).sort((left, right) => left - right),
            tags: {},
        };
    });
}

function tagObjectLevelPresence(psTagged) {
    const playableLevels = psTagged.levels.filter(level => level.kind === 'level');
    for (const object of psTagged.objects) {
        const presentCount = playableLevels.filter(level => level.objects_present.includes(object.name)).length;
        object.tags.present_in_all_levels = playableLevels.length > 0 && presentCount === playableLevels.length;
        object.tags.present_in_some_levels = presentCount > 0 && presentCount < playableLevels.length;
        object.tags.present_in_no_levels = presentCount === 0;
    }
}

function directionName(direction) {
    if (typeof direction === 'string') return direction;
    if (direction === 1) return 'up';
    if (direction === 2) return 'down';
    if (direction === 4) return 'left';
    if (direction === 8) return 'right';
    if (direction === 15) return 'orthogonal';
    if (direction === 16) return 'action';
    return String(direction);
}

function refForName(state, name) {
    if (state.objects[name]) {
        return { type: 'object', name: displayName(state, name), canonical_name: name };
    }
    if (state.propertiesDict && state.propertiesDict[name]) {
        return {
            type: 'property',
            name: displayName(state, name),
            canonical_name: name,
            members: uniqueSorted(Array.from(state.propertiesDict[name], member => displayName(state, member))),
        };
    }
    if (state.synonymsDict && state.synonymsDict[name]) {
        return {
            type: 'synonym',
            name: displayName(state, name),
            canonical_name: name,
            members: [displayName(state, state.synonymsDict[name])],
        };
    }
    return { type: 'unknown', name };
}

function termFromPair(state, direction, name) {
    if (direction === '...' && name === '...') {
        return { kind: 'present', ref: { type: 'ellipsis' }, movement: null };
    }
    if (direction === 'no') {
        return { kind: 'absent', ref: refForName(state, name), movement: null };
    }
    if (direction === 'random') {
        return { kind: 'random_object', ref: refForName(state, name), movement: null };
    }
    if (direction === '') {
        return { kind: 'present', ref: refForName(state, name), movement: null };
    }
    return { kind: 'present', ref: refForName(state, name), movement: directionName(direction) };
}

function termsFromCell(state, cell) {
    const terms = [];
    for (let index = 0; index < cell.length; index += 2) {
        terms.push(termFromPair(state, cell[index], cell[index + 1]));
    }
    return terms;
}

function termsFromSide(state, side) {
    return Array.from(side || [], row =>
        Array.from(row, cell => termsFromCell(state, cell))
    );
}

function flattenTerms(side) {
    return side.flat(2);
}

function termHasInputMovementRequirement(term) {
    return movementBitsForName(term.movement) !== 0;
}

function ruleHasEmptyLhs(rule) {
    return rule.summary.lhs_terms.length === 0;
}

function summarizeRule(rule) {
    const lhsTerms = flattenTerms(rule.lhs);
    const rhsTerms = flattenTerms(rule.rhs);
    return {
        lhs_terms: lhsTerms,
        rhs_terms: rhsTerms,
        lhs_present: lhsTerms.filter(term => term.kind === 'present'),
        lhs_absent: lhsTerms.filter(term => term.kind === 'absent'),
        lhs_movement: lhsTerms.filter(term => term.movement !== null),
        rhs_present: rhsTerms.filter(term => term.kind === 'present'),
        rhs_absent: rhsTerms.filter(term => term.kind === 'absent'),
        rhs_random_objects: rhsTerms.filter(term => term.kind === 'random_object'),
        rhs_movement: rhsTerms.filter(term => term.movement !== null),
        semantic_commands: rule.commands.map(command => command[0]).filter(command => SEMANTIC_COMMANDS.has(command)),
        inert_commands: rule.commands.map(command => command[0]).filter(command => INERT_COMMANDS.has(command)),
    };
}

function objectTermSignature(terms) {
    return JSON.stringify(terms
        .filter(term => term.kind === 'present')
        .map(term => JSON.stringify(term.ref))
        .sort());
}

function movementTermSignature(terms) {
    return JSON.stringify(terms
        .filter(term => term.kind === 'present' && term.movement !== null)
        .map(term => `${JSON.stringify(term.ref)}:${term.movement}`)
        .sort());
}

function structuredObjectSignature(side) {
    return JSON.stringify((side || []).map(row =>
        row.map(cell =>
            cell
                .filter(term => term.kind === 'present')
                .map(term => JSON.stringify(term.ref))
                .sort()
        )
    ));
}

function structuredMovementSignature(side) {
    return JSON.stringify((side || []).map(row =>
        row.map(cell =>
            cell
                .filter(term => term.kind === 'present' && term.movement !== null)
                .map(term => `${JSON.stringify(term.ref)}:${term.movement}`)
                .sort()
        )
    ));
}

function tagRule(rule, mayClearStackedSibling = false) {
    rule.summary = summarizeRule(rule);
    const commandNames = rule.commands.map(command => command[0]);
    const hasOnlyInertCommands = commandNames.length > 0
        && commandNames.every(command => INERT_COMMANDS.has(command));
    const hasReplacement = rule.rhs.length > 0;
    const objectMutating = hasReplacement
        && (mayClearStackedSibling
        || structuredObjectSignature(rule.lhs) !== structuredObjectSignature(rule.rhs)
        || rule.summary.rhs_absent.length > 0
        || rule.summary.rhs_random_objects.length > 0);
    const writesMovement = hasReplacement
        && structuredMovementSignature(rule.lhs) !== structuredMovementSignature(rule.rhs);
    const hasSemanticCommand = rule.summary.semantic_commands.length > 0;

    rule.tags.command_only = commandNames.length > 0 && !objectMutating && !writesMovement;
    rule.tags.inert_command_only = hasOnlyInertCommands && rule.tags.command_only;
    rule.tags.object_mutating = objectMutating;
    rule.tags.writes_movement = writesMovement;
    rule.tags.movement_only = writesMovement && !objectMutating && !hasSemanticCommand;
    rule.tags.reads_action = rule.summary.lhs_movement.some(term =>
        (movementBitsForName(term.movement) & MOVEMENT_BIT_MASKS.action) !== 0);
    rule.tags.has_again = rule.summary.semantic_commands.includes('again');
    rule.tags.force_always_run = ruleHasEmptyLhs(rule);
    // These describe distinct match locations of this rule, not the predicate
    // at the location just replaced, other compiled rules, or group reruns.
    // One cell TOTAL matters: [ A ] [ B ] has overlapping match tuples too.
    const singleCell = rule.lhs.length === 1 && rule.lhs[0].length === 1
        && !rule.summary.lhs_terms.some(term => term.ref.type === 'ellipsis')
        && (!hasReplacement || (rule.rhs.length === 1 && rule.rhs[0].length === 1));
    // Without an RHS, commands are queued separately and no cells are written.
    // Keep every other shape conservative until there is an overlap proof.
    rule.tags.may_invalidate_other_matches = hasReplacement && !singleCell;
    rule.tags.may_enable_other_matches = hasReplacement && !singleCell;
    const hasNonInertEffect = objectMutating || writesMovement || hasSemanticCommand;
    rule.tags.solver_state_active = !rule.tags.inert_command_only && hasNonInertEffect;
    if (rule.rigid && hasNonInertEffect) {
        rule.tags.rigid_active = true;
    }
}

function buildRuleSections(state) {
    const rules = Array.from(state.rules || []);
    return [
        buildRuleSection(state, 'early', rules.filter(rule => !rule.late)),
        buildRuleSection(state, 'late', rules.filter(rule => rule.late)),
    ];
}

function buildRuleSection(state, name, rules) {
    const groupNumbers = [];
    const groupMap = new Map();
    for (const rule of rules) {
        if (!groupMap.has(rule.groupNumber)) {
            groupMap.set(rule.groupNumber, []);
            groupNumbers.push(rule.groupNumber);
        }
        groupMap.get(rule.groupNumber).push(rule);
    }
    const groups = groupNumbers.map((groupNumber, index) =>
        buildRuleGroup(state, name, index, groupNumber, groupMap.get(groupNumber))
    );
    return {
        name,
        loops: buildLoopSummaries(state, groups),
        groups,
    };
}

function buildLoopSummaries(state, groups) {
    const loops = [];
    const stack = [];
    for (const loop of Array.from(state.loops || [])) {
        const line = loop[0];
        const bracket = loop[1];
        if (bracket === 1) {
            stack.push({ start_line: line, end_line: null });
        } else if (bracket === -1 && stack.length > 0) {
            const active = stack.pop();
            active.end_line = line;
            active.group_ids = groups
                .filter(group => group.source_line_min > active.start_line && group.source_line_max < active.end_line)
                .map(group => group.id);
            if (active.group_ids.length > 0) {
                active.id = `loop_${loops.length}`;
                loops.push(active);
            }
        }
    }
    return loops;
}

function buildRuleGroup(state, sectionName, groupIndex, groupNumber, sourceRules) {
    const rules = sourceRules.map((rule, ruleIndex) => buildRuleIr(state, sectionName, groupIndex, rule, ruleIndex));
    const group = {
        id: `${sectionName}_group_${groupIndex}`,
        group_index: groupIndex,
        group_number: groupNumber,
        source_line_min: Math.min(...sourceRules.map(rule => rule.lineNumber)),
        source_line_max: Math.max(...sourceRules.map(rule => rule.lineNumber)),
        random: sourceRules.some(rule => rule.randomRule),
        tags: {},
        rules,
    };
    for (const rule of rules) {
        tagRule(rule);
    }
    tagGroup(group);
    return group;
}

function buildRuleIr(state, sectionName, groupIndex, rule, ruleIndex) {
    return {
        id: `${sectionName}_group_${groupIndex}_rule_${ruleIndex}`,
        source_line: rule.lineNumber,
        direction: directionName(rule.direction),
        late: !!rule.late || sectionName === 'late',
        rigid: !!rule.rigid,
        random_rule: !!rule.randomRule,
        tags: {},
        commands: Array.from(rule.commands || [], command => Array.from(command)),
        lhs: termsFromSide(state, rule.lhs),
        rhs: termsFromSide(state, rule.rhs),
        summary: {},
    };
}

function tagGroup(group) {
    group.tags.has_again = group.rules.some(rule => rule.tags.has_again);
    group.tags.object_mutating = group.rules.some(rule => rule.tags.object_mutating);
    group.tags.movement_only = group.rules.some(rule => rule.tags.movement_only) && !group.tags.object_mutating;
    group.tags.command_only = group.rules.every(rule => rule.tags.command_only);
    group.tags.solver_state_active = group.rules.some(rule => rule.tags.solver_state_active);
}

function allRuleEntries(psTagged) {
    return psTagged.rule_sections.flatMap(section =>
        section.groups.flatMap(group =>
            group.rules.map(rule => ({ section, group, rule }))
        )
    );
}

function metadataHas(metadata, key) {
    if (Array.isArray(metadata)) {
        for (let index = 0; index < metadata.length; index += 2) {
            if (metadata[index] === key) return true;
        }
        return false;
    }
    return Object.prototype.hasOwnProperty.call(metadata || {}, key);
}

function metadataValue(metadata, key) {
    if (!Array.isArray(metadata)) return metadata && metadata[key];
    for (let index = 0; index < metadata.length; index += 2) {
        if (metadata[index] === key) return metadata[index + 1];
    }
}

function tagGame(psTagged, metadata = {}) {
    const rules = allRuleEntries(psTagged).map(entry => entry.rule);
    psTagged.game.tags.has_action_input = !metadataHas(metadata, 'noaction');
    psTagged.game.tags.run_rules_on_level_start = metadataHas(metadata, 'run_rules_on_level_start');
    psTagged.game.tags.has_again = rules.some(rule => rule.tags.has_again);
    // Only WINCONDITIONS or a `win` command can end a level in a win; false
    // means no level of this game can be won.
    psTagged.game.tags.can_win = psTagged.winconditions.length > 0
        || rules.some(rule => rule.summary.semantic_commands.includes('win'));
    psTagged.game.tags.has_random = rules.some(rule => rule.random_rule
        || rule.summary.rhs_random_objects.length > 0
        || rule.summary.rhs_movement.some(term => term.movement === 'randomdir'));
    psTagged.game.tags.has_rigid = rules.some(rule => rule.rigid);
    psTagged.game.tags.has_action_rules = rules.some(rule => rule.tags.reads_action);
    psTagged.game.tags.has_autonomous_tick_rules = rules.some(rule =>
        rule.tags.solver_state_active && !rule.summary.lhs_movement.some(termHasInputMovementRequirement)
    );
}

function membersForRef(psTagged, ref) {
    if (ref.type === 'object') return [ref.name];
    if (ref.type === 'object_set') return ref.objects.slice();
    if (ref.type === 'property' || ref.type === 'synonym' || ref.type === 'unknown') {
        const property = psTagged.properties.find(item => item.name === ref.name || item.canonical_name === ref.canonical_name);
        return property ? property.members.slice() : [ref.name];
    }
    return [];
}

function refForObjectName(psTagged, objectName) {
    const object = psTagged.objects.find(item => item.name === objectName);
    if (!object) return { type: 'object', name: objectName };
    return { type: 'object', name: object.name, canonical_name: object.canonical_name };
}

function normalizeTermRefs(psTagged) {
    for (const { rule } of allRuleEntries(psTagged)) {
        for (const term of rule.summary.lhs_terms.concat(rule.summary.rhs_terms)) {
            const members = membersForRef(psTagged, term.ref);
            if (members.length === 1 && psTagged.objects.some(object => object.name === members[0])) {
                term.expanded_objects = members;
                term.ref = refForObjectName(psTagged, members[0]);
            } else if (members.length > 1) {
                term.expanded_objects = uniqueSorted(members);
                term.ref = { type: 'object_set', objects: uniqueSorted(members), source: term.ref.name || term.ref.type };
            } else {
                term.expanded_objects = [];
            }
        }
    }
}

// Objects that some solver-active rule can put into a cardinal-moving state,
// i.e. that can *originate* movement (plus players, who move from input). This
// counts movement *written* by a replacement, never movement merely read on a
// LHS — so a property member that only ever appears under a `> prop` read but is
// never itself set in motion (e.g. `wall` in `wallAndPlayer`) is excluded.
function computeObjectsOriginatingMovement(psTagged) {
    const movers = new Set(playerObjectNameSet(psTagged));
    for (const { rule } of allRuleEntries(psTagged)) {
        if (!rule.tags.solver_state_active) continue;
        for (const key of ruleMovementWriteTags(psTagged, rule)) {
            if (movementKeyInvalidatesStatic(key)) movers.add(movementKeyObjectName(key));
        }
    }
    return movers;
}

function recordLayerConflict(layer, blocker, evidence) {
    const analysis = layer.exclusivity_analysis;
    if (!analysis.blockers.includes(blocker)) analysis.blockers.push(blocker);
    if (!analysis.evidence.includes(evidence)) analysis.evidence.push(evidence);
}

// One choice from a property or the pooled random mask is safe in isolation.
// The engine ORs that draw with every concrete write after clearing the layer.
function checkCellLayerWrites(psTagged, layers, rule, lhs, rhs) {
    const terms = rhs.filter(term => term.kind === 'present' || term.kind === 'random_object');
    for (let i = 0; i < terms.length; i++) {
        for (let j = i + 1; j < terms.length; j++) {
            const left = terms[i];
            const right = terms[j];
            if (left.kind === 'random_object' && right.kind === 'random_object') continue;
            const random = left.kind === 'random_object' || right.kind === 'random_object';
            const required = name => lhs.some(term => term.kind === 'present' && termIsConcreteObject(term, name));
            for (const name of termObjects(left)) {
                const layer = layers.get(name);
                for (const other of termObjects(right)) {
                    if (name === other || layers.get(other) !== layer) continue;
                    // Property expansion can retain impossible variants which
                    // already require both bits. They cannot create a stack.
                    if (required(name) && required(other)) continue;
                    const blocker = random ? 'random_same_layer_write' : 'possible_same_layer_writes';
                    recordLayerConflict(psTagged.collision_layers[layer], blocker, rule.id);
                }
            }
        }
    }
}

function tagLayerExclusivity(psTagged) {
    const layers = new Map(psTagged.objects.map(object => [object.name, object.layer]));
    for (const { rule } of allRuleEntries(psTagged)) {
        for (const [rowIndex, row] of rule.rhs.entries()) {
            for (const [cellIndex, cell] of row.entries()) {
                if (cell.length < 2) continue;
                checkCellLayerWrites(psTagged, layers, rule, rule.lhs[rowIndex][cellIndex], cell);
            }
        }
    }
    for (const layer of psTagged.collision_layers) {
        layer.tags.layer_exclusivity_proved = layer.exclusivity_analysis.blockers.length === 0;
    }
    // Even [ C ] -> [ C ] clears other bits on C's layer. Revisit identity
    // replacements before classifying groups and autonomous ticks.
    if (psTagged.collision_layers.some(layer => !layer.tags.layer_exclusivity_proved)) {
        for (const { group, rule } of allRuleEntries(psTagged)) {
            if (rule.tags.object_mutating || !rule.rhs.length) continue;
            if (rule.summary.lhs_present.some(term =>
                termObjects(term).some(name => !layerExclusive(psTagged, layers.get(name))))) {
                tagRule(rule, true);
                tagGroup(group);
            }
        }
    }
}

function layerExclusive(psTagged, layer) {
    return psTagged.collision_layers[layer]?.tags.layer_exclusivity_proved === true;
}

function buildPsTagged(state, options = {}) {
    const collisionLayers = buildCollisionLayers(state);
    const psTagged = {
        game: {
            title: metadataValue(state.metadata, 'title'),
            source_path: options.sourcePath || '<memory>',
            tags: {},
        },
        objects: buildObjects(state),
        properties: buildProperties(state),
        collision_layers: collisionLayers,
        winconditions: buildWinconditions(state),
        levels: options.arbitraryBoards ? [] : buildLevels(state, collisionLayers),
        rule_sections: buildRuleSections(state),
    };
    // This is an abstract object-presence universe, not a physical board: every
    // declared object may occur in an authored or generated board. Install it
    // before deriving tags so absence-based transient/cosmetic proofs cannot leak.
    if (options.arbitraryBoards) {
        psTagged.levels = [{
            index: 0,
            kind: 'level',
            objects_present: uniqueSorted(psTagged.objects.map(object => object.name)),
            layers_present: psTagged.collision_layers.map(layer => layer.id),
            tags: {},
        }];
    }
    tagObjectLevelPresence(psTagged);
    normalizeTermRefs(psTagged);
    tagLayerExclusivity(psTagged);
    tagGame(psTagged, state.metadata || {});
    psTagged.objects_originating_movement = computeObjectsOriginatingMovement(psTagged);
    tagRuleObjectTags(psTagged);
    tagExhaustiveClears(psTagged);
    tagRuleMatchInteractions(psTagged);
    tagSetupRules(psTagged, rule => ruleOverlapWriteConflicts(psTagged, rule));
    tagInertCollisionLayers(psTagged);
    tagCosmeticRules(psTagged);
    tagCosmeticObjects(psTagged);
    return psTagged;
}

function emptyFacts() {
    return {
        mergeability: [],
        movement_action: [],
        per_level_object_universe: [],
        level_invariants: [],
        linear_count_invariants: [],
        weighted_count_invariants: [],
        modular_count_invariants: [],
        regional_count_invariants: [],
        authored_composites: [],
        mechanic_profile: [],
        solver_hash_projection: [],
        count_layer_invariants: [],
        transient_boundary: [],
        rulegroup_flow: [],
        certified_wake_masks: [],
        program_flow: [],
        winflow: [],
        win_relevance: [],
        rule_setup: [],
    };
}

function fact(family, id, status, fields) {
    return Object.assign({
        family,
        id,
        status,
        subjects: {},
        tags: {},
        proof: [],
        blockers: [],
        evidence: [],
    }, fields);
}

function sameArray(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
}

function winRoleForObject(psTagged, objectName) {
    return psTagged.winconditions.map(win => ({
        id: win.id,
        in_subjects: win.subjects.includes(objectName),
        in_targets: win.targets.includes(objectName),
    }));
}

function directObservationsForObjects(psTagged, objects) {
    const observations = [];
    for (const { rule } of allRuleEntries(psTagged)) {
        if (rule.tags.inert_command_only) continue;
        for (const row of rule.lhs) {
            for (const cell of row) {
                const directTerms = cell.filter(term =>
                    term.ref.type === 'object' && objects.includes(term.ref.name)
                );
                if (directTerms.length === 0) continue;
                const observedObjects = uniqueSorted(directTerms.map(term => term.ref.name));
                const sameObservation = new Set(directTerms.map(term => `${term.kind}:${term.movement}`)).size === 1;
                if (sameArray(observedObjects, objects) && sameObservation) continue;
                observations.push(...directTerms.map(term => ({
                    rule_id: rule.id,
                    source_line: rule.source_line,
                    kind: term.kind,
                    movement: term.movement,
                    object: term.ref.name,
                })));
            }
        }
    }
    return observations;
}

function groupObservationIsShared(psTagged, objects) {
    for (const { rule } of allRuleEntries(psTagged)) {
        if (rule.tags.inert_command_only) continue;
        for (const term of rule.summary.lhs_terms) {
            if (term.ref.type !== 'object_set') continue;
            const overlap = objects.filter(objectName => term.expanded_objects.includes(objectName));
            if (overlap.length > 0 && overlap.length !== objects.length) {
                return false;
            }
        }
    }
    return true;
}

function mergePairKey(left, right) {
    return left < right ? `${left}\u0000${right}` : `${right}\u0000${left}`;
}

function signatureFromSet(values) {
    return Array.from(values || []).sort().join('\u0000');
}

function addDirectMergeBlocker(indexes, left, right, ruleId) {
    const key = mergePairKey(left, right);
    indexes.directReadBlockers.add(key);
    if (!indexes.directReadEvidence.has(key)) {
        indexes.directReadEvidence.set(key, []);
    }
    const evidence = indexes.directReadEvidence.get(key);
    if (evidence[evidence.length - 1] !== ruleId) {
        evidence.push(ruleId);
    }
}

function buildMergeabilityIndexes(psTagged) {
    const layerObjectsById = new Map((psTagged.collision_layers || []).map(layer => [layer.id, layer.objects || []]));
    const layerByObject = new Map();
    const objectLayerMembership = new Map();
    const winRoleSignature = new Map();
    const objectSetMembership = new Map();
    const objectSetIds = new Map();
    const indexes = {
        directReadBlockers: new Set(),
        directReadEvidence: new Map(),
        winRoleSignature,
        layerMembershipSignature: new Map(),
        objectSetSignature: new Map(),
    };

    for (const object of psTagged.objects || []) {
        layerByObject.set(object.name, object.layer);
        objectLayerMembership.set(object.name, new Set());
        winRoleSignature.set(object.name, JSON.stringify(winRoleForObject(psTagged, object.name)));
        objectSetMembership.set(object.name, new Set());
    }

    for (const layer of psTagged.collision_layers || []) {
        for (const objectName of layer.objects || []) {
            if (!objectLayerMembership.has(objectName)) {
                objectLayerMembership.set(objectName, new Set());
            }
            objectLayerMembership.get(objectName).add(layer.id);
        }
    }

    function objectSetId(objects) {
        const key = uniqueSorted(objects || []).join('\u0000');
        if (!objectSetIds.has(key)) {
            objectSetIds.set(key, objectSetIds.size);
        }
        return objectSetIds.get(key);
    }

    for (const { rule } of allRuleEntries(psTagged)) {
        if (rule.tags.inert_command_only) continue;
        for (const term of rule.summary.lhs_terms) {
            if (term.ref.type !== 'object_set') continue;
            const id = objectSetId(term.expanded_objects || []);
            for (const objectName of term.expanded_objects || []) {
                if (!objectSetMembership.has(objectName)) {
                    objectSetMembership.set(objectName, new Set());
                }
                objectSetMembership.get(objectName).add(id);
            }
        }

        for (const row of rule.lhs) {
            for (const cell of row) {
                const directTermsByObject = new Map();
                for (const term of cell) {
                    if (term.ref.type !== 'object') continue;
                    if (!directTermsByObject.has(term.ref.name)) {
                        directTermsByObject.set(term.ref.name, []);
                    }
                    directTermsByObject.get(term.ref.name).push(`${term.kind}:${term.movement}`);
                }
                if (directTermsByObject.size === 0) continue;

                const mentionedByLayer = new Map();
                for (const objectName of directTermsByObject.keys()) {
                    const layer = layerByObject.get(objectName);
                    if (layer === undefined || layer === null) continue;
                    if (!mentionedByLayer.has(layer)) mentionedByLayer.set(layer, []);
                    mentionedByLayer.get(layer).push(objectName);
                }

                for (const [layer, mentionedObjects] of mentionedByLayer.entries()) {
                    const layerObjects = layerObjectsById.get(layer) || [];
                    const mentionedSet = new Set(mentionedObjects);
                    for (const mentioned of mentionedObjects) {
                        for (const other of layerObjects) {
                            if (mentionedSet.has(other)) continue;
                            addDirectMergeBlocker(indexes, mentioned, other, rule.id);
                        }
                    }
                    for (let left = 0; left < mentionedObjects.length; left++) {
                        for (let right = left + 1; right < mentionedObjects.length; right++) {
                            const signatures = new Set(directTermsByObject.get(mentionedObjects[left]));
                            addValues(signatures, directTermsByObject.get(mentionedObjects[right]));
                            if (signatures.size !== 1) {
                                addDirectMergeBlocker(indexes, mentionedObjects[left], mentionedObjects[right], rule.id);
                            }
                        }
                    }
                }
            }
        }
    }

    for (const object of psTagged.objects || []) {
        indexes.layerMembershipSignature.set(object.name, signatureFromSet(objectLayerMembership.get(object.name)));
        indexes.objectSetSignature.set(object.name, signatureFromSet(objectSetMembership.get(object.name)));
    }

    return indexes;
}

function deriveMergeabilityFacts(psTagged) {
    const indexes = buildMergeabilityIndexes(psTagged);
    const results = [];
    for (const layer of psTagged.collision_layers) {
        if (layer.objects.length < 2) continue;
        for (let left = 0; left < layer.objects.length; left++) {
            for (let right = left + 1; right < layer.objects.length; right++) {
                const objects = [layer.objects[left], layer.objects[right]].sort();
                const pairKey = mergePairKey(objects[0], objects[1]);
                const blockers = [];
                if (!layer.tags.layer_exclusivity_proved) blockers.push('layer_exclusivity_unproved');
                if (indexes.directReadBlockers.has(pairKey)) blockers.push('individual_lhs_read');
                if (indexes.winRoleSignature.get(objects[0]) !== indexes.winRoleSignature.get(objects[1])) {
                    blockers.push('different_win_roles');
                }
                if (indexes.layerMembershipSignature.get(objects[0]) !== indexes.layerMembershipSignature.get(objects[1])) {
                    blockers.push('different_collision_layer_membership');
                }
                if (indexes.objectSetSignature.get(objects[0]) !== indexes.objectSetSignature.get(objects[1])) {
                    blockers.push('partial_property_observation');
                }
                results.push(fact('mergeability', `merge_${objects.join('_')}`, blockers.length === 0 ? 'candidate' : 'rejected', {
                    subjects: { objects },
                    proof: blockers.length === 0 ? ['same_collision_layer', 'observed_only_through_shared_sets', 'same_win_roles'] : ['same_collision_layer'],
                    blockers,
                    evidence: (indexes.directReadEvidence.get(pairKey) || []).concat(`layer_${layer.id}`),
                }));
            }
        }
    }
    return results;
}

function layerForObject(psTagged, objectName) {
    const object = psTagged.objects.find(item => item.name === objectName);
    return object ? object.layer : null;
}

function playerActionMovementSeeds(psTagged) {
    const playerObjects = playerObjectNameSet(psTagged);
    return uniqueSorted(Array.from(playerObjects)
        .filter(objectName => layerForObject(psTagged, objectName) !== null)
        .map(objectName => `${objectName}:action`));
}

function movementRequirementsFromTerms(psTagged, terms) {
    const requirements = [];
    for (const term of terms) {
        if (term.kind !== 'present' || !termHasInputMovementRequirement(term)) continue;
        const alternatives = (term.expanded_objects || [])
            .filter(objectName => layerForObject(psTagged, objectName) !== null)
            .map(objectName => ({ object: objectName, movement: term.movement }));
        if (alternatives.length > 0) requirements.push(alternatives);
    }
    return requirements;
}

function movementEffectsFromTerms(psTagged, terms) {
    const movements = [];
    for (const term of terms) {
        if (term.kind !== 'present' || !termHasInputMovementRequirement(term)) continue;
        const effects = concreteMovements(term.movement);
        // Keep the summary label for the published diagnostics. Reachability
        // below uses the concrete alternatives, never this synthetic alias.
        if (movementBitsForName(term.movement) & MOVEMENT_AGGREGATE_BIT_MASKS.orthogonal) {
            effects.push('moving');
        }
        for (const objectName of term.expanded_objects || []) {
            if (layerForObject(psTagged, objectName) === null) continue;
            for (const movement of effects) movements.push(`${objectName}:${movement}`);
        }
    }
    return movements;
}

function movementKeyMovementName(key) {
    return key.slice(key.lastIndexOf(':') + 1);
}

function movementKeyInvalidatesStatic(key) {
    const movement = movementKeyMovementName(key);
    return (movementBitsForName(movement) & MOVEMENT_AGGREGATE_BIT_MASKS.orthogonal) !== 0;
}

function playerDirectionalMovementSeeds(psTagged) {
    const playerObjects = playerObjectNameSet(psTagged);
    const movements = [];
    for (const objectName of playerObjects) {
        if (layerForObject(psTagged, objectName) === null) continue;
        for (const movement of CARDINAL_MOVEMENTS) {
            movements.push(`${objectName}:${movement}`);
        }
        movements.push(`${objectName}:moving`);
    }
    return uniqueSorted(movements);
}

function cosmeticObjectNameSet(psTagged) {
    return new Set((psTagged.objects || [])
        .filter(object => object && object.tags && object.tags.cosmetic)
        .map(object => object.name));
}

function cosmeticMutationProjectionForRule(psTagged, rule) {
    const cosmeticObjects = cosmeticObjectNameSet(psTagged);
    const mutatedObjects = new Set();
    let hasVisibleMutation = false;
    for (const objectName of rule.tags.objects_written || []) {
        if (cosmeticObjects.has(objectName)) mutatedObjects.add(objectName);
        else hasVisibleMutation = true;
    }
    for (const objectName of rule.tags.objects_erased || []) {
        if (cosmeticObjects.has(objectName)) mutatedObjects.add(objectName);
        else hasVisibleMutation = true;
    }

    const movementWrites = new Set(rule.tags.movements_written || []);
    const movementRemoves = new Set(rule.tags.movements_removed || []);
    const movementKeys = new Set([...movementWrites, ...movementRemoves]);
    for (const key of movementKeys) {
        if (movementWrites.has(key) && movementRemoves.has(key)) continue;
        const objectName = movementKeyObjectName(key);
        if (cosmeticObjects.has(objectName)) mutatedObjects.add(objectName);
        else hasVisibleMutation = true;
    }
    return { mutatedObjects, hasVisibleMutation };
}

function ruleProjectsToCosmeticMutationOnly(psTagged, rule) {
    if (!rule || rule.tags.solver_state_active !== true) return false;
    const projection = cosmeticMutationProjectionForRule(psTagged, rule);
    return projection.mutatedObjects.size > 0
        && projection.hasVisibleMutation === false
        && rule.random_rule !== true
        && rule.rigid !== true
        && rule.tags.has_again !== true
        && (!rule.summary || (
            rule.summary.semantic_commands.length === 0
            && rule.summary.rhs_random_objects.length === 0
        ));
}

function transientBoundaryStatusForObject(psTagged, objectName) {
    const creators = creatorsForObject(psTagged, objectName);
    const cleanupRules = rulesInSection(psTagged, 'late').filter(({ rule }) =>
        rule.tags.objects_erased.includes(objectName) && ruleHasPositiveLhsObject(rule, objectName));
    const clearers = cleanupRules.filter(({ rule }) => rule.exhaustive_clear_analysis.objects.includes(objectName));
    const blockers = [];
    if (!layerExclusive(psTagged, layerForObject(psTagged, objectName))) blockers.push('layer_exclusivity_unproved');
    if (creators.length === 0) blockers.push('not_created_before_end_cleanup');
    if (clearers.length === 0) {
        blockers.push('no_late_cleanup_clear');
        for (const { rule } of cleanupRules) {
            blockers.push(...rule.exhaustive_clear_analysis.blockers);
            if (rulePresentsObjectOnRhs(rule, objectName)) blockers.push('rhs_may_restore_object');
        }
    }
    if (creators.length > 0 && clearers.length > 0 && !allCreatorsHaveLaterClearer(creators, clearers)) {
        blockers.push('creator_not_followed_by_late_cleanup');
    }
    const object = psTagged.objects.find(item => item.name === objectName);
    if (!object || !object.tags.present_in_no_levels) blockers.push('present_in_some_initial_levels');
    if (objectInWincondition(psTagged, objectName)) blockers.push('appears_in_wincondition');
    if (creators.some(entry => entry.group.tags.has_again || entry.rule.tags.has_again)) blockers.push('has_again_taint');
    if (creators.some(entry => entry.rule.rigid) || clearers.some(entry => entry.rule.rigid)) blockers.push('rigid_rule');
    return {
        status: blockers.length === 0 ? 'proved' : 'rejected',
        blockers: uniqueInOrder(blockers),
        evidence: creators.concat(clearers.length ? clearers : cleanupRules).map(entry => entry.rule.id),
    };
}

function actionUnnecessaryRuleDiagnostic(psTagged, entry, reasonsOverride = null) {
    const { section, group, rule } = entry;
    const movementEffects = uniqueSorted(movementEffectsFromTerms(psTagged, rule.summary.rhs_terms));
    const countEffects = ruleCountEffectObjects(psTagged, rule);
    const changedObjects = uniqueSorted(Array.from(countEffects.increases).concat(Array.from(countEffects.decreases)));
    const transientChangedObjects = changedObjects.filter(objectName =>
        transientBoundaryStatusForObject(psTagged, objectName).status === 'proved'
    );
    let reasons = reasonsOverride ? reasonsOverride.slice() : null;
    if (reasons === null) {
        reasons = [];
        if (rule.tags.reads_action) reasons.push('reads_action');
        if (rule.tags.has_again) reasons.push('queues_again');
        if (rule.summary.semantic_commands.some(command => command !== 'again')) reasons.push('semantic_command');
        if (rule.rigid) reasons.push('rigid_rule');
        if (!rule.summary.lhs_movement.some(termHasInputMovementRequirement)) reasons.push('autonomous_solver_active_rule');
        if (rule.tags.object_mutating) reasons.push('action_may_mutate_objects');
        if (movementEffects.some(movementKeyInvalidatesStatic)) {
            reasons.push('action_may_create_directional_movement');
        }
    }
    return {
        rule_id: rule.id,
        group_id: group.id,
        section: section.name,
        source_line: rule.source_line,
        late: !!rule.late,
        rigid: !!rule.rigid,
        reasons: uniqueSorted(reasons),
        changed_objects: changedObjects,
        transient_changed_objects: transientChangedObjects,
        movement_effects: movementEffects,
    };
}

function actionUnnecessaryDiagnosticHypotheses(uniqueBlockers, blockerRules, hypothesis) {
    const blockers = new Set(uniqueBlockers);
    const hypotheses = [];
    if (uniqueBlockers.length === 0) {
        hypotheses.push(hypothesis);
        return hypotheses;
    }
    if (blockers.has('reads_action')) {
        hypotheses.push('direct_action_reader_requires_runtime_or_level_proof');
    } else {
        hypotheses.push('no_direct_action_reader');
    }
    if (blockers.has('queues_again')) hypotheses.push('again_requires_wake_chain_proof');
    if (blockers.has('semantic_command')) hypotheses.push('semantic_command_requires_runtime_or_goal_proof');
    if (blockers.has('action_may_create_directional_movement')) hypotheses.push('directional_movement_requires_reachability_proof');
    if (blockers.has('rigid_rule')) hypotheses.push('rigid_rule_requires_runtime_proof');
    if (uniqueBlockers.every(blocker =>
        blocker === 'autonomous_solver_active_rule' || blocker === 'action_may_mutate_objects'
    )) {
        hypotheses.push('only_autonomous_object_mutation');
    }
    const changedObjects = uniqueSorted(blockerRules.flatMap(rule => rule.changed_objects || []));
    const transientChangedObjects = uniqueSorted(blockerRules.flatMap(rule => rule.transient_changed_objects || []));
    if (changedObjects.length > 0 && sameArray(changedObjects, transientChangedObjects)) {
        hypotheses.push('object_mutation_limited_to_transient_objects');
    }
    return uniqueSorted(hypotheses);
}

function actionUnnecessaryDiagnosticsFact(uniqueBlockers, blockerRules, hypothesis) {
    const hypotheses = actionUnnecessaryDiagnosticHypotheses(uniqueBlockers, blockerRules, hypothesis);
    return fact('movement_action', 'action_unnecessary_diagnostics', 'candidate', {
        value: {
            hypotheses,
            blockers: uniqueBlockers,
            blocker_rules: blockerRules,
        },
        blockers: uniqueBlockers,
        evidence: blockerRules.map(rule => rule.rule_id),
    });
}

function combineMovementTaint(left, right) {
    if (left === 'exclusive' || right === 'exclusive') return 'exclusive';
    if (left === 'covered' || right === 'covered') return 'covered';
    return null;
}

function movementReachabilityTaint(psTagged, objectName, movementName, movementStates) {
    // Runtime movement matching is layer-based; keep object-level facts and derive
    // the layer view only at requirement-check time.
    const layerObjects = layerObjectsForObject(psTagged, objectName);
    let taint = null;
    const alternatives = concreteMovements(movementName);
    for (const layerObject of layerObjects) {
        for (const movement of alternatives) {
            const key = `${layerObject}:${movement}`;
            if (movementStates.has(key)) taint = combineMovementTaint(taint, movementStates.get(key));
        }
    }
    return taint;
}

function ruleMovementRequirementTaint(psTagged, rule, movementStates) {
    const requirements = movementRequirementsFromTerms(psTagged, rule.summary.lhs_terms);
    if (requirements.length === 0) return 'autonomous';
    let ruleTaint = null;
    for (const alternatives of requirements) {
        let requirementTaint = null;
        for (const requirement of alternatives) {
            requirementTaint = combineMovementTaint(
                requirementTaint,
                movementReachabilityTaint(psTagged, requirement.object, requirement.movement, movementStates)
            );
        }
        if (requirementTaint === null) return null;
        ruleTaint = combineMovementTaint(ruleTaint, requirementTaint);
    }
    return ruleTaint;
}

function setMovementState(movementStates, movementTag, taint) {
    const normalizedTaint = taint === 'autonomous' ? 'exclusive' : taint;
    const previous = movementStates.get(movementTag) || null;
    const next = combineMovementTaint(previous, normalizedTaint);
    if (previous === next) return false;
    movementStates.set(movementTag, next);
    return true;
}

function directionCoveredMovementStates(psTagged, activeEntries) {
    const movementStates = new Map(playerDirectionalMovementSeeds(psTagged).map(key => [key, 'covered']));
    let changed = true;
    while (changed) {
        changed = false;
        for (const entry of activeEntries) {
            const taint = ruleMovementRequirementTaint(psTagged, entry.rule, movementStates);
            if (taint === null) continue;
            for (const movementTag of movementEffectsFromTerms(psTagged, entry.rule.summary.rhs_terms)) {
                changed = setMovementState(movementStates, movementTag, 'covered') || changed;
            }
        }
    }
    return movementStates;
}

function visibleActionBranchObjectMutation(psTagged, rule) {
    const cosmeticObjects = cosmeticObjectNameSet(psTagged);
    return (rule.tags.objects_written || []).some(objectName => !cosmeticObjects.has(objectName))
        || (rule.tags.objects_erased || []).some(objectName => !cosmeticObjects.has(objectName));
}

function visibleActionBranchMovementEffects(psTagged, rule) {
    const cosmeticObjects = cosmeticObjectNameSet(psTagged);
    return movementEffectsFromTerms(psTagged, rule.summary.rhs_terms)
        .filter(movementTag => !cosmeticObjects.has(movementKeyObjectName(movementTag)));
}

function ambiguousActionDirectionSourceLines(psTagged, activeEntries) {
    const playerObjects = playerObjectNameSet(psTagged);
    const directionsBySourceLine = new Map();
    for (const entry of activeEntries) {
        const rule = entry.rule;
        if (!rule.tags.reads_action) continue;
        const directions = visibleActionBranchMovementEffects(psTagged, rule)
            .filter(movementTag => playerObjects.has(movementKeyObjectName(movementTag)))
            .map(movementKeyMovementName)
            .filter(movement => CARDINAL_MOVEMENTS.includes(movement));
        if (directions.length === 0) continue;
        if (!directionsBySourceLine.has(rule.source_line)) {
            directionsBySourceLine.set(rule.source_line, new Set());
        }
        addValues(directionsBySourceLine.get(rule.source_line), directions);
    }
    return new Set(Array.from(directionsBySourceLine.entries())
        .filter(([_line, directions]) => directions.size > 1)
        .map(([line]) => line));
}

function directionConsumedMovements(psTagged, activeEntries, directionMovementStates) {
    const consumed = new Set();
    for (const entry of activeEntries) {
        const rule = entry.rule;
        const taint = ruleMovementRequirementTaint(psTagged, rule, directionMovementStates);
        if (taint === null) continue;
        const written = new Set(rule.tags.movements_written || []);
        for (const movementTag of rule.tags.movements_removed || []) {
            if (written.has(movementTag)) continue;
            const objectName = movementKeyObjectName(movementTag);
            const alternatives = concreteMovements(movementKeyMovementName(movementTag));
            for (const layerObject of layerObjectsForObject(psTagged, objectName)) {
                for (const movement of alternatives) consumed.add(`${layerObject}:${movement}`);
            }
        }
    }
    return consumed;
}

function actionBranchMovementEffectsCoveredByDirectionInputs(psTagged, rule, movementEffects, directionMovements, directionConsumed, ambiguousSourceLines) {
    if (ambiguousSourceLines.has(rule.source_line)) return false;
    const playerObjects = playerObjectNameSet(psTagged);
    const cardinalDirections = new Set();
    const covered = movementEffects.every(movementTag => {
        if (!directionMovements.has(movementTag)) return false;
        if (directionConsumed.has(movementTag)) return false;
        const objectName = movementKeyObjectName(movementTag);
        const movement = movementKeyMovementName(movementTag);
        if (CARDINAL_MOVEMENTS.includes(movement)) {
            cardinalDirections.add(movement);
        }
        return playerObjects.has(objectName)
            && (CARDINAL_MOVEMENTS.includes(movement) || movement === 'moving');
    });
    return covered && cardinalDirections.size <= 1;
}

function actionExclusiveRuleReasons(psTagged, rule, reachabilityTaint, directionMovements, directionConsumed, ambiguousSourceLines) {
    const movementEffects = uniqueSorted(visibleActionBranchMovementEffects(psTagged, rule));
    const movementCovered = actionBranchMovementEffectsCoveredByDirectionInputs(
        psTagged,
        rule,
        movementEffects,
        directionMovements,
        directionConsumed,
        ambiguousSourceLines
    );
    const semanticCommand = rule.summary.semantic_commands.some(command => command !== 'again');
    const visibleObjectMutation = visibleActionBranchObjectMutation(psTagged, rule);
    const reasons = [];
    if (rule.tags.has_again) reasons.push('queues_again');
    if (semanticCommand) reasons.push('semantic_command');
    if (rule.rigid) reasons.push('rigid_rule');
    if (reachabilityTaint === 'autonomous') reasons.push('autonomous_solver_active_rule');
    if (visibleObjectMutation) reasons.push('action_may_mutate_objects');
    if (rule.tags.reads_action && (reasons.length > 0 || !movementCovered)) reasons.push('reads_action');
    if (!movementCovered) {
        if (movementEffects.some(movementKeyInvalidatesStatic)) {
            reasons.push('action_may_create_directional_movement');
        }
    }
    return uniqueSorted(reasons);
}

function actionChangesOnlyTransientObjects(uniqueBlockers, blockerRules) {
    if (uniqueBlockers.some(reason => reason !== 'autonomous_solver_active_rule'
        && reason !== 'action_may_mutate_objects')) return false;

    const changedObjects = uniqueSorted(blockerRules.flatMap(rule => rule.changed_objects || []));
    const transientChangedObjects = uniqueSorted(blockerRules.flatMap(rule => rule.transient_changed_objects || []));
    const movementEffects = uniqueSorted(blockerRules.flatMap(rule => rule.movement_effects || []));
    return changedObjects.length > 0
        && sameArray(changedObjects, transientChangedObjects)
        && movementEffects.length === 0;
}

function deriveMovementActionFacts(psTagged) {
    const activeEntries = allRuleEntries(psTagged).filter(entry =>
        entry.rule.tags.solver_state_active
        && !ruleProjectsToCosmeticMutationOnly(psTagged, entry.rule)
    );
    const activeRules = activeEntries.map(entry => entry.rule);
    if (psTagged.game.tags.has_action_input === false) {
        return [
            fact('movement_action', 'movements_reachable_from_action_input', 'proved', {
                value: [],
                proof: ['noaction_metadata_disables_action_input'],
            }),
            fact('movement_action', 'action_unnecessary', 'proved', {
                value: true,
                blockers: [],
                proof: ['noaction_metadata_disables_action_input'],
                evidence: [],
            }),
            fact('movement_action', 'action_unnecessary_diagnostics', 'proved', {
                value: {
                    hypotheses: ['already_noaction_metadata'],
                    blockers: [],
                    blocker_rules: [],
                },
                proof: ['noaction_metadata_disables_action_input'],
            }),
        ];
    }
    const directionMovementStates = directionCoveredMovementStates(psTagged, activeEntries);
    const directionMovements = new Set(directionMovementStates.keys());
    const directionConsumed = directionConsumedMovements(psTagged, activeEntries, directionMovementStates);
    const ambiguousSourceLines = ambiguousActionDirectionSourceLines(psTagged, activeEntries);
    const possibleMovements = new Set(playerActionMovementSeeds(psTagged));
    const movementStates = new Map(Array.from(possibleMovements, movementTag => [movementTag, 'exclusive']));
    const blockerRulesById = new Map();
    let actionEffectsCoveredByDirectionalInputs = false;
    let changed = true;
    while (changed) {
        changed = false;
        for (const entry of activeEntries) {
            const rule = entry.rule;
            const reachabilityTaint = ruleMovementRequirementTaint(psTagged, rule, movementStates);
            if (reachabilityTaint === null) continue;
            const reasons = reachabilityTaint === 'covered'
                ? []
                : actionExclusiveRuleReasons(psTagged, rule, reachabilityTaint, directionMovements, directionConsumed, ambiguousSourceLines);
            const diagnostic = actionUnnecessaryRuleDiagnostic(psTagged, entry, reasons);
            if (diagnostic && diagnostic.reasons.length > 0) {
                blockerRulesById.set(diagnostic.rule_id, diagnostic);
            }
            const movementEffects = reasons.length === 0
                ? visibleActionBranchMovementEffects(psTagged, rule)
                : movementEffectsFromTerms(psTagged, rule.summary.rhs_terms);
            if (reachabilityTaint !== 'covered'
                && reasons.length === 0
                && movementEffects.some(movementTag => directionMovements.has(movementTag))) {
                actionEffectsCoveredByDirectionalInputs = true;
            }
            for (const movementTag of movementEffects) {
                const nextTaint = reasons.length === 0 && directionMovements.has(movementTag)
                    ? 'covered'
                    : reachabilityTaint;
                if (!possibleMovements.has(movementTag)) {
                    possibleMovements.add(movementTag);
                    changed = true;
                }
                changed = setMovementState(movementStates, movementTag, nextTaint) || changed;
            }
        }
    }
    const blockerRules = Array.from(blockerRulesById.values())
        .sort((left, right) => left.source_line - right.source_line || compareNumericNames(left.rule_id, right.rule_id));
    const uniqueBlockers = uniqueSorted(blockerRules.flatMap(rule => rule.reasons));
    // These are diagnostic hypotheses only. Local direction coverage and
    // transient writes do not establish equivalence of complete turns.
    // Only the explicit noaction branch above certifies a disabled input.
    const candidate = uniqueBlockers.length === 0 || actionChangesOnlyTransientObjects(uniqueBlockers, blockerRules);
    const reportedBlockers = candidate ? [] : uniqueBlockers;
    const hypothesis = uniqueBlockers.length > 0
        ? 'input_independent_turn_effects_do_not_require_action_input'
        : actionEffectsCoveredByDirectionalInputs
            ? 'action_effects_covered_by_directional_inputs'
            : 'no_reachable_action_effects';
    return [
        fact('movement_action', 'movements_reachable_from_action_input', 'proved', {
            value: Array.from(possibleMovements).sort(),
            proof: ['conservative_movement_reachability_fixpoint'],
        }),
        fact('movement_action', 'action_unnecessary', candidate ? 'candidate' : 'rejected', {
            value: candidate,
            blockers: reportedBlockers,
            evidence: activeRules.map(rule => rule.id),
        }),
        actionUnnecessaryDiagnosticsFact(reportedBlockers, candidate ? [] : blockerRules, hypothesis),
    ];
}

function termMentionsObject(term, objectName) {
    return (term.expanded_objects || []).includes(objectName);
}

function ruleMayAffectObject(psTagged, rule, objectName) {
    if (!rule.tags.solver_state_active || !rule.tags.object_mutating) return false;
    return objectWriteNames(psTagged, rule).has(objectName);
}

function ruleMayCreateObject(psTagged, rule, objectName) {
    if (!rule.tags.solver_state_active || !rule.tags.object_mutating) return false;
    return ruleFlowWrites(psTagged, rule).object_present.has(objectName);
}

function ruleMayDestroyObject(psTagged, rule, objectName) {
    if (!rule.tags.solver_state_active || !rule.tags.object_mutating) return false;
    return ruleFlowWrites(psTagged, rule).object_absent.has(objectName);
}

function ruleMayChangeObjectCount(psTagged, rule, objectName) {
    return ruleCountChangedObjects(psTagged, rule).has(objectName);
}

function incrementCount(map, objectName) {
    map.set(objectName, (map.get(objectName) || 0) + 1);
}

function addCountDelta(delta, objectName, amount) {
    const next = (delta.get(objectName) || 0) + amount;
    if (next === 0) {
        delta.delete(objectName);
    } else {
        delta.set(objectName, next);
    }
}

function concreteCellObjectsByLayer(psTagged, cell) {
    const byLayer = new Map();
    for (const term of cell || []) {
        if (term.kind !== 'present' || !term.ref || term.ref.type !== 'object') {
            return null;
        }
        const layer = layerForObject(psTagged, term.ref.name);
        if (byLayer.has(layer)) {
            return null;
        }
        byLayer.set(layer, term.ref.name);
    }
    return byLayer;
}

function exactRuleCountDelta(psTagged, rule) {
    if (!rule.tags.solver_state_active || !rule.tags.object_mutating) return new Map();
    if (ruleOverlapExposedObjects(psTagged, rule).size > 0) return null;

    const delta = new Map();
    const rowCount = Math.max(rule.lhs.length, rule.rhs.length);
    for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
        const lhsRow = rule.lhs[rowIndex] || [];
        const rhsRow = rule.rhs[rowIndex] || [];
        const cellCount = maxCellsInRows(lhsRow, rhsRow);
        for (let cellIndex = 0; cellIndex < cellCount; cellIndex++) {
            const lhsByLayer = concreteCellObjectsByLayer(psTagged, lhsRow[cellIndex] || []);
            const rhsByLayer = concreteCellObjectsByLayer(psTagged, rhsRow[cellIndex] || []);
            if (lhsByLayer === null || rhsByLayer === null) {
                return null;
            }

            const layers = new Set(lhsByLayer.keys());
            addValues(layers, rhsByLayer.keys());
            for (const layer of layers) {
                const lhsObject = lhsByLayer.get(layer) || null;
                const rhsObject = rhsByLayer.get(layer) || null;
                if (rhsObject !== null && lhsObject === null) {
                    return null;
                }
                if (lhsObject !== null && rhsObject !== null && lhsObject !== rhsObject) {
                    addCountDelta(delta, lhsObject, -1);
                    addCountDelta(delta, rhsObject, 1);
                } else if (lhsObject !== null && rhsObject === null) {
                    addCountDelta(delta, lhsObject, -1);
                }
            }
        }
    }
    return delta;
}

function exactDeltaTransformPair(delta) {
    const entries = Array.from(delta.entries()).filter(([_objectName, amount]) => amount !== 0);
    if (entries.length !== 2) return null;
    const decrements = entries.filter(([_objectName, amount]) => amount === -1);
    const increments = entries.filter(([_objectName, amount]) => amount === 1);
    if (decrements.length !== 1 || increments.length !== 1) return null;
    return [decrements[0][0], increments[0][0]];
}

function unionFindRoot(parents, objectName) {
    let parent = parents.get(objectName);
    if (parent === undefined) {
        parents.set(objectName, objectName);
        return objectName;
    }
    if (parent !== objectName) {
        parent = unionFindRoot(parents, parent);
        parents.set(objectName, parent);
    }
    return parent;
}

function unionFindUnion(parents, left, right) {
    const leftRoot = unionFindRoot(parents, left);
    const rightRoot = unionFindRoot(parents, right);
    if (leftRoot !== rightRoot) {
        parents.set(rightRoot, leftRoot);
    }
}

function linearCountCandidateComponents(deltaByRuleId, activeRules) {
    const parents = new Map();
    const ruleIdsByEdge = new Map();
    for (const rule of activeRules) {
        const delta = deltaByRuleId.get(rule.id);
        if (!delta) continue;
        const pair = exactDeltaTransformPair(delta);
        if (!pair) continue;
        unionFindUnion(parents, pair[0], pair[1]);
        const edgeKey = pair.slice().sort(compareNumericNames).join('\u0000');
        if (!ruleIdsByEdge.has(edgeKey)) ruleIdsByEdge.set(edgeKey, []);
        ruleIdsByEdge.get(edgeKey).push(rule.id);
    }

    const componentsByRoot = new Map();
    for (const objectName of parents.keys()) {
        const root = unionFindRoot(parents, objectName);
        if (!componentsByRoot.has(root)) componentsByRoot.set(root, new Set());
        componentsByRoot.get(root).add(objectName);
    }

    return Array.from(componentsByRoot.values())
        .map(component => uniqueSorted(component))
        .filter(component => component.length >= 2)
        .map(component => {
            const ruleIds = new Set();
            for (let left = 0; left < component.length; left++) {
                for (let right = left + 1; right < component.length; right++) {
                    const edgeKey = [component[left], component[right]].sort(compareNumericNames).join('\u0000');
                    addValues(ruleIds, ruleIdsByEdge.get(edgeKey) || []);
                }
            }
            return { objects: component, transform_rule_ids: uniqueSorted(ruleIds) };
        })
        .sort((left, right) => left.objects.join('\u0000').localeCompare(right.objects.join('\u0000'), undefined, { numeric: true }));
}

function ruleWritesAnyObject(psTagged, rule, objects) {
    const objectSet = new Set(objects);
    for (const objectName of objectWriteNames(psTagged, rule)) {
        if (objectSet.has(objectName)) return true;
    }
    return false;
}

function deriveLinearCountInvariantFacts(psTagged) {
    const activeRules = allRuleEntries(psTagged).map(entry => entry.rule).filter(rule => rule.tags.solver_state_active);
    const deltaByRuleId = new Map(activeRules.map(rule => [rule.id, exactRuleCountDelta(psTagged, rule)]));
    const components = linearCountCandidateComponents(deltaByRuleId, activeRules);
    const results = [];
    for (const component of components) {
        const componentSet = new Set(component.objects);
        const blockers = [];
        if (component.objects.some(name => !layerExclusive(psTagged, layerForObject(psTagged, name)))) {
            blockers.push('layer_exclusivity_unproved');
        }
        const evidence = new Set(component.transform_rule_ids);
        for (const rule of activeRules) {
            if (!rule.tags.object_mutating) continue;
            const delta = deltaByRuleId.get(rule.id);
            if (delta === null) {
                if (ruleWritesAnyObject(psTagged, rule, component.objects)) {
                    blockers.push('unknown_count_delta_rule');
                    evidence.add(rule.id);
                }
                continue;
            }
            let componentDelta = 0;
            for (const objectName of componentSet) {
                componentDelta += delta.get(objectName) || 0;
            }
            if (componentDelta !== 0) {
                blockers.push('component_sum_delta_nonzero');
                evidence.add(rule.id);
            }
        }
        const uniqueBlockers = uniqueSorted(blockers);
        const terms = component.objects.map(objectName => ({ object: objectName, coefficient: 1 }));
        const value = {
            invariant: 'count_sum_preserved',
            objects: component.objects,
            terms,
            transform_rule_ids: component.transform_rule_ids,
        };
        results.push(fact('linear_count_invariants', `count_sum_${component.objects.join('_')}_preserved`, uniqueBlockers.length === 0 ? 'proved' : 'rejected', {
            subjects: { objects: component.objects },
            value,
            proof: uniqueBlockers.length === 0 ? ['exact_count_delta_component_sum_zero'] : [],
            blockers: uniqueBlockers,
            evidence: uniqueSorted(evidence),
        }));
    }
    return results;
}

function cellPlayerMovements(cell, players) {
    const movements = new Set();
    for (const term of cell || []) {
        if (term.kind !== 'present' || !CARDINAL_MOVEMENTS.includes(term.movement)) continue;
        if ((term.expanded_objects || []).some(objectName => players.has(objectName))) {
            movements.add(term.movement);
        }
    }
    return movements;
}

function cellPushableObjects(cell, players) {
    const objects = new Set();
    for (const term of cell || []) {
        if (term.kind !== 'present' || term.movement !== null) continue;
        for (const objectName of term.expanded_objects || []) {
            if (!players.has(objectName)) objects.add(objectName);
        }
    }
    return objects;
}

function cellWritesObjectMovement(cell, objectName, movement) {
    return (cell || []).some(term =>
        term.kind === 'present'
        && term.movement === movement
        && (term.expanded_objects || []).includes(objectName)
    );
}

function adjacentCellsHavePusherSignature(playerCell, pushableCell, rhsPushableCell, players) {
    const playerMovements = cellPlayerMovements(playerCell, players);
    if (playerMovements.size === 0) return false;
    const pushables = cellPushableObjects(pushableCell, players);
    if (pushables.size === 0) return false;
    for (const movement of playerMovements) {
        for (const objectName of pushables) {
            if (cellWritesObjectMovement(rhsPushableCell, objectName, movement)) {
                return true;
            }
        }
    }
    return false;
}

function ruleHasPusherSignature(psTagged, rule) {
    if (!rule.tags.solver_state_active || !rule.tags.writes_movement) return false;
    const players = playerObjectNameSet(psTagged);
    if (players.size === 0) return false;

    for (let rowIndex = 0; rowIndex < rule.lhs.length; rowIndex++) {
        const lhsRow = rule.lhs[rowIndex] || [];
        const rhsRow = rule.rhs[rowIndex] || [];
        for (let cellIndex = 0; cellIndex + 1 < lhsRow.length; cellIndex++) {
            if (adjacentCellsHavePusherSignature(
                lhsRow[cellIndex],
                lhsRow[cellIndex + 1],
                rhsRow[cellIndex + 1] || [],
                players
            )) {
                return true;
            }
            if (adjacentCellsHavePusherSignature(
                lhsRow[cellIndex + 1],
                lhsRow[cellIndex],
                rhsRow[cellIndex] || [],
                players
            )) {
                return true;
            }
        }
    }
    return false;
}

function ruleMechanicSchemas(psTagged, rule) {
    const schemas = new Set();
    if (!rule.tags.solver_state_active) return schemas;

    const exactDelta = exactRuleCountDelta(psTagged, rule);
    const transformPair = exactDelta && exactDeltaTransformPair(exactDelta);
    if (transformPair) {
        schemas.add('transformer');
    }

    const countEffects = ruleCountEffectObjects(psTagged, rule);
    if (!transformPair && countEffects.increases.size > 0) {
        schemas.add('spawner');
    }

    if (ruleHasPusherSignature(psTagged, rule)) {
        schemas.add('pusher');
    }

    return schemas;
}

function deriveMechanicProfileFacts(psTagged) {
    const ruleSchemaCounts = new Map();
    const ruleIdsBySchema = new Map();
    const uncategorizedRuleIds = [];
    for (const { rule } of allRuleEntries(psTagged)) {
        if (!rule.tags.solver_state_active) continue;
        const schemas = ruleMechanicSchemas(psTagged, rule);
        if (schemas.size === 0) {
            uncategorizedRuleIds.push(rule.id);
            continue;
        }
        for (const schema of schemas) {
            ruleSchemaCounts.set(schema, (ruleSchemaCounts.get(schema) || 0) + 1);
            if (!ruleIdsBySchema.has(schema)) ruleIdsBySchema.set(schema, []);
            ruleIdsBySchema.get(schema).push(rule.id);
        }
    }

    const schemas = uniqueSorted(ruleSchemaCounts.keys());
    const blockers = [];
    if (psTagged.game.tags.has_random) blockers.push('random_mechanics');
    if (psTagged.game.tags.has_rigid) blockers.push('rigid_mechanics');
    if (psTagged.game.tags.has_autonomous_tick_rules) blockers.push('autonomous_tick_rules');
    if (uncategorizedRuleIds.length > 0) blockers.push('uncategorized_solver_active_rules');

    const ruleSchemaCountObject = {};
    const ruleIdsBySchemaObject = {};
    for (const schema of schemas) {
        ruleSchemaCountObject[schema] = ruleSchemaCounts.get(schema);
        ruleIdsBySchemaObject[schema] = uniqueSorted(ruleIdsBySchema.get(schema) || []);
    }
    psTagged.game.tags.mechanic_profile = {
        schemas,
        rule_schema_counts: ruleSchemaCountObject,
        blockers: uniqueSorted(blockers),
    };

    return [fact('mechanic_profile', 'mechanic_profile', 'candidate', {
        subjects: { rules: allRuleEntries(psTagged).map(entry => entry.rule.id) },
        value: {
            schemas,
            rule_schema_counts: ruleSchemaCountObject,
            rule_ids_by_schema: ruleIdsBySchemaObject,
            blockers: uniqueSorted(blockers),
            uncategorized_rule_ids: uniqueSorted(uncategorizedRuleIds),
        },
        proof: schemas.length > 0 ? ['syntactic_rule_mechanic_fingerprints'] : [],
        blockers: uniqueSorted(blockers),
        evidence: uniqueSorted(Object.values(ruleIdsBySchemaObject).flat().concat(uncategorizedRuleIds)),
    })];
}

function roleObjectNameSet(psTagged, canonicalName) {
    const role = String(canonicalName).toLowerCase();
    const property = psTagged.properties.find(item =>
        item.canonical_name === role || item.name.toLowerCase() === role
    );
    if (property) return new Set(property.members);
    const object = psTagged.objects.find(item =>
        item.canonical_name === role || item.name.toLowerCase() === role
    );
    return new Set(object ? [object.name] : []);
}

function backgroundObjectNameSet(psTagged) {
    return roleObjectNameSet(psTagged, 'background');
}

function deriveSolverHashProjectionFacts(psTagged) {
    const structuralObjects = new Set(playerObjectNameSet(psTagged));
    addValues(structuralObjects, backgroundObjectNameSet(psTagged));
    const projectedObjects = uniqueSorted((psTagged.objects || [])
        .filter(object => object.tags && object.tags.cosmetic === true)
        .map(object => object.name)
        .filter(objectName => !structuralObjects.has(objectName)));
    const projectedLayers = Array.from(new Set(projectedObjects
        .map(objectName => layerForObject(psTagged, objectName))
        .filter(layer => Number.isInteger(layer))))
        .sort((left, right) => left - right);
    const transientObjects = uniqueSorted((psTagged.objects || [])
        .filter(object => transientBoundaryStatusForObject(psTagged, object.name).status === 'proved')
        .map(object => object.name));
    const blockers = [];
    if (psTagged.game.tags.has_random) blockers.push('random_mechanics');
    if (psTagged.game.tags.has_again) blockers.push('again_observes_board_change');
    if (psTagged.collision_layers.some(layer => !layer.tags.layer_exclusivity_proved)) blockers.push('layer_exclusivity_unproved');
    const value = {
        projected_objects: projectedObjects,
        projected_layers: projectedLayers,
        transient_objects: transientObjects,
        blockers: uniqueSorted(blockers),
        scope: 'solver_hash_only',
    };
    const proof = [];
    if (projectedObjects.length > 0) proof.push('cosmetic_objects_do_not_affect_win_relevant_behavior');
    if (transientObjects.length > 0) proof.push('transient_objects_absent_at_stable_boundaries');
    return [fact('solver_hash_projection', 'solver_hash_projection', 'candidate', {
        subjects: { objects: uniqueSorted(projectedObjects.concat(transientObjects)), layers: projectedLayers },
        value,
        proof,
        blockers: value.blockers,
        evidence: uniqueSorted(projectedObjects.concat(transientObjects)),
        tags: { solver_scoped: true },
    })];
}

// Cells in different rows of one rule can match the same board cell. The
// engine matches every row first and then replaces row by row, so a later
// row's replacement sees what an earlier row did to that cell. Per-cell count
// reasoning assumes each cell acts on the board as it was before the rule ran.
// That breaks for an object when an earlier coinciding cell really changes it
// and the later cell was counted as a definite create, destroy or keep (its
// own LHS fixed whether the object was there). Returns those objects.
const overlapExposedObjectsCache = new WeakMap();
function ruleOverlapExposedObjects(psTagged, rule) {
    if (overlapExposedObjectsCache.has(rule)) return overlapExposedObjectsCache.get(rule);
    const cells = ruleWritingCells(psTagged, rule);
    const exposed = new Set();
    for (const [earlier, later] of coincidingCellPairs(psTagged, cells)) {
        const joint = earlier.lhsCell.concat(later.lhsCell);
        for (const objectName of new Set([...earlier.sets, ...earlier.clears])) {
            if (!later.sets.has(objectName) && !later.clears.has(objectName)) continue;
            // A cell that sets an object also clears it first; it ends present.
            const earlierNoop = earlier.sets.has(objectName)
                ? requiredPresentObjectSet(joint).has(objectName)
                : lhsCellExcludesObject(psTagged, joint, objectName);
            if (earlierNoop) continue;
            const laterDefinite = requiredPresentObjectSet(later.lhsCell).has(objectName)
                || lhsCellExcludesObject(psTagged, later.lhsCell, objectName);
            if (laterDefinite) exposed.add(objectName);
        }
    }
    overlapExposedObjectsCache.set(rule, exposed);
    return exposed;
}

// Writing cells of a rule, in row order, with their object writes.
function ruleWritingCells(psTagged, rule) {
    const cells = [];
    const rowCount = Math.max(rule.lhs.length, rule.rhs.length);
    for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
        const lhsRow = rule.lhs[rowIndex] || [];
        const rhsRow = rule.rhs[rowIndex] || [];
        const cellCount = maxCellsInRows(lhsRow, rhsRow);
        for (let cellIndex = 0; cellIndex < cellCount; cellIndex++) {
            const lhsCell = lhsRow[cellIndex] || [];
            const rhsCell = rhsRow[cellIndex] || [];
            if (lhsCell.concat(rhsCell).some(term => term.ref && term.ref.type === 'ellipsis')) continue;
            const writes = cellObjectWrites(psTagged, lhsCell, rhsCell);
            if (writes.sets.size > 0 || writes.clears.size > 0) cells.push({ rowIndex, cellIndex, lhsCell, rhsCell, ...writes });
        }
    }
    return cells;
}

// Within a tuple only different rows can coincide. Across match tuples two
// offsets of a single row can also write to the same board cell.
function* coincidingCellPairs(psTagged, cells, includeOtherMatches = false) {
    for (let left = 0; left < cells.length; left++) {
        for (let right = left + 1; right < cells.length; right++) {
            if (!includeOtherMatches && cells[left].rowIndex === cells[right].rowIndex) continue;
            if (lhsCellsMayCoincide(psTagged, cells[left].lhsCell, cells[right].lhsCell)) yield [cells[left], cells[right]];
        }
    }
}

// Keep the conflicting assignments and their pattern offsets. The sign of
// the row difference also tells us which write runs last within one tuple.
const overlapWriteConflictsCache = new WeakMap();
function ruleOverlapWriteConflicts(psTagged, rule) {
    if (overlapWriteConflictsCache.has(rule)) return overlapWriteConflictsCache.get(rule);
    const conflicts = [];
    if (rule.tags.object_mutating && (rule.lhs.length > 1 || rule.lhs[0]?.length > 1)) {
        const cells = ruleWritingCells(psTagged, rule);
        for (const [left, right] of coincidingCellPairs(psTagged, cells, true)) {
            for (const [set, clear] of [[left, right], [right, left]]) {
                for (const object of set.sets) {
                    if (!clear.clears.has(object)) continue;
                    conflicts.push({
                        object,
                        set: { row: set.rowIndex, cell: set.cellIndex },
                        clear: { row: clear.rowIndex, cell: clear.cellIndex },
                        reason: set.rowIndex === clear.rowIndex ? 'overlapping_matches' : 'coincident_rows',
                    });
                }
            }
        }
    }
    overlapWriteConflictsCache.set(rule, conflicts);
    return conflicts;
}

// Objects whose presence bit the cell's replacement may set or clear.
function cellObjectWrites(psTagged, lhsCell, rhsCell) {
    const sets = new Set();
    const clears = new Set();
    const lhsProperties = lhsCell.filter(term => term.kind === 'present' && term.ref && term.ref.type === 'object_set');
    const carried = rhsTerm => rhsTerm.kind === 'present' && rhsTerm.ref && rhsTerm.ref.type === 'object_set'
        && rhsTermIsSameLhsProperty(lhsProperties, rhsTerm);
    const rhsConcrete = new Set();
    for (const term of rhsCell) {
        if (term.kind === 'absent') {
            addValues(clears, termObjects(term));
            continue;
        }
        if (term.kind !== 'present' && term.kind !== 'random_object') continue;
        if (term.ref && term.ref.type === 'ellipsis') continue;
        if (carried(term)) continue;
        if (term.kind === 'present' && term.ref.type === 'object') addValues(rhsConcrete, termObjects(term));
        for (const objectName of termObjects(term)) {
            sets.add(objectName);
            for (const mate of layerObjectsForObject(psTagged, objectName)) {
                if (mate !== objectName) clears.add(mate);
            }
        }
    }
    for (const term of lhsCell) {
        if (term.kind !== 'present' || !term.ref || term.ref.type === 'ellipsis') continue;
        const kept = term.ref.type === 'object'
            ? termObjects(term).every(objectName => rhsConcrete.has(objectName))
            : rhsCell.some(rhsTerm => carried(rhsTerm) && sameObjectSet(term, rhsTerm));
        if (!kept) {
            // Dropping an occupied layer clears the whole slot. A previous
            // row can have replaced the matched object with a sibling.
            for (const name of termObjects(term)) addValues(clears, layerObjectsForObject(psTagged, name));
        }
    }
    // Within a replacement, a definite RHS set wins over the layer clear.
    for (const name of rhsConcrete) clears.delete(name);
    return { sets, clears };
}

// Only a term forced onto this layer excludes a sibling. A multi-layer OR
// can match elsewhere while an unrelated object occupies this slot.
function lhsCellExcludesObject(psTagged, lhsTerms, objectName, absent = absentObjectSet(lhsTerms)) {
    if (absent.has(objectName)) return true;
    const layer = layerForObject(psTagged, objectName);
    if (!layerExclusive(psTagged, layer)) return false;
    return lhsTerms.some(term => term.kind === 'present' && termObjects(term).length > 0
        && termObjects(term).every(name => layerForObject(psTagged, name) === layer)
        && !termObjects(term).includes(objectName));
}

const SINGLE_MOVEMENTS = new Set(['up', 'down', 'left', 'right', 'action', 'stationary']);

// False only when no board cell can satisfy both LHS cell patterns at once.
function lhsCellsMayCoincide(psTagged, leftCell, rightCell) {
    const conflicts = (aCell, bCell) => {
        const absent = absentObjectSet(bCell);
        for (const aTerm of aCell) {
            if (aTerm.kind !== 'present') continue;
            const aObjects = termObjects(aTerm);
            if (aObjects.length === 0) continue;
            if (aObjects.every(objectName => absent.has(objectName))) return true;
            for (const bTerm of bCell) {
                if (bTerm.kind !== 'present') continue;
                const bObjects = termObjects(bTerm);
                if (bObjects.length === 0) continue;
                const layers = new Set(aObjects.concat(bObjects).map(objectName => layerForObject(psTagged, objectName)));
                if (layers.size === 1 && layerExclusive(psTagged, layerForObject(psTagged, aObjects[0]))
                    && !aObjects.some(objectName => bObjects.includes(objectName))) return true;
                if (aTerm.ref.type === 'object' && bTerm.ref.type === 'object' && aObjects[0] === bObjects[0]
                    && SINGLE_MOVEMENTS.has(aTerm.movement) && SINGLE_MOVEMENTS.has(bTerm.movement)
                    && aTerm.movement !== bTerm.movement) return true;
            }
        }
        return false;
    };
    return !conflicts(leftCell, rightCell) && !conflicts(rightCell, leftCell);
}

function ruleCountEffectObjects(psTagged, rule) {
    const effects = {
        increases: new Set(),
        decreases: new Set(),
    };
    if (!rule.tags.solver_state_active || !rule.tags.object_mutating) return effects;

    const guaranteedCreates = new Map();
    const guaranteedDestroys = new Map();
    const rowCount = Math.max(rule.lhs.length, rule.rhs.length);
    for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
        const lhsRow = rule.lhs[rowIndex] || [];
        const rhsRow = rule.rhs[rowIndex] || [];
        const cellCount = maxCellsInRows(lhsRow, rhsRow);
        for (let cellIndex = 0; cellIndex < cellCount; cellIndex++) {
            const lhsCell = lhsRow[cellIndex] || [];
            const rhsCell = rhsRow[cellIndex] || [];
            const lhsPresent = presentObjectSet(lhsCell);
            const lhsAbsent = absentObjectSet(lhsCell);
            const rhsAbsent = absentObjectSet(rhsCell);
            const lhsRequiredPresent = requiredPresentObjectSet(lhsCell);
            const rhsRequiredPresent = requiredPresentObjectSet(rhsCell);
            const rhsInferredPresent = inferredRhsPropertyObjectSet(psTagged, lhsCell, rhsCell);
            const possibleCellObjects = new Set();
            addValues(possibleCellObjects, lhsPresent);
            addValues(possibleCellObjects, lhsRequiredPresent);
            addValues(possibleCellObjects, rhsRequiredPresent);
            addValues(possibleCellObjects, rhsInferredPresent);
            addValues(possibleCellObjects, rhsAbsent);

            for (const term of rhsCell) {
                if (term.kind !== 'present' && term.kind !== 'random_object') continue;
                addValues(possibleCellObjects, termObjects(term).flatMap(objectName =>
                    layerObjectsForObject(psTagged, objectName)
                ));
                if (term.kind === 'random_object') addValues(effects.increases, termObjects(term));
                if (term.kind === 'present'
                    && term.ref
                    && term.ref.type === 'object_set'
                    && !termObjects(term).every(objectName => rhsInferredPresent.has(objectName))) {
                    addValues(effects.increases, termObjects(term));
                }
            }

            for (const objectName of possibleCellObjects) {
                const lhsGuaranteesObject = lhsRequiredPresent.has(objectName);
                const rhsInferredObject = rhsInferredPresent.has(objectName);
                const rhsPreservesObject = !rhsAbsent.has(objectName)
                    && (rhsRequiredPresent.has(objectName) || rhsInferredObject);
                const couldContainObject = !lhsCellExcludesObject(psTagged, lhsCell, objectName, lhsAbsent);

                if (rhsPreservesObject) {
                    if (!couldContainObject) {
                        incrementCount(guaranteedCreates, objectName);
                    } else if (!lhsGuaranteesObject && !rhsInferredObject) {
                        effects.increases.add(objectName);
                    }
                    continue;
                }

                if (couldContainObject) {
                    if (lhsGuaranteesObject) {
                        incrementCount(guaranteedDestroys, objectName);
                    } else if (lhsPresent.has(objectName) || rhsAbsent.has(objectName)) {
                        effects.decreases.add(objectName);
                    }

                    const objectLayer = layerForObject(psTagged, objectName);
                    const writesSameLayerObject = rhsCell.some(term =>
                        (term.kind === 'present' || term.kind === 'random_object')
                        && !(term.kind === 'present'
                            && term.ref
                            && term.ref.type === 'object_set'
                            && termObjects(term).every(termObject => rhsInferredPresent.has(termObject)))
                        && termObjects(term).some(termObject =>
                            termObject !== objectName && layerForObject(psTagged, termObject) === objectLayer
                        )
                    );
                    if (writesSameLayerObject) effects.decreases.add(objectName);
                }
            }
        }
    }

    const guaranteedObjects = new Set(guaranteedCreates.keys());
    addValues(guaranteedObjects, guaranteedDestroys.keys());
    for (const objectName of guaranteedObjects) {
        const createCount = guaranteedCreates.get(objectName) || 0;
        const destroyCount = guaranteedDestroys.get(objectName) || 0;
        if (createCount > destroyCount) effects.increases.add(objectName);
        if (destroyCount > createCount) effects.decreases.add(objectName);
    }

    // Where cells of different rows may be one board cell and both write an
    // object, creates and destroys can merge or undo each other: trust none
    // of its netting. It may decrease, and increase if any cell sets it.
    const exposed = ruleOverlapExposedObjects(psTagged, rule);
    if (exposed.size > 0) {
        const setSomewhere = new Set();
        for (const row of rule.rhs) {
            for (const cell of row) {
                for (const term of cell) {
                    if (term.kind === 'present' || term.kind === 'random_object') addValues(setSomewhere, termObjects(term));
                }
            }
        }
        for (const objectName of exposed) {
            effects.decreases.add(objectName);
            if (setSomewhere.has(objectName)) effects.increases.add(objectName);
        }
    }

    return effects;
}

function ruleCountChangedObjects(psTagged, rule) {
    const effects = ruleCountEffectObjects(psTagged, rule);
    const changed = new Set(effects.increases);
    addValues(changed, effects.decreases);
    return changed;
}

function playerObjectNameSet(psTagged) {
    const playerProperty = psTagged.properties.find(item =>
        item.canonical_name === 'player' || item.name.toLowerCase() === 'player'
    );
    if (playerProperty) return new Set(playerProperty.members);
    const playerObject = psTagged.objects.find(item =>
        item.canonical_name === 'player' || item.name.toLowerCase() === 'player'
    );
    return new Set(playerObject ? [playerObject.name] : []);
}

function ruleMovementMentionsObject(rule, objectName) {
    return rule.summary.lhs_terms.concat(rule.summary.rhs_terms).some(term =>
        term.movement !== null && termMentionsObject(term, objectName)
    );
}

function positiveObjectNamesFromTerms(terms) {
    return new Set(terms
        .filter(term => term.kind === 'present')
        .flatMap(term => term.expanded_objects || []));
}

function ruleMayCreateCollisionLayerObject(psTagged, rule, layer) {
    if (!rule.tags.solver_state_active || !rule.tags.object_mutating) return false;
    const lhsObjects = positiveObjectNamesFromTerms(rule.summary.lhs_terms);
    return rule.summary.rhs_terms.some(term => {
        if (term.kind !== 'present' && term.kind !== 'random_object') return false;
        return (term.expanded_objects || []).some(objectName =>
            layerForObject(psTagged, objectName) === layer
            && (term.kind === 'random_object' || !lhsObjects.has(objectName))
        );
    });
}

function addRuleForObject(map, objectName, rule) {
    if (!map.has(objectName)) map.set(objectName, []);
    map.get(objectName).push(rule);
}

function rulesForObject(map, objectName) {
    return map.get(objectName) || [];
}

function buildCountLayerRuleIndex(psTagged, activeRules) {
    const writersByObject = new Map();
    const creatorsByObject = new Map();
    const destroyersByObject = new Map();
    const movementRulesByObject = new Map();
    const layerCreateOverwritersByObject = new Map();
    const countChangersByObject = new Map();
    const countIncreasersByObject = new Map();
    const countDecreasersByObject = new Map();

    for (const rule of activeRules) {
        const writes = ruleFlowWrites(psTagged, rule);
        const writerObjects = new Set(writes.object_present);
        addValues(writerObjects, writes.object_absent);

        for (const objectName of writerObjects) addRuleForObject(writersByObject, objectName, rule);
        for (const objectName of writes.object_present) {
            addRuleForObject(creatorsByObject, objectName, rule);
        }
        for (const objectName of writes.object_absent) addRuleForObject(destroyersByObject, objectName, rule);

        const createdLayers = new Map();
        for (const objectName of writes.object_present) {
            const layer = layerForObject(psTagged, objectName);
            if (!createdLayers.has(layer)) createdLayers.set(layer, new Set());
            createdLayers.get(layer).add(objectName);
        }
        for (const objectName of writes.object_absent) {
            const createdOnLayer = createdLayers.get(layerForObject(psTagged, objectName));
            if (createdOnLayer && [...createdOnLayer].some(createdName => createdName !== objectName)) {
                addRuleForObject(layerCreateOverwritersByObject, objectName, rule);
            }
        }

        const countEffects = ruleCountEffectObjects(psTagged, rule);
        const countChangedObjects = new Set(countEffects.increases);
        addValues(countChangedObjects, countEffects.decreases);
        for (const objectName of countChangedObjects) {
            addRuleForObject(countChangersByObject, objectName, rule);
        }
        for (const objectName of countEffects.increases) addRuleForObject(countIncreasersByObject, objectName, rule);
        for (const objectName of countEffects.decreases) addRuleForObject(countDecreasersByObject, objectName, rule);

        const movementObjects = new Set((rule.tags.movements_written || [])
            .filter(movementKeyInvalidatesStatic)
            .map(movementKeyObjectName));
        for (const objectName of movementObjects) addRuleForObject(movementRulesByObject, objectName, rule);
    }

    return {
        writersByObject,
        creatorsByObject,
        destroyersByObject,
        movementRulesByObject,
        layerCreateOverwritersByObject,
        countChangersByObject,
        countIncreasersByObject,
        countDecreasersByObject,
    };
}

function deriveCountLayerInvariantFacts(psTagged) {
    const activeRules = allRuleEntries(psTagged).map(entry => entry.rule).filter(rule => rule.tags.solver_state_active);
    const ruleIndex = buildCountLayerRuleIndex(psTagged, activeRules);
    const playerObjects = playerObjectNameSet(psTagged);
    const levelCounts = playableLevelObjectCounts(psTagged);
    const results = [];
    for (const object of psTagged.objects) {
        const writers = rulesForObject(ruleIndex.writersByObject, object.name);
        const countChangers = rulesForObject(ruleIndex.countChangersByObject, object.name);
        const countIncreasers = rulesForObject(ruleIndex.countIncreasersByObject, object.name);
        const countDecreasers = rulesForObject(ruleIndex.countDecreasersByObject, object.name);
        const creators = rulesForObject(ruleIndex.creatorsByObject, object.name);
        const destroyers = rulesForObject(ruleIndex.destroyersByObject, object.name);
        const movementRules = rulesForObject(ruleIndex.movementRulesByObject, object.name);
        const layerCreateOverwriters = rulesForObject(ruleIndex.layerCreateOverwritersByObject, object.name);
        const layer = psTagged.collision_layers[object.layer];
        const exclusive = layer.tags.layer_exclusivity_proved;
        const countBlockers = exclusive ? [] : ['layer_exclusivity_unproved'];
        const staticBlockers = countBlockers.slice();
        if (countChangers.length > 0) countBlockers.push('object_written_by_solver_active_rule');
        if (writers.length > 0) staticBlockers.push('object_written_by_solver_active_rule');
        if (layerCreateOverwriters.length > 0) staticBlockers.push('collision_layer_object_may_be_created');
        if (movementRules.length > 0 || playerObjects.has(object.name)) staticBlockers.push('object_may_receive_movement');
        object.tags.may_be_created = creators.length > 0;
        object.tags.may_be_destroyed = destroyers.length > 0;
        object.tags.quantity = {
            never_increases: exclusive && countIncreasers.length === 0,
            never_decreases: exclusive && countDecreasers.length === 0,
        };
        object.tags.static = staticBlockers.length === 0;
        Object.assign(object.tags.quantity, cardinalityTags(levelCounts, [object.name], object.tags.quantity));
        results.push(fact('count_layer_invariants', `object_${object.name}_count_preserved`, countBlockers.length === 0 ? 'proved' : 'rejected', {
            subjects: { objects: [object.name] },
            proof: countBlockers.length === 0 ? ['no_solver_active_rule_changes_object_count'] : [],
            blockers: countBlockers,
            evidence: uniqueInOrder(countChangers.map(rule => rule.id).concat(layer.exclusivity_analysis.evidence)),
        }));
        results.push(fact('count_layer_invariants', `object_${object.name}_static`, staticBlockers.length === 0 ? 'proved' : 'rejected', {
            subjects: { objects: [object.name] },
            proof: staticBlockers.length === 0
                ? ['no_solver_active_rule_writes_object', 'no_movement_applied_to_object']
                : [],
            blockers: uniqueSorted(staticBlockers),
            evidence: uniqueSorted(writers.concat(layerCreateOverwriters, movementRules).map(rule => rule.id).concat(layer.exclusivity_analysis.evidence)),
        }));
    }
    tagGroupQuantities(psTagged, activeRules, levelCounts);
    for (const layer of psTagged.collision_layers) {
        const layerWriterIds = uniqueSorted(layer.objects.flatMap(objectName =>
            rulesForObject(ruleIndex.writersByObject, objectName).map(rule => rule.id)
        ));
        const nonStaticObjects = uniqueSorted(layer.objects.filter(objectName => {
            const object = psTagged.objects.find(item => item.name === objectName);
            return !object || !object.tags.static;
        }));
        const layerBlockers = [];
        if (!layer.tags.layer_exclusivity_proved) layerBlockers.push('layer_exclusivity_unproved');
        if (layerWriterIds.length > 0) layerBlockers.push('layer_objects_may_change');
        if (nonStaticObjects.length > 0) layerBlockers.push('layer_contains_nonstatic_object');
        layer.tags.static = layerBlockers.length === 0;
        results.push(fact('count_layer_invariants', `layer_${layer.id}_static`, layerBlockers.length === 0 ? 'proved' : 'candidate', {
            subjects: { layers: [layer.id] },
            proof: layerBlockers.length === 0 ? ['all_layer_objects_static'] : [],
            blockers: layerBlockers,
            evidence: uniqueSorted(layerWriterIds.concat(nonStaticObjects, layer.exclusivity_analysis.evidence)),
        }));
    }
    return results;
}

// Object counts of each playable level, or null when there are none to go on
// (no playable level, or synthetic arbitrary-board analysis).
function playableLevelObjectCounts(psTagged) {
    const playable = psTagged.levels.filter(level => level.kind === 'level');
    if (playable.length === 0 || playable.some(level => !level.object_counts)) return null;
    return playable.map(level => level.object_counts);
}

// Only rules change counts. A count that starts at zero in every level and
// cannot rise stays at zero; one that starts at one and can neither rise nor
// fall stays at one; at most one needs only no rise.
function cardinalityTags(levelCounts, objectNames, quantity) {
    if (levelCounts === null) return { exactly_zero: false, exactly_one: false, at_most_one: false, at_least_one: false };
    const sums = levelCounts.map(counts => objectNames.reduce((sum, name) => sum + (counts[name] || 0), 0));
    return {
        exactly_zero: quantity.never_increases && sums.every(sum => sum === 0),
        exactly_one: quantity.never_increases && quantity.never_decreases && sums.every(sum => sum === 1),
        at_most_one: quantity.never_increases && sums.every(sum => sum <= 1),
        at_least_one: quantity.never_decreases && sums.every(sum => sum >= 1),
    };
}

// Bounds on how one application of the rule changes the summed count of the
// group's members. Each member-bearing collision layer of each matched cell
// holds at most one object, so it contributes a member-presence change in
// [-1, 1]. Returns null when a term defeats the analysis.
function groupRuleCountDeltaBounds(psTagged, rule, members, memberLayers) {
    if (!rule.tags.solver_state_active || !rule.tags.object_mutating) return { min: 0, max: 0 };
    if (groupOverlapExposed(psTagged, rule, members, memberLayers)) return null;
    let min = 0;
    let max = 0;
    const rowCount = Math.max(rule.lhs.length, rule.rhs.length);
    for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
        const lhsRow = rule.lhs[rowIndex] || [];
        const rhsRow = rule.rhs[rowIndex] || [];
        const cellCount = maxCellsInRows(lhsRow, rhsRow);
        for (let cellIndex = 0; cellIndex < cellCount; cellIndex++) {
            const lhsCell = lhsRow[cellIndex] || [];
            const rhsCell = rhsRow[cellIndex] || [];
            if (lhsCell.concat(rhsCell).some(term => term.ref && term.ref.type === 'ellipsis')) continue;
            for (const layer of memberLayers) {
                const bounds = groupLayerSlotDelta(psTagged, lhsCell, rhsCell, members, layer);
                if (bounds === null) return null;
                min += bounds.min;
                max += bounds.max;
            }
        }
    }
    return { min, max };
}

// The group analogue of ruleOverlapExposedObjects, per member-bearing layer:
// an earlier coinciding cell really changes member presence on the layer
// (not a no-op given both patterns) and the later cell was counted from a
// definite before-state of that layer slot.
function groupOverlapExposed(psTagged, rule, members, memberLayers) {
    for (const [earlier, later] of coincidingCellPairs(psTagged, ruleWritingCells(psTagged, rule))) {
        for (const layer of memberLayers) {
            const writesMember = cell => [...cell.sets, ...cell.clears]
                .some(objectName => members.has(objectName) && layerForObject(psTagged, objectName) === layer);
            if (!writesMember(earlier) || !writesMember(later)) continue;
            const before = groupLayerSlotBefore(psTagged, later.lhsCell, members, layer);
            if (before.min !== before.max) continue;
            const jointBefore = groupLayerSlotBefore(psTagged, earlier.lhsCell.concat(later.lhsCell), members, layer);
            if (jointBefore.min === jointBefore.max) {
                const effect = groupLayerSlotDelta(psTagged, earlier.lhsCell, earlier.rhsCell, members, layer, jointBefore);
                if (effect !== null && effect.min === 0 && effect.max === 0) continue;
            }
            return true;
        }
    }
    return false;
}

function groupLayerSlotBefore(psTagged, lhsCell, members, layer) {
    const onLayer = objectName => layerForObject(psTagged, objectName) === layer;
    const layerMembers = Array.from(members).filter(onLayer);
    let min = 0;
    let max = 1;
    for (const term of lhsCell) {
        const objects = termObjects(term).filter(onLayer);
        if (term.kind === 'present') {
            if (objects.length === 0 || !termObjects(term).every(onLayer)) continue;
            if (objects.every(objectName => members.has(objectName))) min = 1;
            else if (objects.every(objectName => !members.has(objectName))) max = 0;
        } else if (term.kind === 'absent') {
            if (layerMembers.every(objectName => termObjects(term).includes(objectName))) max = 0;
        }
    }
    return { min, max };
}

// beforeOverride, when given, replaces the slot's before-state bounds.
function groupLayerSlotDelta(psTagged, lhsCell, rhsCell, members, layer, beforeOverride = null) {
    const onLayer = objectName => layerForObject(psTagged, objectName) === layer;
    const layerObjects = term => termObjects(term).filter(onLayer);
    const withinLayer = term => termObjects(term).length > 0 && termObjects(term).every(onLayer);
    const allMembers = objects => objects.every(objectName => members.has(objectName));
    const noMembers = objects => objects.every(objectName => !members.has(objectName));
    const layerMembers = Array.from(members).filter(onLayer);
    const lhsProperties = lhsCell.filter(term => term.kind === 'present' && term.ref && term.ref.type === 'object_set');
    // An RHS property naming an LHS property keeps whatever object matched.
    const carriedProperty = rhsTerm => rhsTerm.kind === 'present' && rhsTerm.ref && rhsTerm.ref.type === 'object_set'
        && rhsTermIsSameLhsProperty(lhsProperties, rhsTerm);
    const lhsCarried = lhsTerm => lhsProperties.includes(lhsTerm)
        && rhsCell.some(rhsTerm => carriedProperty(rhsTerm) && sameObjectSet(lhsTerm, rhsTerm));

    let beforeMin = 0;
    let beforeMax = 1;
    const lhsWithin = [];
    const lhsSpanning = [];
    for (const term of lhsCell) {
        if (term.kind === 'present') {
            const objects = layerObjects(term);
            if (objects.length === 0) continue;
            if (!withinLayer(term)) {
                lhsSpanning.push(term);
                continue;
            }
            lhsWithin.push(term);
            if (allMembers(objects)) beforeMin = 1;
            else if (noMembers(objects)) beforeMax = 0;
        } else if (term.kind === 'absent') {
            if (layerMembers.every(objectName => termObjects(term).includes(objectName))) beforeMax = 0;
        }
    }
    if (beforeOverride) {
        beforeMin = beforeOverride.min;
        beforeMax = beforeOverride.max;
    }
    if (beforeMin > beforeMax) return { min: 0, max: 0 };

    const writes = [];
    for (const term of rhsCell) {
        if (term.kind !== 'present' && term.kind !== 'random_object') continue;
        const objects = layerObjects(term);
        if (objects.length === 0 || carriedProperty(term)) continue;
        if (term.kind === 'random_object' || term.ref.type !== 'object') {
            if (!withinLayer(term)) return null;
            if (allMembers(objects)) writes.push(1);
            else if (noMembers(objects)) writes.push(0);
            else return null;
            continue;
        }
        writes.push(members.has(objects[0]) ? 1 : 0);
    }

    let after;
    if (writes.length > 0) {
        if (writes.some(value => value !== writes[0])) return null;
        after = writes[0];
    } else {
        // Without a write, LHS terms the RHS drops are cleared from the cell.
        const within = lhsWithin.map(lhsCarried);
        const spanning = lhsSpanning.map(lhsCarried);
        if (within.includes(true) && within.includes(false)) return null;
        if (spanning.includes(true) && spanning.includes(false)) return null;
        if (within.includes(false)) after = 0;
        else if (spanning.includes(false)) after = 'at_most_before';
        else after = 'unchanged';
        for (const term of rhsCell) {
            if (term.kind !== 'absent') continue;
            const erased = termObjects(term).filter(objectName => members.has(objectName) && onLayer(objectName));
            if (erased.length === 0) continue;
            if (layerMembers.every(objectName => erased.includes(objectName))) after = 0;
            else if (after === 'unchanged') after = 'at_most_before';
        }
    }
    if (after === 'unchanged') return { min: 0, max: 0 };
    if (after === 'at_most_before') return { min: -beforeMax, max: 0 };
    return { min: after - beforeMax, max: after - beforeMin };
}

// Quantity and cardinality tags for legend OR properties, counting the sum of
// the member objects. A rule is ruled out as an increaser when no member may
// increase on its own, when its exact delta sums to at most zero, or when the
// per-layer bounds say so; the same for decreasers.
function tagGroupQuantities(psTagged, activeRules, levelCounts) {
    const effectsByRule = new Map();
    const exactByRule = new Map();
    const boundsCache = new Map();
    for (const property of psTagged.properties) {
        if (property.kind !== 'property' || property.members.length === 0) continue;
        const members = new Set(property.members);
        const memberLayers = uniqueInOrder(property.members.map(objectName => layerForObject(psTagged, objectName)));
        const exclusive = memberLayers.every(layer => layerExclusive(psTagged, layer));
        let neverIncreases = exclusive;
        let neverDecreases = exclusive;
        for (const rule of activeRules) {
            if (!neverIncreases && !neverDecreases) break;
            if (!rule.tags.object_mutating) continue;
            if (!effectsByRule.has(rule.id)) effectsByRule.set(rule.id, ruleCountEffectObjects(psTagged, rule));
            const effects = effectsByRule.get(rule.id);
            let mayIncrease = property.members.some(objectName => effects.increases.has(objectName));
            let mayDecrease = property.members.some(objectName => effects.decreases.has(objectName));
            if (!mayIncrease && !mayDecrease) continue;
            if (!exactByRule.has(rule.id)) exactByRule.set(rule.id, exactRuleCountDelta(psTagged, rule));
            const exact = exactByRule.get(rule.id);
            if (exact !== null) {
                const sum = property.members.reduce((total, objectName) => total + (exact.get(objectName) || 0), 0);
                mayIncrease = mayIncrease && sum > 0;
                mayDecrease = mayDecrease && sum < 0;
            }
            if (mayIncrease || mayDecrease) {
                const key = `${property.canonical_name}\u0000${rule.id}`;
                if (!boundsCache.has(key)) boundsCache.set(key, groupRuleCountDeltaBounds(psTagged, rule, members, memberLayers));
                const bounds = boundsCache.get(key);
                if (bounds !== null) {
                    mayIncrease = mayIncrease && bounds.max > 0;
                    mayDecrease = mayDecrease && bounds.min < 0;
                }
            }
            if (mayIncrease) neverIncreases = false;
            if (mayDecrease) neverDecreases = false;
        }
        const quantity = { never_increases: neverIncreases, never_decreases: neverDecreases };
        property.tags.quantity = Object.assign(quantity, cardinalityTags(levelCounts, property.members, quantity));
    }
}

function rulesInSection(psTagged, sectionName) {
    const section = psTagged.rule_sections.find(item => item.name === sectionName);
    return section ? section.groups.flatMap(group => group.rules.map(rule => ({ section, group, rule }))) : [];
}

function ruleHasPositiveLhsObject(rule, objectName) {
    return rule.summary.lhs_terms.some(term => term.kind === 'present' && termMentionsObject(term, objectName));
}

function termIsConcreteObject(term, objectName) {
    return term
        && term.ref
        && term.ref.type === 'object'
        && term.ref.name === objectName;
}

function ruleHasPositiveConcreteLhsObject(rule, objectName) {
    return rule.summary.lhs_terms.some(term => term.kind === 'present' && termIsConcreteObject(term, objectName));
}

function rulePresentsObjectOnRhs(rule, objectName) {
    return rule.summary.rhs_terms.some(term =>
        (term.kind === 'present' || term.kind === 'random_object') && termMentionsObject(term, objectName)
    );
}

function ruleCreatesObject(rule, objectName) {
    return rule.tags.solver_state_active
        && rule.tags.object_mutating
        && rulePresentsObjectOnRhs(rule, objectName)
        && !ruleHasPositiveConcreteLhsObject(rule, objectName);
}

function creatorsForObject(psTagged, objectName) {
    return allRuleEntries(psTagged).filter(entry => ruleCreatesObject(entry.rule, objectName));
}

// A random group picks one match across all its rules, including '+' rules
// without a random flag. A random RHS can put the erased object straight back.
function tagExhaustiveClears(psTagged) {
    for (const { group, rule } of rulesInSection(psTagged, 'late')) {
        const blockers = [];
        if (group.random || rule.random_rule) blockers.push('random_rule_group');
        const [term] = rule.summary.lhs_terms;
        if (rule.lhs.length !== 1 || rule.lhs[0].length !== 1 || rule.summary.lhs_terms.length !== 1 ||
            term.kind !== 'present' || term.movement !== null) blockers.push('context_dependent_clear');
        const erased = rule.tags.objects_erased.filter(name => ruleHasPositiveLhsObject(rule, name));
        if (!rule.tags.solver_state_active || !erased.length) blockers.push('no_object_erased');
        const omitted = erased.filter(name => !rulePresentsObjectOnRhs(rule, name));
        if (erased.length && !omitted.length) blockers.push('rhs_may_restore_object');
        const exclusive = omitted.filter(name => layerExclusive(psTagged, layerForObject(psTagged, name)));
        if (omitted.length && !exclusive.length) blockers.push('layer_exclusivity_unproved');
        const objects = blockers.length ? [] : exclusive;
        rule.tags.exhaustive_clear = objects.length > 0;
        rule.exhaustive_clear_analysis = { objects, blockers };
    }
}

function ruleEntryBefore(left, right) {
    if (left.section.name === 'early' && right.section.name === 'late') return true;
    if (left.section.name === right.section.name) return left.group.group_index < right.group.group_index;
    return false;
}

function allCreatorsHaveLaterClearer(creators, clearers) {
    return creators.every(creator => clearers.some(clearer => ruleEntryBefore(creator, clearer)));
}

function objectInWincondition(psTagged, objectName) {
    return psTagged.winconditions.some(win => win.subjects.includes(objectName) || win.targets.includes(objectName));
}

function objectsMentionedInRules(psTagged) {
    const names = new Set();
    for (const { rule } of allRuleEntries(psTagged)) {
        for (const term of rule.summary.lhs_terms.concat(rule.summary.rhs_terms)) {
            for (const objectName of term.expanded_objects || []) {
                names.add(objectName);
            }
        }
    }
    return names;
}

function tagInertCollisionLayers(psTagged) {
    const mentioned = objectsMentionedInRules(psTagged);
    const players = playerObjectNameSet(psTagged);
    for (const layer of psTagged.collision_layers) {
        let inert = true;
        for (const objectName of layer.objects) {
            if (players.has(objectName) || mentioned.has(objectName) || objectInWincondition(psTagged, objectName)) {
                inert = false;
                break;
            }
        }
        layer.tags.inert = inert;
    }
}

function objectReadNames(rule) {
    const flow = ruleFlowReads(rule);
    const names = new Set(flow.object_present);
    addValues(names, flow.object_absent);
    for (const entry of flow.movement) {
        names.add(entry.object);
    }
    return names;
}

function objectWriteNames(psTagged, rule) {
    const flow = ruleFlowWrites(psTagged, rule);
    const names = new Set(flow.object_present);
    addValues(names, flow.object_absent);
    return names;
}

function cosmeticRootObjects(psTagged) {
    const roots = playerObjectNameSet(psTagged);
    for (const layer of psTagged.collision_layers) {
        if (!layer.tags.layer_exclusivity_proved) addValues(roots, layer.objects);
    }

    for (const win of psTagged.winconditions) {
        addValues(roots, win.tags.objects_matched);
        addValues(roots, win.tags.object_absences_matched);
    }
    return roots;
}

function tagCosmeticObjects(psTagged) {
    const nonCosmetic = cosmeticRootObjects(psTagged);
    for (const { rule } of allRuleEntries(psTagged)) {
        if (rule.tags.cosmetic) continue;
        addValues(nonCosmetic, rule.tags.objects_matched);
        addValues(nonCosmetic, rule.tags.object_absences_matched);
        for (const key of rule.tags.movements_matched) {
            nonCosmetic.add(movementKeyObjectName(key));
        }
    }

    let changed = true;
    while (changed) {
        changed = false;
        for (const layer of psTagged.collision_layers || []) {
            const layerObjects = layer.objects || [];
            if (!layerObjects.some(obj => nonCosmetic.has(obj))) continue;
            for (const obj of layerObjects) {
                if (!nonCosmetic.has(obj)) {
                    nonCosmetic.add(obj);
                    changed = true;
                }
            }
        }
    }

    for (const object of psTagged.objects) {
        object.tags.cosmetic = !nonCosmetic.has(object.name);
    }
}

const NON_COSMETIC_COMMANDS = new Set(['again', 'restart', 'cancel', 'win']);

function movementTouchedObjectSet(rule) {
    const out = new Set();
    for (const key of rule.tags.movements_written || []) {
        out.add(movementKeyObjectName(key));
    }
    for (const key of rule.tags.movements_removed || []) {
        out.add(movementKeyObjectName(key));
    }
    return out;
}

function ruleCanAffectObjectReadSet(rule, readSet) {
    if ([...rule.tags.objects_written, ...rule.tags.objects_erased].some(obj => readSet.has(obj))) {
        return true;
    }
    return [...movementTouchedObjectSet(rule)].some(obj => readSet.has(obj));
}

function addRuleToIndex(index, key, rule) {
    if (!index.has(key)) {
        index.set(key, []);
    }
    index.get(key).push(rule);
}

function buildCosmeticRuleAffectIndex(rules) {
    const byObject = new Map();
    const byMovement = new Map();
    for (const rule of rules) {
        const objectKeys = new Set([...(rule.tags.objects_written || []), ...(rule.tags.objects_erased || [])]);
        addValues(objectKeys, movementTouchedObjectSet(rule));
        for (const objectName of objectKeys) {
            addRuleToIndex(byObject, objectName, rule);
        }
        for (const movement of rule.tags.movements_written || []) {
            addRuleToIndex(byMovement, movement, rule);
        }
        for (const movement of rule.tags.movements_removed || []) {
            addRuleToIndex(byMovement, movement, rule);
        }
    }
    return { byObject, byMovement };
}

function cosmeticRuleReadObjects(rule) {
    return new Set([...(rule.tags.objects_matched || []), ...(rule.tags.object_absences_matched || [])]);
}

function tagCosmeticRules(psTagged) {
    const allRules = allRuleEntries(psTagged).map(entry => entry.rule);
    const nonCosmetic = new Set();
    const pending = [];
    // Movement resolution reads the whole collision layer. Follow those
    // dependencies at each step, including blockers of intermediate movers.
    const rootObjects = objectNamesWithLayerSiblings(psTagged, cosmeticRootObjects(psTagged));
    const affectIndex = buildCosmeticRuleAffectIndex(allRules);

    function markNonCosmetic(rule) {
        if (nonCosmetic.has(rule.id)) return;
        nonCosmetic.add(rule.id);
        pending.push(rule);
    }

    for (const rule of allRules) {
        if (rule.summary.semantic_commands.some(cmd => NON_COSMETIC_COMMANDS.has(cmd))) {
            markNonCosmetic(rule);
        } else if (ruleCanAffectObjectReadSet(rule, rootObjects)) {
            markNonCosmetic(rule);
        }
    }

    const propagatedObjects = new Set();
    const propagatedMovements = new Set();
    for (let index = 0; index < pending.length; index++) {
        const rule = pending[index];
        for (const objectName of objectNamesWithLayerSiblings(psTagged, cosmeticRuleReadObjects(rule))) {
            if (propagatedObjects.has(objectName)) continue;
            propagatedObjects.add(objectName);
            for (const affectingRule of affectIndex.byObject.get(objectName) || []) {
                markNonCosmetic(affectingRule);
            }
        }
        for (const movement of rule.tags.movements_matched || []) {
            if (propagatedMovements.has(movement)) continue;
            propagatedMovements.add(movement);
            for (const affectingRule of affectIndex.byMovement.get(movement) || []) {
                markNonCosmetic(affectingRule);
            }
        }
    }

    for (const rule of allRules) {
        rule.tags.cosmetic = !nonCosmetic.has(rule.id);
    }
}

function deriveTransientBoundaryFacts(psTagged) {
    const results = [];
    for (const object of psTagged.objects) {
        const transient = transientBoundaryStatusForObject(psTagged, object.name);
        const status = transient.status;
        object.tags.temporary = status === 'proved';
        results.push(fact('transient_boundary', `object_${object.name}_end_turn_transient`, status, {
            subjects: { objects: [object.name] },
            tags: { single_turn_only: true },
            proof: status === 'proved' ? ['created_before_late_cleanup', 'cleared_in_late_rules', 'absent_from_initial_levels_and_winconditions'] : [],
            blockers: transient.blockers,
            evidence: transient.evidence,
        }));
    }
    return results;
}

function addValues(target, values) {
    for (const value of values) target.add(value);
}

function termObjects(term) {
    return term.expanded_objects || [];
}

function termObjectsExcept(term, excludedObjects) {
    if (!excludedObjects || excludedObjects.size === 0) return termObjects(term);
    return termObjects(term).filter(objectName => !excludedObjects.has(objectName));
}

function objectSetTermKind(psTagged, term) {
    if (!term || !term.ref || term.ref.type !== 'object_set') return null;
    const source = term.ref.source;
    const property = (psTagged.properties || []).find(item =>
        item.name === source || item.canonical_name === source
    );
    return property ? property.kind : null;
}

function rulePositiveObjectRequirementAlternatives(psTagged, rule) {
    const requirements = [];
    for (const row of rule.lhs || []) {
        for (const cell of row || []) {
            const absentInCell = absentObjectSet(cell);
            for (const term of cell || []) {
                if (term.kind !== 'present') continue;
                const objects = uniqueSorted(termObjectsExcept(term, absentInCell));
                if (objects.length === 0) continue;
                if (objectSetTermKind(psTagged, term) === 'aggregate') {
                    for (const objectName of objects) requirements.push([objectName]);
                } else {
                    requirements.push(objects);
                }
            }
        }
    }
    return requirements;
}

function ruleRequirementsReachable(requirements, reachableObjects) {
    return requirements.every(alternatives =>
        alternatives.some(objectName => reachableObjects.has(objectName))
    );
}

// Requirements are the same on every board. Keep every compiled variant,
// including command-only rules, when deciding whether a source line can match.
function levelRuleData(psTagged) {
    return allRuleEntries(psTagged).map(({ rule }) => ({
        rule,
        requirements: rulePositiveObjectRequirementAlternatives(psTagged, rule),
        writes: rule.tags.solver_state_active && rule.tags.object_mutating
            ? uniqueSorted(ruleFlowWrites(psTagged, rule).object_present) : [],
    }));
}

function computeLevelObjectUniverse(psTagged, level, creators) {
    const initialObjects = new Set(level.objects_present || []);
    const reachableObjects = new Set(initialObjects);
    const creatorRuleIds = new Set();
    let changed = true;
    while (changed) {
        changed = false;
        for (const entry of creators) {
            if (!ruleRequirementsReachable(entry.requirements, reachableObjects)) continue;
            let added = false;
            for (const objectName of entry.writes) {
                if (reachableObjects.has(objectName)) continue;
                reachableObjects.add(objectName);
                changed = true;
                added = true;
            }
            if (added) creatorRuleIds.add(entry.rule.id);
        }
    }

    const allObjects = uniqueSorted((psTagged.objects || []).map(object => object.name));
    const initial = uniqueSorted(initialObjects);
    const reachable = uniqueSorted(reachableObjects);
    const initialSet = new Set(initial);
    return {
        level_index: level.index,
        initial_objects: initial,
        reachable_objects: reachable,
        created_objects: uniqueSorted(reachable.filter(objectName => !initialSet.has(objectName))),
        unreachable_objects: uniqueSorted(allObjects.filter(objectName => !reachableObjects.has(objectName))),
        creator_rule_ids: uniqueSorted(creatorRuleIds),
    };
}

function derivePerLevelObjectUniverseFacts(psTagged, rules) {
    const results = [];
    const creators = rules.filter(entry => entry.writes.length > 0);
    for (const level of psTagged.levels || []) {
        if (level.kind !== 'level') continue;
        const value = computeLevelObjectUniverse(psTagged, level, creators);
        level.tags.reachable_objects = value.reachable_objects.slice();
        level.tags.unreachable_objects = value.unreachable_objects.slice();
        results.push(fact('per_level_object_universe', `level_${level.index}_object_universe`, 'proved', {
            subjects: { levels: [level.index] },
            value,
            proof: ['initial_level_objects', 'conservative_positive_requirement_creation_closure'],
            evidence: value.creator_rule_ids,
        }));
    }
    return results;
}

function levelQuantityBounds(subjects, counts) {
    const bounds = [];
    for (const subject of subjects) {
        const { never_decreases, never_increases } = subject.tags.quantity;
        if (!never_decreases && !never_increases) continue;
        const members = subject.members || [subject.name];
        const initial = members.reduce((sum, member) => sum + (counts[member] || 0), 0);
        if (!never_increases && initial === 0) continue; // Only the trivial lower bound.
        const entry = { name: subject.name, initial_count: initial };
        if (never_decreases) entry.min_count = initial;
        if (never_increases) entry.max_count = initial;
        bounds.push(entry);
    }
    return bounds;
}

function blockedLevelRules(rules, unreachable) {
    const blocked = [];
    const possibleLines = new Set();
    for (const { rule, requirements } of rules) {
        // A single missing requirement suffices. For an OR, every alternative
        // in that requirement must be absent from the creation closure.
        const missing = requirements.find(names => names.every(name => unreachable.has(name)));
        if (missing) {
            blocked.push({ rule_id: rule.id, source_line: rule.source_line, missing_alternatives: missing });
        } else {
            possibleLines.add(rule.source_line);
        }
    }
    return {
        unmatchable_on_level: blocked,
        unmatchable_source_lines: uniqueSorted(blocked.map(item => item.source_line)
            .filter(line => Number.isInteger(line) && !possibleLines.has(line))),
    };
}

// Evaluate the actual compiled masks, including AND on either side. A
// constant clause says nothing about other clauses or a separate WIN command.
function constantLevelClauses(psTagged, state, levelIndex, fixedObjects) {
    const board = state.levels[levelIndex];
    const results = [];
    for (const [index, clause] of psTagged.winconditions.entries()) {
        if (!clause.subjects.every(name => fixedObjects.has(name))) continue;
        const [quantifier, subject, target, , subjectAll, targetAll] = state.winconditions[index];
        const targetsFixed = clause.targets.every(name => fixedObjects.has(name));
        let subjectCount = 0, onTarget = 0;
        for (let tile = 0; tile < board.n_tiles; tile++) {
            const bits = board.getCell(tile).data;
            if (!(subjectAll ? subject.bitsSetInArray(bits) : !subject.bitsClearInArray(bits))) continue;
            subjectCount++;
            if (targetAll ? target.bitsSetInArray(bits) : !target.bitsClearInArray(bits)) onTarget++;
        }
        // With no possible subjects the target does not matter.
        if (subjectCount && !targetsFixed) continue;
        results.push({
            id: clause.id, source_line: clause.source_line,
            value: quantifier === 1 ? onTarget === subjectCount : quantifier === 0 ? onTarget > 0 : onTarget === 0,
            vacuous_all: quantifier === 1 && subjectCount === 0,
            subject_cells: subjectCount, matching_cells: onTarget,
        });
    }
    return results;
}

function deriveLevelInvariants(psTagged, state, rules) {
    const subjects = psTagged.objects.concat(psTagged.properties.filter(p => p.kind === 'property'));
    const fixed = psTagged.objects.filter(object => object.tags.static).map(object => object.name);
    const results = [];
    for (const level of psTagged.levels) {
        if (level.kind !== 'level' || !level.object_counts) continue;
        const unreachable = new Set(level.tags.unreachable_objects);
        const quantity = levelQuantityBounds(subjects, level.object_counts);
        const blocked = blockedLevelRules(rules, unreachable);
        const clauses = constantLevelClauses(psTagged, state, level.index, new Set([...fixed, ...unreachable]));
        level.tags.quantity = {
            exactly_one: quantity.filter(q => q.min_count === 1 && q.max_count === 1).map(q => q.name),
        };
        level.tags.unmatchable_on_level = blocked.unmatchable_on_level.map(item => item.rule_id);
        level.tags.constant_win_truth = {
            always_true: clauses.filter(c => c.value).map(c => c.id),
            always_false: clauses.filter(c => !c.value).map(c => c.id),
        };
        level.tags.vacuous_all = clauses.filter(c => c.vacuous_all).map(c => c.id);
        results.push(fact('level_invariants', `level_${level.index}_invariants`, 'proved', {
            subjects: { levels: [level.index] },
            value: { level_index: level.index, source_line: state.levels[level.index].lineNumber,
                quantity, ...blocked, constant_win_truth: clauses },
            proof: ['authored_level_counts_and_monotonicity', 'positive_requirement_creation_closure',
                'static_or_unreachable_win_operands'],
        }));
    }
    return results;
}

function ruleFlowReads(rule) {
    const objectPresent = new Set();
    const objectAbsent = new Set();
    const movement = [];
    for (const row of rule.lhs) {
        for (const cell of row) {
            const absentInCell = absentObjectSet(cell);
            for (const term of cell) {
                if (term.kind === 'present') {
                    const objects = termObjectsExcept(term, absentInCell);
                    addValues(objectPresent, objects);
                    if (term.movement !== null) {
                        for (const objectName of objects) {
                            movement.push({ object: objectName, movement: term.movement });
                        }
                    }
                } else if (term.kind === 'absent') {
                    addValues(objectAbsent, termObjects(term));
                }
            }
        }
    }
    return { object_present: objectPresent, object_absent: objectAbsent, movement };
}

function movementTermKeys(terms, excludedObjects = null) {
    const keys = new Set();
    for (const term of terms) {
        if (term.kind !== 'present' || term.movement === null) continue;
        for (const objectName of termObjectsExcept(term, excludedObjects)) {
            keys.add(`${objectName}:${term.movement}`);
        }
    }
    return keys;
}

function movementKeyObjectName(key) {
    return key.slice(0, key.lastIndexOf(':'));
}

function movementKeysContainObject(keys, objectName) {
    return Array.from(keys).some(key => movementKeyObjectName(key) === objectName);
}

function possibleMovementStateKeys(objectName) {
    return POSITIVE_MOVEMENT_STATES.map(movement => `${objectName}:${movement}`);
}

function presentObjectSet(terms, excludedObjects = null) {
    const objects = new Set();
    for (const term of terms) {
        if (term.kind === 'present' || term.kind === 'random_object') {
            addValues(objects, termObjectsExcept(term, excludedObjects));
        }
    }
    return objects;
}

function absentObjectSet(terms) {
    const objects = new Set();
    for (const term of terms) {
        if (term.kind === 'absent') {
            addValues(objects, termObjects(term));
        }
    }
    return objects;
}

function sameObjectSet(left, right, excludedObjects = null) {
    const leftObjects = uniqueSorted(termObjectsExcept(left, excludedObjects));
    const rightObjects = uniqueSorted(termObjectsExcept(right, excludedObjects));
    return JSON.stringify(leftObjects) === JSON.stringify(rightObjects);
}

function rhsTermIsSameLhsProperty(lhsProperties, rhsTerm, excludedObjects = null) {
    return rhsTerm.kind === 'present'
        && rhsTerm.ref
        && rhsTerm.ref.type === 'object_set'
        && lhsProperties.some(lhsTerm => sameObjectSet(lhsTerm, rhsTerm, excludedObjects));
}

function rhsNonPreservingWriteLayers(psTagged, lhsProperties, rhsCell, excludedObjects = null) {
    const layers = new Set();
    for (const rhsTerm of rhsCell) {
        if (rhsTerm.kind !== 'present' && rhsTerm.kind !== 'random_object') continue;
        if (rhsTermIsSameLhsProperty(lhsProperties, rhsTerm, excludedObjects)) continue;
        for (const objectName of termObjects(rhsTerm)) {
            layers.add(layerForObject(psTagged, objectName));
        }
    }
    return layers;
}

function inferredRhsPropertyObjectSet(psTagged, lhsCell, rhsCell) {
    const objects = new Set();
    const lhsAbsent = absentObjectSet(lhsCell);
    const lhsProperties = lhsCell.filter(term =>
        term.kind === 'present' && term.ref && term.ref.type === 'object_set'
    );
    const overwrittenLayers = rhsNonPreservingWriteLayers(psTagged, lhsProperties, rhsCell, lhsAbsent);
    for (const rhsTerm of rhsCell) {
        if (rhsTerm.kind !== 'present' || !rhsTerm.ref || rhsTerm.ref.type !== 'object_set') continue;
        if (rhsTermIsSameLhsProperty(lhsProperties, rhsTerm, lhsAbsent)) {
            for (const objectName of termObjectsExcept(rhsTerm, lhsAbsent)) {
                if (!overwrittenLayers.has(layerForObject(psTagged, objectName))) {
                    objects.add(objectName);
                }
            }
        }
    }
    return objects;
}

function layerObjectsForObject(psTagged, objectName) {
    const layer = layerForObject(psTagged, objectName);
    const collisionLayer = psTagged.collision_layers.find(item => item.id === layer);
    return collisionLayer ? collisionLayer.objects : [];
}

function objectCanCoexistWithRequiredObjects(psTagged, requiredObjects, objectName) {
    const objectLayer = layerForObject(psTagged, objectName);
    if (!layerExclusive(psTagged, objectLayer)) return true;
    for (const requiredObject of requiredObjects) {
        if (requiredObject !== objectName && layerForObject(psTagged, requiredObject) === objectLayer) {
            return false;
        }
    }
    return true;
}

function maxCellsInRows(leftRow, rightRow) {
    return Math.max(leftRow ? leftRow.length : 0, rightRow ? rightRow.length : 0);
}

function objectSetSignature(objectNames) {
    return uniqueSorted(objectNames).join('|');
}

function isCardinalDeliveryMovement(movement) {
    // A 'moving' property may be bound by Action alone. Only restrict the
    // property to cardinal movers when the predicate requires a direction.
    const bits = movementBitsForName(movement);
    return bits !== 0 && (bits & MOVEMENT_BIT_MASKS.action) === 0;
}

// Object-set signatures of LHS present terms carrying a cardinal movement read
// (e.g. `> wallAndPlayer`). A fresh RHS write of the same object set is the sink
// of that moving property, so only members that can originate the movement can
// actually land there.
function cardinallyMovedLhsPropertySignatures(rule) {
    const signatures = new Set();
    for (const row of rule.lhs) {
        for (const cell of row) {
            const absent = absentObjectSet(cell);
            for (const term of cell) {
                if (term.kind !== 'present' || term.movement === null) continue;
                if (!isCardinalDeliveryMovement(term.movement)) continue;
                if (!term.ref || term.ref.type !== 'object_set') continue;
                signatures.add(objectSetSignature(termObjectsExcept(term, absent)));
            }
        }
    }
    return signatures;
}

function ruleFlowWrites(psTagged, rule) {
    const objectPresent = new Set();
    const objectAbsent = new Set();
    const rhsPresent = presentObjectSet(rule.summary.rhs_terms);
    const movedPropertySignatures = cardinallyMovedLhsPropertySignatures(rule);
    const movers = psTagged.objects_originating_movement;

    if (rule.tags.object_mutating) {
        const rowCount = Math.max(rule.lhs.length, rule.rhs.length);
        for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
            const lhsRow = rule.lhs[rowIndex] || [];
            const rhsRow = rule.rhs[rowIndex] || [];
            const cellCount = maxCellsInRows(lhsRow, rhsRow);
            for (let cellIndex = 0; cellIndex < cellCount; cellIndex++) {
                const lhsCell = lhsRow[cellIndex] || [];
                const rhsCell = rhsRow[cellIndex] || [];
                const lhsAbsent = absentObjectSet(lhsCell);
                const lhsRequiredPresent = requiredPresentObjectSet(lhsCell, lhsAbsent);
                // Raw LHS-present objects, NOT minus the cell's `no` set. An
                // object that is required present on the LHS is preserved when the
                // RHS writes it back, even when the cell also forbids it (a dead
                // `X` + `no X` branch): the rule never fires, so it is not a fresh
                // write. Matches native's objectsPresent-based preserve check.
                const lhsPresentObjects = requiredPresentObjectSet(lhsCell);
                const lhsMatchedPresent = presentObjectSet(lhsCell, lhsAbsent);
                const rhsInferredPresent = inferredRhsPropertyObjectSet(psTagged, lhsCell, rhsCell);
                const rhsCellDefinitePresent = requiredPresentObjectSet(rhsCell);
                const lhsProperties = lhsCell.filter(term =>
                    term.kind === 'present' && term.ref && term.ref.type === 'object_set'
                );
                addValues(rhsCellDefinitePresent, rhsInferredPresent);

                for (const term of rhsCell) {
                    if (term.kind === 'present' || term.kind === 'random_object') {
                        const termPreservesLhsProperty = term.kind === 'present'
                            && term.ref
                            && term.ref.type === 'object_set'
                            && rhsTermIsSameLhsProperty(lhsProperties, term, lhsAbsent);
                        let rhsTermObjects = termPreservesLhsProperty
                            ? termObjectsExcept(term, lhsAbsent)
                            : termObjects(term);
                        // A fresh write of a property that the rule moves in by
                        // cardinal movement only delivers members that can be in
                        // motion; non-movers (e.g. `wall` in `> wallAndPlayer`)
                        // never land, so they neither write nor overwrite here.
                        if (!termPreservesLhsProperty
                            && term.kind === 'present'
                            && term.ref
                            && term.ref.type === 'object_set'
                            && movers
                            && movedPropertySignatures.has(objectSetSignature(rhsTermObjects))) {
                            rhsTermObjects = rhsTermObjects.filter(objectName => movers.has(objectName));
                        }
                        const writtenObjects = rhsTermObjects.filter(objectName => {
                            if (term.kind === 'random_object') return true;
                            if (lhsRequiredPresent.has(objectName)) return false;
                            if (lhsPresentObjects.has(objectName)) return false;
                            if (term.ref && term.ref.type === 'object_set' && rhsInferredPresent.has(objectName)) return false;
                            return true;
                        });
                        addValues(objectPresent, writtenObjects);
                        if (term.kind === 'present'
                            && term.ref
                            && term.ref.type === 'object_set'
                            && rhsTermObjects.every(objectName => rhsInferredPresent.has(objectName))) {
                            continue;
                        }
                        for (const objectName of rhsTermObjects) {
                            for (const sibling of layerObjectsForObject(psTagged, objectName)) {
                                if (sibling === objectName || rhsCellDefinitePresent.has(sibling)) continue;
                                if (!lhsCellExcludesObject(psTagged, lhsCell, sibling, lhsAbsent)) {
                                    objectAbsent.add(sibling);
                                }
                            }
                        }
                    } else if (term.kind === 'absent') {
                        for (const objectName of termObjects(term)) {
                            if (!lhsCellExcludesObject(psTagged, lhsCell, objectName, lhsAbsent)) {
                                objectAbsent.add(objectName);
                            }
                        }
                    }
                }

                for (const objectName of lhsMatchedPresent) {
                    if (!rhsCellDefinitePresent.has(objectName)) {
                        objectAbsent.add(objectName);
                    }
                    // Dropping a matched layer clears the entire slot, even
                    // with an empty RHS. A stack can lose an unnamed sibling.
                    const layer = layerForObject(psTagged, objectName);
                    if (!layerExclusive(psTagged, layer)) {
                        for (const sibling of psTagged.collision_layers[layer].objects) {
                            if (!rhsCellDefinitePresent.has(sibling) && !lhsAbsent.has(sibling)) objectAbsent.add(sibling);
                        }
                    }
                }
            }
        }
    }

    // All rows match the original board, then the engine applies them in
    // order. A set followed by a clear destroys even a previously absent
    // object. A clear followed by a set can recreate a required LHS object.
    if (rule.lhs.length > 1) {
        for (const { object, set, clear } of ruleOverlapWriteConflicts(psTagged, rule)) {
            if (set.row < clear.row) objectAbsent.add(object);
            if (clear.row < set.row) objectPresent.add(object);
        }
    }

    const { movement, tags: movementTags } = ruleMovementWrites(psTagged, rule);
    return { object_present: objectPresent, object_absent: objectAbsent, movement, movementTags };
}

function requiredPresentObjectSet(terms, excludedObjects = null) {
    const objects = new Set();
    for (const term of terms) {
        if (term.kind === 'present' && term.ref && term.ref.type === 'object') {
            addValues(objects, termObjectsExcept(term, excludedObjects));
        }
    }
    return objects;
}

function ruleFlowReadTags(rule) {
    const objectsRequired = new Set();
    const objectsMatched = new Set();
    const objectAbsencesMatched = new Set();
    const movementsRequired = new Set();
    const movementsMatched = new Set();
    for (const row of rule.lhs) {
        for (const cell of row) {
            const absentInCell = absentObjectSet(cell);
            for (const term of cell) {
                if (term.kind === 'present') {
                    const objects = termObjectsExcept(term, absentInCell);
                    addValues(objectsMatched, objects);
                    if (term.ref && term.ref.type === 'object') {
                        addValues(objectsRequired, objects);
                    }
                    if (term.movement !== null) {
                        for (const objectName of objects) {
                            movementsMatched.add(`${objectName}:${term.movement}`);
                            if (term.ref && term.ref.type === 'object') {
                                movementsRequired.add(`${objectName}:${term.movement}`);
                            }
                        }
                    }
                } else if (term.kind === 'absent') {
                    addValues(objectAbsencesMatched, termObjects(term));
                }
            }
        }
    }
    return {
        objects_required: objectsRequired,
        objects_matched: objectsMatched,
        object_absences_matched: objectAbsencesMatched,
        movements_required: movementsRequired,
        movements_matched: movementsMatched,
    };
}

function ruleMovementWriteTags(psTagged, rule) {
    return ruleMovementWrites(psTagged, rule).tags;
}

function ruleMovementWrites(psTagged, rule) {
    // Keep each assignment as a single set of alternatives. For example,
    // randomdir may both enable and block a horizontal read.
    const movement = [];
    const movementsWritten = new Set();
    const writes = { movement, tags: movementsWritten };

    if (!rule.tags.writes_movement) return writes;

    const rowCount = Math.max(rule.lhs.length, rule.rhs.length);
    for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
        const lhsRow = rule.lhs[rowIndex] || [];
        const rhsRow = rule.rhs[rowIndex] || [];
        const cellCount = maxCellsInRows(lhsRow, rhsRow);
        for (let cellIndex = 0; cellIndex < cellCount; cellIndex++) {
            const lhsCell = lhsRow[cellIndex] || [];
            const rhsCell = rhsRow[cellIndex] || [];
            const lhsAbsent = absentObjectSet(lhsCell);
            const lhsMovementKeys = movementTermKeys(lhsCell, lhsAbsent);
            const rhsMovementKeys = movementTermKeys(rhsCell);
            const rhsPresent = presentObjectSet(rhsCell);
            const rhsRequiredPresent = requiredPresentObjectSet(rhsCell);

            for (const term of rhsCell) {
                if (term.kind !== 'present' || term.movement === null) continue;
                const writtenMovements = term.movement === 'randomdir' ? CARDINAL_MOVEMENTS : [term.movement];
                for (const objectName of termObjects(term)) {
                    if (!objectCanCoexistWithRequiredObjects(psTagged, rhsRequiredPresent, objectName)) continue;
                    if (lhsMovementKeys.has(`${objectName}:${term.movement}`)) continue;
                    movement.push({ object: objectName, movement: term.movement });
                    for (const name of writtenMovements) {
                        const key = `${objectName}:${name}`;
                        if (!lhsMovementKeys.has(key)) {
                            movementsWritten.add(key);
                        }
                    }
                }
            }
            for (const key of lhsMovementKeys) {
                if (rhsMovementKeys.has(key)) continue;
                // Dropping a positive requirement clears that movement. A
                // stationary guard already required zero, so it clears nothing.
                if (movementKeyMovementName(key) === 'stationary') continue;
                const objectName = movementKeyObjectName(key);
                if (rhsPresent.has(objectName) && !movementKeysContainObject(rhsMovementKeys, objectName)) {
                    movement.push({ object: objectName, movement: 'stationary' });
                    movementsWritten.add(`${objectName}:stationary`);
                }
            }
        }
    }
    return writes;
}

function rhsMovementsForObject(rhsMovementKeys, objectName) {
    const movements = [];
    for (const key of rhsMovementKeys) {
        if (movementKeyObjectName(key) === objectName) {
            movements.push(key.slice(key.lastIndexOf(':') + 1));
        }
    }
    return movements;
}

function positiveStatesCoveredByRhsMovement(movement) {
    if (movement === 'randomdir') return [];
    if (CARDINAL_MOVEMENTS.includes(movement)) return [movement];
    if (movement === 'action') return ['action'];
    if (movement === 'stationary') return ['stationary'];
    return [];
}

function ruleMovementRemoveTags(rule) {
    const movementsRemoved = new Set();

    if (!rule.tags.writes_movement) return movementsRemoved;

    const rowCount = Math.max(rule.lhs.length, rule.rhs.length);
    for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
        const lhsRow = rule.lhs[rowIndex] || [];
        const rhsRow = rule.rhs[rowIndex] || [];
        const cellCount = maxCellsInRows(lhsRow, rhsRow);
        for (let cellIndex = 0; cellIndex < cellCount; cellIndex++) {
            const lhsCell = lhsRow[cellIndex] || [];
            const rhsCell = rhsRow[cellIndex] || [];
            const lhsAbsent = absentObjectSet(lhsCell);
            const lhsMovementKeys = movementTermKeys(lhsCell, lhsAbsent);
            const rhsMovementKeys = movementTermKeys(rhsCell);
            const rhsPresent = presentObjectSet(rhsCell);
            for (const key of lhsMovementKeys) {
                if (rhsMovementKeys.has(key)) continue;
                const objectName = movementKeyObjectName(key);
                if (movementKeyMovementName(key) === 'stationary' && rhsPresent.has(objectName)
                    && !movementKeysContainObject(rhsMovementKeys, objectName)) continue;
                movementsRemoved.add(key);
            }
            const lhsPresent = presentObjectSet(lhsCell, lhsAbsent);
            for (const objectName of lhsPresent) {
                if (movementKeysContainObject(lhsMovementKeys, objectName)) continue;
                const rhsMovements = rhsMovementsForObject(rhsMovementKeys, objectName);
                if (rhsMovements.length === 0) continue;
                const covered = new Set();
                for (const movement of rhsMovements) {
                    for (const state of positiveStatesCoveredByRhsMovement(movement)) {
                        covered.add(state);
                    }
                }
                for (const state of [...POSITIVE_MOVEMENT_STATES, 'stationary']) {
                    if (!covered.has(state)) {
                        movementsRemoved.add(`${objectName}:${state}`);
                    }
                }
            }
        }
    }
    return movementsRemoved;
}

function tagRuleObjectTags(psTagged) {
    for (const { rule } of allRuleEntries(psTagged)) {
        const reads = ruleFlowReadTags(rule);
        const writes = ruleFlowWrites(psTagged, rule);
        const movementsWritten = writes.movementTags;
        const movementsRemoved = ruleMovementRemoveTags(rule);
        rule.tags.objects_required = uniqueSorted(reads.objects_required);
        rule.tags.objects_matched = uniqueSorted(reads.objects_matched);
        rule.tags.object_absences_matched = uniqueSorted(reads.object_absences_matched);
        rule.tags.objects_written = uniqueSorted(writes.object_present);
        rule.tags.objects_erased = uniqueSorted(writes.object_absent);
        rule.tags.movements_required = uniqueSorted(reads.movements_required);
        rule.tags.movements_matched = uniqueSorted(reads.movements_matched);
        rule.tags.movements_written = uniqueSorted(movementsWritten);
        rule.tags.movements_removed = uniqueSorted(movementsRemoved);
    }
}

function tagRuleMatchInteractions(psTagged) {
    for (const { rule } of allRuleEntries(psTagged)) {
        if (!rule.tags.may_invalidate_other_matches && !rule.tags.may_enable_other_matches) continue;
        // The semantic IR has precise concrete-object effects for this subset.
        // Properties, aggregates, randomness and dynamic directions need the
        // lowered compiler masks; leave their public tags conservative.
        if (rule.summary.lhs_terms.concat(rule.summary.rhs_terms).some(term =>
            !term.ref || term.ref.type !== 'object' ||
            (term.kind !== 'present' && term.kind !== 'absent') ||
            term.movement === 'randomdir'
        )) continue;
        const reads = ruleFlowReads(rule);
        const writes = ruleFlowWrites(psTagged, rule);
        const writtenObjects = new Set([...writes.object_present, ...writes.object_absent]);
        const movementReadLayers = new Set(reads.movement.map(read => layerForObject(psTagged, read.object)));
        const movementWriteLayers = new Set([
            ...Array.from(writtenObjects, name => layerForObject(psTagged, name)),
            ...writes.movement.map(write => layerForObject(psTagged, write.object)),
        ]);
        const touchesMovementRead = Array.from(movementWriteLayers).some(layer => movementReadLayers.has(layer));
        rule.tags.may_invalidate_other_matches = touchesMovementRead ||
            setIntersects(writes.object_present, reads.object_absent) ||
            setIntersects(writes.object_absent, reads.object_present);
        rule.tags.may_enable_other_matches = touchesMovementRead ||
            setIntersects(writes.object_present, reads.object_present) ||
            setIntersects(writes.object_absent, reads.object_absent);
    }
}

function objectMaskWordCount(psTagged) {
    const maxId = (psTagged.objects || []).reduce((maxValue, object) => {
        return Number.isInteger(object.id) ? Math.max(maxValue, object.id) : maxValue;
    }, -1);
    return Math.ceil(Math.max(1, maxId + 1) / 32) | 0;
}

function movementMaskWordCount(psTagged) {
    const maxLayer = (psTagged.collision_layers || []).reduce((maxValue, layer, index) => {
        const layerIndex = Number.isInteger(layer.id) ? layer.id : index;
        return Math.max(maxValue, layerIndex);
    }, -1);
    return Math.ceil(Math.max(1, maxLayer + 1) / 5) | 0;
}

function emptyWordMask(wordCount) {
    return Array(wordCount).fill(0);
}

function setWordMaskBit(words, bitIndex) {
    const wordIndex = bitIndex >> 5;
    const innerIndex = bitIndex & 31;
    if (wordIndex >= 0 && wordIndex < words.length) {
        words[wordIndex] = (words[wordIndex] | (1 << innerIndex)) | 0;
    }
}

function objectByName(psTagged, objectName) {
    return (psTagged.objects || []).find(object => object.name === objectName) || null;
}

function objectMaskForNames(psTagged, objectNames) {
    const words = emptyWordMask(objectMaskWordCount(psTagged));
    for (const objectName of objectNames || []) {
        const object = objectByName(psTagged, objectName);
        if (object && Number.isInteger(object.id)) {
            setWordMaskBit(words, object.id);
        }
    }
    return words;
}

function fullObjectMask(psTagged) {
    const words = emptyWordMask(objectMaskWordCount(psTagged));
    for (const object of psTagged.objects || []) {
        if (object && Number.isInteger(object.id)) {
            setWordMaskBit(words, object.id);
        }
    }
    return words;
}

function orMovementLayerBits(words, layerIndex, bitMask) {
    for (let bit = 0; bit < 5; bit++) {
        if ((bitMask & (1 << bit)) !== 0) {
            setWordMaskBit(words, 5 * layerIndex + bit);
        }
    }
}

function movementMaskForEntries(psTagged, entries) {
    const words = emptyWordMask(movementMaskWordCount(psTagged));
    for (const entry of entries || []) {
        const objectName = typeof entry === 'string' ? movementKeyObjectName(entry) : entry.object;
        const movementName = typeof entry === 'string' ? movementKeyMovementName(entry) : entry.movement;
        const layer = layerForObject(psTagged, objectName);
        if (layer !== null) {
            // Both testing and establishing stationary touch all five bits
            // in the absence/clear masks.
            const bits = movementName === 'stationary'
                ? MOVEMENT_AGGREGATE_BIT_MASKS.moving : movementBitsForName(movementName);
            orMovementLayerBits(words, layer, bits);
        }
    }
    return words;
}

function fullMovementMask(psTagged) {
    const words = emptyWordMask(movementMaskWordCount(psTagged));
    for (const [index, layer] of (psTagged.collision_layers || []).entries()) {
        const layerIndex = Number.isInteger(layer.id) ? layer.id : index;
        orMovementLayerBits(words, layerIndex, 0x1f);
    }
    return words;
}

function movementMaskForObjectLayers(psTagged, objectNames) {
    const words = emptyWordMask(movementMaskWordCount(psTagged));
    for (const objectName of objectNames || []) {
        const layer = layerForObject(psTagged, objectName);
        if (layer !== null) {
            orMovementLayerBits(words, layer, 0x1f);
        }
    }
    return words;
}

function objectNamesForMovementLayers(psTagged, entries) {
    const names = new Set();
    for (const entry of entries || []) {
        const objectName = typeof entry === 'string' ? movementKeyObjectName(entry) : entry.object;
        for (const layerObject of layerObjectsForObject(psTagged, objectName)) {
            names.add(layerObject);
        }
    }
    return names;
}

function objectNamesWithLayerSiblings(psTagged, objectNames) {
    const names = new Set();
    for (const objectName of objectNames || []) {
        for (const layerObject of layerObjectsForObject(psTagged, objectName)) {
            names.add(layerObject);
        }
    }
    return names;
}

function rhsObjectNames(rule) {
    const names = new Set();
    for (const row of rule.rhs || []) {
        for (const cell of row || []) {
            for (const term of cell || []) {
                if (term.kind === 'present' || term.kind === 'absent' || term.kind === 'random_object') {
                    addValues(names, termObjects(term));
                }
            }
        }
    }
    return names;
}

function orWordMasks(left, right) {
    const result = left.slice();
    for (let index = 0; index < right.length; index++) {
        result[index] = ((result[index] || 0) | right[index]) | 0;
    }
    return result;
}

function movementEntryKey(entry) {
    return `${entry.object}:${entry.movement}`;
}

function splitReadMovements(reads) {
    const present = [];
    const absent = [];
    for (const movement of reads.movement || []) {
        if (movement.movement === 'stationary') {
            absent.push(movement);
        } else {
            present.push(movement);
        }
    }
    return { present, absent };
}

function certifiedWakeMaskForRule(psTagged, rule) {
    const reads = ruleFlowReads(rule);
    const writes = ruleFlowWrites(psTagged, rule);
    const readMovements = splitReadMovements(reads);
    const movementWrites = Array.from(writes.movementTags);
    const movementSet = movementWrites
        .filter(key => movementKeyMovementName(key) !== 'stationary');
    const movementClear = uniqueSorted(Array.from(ruleMovementRemoveTags(rule)).concat(
        movementWrites.filter(key => movementKeyMovementName(key) === 'stationary')
    ));
    const objectSet = uniqueSorted(writes.object_present);
    const objectClear = uniqueSorted(writes.object_absent);
    // Expand predicate labels only in the report. Treating a right assignment
    // as another 'moving' write would spuriously enable an Action read.
    const movementWake = uniqueSorted(writes.movement.flatMap(({ object, movement }) => {
        const names = MOVEMENT_PREDICATES.filter(predicate => movementMayMatch(movement, predicate));
        if (movement === 'randomdir') names.push(movement);
        return names.map(name => `${object}:${name}`);
    }));
    const rhsObjects = rhsObjectNames(rule);
    const objectWake = uniqueSorted(new Set([
        ...objectSet,
        ...objectClear,
        ...rhsObjects,
        ...objectNamesWithLayerSiblings(psTagged, rhsObjects),
        ...objectNamesForMovementLayers(psTagged, movementWake),
    ]));
    const movementSetMask = movementMaskForEntries(psTagged, movementSet);
    const movementClearMask = orWordMasks(
        movementMaskForEntries(psTagged, movementClear),
        movementMaskForObjectLayers(psTagged, objectWake)
    );
    const movementWakeMask = orWordMasks(
        movementMaskForEntries(psTagged, writes.movement),
        movementClearMask
    );
    const runtimeObjectCoverMask = fullObjectMask(psTagged);
    const runtimeMovementCoverMask = fullMovementMask(psTagged);

    return {
        bitvec_format: {
            object_words: objectMaskWordCount(psTagged),
            movement_words: movementMaskWordCount(psTagged),
            movement_bits_per_layer: 5,
            movement_bit_names: ['up', 'down', 'left', 'right', 'action'],
        },
        reads: {
            object_present: uniqueSorted(reads.object_present),
            object_absent: uniqueSorted(reads.object_absent),
            movement: uniqueSorted((reads.movement || []).map(movementEntryKey)),
            movement_present: uniqueSorted(readMovements.present.map(movementEntryKey)),
            movement_absent: uniqueSorted(readMovements.absent.map(movementEntryKey)),
        },
        writes: {
            object_wake: objectWake,
            object_set: objectSet,
            object_clear: objectClear,
            movement_wake: movementWake,
            movement_set: uniqueSorted(movementSet),
            movement_clear: movementClear,
        },
        masks: {
            read_objects_present: objectMaskForNames(psTagged, reads.object_present),
            read_objects_absent: objectMaskForNames(psTagged, reads.object_absent),
            read_objects_wake: runtimeObjectCoverMask,
            read_movements_present: movementMaskForEntries(psTagged, readMovements.present),
            read_movements_absent: movementMaskForEntries(psTagged, readMovements.absent),
            read_movements_wake: movementMaskForEntries(psTagged, reads.movement || []),
            runtime_read_movements_wake: runtimeMovementCoverMask,
            write_objects_wake: objectMaskForNames(psTagged, objectWake),
            runtime_write_objects_wake: runtimeObjectCoverMask,
            write_objects_set: objectMaskForNames(psTagged, objectSet),
            write_objects_clear: objectMaskForNames(psTagged, objectClear),
            write_movements_wake: movementWakeMask,
            runtime_write_movements_wake: runtimeMovementCoverMask,
            write_movements_set: movementSetMask,
            write_movements_clear: movementClearMask,
        },
    };
}

function deriveCertifiedWakeMaskFacts(psTagged) {
    const results = [];
    for (const { rule } of allRuleEntries(psTagged)) {
        results.push(fact('certified_wake_masks', `${rule.id}_wake_masks`, 'proved', {
            subjects: { rules: [rule.id] },
            value: certifiedWakeMaskForRule(psTagged, rule),
            proof: ['rule_flow_reads_writes_with_polarity', 'engine_bitvec_masks_serialized'],
            evidence: [rule.id],
        }));
    }
    return results;
}

function movementWriteMayEnableRead(write, read) {
    return write.object === read.object && movementMayMatch(write.movement, read.movement);
}

function ruleMayEnableRule(writes, reads) {
    const reasons = [];
    if (Array.from(writes.object_present).some(objectName => reads.object_present.has(objectName))) {
        reasons.push('object_presence');
    }
    if (Array.from(writes.object_absent).some(objectName => reads.object_absent.has(objectName))) {
        reasons.push('object_absence');
    }
    if (writes.movement.some(write => reads.movement.some(read => movementWriteMayEnableRead(write, read)))) {
        reasons.push('movement');
    }
    return reasons;
}

function movementWriteMayBlockRead(write, read) {
    if (write.object !== read.object) return false;
    const assigned = movementBitsForName(write.movement);
    const accepted = movementBitsForName(read.movement);
    return accepted === 0 ? assigned !== 0 : assigned === 0 || (assigned & ~accepted) !== 0;
}

function setIntersects(left, right) {
    return Array.from(left).some(value => right.has(value));
}

function ruleMayAffectRuleForWinRelevance(writes, reads) {
    const reasons = ruleMayEnableRule(writes, reads).slice();
    if (setIntersects(writes.object_present, reads.object_absent)) {
        reasons.push('object_presence_blocks_absence');
    }
    if (setIntersects(writes.object_absent, reads.object_present)) {
        reasons.push('object_absence_blocks_presence');
    }
    if (writes.movement.some(write => reads.movement.some(read => movementWriteMayBlockRead(write, read)))) {
        reasons.push('movement_blocks_read');
    }
    return uniqueSorted(reasons);
}

function wakeEdgesForRules(psTagged, rules) {
    const reads = new Map(rules.map(rule => [rule.id, ruleFlowReads(rule)]));
    const writes = new Map(rules.map(rule => [rule.id, ruleFlowWrites(psTagged, rule)]));
    const edges = [];
    for (const fromRule of rules) {
        const fromWrites = writes.get(fromRule.id);
        for (const toRule of rules) {
            const reasons = ruleMayEnableRule(fromWrites, reads.get(toRule.id));
            if (reasons.length === 0) continue;
            edges.push({ from: fromRule.id, to: toRule.id, reasons });
        }
    }
    return edges;
}

function relevanceEdgesForRules(psTagged, rules) {
    const reads = new Map(rules.map(rule => [rule.id, ruleFlowReads(rule)]));
    const writes = new Map(rules.map(rule => [rule.id, ruleFlowWrites(psTagged, rule)]));
    const edges = [];
    for (const fromRule of rules) {
        const fromWrites = writes.get(fromRule.id);
        for (const toRule of rules) {
            const reasons = ruleMayAffectRuleForWinRelevance(fromWrites, reads.get(toRule.id));
            if (reasons.length === 0) continue;
            edges.push({ from: fromRule.id, to: toRule.id, reasons });
        }
    }
    return edges;
}

function connectedComponents(ruleIds, edges) {
    const parent = new Map(ruleIds.map(id => [id, id]));
    function find(id) {
        const current = parent.get(id);
        if (current === id) return id;
        const root = find(current);
        parent.set(id, root);
        return root;
    }
    function union(left, right) {
        const leftRoot = find(left);
        const rightRoot = find(right);
        if (leftRoot !== rightRoot) parent.set(rightRoot, leftRoot);
    }
    for (const edge of edges) {
        union(edge.from, edge.to);
    }
    const components = new Map();
    for (const id of ruleIds) {
        const root = find(id);
        if (!components.has(root)) components.set(root, []);
        components.get(root).push(id);
    }
    return Array.from(components.values()).sort((left, right) =>
        ruleIds.indexOf(left[0]) - ruleIds.indexOf(right[0])
    );
}

// Group convergence depends on replacement results as well as match predicates.
// Keep this cover separate from the directional wake graph used by winflow.
function rulegroupResources(psTagged, rule) {
    const reads = ruleFlowReads(rule);
    const writes = ruleFlowWrites(psTagged, rule);
    const writeObjects = new Set([...writes.object_present, ...writes.object_absent]);
    if (rule.tags.object_mutating) {
        // Cover provisional writes before movement resolution too. The general
        // flow summary may exclude property members that cannot be delivered.
        for (let row = 0; row < Math.max(rule.lhs.length, rule.rhs.length); row++) {
            const lhsRow = rule.lhs[row] || [], rhsRow = rule.rhs[row] || [];
            for (let cell = 0; cell < Math.max(lhsRow.length, rhsRow.length); cell++) {
                const lhs = lhsRow[cell] || [], rhs = rhsRow[cell] || [];
                const lhsConcrete = requiredPresentObjectSet(lhs), rhsConcrete = requiredPresentObjectSet(rhs);
                for (const [terms, preserved] of [[lhs, rhsConcrete], [rhs, lhsConcrete]]) {
                    for (const term of terms) {
                        if (term.kind === 'present' && term.ref.type === 'object' && preserved.has(term.ref.name)) continue;
                        if (term.kind === 'present' || term.kind === 'random_object' || (terms === rhs && term.kind === 'absent')) {
                            for (const name of termObjects(term)) {
                                for (const sibling of layerObjectsForObject(psTagged, name)) writeObjects.add(sibling);
                            }
                        }
                    }
                }
            }
        }
    }
    const writeMovementLayers = new Set(Array.from(writeObjects, name => layerForObject(psTagged, name)));
    for (const key of [...rule.tags.movements_written, ...rule.tags.movements_removed]) {
        writeMovementLayers.add(layerForObject(psTagged, movementKeyObjectName(key)));
    }
    // Explicit RHS movement also clears competing bits on its collision layer,
    // even when the named direction was already required on the LHS.
    for (const term of rule.summary.rhs_movement) {
        for (const name of termObjects(term)) writeMovementLayers.add(layerForObject(psTagged, name));
    }
    return {
        readObjects: new Set([...reads.object_present, ...reads.object_absent]),
        readMovementLayers: new Set(reads.movement.map(read => layerForObject(psTagged, read.object))),
        writeObjects, writeMovementLayers,
    };
}

function rulegroupInteractionEdges(psTagged, rules) {
    const resources = new Map(rules.map(rule => [rule.id, rulegroupResources(psTagged, rule)]));
    const edges = new Map(wakeEdgesForRules(psTagged, rules).map(edge => [edge.from + ':' + edge.to, edge]));
    for (const from of rules) for (const to of rules) {
        if (from === to) continue; // Self-overlapping replacements have their own convergence blocker.
        const a = resources.get(from.id), b = resources.get(to.id);
        const reasons = [];
        if (setIntersects(a.writeObjects, b.readObjects)) reasons.push('object_read_write');
        if (setIntersects(a.writeMovementLayers, b.readMovementLayers)) reasons.push('movement_read_write');
        if (setIntersects(a.writeObjects, b.writeObjects)) reasons.push('object_write_conflict');
        if (setIntersects(a.writeMovementLayers, b.writeMovementLayers)) reasons.push('movement_write_conflict');
        if (!reasons.length) continue;
        const key = from.id + ':' + to.id;
        const previous = edges.get(key);
        edges.set(key, { from: from.id, to: to.id, reasons: uniqueSorted([...(previous ? previous.reasons : []), ...reasons]) });
    }
    return Array.from(edges.values());
}

function rulegroupEffectBlockers(group) {
    const blockers = [];
    if (group.random) blockers.push('random_rule_group');
    if (group.rules.some(rule => rule.rigid)) blockers.push('rigid_rule');
    if (group.rules.some(rule => rule.summary.semantic_commands.length > 0)) blockers.push('semantic_command');
    if (group.rules.some(rule => rule.summary.inert_commands.length > 0)) blockers.push('observable_command');
    if (group.rules.some(rule => rule.tags && rule.tags.force_always_run)) blockers.push('force_always_rule');
    if (group.rules.some(rule => rule.summary.rhs_random_objects.length ||
        rule.summary.rhs_movement.some(term => term.movement === 'randomdir'))) blockers.push('random_replacement');
    if (group.rules.some(rule => rule.summary.rhs_terms.some(term =>
        (term.ref.type !== 'object' && term.ref.type !== 'ellipsis') ||
        (term.movement !== null && term.movement !== 'stationary' && !POSITIVE_MOVEMENT_STATES.includes(term.movement) && term.movement !== 'randomdir')
    ))) blockers.push('dynamic_replacement');
    return uniqueSorted(blockers);
}

function rulegroupSinglePassBlockers(group, interactionEdges, indexById) {
    const blockers = rulegroupEffectBlockers(group);
    const backward = interactionEdges.filter(edge => indexById.get(edge.to) <= indexById.get(edge.from));
    const enablesMatch = edge => edge.reasons.some(reason => ['object_presence', 'object_absence', 'movement'].includes(reason));
    if (backward.some(enablesMatch)) {
        blockers.push('earlier_rule_may_be_enabled');
    }
    if (backward.some(edge => !enablesMatch(edge))) blockers.push('earlier_rule_may_be_affected');
    if (interactionEdges.some(edge => edge.reasons.some(reason => reason.endsWith('_write_conflict')))) blockers.push('conflicting_writes');
    if (group.rules.some(rule => (rule.tags.object_mutating || rule.tags.writes_movement) &&
        (rule.lhs.length !== 1 || rule.lhs[0].length !== 1 || rule.summary.lhs_terms.some(term => term.ref.type === 'ellipsis')))) {
        blockers.push('overlapping_replacements');
    }
    return uniqueSorted(blockers);
}

function rulegroupSkipMaskBlockers(group) {
    return rulegroupEffectBlockers(group);
}

function groupSkipMaskForRules(psTagged, group, blockers) {
    const objectPresent = new Set();
    const objectAbsent = new Set();
    const movement = [];
    const writeObjects = new Set(), writeMovementLayers = new Set();
    for (const rule of group.rules || []) {
        const reads = ruleFlowReads(rule);
        addValues(objectPresent, reads.object_present || []);
        addValues(objectAbsent, reads.object_absent || []);
        movement.push(...(reads.movement || []));
        const resources = rulegroupResources(psTagged, rule);
        addValues(writeObjects, resources.writeObjects);
        addValues(writeMovementLayers, resources.writeMovementLayers);
    }
    const objectWake = uniqueSorted(new Set([...objectPresent, ...objectAbsent, ...writeObjects]));
    const readMovements = splitReadMovements({ movement });
    const movementWake = movementMaskForEntries(psTagged, movement);
    for (const layer of writeMovementLayers) orMovementLayerBits(movementWake, layer, 0x1f);
    return {
        bitvec_format: {
            object_words: objectMaskWordCount(psTagged),
            movement_words: movementMaskWordCount(psTagged),
            movement_bits_per_layer: 5,
            movement_bit_names: ['up', 'down', 'left', 'right', 'action'],
        },
        skippable: blockers.length === 0,
        blockers,
        reads: {
            object_present: uniqueSorted(objectPresent),
            object_absent: uniqueSorted(objectAbsent),
            object_wake: objectWake,
            movement: uniqueSorted(movement.map(movementEntryKey)),
            movement_present: uniqueSorted(readMovements.present.map(movementEntryKey)),
            movement_absent: uniqueSorted(readMovements.absent.map(movementEntryKey)),
        },
        masks: {
            read_objects_wake: objectMaskForNames(psTagged, objectWake),
            read_movements_wake: movementWake,
        },
    };
}

function deriveRulegroupFlowFacts(psTagged) {
    const results = [];
    for (const section of psTagged.rule_sections) {
        for (const group of section.groups) {
            if (group.rules.length <= 1) continue;
            const ruleIds = group.rules.map(rule => rule.id);
            const indexById = new Map(group.rules.map((rule, index) => [rule.id, index]));
            const interactionEdges = rulegroupInteractionEdges(psTagged, group.rules);
            const rerunMasks = Object.fromEntries(ruleIds.map(id => [id, []]));
            for (const edge of interactionEdges) {
                if (indexById.get(edge.to) <= indexById.get(edge.from)) {
                    rerunMasks[edge.from].push(edge.to);
                }
            }
            for (const ruleId of ruleIds) {
                rerunMasks[ruleId] = uniqueSorted(rerunMasks[ruleId]);
            }
            const components = connectedComponents(ruleIds, interactionEdges);
            const blockers = rulegroupEffectBlockers(group);
            const singlePassBlockers = rulegroupSinglePassBlockers(group, interactionEdges, indexById);
            const groupSkipBlockers = rulegroupSkipMaskBlockers(group);
            if (components.length <= 1) blockers.push('single_component');
            const status = blockers.length === 0 ? 'candidate' : 'rejected';
            results.push(fact('rulegroup_flow', `${group.id}_flow`, status, {
                subjects: { groups: [group.id] },
                value: {
                    rule_ids: ruleIds,
                    interaction_edges: interactionEdges,
                    rerun_masks: rerunMasks,
                    components,
                    split_candidate: status === 'candidate',
                    single_pass_safe: singlePassBlockers.length === 0,
                    single_pass_blockers: singlePassBlockers,
                    group_skip_mask: groupSkipMaskForRules(psTagged, group, groupSkipBlockers),
                },
                proof: status === 'candidate' ? ['multiple_independent_rule_components'] : [],
                blockers,
                evidence: ruleIds,
            }));
        }
    }
    return results;
}

function deriveWinflowFacts(psTagged) {
    const entries = allRuleEntries(psTagged);
    const rules = entries.map(entry => entry.rule);
    const ruleIds = rules.map(rule => rule.id);
    const wins = psTagged.winconditions;
    const winIds = wins.map(win => win.id);
    const wakeEdges = [];
    for (const rule of rules) {
        const writes = ruleFlowWrites(psTagged, rule);
        const lhsObjects = new Set(rule.tags.objects_matched);
        const movementObjects = new Set();
        for (const key of rule.tags.movements_written) {
            const obj = movementKeyObjectName(key);
            if (lhsObjects.has(obj)) movementObjects.add(obj);
        }
        for (const key of rule.tags.movements_removed) {
            const obj = movementKeyObjectName(key);
            if (lhsObjects.has(obj)) movementObjects.add(obj);
        }
        for (const win of wins) {
            const reasons = [];
            const winObjectsRead = new Set([...win.tags.objects_matched, ...win.tags.object_absences_matched]);
            for (const objectName of winObjectsRead) {
                if (writes.object_present.has(objectName)) { reasons.push('object_presence'); break; }
            }
            for (const objectName of winObjectsRead) {
                if (writes.object_absent.has(objectName)) { reasons.push('object_absence'); break; }
            }
            if (win.tags.targets_matched.length > 0) {
                for (const obj of movementObjects) {
                    if (winObjectsRead.has(obj)) { reasons.push('movement'); break; }
                }
            }
            if (reasons.length > 0) wakeEdges.push({ from: rule.id, to: win.id, reasons });
        }
    }
    return [fact('winflow', 'winflow', 'proved', {
        subjects: { rules: ruleIds, wins: winIds },
        value: {
            rule_ids: ruleIds,
            win_ids: winIds,
            wake_edges: wakeEdges,
        },
        proof: ['direct_wake_enablement'],
        evidence: ruleIds,
    })];
}

function deriveProgramFlowFacts(psTagged) {
    const entries = allRuleEntries(psTagged);
    const rules = entries.map(entry => entry.rule);
    const ruleIds = rules.map(rule => rule.id);
    const wakeEdges = wakeEdgesForRules(psTagged, rules);
    const againRules = rules.filter(rule => rule.tags.has_again).map(rule => rule.id);
    return [fact('program_flow', 'program_flow', 'proved', {
        subjects: { rules: ruleIds },
        value: {
            rule_ids: ruleIds,
            wake_edges: wakeEdges,
            again_rules: uniqueSorted(againRules),
            tick_restart_possible: againRules.length > 0,
        },
        proof: ['direct_wake_enablement', 'again_rules_listed'],
        evidence: ruleIds,
    })];
}

function semanticRootRuleIds(rules) {
    const ids = [];
    for (const rule of rules) {
        if ((rule.summary.semantic_commands || []).some(command => SEMANTIC_COMMANDS.has(command))) {
            ids.push(rule.id);
        }
    }
    return uniqueSorted(ids);
}

function movementRootRuleIds(rules) {
    return uniqueSorted(rules
        .filter(rule => rule.tags.writes_movement)
        .map(rule => rule.id));
}

function movementCollisionRootRuleIds(psTagged, rules) {
    const movementLayerObjects = objectNamesWithLayerSiblings(psTagged, psTagged.objects_originating_movement);
    return uniqueSorted(rules
        .filter(rule => rule.tags.objects_written.some(name => movementLayerObjects.has(name))
            || rule.tags.objects_erased.some(name => movementLayerObjects.has(name)))
        .map(rule => rule.id));
}

function backwardRelevantRuleIds(rootRuleIds, wakeEdges) {
    const relevant = new Set(rootRuleIds);
    let changed = true;
    while (changed) {
        changed = false;
        for (const edge of wakeEdges) {
            if (!relevant.has(edge.to) || relevant.has(edge.from)) continue;
            relevant.add(edge.from);
            changed = true;
        }
    }
    return uniqueSorted(relevant);
}

function deriveWinRelevanceFacts(psTagged) {
    const entries = allRuleEntries(psTagged);
    const rules = entries.map(entry => entry.rule);
    const ruleIds = rules.map(rule => rule.id);
    const programFlow = deriveProgramFlowFacts(psTagged)[0].value;
    const winflow = deriveWinflowFacts(psTagged)[0].value;
    const relevanceEdges = relevanceEdgesForRules(psTagged, rules);
    const directWinRoots = uniqueSorted((winflow.wake_edges || []).map(edge => edge.from));
    const semanticRoots = semanticRootRuleIds(rules);
    // Movement resolution changes object positions and spatial relationships
    // outside the ordinary object def-use graph. Keep every movement writer as
    // a root until those engine-level dependencies are modeled explicitly.
    const movementRoots = movementRootRuleIds(rules);
    // Collision occupancy is another implicit movement-resolver read: a rule
    // that creates or removes an object on any mover layer can open or close a
    // route even when no PuzzleScript rule reads that object directly.
    const movementCollisionRoots = movementCollisionRootRuleIds(psTagged, rules);
    // AGAIN runs only if the full board changed. Even a write no other
    // rule reads can determine whether the next turn happens.
    const boardChangeRoots = psTagged.game.tags.has_again
        ? rules.filter(rule => rule.tags.object_mutating).map(rule => rule.id)
        : [];
    const rootRuleIds = uniqueSorted(directWinRoots.concat(
        semanticRoots,
        movementRoots,
        movementCollisionRoots,
        boardChangeRoots
    ));
    const relevantRuleIds = backwardRelevantRuleIds(rootRuleIds, relevanceEdges);
    const relevantSet = new Set(relevantRuleIds);
    const irrelevantRuleIds = uniqueSorted(rules
        .filter(rule => rule.tags.solver_state_active && !relevantSet.has(rule.id))
        .map(rule => rule.id));
    return [fact('win_relevance', 'win_relevance', 'proved', {
        subjects: { rules: ruleIds },
        value: {
            rule_ids: ruleIds,
            root_rule_ids: rootRuleIds,
            relevant_rule_ids: relevantRuleIds,
            irrelevant_rule_ids: irrelevantRuleIds,
            wake_edges: programFlow.wake_edges || [],
            win_wake_edges: winflow.wake_edges || [],
            relevance_edges: relevanceEdges,
            semantic_root_rule_ids: semanticRoots,
            movement_root_rule_ids: movementRoots,
            movement_collision_root_rule_ids: movementCollisionRoots,
            board_change_root_rule_ids: boardChangeRoots,
        },
        proof: ['backward_relevance_slice_from_winflow_semantic_movement_collision_roots_and_conservative_dependencies'],
        evidence: relevantRuleIds,
    })];
}

function factDerivers(state, arbitraryBoards) {
    // Level labels can be requested on their own or before their prerequisite
    // families. Compute the prerequisites once, without changing the filter.
    let levelRules, universes, counts, conservation;
    const countFacts = tagged => counts || (counts = deriveCountLayerInvariantFacts(tagged));
    const conservationFacts = tagged => conservation || (conservation = deriveConservationFacts(
        tagged, allRuleEntries(tagged).map(entry => entry.rule), fact));
    const universeFacts = tagged => {
        if (arbitraryBoards) return [];
        if (!universes) {
            levelRules = levelRuleData(tagged);
            universes = derivePerLevelObjectUniverseFacts(tagged, levelRules);
        }
        return universes;
    };
    return {
        mergeability: deriveMergeabilityFacts,
        movement_action: deriveMovementActionFacts,
        per_level_object_universe: universeFacts,
        linear_count_invariants: deriveLinearCountInvariantFacts,
        weighted_count_invariants: tagged => conservationFacts(tagged).weighted,
        modular_count_invariants: tagged => conservationFacts(tagged).modular,
        mechanic_profile: deriveMechanicProfileFacts,
        solver_hash_projection: deriveSolverHashProjectionFacts,
        count_layer_invariants: countFacts,
        authored_composites: tagged => {
            if (arbitraryBoards) return [];
            countFacts(tagged);
            return deriveCompositeFacts(tagged, state, fact);
        },
        regional_count_invariants: tagged => {
            countFacts(tagged);
            return deriveRegionalCountFacts(tagged, state, {
                fact, playerObjectNameSet, movementBitsForName, lhsCellExcludesObject, cellObjectWrites,
            });
        },
        level_invariants: tagged => {
            if (arbitraryBoards) return [];
            countFacts(tagged);
            universeFacts(tagged);
            return deriveLevelInvariants(tagged, state, levelRules);
        },
        transient_boundary: deriveTransientBoundaryFacts,
        rulegroup_flow: deriveRulegroupFlowFacts,
        certified_wake_masks: deriveCertifiedWakeMaskFacts,
        program_flow: deriveProgramFlowFacts,
        winflow: deriveWinflowFacts,
        win_relevance: deriveWinRelevanceFacts,
        rule_setup: deriveRuleSetupFacts,
    };
}

function deriveFacts(psTagged, state, familyFilter, arbitraryBoards = false) {
    const derivers = factDerivers(state, arbitraryBoards);
    if (familyFilter) {
        const familyNames = Array.isArray(familyFilter) ? familyFilter : [familyFilter];
        return Object.fromEntries(familyNames.map(family => [
            family,
            derivers[family] ? derivers[family](psTagged) : [],
        ]));
    }

    return Object.fromEntries(Object.entries(derivers).map(([family, derive]) => [
        family,
        derive(psTagged),
    ]));
}

function summarizeFacts(facts) {
    const summary = { proved: 0, candidate: 0, rejected: 0 };
    for (const familyFacts of Object.values(facts)) {
        for (const item of familyFacts) {
            if (Object.prototype.hasOwnProperty.call(summary, item.status)) {
                summary[item.status]++;
            }
        }
    }
    return summary;
}

// Generation accepts only live, arbitrary-board analyses. Keep provenance
// private so a missing level count or a serialized report cannot opt in.
const arbitraryBoardReports = new WeakSet();

function analyzeCompiledState(state, options = {}) {
    const sourceInfo = { path: options.sourcePath || '<memory>' };
    if (options.includeSourceText === true && typeof options.sourceText === 'string') {
        sourceInfo.text = options.sourceText;
    }
    const psTagged = buildPsTagged(state, options);
    const facts = deriveFacts(psTagged, state, options.familyFilter, options.arbitraryBoards);
    // Internal passes need set membership. Keep the public report JSON-safe.
    psTagged.objects_originating_movement = uniqueSorted(psTagged.objects_originating_movement);
    const report = {
        schema: SCHEMA,
        source: sourceInfo,
        status: 'ok',
        ps_tagged: psTagged,
        facts,
        summary: summarizeFacts(facts),
    };

    if (options.includePsTagged === false) {
        delete report.ps_tagged;
    }
    if (options.arbitraryBoards === true) arbitraryBoardReports.add(report);
    return report;
}

function generationBounds(report) {
    if (!arbitraryBoardReports.has(report) || report.status !== 'ok' || !report.ps_tagged
        || !Array.isArray(report.facts?.count_layer_invariants)) return [];
    return deriveGenerationBounds(report.ps_tagged, report.facts.count_layer_invariants, {
        playerObjectNameSet, movementBitsForName, lhsCellExcludesObject, cellObjectWrites, ruleOverlapWriteConflicts,
    });
}

// Project only the patterns and expressions. The actual generator seed
// determines which patterns fit and what the totals and residues should be.
// MIS already analysed the rules for arbitrary boards. Reuse its tags while
// inspecting real starts separately, without enriching the solver report.
function generationStructure(report, authoredState) {
    let shapes, sums;
    if (authoredState) {
        const tagged = report.ps_tagged;
        shapes = findAuthoredComposites(tagged, authoredState);
        const { weighted, modular } = deriveConservationFacts(tagged, allRuleEntries(tagged).map(e => e.rule), fact);
        sums = weighted.concat(modular);
    } else {
        shapes = report.facts.authored_composites || [];
        sums = (report.facts.weighted_count_invariants || []).concat(report.facts.modular_count_invariants || []);
    }
    return {
        shapes: shapes.map(({ value }) => ({ cells: value.cells })),
        sums: sums.filter(f => f.status === 'proved').map(({ value: { terms, modulus } }) =>
            modulus ? { terms, modulus } : { terms }),
    };
}

module.exports = { SCHEMA, analyzeCompiledState, emptyFacts, generationStructure, generationBounds };
