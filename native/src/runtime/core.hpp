#pragma once

#include <array>
#include <bit>
#include <cstdint>
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "runtime/hash.hpp"
#include "runtime/json.hpp"
#include "runtime/locality_survey.hpp"
#include "puzzlescript/puzzlescript.h"
#include "runtime/simd.hpp"

#if defined(_MSC_VER)
#define PS_ALWAYS_INLINE __forceinline
#elif defined(__GNUC__) || defined(__clang__)
#define PS_ALWAYS_INLINE inline __attribute__((always_inline))
#else
#define PS_ALWAYS_INLINE inline
#endif

namespace puzzlescript {

struct Error {
    explicit Error(std::string messageText)
        : message(std::move(messageText)) {}

    std::string message;
};

struct CompileResult;

// (The historical `BitVector` typedef was removed after Tasks 7-10 — every
// engine struct now stores masks as MaskOffsets into Game::maskArena. A few
// hot-path functions still pass std::vector<int32_t> by value/reference as
// local scratch; those are intentionally written out as the canonical type
// rather than a typedef so that ownership vs view distinctions stay visible.)

// ---- Mask representation (Phase 1) -----------------------------------------
// Every per-game bitmask (pattern masks, replacement masks, rule masks, layer
// masks, glyph masks, aggregate masks, etc.) is stored as a run of `wordCount`
// consecutive MaskWords inside Game::maskArena. Structs that owned a BitVector
// now store a uint32_t offset into the arena.
//
#ifndef PS_MASK_WORD_BITS
#define PS_MASK_WORD_BITS 64
#endif

#ifndef PS_INTERPRETER_OBJECT_CELL_INDEX
#define PS_INTERPRETER_OBJECT_CELL_INDEX 1
#endif

#if PS_MASK_WORD_BITS == 32
using MaskWord = int32_t;
using MaskWordUnsigned = uint32_t;
#elif PS_MASK_WORD_BITS == 64
using MaskWord = int64_t;
using MaskWordUnsigned = uint64_t;
#else
#error "PS_MASK_WORD_BITS must be 32 or 64"
#endif

using MaskVector = std::vector<MaskWord>;

inline constexpr uint32_t kMaskWordBits = PS_MASK_WORD_BITS;
inline constexpr uint32_t kMaskWordShift = PS_MASK_WORD_BITS == 64 ? 6U : 5U;
inline constexpr uint32_t kMaskWordBitMask = PS_MASK_WORD_BITS - 1U;

inline constexpr uint32_t maskWordIndex(uint32_t bitIndex) {
    return bitIndex >> kMaskWordShift;
}

inline constexpr uint32_t maskBitIndex(uint32_t bitIndex) {
    return bitIndex & kMaskWordBitMask;
}

inline constexpr MaskWord maskBit(uint32_t bitIndex) {
    return static_cast<MaskWord>(MaskWordUnsigned{1} << maskBitIndex(bitIndex));
}

inline constexpr uint32_t kMovementLayersPerMaskWord = PS_MASK_WORD_BITS == 64 ? 10U : 5U;

inline constexpr uint32_t movementStrideWordCount(uint32_t layerCount) {
    return (layerCount + kMovementLayersPerMaskWord - 1U) / kMovementLayersPerMaskWord;
}

inline constexpr uint32_t movementWordIndexForLayer(uint32_t layerIndex) {
    return (layerIndex * 5U) >> kMaskWordShift;
}

inline constexpr uint32_t movementBitShiftForLayer(uint32_t layerIndex) {
    return (layerIndex * 5U) & kMaskWordBitMask;
}

inline int32_t maskWordCountTrailingZeros(MaskWordUnsigned bits) {
    return static_cast<int32_t>(std::countr_zero(bits));
}

inline int32_t maskWordPopcount(MaskWordUnsigned bits) {
    return static_cast<int32_t>(std::popcount(bits));
}

struct MaskRef { const MaskWord* data; };
struct MaskMut { MaskWord* data; };

// Offset into Game::maskArena (in words, not bytes). `kNullMaskOffset` means
// "no mask assigned" (used for fields that are optional or vary per pattern).
using MaskOffset = uint32_t;
inline constexpr MaskOffset kNullMaskOffset = static_cast<uint32_t>(-1);

struct MaskInternTable;
enum class MaskInternSeed {
    Empty,
    ExistingArena,
};

struct ObjectDef {
    std::string name;
    int32_t id = -1;
    int32_t layer = -1;
    std::vector<std::string> colors;
    std::vector<std::vector<int32_t>> sprite;
};

// Cell-major object bitmask grid used by the interpreter and persistent board
// state.
// **Engine rule:** change per-cell interpreter occupancy only through
// `setCellObjects` / `setCellObjectsFromWords` (and compiled-rule wrappers),
// not by mutating `objects` directly.
struct LevelTemplate {
    bool isMessage = false;
    std::string message;
    int32_t lineNumber = 0;
    int32_t width = 0;
    int32_t height = 0;
    MaskVector objects;
};

struct RandomState {
    std::array<uint8_t, 256> s{};
    uint8_t i = 0;
    uint8_t j = 0;
    bool valid = false;
};

struct LevelDimensions {
    int32_t width = 0;
    int32_t height = 0;
};

struct RestartSnapshot {
    /// Cell-major object masks (same layout as `PersistentBoardState::objects`).
    MaskVector objects;
    std::vector<int32_t> oldFlickscreenDat;
    // Checkpoints already include the effects of level-start rules.
    bool isCheckpoint = false;
};

struct UndoSnapshot;

// Keep metadata fields here so snapshots can copy them without copying the
// history owning that snapshot. Ordinary MetaGameState copies retain history.
struct MetaGameStateData {
    int32_t currentLevelIndex = 0;
    std::optional<int32_t> currentLevelTarget;
    bool titleScreen = false;
    bool textMode = false;
    int32_t titleMode = 0;
    int32_t titleSelection = 0;
    bool titleSelected = false;
    bool messageSelected = false;
    bool winning = false;
    std::string messageText;
    std::string loadedLevelSeed;
    bool hasRandomState = false;
    bool randomStateValid = false;
    uint8_t randomStateI = 0;
    uint8_t randomStateJ = 0;
    std::vector<uint8_t> randomStateS;
    std::vector<int32_t> oldFlickscreenDat;
    LevelTemplate level;
    LevelDimensions levelDimensions;
    RestartSnapshot restart;
    std::string serializedLevel;
    bool pendingAgain = false;
    bool suppressRuleMessages = false;
    bool messageRestartPending = false;
    bool messageWinPending = false;
};

struct MetaGameState : MetaGameStateData {
    std::vector<UndoSnapshot> undoStack;
    void assignWithoutUndoHistory(const MetaGameState& source);
};

struct LayerCoupledMovementLayerTerm {
    int32_t layerIndex = 0;
    MaskOffset objectMask = kNullMaskOffset;
    MaskOffset movementsAny = kNullMaskOffset;
    MaskOffset movementsPresent = kNullMaskOffset;
    MaskOffset movementsMissing = kNullMaskOffset;
};

struct LayerCoupledMovementReplacement {
    std::vector<LayerCoupledMovementLayerTerm> layers;
    std::optional<std::string> replacementAggregateName;
    int32_t replacementMovementMask = 0;
    bool hasReplacementMovementMask = false;
};

struct InferredAggregateBinding {
    std::string aggregateName;
    std::optional<int32_t> layerIndex;
    std::optional<std::string> propertyName;
};

struct InferredPropertyBinding {
    std::string propertyName;
    int32_t dirMode = 0;
    int32_t dirMask = 0;
};

struct InferredPropertySource {
    std::string propertyName;
};

struct PropertyAlias {
    int32_t objectId = 0;
    int32_t layerIndex = 0;
};

struct PropertySink {
    int32_t row = 0;
    int32_t cell = 0;
};

struct PropertyBinding {
    std::string propertyName;
    int32_t sourceRow = 0;
    int32_t sourceCell = 0;
    int32_t sourceMovementMode = 0;
    int32_t sourceMovementMask = 0;
    std::vector<PropertyAlias> aliases;
    std::vector<PropertySink> sinks;
};

struct PropertyCapture {
    int32_t objectId = 0;
    int32_t layerIndex = 0;
};

struct AggregateBinding {
    std::string aggregateName;
    int32_t sourceRow = 0;
    int32_t sourceCell = 0;
    int32_t sourceLayer = 0;
    int32_t aggregateMask = 0x1F;
    std::optional<std::string> sourcePropertyName;
};

struct ReplacementDynamic {
    std::vector<LayerCoupledMovementReplacement> layerCoupledMovementReplacements;
    std::vector<InferredAggregateBinding> inferredAggregateBindings;
    std::vector<InferredPropertyBinding> inferredPropertyBindings;
    std::vector<InferredPropertySource> inferredPropertySources;
    MaskOffset rhsPropertyPreserveMask = kNullMaskOffset;
};

struct Replacement {
    // All masks live in Game::maskArena; these are offsets (in words).
    // The "objects" / "movements" / "movementsLayerMask" fields have width
    // Game::wordCount / Game::movementWordCount respectively. The two
    // "random" masks may have a different width (legacy IR format), stored
    // explicitly below.
    MaskOffset objectsClear       = kNullMaskOffset;
    MaskOffset objectsSet         = kNullMaskOffset;
    MaskOffset movementsClear     = kNullMaskOffset;
    MaskOffset movementsSet       = kNullMaskOffset;
    MaskOffset movementsLayerMask = kNullMaskOffset;
    MaskOffset randomEntityMask   = kNullMaskOffset;
    MaskOffset randomDirMask      = kNullMaskOffset;
    uint32_t randomEntityMaskWidth = 0;
    uint32_t randomDirMaskWidth    = 0;
    // Pack the flags and word bitsets into the same space as the old three
    // bools and padding, keeping Pattern's size unchanged.
    bool hasMovementsLayerMask : 1 = false;
    bool hasRandomEntityMask : 1 = false;
    bool hasRandomDirMask : 1 = false;
    bool hasStaticWordPlan : 1 = false;
    uint8_t staticObjectWords = 0;
    uint16_t staticMovementWords = 0;
    std::vector<int32_t> randomEntityChoices;
    std::vector<int32_t> randomDirLayers;
    std::shared_ptr<ReplacementDynamic> dynamic;

    ReplacementDynamic& ensureDynamic() {
        if (dynamic == nullptr) {
            dynamic = std::make_shared<ReplacementDynamic>();
        }
        return *dynamic;
    }
};

struct Pattern {
    enum class Kind {
        Ellipsis,
        CellPattern,
    };

    Kind kind = Kind::CellPattern;

    // Fixed-width masks live in Game::maskArena. `objects*` masks have width
    // Game::wordCount; `movements*` masks have width Game::movementWordCount.
    MaskOffset objectsPresent   = kNullMaskOffset;
    MaskOffset objectsMissing   = kNullMaskOffset;
    MaskOffset movementsPresent = kNullMaskOffset;
    MaskOffset movementsMissing = kNullMaskOffset;
    bool hasObjectsPresent = false;
    bool hasObjectsMissing = false;
    bool hasMovementsPresent = false;
    bool hasMovementsMissing = false;

    // anyObjectsPresent is a variable-length list of masks of width
    // Game::wordCount. Each mask's offset is stored in
    // Game::anyObjectOffsets; this struct locates that run with
    // [anyObjectsFirst, anyObjectsFirst + anyObjectsCount).
    uint32_t anyObjectsFirst = 0;
    uint32_t anyObjectsCount = 0;

    // anyMovementsPresent is a variable-length list of masks of width
    // Game::movementWordCount, stored in Game::anyMovementOffsets at
    // [anyMovementsFirst, anyMovementsFirst + anyMovementsCount).
    uint32_t anyMovementsFirst = 0;
    uint32_t anyMovementsCount = 0;

    // Object ids from objectsPresent, precomputed once so anchored scans do
    // not repeatedly walk object-mask words to find possible anchors.
    std::vector<int32_t> objectAnchorIds;
    std::vector<std::vector<int32_t>> anyObjectAnchorIds;
    std::vector<LayerCoupledMovementReplacement> layerCoupledMovementMasks;
    MaskOffset movementAnchorMask = kNullMaskOffset;
    bool hasMovementAnchorMask = false;

    std::optional<Replacement> replacement;
};

struct RowAnyMaskSpan {
    uint32_t first = 0;
    uint32_t count = 0;
};

struct RuleCommand {
    std::string name;
    std::optional<std::string> argument;
};

struct Rule {
    int32_t direction = 0;
    bool hasReplacements = false;
    int32_t lineNumber = 0;
    std::vector<int32_t> ellipsisCount;
    int32_t groupNumber = 0;
    bool rigid = false;
    std::vector<RuleCommand> commands;
    bool isRandom = false;

    // cellRowMasks is a per-row list of object-width masks stored as a run
    // of offsets inside Game::cellRowMaskOffsets[first .. first+count).
    uint32_t cellRowMasksFirst = 0;
    uint32_t cellRowMasksCount = 0;
    uint32_t cellRowMasksMovementsFirst = 0;
    uint32_t cellRowMasksMovementsCount = 0;
    uint32_t cellRowMissingObjectMasksFirst = 0;
    uint32_t cellRowMissingObjectMasksCount = 0;
    uint32_t cellRowMissingMovementMasksFirst = 0;
    uint32_t cellRowMissingMovementMasksCount = 0;
    std::vector<RowAnyMaskSpan> cellRowAnyObjectMasks;
    std::vector<RowAnyMaskSpan> cellRowAnyMovementMasks;

    MaskOffset ruleMask = kNullMaskOffset;
    MaskOffset ruleMovementMask = kNullMaskOffset;
    bool hasRuleMovementMask = false;
    MaskOffset readMovements = kNullMaskOffset;
    MaskOffset readObjects = kNullMaskOffset;
    MaskOffset writeObjects = kNullMaskOffset;
    MaskOffset writeMovements = kNullMaskOffset;
    bool hasReadMovements = false;
    bool hasReadObjects = false;
    bool hasWriteObjects = false;
    bool hasWriteMovements = false;
    bool forceAlwaysRun = false;
    uint8_t activeInputsMask = 0x3f;
    MaskOffset inputSpecReadMovementsPresent = kNullMaskOffset;
    MaskOffset inputSpecWriteMovementsSet = kNullMaskOffset;
    bool hasInputSpecReadMovementsPresent = false;
    bool hasInputSpecWriteMovementsSet = false;

    std::vector<std::vector<Pattern>> patterns;
    std::vector<AggregateBinding> aggregateBindings;
    std::vector<PropertyBinding> propertyBindings;
};

struct WinCondition {
    int32_t quantifier = 0;
    // object-width masks in Game::maskArena
    MaskOffset filter1 = kNullMaskOffset;
    MaskOffset filter2 = kNullMaskOffset;
    int32_t lineNumber = 0;
    bool aggr1 = false;
    bool aggr2 = false;
};

struct LoopPointTable {
    std::vector<std::optional<int32_t>> entries;
};

struct CommandState {
    std::vector<std::string> queue;
    std::string messageText;
    bool hasAgain = false;
    bool hasCancel = false;
    bool hasCheckpoint = false;
    bool hasMessage = false;
    bool hasRestart = false;
    bool hasWin = false;
};

struct SpecializedRulegroupsBackend;
struct SpecializedFullTurnBackend;
struct SpecializedCompactTurnBackend;

struct SoundMaskEntry {
    // object-width mask of width Game::wordCount
    MaskOffset objectMask = kNullMaskOffset;
    // movement-mask whose legacy JSON form may be narrower than
    // Game::movementWordCount; store the actual parsed width.
    MaskOffset directionMask = kNullMaskOffset;
    uint32_t directionMaskWidth = 0;
    int32_t seed = 0;
};

struct PersistentBoardState {
    // Cell-major object masks. Layout: objects[tileIndex * strideObject + word].
    MaskVector objects;
};

struct PersistentLevelState {
    PersistentBoardState board;
    RandomState rng;
};

struct GameMetadata {
    std::vector<std::string> pairs;
    std::map<std::string, std::string> values;
    std::map<std::string, int32_t> lines;
};

// Intended turn-core boundary:
//   takeTurn(
//       const LevelDimensions& dimensions,
//       PersistentLevelState& levelState,
//       Scratch& scratch,
//       ps_input input,
//       const RuntimeStepOptions& options) -> TurnResult
//
// Fully specialized code can compile dimensions and game-level constants into
// the generated function. Metagame/session context stays outside turn core.

struct GameInformation {
    int32_t schemaVersion = 1;
    int32_t strideObject = 1;
    int32_t strideMovement = 1;
    uint32_t wordCount = 0;          // = strideObject; object-mask words per cell
    uint32_t movementWordCount = 0;  // = strideMovement; movement-mask words per cell
    std::vector<MaskWord> maskArena; // all per-game bitmasks concatenated
    // Offsets into maskArena for each entry of Pattern::anyObjectsPresent
    // runs. Pattern locates its entries as
    // anyObjectOffsets[anyObjectsFirst .. anyObjectsFirst+anyObjectsCount).
    std::vector<MaskOffset> anyObjectOffsets;
    // Offsets into maskArena for Pattern::anyMovementsPresent runs.
    std::vector<MaskOffset> anyMovementOffsets;

    // Offsets into maskArena for the per-row object / movement masks of
    // Rule. Each referenced mask has width wordCount or movementWordCount.
    std::vector<MaskOffset> cellRowMaskOffsets;
    std::vector<MaskOffset> cellRowMaskMovementsOffsets;
    std::vector<MaskOffset> cellRowMissingObjectMaskOffsets;
    std::vector<MaskOffset> cellRowMissingMovementMaskOffsets;
    std::vector<MaskOffset> cellRowAnyObjectMaskOffsets;
    std::vector<MaskOffset> cellRowAnyMovementMaskOffsets;
    bool needsObjectLineAllMasks = false;
    bool needsMovementLineAllMasks = false;
    int32_t layerCount = 1;
    int32_t objectCount = 0;
    int32_t backgroundId = -1;
    int32_t backgroundLayer = -1;
    std::string foregroundColor;
    std::string backgroundColor;
    GameMetadata metadata;
    std::vector<std::string> idDict;
    std::vector<std::string> glyphOrder;

    // Name-keyed mask tables. Sorted by name at load time so lookups are
    // binary-search. Each entry's mask lives in maskArena at `offset`,
    // width = wordCount unless noted.
    struct NamedMaskEntry { std::string name; MaskOffset offset; };
    std::vector<NamedMaskEntry> glyphMaskTable;
    std::vector<NamedMaskEntry> objectMaskTable;
    std::vector<NamedMaskEntry> synonymMaskTable;
    std::vector<NamedMaskEntry> aggregateMaskTable;
    std::vector<NamedMaskEntry> propertyMaskTable;

    std::vector<ObjectDef> objectsById;
    std::vector<std::vector<std::string>> collisionLayers;

    // layerMaskOffsets[layer] is the arena offset of the object-width mask
    // for that collision layer.
    std::vector<MaskOffset> layerMaskOffsets;

    bool playerMaskAggregate = false;
    MaskOffset playerMask = kNullMaskOffset;  // object-width mask; null means no player
    // Static-analysis-only facts recovered from source variants that JS keeps
    // for flow analysis but the native runtime skips because they can never
    // match at execution time.
    MaskOffset staticAnalysisExtraWrittenObjects = kNullMaskOffset;
    MaskOffset staticAnalysisExtraMovementMentionedObjects = kNullMaskOffset;
    bool hasStaticAnalysisExtraWrittenObjects = false;
    bool hasStaticAnalysisExtraMovementMentionedObjects = false;
    bool rigid = false;
    std::vector<bool> rigidGroups;
    std::vector<int32_t> rigidGroupIndexToGroupIndex;
    std::vector<int32_t> groupIndexToRigidGroupIndex;
    std::vector<int32_t> groupNumberToRigidGroupIndex;
    std::vector<std::vector<Rule>> rules;
    std::vector<std::vector<Rule>> lateRules;
    LoopPointTable loopPoint;
    LoopPointTable lateLoopPoint;
    std::vector<WinCondition> winConditions;
    std::vector<LevelTemplate> levels;
    std::map<std::string, int32_t> sfxEvents;
    std::vector<SoundMaskEntry> sfxCreationMasks;
    std::vector<SoundMaskEntry> sfxDestructionMasks;
    std::vector<std::vector<SoundMaskEntry>> sfxMovementMasks;
    std::vector<SoundMaskEntry> sfxMovementFailureMasks;
    const SpecializedRulegroupsBackend* specializedRulegroups = nullptr;
    const SpecializedFullTurnBackend* specializedFullTurn = nullptr;
    const SpecializedCompactTurnBackend* specializedCompactTurn = nullptr;
};

using Game = GameInformation;

inline bool gameHasRuleCommand(const Game& game, std::string_view commandName) {
    for (const auto* groups : {&game.rules, &game.lateRules}) {
        for (const auto& group : *groups) {
            for (const auto& rule : group) {
                for (const auto& command : rule.commands) {
                    if (command.name == commandName) return true;
                }
            }
        }
    }
    return false;
}

class ScopedMaskInterner {
public:
    explicit ScopedMaskInterner(Game& game, MaskInternSeed seed = MaskInternSeed::Empty);
    ~ScopedMaskInterner();

    ScopedMaskInterner(const ScopedMaskInterner&) = delete;
    ScopedMaskInterner& operator=(const ScopedMaskInterner&) = delete;

private:
    Game& game_;
    std::unique_ptr<MaskInternTable> table_;
};

MaskOffset storeMaskWords(Game& game, const MaskVector& words);

// Prepared lookahead belongs to one live session. Copying scratch (notably for
// solver siblings) deliberately drops it, while moves preserve reusable storage.
struct PreparedTurnCache {
    std::shared_ptr<void> value;
    const void* tag = nullptr;
    const void* owner = nullptr;
    PreparedTurnCache() = default;
    PreparedTurnCache(const PreparedTurnCache&) {}
    PreparedTurnCache& operator=(const PreparedTurnCache&) { value.reset(); tag = nullptr; owner = nullptr; return *this; }
    PreparedTurnCache(PreparedTurnCache&&) = default;
    PreparedTurnCache& operator=(PreparedTurnCache&&) = default;
    void reset() { value.reset(); tag = nullptr; owner = nullptr; }
};

// A generation belongs to one read-only candidate collection. Rule changes,
// movement, undo and level changes therefore cannot reuse an earlier result.
struct LinePreconditionCache {
    std::vector<uint32_t> tags;
    uint32_t generation = 0;
    LinePreconditionCache() = default;
    LinePreconditionCache(const LinePreconditionCache&) {}
    LinePreconditionCache& operator=(const LinePreconditionCache&) {
        tags.clear(); generation = 0; return *this;
    }
    LinePreconditionCache(LinePreconditionCache&&) = default;
    LinePreconditionCache& operator=(LinePreconditionCache&&) = default;
    uint32_t begin(size_t lineCount) {
        if (tags.size() < lineCount) tags.resize(lineCount, 0);
        generation += 2;
        if (generation == 0) {
            for (auto& tag : tags) tag = 0;
            generation = 2;
        }
        return generation;
    }
};

struct Scratch {
    PreparedTurnCache interpretedAgain;
    PreparedTurnCache compactAgain;
    MaskVector liveMovements;
    bool liveMovementsClean = false;
    MaskVector rowMasks;
    MaskVector columnMasks;
    MaskVector rowAllMasks;
    MaskVector columnAllMasks;
    MaskVector boardMask;
    MaskVector rowMovementMasks;
    MaskVector columnMovementMasks;
    MaskVector rowAllMovementMasks;
    MaskVector columnAllMovementMasks;
    MaskVector boardMovementMask;
    // Generated compact-turn code can maintain these counts to update
    // row/column/board object masks exactly after removals, avoiding dirty
    // row rescans in replacement-heavy kernels.
    std::vector<uint32_t> objectRowCounts;
    std::vector<uint32_t> objectColumnCounts;
    std::vector<uint32_t> objectBoardCounts;
    // Per-object cell presence bitsets for anchored rule scans. Layout is
    // object-major: objectCellBits[objectId * cellWordCount + word].
    std::vector<MaskWordUnsigned> objectCellBits;
    std::vector<uint32_t> objectCellCounts;
    int32_t objectCellBitTileCount = 0;
    bool objectCellIndexDirty = true;
    // Per-movement-bit cell presence bitsets for anchored generated scans.
    // Layout is movement-bit-major: movementCellBits[movementBit * cellWordCount + word].
    std::vector<MaskWordUnsigned> movementCellBits;
    std::vector<uint32_t> movementCellCounts;
    int32_t movementCellBitTileCount = 0;
    bool movementCellIndexDirty = true;
    // Incremental rebuildMasks tracking: `setCellObjects`/`setCellMovements`
    // OR new bits into the row/column/board masks directly. When bits are
    // *cleared* (old & ~new != 0) we cannot undo the OR without re-scanning
    // the row/column, so we mark that row/column dirty and `rebuildMasks`
    // rebuilds only the dirty ones. Sized to [height] / [width] in loadLevel.
    // A non-empty `dirtyObjectRows` etc. implies the corresponding board mask
    // is also stale (tracked via dirtyObjectBoard / dirtyMovementBoard).
    std::vector<uint8_t> dirtyObjectRows;
    std::vector<uint8_t> dirtyObjectColumns;
    std::vector<uint8_t> dirtyMovementRows;
    std::vector<uint8_t> dirtyMovementColumns;
    bool dirtyObjectBoard = true;
    bool dirtyMovementBoard = true;
    // Fast-path flag: if true, at least one row/col/board entry is dirty and
    // `rebuildMasks` must do work. Set whenever we mark something dirty,
    // cleared by `rebuildMasks` at the end of a clean rebuild.
    bool anyMasksDirty = true;
    MaskVector rigidGroupIndexMasks;
    MaskVector rigidMovementAppliedMasks;
    MaskVector pendingCreateMask;
    MaskVector pendingDestroyMask;
    MaskVector replacementObjectsClearScratch;
    MaskVector replacementObjectsSetScratch;
    MaskVector replacementMovementsClearScratch;
    MaskVector replacementMovementsSetScratch;
    MaskVector replacementObjectsScratch;
    MaskVector replacementMovementsScratch;
    MaskVector replacementOldObjectsScratch;
    MaskVector replacementOldMovementsScratch;
    MaskVector replacementCreatedScratch;
    MaskVector replacementDestroyedScratch;
    MaskVector replacementRigidMaskScratch;
    std::vector<int32_t> singleRowMatchScratch;
    std::vector<std::vector<int32_t>> multiRowMatchScratch;
    std::vector<uint8_t> queuedTileScratch;
    // Reused by generated compact turns in drain-again mode to avoid
    // allocating a fresh board snapshot for every solver edge.
    MaskVector turnStartObjectsScratch;
    std::map<std::string, int32_t> aggregateCaptures;
    std::map<std::string, std::optional<PropertyCapture>> propertyCaptures;
    MaskVector incrementalPriorObjects;
    MaskVector incrementalPriorMovements;
    MaskVector incrementalNextObjects;
    MaskVector incrementalNextMovements;
    bool incrementalPriorAllOnes = true;
    uint8_t currentInputMask = 0x3f;
    std::vector<uint8_t> ellipsisLinePossibleScratch;
    std::vector<int32_t> ellipsisMinConcreteSuffixScratch;
    std::vector<int32_t> ellipsisPositionsScratch;
    SimdBackend backend = SimdBackend::Scalar;
    mutable LinePreconditionCache linePreconditions;
};

// Invalidate all level-derived state without releasing reusable vector
// storage. Embedded callers reset scratch at level/restart/undo boundaries;
// retaining capacity avoids repeating a large burst of heap traffic on the
// first rule turn after each boundary.
inline void resetScratchForLevel(Scratch& scratch) {
    scratch.interpretedAgain.reset();
    scratch.compactAgain.reset();
    scratch.liveMovements.clear();
    scratch.liveMovementsClean = false;
    scratch.rowMasks.clear();
    scratch.columnMasks.clear();
    scratch.rowAllMasks.clear();
    scratch.columnAllMasks.clear();
    scratch.boardMask.clear();
    scratch.rowMovementMasks.clear();
    scratch.columnMovementMasks.clear();
    scratch.rowAllMovementMasks.clear();
    scratch.columnAllMovementMasks.clear();
    scratch.boardMovementMask.clear();
    scratch.objectRowCounts.clear();
    scratch.objectColumnCounts.clear();
    scratch.objectBoardCounts.clear();
    scratch.objectCellBits.clear();
    scratch.objectCellCounts.clear();
    scratch.objectCellBitTileCount = 0;
    scratch.objectCellIndexDirty = true;
    scratch.movementCellBits.clear();
    scratch.movementCellCounts.clear();
    scratch.movementCellBitTileCount = 0;
    scratch.movementCellIndexDirty = true;
    scratch.dirtyObjectRows.clear();
    scratch.dirtyObjectColumns.clear();
    scratch.dirtyMovementRows.clear();
    scratch.dirtyMovementColumns.clear();
    scratch.dirtyObjectBoard = true;
    scratch.dirtyMovementBoard = true;
    scratch.anyMasksDirty = true;
    scratch.rigidGroupIndexMasks.clear();
    scratch.rigidMovementAppliedMasks.clear();
    scratch.pendingCreateMask.clear();
    scratch.pendingDestroyMask.clear();
    scratch.replacementObjectsClearScratch.clear();
    scratch.replacementObjectsSetScratch.clear();
    scratch.replacementMovementsClearScratch.clear();
    scratch.replacementMovementsSetScratch.clear();
    scratch.replacementObjectsScratch.clear();
    scratch.replacementMovementsScratch.clear();
    scratch.replacementOldObjectsScratch.clear();
    scratch.replacementOldMovementsScratch.clear();
    scratch.replacementCreatedScratch.clear();
    scratch.replacementDestroyedScratch.clear();
    scratch.replacementRigidMaskScratch.clear();
    scratch.singleRowMatchScratch.clear();
    for (auto& row : scratch.multiRowMatchScratch) row.clear();
    scratch.queuedTileScratch.clear();
    scratch.turnStartObjectsScratch.clear();
    scratch.aggregateCaptures.clear();
    scratch.propertyCaptures.clear();
    scratch.incrementalPriorObjects.clear();
    scratch.incrementalPriorMovements.clear();
    scratch.incrementalNextObjects.clear();
    scratch.incrementalNextMovements.clear();
    scratch.incrementalPriorAllOnes = true;
    scratch.currentInputMask = 0x3f;
    scratch.ellipsisLinePossibleScratch.clear();
    scratch.ellipsisMinConcreteSuffixScratch.clear();
    scratch.ellipsisPositionsScratch.clear();
    scratch.backend = SimdBackend::Scalar;
}

struct UndoSnapshot {
    MetaGameState meta;
    PersistentLevelState levelState;
    MaskVector liveMovements;
    MaskVector rigidGroupIndexMasks;
    MaskVector rigidMovementAppliedMasks;
};

inline void MetaGameState::assignWithoutUndoHistory(const MetaGameState& source) {
    static_cast<MetaGameStateData&>(*this) = source;
    undoStack.clear();
}

struct LoadedGame {
    std::shared_ptr<const GameInformation> information;
    MetaGameState initialMetaGameState;
};

struct GameSession {
    std::shared_ptr<const GameInformation> game;
    MetaGameState meta;
    PersistentLevelState levelState;
    Scratch scratch;
};

using FullState = GameSession;

inline LevelDimensions currentLevelDimensions(const FullState& session) {
    return session.meta.levelDimensions;
}

inline int32_t currentLevelWidth(const FullState& session) {
    return session.meta.levelDimensions.width;
}

inline int32_t currentLevelHeight(const FullState& session) {
    return session.meta.levelDimensions.height;
}

struct TurnResult {
    ps_step_result core{};
    std::vector<ps_audio_event> audio;
    std::vector<ps_audio_event> uiAudio;
};

/// Build the derived object-cell index from cell-major board objects.
void transposeCellMajorToObjectMajor(
    const Game& game,
    int32_t width,
    int32_t height,
    const MaskVector& interpreterObjects,
    std::vector<MaskWordUnsigned>& objectCellBits,
    std::vector<uint32_t>* objectCellCounts = nullptr);

void setPersistentBoardObjectsFromCellMajor(FullState& session, const MaskVector& objects);
// Point a reusable (warm) session at `objects` - same game and dimensions -
// by rewriting only the cells that differ through setCellObjectsFromWords, so
// row/column/board masks, the object cell index and refcounts stay
// incremental; movements are cleared. Returns false, changing nothing, when
// the session's caches aren't built for these dimensions; callers then fall
// back to a full reset. Solvers use this when stepping many sibling states.
bool retargetSessionBoard(FullState& session, const MaskVector& objects);
void clearPersistentBoardObjects(FullState& session);

// Cooperative interruption of a turn in progress. A single turn can run for
// seconds (long `again` chains, rule groups looping); a solver past its
// deadline installs a check here, the rule engine polls it between rule
// groups, and a true result throws TurnInterrupted out of the turn. The
// session is then mid-turn and must be discarded or fully reset. Per thread;
// setTurnInterrupt(nullptr, nullptr) removes it (the default).
struct TurnInterrupted {};
using TurnInterruptCheck = bool (*)(void* context);
void setTurnInterrupt(TurnInterruptCheck check, void* context);

struct CompileResult {
    LoadedGame loadedGame;
    std::unique_ptr<Error> error;
};

std::unique_ptr<Error> loadGameFromJson(std::string_view jsonText, LoadedGame& outGame);
std::unique_ptr<FullState> createFullState(const LoadedGame& loadedGame);
std::unique_ptr<FullState> createFullStateWithLoadedLevelSeed(const LoadedGame& loadedGame, std::string loadedLevelSeed);
std::unique_ptr<FullState> createSession(const LoadedGame& loadedGame);
std::unique_ptr<FullState> createSessionWithLoadedLevelSeed(const LoadedGame& loadedGame, std::string loadedLevelSeed);
std::unique_ptr<Error> loadLevel(FullState& state, int32_t levelIndex);
std::unique_ptr<Error> advanceLevel(FullState& state);
bool restart(FullState& state);
bool undo(FullState& state);
uint64_t hashSession64(const FullState& state);
ps_hash128 hashSession128(const FullState& state);
uint64_t hashFullState64(const FullState& state);
ps_hash128 hashFullState128(const FullState& state);
std::string serializeTestString(const FullState& state);
std::string exportSnapshot(const FullState& state);
size_t listInputs(ps_input* output, size_t capacity);
ps_step_result step(FullState& state, ps_input input);
ps_step_result tick(FullState& state);
void settlePendingAgain(FullState& state);

enum class AgainPolicy {
    // Probe a prospective tick and yield only when it would visibly change the
    // state. This is the desktop player's historical behavior.
    Yield,
    // Legacy async spelling of Yield. Speculative vanilla probes still run.
    Defer,
    // Execute vanilla probes and all pending `again` ticks before returning.
    // RNG/checkpoint/history effects match repeated Yield calls.
    Drain,
};

struct TurnOptions {
    bool playableUndo = true;
    bool emitAudio = true;
    // Solver / analysis mode: suppress cosmetic outputs (message/sfx/etc.) and
    // ignore non-solver-relevant commands like checkpoint.
    bool solverMode = false;
    AgainPolicy againPolicy = AgainPolicy::Yield;
    // Restart initialization suppresses nested restarts; all level-start
    // passes suppress wins. Fresh initialization may restart once.
    bool ignoreRestartCommand = false;
    bool ignoreWin = false;
};

using RuntimeStepOptions = TurnOptions;

struct SpecializedRulegroupsForInterpretedTurnOutcome;
using SpecializedRulegroupsForInterpretedTurnFn = SpecializedRulegroupsForInterpretedTurnOutcome (*)(
    FullState& state,
    CommandState& commands,
    std::vector<bool>* bannedGroups
);

std::unique_ptr<Error> loadLevel(FullState& state, int32_t levelIndex, RuntimeStepOptions options);
std::unique_ptr<Error> loadLevelTemplate(FullState& state, const LevelTemplate& levelTemplate, int32_t levelIndex, RuntimeStepOptions options);
bool restart(FullState& state, RuntimeStepOptions options);

// Transitional wrappers retained while callers migrate to interpretedTurn/turn.
ps_step_result interpreterStep(FullState& state, ps_input input, RuntimeStepOptions options);
ps_step_result interpreterTick(FullState& state, RuntimeStepOptions options);
ps_step_result interpretedTurnWithSpecializedRulegroups(
    FullState& state,
    ps_input input,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
);
ps_step_result interpretedStepWithSpecializedRulegroups(
    FullState& state,
    ps_input input,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
);
ps_step_result interpretedTickWithSpecializedRulegroups(
    FullState& state,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
);

// Compatibility wrappers for generated code emitted before the rulegroup
// terminology rename.
ps_step_result interpretedTurnWithCompiledRuleGroups(
    FullState& state,
    ps_input input,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
);
ps_step_result interpreterStepWithCompiledRuleGroups(
    FullState& state,
    ps_input input,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
);
ps_step_result interpreterTickWithCompiledRuleGroups(
    FullState& state,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
);
ps_step_result interpretedTurn(FullState& state, ps_input input, RuntimeStepOptions options);
ps_step_result compiledCompactPrimaryTurn(FullState& state, ps_input input, RuntimeStepOptions options, bool* outHandled);

// Public/runtime compatibility wrappers. New internal code should prefer turn().
ps_step_result step(FullState& state, ps_input input, RuntimeStepOptions options);
ps_step_result turn(FullState& state, ps_input input, RuntimeStepOptions options);
ps_step_result tick(FullState& state, RuntimeStepOptions options);
void settlePendingAgain(FullState& state, RuntimeStepOptions options);

TurnResult turnResult(FullState& state, ps_input input, RuntimeStepOptions options);
std::unique_ptr<Error> benchmarkCloneHash(const FullState& state, uint32_t iterations, uint32_t threads, ps_benchmark_result& outResult);
enum class RuntimeCounterId {
    RulesVisited,
    RulesSkippedByMask,
    RuleGroupInvocations,
    RuleGroupPasses,
    RuleGroupConfirmationPasses,
    RuleGroupConfirmationRuleVisits,
    CandidateCellsTested,
    PatternTests,
    PatternMatches,
    ReplacementsAttempted,
    ReplacementsApplied,
    RowScans,
    EllipsisScans,
    MaskRebuildCalls,
    MaskRebuildDirtyCalls,
    MaskRebuildRows,
    MaskRebuildColumns,
    CompactTurnNativeCalls,
    CompactTurnBridgeCalls,
    CompactTurnSetupNs,
    CompactTurnEarlyRulesNs,
    CompactTurnMovementNs,
    CompactTurnLateRulesNs,
    CompactTurnWinNs,
    CompactTurnCanonicalizeNs,
    CompactTurnAgainProbeCalls,
    CompactTurnAgainProbeNs,
    CompactTurnBridgeCreateNs,
    CompactTurnBridgeMaterializeNs,
    CompactTurnBridgeTurnNs,
    CompactTurnBridgeCopybackNs,
    CompactTurnRuleMaskPrecheckPasses,
    CompactTurnRuleMaskPrecheckFailures,
    CompactTurnRuleApplyCalls,
    CompactTurnRuleApplyNoMatch,
    CompactTurnRuleApplyChanged,
    CompactTurnRebuildRuleDerivedStateCalls,
    CompactTurnRebuildRuleDerivedStateObjectsDirty,
    CompactTurnRebuildRuleDerivedStateMovementsDirty,
    CompactTurnSimpleReplacementFastPathCalls,
    CompactTurnSimpleReplacementFastPathNoops,
    CompactTurnSimpleReplacementFastPathChanges,
    MovementAnchorOverlapCellsScanned,
    MovementAnchorCollectionCellsScanned,
    MovementAnchorCollectionsUsed,
    MovementAnchorRuntimeMaskBuilds,
};
void setRuntimeCountersEnabled(bool enabled);
bool runtimeCountersEnabled();
uint64_t runtimeCounterNowNs();
void addRuntimeCounter(RuntimeCounterId id, uint64_t amount = 1);
void resetRuntimeCounters();
ps_runtime_counters snapshotRuntimeCounters();
bool inputSpecializationEnabled();
uint8_t inputSpecializationMaskForDirectionMask(int32_t directionMask);

} // namespace puzzlescript
