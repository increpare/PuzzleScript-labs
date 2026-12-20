'use strict';

const { createStructurePolicy } = require('./mis_structures');
const { checkFeasibility } = require('./mis_feasibility');
const { createRoomSampler } = require('./mis_room');
const { preferNewSolutions } = require('./mis_solution_search');

// The deficient group identifies a specific misplaced subject. Move just
// that one object, retaining counts and compatible overlays. Only consider
// blank destinations, never overwrite a piece or a lock. A bounded search
// can miss a repair, which simply leaves the ordinary filter in charge.
function repairRegion(model, plan, board, issue, frozen, policy, rng) {
    if (issue.kind !== 'region' || issue.need !== issue.available + 1) return null;
    const source = issue.example;
    if (frozen?.[source]) return null;
    const goal = plan.goals.find(g => g.line === issue.line);
    if (!goal || goal.left.all) return null;
    const { stride, backgroundLayer, layerMasks } = model;
    const { w, h, cells } = board;
    const id = goal.left.ids.find(id => cells[source * stride + (id >>> 5)] & (1 << (id & 31)));
    if (id === undefined || model.objects[id].layer === backgroundLayer) return null;
    const moved = { w, h, cells: new Int32Array(cells) };
    const word = id >>> 5, bit = 1 << (id & 31);
    moved.cells[source * stride + word] &= ~bit;
    const start = Math.floor(rng() * w * h);
    let attempts = 0;
    search: for (let i = 0; i < w * h && attempts < 8; i++) {
        const tile = (start + i) % (w * h);
        if (tile === source || frozen?.[tile]) continue;
        for (let k = 0; k < stride; k++) {
            if (cells[tile * stride + k] & ~layerMasks[backgroundLayer][k]) continue search;
        }
        attempts++;
        moved.cells[tile * stride + word] |= bit;
        if ((!policy || policy.accepts(moved)) && !checkFeasibility(model, plan, moved)) return moved;
        moved.cells[tile * stride + word] &= ~bit;
    }
    return null;
}

// For the second Auto job only. These internal programs use the ordinary
// generator's dedupe, retry, scoring and replay paths. The original transforms
// still define the count certificate: translations preserve every individual
// count, and a sampled edit applies at most one ordinary program.
function guidedPrograms(core, model, base, frozen, structure, programs, plan, getBias) {
    const policy = createStructurePolicy(model, base, structure, frozen);
    if (!policy && !plan?.canRepair && !getBias?.()) return programs;
    const guided = [];
    function fit(board, rng) {
        if (!plan) return board;
        const issue = checkFeasibility(model, plan, board);
        return issue ? repairRegion(model, plan, board, issue, frozen, policy, rng) : board;
    }
    function add(id, sample) {
        if (getBias) sample = preferNewSolutions(sample, base, model.stride, getBias);
        guided.push({ id, program: { statements: [], errors: [], sample } });
    }
    // Sample across presets here. A preset which necessarily breaks the
    // shape shouldn't monopolize the generator's separate warm-up budget.
    function samplePreset(parent, rng) {
        const start = Math.floor(rng() * programs.length);
        for (let i = 0; i < Math.min(4, programs.length); i++) {
            const entry = programs[(start + i) % programs.length];
            const board = core.runTransform(model, entry.program, parent, frozen, rng);
            if (core.boardsEqual(parent, board) || (policy && !policy.accepts(board))) continue;
            const fitted = fit(board, rng);
            if (fitted) return fitted;
        }
        // The seed is already in the dedupe set. Never assess a partial edit.
        return base;
    }
    const room = createRoomSampler(core, model, base, frozen, structure?.room, policy);
    if (room) {
        // An elite parent may have moved a wall or filled a goal. Rebuild
        // its room once and keep its pending edits separate from the seed.
        const rooms = new WeakMap([[base, room]]);
        add('Move whole pieces', (parent, rng) => {
            if (!rooms.has(parent)) {
                const local = createStructurePolicy(model, parent, structure, frozen);
                rooms.set(parent, createRoomSampler(core, model, parent, frozen, structure.room, local));
            }
            const board = rooms.get(parent)?.(rng);
            if (!board) return samplePreset(parent, rng);
            // A generic repair can cross the room boundary or split a
            // stack. Skip an infeasible proposal and try the next draw.
            if (parent !== base && !policy.accepts(board)) return base;
            return plan && checkFeasibility(model, plan, board) ? base : board;
        });
    } else if (policy?.shapeCount) {
        add('Move whole pieces', (parent, rng) => {
            const board = policy.move(parent, rng, policy.goalCount > 0);
            if (board) return fit(board, rng) || base;
            return policy.goalCount ? samplePreset(parent, rng) : base;
        });
    }
    // With a room or matching goals, try a bounded batch of intact layouts
    // before spending the guided job's time on generic preset edits. The
    // ordinary job keeps trying every preset throughout.
    if (!policy?.goalCount && !room) add(policy ? 'Keep structure' : plan?.canRepair ? 'Fit goals' : 'Different solutions', samplePreset);
    return guided;
}

module.exports = { guidedPrograms, repairRegion };
