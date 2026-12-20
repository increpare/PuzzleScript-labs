#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { analyzeSource } = require('./ps_static_analysis');
const { loadPuzzleScript, stripHTMLTags } = require('./js_oracle/lib/puzzlescript_node_env');
const { ensureRuleProbeState } = require('./lib/static_analysis_intra_turn_oracle');

const SIMPLE_GAME = `
title Static Analysis Simple

========
OBJECTS
========

Background
black

Hero
white

Goal
yellow

${'======='}
LEGEND
${'======='}

. = Background
P = Hero
G = Goal
Player = Hero
Avatar = Hero

${'======='}
SOUNDS
${'======='}

================
COLLISIONLAYERS
================

Background
Hero, Goal

=====
RULES
=====

[ > Hero ] -> [ > Hero ]

=============
WINCONDITIONS
=============

Some Player on Goal

======
LEVELS
======

P.G
...
`;

const report = analyzeSource(SIMPLE_GAME, { sourcePath: 'simple.txt' });
assert.strictEqual(report.schema, 'ps-static-analysis-v1');
assert.strictEqual(report.status, 'ok');
assert.strictEqual(report.source.path, 'simple.txt');
assert.ok(report.summary.proved > 0, 'summary should count proved facts');
assert.ok(report.ps_tagged, 'report should include ps_tagged by default');
assert.ok(report.facts.mergeability, 'report should include mergeability facts');
assert.ok(report.facts.movement_action, 'report should include movement_action facts');
assert.ok(report.facts.count_layer_invariants, 'report should include count_layer_invariants facts');
assert.ok(report.facts.transient_boundary, 'report should include transient_boundary facts');
assert.ok(report.facts.certified_wake_masks, 'report should include certified_wake_masks facts');
assert.ok(report.facts.rulegroup_flow, 'report should include rulegroup_flow facts');
assert.deepStrictEqual(
    report.ps_tagged.objects.map(object => object.name).sort(),
    ['Background', 'Goal', 'Hero'],
    'ps_tagged should preserve object names'
);
assert.deepStrictEqual(
    report.ps_tagged.collision_layers.map(layer => layer.objects),
    [['Background'], ['Hero', 'Goal']],
    'ps_tagged should preserve collision layer membership'
);
assert.strictEqual(
    report.ps_tagged.collision_layers.find(layer => layer.objects.join() === 'Background').tags.inert,
    true,
    'background-only layer with no rules/win/player refs should be inert'
);
assert.strictEqual(
    report.ps_tagged.collision_layers.find(layer => layer.objects.includes('Hero')).tags.inert,
    false,
    'layer holding player or win-referenced objects should not be inert'
);

function countNumericLocaleCompareCalls(fn) {
    const originalLocaleCompare = String.prototype.localeCompare;
    let count = 0;
    String.prototype.localeCompare = function patchedLocaleCompare(other, locales, options) {
        if (options && options.numeric === true) {
            count++;
        }
        return originalLocaleCompare.call(this, other, locales, options);
    };
    try {
        fn();
    } finally {
        String.prototype.localeCompare = originalLocaleCompare;
    }
    return count;
}

const analysisNumericLocaleCompareCalls = countNumericLocaleCompareCalls(() => {
    analyzeSource(SIMPLE_GAME, { sourcePath: 'simple-numeric-sort-profile.txt', familyFilter: 'mergeability' });
});
assert.strictEqual(analysisNumericLocaleCompareCalls, 0, 'static analysis should not call per-comparison numeric localeCompare');

const INERT_LAYER_BACKGROUND_RULE = `
title Inert layer rule ref
========
OBJECTS
========
Background
black
Block
gray
Player
white
${'======='}
LEGEND
${'======='}
. = Background
# = Block
P = Player
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
Background
Block
Player
=====
RULES
=====
[ Background ] -> [ Background ]
=============
WINCONDITIONS
=============
Some Player
======
LEVELS
======
P#
`;

const inertLayerBgRule = analyzeSource(INERT_LAYER_BACKGROUND_RULE, { sourcePath: 'inert_layer_bg_rule.txt' });
assert.strictEqual(inertLayerBgRule.status, 'ok');
assert.strictEqual(
    inertLayerBgRule.ps_tagged.collision_layers.find(layer => layer.objects.includes('Background')).tags.inert,
    false,
    'background layer should not be inert when Background appears in rules'
);
assert.strictEqual(
    inertLayerBgRule.ps_tagged.collision_layers.find(layer => layer.objects.includes('Block')).tags.inert,
    true,
    'isolated block layer with no rules should still be inert'
);

assert.deepStrictEqual(
    report.ps_tagged.properties.find(property => property.canonical_name === 'avatar').members,
    ['Hero'],
    'ps_tagged should expose legend synonym members'
);
assert.deepStrictEqual(
    report.ps_tagged.properties.find(property => property.canonical_name === 'avatar'),
    {
        name: 'Avatar',
        canonical_name: 'avatar',
        kind: 'synonym',
        members: ['Hero'],
        tags: {},
    },
    'ps_tagged should distinguish one-object synonyms from properties'
);
assert.strictEqual(report.ps_tagged.levels.length, 1, 'ps_tagged should summarize levels');
assert.deepStrictEqual(
    report.ps_tagged.objects.find(object => object.name === 'Hero').tags.present_in_all_levels,
    true,
    'object tags should include aggregate level presence'
);
assert.ok(report.ps_tagged.winconditions.length > 0, 'ps_tagged should expose win conditions');

const LEVEL_PRESENCE_GAME = `
title Level Presence
========
OBJECTS
========
Background
black
Always
white
Sometimes
yellow
Never
red
${'======='}
LEGEND
${'======='}
. = Background
A = Always
S = Sometimes
Player = Always
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
Background
Always
Sometimes
Never
=====
RULES
=====
=============
WINCONDITIONS
=============
Some Player
======
LEVELS
======
message ignored for aggregate presence
A..

A.S
`;

const levelPresence = analyzeSource(LEVEL_PRESENCE_GAME, { sourcePath: 'level_presence.txt' });
const levelPresenceObjects = new Map(levelPresence.ps_tagged.objects.map(object => [object.name, object.tags]));
assert.deepStrictEqual(levelPresence.ps_tagged.levels[0], {
    index: 0,
    kind: 'message',
    objects_present: [],
    layers_present: [],
    tags: {},
});
assert.deepStrictEqual(levelPresence.ps_tagged.levels[1].objects_present, ['Always', 'Background']);
assert.deepStrictEqual(levelPresence.ps_tagged.levels[1].layers_present, [0, 1]);
assert.strictEqual(levelPresence.ps_tagged.levels[1].width, 3);
assert.strictEqual(levelPresence.ps_tagged.levels[1].height, 1);
assert.deepStrictEqual(levelPresence.ps_tagged.levels[2].objects_present, ['Always', 'Background', 'Sometimes']);
assert.deepStrictEqual(levelPresence.ps_tagged.levels[2].layers_present, [0, 1, 2]);
assert.strictEqual(levelPresenceObjects.get('Always').present_in_all_levels, true);
assert.strictEqual(levelPresenceObjects.get('Always').present_in_some_levels, false);
assert.strictEqual(levelPresenceObjects.get('Always').present_in_no_levels, false);
assert.strictEqual(levelPresenceObjects.get('Sometimes').present_in_all_levels, false);
assert.strictEqual(levelPresenceObjects.get('Sometimes').present_in_some_levels, true);
assert.strictEqual(levelPresenceObjects.get('Sometimes').present_in_no_levels, false);
assert.strictEqual(levelPresenceObjects.get('Never').present_in_all_levels, false);
assert.strictEqual(levelPresenceObjects.get('Never').present_in_some_levels, false);
assert.strictEqual(levelPresenceObjects.get('Never').present_in_no_levels, true);

const WINCONDITION_SHAPE_GAME = `
title Wincondition Shape
========
OBJECTS
========
Background
black
Alpha
white
Goal
yellow
${'======='}
LEGEND
${'======='}
. = Background
a = Alpha
g = Goal
Player = Alpha
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
Background
Alpha
Goal
=====
RULES
=====
=============
WINCONDITIONS
=============
Some Alpha
All Alpha on Goal
======
LEVELS
======
ag
`;

const winconditionShape = analyzeSource(WINCONDITION_SHAPE_GAME, { sourcePath: 'wincondition_shape.txt' });
assert.strictEqual(winconditionShape.ps_tagged.winconditions[0].tags.plain, true);
assert.deepStrictEqual(winconditionShape.ps_tagged.winconditions[0].targets, []);
assert.strictEqual(winconditionShape.ps_tagged.winconditions[1].tags.plain, false);
assert.deepStrictEqual(winconditionShape.ps_tagged.winconditions[1].targets, ['Goal']);

const RULE_SHAPE_GAME = `
title Rule Shape

========
OBJECTS
========

Background
black

Alpha
white

Beta
red

Gamma
blue

${'======='}
LEGEND
${'======='}

. = Background
a = Alpha
b = Beta
c = Gamma
Player = Alpha

${'======='}
SOUNDS
${'======='}

================
COLLISIONLAYERS
================

Background
Alpha, Beta
Gamma

=====
RULES
=====

right [ Alpha | right Beta no Gamma ] -> [ up Alpha | Beta right Gamma ]
late [ Gamma ] -> [ no Gamma ]

=============
WINCONDITIONS
=============

Some Alpha

======
LEVELS
======

ab.
...
`;

const ruleShape = analyzeSource(RULE_SHAPE_GAME, { sourcePath: 'rule_shape.txt' });
const early = ruleShape.ps_tagged.rule_sections.find(section => section.name === 'early');
const late = ruleShape.ps_tagged.rule_sections.find(section => section.name === 'late');
assert.strictEqual(early.groups.length, 1, 'early section should contain one group');
assert.strictEqual(late.groups.length, 1, 'late section should contain one group');
const shapeRule = early.groups[0].rules[0];
assert.strictEqual(shapeRule.direction, 'right');
assert.deepStrictEqual(shapeRule.lhs[0][0], [
    { kind: 'present', ref: { type: 'object', name: 'Alpha', canonical_name: 'alpha' }, movement: null, expanded_objects: ['Alpha'] },
]);
assert.deepStrictEqual(shapeRule.lhs[0][1], [
    { kind: 'present', ref: { type: 'object', name: 'Beta', canonical_name: 'beta' }, movement: 'right', expanded_objects: ['Beta'] },
    { kind: 'absent', ref: { type: 'object', name: 'Gamma', canonical_name: 'gamma' }, movement: null, expanded_objects: ['Gamma'] },
]);
assert.deepStrictEqual(shapeRule.rhs[0][0], [
    { kind: 'present', ref: { type: 'object', name: 'Alpha', canonical_name: 'alpha' }, movement: 'up', expanded_objects: ['Alpha'] },
]);
assert.deepStrictEqual(shapeRule.rhs[0][1], [
    { kind: 'present', ref: { type: 'object', name: 'Beta', canonical_name: 'beta' }, movement: null, expanded_objects: ['Beta'] },
    { kind: 'present', ref: { type: 'object', name: 'Gamma', canonical_name: 'gamma' }, movement: 'right', expanded_objects: ['Gamma'] },
]);
const lateClearShapeRule = late.groups[0].rules[0];
assert.deepStrictEqual(lateClearShapeRule.rhs[0][0], [
    { kind: 'absent', ref: { type: 'object', name: 'Gamma', canonical_name: 'gamma' }, movement: null, expanded_objects: ['Gamma'] },
]);
assert.strictEqual(lateClearShapeRule.tags.object_mutating, true, 'RHS exclusion terms should be object-mutating');

const LOOP_HIERARCHY_GAME = `
title Loop Hierarchy
========
OBJECTS
========
Background
black
Player
white
Marker
red
Goal
yellow
${'======='}
LEGEND
${'======='}
. = Background
P = Player
M = Marker
G = Goal
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
Background
Player
Marker
Goal
=====
RULES
=====
[ Player ] -> [ Player ]
startLoop
[ Player ] -> [ Player Marker ]
+ [ Goal ] -> [ Goal Marker ]
[ Marker ] -> [ Marker ]
endLoop
late [ Marker ] -> [ Marker ]
=============
WINCONDITIONS
=============
Some Player
======
LEVELS
======
PG
`;

const loopHierarchy = analyzeSource(LOOP_HIERARCHY_GAME, { sourcePath: 'loop_hierarchy.txt' });
const loopEarly = loopHierarchy.ps_tagged.rule_sections.find(section => section.name === 'early');
const loopLate = loopHierarchy.ps_tagged.rule_sections.find(section => section.name === 'late');
assert.deepStrictEqual(loopEarly.loops.map(loop => loop.group_ids), [['early_group_1', 'early_group_2']]);
assert.deepStrictEqual(loopLate.loops, [], 'late section should not inherit empty early-loop summaries');
assert.deepStrictEqual(loopEarly.groups.map(group => group.rules.map(rule => rule.id)), [
    ['early_group_0_rule_0'],
    ['early_group_1_rule_0', 'early_group_1_rule_1'],
    ['early_group_2_rule_0'],
]);
assert.deepStrictEqual(loopLate.groups.map(group => group.rules.map(rule => rule.id)), [
    ['late_group_0_rule_0'],
]);

const GROUP_TAGS_GAME = `
title Group Tags
========
OBJECTS
========
Background
black
Alpha
white
Beta
blue
Gamma
green
${'======='}
LEGEND
${'======='}
. = Background
a = Alpha
b = Beta
g = Gamma
Player = Alpha
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
Background
Alpha
Beta
Gamma
=====
RULES
=====
[ Alpha ] -> sfx0
+ [ Beta ] -> [ Beta ] sfx1
[ Alpha ] -> [ right Alpha ]
+ [ Beta ] -> [ left Beta ]
[ Alpha ] -> [ Alpha Gamma ]
+ [ Beta ] -> [ Beta ] again
=============
WINCONDITIONS
=============
Some Player
======
LEVELS
======
ab
`;

const groupTags = analyzeSource(GROUP_TAGS_GAME, { sourcePath: 'group_tags.txt' });
const groupTagGroups = groupTags.ps_tagged.rule_sections.find(section => section.name === 'early').groups;
assert.deepStrictEqual(groupTagGroups.map(group => group.tags), [
    {
        has_again: false,
        object_mutating: false,
        movement_only: false,
        command_only: true,
        solver_state_active: false,
    },
    {
        has_again: false,
        object_mutating: false,
        movement_only: true,
        command_only: false,
        solver_state_active: true,
    },
    {
        has_again: true,
        object_mutating: true,
        movement_only: false,
        command_only: false,
        solver_state_active: true,
    },
]);

const COMMAND_GAME_PATH = path.join(
    __dirname,
    'static_analysis_testdata',
    'rule_tags',
    'command-tags-inert.txt'
);
const COMMAND_GAME = fs.readFileSync(COMMAND_GAME_PATH, 'utf8');

const commandReport = analyzeSource(COMMAND_GAME, { sourcePath: COMMAND_GAME_PATH });
const commandRules = commandReport.ps_tagged.rule_sections[0].groups.flatMap(group => group.rules);
assert.strictEqual(commandRules.length, 10, 'command-only rules should remain present');
assert.strictEqual(commandRules[0].tags.inert_command_only, true, 'sfx-only rule is inert for solver state');
assert.strictEqual(commandRules[0].tags.solver_state_active, false, 'sfx-only rule is not solver-state active');
assert.strictEqual(commandRules[1].tags.command_only, true, 'checkpoint-only rule is command-only');
assert.strictEqual(commandRules[1].tags.solver_state_active, true, 'checkpoint is semantic/metagame-active');
assert.deepStrictEqual(
    commandRules.slice(1, 6).map(rule => rule.summary.semantic_commands),
    [['checkpoint'], ['cancel'], ['restart'], ['win'], ['again']],
    'semantic commands should be separated from inert command noise'
);
for (const rule of commandRules.slice(1, 6)) {
    assert.strictEqual(rule.tags.command_only, true);
    assert.strictEqual(rule.tags.inert_command_only, false);
    assert.strictEqual(rule.tags.solver_state_active, true);
}
assert.strictEqual(commandRules[5].tags.has_again, true, 'again should be tracked separately on command-only rules');
assert.deepStrictEqual(commandRules[6].summary.inert_commands, ['message']);
assert.strictEqual(commandRules[6].tags.inert_command_only, true, 'message-only rule is inert for solver state');
assert.strictEqual(commandRules[6].tags.solver_state_active, false);
assert.strictEqual(commandRules[7].tags.inert_command_only, true, 'unchanged RHS plus sfx is inert-command-only');
assert.strictEqual(commandRules[7].tags.solver_state_active, false);
assert.strictEqual(commandRules[8].tags.inert_command_only, true, 'unchanged movement RHS plus sfx is inert-command-only');
assert.strictEqual(commandRules[8].tags.solver_state_active, false);
assert.strictEqual(commandRules[9].tags.object_mutating, false, 'unchanged negated RHS does not mutate objects');
assert.strictEqual(commandRules[9].tags.command_only, true);
assert.strictEqual(commandRules[9].tags.inert_command_only, true, 'unchanged negated RHS plus sfx is inert-command-only');
assert.strictEqual(commandRules[9].tags.solver_state_active, false);

const MERGEABLE_GAME = `
title Mergeable
========
OBJECTS
========
Background
black
BodyH
white
BodyV
white
Goal
yellow
${'======='}
LEGEND
${'======='}
. = Background
h = BodyH
v = BodyV
g = Goal
Player = BodyH or BodyV
Body = BodyH or BodyV
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
Background
BodyH, BodyV, Goal
=====
RULES
=====
[ Body ] -> [ Body ]
[ no Body ] -> [ no Body ]
[ > Body ] -> [ > Body ]
=============
WINCONDITIONS
=============
Some Body on Goal
======
LEVELS
======
h.g
`;

const mergeable = analyzeSource(MERGEABLE_GAME, { sourcePath: 'mergeable.txt' });
assert.deepStrictEqual(
    mergeable.ps_tagged.properties.find(property => property.canonical_name === 'body'),
    {
        name: 'Body',
        canonical_name: 'body',
        kind: 'property',
        members: ['BodyH', 'BodyV'],
        tags: {
            quantity: {
                never_increases: true,
                never_decreases: true,
                exactly_zero: false,
                exactly_one: true,
                at_most_one: true,
                at_least_one: true,
            },
        },
    },
    'ps_tagged should distinguish multi-object properties from synonyms'
);
const mergeFact = mergeable.facts.mergeability.find(item => item.subjects.objects.join(',') === 'BodyH,BodyV');
assert.ok(mergeFact, 'BodyH/BodyV should produce a mergeability fact');
assert.strictEqual(mergeFact.status, 'candidate');
assert.ok(mergeFact.proof.includes('same_collision_layer'));
assert.ok(mergeFact.proof.includes('observed_only_through_shared_sets'));

const DUPLICATE_LAYER_GAME = MERGEABLE_GAME.replace('BodyH, BodyV, Goal', 'BodyH, BodyH, BodyV, Goal');
const duplicateLayer = analyzeSource(DUPLICATE_LAYER_GAME, { sourcePath: 'duplicate_layer.txt' });
assert.deepStrictEqual(
    duplicateLayer.ps_tagged.collision_layers[1].objects,
    ['BodyH', 'BodyV', 'Goal'],
    'collision layer summaries should deduplicate object names'
);
assert.ok(
    duplicateLayer.facts.mergeability.every(item => item.subjects.objects[0] !== item.subjects.objects[1]),
    'mergeability should not emit self-merge facts'
);

const DIFFERENT_LAYER_MEMBERSHIP_GAME = MERGEABLE_GAME
    .replace('BodyH, BodyV, Goal', 'BodyH, BodyV, Goal\nBodyV, Goal');
const differentLayerMembership = analyzeSource(DIFFERENT_LAYER_MEMBERSHIP_GAME, {
    sourcePath: 'different_layer_membership.txt',
});
assert.deepStrictEqual(
    differentLayerMembership.ps_tagged.collision_layers[1].objects,
    ['BodyH'],
    'duplicate layer declarations should be filtered to the compiler canonical layer'
);
assert.deepStrictEqual(
    differentLayerMembership.ps_tagged.collision_layers[2].objects,
    ['BodyV', 'Goal'],
    'duplicate layer declarations should keep the final compiler layer membership'
);
const differentLayerMembershipFact = differentLayerMembership.facts.mergeability.find(item =>
    item.subjects.objects.join(',') === 'BodyH,BodyV'
);
assert.strictEqual(differentLayerMembershipFact, undefined);

const MOVEMENT_CLEAR_GAME = SIMPLE_GAME.replace('[ > Hero ] -> [ > Hero ]', '[ right Hero ] -> [ Hero ]');
const movementClear = analyzeSource(MOVEMENT_CLEAR_GAME, { sourcePath: 'movement_clear.txt' });
const movementClearRule = movementClear.ps_tagged.rule_sections[0].groups[0].rules[0];
assert.strictEqual(movementClearRule.tags.writes_movement, true, 'clearing movement should count as writing movement');
assert.strictEqual(movementClearRule.tags.movement_only, true);
assert.strictEqual(movementClearRule.tags.object_mutating, false);

const RANDOMDIR_MOVEMENT_GAME = SIMPLE_GAME.replace('[ > Hero ] -> [ > Hero ]', '[ Hero ] -> [ randomDir Hero ]');
const randomdirMovement = analyzeSource(RANDOMDIR_MOVEMENT_GAME, { sourcePath: 'randomdir_movement.txt' });
const randomdirMovementRule = randomdirMovement.ps_tagged.rule_sections[0].groups[0].rules[0];
assert.strictEqual(randomdirMovement.ps_tagged.game.tags.has_random, true, 'randomDir RHS movement should tag the game as random');
assert.strictEqual(randomdirMovementRule.tags.writes_movement, true, 'randomDir should count as writing movement');
assert.strictEqual(randomdirMovementRule.tags.movement_only, true);
assert.strictEqual(randomdirMovementRule.summary.rhs_movement[0].movement, 'randomdir');

const RANDOM_RULE_GAME = SIMPLE_GAME.replace('[ > Hero ] -> [ > Hero ]', 'random [ Hero ] -> [ Hero ]');
const randomRule = analyzeSource(RANDOM_RULE_GAME, { sourcePath: 'random_rule.txt' });
const randomRuleIr = randomRule.ps_tagged.rule_sections[0].groups[0].rules[0];
assert.strictEqual(randomRule.ps_tagged.game.tags.has_random, true, 'random rules should tag the game as random');
assert.strictEqual(randomRuleIr.random_rule, true, 'random source rule should be preserved in rule IR');
assert.strictEqual(randomRuleIr.tags.solver_state_active, false, 'unchanged random rule has no solver-state effect');

const RANDOM_OBJECT_GAME = SIMPLE_GAME.replace('[ > Hero ] -> [ > Hero ]', '[ Hero ] -> [ random Goal ]');
const randomObject = analyzeSource(RANDOM_OBJECT_GAME, { sourcePath: 'random_object.txt' });
const randomObjectRule = randomObject.ps_tagged.rule_sections[0].groups[0].rules[0];
assert.strictEqual(randomObject.ps_tagged.game.tags.has_random, true, 'random RHS objects should tag the game as random');
assert.strictEqual(randomObjectRule.summary.rhs_random_objects.length, 1);
assert.strictEqual(randomObjectRule.tags.object_mutating, true, 'random RHS object writes are object-mutating');

const RIGID_RULE_GAME = SIMPLE_GAME.replace('[ > Hero ] -> [ > Hero ]', 'rigid [ > Hero | Goal ] -> [ > Hero | > Goal ]');
const rigidRule = analyzeSource(RIGID_RULE_GAME, { sourcePath: 'rigid_rule.txt' });
const rigidRuleIr = rigidRule.ps_tagged.rule_sections[0].groups[0].rules[0];
assert.strictEqual(rigidRule.ps_tagged.game.tags.has_rigid, true, 'rigid rules should tag the game as rigid');
assert.strictEqual(rigidRuleIr.rigid, true);
assert.strictEqual(rigidRuleIr.tags.rigid_active, true, 'solver-active rigid rules should receive rigid_active');

assert.strictEqual(report.ps_tagged.game.tags.can_win, true, 'win conditions make a game winnable');
const NO_WIN_GAME = SIMPLE_GAME.replace('Some Player on Goal', '');
assert.strictEqual(analyzeSource(NO_WIN_GAME, { sourcePath: 'no_win.txt' }).ps_tagged.game.tags.can_win, false,
    'no win conditions and no win command means no level can be won');
const WIN_COMMAND_GAME = NO_WIN_GAME.replace('[ > Hero ] -> [ > Hero ]', '[ Hero | Goal ] -> [ Hero | Goal ] win');
assert.strictEqual(analyzeSource(WIN_COMMAND_GAME, { sourcePath: 'win_command.txt' }).ps_tagged.game.tags.can_win, true,
    'a rule with the win command makes a game winnable');

const countFacts = report.facts.count_layer_invariants;
assert.ok(countFacts.some(item => item.id === 'object_Hero_count_preserved'), 'Hero count fact should exist');
assert.ok(countFacts.some(item => item.id === 'layer_0_static'), 'Background layer static fact should exist');

// Compares only the quantity fields named in `expected`.
function assertQuantity(tags, expected, message) {
    const actual = Object.fromEntries(Object.keys(expected).map(key => [key, tags.quantity[key]]));
    assert.deepStrictEqual(actual, expected, message);
}

const randomGoalCount = randomObject.facts.count_layer_invariants.find(item => item.id === 'object_Goal_count_preserved');
const randomHeroCount = randomObject.facts.count_layer_invariants.find(item => item.id === 'object_Hero_count_preserved');
const randomHeroLayer = randomObject.facts.count_layer_invariants.find(item => item.id === 'layer_1_static');
const randomGoalTags = randomObject.ps_tagged.objects.find(object => object.name === 'Goal').tags;
assert.strictEqual(randomGoalCount.status, 'rejected', 'random RHS object writes should reject target count preservation');
assert.strictEqual(randomHeroCount.status, 'rejected', 'random same-layer writes should reject sibling count preservation');
assert.ok(randomGoalCount.blockers.includes('object_written_by_solver_active_rule'));
assertQuantity(randomGoalTags, { never_increases: false, never_decreases: true });
assert.strictEqual(randomHeroLayer.status, 'candidate', 'random same-layer writes should not prove layer static');
assert.ok(randomHeroLayer.blockers.includes('layer_objects_may_change'));

// Goal shares Hero's collision layer, so spawn it into the adjacent cell:
// [ Hero ] -> [ Hero Goal ] would write two same-layer objects into one cell,
// which the engine rejects ("can't overlap") and the analyzer now refuses.
const SPAWN_GAME = SIMPLE_GAME.replace('[ > Hero ] -> [ > Hero ]', '[ Hero | ] -> [ Hero | Goal ]');
const spawnReport = analyzeSource(SPAWN_GAME, { sourcePath: 'spawn.txt' });
const goalCount = spawnReport.facts.count_layer_invariants.find(item => item.id === 'object_Goal_count_preserved');
const spawnedGoalTags = spawnReport.ps_tagged.objects.find(object => object.name === 'Goal').tags;
assert.strictEqual(goalCount.status, 'rejected');
assert.ok(goalCount.blockers.includes('object_written_by_solver_active_rule'));
assert.strictEqual(spawnedGoalTags.may_be_created, true);
assert.strictEqual(spawnedGoalTags.may_be_destroyed, false, 'spawning an object should not also mark it destroyed');
assertQuantity(spawnedGoalTags, { never_increases: false, never_decreases: true });

const DESTROY_GAME = SIMPLE_GAME.replace('[ > Hero ] -> [ > Hero ]', '[ Hero ] -> []');
const destroyReport = analyzeSource(DESTROY_GAME, { sourcePath: 'destroy.txt' });
const heroDestroyCount = destroyReport.facts.count_layer_invariants.find(item => item.id === 'object_Hero_count_preserved');
const destroyedHeroTags = destroyReport.ps_tagged.objects.find(object => object.name === 'Hero').tags;
assert.strictEqual(heroDestroyCount.status, 'rejected', 'deleting an object to an empty RHS should reject count preservation');
assert.strictEqual(destroyedHeroTags.may_be_created, false, 'deleting an object should not also mark it created');
assert.strictEqual(destroyedHeroTags.may_be_destroyed, true);
assertQuantity(destroyedHeroTags, { never_increases: true, never_decreases: false });

const LAYER_OVERWRITE_GAME = SIMPLE_GAME.replace('[ > Hero ] -> [ > Hero ]', '[ no Goal ] -> [ Goal ]');
const layerOverwriteReport = analyzeSource(LAYER_OVERWRITE_GAME, { sourcePath: 'layer_overwrite.txt' });
const heroOverwriteCount = layerOverwriteReport.facts.count_layer_invariants.find(item => item.id === 'object_Hero_count_preserved');
const overwrittenHeroTags = layerOverwriteReport.ps_tagged.objects.find(object => object.name === 'Hero').tags;
assert.strictEqual(heroOverwriteCount.status, 'rejected', 'writing one object in a collision layer can remove siblings');
assert.strictEqual(overwrittenHeroTags.may_be_created, false, 'same-layer writes can destroy siblings without creating them');
assert.strictEqual(overwrittenHeroTags.may_be_destroyed, true);

const STATIC_OBJECT_GAME = `
title Static Object
========
OBJECTS
========
Background
black
PlayerObject
white
Wall
gray
Crate
orange
Mark
red
${'======='}
LEGEND
${'======='}
. = Background
P = PlayerObject
# = Wall
C = Crate
Player = PlayerObject
Solid = Wall or Crate
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
Background
PlayerObject
Wall, Crate
Mark
=====
RULES
=====
[ > PlayerObject ] -> [ > PlayerObject ]
=============
WINCONDITIONS
=============
Some Player
======
LEVELS
======
P#C
`;

const staticObject = analyzeSource(STATIC_OBJECT_GAME, { sourcePath: 'static_object.txt' });
const staticWall = staticObject.ps_tagged.objects.find(object => object.name === 'Wall');
const staticPlayer = staticObject.ps_tagged.objects.find(object => object.name === 'PlayerObject');
const staticWallFact = staticObject.facts.count_layer_invariants.find(item => item.id === 'object_Wall_static');
const staticPlayerLayerFact = staticObject.facts.count_layer_invariants.find(item => item.id === 'layer_1_static');
assert.strictEqual(staticWall.tags.static, true, 'unwritten, unmoved wall should be tagged static');
assert.strictEqual(staticWallFact.status, 'proved', 'unwritten, unmoved wall should have a proved static fact');
assertQuantity(staticPlayer.tags, {
    never_increases: true,
    never_decreases: true,
}, 'player object quantity should expose direct monotonicity claims');
assert.strictEqual(staticPlayer.tags.static, false, 'player object is not static because input applies movement');
assert.strictEqual(staticPlayerLayerFact.status, 'candidate', 'a layer containing a moving player is not proved static');
assert.ok(staticPlayerLayerFact.blockers.includes('layer_contains_nonstatic_object'));

const STATIC_AGGREGATE_PLAYER_GAME = STATIC_OBJECT_GAME.replace(
    'Player = PlayerObject',
    'Player = PlayerObject and Mark'
);
const staticAggregatePlayer = analyzeSource(STATIC_AGGREGATE_PLAYER_GAME, { sourcePath: 'static_aggregate_player.txt' });
const aggregatePlayerMark = staticAggregatePlayer.ps_tagged.objects.find(object => object.name === 'Mark');
const aggregatePlayerMarkFact = staticAggregatePlayer.facts.count_layer_invariants.find(item => item.id === 'object_Mark_static');
assert.strictEqual(aggregatePlayerMark.tags.static, false, 'aggregate player members should not be tagged static');
assert.ok(aggregatePlayerMarkFact.blockers.includes('object_may_receive_movement'));

const STATIC_LAYER_CREATE_GAME = STATIC_OBJECT_GAME.replace(
    '[ > PlayerObject ] -> [ > PlayerObject ]',
    '[ PlayerObject ] -> [ PlayerObject Crate ]'
);
const staticLayerCreate = analyzeSource(STATIC_LAYER_CREATE_GAME, { sourcePath: 'static_layer_create.txt' });
const layerCreateWall = staticLayerCreate.ps_tagged.objects.find(object => object.name === 'Wall');
const layerCreateWallFact = staticLayerCreate.facts.count_layer_invariants.find(item => item.id === 'object_Wall_static');
const layerCreateWallLayerFact = staticLayerCreate.facts.count_layer_invariants.find(item => item.id === 'layer_2_static');
assert.strictEqual(layerCreateWall.tags.static, false, 'creating a sibling on the wall layer should reject wall static');
assert.ok(layerCreateWallFact.blockers.includes('collision_layer_object_may_be_created'));
assert.strictEqual(layerCreateWallLayerFact.status, 'candidate', 'layers with possible writes should not be proved static');
assert.ok(layerCreateWallLayerFact.blockers.includes('layer_objects_may_change'));
assert.ok(layerCreateWallLayerFact.blockers.includes('layer_contains_nonstatic_object'));

const STATIC_AGGREGATE_WRITE_GAME = STATIC_OBJECT_GAME.replace(
    '[ > PlayerObject ] -> [ > PlayerObject ]',
    '[ Solid ] -> []'
);
const staticAggregateWrite = analyzeSource(STATIC_AGGREGATE_WRITE_GAME, { sourcePath: 'static_aggregate_write.txt' });
const aggregateWriteWall = staticAggregateWrite.ps_tagged.objects.find(object => object.name === 'Wall');
const aggregateWriteWallFact = staticAggregateWrite.facts.count_layer_invariants.find(item => item.id === 'object_Wall_static');
const aggregateWriteWallCount = staticAggregateWrite.facts.count_layer_invariants.find(item => item.id === 'object_Wall_count_preserved');
assert.strictEqual(aggregateWriteWall.tags.static, false, 'aggregate deletion mentioning wall should reject wall static');
assertQuantity(aggregateWriteWall.tags, { never_increases: true, never_decreases: false }, 'aggregate deletion mentioning wall should reject wall count preservation');
assert.ok(aggregateWriteWallFact.blockers.includes('object_written_by_solver_active_rule'));
assert.ok(aggregateWriteWallCount.blockers.includes('object_written_by_solver_active_rule'));

const STATIC_AND_AGGREGATE_WRITE_GAME = STATIC_OBJECT_GAME
    .replace('Solid = Wall or Crate', 'Solid = Wall or Crate\nPair = Wall and Mark')
    .replace('[ > PlayerObject ] -> [ > PlayerObject ]', '[ Pair ] -> []');
const staticAndAggregateWrite = analyzeSource(STATIC_AND_AGGREGATE_WRITE_GAME, { sourcePath: 'static_and_aggregate_write.txt' });
const andAggregateWriteWall = staticAndAggregateWrite.ps_tagged.objects.find(object => object.name === 'Wall');
const andAggregateWriteWallFact = staticAndAggregateWrite.facts.count_layer_invariants.find(item => item.id === 'object_Wall_static');
const andAggregateWriteWallCount = staticAndAggregateWrite.facts.count_layer_invariants.find(item => item.id === 'object_Wall_count_preserved');
assert.strictEqual(andAggregateWriteWall.tags.static, false, 'and-aggregate deletion mentioning wall should reject wall static');
assertQuantity(andAggregateWriteWall.tags, { never_increases: true, never_decreases: false }, 'and-aggregate deletion mentioning wall should reject wall count preservation');
assert.ok(andAggregateWriteWallFact.blockers.includes('object_written_by_solver_active_rule'));
assert.ok(andAggregateWriteWallCount.blockers.includes('object_written_by_solver_active_rule'));

const STATIC_AGGREGATE_MOVEMENT_GAME = STATIC_OBJECT_GAME.replace(
    '[ > PlayerObject ] -> [ > PlayerObject ]',
    '[ Solid ] -> [ right Solid ]'
);
const staticAggregateMovement = analyzeSource(STATIC_AGGREGATE_MOVEMENT_GAME, { sourcePath: 'static_aggregate_movement.txt' });
const aggregateMovementWall = staticAggregateMovement.ps_tagged.objects.find(object => object.name === 'Wall');
const aggregateMovementWallFact = staticAggregateMovement.facts.count_layer_invariants.find(item => item.id === 'object_Wall_static');
assertQuantity(aggregateMovementWall.tags, { never_increases: true, never_decreases: true }, 'aggregate movement preserves wall count');
assert.strictEqual(aggregateMovementWall.tags.static, false, 'aggregate movement mentioning wall should reject wall static');
assert.ok(aggregateMovementWallFact.blockers.includes('object_may_receive_movement'));

const STATIC_AND_AGGREGATE_MOVEMENT_GAME = STATIC_OBJECT_GAME
    .replace('Solid = Wall or Crate', 'Solid = Wall or Crate\nPair = Wall and Mark')
    .replace('[ > PlayerObject ] -> [ > PlayerObject ]', '[ Pair ] -> [ right Pair ]');
const staticAndAggregateMovement = analyzeSource(STATIC_AND_AGGREGATE_MOVEMENT_GAME, { sourcePath: 'static_and_aggregate_movement.txt' });
const andAggregateMovementWall = staticAndAggregateMovement.ps_tagged.objects.find(object => object.name === 'Wall');
const andAggregateMovementWallFact = staticAndAggregateMovement.facts.count_layer_invariants.find(item => item.id === 'object_Wall_static');
assertQuantity(andAggregateMovementWall.tags, { never_increases: true, never_decreases: true }, 'and-aggregate movement preserves wall count');
assert.strictEqual(andAggregateMovementWall.tags.static, false, 'and-aggregate movement mentioning wall should reject wall static');
assert.ok(andAggregateMovementWallFact.blockers.includes('object_may_receive_movement'));

const STATIC_PROPERTY_ABSENT_OVERWRITE_GAME = STATIC_OBJECT_GAME.replace(
    '[ > PlayerObject ] -> [ > PlayerObject ]',
    '[ Solid ] -> [ Solid no Wall ]'
);
const staticPropertyAbsentOverwrite = analyzeSource(STATIC_PROPERTY_ABSENT_OVERWRITE_GAME, { sourcePath: 'static_property_absent_overwrite.txt' });
const propertyAbsentOverwriteWall = staticPropertyAbsentOverwrite.ps_tagged.objects.find(object => object.name === 'Wall');
const propertyAbsentOverwriteWallCount = staticPropertyAbsentOverwrite.facts.count_layer_invariants.find(item => item.id === 'object_Wall_count_preserved');
assertQuantity(propertyAbsentOverwriteWall.tags, { never_increases: true, never_decreases: false }, 'explicit RHS absence should reject count preservation even when a property is also present');
assert.ok(propertyAbsentOverwriteWallCount.blockers.includes('object_written_by_solver_active_rule'));

const STATIC_PROPERTY_TO_OBJECT_GAME = STATIC_OBJECT_GAME.replace(
    '[ > PlayerObject ] -> [ > PlayerObject ]',
    '[ Solid ] -> [ Crate ]'
);
const staticPropertyToObject = analyzeSource(STATIC_PROPERTY_TO_OBJECT_GAME, { sourcePath: 'static_property_to_object.txt' });
const propertyToObjectWall = staticPropertyToObject.ps_tagged.objects.find(object => object.name === 'Wall');
const propertyToObjectCrate = staticPropertyToObject.ps_tagged.objects.find(object => object.name === 'Crate');
assertQuantity(propertyToObjectWall.tags, { never_increases: true, never_decreases: false }, 'property-to-object rewrite can destroy individual property members');
assertQuantity(propertyToObjectCrate.tags, { never_increases: false, never_decreases: true }, 'property-to-object rewrite can create the selected concrete object');

const PROPERTY_BINDING_SPAWN_GAME = `
title Property Binding Spawn
========
OBJECTS
========
Background
black
Player
white
Target
yellow
${'======='}
LEGEND
${'======='}
. = Background
P = Player
T = Target
PlayerOrTarget = Player or Target
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
Background
Player
Target
=====
RULES
=====
[ Target ] -> [ up Target ]
right [ vertical PlayerOrTarget | vertical Player ] -> [ vertical PlayerOrTarget | vertical PlayerOrTarget ]
=============
WINCONDITIONS
=============
Some Player
======
LEVELS
======
TP
`;
const propertyBindingSpawn = analyzeSource(PROPERTY_BINDING_SPAWN_GAME, { sourcePath: 'property_binding_spawn.txt' });
const propertyBindingSpawnTarget = propertyBindingSpawn.ps_tagged.objects.find(object => object.name === 'Target');
const propertyBindingSpawnTargetCount = propertyBindingSpawn.facts.count_layer_invariants.find(item => item.id === 'object_Target_count_preserved');
assert.strictEqual(propertyBindingSpawnTargetCount.status, 'rejected', 'ambiguous property RHS writes can create individual property members');
assert.strictEqual(propertyBindingSpawnTarget.tags.may_be_created, true, 'ambiguous property RHS writes should mark possible creations');
assert.strictEqual(propertyBindingSpawnTarget.tags.quantity.never_increases, false, 'ambiguous property RHS writes should reject never-increases claims');

const ABSENT_GUARD_ADJACENT_MOVE_GAME = STATIC_OBJECT_GAME
    .replace('Solid = Wall or Crate', 'Solid = Wall or Crate\nObstacle = PlayerObject or Wall or Crate')
    .replace('[ > PlayerObject ] -> [ > PlayerObject ]', '[ > Crate | no Obstacle ] -> [ | > Crate ]');
const absentGuardAdjacentMove = analyzeSource(ABSENT_GUARD_ADJACENT_MOVE_GAME, { sourcePath: 'absent_guard_adjacent_move.txt' });
for (const objectName of ['PlayerObject', 'Wall', 'Crate']) {
    const countFact = absentGuardAdjacentMove.facts.count_layer_invariants.find(item =>
        item.id === `object_${objectName}_count_preserved`
    );
    assert.strictEqual(
        countFact.status,
        'proved',
        `${objectName} count should be preserved by adjacent movement guarded with absence`
    );
}

const TRANSIENT_GAME = `
title Transient
========
OBJECTS
========
Background
black
Player
white
Mark
red
${'======='}
LEGEND
${'======='}
. = Background
P = Player
M = Mark
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
Background
Player
Mark
=====
RULES
=====
[ Player ] -> [ Player Mark ]
late [ Mark ] -> [ no Mark ]
=============
WINCONDITIONS
=============
Some Player
======
LEVELS
======
P
`;

const transient = analyzeSource(TRANSIENT_GAME, { sourcePath: 'transient.txt' });
const markTransient = transient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(markTransient.status, 'proved');
assert.strictEqual(markTransient.tags.single_turn_only, true);

const EMPTY_CLEAR_TRANSIENT_GAME = TRANSIENT_GAME.replace('late [ Mark ] -> [ no Mark ]', 'late [ Mark ] -> []');
const emptyClearTransient = analyzeSource(EMPTY_CLEAR_TRANSIENT_GAME, { sourcePath: 'empty_clear_transient.txt' });
const emptyClearMark = emptyClearTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(emptyClearMark.status, 'proved', 'empty RHS cleanup should count as an end-turn clear');

const MULTICELL_CLEAR_TRANSIENT_GAME = TRANSIENT_GAME.replace('late [ Mark ] -> [ no Mark ]', 'late [ | Mark | ] -> [ | | ]');
const multicellClearTransient = analyzeSource(MULTICELL_CLEAR_TRANSIENT_GAME, { sourcePath: 'multicell_clear_transient.txt' });
const multicellClearMark = multicellClearTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(multicellClearMark.status, 'rejected', 'multi-cell cleanup rules are context-dependent, not unconditional end-turn clears');
assert.ok(multicellClearMark.blockers.includes('no_late_cleanup_clear'));

const COMMAND_ONLY_CLEAR_TRANSIENT_GAME = TRANSIENT_GAME.replace('late [ Mark ] -> [ no Mark ]', 'late [ Mark ] -> again');
const commandOnlyClearTransient = analyzeSource(COMMAND_ONLY_CLEAR_TRANSIENT_GAME, { sourcePath: 'command_only_clear_transient.txt' });
const commandOnlyClearMark = commandOnlyClearTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(commandOnlyClearMark.status, 'rejected', 'command-only rules preserve matched cells and should not count as cleanup');
assert.ok(commandOnlyClearMark.blockers.includes('no_late_cleanup_clear'));

const RANDOM_CLEAR_TRANSIENT_GAME = TRANSIENT_GAME.replace('late [ Mark ] -> [ no Mark ]', 'late random [ Mark ] -> [ no Mark ]');
const randomClearTransient = analyzeSource(RANDOM_CLEAR_TRANSIENT_GAME, { sourcePath: 'random_clear_transient.txt' });
const randomClearMark = randomClearTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(randomClearMark.status, 'rejected', 'random late rules are not guaranteed cleanup');
assert.ok(randomClearMark.blockers.includes('no_late_cleanup_clear'));

const PROPERTY_RECREATE_TRANSIENT_GAME = `
title Property Recreate Transient
${'========'}
OBJECTS
${'========'}
Background
black
Player
white
Mark
red
Other
blue
${'======='}
LEGEND
${'======='}
. = Background
P = Player
Token = Mark or Other
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
Background
Player
Mark
Other
=====
RULES
=====
[ Player ] -> [ Player Mark Other ]
late [ Mark ] -> [ no Mark ]
late [ Token ] -> [ Mark ]
=============
WINCONDITIONS
=============
Some Player
======
LEVELS
======
P
`;
const propertyRecreateTransient = analyzeSource(PROPERTY_RECREATE_TRANSIENT_GAME, { sourcePath: 'property_recreate_transient.txt' });
const propertyRecreateMark = propertyRecreateTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(propertyRecreateMark.status, 'rejected', 'property LHS rules can recreate a concrete member from a sibling after cleanup');
assert.ok(propertyRecreateMark.blockers.includes('creator_not_followed_by_late_cleanup'));

const PRESENT_TRANSIENT_GAME = TRANSIENT_GAME.replace('P\n', 'PM\n');
const presentTransient = analyzeSource(PRESENT_TRANSIENT_GAME, { sourcePath: 'present_transient.txt' });
const presentMark = presentTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(presentMark.status, 'rejected', 'initially present objects should not be proved end-turn transient');
assert.ok(presentMark.blockers.includes('present_in_some_initial_levels'));

const WINCONDITION_TRANSIENT_GAME = TRANSIENT_GAME.replace('Some Player', 'Some Mark');
const winconditionTransient = analyzeSource(WINCONDITION_TRANSIENT_GAME, { sourcePath: 'wincondition_transient.txt' });
const winconditionMark = winconditionTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(winconditionMark.status, 'rejected', 'win-condition objects should not be proved end-turn transient');
assert.ok(winconditionMark.blockers.includes('appears_in_wincondition'));

const NO_CLEANUP_TRANSIENT_GAME = TRANSIENT_GAME.replace('late [ Mark ] -> [ no Mark ]\n', '');
const noCleanupTransient = analyzeSource(NO_CLEANUP_TRANSIENT_GAME, { sourcePath: 'no_cleanup_transient.txt' });
const noCleanupMark = noCleanupTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(noCleanupMark.status, 'rejected');
assert.ok(noCleanupMark.blockers.includes('no_late_cleanup_clear'));

const NO_CREATOR_TRANSIENT_GAME = TRANSIENT_GAME.replace('[ Player ] -> [ Player Mark ]\n', '');
const noCreatorTransient = analyzeSource(NO_CREATOR_TRANSIENT_GAME, { sourcePath: 'no_creator_transient.txt' });
const noCreatorMark = noCreatorTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(noCreatorMark.status, 'rejected');
assert.ok(noCreatorMark.blockers.includes('not_created_before_end_cleanup'));

const CREATOR_AFTER_CLEANUP_TRANSIENT_GAME = TRANSIENT_GAME
    .replace('[ Player ] -> [ Player Mark ]\n', '')
    .replace('late [ Mark ] -> [ no Mark ]', 'late [ Mark ] -> [ no Mark ]\nlate [ Player ] -> [ Player Mark ]');
const creatorAfterCleanupTransient = analyzeSource(CREATOR_AFTER_CLEANUP_TRANSIENT_GAME, { sourcePath: 'creator_after_cleanup_transient.txt' });
const creatorAfterCleanupMark = creatorAfterCleanupTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(creatorAfterCleanupMark.status, 'rejected', 'late creators after cleanup should not prove end-turn transience');
assert.ok(creatorAfterCleanupMark.blockers.includes('creator_not_followed_by_late_cleanup'));

const AGAIN_PRESERVE_TRANSIENT_GAME = TRANSIENT_GAME.replace(
    '[ Player ] -> [ Player Mark ]',
    '[ Player no Mark ] -> [ Player Mark ]\n[ Player Mark ] -> [ Player Mark ] again'
);
const againPreserveTransient = analyzeSource(AGAIN_PRESERVE_TRANSIENT_GAME, { sourcePath: 'again_preserve_transient.txt' });
const againPreserveMark = againPreserveTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(againPreserveMark.status, 'proved', 'rules that only preserve a transient object should not count as creators');

const AGAIN_TAINT_GAME = TRANSIENT_GAME.replace('[ Player ] -> [ Player Mark ]', '[ Player ] -> [ Player Mark ] again');
const againTaint = analyzeSource(AGAIN_TAINT_GAME, { sourcePath: 'again_taint.txt' });
const againMark = againTaint.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(againMark.status, 'rejected');
assert.ok(againMark.blockers.includes('has_again_taint'));

const SIBLING_AGAIN_TAINT_GAME = TRANSIENT_GAME.replace(
    '[ Player ] -> [ Player Mark ]',
    '[ Player no Mark ] -> [ Player Mark ]\n+ [ Player Mark ] -> [ Player Mark ] again'
);
const siblingAgainTaint = analyzeSource(SIBLING_AGAIN_TAINT_GAME, { sourcePath: 'sibling_again_taint.txt' });
const siblingAgainMark = siblingAgainTaint.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(siblingAgainMark.status, 'rejected', 'same-group again should taint transient creators');
assert.ok(siblingAgainMark.blockers.includes('has_again_taint'));

const RIGID_TRANSIENT_GAME = TRANSIENT_GAME.replace('[ Player ] -> [ Player Mark ]', 'rigid [ Player ] -> [ Player Mark ]');
const rigidTransient = analyzeSource(RIGID_TRANSIENT_GAME, { sourcePath: 'rigid_transient.txt' });
const rigidMark = rigidTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(rigidMark.status, 'rejected', 'rigid transient creators should not produce proved transient facts');
assert.ok(rigidMark.blockers.includes('rigid_rule'));

const LATE_CHAIN_TRANSIENT_GAME = `
title Late Chain Transient
========
OBJECTS
========
Background
black
Player
white
Door
red
Mark
pink
${'======='}
LEGEND
${'======='}
. = Background
P = Player
D = Door
M = Mark
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
Background
Player
Door, Mark
=====
RULES
=====
late [ Door ] -> [ Mark ]
late [ Mark ] -> [ Door ]
=============
WINCONDITIONS
=============
Some Player
======
LEVELS
======
PD
`;
const lateChainTransient = analyzeSource(LATE_CHAIN_TRANSIENT_GAME, { sourcePath: 'late_chain_transient.txt' });
const lateChainMark = lateChainTransient.facts.transient_boundary.find(item => item.id === 'object_Mark_end_turn_transient');
assert.strictEqual(lateChainMark.status, 'proved', 'late-created objects cleared by a later late rule should be end-turn transient');

const noTagged = analyzeSource(SIMPLE_GAME, { sourcePath: 'simple.txt', includePsTagged: false });
assert.strictEqual(noTagged.ps_tagged, undefined, 'includePsTagged=false should remove ps_tagged');

const onlyMerge = analyzeSource(SIMPLE_GAME, { sourcePath: 'simple.txt', familyFilter: 'mergeability' });
assert.deepStrictEqual(Object.keys(onlyMerge.facts), ['mergeability'], 'familyFilter should keep one family');

const TOO_MANY_ERRORS_GAME = SIMPLE_GAME.replace('P.G\n...', Array.from({ length: 110 }, () => 'Z').join('\n'));
const tooManyErrors = analyzeSource(TOO_MANY_ERRORS_GAME, { sourcePath: 'too_many_errors.txt' });
assert.strictEqual(tooManyErrors.status, 'compile_error');
assert.ok(tooManyErrors.errors.length > 1, 'too many errors should preserve partial diagnostics');

// The semantic compile stops before rulesToMask, so it accepts some games the
// real engine rejects (here: a rule writing two same-layer objects into one
// cell). analyzeSource must run the full-engine validation gate and report
// these as compile_error instead of analyzing them. See
// STATIC_ANALYSIS_SOUNDNESS.md.
const ENGINE_INVALID_OVERLAP_GAME = SIMPLE_GAME.replace('[ > Hero ] -> [ > Hero ]', '[ > Hero ] -> [ Hero Goal ]');
const engineInvalidOverlap = analyzeSource(ENGINE_INVALID_OVERLAP_GAME, { sourcePath: 'engine_invalid_overlap.txt' });
assert.strictEqual(
    engineInvalidOverlap.status,
    'compile_error',
    'a same-cell overlap rule the engine rejects must not be analyzed'
);
assert.ok(
    engineInvalidOverlap.errors.some(error => /can't overlap/i.test(stripHTMLTags(error))),
    'compile_error should surface the engine overlap diagnostic'
);
assert.strictEqual(engineInvalidOverlap.ps_tagged, null, 'rejected game should expose no ps_tagged');
assert.deepStrictEqual(
    engineInvalidOverlap.summary,
    { proved: 0, candidate: 0, rejected: 0 },
    'rejected game should derive no facts'
);

// The gate is scoped to passes that shape the analyzer's rule/object/win-
// condition model; loadFile's presentation/audio/metadata tail (formatHomePage,
// generateSoundData, generateLoopPoints, twiddleMetaData) is intentionally NOT
// run. A game whose ONLY compile error comes from that tail is still PLAYED by
// the real engine (errorCount stays within MAX_ERRORS, state is non-null), so
// analyzeSource must analyze it rather than reject it. See
// STATIC_ANALYSIS_SOUNDNESS.md.
const BAD_TEXT_COLOR_GAME = SIMPLE_GAME.replace(
    'title Static Analysis Simple',
    'title Static Analysis Simple\ntext_color notacolorzzz'
);
const badTextColor = analyzeSource(BAD_TEXT_COLOR_GAME, { sourcePath: 'bad_text_color.txt' });
assert.strictEqual(
    badTextColor.status,
    'ok',
    'a presentation-only error (bad text_color) the engine still plays must be analyzed, not rejected'
);
assert.ok(badTextColor.ps_tagged !== null, 'presentation-only-error game should still expose ps_tagged');

const UNMATCHED_LOOP_GAME = SIMPLE_GAME.replace(
    '[ > Hero ] -> [ > Hero ]',
    'startloop\n[ > Hero ] -> [ > Hero ]'
);
const unmatchedLoop = analyzeSource(UNMATCHED_LOOP_GAME, { sourcePath: 'unmatched_loop.txt' });
assert.strictEqual(
    unmatchedLoop.status,
    'ok',
    'an unmatched loop bracket (loop-pass only) the engine still plays must be analyzed, not rejected'
);

function assertProvedFactsHaveProof(reportToCheck) {
    for (const familyFacts of Object.values(reportToCheck.facts)) {
        for (const item of familyFacts) {
            if (item.status === 'proved') {
                assert.ok(Array.isArray(item.proof) && item.proof.length > 0, `${item.id} should have proof`);
                assert.ok(Array.isArray(item.evidence), `${item.id} should have evidence array`);
            }
        }
    }
}

assertProvedFactsHaveProof(report);
assertProvedFactsHaveProof(mergeable);
assertProvedFactsHaveProof(transient);

let puzzleScriptRuntimeLoaded = false;

function ensurePuzzleScriptRuntime() {
    if (!puzzleScriptRuntimeLoaded) {
        loadPuzzleScript({ messageSink: [] });
        puzzleScriptRuntimeLoaded = true;
    }
}

function engineObjectName(displayName) {
    const target = displayName.toLowerCase();
    const match = Object.keys(state.objects).find(name =>
        name === target || (state.original_case_names && state.original_case_names[name] === displayName)
    );
    assert.ok(match, `runtime object should exist: ${displayName}`);
    return match;
}

function objectOccupancySnapshot(displayName) {
    const object = state.objects[engineObjectName(displayName)];
    const cells = [];
    for (let index = 0; index < level.n_tiles; index++) {
        cells.push(level.getCell(index).get(object.id) ? 1 : 0);
    }
    return cells;
}

function drainAgainRuntime() {
    while (againing) {
        againing = false;
        processInput(-1);
    }
}

function compileRuntimeSource(source, options = {}) {
    const levelIndex = options.levelIndex || 0;
    const seed = options.seed || 'static-analysis-runtime';
    ensurePuzzleScriptRuntime();
    if (typeof resetParserErrorState === 'function') {
        resetParserErrorState();
    }
    compile(['loadLevel', levelIndex], `${source}\n`, seed);
    assert.strictEqual(errorCount, 0, errorStrings.map(stripHTMLTags).join('\n'));
    drainAgainRuntime();
}

function withRuntimeSource(source, callback, options = {}) {
    ensurePuzzleScriptRuntime();
    const previousUnitTesting = unitTesting;
    const previousLazyFunctionGeneration = lazyFunctionGeneration;
    unitTesting = false;
    lazyFunctionGeneration = false;
    try {
        compileRuntimeSource(source, options);
        return callback();
    } finally {
        unitTesting = previousUnitTesting;
        lazyFunctionGeneration = previousLazyFunctionGeneration;
    }
}

function inputForToken(token) {
    const inputByToken = { up: 0, left: 1, down: 2, right: 3, action: 4 };
    assert.ok(Object.prototype.hasOwnProperty.call(inputByToken, token), `known input token: ${token}`);
    return inputByToken[token];
}

function inputsForTokens(tokens) {
    return tokens.map(inputForToken);
}

function addNoActionMetadata(source) {
    if (/^noaction$/im.test(source)) return source;
    if (/^title\b/im.test(source)) {
        return source.replace(/^(title[^\n]*\n)/im, '$1noaction\n');
    }
    return `noaction\n${source}`;
}

function processRuntimeInputs(inputs, afterTurn) {
    inputs.forEach((input, index) => {
        if (afterTurn) afterTurn(index, 'before');
        processInput(input);
        drainAgainRuntime();
        if (afterTurn) afterTurn(index, 'after');
    });
}

function runtimeObjectId(displayName) {
    return state.objects[engineObjectName(displayName)].id;
}

function runtimeObjectCount(displayName) {
    return objectOccupancySnapshot(displayName).reduce((sum, present) => sum + present, 0);
}

function levelSolverStateSnapshot() {
    return {
        objects: Array.from(level.objects),
        movements: Array.from(level.movements),
        rigidGroupIndexMask: Array.from(level.rigidGroupIndexMask || []),
        rigidMovementAppliedMask: Array.from(level.rigidMovementAppliedMask || []),
    };
}

function runtimeStateAfterInputs(source, inputs, options = {}) {
    return withRuntimeSource(source, () => {
        processRuntimeInputs(inputs);
        return levelSolverStateSnapshot();
    }, { levelIndex: options.levelIndex || 0 });
}

function runtimeSuccessorAfterInputs(source, inputs, probeInput, options = {}) {
    return withRuntimeSource(source, () => {
        processRuntimeInputs(inputs);
        processInput(probeInput);
        drainAgainRuntime();
        return levelSolverStateSnapshot();
    }, { levelIndex: options.levelIndex || 0 });
}

function solverSnapshotsEqual(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
}

function splitPlusContinuationRules(source) {
    return source.replace(/^(\s*)\+\s+/gm, '$1');
}

function rewriteRuntimeObjects(objects, turnIndex) {
    const ids = objects.map(runtimeObjectId);
    for (let cellIndex = 0; cellIndex < level.n_tiles; cellIndex++) {
        const cell = level.getCell(cellIndex);
        const hasGroupObject = ids.some(id => cell.get(id));
        if (!hasGroupObject) continue;
        for (const id of ids) {
            cell.ibitclear(id);
        }
        cell.ibitset(ids[(cellIndex + turnIndex) % ids.length]);
        level.setCell(cellIndex, cell);
    }
    state.calculateRowColMasks(level);
}

function layerOccupancySnapshot(layerId) {
    const objectNames = Array.from(state.collisionLayers[layerId] || []);
    const snapshots = [];
    for (let cellIndex = 0; cellIndex < level.n_tiles; cellIndex++) {
        const cell = level.getCell(cellIndex);
        snapshots.push(objectNames
            .filter(objectName => cell.get(state.objects[objectName].id))
            .sort()
            .join('|'));
    }
    return snapshots;
}

function assertConstantQuantityPreservedAfterReplay(source, inputs, options = {}) {
    const analysis = analyzeSource(source, { sourcePath: options.sourcePath || 'quantity_runtime.txt' });
    const transientObjects = new Set(analysis.facts.transient_boundary
        .filter(item => item.status === 'proved')
        .map(item => item.subjects.objects[0]));
    const constantQuantityObjects = analysis.ps_tagged.objects
        .filter(object =>
            object.tags.quantity
            && object.tags.quantity.never_increases
            && object.tags.quantity.never_decreases
            && !transientObjects.has(object.name)
        )
        .map(object => object.name);
    assert.ok(constantQuantityObjects.length > 0, 'runtime fixture should prove constant-quantity objects');
    for (const objectName of options.expectedObjects || []) {
        assert.ok(
            constantQuantityObjects.includes(objectName),
            `${objectName} should be included in the constant-quantity replay set`
        );
    }

    withRuntimeSource(source, () => {
        const before = new Map(constantQuantityObjects.map(objectName => [
            objectName,
            runtimeObjectCount(objectName),
        ]));
        const assertCountsUnchanged = label => {
            for (const objectName of constantQuantityObjects) {
                assert.strictEqual(
                    runtimeObjectCount(objectName),
                    before.get(objectName),
                    `${objectName} count should not change at ${label}`
                );
            }
        };
        assertCountsUnchanged('initial boundary');
        processRuntimeInputs(inputs, (turnIndex, boundary) => {
            assertCountsUnchanged(`turn ${turnIndex} ${boundary}`);
        });
        if (options.expectWinning) {
            assert.strictEqual(winning, true, 'known replay should solve while constant quantities hold');
        }
    }, { levelIndex: options.levelIndex || 0 });
}

function assertActionUnnecessaryAfterReplay(source, inputs, options = {}) {
    const analysis = analyzeSource(source, { sourcePath: options.sourcePath || 'action_unnecessary_runtime.txt' });
    const actionUnnecessary = analysis.facts.movement_action.find(item => item.id === 'action_unnecessary');
    assert.ok(actionUnnecessary, 'runtime fixture should emit action_unnecessary fact');
    assert.strictEqual(actionUnnecessary.status, 'candidate', 'runtime fixture should identify a candidate for replay checks');

    const levelIndex = options.levelIndex || 0;
    const assertActionIsRedundant = (label, prefixInputs) => {
        const before = runtimeStateAfterInputs(source, prefixInputs, { levelIndex });
        const actionAfter = runtimeSuccessorAfterInputs(source, prefixInputs, inputForToken('action'), { levelIndex });
        if (solverSnapshotsEqual(actionAfter, before)) return;
        for (const directionInput of inputsForTokens(['up', 'left', 'down', 'right'])) {
            const directionAfter = runtimeSuccessorAfterInputs(source, prefixInputs, directionInput, { levelIndex });
            if (solverSnapshotsEqual(actionAfter, directionAfter)) return;
        }
        assert.fail(`action should match no input or a normal direction input at ${label}`);
    };

    assertActionIsRedundant('initial boundary', []);
    inputs.forEach((_input, turnIndex) => {
        assertActionIsRedundant(`turn ${turnIndex} after`, inputs.slice(0, turnIndex + 1));
    });
    if (options.expectWinning) {
        withRuntimeSource(source, () => {
            processRuntimeInputs(inputs);
            assert.strictEqual(winning, true, 'known replay should solve while action is redundant');
        }, { levelIndex });
    }

    withRuntimeSource(addNoActionMetadata(source), () => {
        processRuntimeInputs(inputs);
        if (options.expectWinning) {
            assert.strictEqual(winning, true, 'known replay should solve with injected noaction metadata');
        }
    }, { levelIndex });
}

function replayRuntimeSnapshot(source, inputs, options = {}) {
    let snapshot;
    withRuntimeSource(source, () => {
        processRuntimeInputs(inputs);
        snapshot = {
            winning,
            solver_state: levelSolverStateSnapshot(),
        };
    }, { levelIndex: options.levelIndex || 0 });
    return snapshot;
}

function assertStaticObjectsUnchangedAfterReplay(source, inputs) {
    const analysis = analyzeSource(source, { sourcePath: 'static_runtime.txt' });
    const staticObjects = analysis.ps_tagged.objects
        .filter(object => object.tags.static)
        .map(object => object.name);
    assert.ok(staticObjects.includes('Wall'), 'runtime fixture should prove Wall static');

    ensurePuzzleScriptRuntime();
    const previousUnitTesting = unitTesting;
    const previousLazyFunctionGeneration = lazyFunctionGeneration;
    unitTesting = false;
    lazyFunctionGeneration = false;
    try {
        compile(['loadLevel', 0], `${source}\n`, 'static-object-runtime');
        drainAgainRuntime();
        const before = new Map(staticObjects.map(objectName => [objectName, objectOccupancySnapshot(objectName)]));
        for (const input of inputs) {
            processInput(input);
            drainAgainRuntime();
        }
        assert.strictEqual(winning, true, 'known replay should solve the fixture');
        for (const objectName of staticObjects) {
            assert.deepStrictEqual(
                objectOccupancySnapshot(objectName),
                before.get(objectName),
                `${objectName} occupancy should not change during known replay`
            );
        }
    } finally {
        unitTesting = previousUnitTesting;
        lazyFunctionGeneration = previousLazyFunctionGeneration;
    }
}

function assertMergeabilitySwapsPreserveReplay() {
    const source = `
title Mergeability Runtime
========
OBJECTS
========
background
black
player
white
bodyh
red
bodyv
blue
goal
green
${'======='}
LEGEND
${'======='}
. = background
P = player
h = bodyh
v = bodyv
G = goal
body = bodyh or bodyv
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
background
goal
player
bodyh, bodyv
=====
RULES
=====
[ > player | body ] -> [ > player | > body ]
=============
WINCONDITIONS
=============
all goal on body
======
LEVELS
======
P.hG
`;
    const analysis = analyzeSource(source, { sourcePath: 'mergeability_runtime.txt' });
    const mergeFact = analysis.facts.mergeability.find(item => item.subjects.objects.join(',') === 'bodyh,bodyv');
    assert.ok(mergeFact, 'runtime merge fixture should emit bodyh/bodyv merge fact');
    assert.strictEqual(mergeFact.status, 'candidate');

    withRuntimeSource(source, () => {
        processRuntimeInputs([3, 3], turnIndex => {
            rewriteRuntimeObjects(['bodyh', 'bodyv'], turnIndex);
        });
        assert.strictEqual(winning, true, 'known solution should survive deterministic merge-family rewrites');
        assert.strictEqual(runtimeObjectCount('bodyh') + runtimeObjectCount('bodyv'), 1);
    });
}

function assertTransientObjectsAbsentAfterReplay() {
    const source = `
title Transient Runtime
========
OBJECTS
========
background
black
player
white
spark
yellow
${'======='}
LEGEND
${'======='}
. = background
P = player
S = spark
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
background
spark
player
=====
RULES
=====
[ > player ] -> [ > player spark ]
late [ spark ] -> []
=============
WINCONDITIONS
=============
======
LEVELS
======
P..
`;
    const analysis = analyzeSource(source, { sourcePath: 'transient_runtime.txt' });
    const sparkTransient = analysis.facts.transient_boundary.find(item => item.id === 'object_spark_end_turn_transient');
    assert.ok(sparkTransient, 'runtime transient fixture should emit spark transient fact');
    assert.strictEqual(sparkTransient.status, 'proved');

    withRuntimeSource(source, () => {
        assert.strictEqual(runtimeObjectCount('spark'), 0);
        processRuntimeInputs([3, 3], () => {
            assert.strictEqual(runtimeObjectCount('spark'), 0, 'transient object should be absent at turn boundaries');
        });
        assert.strictEqual(runtimeObjectCount('spark'), 0);
    });
}

function assertStaticLayersUnchangedAfterReplay(source, inputs) {
    const analysis = analyzeSource(source, { sourcePath: 'static_layer_runtime.txt' });
    const staticLayerIds = analysis.ps_tagged.collision_layers
        .filter(layer => layer.tags.static)
        .map(layer => layer.id);
    assert.ok(staticLayerIds.length > 0, 'runtime fixture should prove at least one layer static');
    assert.ok(!staticLayerIds.includes(1), 'moving player layer should not be proved static');

    withRuntimeSource(source, () => {
        const before = new Map(staticLayerIds.map(layerId => [layerId, layerOccupancySnapshot(layerId)]));
        processRuntimeInputs(inputs);
        for (const layerId of staticLayerIds) {
            assert.deepStrictEqual(
                layerOccupancySnapshot(layerId),
                before.get(layerId),
                `static layer ${layerId} occupancy should not change during known replay`
            );
        }
    });
}

function solverTestSource(fileName) {
    return fs.readFileSync(path.join(__dirname, 'solver_tests', fileName), 'utf8');
}

function assertLimerickMergeabilityReplay() {
    const source = solverTestSource('limerick.txt');
    const analysis = analyzeSource(source, { sourcePath: 'limerick.txt' });
    const bodyMerge = analysis.facts.mergeability.find(item =>
        item.subjects.objects.join(',') === 'PlayerBodyH,PlayerBodyV'
    );
    assert.ok(bodyMerge, 'limerick should expose the PlayerBodyH/PlayerBodyV mergeability fact');
    assert.strictEqual(bodyMerge.status, 'candidate');

    const solution = inputsForTokens([
        'right', 'right', 'right', 'right',
        'up', 'up',
        'right', 'right', 'right', 'right',
        'up', 'up',
        'right',
        'up', 'up',
        'right', 'right', 'right', 'right',
    ]);

    withRuntimeSource(source, () => {
        processRuntimeInputs(solution, turnIndex => {
            rewriteRuntimeObjects(['PlayerBodyH', 'PlayerBodyV'], turnIndex);
        });
        assert.strictEqual(winning, true, 'limerick level 1 solution should survive body variant rewrites');
    }, { levelIndex: 1 });
}

function assertAtlasTransientReplay() {
    const source = solverTestSource('atlas shrank.txt');
    const analysis = analyzeSource(source, { sourcePath: 'atlas shrank.txt' });
    const transientObjects = analysis.facts.transient_boundary
        .filter(item => item.status === 'proved')
        .map(item => item.subjects.objects[0]);
    assert.ok(transientObjects.includes('H_pickup'), 'atlas should prove H_pickup transient');
    assert.ok(transientObjects.includes('H_grav'), 'atlas should prove H_grav transient');
    assert.ok(transientObjects.includes('H_step'), 'atlas should prove H_step transient');
    assert.ok(transientObjects.includes('ShadowDoor'), 'atlas should prove ShadowDoor transient');
    assert.ok(transientObjects.includes('ShadowDoorO'), 'atlas should prove ShadowDoorO transient');

    const solution = inputsForTokens([
        'right', 'right', 'action', 'right', 'right', 'action',
        'right', 'right', 'action', 'right', 'action',
        'left', 'action', 'right', 'right', 'left',
        'action', 'right', 'action', 'right', 'right', 'right',
    ]);

    withRuntimeSource(source, () => {
        const assertTransientsAbsent = () => {
            for (const objectName of transientObjects) {
                assert.strictEqual(
                    runtimeObjectCount(objectName),
                    0,
                    `${objectName} should be absent at atlas turn boundaries`
                );
            }
        };
        assertTransientsAbsent();
        processRuntimeInputs(solution, assertTransientsAbsent);
        assertTransientsAbsent();
        assert.strictEqual(winning, true, 'atlas shrank level 4 solution should still solve');
    }, { levelIndex: 4 });
}

function assertOneMoveStaticReplay() {
    const source = solverTestSource('one_move.txt');
    const analysis = analyzeSource(source, { sourcePath: 'one_move.txt' });
    const backgroundLayer = analysis.ps_tagged.collision_layers.find(layer => layer.objects.includes('Background'));
    const targetLayer = analysis.ps_tagged.collision_layers.find(layer => layer.objects.includes('Target'));
    const playerLayer = analysis.ps_tagged.collision_layers.find(layer => layer.objects.includes('Player'));
    assert.strictEqual(backgroundLayer.tags.static, true, 'one_move background layer should be static');
    assert.strictEqual(targetLayer.tags.static, true, 'one_move target layer should be static');
    assert.strictEqual(playerLayer.tags.static, false, 'one_move player layer should not be static');
    assert.strictEqual(backgroundLayer.tags.inert, true, 'one_move background layer should be inert (no rules, not in win, not player)');
    assert.strictEqual(targetLayer.tags.inert, false, 'one_move target layer is in winconditions');
    assert.strictEqual(playerLayer.tags.inert, false, 'one_move player layer holds the player');

    withRuntimeSource(source, () => {
        const staticLayerIds = [backgroundLayer.id, targetLayer.id];
        const beforeLayers = new Map(staticLayerIds.map(layerId => [layerId, layerOccupancySnapshot(layerId)]));
        const beforeObjects = new Map(['Background', 'Target'].map(objectName => [
            objectName,
            objectOccupancySnapshot(objectName),
        ]));
        processRuntimeInputs(inputsForTokens(['right']));
        assert.strictEqual(winning, true, 'one_move known solution should solve');
        for (const layerId of staticLayerIds) {
            assert.deepStrictEqual(layerOccupancySnapshot(layerId), beforeLayers.get(layerId));
        }
        for (const objectName of ['Background', 'Target']) {
            assert.deepStrictEqual(objectOccupancySnapshot(objectName), beforeObjects.get(objectName));
        }
    });
}

function assertOneMoveConstantQuantityReplay() {
    assertConstantQuantityPreservedAfterReplay(
        solverTestSource('one_move.txt'),
        inputsForTokens(['right']),
        {
            sourcePath: 'one_move.txt',
            expectedObjects: ['Background', 'Target', 'Player'],
            expectWinning: true,
        }
    );
}

function assertCratesMoveConstantQuantityReplay() {
    assertConstantQuantityPreservedAfterReplay(
        solverTestSource('Crates move when you move.txt'),
        inputsForTokens(['up', 'up', 'up', 'left', 'down', 'right', 'right', 'down', 'down']),
        {
            sourcePath: 'Crates move when you move.txt',
            levelIndex: 1,
            expectedObjects: ['Background', 'Target', 'Player', 'Wall', 'Crate'],
            expectWinning: true,
        }
    );
}

function assertOneMoveActionUnnecessaryReplay() {
    assertActionUnnecessaryAfterReplay(
        solverTestSource('one_move.txt'),
        inputsForTokens(['right']),
        {
            sourcePath: 'one_move.txt',
            expectWinning: true,
        }
    );
}

function assertCastleClosetActionUnnecessaryRejected() {
    const analysis = analyzeSource(solverTestSource('castlecloset.txt'), { sourcePath: 'castlecloset.txt' });
    const actionUnnecessary = analysis.facts.movement_action.find(item => item.id === 'action_unnecessary');
    assert.strictEqual(analysis.ps_tagged.game.tags.has_action_rules, true, 'castlecloset should contain action rules');
    assert.strictEqual(actionUnnecessary.status, 'rejected', 'castlecloset direct-Player action win rule should not be action-unnecessary');
    assert.ok(actionUnnecessary.blockers.includes('semantic_command'));
}

function assertKnownActionUnnecessaryClassifications() {
    const expectedActionCandidates = [
        'Wand Spinner.txt',
    ];
    for (const fileName of expectedActionCandidates) {
        const analysis = analyzeSource(solverTestSource(fileName), { sourcePath: fileName });
        const actionUnnecessary = analysis.facts.movement_action.find(item => item.id === 'action_unnecessary');
        assert.strictEqual(actionUnnecessary.status, 'candidate', `${fileName} should be a candidate for action redundancy`);
    }

    const expectedStrictStaticRejected = [
        'dollyban.txt',
        'Yellow Box.txt',
        'gem soketeer.txt',
        'constellationz.txt',
        'hedgehog stimulator.txt',
        'Hole-Stuffer.txt',
        'Any hole is a goal.txt',
        'kreiseln.txt',
        'paint everything everywhere.txt',
        'Van-to-Mobile-Living-Space-Conversion Window.txt',
        'take heart lass.txt',
        'heroes_of_sokoban_2.txt',
    ];
    for (const fileName of expectedStrictStaticRejected) {
        const analysis = analyzeSource(solverTestSource(fileName), { sourcePath: fileName });
        const actionUnnecessary = analysis.facts.movement_action.find(item => item.id === 'action_unnecessary');
        assert.strictEqual(actionUnnecessary.status, 'rejected', `${fileName} should not pass strict static action_unnecessary`);
    }
}

function assertActionUnnecessaryDiagnosticsExposeHypotheses() {
    const takeHeart = analyzeSource(solverTestSource('take heart lass.txt'), {
        sourcePath: 'take heart lass.txt',
        familyFilter: 'movement_action',
    });
    const takeHeartNoop = takeHeart.facts.movement_action.find(item => item.id === 'action_unnecessary');
    const takeHeartDiagnostics = takeHeart.facts.movement_action.find(item => item.id === 'action_unnecessary_diagnostics');
    assert.strictEqual(takeHeartNoop.status, 'rejected', 'take heart lass uses ACTION as a wait/turn button');
    assert.ok(takeHeartDiagnostics, 'movement_action should include action_unnecessary diagnostics');
    assert.ok(takeHeartDiagnostics.value.hypotheses.includes('no_direct_action_reader'));
    assert.ok(takeHeartDiagnostics.value.hypotheses.includes('only_autonomous_object_mutation'));
    assert.ok(takeHeartDiagnostics.value.blocker_rules.some(rule => rule.changed_objects.includes('NewDespair')));

    const elephant = analyzeSource(solverTestSource('Put the logs in the water, elephant.txt'), {
        sourcePath: 'Put the logs in the water, elephant.txt',
        familyFilter: 'movement_action',
    });
    const elephantNoop = elephant.facts.movement_action.find(item => item.id === 'action_unnecessary');
    const elephantDiagnostics = elephant.facts.movement_action.find(item => item.id === 'action_unnecessary_diagnostics');
    assert.strictEqual(elephantNoop.status, 'rejected', 'elephant action rules should stay rejected');
    assert.ok(elephantDiagnostics.value.hypotheses.includes('direct_action_reader_requires_runtime_or_level_proof'));
    assert.ok(elephantDiagnostics.value.blocker_rules.some(rule => rule.reasons.includes('reads_action')));
}

function assertPushRulegroupFlowReplay() {
    const source = solverTestSource('push.txt');
    const analysis = analyzeSource(source, { sourcePath: 'push.txt' });
    const splitFlow = analysis.facts.rulegroup_flow.find(item => item.subjects.groups[0] === 'early_group_1');
    assert.ok(splitFlow, 'push should expose its group-flow analysis');
    assert.strictEqual(splitFlow.value.split_candidate, false, 'opposing pushes may overwrite a shared crate movement');
    assert.strictEqual(splitFlow.value.single_pass_safe, false);
    assert.deepStrictEqual(splitFlow.value.components.map(component => component.length), [4]);
    assert.ok(splitFlow.value.interaction_edges.some(edge => edge.reasons.includes('movement_write_conflict')));

    withRuntimeSource(source, () => {
        processRuntimeInputs(inputsForTokens(['up', 'up', 'right', 'up']));
        assert.strictEqual(winning, true, 'push level 1 solution should solve while rulegroup-flow facts are present');
    }, { levelIndex: 1 });
}

function assertOnePusherReplayDoesNotProveIndependence() {
    const source = `
title Splittable Rulegroup Runtime
========
OBJECTS
========
Background
black
Pusher
white
Pushable
orange
Goal
green
${'======='}
LEGEND
${'======='}
. = Background
P = Pusher
C = Pushable
G = Goal
Player = Pusher
${'======='}
SOUNDS
${'======='}
================
COLLISIONLAYERS
================
Background
Goal
Pusher
Pushable
=====
RULES
=====
down [ Pushable | up Pusher ] -> [ up Pushable | up Pusher ]
+ down [ down Pusher | Pushable ] -> [ down Pusher | down Pushable ]
+ right [ Pushable | left Pusher ] -> [ left Pushable | left Pusher ]
+ right [ right Pusher | Pushable ] -> [ right Pusher | right Pushable ]
=============
WINCONDITIONS
=============
All Pushable on Goal
======
LEVELS
======
PCG
`;
    const analysis = analyzeSource(source, { sourcePath: 'pusher_rulegroup_runtime.txt' });
    const splitFlow = analysis.facts.rulegroup_flow[0];
    assert.strictEqual(splitFlow.value.split_candidate, false, 'one successful replay is not a proof that opposing pushes are impossible');
    assert.strictEqual(splitFlow.value.single_pass_safe, false);

    const solution = inputsForTokens(['right']);
    const originalSnapshot = replayRuntimeSnapshot(source, solution);
    const splitSnapshot = replayRuntimeSnapshot(splitPlusContinuationRules(source), solution);
    assert.strictEqual(originalSnapshot.winning, true, 'original plus-group fixture should solve');
    assert.deepStrictEqual(splitSnapshot, originalSnapshot, 'split plus-group fixture should replay identically');
}

assertStaticObjectsUnchangedAfterReplay(
    STATIC_OBJECT_GAME
        .replace('[ > PlayerObject ] -> [ > PlayerObject ]', '[ action PlayerObject ] -> win')
        .replace('Some Player', 'No PlayerObject'),
    [4]
);

assertMergeabilitySwapsPreserveReplay();
assertTransientObjectsAbsentAfterReplay();
assertStaticLayersUnchangedAfterReplay(STATIC_OBJECT_GAME.replace('Some Player', ''), [3, 1, 3]);
assertLimerickMergeabilityReplay();
assertAtlasTransientReplay();
assertOneMoveStaticReplay();
assertOneMoveConstantQuantityReplay();
assertCratesMoveConstantQuantityReplay();
assertOneMoveActionUnnecessaryReplay();
assertCastleClosetActionUnnecessaryRejected();
assertKnownActionUnnecessaryClassifications();
assertActionUnnecessaryDiagnosticsExposeHypotheses();
assertPushRulegroupFlowReplay();
assertOnePusherReplayDoesNotProveIndependence();

function assertMatchInteractionCertificates() {
    const fixture = fs.readFileSync(path.join(__dirname,
        'static_analysis_testdata/rule_tags/match-interactions.txt'), 'utf8').replace(/\r\n/g, '\n');
    const sourceFor = (rules, board = 'aaa') => fixture
        .replace(/RULES\n[\s\S]*?\nWINCONDITIONS/, `RULES\n${rules}\n\nWINCONDITIONS`)
        .replace(/LEVELS\n[\s\S]*$/, `LEVELS\n${board}\n`);
    const interactionTags = rule => [
        rule.tags.may_invalidate_other_matches,
        rule.tags.may_enable_other_matches,
    ];

    // Property expansion, random selection, random RHS draws and rigid rules
    // do not make a one-cell replacement write a different cell. They still
    // retain all of their execution semantics; these are not one-pass tags.
    for (const rule of [
        '[ choice ] -> [ random choice ]',
        '[ alpha ] -> [ randomdir alpha ]',
        'random [ alpha ] -> [ beta ]',
        'rigid [ alpha ] -> [ right alpha ]',
        '[ alpha ] -> [ beta ] again',
    ]) {
        const analysis = analyzeSource(sourceFor(rule));
        assert.strictEqual(analysis.status, 'ok', `${rule}: ${analysis.errors}`);
        const rules = analysis.ps_tagged.rule_sections.flatMap(section =>
            section.groups.flatMap(group => group.rules));
        assert.ok(rules.length > 0, rule);
        for (const compiledRule of rules) {
            assert.deepStrictEqual(interactionTags(compiledRule), [false, false], rule);
        }
    }

    const reenable = analyzeSource(sourceFor('[ alpha ] -> [ beta ]\n+ [ beta ] -> [ alpha ]'));
    assert.strictEqual(reenable.status, 'ok');
    const group = reenable.ps_tagged.rule_sections[0].groups[0];
    assert.ok(group.rules.every(rule => interactionTags(rule).every(value => value === false)));
    assert.strictEqual(reenable.facts.rulegroup_flow[0].value.single_pass_safe, false,
        'independent match locations do not certify a rule group against reruns');

    // Exercise the real matcher/replacer directly, before movement resolution
    // or group repetition, so we observe precisely the scope of these flags.
    const checkFirstReplacement = (text, board, verify) => {
        const source = sourceFor(text, board);
        const analysis = analyzeSource(source);
        assert.strictEqual(analysis.status, 'ok', `${text}: ${analysis.errors}`);
        const tags = interactionTags(analysis.ps_tagged.rule_sections[0].groups[0].rules[0]);
        withRuntimeSource(source, () => {
            const rule = state.rules[0][0];
            assert.deepStrictEqual([
                rule.rulePlanMetadata.may_invalidate_other_matches,
                rule.rulePlanMetadata.may_enable_other_matches,
            ], tags, `${text}: lowered compiler and semantic analysis should agree`);
            assert.strictEqual(rule.skipOtherMatchRecheck, !tags[0],
                `${text}: compiler certificate should select the generated fast path`);
            ensureRuleProbeState(level);
            state.calculateRowColMasks(level);
            const before = Array.from(rule.findMatches(level)[0] || []);
            assert.ok(before.length > 0, `${text}: needs an initial match`);
            const delta = ({ 1: -1, 2: 1, 4: -level.height, 8: level.height })[rule.direction];
            rule.applyAt(level, [before[0]], false, delta);
            state.calculateRowColMasks(level);
            const after = Array.from(rule.findMatches(level)[0] || []);
            verify({ before, after, tags });
        });
    };
    for (const rule of [
        '[ alpha ] -> [ beta ]',
        '[ stationary alpha ] -> [ right alpha ]',
        '[ alpha ] -> [ random choice ]',
        '[ alpha ] -> [ randomdir alpha ]',
    ]) {
        checkFirstReplacement(rule, 'aaa', ({ before, after, tags }) => {
            assert.deepStrictEqual(tags, [false, false]);
            assert.strictEqual(before.length, 3);
            assert.deepStrictEqual(after.filter(cell => cell !== before[0]), before.slice(1),
                `${rule}: replacement must preserve matches at all other cells`);
        });
    }
    checkFirstReplacement('[ no alpha ] -> [ alpha ]', 'a..', ({ before, after, tags }) => {
        assert.deepStrictEqual(tags, [false, false]);
        assert.strictEqual(before.length, 2);
        assert.deepStrictEqual(after, before.slice(1), 'creation consumes only its own absence match');
    });
    checkFirstReplacement('right [ alpha | alpha ] -> [ beta | beta ]', 'aaa', ({ before, after, tags }) => {
        assert.deepStrictEqual(tags, [true, false]);
        assert.strictEqual(before.length, 2);
        assert.ok(!after.includes(before[1]), 'overlapping replacement invalidates the second match');
    });
    checkFirstReplacement('right [ alpha | no alpha ] -> [ alpha | alpha ]', 'a..', ({ before, after, tags }) => {
        assert.deepStrictEqual(tags, [true, true]);
        assert.strictEqual(before.length, 1);
        assert.ok(after.some(cell => !before.includes(cell)), 'replacement enables a new location');
    });
    checkFirstReplacement('right [ alpha | marker ] -> [ alpha | marker stationary flag ]',
        'amam', ({ before, after, tags }) => {
            assert.deepStrictEqual(tags, [false, false]);
            assert.strictEqual(before.length, 2);
            assert.deepStrictEqual(after, before, 'independent multi-cell writes preserve other matches');
        });
    checkFirstReplacement('right [ alpha | flag ] -> [ alpha stationary flag | flag ]',
        'aaf', ({ before, after, tags }) => {
            assert.deepStrictEqual(tags, [false, true]);
            assert.strictEqual(before.length, 1);
            assert.ok(after.some(cell => !before.includes(cell)), 'multi-cell write enables a new match');
        });
    checkFirstReplacement('right [ no flag | no flag ] -> [ no flag | flag ]',
        'aaa', ({ before, after, tags }) => {
            assert.deepStrictEqual(tags, [true, false]);
            assert.strictEqual(before.length, 2);
            assert.ok(!after.includes(before[1]), 'multi-cell write invalidates the second match');
        });

      const checkGroupPasses = (text, board, expectedSinglePass) => {
          withRuntimeSource(sourceFor(text, board), () => {
              const group = state.rules[0];
              assert.strictEqual(group.length, 1, `${text}: needs one concrete rule`);
              const rule = group[0];
              assert.strictEqual(rule.skipSingleRuleGroupRescan, expectedSinglePass, text);
              const boardObjects = { a: 'alpha', b: 'beta', m: 'marker', f: 'flag' };
              const ids = Object.values(boardObjects).map(runtimeObjectId);
              for (let index = 0; index < board.length; index++) {
                  const cell = level.getCell(index);
                  for (const id of ids) cell.ibitclear(id);
                  cell.ibitset(runtimeObjectId(boardObjects[board[index]]));
                  level.setCell(index, cell);
              }
              level.movements.fill(0);
              ensureRuleProbeState(level);
              state.calculateRowColMasks(level);
              const previousInputSpecialization = inputSpecializationActive;
              inputSpecializationActive = false;
              let calls = 0;
              const originalTryApply = rule.tryApply;
              rule.tryApply = function (currentLevel) {
                  calls++;
                  return originalTryApply.call(this, currentLevel);
              };
              try {
                  assert.strictEqual(applyRuleGroup(group), true, text);
              } finally {
                  rule.tryApply = originalTryApply;
                  inputSpecializationActive = previousInputSpecialization;
              }
              if (expectedSinglePass) {
                  assert.strictEqual(calls, 1, `${text}: certified group needs one scan`);
              } else {
                  assert.ok(calls > 1, `${text}: enabling rule needs another scan`);
              }
          });
      };
      checkGroupPasses('right [ alpha | marker ] -> [ alpha | marker stationary flag ]', 'amam', true);
      checkGroupPasses('[ alpha ] -> [ beta ]', 'aaa', true);
      checkGroupPasses('right [ no flag | no flag ] -> [ no flag | flag ]', 'aaa', false);
      checkGroupPasses('right [ alpha | flag ] -> [ alpha stationary flag | flag ]', 'aaf', false);
      withRuntimeSource(sourceFor('[ alpha ] -> [ randomdir alpha ]', 'aaa'), () => {
          assert.strictEqual(state.rules[0][0].skipSingleRuleGroupRescan, false,
              'a random draw may change an already-matching cell on a later scan');
      });
}

assertMatchInteractionCertificates();

require('./static_analysis_setup_node');

console.log('ps_static_analysis_node: ok');
