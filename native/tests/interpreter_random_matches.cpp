#undef NDEBUG
#include "compiler/lower_to_runtime.hpp"
#include "compiler/parser.hpp"
#include "runtime/core.hpp"
#include "search/search_common.hpp"
#include <cassert>
#include <string>

using namespace puzzlescript;

namespace {
LoadedGame gameWithRule(const std::string& rule, const std::string& board) {
    const std::string source = R"(title Random choices

OBJECTS

Background .
black

Player P
white

Water1 A
blue

Water2 B
green

LEGEND
Water = Water1 or Water2

SOUNDS

COLLISIONLAYERS
Background
Player
Water1, Water2

RULES
)" + rule + "\n\nWINCONDITIONS\n\nLEVELS\n" + board + "\n";
    compiler::DiagnosticSink diagnostics;
    auto parsed = compiler::parseSource(source, diagnostics);
    LoadedGame game;
    assert(!compiler::lowerToRuntimeGame(parsed, game));
    assert(!game.information->rules.empty());
    return game;
}

void sameStream(const RandomState& a, const RandomState& b) {
    assert(a.i == b.i && a.j == b.j && a.valid == b.valid && a.s == b.s);
}

void checkFill(int tiles) {
    auto game = gameWithRule("[ Water ] -> [ random Water ]", "P" + std::string(tiles, 'A'));
    for (int seed = 0; seed < 8; ++seed) {
        auto fast = createFullStateWithLoadedLevelSeed(game, std::to_string(seed));
        auto reference = createFullStateWithLoadedLevelSeed(game, std::to_string(seed));
        assert(!loadLevel(*fast, 0) && !loadLevel(*reference, 0));
        for (auto input : {PS_INPUT_RIGHT, PS_INPUT_TICK, PS_INPUT_LEFT, PS_INPUT_ACTION}) {
            // Counters request every pass of the generic implementation.
            setRuntimeCountersEnabled(true);
            const auto before = interpretedTurn(*reference, input, {});
            setRuntimeCountersEnabled(false);
            const auto after = interpretedTurn(*fast, input, {});
            assert(after.changed == before.changed && after.won == before.won);
            assert(fast->levelState.board.objects == reference->levelState.board.objects);
            sameStream(fast->levelState.rng, reference->levelState.rng);
        }
    }
}

void checkRandomProduct() {
    // All three rows match every tile. Only the first tile in the chosen
    // tuple gets water. Compare with the same draw on a one-row group.
    const std::string board = "P" + std::string(63, '.');
    auto many = gameWithRule("random [ ] [ ] [ ] -> [ Water1 ] [ ] [ ]", board);
    auto one = gameWithRule("random [ ] -> [ Water1 ]", board);
    for (int seed = 0; seed < 8; seed++) {
        auto sample = createFullStateWithLoadedLevelSeed(many, std::to_string(seed));
        auto control = createFullStateWithLoadedLevelSeed(one, std::to_string(seed));
        assert(!loadLevel(*sample, 0) && !loadLevel(*control, 0));
        const auto initial = sample->levelState.rng;
        auto draw = initial;
        uint64_t word = 0;
        for (int i = 0; i < 7; i++) {
            ++draw.i;
            draw.j += draw.s[draw.i];
            std::swap(draw.s[draw.i], draw.s[draw.j]);
            word = (word << 8) | draw.s[static_cast<uint8_t>(draw.s[draw.i] + draw.s[draw.j])];
        }
        const auto ordinal = static_cast<uint64_t>(static_cast<double>(word) / 0x1p56 * (64 * 64 * 64));
        assert(interpretedTurn(*sample, PS_INPUT_TICK, {}).changed);
        assert(interpretedTurn(*control, PS_INPUT_TICK, {}).changed);
        sameStream(sample->levelState.rng, control->levelState.rng);
        sameStream(sample->levelState.rng, draw);
        const auto& objects = sample->levelState.board.objects;
        const auto& original = many.information->levels[0].objects;
        for (size_t t = 0; t < 64; ++t) assert((objects[t] != original[t]) == (t == ordinal % 64));
    }
}

void checkKeys() {
    // Exercise every possible tail and unaligned start up to a full RNG state.
    uint8_t bytes[264];
    for (int i = 0; i < 264; ++i) bytes[i] = static_cast<uint8_t>(i * 79 + 233);
    for (int offset = 0; offset < 8; ++offset) {
        for (int size = 0; size <= 256; ++size) {
            search::StateKey a{1, 2}, b{1, 2};
            search::appendStateKeyBytes(a, bytes + offset, size);
            for (int i = 0; i < size; i += 8) {
                uint64_t word = 0;
                for (int j = 0; j < 8 && i+j < size; ++j) word |= uint64_t(bytes[offset+i+j]) << (8*j);
                search::appendStateKeyValue(b, word);
            }
            assert(a == b);
        }
    }
}
}

int main() {
    for (int n : {1, 2, 4, 10, 35}) checkFill(n);
    checkRandomProduct();
    checkKeys();
}
