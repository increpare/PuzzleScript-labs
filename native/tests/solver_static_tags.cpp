#undef NDEBUG
#include <cassert>
#include <iostream>
#include "compiler/parser.hpp"
#include "compiler/lower_to_runtime.hpp"
#include "solver/static_analysis.hpp"

using namespace puzzlescript;
LoadedGame compile(const std::string& rules, const std::string& metadata = "", const std::string& board = "Pat.") {
    const std::string source = "title Static Tags\n" + metadata + R"(
OBJECTS

Floor .
black

Water w
blue

Player P
white

A a
red

B b
blue

Token t
yellow

Flag f
green

Enemy x
red

Fence y
green

Rock z
grey

LEGEND
Background = Floor or Water
Thing = A or B
Option = Flag or Token
Obstacle = Enemy or Fence
Mover = Player or Enemy

SOUNDS

COLLISIONLAYERS
Floor, Water
Player
A, B
Token
Flag
Enemy, Fence, Rock

RULES
)" + rules + "\n\nWINCONDITIONS\nsome A\n\nLEVELS\n" + board + "\n";
    compiler::DiagnosticSink diagnostics;
    const auto parsed = compiler::parseSource(source, diagnostics);
    LoadedGame loaded;
    assert(!compiler::lowerToRuntimeGame(parsed, loaded));
    return loaded;
}
bool includes(const Game& game, const MaskVector& mask, const std::string& name) {
    for (const auto& object : game.objectsById) if (object.name == name) {
        return (mask[maskWordIndex(object.id)] & maskBit(object.id)) != 0;
    }
    assert(false); return false;
}
bool transient(const LoadedGame& loaded) {
    const auto& game = *loaded.information;
    const auto analysis = solver::analyzeSolverHashProjection(game);
    return includes(game, analysis.transientObjects, "token");
}
void checkExclusiveLayers() {
    const auto stacked = compile("[ Enemy no Fence ] -> [ Enemy random Fence ]", "", "Pax.");
    const auto& game = *stacked.information;
    const auto objects = solver::analyzeStaticObjects(game);
    const auto projection = solver::analyzeSolverHashProjection(game);
    assert((projection.blockers == std::vector<std::string>{"layer_exclusivity_unproved", "random_mechanics"}));
    for (const auto* name : {"enemy", "fence", "rock"}) {
        assert(!includes(game, objects.staticObjects, name));
        assert(!includes(game, projection.projectedObjects, name));
    }
    assert(includes(game, objects.staticObjects, "token"));

    // Two random terms supply one pooled draw. An untouched sibling stays static.
    const auto draw = compile("[ Enemy ] -> [ random Obstacle random Enemy ]", "", "Pax.");
    const auto& safe = *draw.information;
    assert(solver::analyzeSolverHashProjection(safe).blockers == std::vector<std::string>{"random_mechanics"});
    assert(includes(safe, solver::analyzeStaticObjects(safe).staticObjects, "rock"));

    // Runtime IR may supply an initial grid that the source compiler would reject.
    Game stackedLevel = safe;
    for (const auto& object : safe.objectsById) {
        if (object.name == "fence") {
            stackedLevel.levels[0].objects[2 * safe.strideObject + maskWordIndex(object.id)] |= maskBit(object.id);
        }
    }
    assert(!includes(stackedLevel, solver::analyzeStaticObjects(stackedLevel).staticObjects, "rock"));
    assert(solver::analyzeSolverHashProjection(stackedLevel).blockers == projection.blockers);
}

void checkProjectionDependencies() {
    // A gate on the winning object's layer can block its movement. Propagate
    // that dependency to the trigger on another layer.
    const auto gate = compile("[ Token B ] -> [ Token ]");
    const auto& guarded = *gate.information;
    const auto gateProjection = solver::analyzeSolverHashProjection(guarded);
    assert(!includes(guarded, gateProjection.projectedObjects, "token"));
    assert(includes(guarded, gateProjection.projectedObjects, "flag"));

    // The dynamic Mover capture can write Player without setting its bit in
    // the rule's literal write mask. Both conditions govern that movement.
    const auto mover = compile("late down [ no Token | Mover Flag ] -> [ Mover | Flag ]");
    const auto& game = *mover.information;
    const auto projection = solver::analyzeSolverHashProjection(game);
    for (const auto* name : {"token", "flag", "enemy"}) {
        assert(!includes(game, projection.projectedObjects, name));
    }
    // Both members of the Background property are structural.
    assert(!includes(game, projection.projectedObjects, "floor"));
    assert(!includes(game, projection.projectedObjects, "water"));
}

int main() {
    checkExclusiveLayers();
    checkProjectionDependencies();
    assert(!transient(compile("[ A ] -> [ A Token ]\nlate [ Token Flag ] -> [ Flag ]", "", "Pa..")));
    assert(!transient(compile("[ A ] -> [ A Token ]\nlate [ Token no Flag ] -> [ ]", "", "Pa..")));
    assert(transient(compile("[ A ] -> [ A Token ]\nlate [ Token ] -> [ ]", "", "Pa..")));
    assert(transient(compile("late [ A ] -> [ A Token ]\nlate [ Token ] -> [ ]", "", "Pa..")));
    assert(!transient(compile("late [ A ] -> [ A Token ]\n+ late [ Token ] -> [ ]", "", "Pa..")));
    assert(!transient(compile("[ Token ] -> [ Token ]\nlate [ Token ] -> [ ]", "", "Pa..")));
    assert(!transient(compile("[ A ] -> [ A Token ]\nlate [ Token ] -> [ ]\nlate [ A ] -> [ A Token ]", "", "Pa..")));
    assert(!transient(compile("[ A ] -> [ A Token ]\nlate random [ Token ] -> [ ]", "", "Pa..")));
    assert(!transient(compile("[ A ] -> [ A Token ]\nlate random [ Player ] -> [ Player ]\n+ late [ Token ] -> [ ]", "", "Pa..")));
    assert(!transient(compile("[ A ] -> [ A Token ]\nlate [ Token ] -> [ random Option ]", "", "Pa..")));
    assert(transient(compile("[ A ] -> [ A Token ]\nlate [ Token ] -> [ random Flag ]", "", "Pa..")));
    assert(!transient(compile("[ A ] -> [ A Token ] again\nlate [ Token ] -> [ ]", "", "Pa..")));
    assert(!transient(compile("[ A ] -> [ A Token ]\nlate [ Token ] -> [ ]", "", "Pat.")));
    const auto again = compile("[ action Player ] -> again");
    const auto projection = solver::analyzeSolverHashProjection(*again.information);
    assert(projection.blockers == std::vector<std::string>{"again_observes_board_change"});
    // Keep ACTION in the search even for rulesets that look direction-only.
    assert(!solver::actionInputIsUnnecessary(*compile("[ > Player | A ] -> [ > Player | > A ]").information));
    assert(!solver::actionInputIsUnnecessary(*compile("[ right Player ] -> cancel\n[ action Player ] -> [ right Player ]").information));
    assert(!solver::actionInputIsUnnecessary(*compile("[ action Player | A ] -> [ action Player | B ]").information));
    assert(!solver::actionInputIsUnnecessary(*compile("[ A ] -> [ B ]").information));
    assert(!solver::actionInputIsUnnecessary(*compile("[ A ] -> [ > A ]").information));
    for (const auto& command : {"again", "win", "cancel", "restart", "checkpoint", "message wait"}) {
        assert(!solver::actionInputIsUnnecessary(*compile(std::string("[ Player ] -> ") + command).information));
    }
    assert(!solver::actionInputIsUnnecessary(*compile("random [ Player ] -> [ Player ]").information));
    assert(solver::actionInputIsUnnecessary(*compile("[ action Player ] -> win", "noaction\n").information));
    std::cout << "Static solver tags: projection and ACTION canaries passed\n";
}
