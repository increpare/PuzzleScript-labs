'use strict';

const { createStructurePolicy } = require('./mis_structures');

// For the second Auto job only. These internal programs use the ordinary
// generator's dedupe, retry, scoring and replay paths. The original transforms
// still define the count certificate: translations preserve every individual
// count, and a sampled edit applies at most one ordinary program.
function guidedPrograms(core, model, base, frozen, structure, programs) {
    const policy = createStructurePolicy(model, base, structure, frozen);
    if (!policy) return programs;
    const guided = [];
    function add(id, sample) {
        guided.push({ id, program: { statements: [], errors: [], sample } });
    }
    if (policy.shapeCount) {
        add('Move whole pieces', (parent, rng) => policy.move(parent, rng) || base);
    }
    // Sample across presets here. A preset which necessarily breaks the
    // shape shouldn't monopolize the generator's separate warm-up budget.
    add('Keep structure', (parent, rng) => {
        const start = Math.floor(rng() * programs.length);
        for (let i = 0; i < Math.min(4, programs.length); i++) {
            const entry = programs[(start + i) % programs.length];
            const board = core.runTransform(model, entry.program, parent, frozen, rng);
            if (!core.boardsEqual(parent, board) && policy.accepts(board)) return board;
        }
        // The seed is already in the dedupe set. Never assess a partial edit.
        return base;
    });
    return guided;
}

module.exports = { guidedPrograms };
