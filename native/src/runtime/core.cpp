#include "runtime/core.hpp"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <future>
#include <iostream>
#include <map>
#include <numeric>
#include <sstream>
#include <stdexcept>
#include <thread>
#include <tuple>
#include <unordered_map>

#include "simdjson.h" // vendored; will replace puzzlescript::json in Task 4
#include "runtime/compiled_rules.hpp"
#include "runtime/movement_fields.hpp"
#include "runtime/replacement_words.hpp"

#ifndef PS_INTERPRETER_TUNING
#define PS_INTERPRETER_TUNING 1
#endif

#ifndef PS_PATTERN_MATCH_KERNEL
#define PS_PATTERN_MATCH_KERNEL 0
#endif
#if (PS_PATTERN_MATCH_KERNEL > 0 && PS_PATTERN_MATCH_KERNEL <= 6) \
    || PS_PATTERN_MATCH_KERNEL == 9 || PS_PATTERN_MATCH_KERNEL == 10
#include "runtime/pattern_match_kernels.hpp"
#endif

namespace puzzlescript {
void runRulesOnLevelStart(FullState& session);
void runRulesOnLevelStart(FullState& session, RuntimeStepOptions options);
namespace {

thread_local TurnResult gThreadTurnResult;

void rebuildMasks(FullState& session);
void rebuildObjectCellIndex(FullState& session);
void markAllMasksDirty(FullState& session);
void markAllMovementMasksDirty(FullState& session);
void clearMovementState(FullState& session);
std::string toString(const json::Value& value);
std::vector<int32_t> parseIntVector(const json::Value& value);
std::vector<RuleCommand> parseRuleCommands(const json::Value& value);
LoopPointTable parseLoopPointTable(const json::Value& value);
std::map<std::string, int32_t> parseSoundEventMap(const json::Value& value);
SoundMaskEntry parseSoundMaskEntry(Game& game, const json::Value& value);
std::vector<SoundMaskEntry> parseSoundMaskEntries(Game& game, const json::Value& value);
std::vector<std::vector<SoundMaskEntry>> parseLayeredSoundMaskEntries(Game& game, const json::Value& value);
bool anyBitsInCommon(const MaskVector& lhs, const MaskVector& rhs);
bool anyBitsInCommon(const MaskWord* lhs, size_t lhsCount, const MaskWord* rhs, size_t rhsCount);
bool bitsSetInArray(const MaskWord* required, size_t requiredCount, const MaskWord* actual, size_t actualCount);
MaskVector getCellObjects(const FullState& session, int32_t tileIndex);
const MaskWord* getCellObjectsPtr(const FullState& session, int32_t tileIndex);
MaskVector getCellMovements(const FullState& session, int32_t tileIndex);
int32_t getShiftedMask5(const MaskVector& value, int32_t shift);
void clearShiftedMask5(MaskVector& value, int32_t shift);
void markMovementLayerClear(MaskVector& movementsClear, int32_t layerIndex);
void orMovementLayerClearMask(MaskVector& movementsClear, int32_t layerIndex);
void setShiftedMask5(MaskVector& value, int32_t shift, int32_t bits);
size_t objectCellWordCount(const FullState& session);
size_t movementCellWordCount(const FullState& session);
bool prepareMovementCellIndex(FullState& session);

inline const MaskWord* maskPtr(const Game& game, MaskOffset offset);
inline MaskVector arenaCopy(const Game& game, MaskOffset offset, uint32_t wordCount);

struct RuleApplyOutcome {
    bool matched = false;
    bool changed = false;
};

bool rowStillMatchesAt(const FullState& session, const std::vector<Pattern>& row, int32_t startIndex, int32_t delta);
bool maskWordsAllZero(const MaskWord* mask, size_t wordCount);

struct MovementResolveOutcome {
    bool moved = false;
    bool shouldUndo = false;
};

struct PreparedInterpretedTurn;

struct ExecuteTurnOptions {
    bool pushUndo = true;
    bool recordRestartUndo = true;
    bool emitAudio = true;
    bool solverMode = false;
    bool ignoreRestartCommand = false;
    bool ignoreWin = false;
    bool dontModify = false;
    bool probeAgain = true;
    bool* observedModification = nullptr;
    PreparedInterpretedTurn* prepare = nullptr;
    bool usePrepared = false;
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules = nullptr;
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules = nullptr;
};

// Compare/copy only metagame values: never copy the recursively stored undo
// history for lookahead. pendingAgain is the presentation of this very cache.
template <typename Meta>
auto preparedMetaValues(Meta& meta) {
    return std::tie(meta.currentLevelIndex, meta.currentLevelTarget,
        meta.titleScreen, meta.textMode, meta.titleMode, meta.titleSelection,
        meta.titleSelected, meta.messageSelected, meta.winning, meta.messageText,
        meta.loadedLevelSeed, meta.hasRandomState, meta.randomStateValid,
        meta.randomStateI, meta.randomStateJ, meta.randomStateS,
        meta.oldFlickscreenDat, meta.level.isMessage, meta.level.message,
        meta.level.lineNumber, meta.level.width, meta.level.height, meta.level.objects,
        meta.levelDimensions.width, meta.levelDimensions.height,
        meta.restart.objects, meta.restart.oldFlickscreenDat, meta.restart.isCheckpoint,
        meta.serializedLevel, meta.suppressRuleMessages,
        meta.messageRestartPending, meta.messageWinPending);
}
bool samePreparedRandomState(const RandomState& a, const RandomState& b) {
    return a.s == b.s && a.i == b.i && a.j == b.j && a.valid == b.valid;
}
struct PreparedInterpretedTurn {
    bool valid = false;
    std::shared_ptr<const Game> game;
    MetaGameState sourceMeta;
    size_t sourceUndoDepth = 0;
    PersistentLevelState source, prepared;
    MaskVector sourceMovements, movements, rigidGroups, rigidApplied, created, destroyed;
    bool movementsClean = false;
    bool seeded = false, ruleChanged = false, moved = false, lateChanged = false, modified = false;
    CommandState commands;
    TurnResult output;
    ExecuteTurnOptions options;

    bool matches(const FullState& session, const ExecuteTurnOptions& next) const {
        return valid && game == session.game
            && preparedMetaValues(sourceMeta) == preparedMetaValues(session.meta)
            && sourceUndoDepth == session.meta.undoStack.size()
            && source.board.objects == session.levelState.board.objects
            && samePreparedRandomState(source.rng, session.levelState.rng)
            && sourceMovements == session.scratch.liveMovements
            && options.recordRestartUndo == next.recordRestartUndo
            && options.emitAudio == next.emitAudio && options.solverMode == next.solverMode
            && options.ignoreRestartCommand == next.ignoreRestartCommand
            && options.ignoreWin == next.ignoreWin && options.probeAgain == next.probeAgain
            && options.applyEarlyRules == next.applyEarlyRules && options.applyLateRules == next.applyLateRules;
    }
};

struct RuntimeCounterStorage {
    std::atomic<uint64_t> rulesVisited{0};
    std::atomic<uint64_t> rulesSkippedByMask{0};
    std::atomic<uint64_t> ruleGroupInvocations{0};
    std::atomic<uint64_t> ruleGroupPasses{0};
    std::atomic<uint64_t> ruleGroupConfirmationPasses{0};
    std::atomic<uint64_t> ruleGroupConfirmationRuleVisits{0};
    std::atomic<uint64_t> candidateCellsTested{0};
    std::atomic<uint64_t> patternTests{0};
    std::atomic<uint64_t> patternMatches{0};
    std::atomic<uint64_t> replacementsAttempted{0};
    std::atomic<uint64_t> replacementsApplied{0};
    std::atomic<uint64_t> rowScans{0};
    std::atomic<uint64_t> ellipsisScans{0};
    std::atomic<uint64_t> maskRebuildCalls{0};
    std::atomic<uint64_t> maskRebuildDirtyCalls{0};
    std::atomic<uint64_t> maskRebuildRows{0};
    std::atomic<uint64_t> maskRebuildColumns{0};
    std::atomic<uint64_t> maskRebuildObjectRows{0};
    std::atomic<uint64_t> maskRebuildObjectColumns{0};
    std::atomic<uint64_t> maskRebuildMovementRows{0};
    std::atomic<uint64_t> maskRebuildMovementColumns{0};
    std::atomic<uint64_t> maskRebuildObjectRowCellsScanned{0};
    std::atomic<uint64_t> maskRebuildObjectColumnCellsScanned{0};
    std::atomic<uint64_t> maskRebuildMovementRowCellsScanned{0};
    std::atomic<uint64_t> maskRebuildMovementColumnCellsScanned{0};
    std::atomic<uint64_t> maskRebuildObjectCountFullRebuilds{0};
    std::atomic<uint64_t> maskRebuildObjectCountFullRebuildCellsScanned{0};
    std::atomic<uint64_t> maskRebuildObjectCountIndexRebuilds{0};
    std::atomic<uint64_t> maskRebuildObjectCountIndexBitsVisited{0};
    std::atomic<uint64_t> maskDirtyObjectCellsChanged{0};
    std::atomic<uint64_t> maskDirtyObjectBitsChanged{0};
    std::atomic<uint64_t> maskDirtyObjectBitsCleared{0};
    std::atomic<uint64_t> maskDirtyObjectMarks{0};
    std::atomic<uint64_t> maskDirtyObjectAddOnlyMarks{0};
    std::atomic<uint64_t> maskDirtyObjectClearMarks{0};
    std::atomic<uint64_t> maskDirtyObjectRefcountBitUpdates{0};
    std::atomic<uint64_t> maskDirtyObjectRefcountFallbacks{0};
    std::atomic<uint64_t> maskDirtyMovementCellsChanged{0};
    std::atomic<uint64_t> maskDirtyMovementBitsChanged{0};
    std::atomic<uint64_t> maskDirtyMovementBitsCleared{0};
    std::atomic<uint64_t> maskDirtyMovementMarks{0};
    std::atomic<uint64_t> maskDirtyMovementClearMarks{0};
    std::atomic<uint64_t> maskDirtyMovementLineAllMarks{0};
    std::atomic<uint64_t> specializedRulegroupAttempts{0};
    std::atomic<uint64_t> specializedRulegroupHits{0};
    std::atomic<uint64_t> specializedRulegroupFallbacks{0};
    std::atomic<uint64_t> specializedFullTurnAttempts{0};
    std::atomic<uint64_t> specializedFullTurnHits{0};
    std::atomic<uint64_t> specializedFullTurnFallbacks{0};
    std::atomic<uint64_t> compactTurnNativeCalls{0};
    std::atomic<uint64_t> compactTurnBridgeCalls{0};
    std::atomic<uint64_t> compactTurnSetupNs{0};
    std::atomic<uint64_t> compactTurnEarlyRulesNs{0};
    std::atomic<uint64_t> compactTurnMovementNs{0};
    std::atomic<uint64_t> compactTurnLateRulesNs{0};
    std::atomic<uint64_t> compactTurnWinNs{0};
    std::atomic<uint64_t> compactTurnCanonicalizeNs{0};
    std::atomic<uint64_t> compactTurnAgainProbeCalls{0};
    std::atomic<uint64_t> compactTurnAgainProbeNs{0};
    std::atomic<uint64_t> compactTurnBridgeCreateNs{0};
    std::atomic<uint64_t> compactTurnBridgeMaterializeNs{0};
    std::atomic<uint64_t> compactTurnBridgeTurnNs{0};
    std::atomic<uint64_t> compactTurnBridgeCopybackNs{0};
    std::atomic<uint64_t> compactTurnRuleMaskPrecheckPasses{0};
    std::atomic<uint64_t> compactTurnRuleMaskPrecheckFailures{0};
    std::atomic<uint64_t> compactTurnRuleApplyCalls{0};
    std::atomic<uint64_t> compactTurnRuleApplyNoMatch{0};
    std::atomic<uint64_t> compactTurnRuleApplyChanged{0};
    std::atomic<uint64_t> compactTurnRebuildRuleDerivedStateCalls{0};
    std::atomic<uint64_t> compactTurnRebuildRuleDerivedStateObjectsDirty{0};
    std::atomic<uint64_t> compactTurnRebuildRuleDerivedStateMovementsDirty{0};
    std::atomic<uint64_t> compactTurnSimpleReplacementFastPathCalls{0};
    std::atomic<uint64_t> compactTurnSimpleReplacementFastPathNoops{0};
    std::atomic<uint64_t> compactTurnSimpleReplacementFastPathChanges{0};
    std::atomic<uint64_t> movementAnchorOverlapCellsScanned{0};
    std::atomic<uint64_t> movementAnchorCollectionCellsScanned{0};
    std::atomic<uint64_t> movementAnchorCollectionsUsed{0};
    std::atomic<uint64_t> movementAnchorRuntimeMaskBuilds{0};
};

bool gRuntimeCountersEnabled = false;
RuntimeCounterStorage gRuntimeCounters;

inline void addCounter(std::atomic<uint64_t>& counter, uint64_t amount = 1) {
    if (gRuntimeCountersEnabled) {
        counter.fetch_add(amount, std::memory_order_relaxed);
    }
}

inline void addCounterUnchecked(std::atomic<uint64_t>& counter, uint64_t amount = 1) {
    counter.fetch_add(amount, std::memory_order_relaxed);
}

bool debugEnvFlag(const char* name) {
    const char* value = std::getenv(name);
    return value != nullptr && value[0] != '\0' && std::string_view(value) != "0";
}

std::optional<uint64_t> debugEnvUint64(const char* name) {
    const char* value = std::getenv(name);
    if (value == nullptr || value[0] == '\0') {
        return std::nullopt;
    }
    char* end = nullptr;
    const unsigned long long parsed = std::strtoull(value, &end, 10);
    if (end == value) {
        return std::nullopt;
    }
    return static_cast<uint64_t>(parsed);
}

// Tuned on the simulation corpus: one mask word of set bits was the point
// where dense block transposes consistently beat sparse scattering.
constexpr uint32_t kObjectCellDenseThreshold = kMaskWordBits;
constexpr uint32_t kObjectCellDenseMinRows = 16;
constexpr uint32_t kObjectCellDenseMinObjectBits = 8;

struct DebugConfig {
    bool rigid = debugEnvFlag("PS_DEBUG_RIGID");
    bool again = debugEnvFlag("PS_DEBUG_AGAIN");
    bool random = debugEnvFlag("PS_DEBUG_RANDOM");
    bool rules = debugEnvFlag("PS_DEBUG_RULES");
    bool moves = debugEnvFlag("PS_DEBUG_MOVES");
    bool audio = debugEnvFlag("PS_DEBUG_AUDIO");
    std::optional<uint64_t> randomBoardHash = debugEnvUint64("PS_DEBUG_RANDOM_BOARD_HASH");
    std::optional<uint64_t> randomSessionHash = debugEnvUint64("PS_DEBUG_RANDOM_SESSION_HASH");
    std::string randomSubstring = [] {
        const char* value = std::getenv("PS_DEBUG_RANDOM_SUBSTRING");
        return value == nullptr ? std::string{} : std::string(value);
    }();
    bool ruleLinesUnrestricted = true;
    std::vector<int32_t> ruleLines = [] {
        std::vector<int32_t> lines;
        const char* value = std::getenv("PS_DEBUG_RULE_LINES");
        if (value == nullptr || value[0] == '\0') {
            return lines;
        }
        std::stringstream stream(value);
        std::string token;
        while (std::getline(stream, token, ',')) {
            if (token.empty()) {
                continue;
            }
            try {
                lines.push_back(std::stoi(token));
            } catch (const std::exception&) {
                continue;
            }
        }
        return lines;
    }();

    DebugConfig() {
        ruleLinesUnrestricted = ruleLines.empty();
    }
};

const DebugConfig& debugConfig() {
    static const DebugConfig config;
    return config;
}

const json::Value& requireField(const json::Value::Object& object, std::string_view key) {
    const auto it = object.find(std::string(key));
    if (it == object.end()) {
        throw json::ParseError("Missing required field: " + std::string(key));
    }
    return it->second;
}

int32_t toInt(const json::Value& value) {
    if (value.isInteger()) {
        return static_cast<int32_t>(value.asInteger());
    }
    if (value.isDouble()) {
        return static_cast<int32_t>(value.asDouble());
    }
    if (value.isBool()) {
        return value.asBool() ? 1 : 0;
    }
    if (value.isNull()) {
        return 0;
    }
    if (value.isString()) {
        return static_cast<int32_t>(std::stoi(value.asString()));
    }
    throw json::ParseError("Expected integer-compatible JSON value");
}

MaskWord toMaskWord(const json::Value& value) {
    if (value.isInteger()) {
        return static_cast<MaskWord>(value.asInteger());
    }
    if (value.isDouble()) {
        return static_cast<MaskWord>(value.asDouble());
    }
    if (value.isBool()) {
        return value.asBool() ? static_cast<MaskWord>(1) : static_cast<MaskWord>(0);
    }
    if (value.isNull()) {
        return 0;
    }
    if (value.isString()) {
        return static_cast<MaskWord>(std::stoll(value.asString()));
    }
    throw json::ParseError("Expected mask-word-compatible JSON value");
}

bool toBool(const json::Value& value) {
    return value.isBool() ? value.asBool() : toInt(value) != 0;
}

bool anyBitsSet(const std::vector<int32_t>& value) {
    return std::any_of(value.begin(), value.end(), [](int32_t word) { return word != 0; });
}

#if PS_MASK_WORD_BITS == 64
bool anyBitsSet(const MaskVector& value) {
    return std::any_of(value.begin(), value.end(), [](MaskWord word) { return word != 0; });
}
#endif

inline bool anyBitsSet(const int32_t* value, size_t count) {
    for (size_t i = 0; i < count; ++i) {
        if (value[i] != 0) return true;
    }
    return false;
}

#if PS_MASK_WORD_BITS == 64
inline bool anyBitsSet(const MaskWord* value, size_t count) {
    for (size_t i = 0; i < count; ++i) {
        if (value[i] != 0) return true;
    }
    return false;
}
#endif

bool commandQueueContains(const CommandState& state, std::string_view command) {
    if (command == "again") return state.hasAgain;
    if (command == "cancel") return state.hasCancel;
    if (command == "checkpoint") return state.hasCheckpoint;
    if (command == "message") return state.hasMessage;
    if (command == "restart") return state.hasRestart;
    if (command == "win") return state.hasWin;
    return std::any_of(state.queue.begin(), state.queue.end(), [command](const std::string& queued) {
        return queued == command;
    });
}

void clearCommandQueue(CommandState& state) {
    state.queue.clear();
    state.messageText.clear();
    state.hasAgain = false;
    state.hasCancel = false;
    state.hasCheckpoint = false;
    state.hasMessage = false;
    state.hasRestart = false;
    state.hasWin = false;
}

void markCommandQueued(CommandState& state, std::string_view command) {
    if (command == "again") {
        state.hasAgain = true;
    } else if (command == "cancel") {
        state.hasCancel = true;
    } else if (command == "checkpoint") {
        state.hasCheckpoint = true;
    } else if (command == "message") {
        state.hasMessage = true;
    } else if (command == "restart") {
        state.hasRestart = true;
    } else if (command == "win") {
        state.hasWin = true;
    }
}

void appendCommandIfMissing(CommandState& state, std::string_view command) {
    if (commandQueueContains(state, command)) {
        return;
    }
    state.queue.emplace_back(command);
    markCommandQueued(state, command);
}

bool rigidDebugEnabled() {
    return debugConfig().rigid;
}

void rigidDebugLog(const std::string& message) {
    if (rigidDebugEnabled()) {
        std::cerr << "[rigid] " << message << '\n';
    }
}

bool againDebugEnabled() {
    return debugConfig().again;
}

void againDebugLog(const std::string& message) {
    if (againDebugEnabled()) {
        std::cerr << "[again] " << message << '\n';
    }
}

bool randomDebugEnabled() {
    return debugConfig().random;
}

void randomDebugLog(const std::string& message) {
    if (randomDebugEnabled()) {
        std::cerr << "[random] " << message << '\n';
    }
}

bool ruleDebugEnabled() {
    return debugConfig().rules;
}

bool ruleDebugLineFilterMatches(int32_t lineNumber) {
    if (!ruleDebugEnabled()) {
        return false;
    }
    const DebugConfig& config = debugConfig();
    if (config.ruleLinesUnrestricted) {
        return true;
    }
    return std::find(config.ruleLines.begin(), config.ruleLines.end(), lineNumber) != config.ruleLines.end();
}

void ruleDebugLog(const std::string& message) {
    if (ruleDebugEnabled()) {
        std::cerr << "[rules] " << message << '\n';
    }
}

bool movementDebugEnabled() {
    return debugConfig().moves;
}

void movementDebugLog(const std::string& message) {
    if (movementDebugEnabled()) {
        std::cerr << "[moves] " << message << '\n';
    }
}

bool audioDebugEnabled() {
    return debugConfig().audio;
}

void audioDebugLog(const std::string& message) {
    if (audioDebugEnabled()) {
        std::cerr << "[audio] " << message << '\n';
    }
}

bool incrementalPruneEnabled() {
    static const bool enabled = [] {
        const char* value = std::getenv("PUZZLESCRIPT_INCREMENTAL_PRUNE");
        return value == nullptr || value[0] == '\0' || std::strcmp(value, "0") != 0;
    }();
    return enabled;
}

std::optional<uint64_t> randomDebugBoardHashFilter() {
    return debugConfig().randomBoardHash;
}

std::optional<uint64_t> randomDebugSessionHashFilter() {
    return debugConfig().randomSessionHash;
}

std::string_view randomDebugSubstringFilter() {
    return debugConfig().randomSubstring;
}

void appendAudioEvent(TurnResult& out, int32_t seed, const char* kind) {
    const std::string_view kindView = kind == nullptr ? std::string_view{} : std::string_view(kind);
    // JS dedupes movement audio seeds within each canmove/cantmove list.
    if (kindView == "canmove" || kindView == "cantmove") {
        const auto duplicate = std::find_if(out.audio.begin(), out.audio.end(), [seed, kindView](const ps_audio_event& event) {
            const std::string_view eventKind = event.kind == nullptr ? std::string_view{} : std::string_view(event.kind);
            return event.seed == seed && eventKind == kindView;
        });
        if (duplicate != out.audio.end()) {
            return;
        }
    }
    if (audioDebugEnabled()) {
        std::cerr << "[audio] emit seed=" << seed << " kind=" << kindView << '\n';
    }
    out.audio.push_back(ps_audio_event{seed, kind});
}

void appendUiAudioEvent(TurnResult& out, int32_t seed, const char* kind) {
    out.uiAudio.push_back(ps_audio_event{seed, kind});
}

int audioEventPriority(const ps_audio_event& event) {
    const std::string_view kind = event.kind == nullptr ? std::string_view{} : std::string_view(event.kind);
    if (kind == "cantmove") {
        return 0;
    }
    if (kind == "canmove") {
        return 1;
    }
    if (kind == "create") {
        return 2;
    }
    if (kind == "destroy") {
        return 3;
    }
    return 4;
}

void sortAudioEvents(TurnResult& out) {
    std::stable_sort(out.audio.begin(), out.audio.end(), [](const ps_audio_event& lhs, const ps_audio_event& rhs) {
        return audioEventPriority(lhs) < audioEventPriority(rhs);
    });
}

void clearAudioEventsByKind(TurnResult& out, std::string_view kind) {
    out.audio.erase(
        std::remove_if(out.audio.begin(), out.audio.end(), [kind](const ps_audio_event& event) {
            return kind == event.kind;
        }),
        out.audio.end());
}

void tryPlaySimpleSound(FullState& session, TurnResult& out, std::string_view soundName) {
    const auto it = session.game->sfxEvents.find(std::string(soundName));
    if (it == session.game->sfxEvents.end()) {
        return;
    }
    // In the JS engine, these UI-ish "simple sounds" call playSound(seed, true),
    // which explicitly does NOT record the seed in the sound history (used by tests).
    // The native trace suite expects the same behavior: do not emit these as test audio events.
    appendUiAudioEvent(out, it->second, "ui");
}

void tryPlayCommandSound(FullState& session, TurnResult& out, std::string_view soundName) {
    const auto it = session.game->sfxEvents.find(std::string(soundName));
    if (it == session.game->sfxEvents.end()) {
        return;
    }
    // Rule-command sfx uses playSound(seed, true) in JS — not recorded in soundHistory.
    appendUiAudioEvent(out, it->second, "sfx");
}

void processOutputCommands(FullState& session, TurnResult& out, const CommandState& commands, bool suppressMessages = false, bool emitAudio = true) {
    for (const auto& command : commands.queue) {
        if (command == "message") {
            if (suppressMessages || session.meta.suppressRuleMessages) {
                continue;
            }
            session.meta.messageText = commands.messageText;
            session.meta.textMode = true;
            session.meta.titleScreen = false;
            session.meta.messageSelected = false;
            if (emitAudio) {
                tryPlaySimpleSound(session, out, "showmessage");
            }
        } else if (command.size() >= 3 && command[0] == 's' && command[1] == 'f' && command[2] == 'x') {
            if (emitAudio) {
                tryPlayCommandSound(session, out, command);
            }
        }
    }
}

void accumulateMask(std::vector<int32_t>& target, const std::vector<int32_t>& source) {
    if (target.size() < source.size()) {
        target.resize(source.size(), 0);
    }
    for (size_t index = 0; index < source.size(); ++index) {
        target[index] |= source[index];
    }
}

#if PS_MASK_WORD_BITS == 64
void accumulateMask(MaskVector& target, const MaskVector& source) {
    if (target.size() < source.size()) {
        target.resize(source.size(), 0);
    }
    for (size_t index = 0; index < source.size(); ++index) {
        target[index] |= source[index];
    }
}
#endif

void accumulateMaskWords(MaskVector& target, const MaskWord* source, size_t sourceSize) {
    if (target.size() < sourceSize) {
        target.resize(sourceSize, 0);
    }
    for (size_t index = 0; index < sourceSize; ++index) {
        target[index] |= source[index];
    }
}

std::string describeObjects(const FullState& session, const MaskVector& mask) {
    std::ostringstream stream;
    bool emitted = false;
    for (int32_t objectId = 0; objectId < session.game->objectCount; ++objectId) {
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        if (word >= mask.size() || (mask[static_cast<size_t>(word)] & maskBit(static_cast<uint32_t>(objectId))) == 0) {
            continue;
        }
        if (!emitted) {
            stream << "[";
        } else {
            stream << ",";
        }
        emitted = true;
        if (static_cast<size_t>(objectId) < session.game->objectsById.size()
            && !session.game->objectsById[static_cast<size_t>(objectId)].name.empty()) {
            stream << session.game->objectsById[static_cast<size_t>(objectId)].name;
        } else {
            stream << "#" << objectId;
        }
    }
    if (!emitted) {
        return "[]";
    }
    stream << "]";
    return stream.str();
}

std::string describeMovements(const FullState& session, const MaskVector& mask) {
    std::ostringstream stream;
    bool emitted = false;
    auto dirName = [](int32_t directionMask) -> const char* {
        switch (directionMask) {
            case 1: return "up";
            case 2: return "down";
            case 4: return "left";
            case 8: return "right";
            case 16: return "action";
            default: return "?";
        }
    };
    for (int32_t layer = 0; layer < session.game->layerCount; ++layer) {
        const int32_t directionMask = getShiftedMask5(mask, 5 * layer);
        if (directionMask == 0) {
            continue;
        }
        if (!emitted) {
            stream << "[";
        } else {
            stream << ",";
        }
        emitted = true;
        stream << "layer=" << layer << ":" << dirName(directionMask);
    }
    if (!emitted) {
        return "[]";
    }
    stream << "]";
    return stream.str();
}

std::string formatMatchList(const std::vector<int32_t>& matches, int32_t height, size_t limit = 8) {
    std::ostringstream stream;
    stream << "[";
    for (size_t index = 0; index < matches.size() && index < limit; ++index) {
        if (index > 0) {
            stream << ",";
        }
        const int32_t tileIndex = matches[index];
        stream << tileIndex << "@(" << (tileIndex / height) << "," << (tileIndex % height) << ")";
    }
    if (matches.size() > limit) {
        stream << ",...";
    }
    stream << "]";
    return stream.str();
}

void dumpActiveMovements(const FullState& session, std::string_view label) {
    if (!movementDebugEnabled()) {
        return;
    }
    std::ostringstream header;
    header << std::string(label) << " hash=" << hashFullState64(session);
    movementDebugLog(header.str());
    const int32_t tileCount = currentLevelWidth(session) * currentLevelHeight(session);
    for (int32_t tileIndex = 0; tileIndex < tileCount; ++tileIndex) {
        const MaskVector movementMask = getCellMovements(session, tileIndex);
        if (!anyBitsSet(movementMask)) {
            continue;
        }
        const int32_t x = tileIndex / currentLevelHeight(session);
        const int32_t y = tileIndex % currentLevelHeight(session);
        std::ostringstream line;
        line << "tile=(" << x << "," << y << ")"
             << " objects=" << describeObjects(session, getCellObjects(session, tileIndex))
             << " movements=" << describeMovements(session, movementMask);
        movementDebugLog(line.str());
    }
}

void queueRuleCommands(const Rule& rule, CommandState& state) {
    if (rule.commands.empty()) {
        return;
    }

    const bool preexistingCancel = commandQueueContains(state, "cancel");
    const bool preexistingRestart = commandQueueContains(state, "restart");
    bool currentRuleCancel = false;
    bool currentRuleRestart = false;

    for (const auto& command : rule.commands) {
        const std::string& commandName = command.name;
        if (commandName == "cancel") {
            currentRuleCancel = true;
        } else if (commandName == "restart") {
            currentRuleRestart = true;
        }
    }

    if (preexistingCancel) {
        return;
    }
    if (preexistingRestart && !currentRuleCancel) {
        return;
    }
    if (currentRuleCancel || currentRuleRestart) {
        clearCommandQueue(state);
    }

    for (const auto& command : rule.commands) {
        const std::string& commandName = command.name;
        appendCommandIfMissing(state, commandName);
        if (commandName == "message" && command.argument.has_value()) {
            state.messageText = *command.argument;
        }
    }
}

void tryPlayMaskSounds(FullState& session, TurnResult& out, const std::vector<SoundMaskEntry>& entries, const MaskVector& changedMask, const char* kind) {
    if (entries.empty() || !anyBitsSet(changedMask)) {
        return;
    }
    if (audioDebugEnabled()) {
        std::ostringstream stream;
        stream << "kind=" << kind << " changed=" << describeObjects(session, changedMask);
        audioDebugLog(stream.str());
    }
    const Game& game = *session.game;
    const uint32_t wordCount = game.wordCount;
    for (const auto& entry : entries) {
        const MaskWord* entryMask = maskPtr(game, entry.objectMask);
        if (entryMask == nullptr) continue;
        if (anyBitsInCommon(changedMask.data(), changedMask.size(), entryMask, wordCount)) {
            if (audioDebugEnabled()) {
                const MaskVector entryMaskCopy = arenaCopy(game, entry.objectMask, wordCount);
                std::ostringstream stream;
                stream << "matched kind=" << kind
                       << " seed=" << entry.seed
                       << " mask=" << describeObjects(session, entryMaskCopy);
                audioDebugLog(stream.str());
            }
            appendAudioEvent(out, entry.seed, kind);
        }
    }
}

void seedRandomState(RandomState& state, std::string_view seed) {
    for (int idx = 0; idx < 256; ++idx) {
        state.s[static_cast<size_t>(idx)] = static_cast<uint8_t>(idx);
    }
    state.i = 0;
    state.j = 0;
    state.valid = !seed.empty();
    if (!state.valid) {
        return;
    }

    std::vector<uint8_t> input;
    input.reserve(seed.size());
    for (unsigned char ch : seed) {
        input.push_back(ch);
    }
    if (input.empty()) {
        state.valid = false;
        return;
    }

    uint32_t j = 0;
    for (size_t idx = 0; idx < state.s.size(); ++idx) {
        j = (j + state.s[idx] + input[idx % input.size()]) % 256;
        std::swap(state.s[idx], state.s[static_cast<size_t>(j)]);
    }
}

uint8_t nextRandomByte(RandomState& state) {
    state.i = static_cast<uint8_t>((state.i + 1) % 256);
    state.j = static_cast<uint8_t>((state.j + state.s[static_cast<size_t>(state.i)]) % 256);
    std::swap(state.s[static_cast<size_t>(state.i)], state.s[static_cast<size_t>(state.j)]);
    const uint8_t index = static_cast<uint8_t>((state.s[static_cast<size_t>(state.i)] + state.s[static_cast<size_t>(state.j)]) % 256);
    return state.s[static_cast<size_t>(index)];
}

double randomUniform(RandomState& state) {
    // The first six bytes fit exactly in a double. Round only after the
    // seventh, matching the original sequence including halfway cases.
    uint64_t output = 0;
    for (int idx = 0; idx < 7; ++idx) {
        output = (output << 8) | nextRandomByte(state);
    }
    return static_cast<double>(output) / (std::pow(2.0, 56.0) - 1.0);
}

std::vector<int32_t> previewRandomBytes(const RandomState& state, int count) {
    RandomState probe = state;
    std::vector<int32_t> bytes;
    bytes.reserve(static_cast<size_t>(std::max(count, 0)));
    for (int idx = 0; idx < count; ++idx) {
        bytes.push_back(static_cast<int32_t>(nextRandomByte(probe)));
    }
    return bytes;
}

bool anyBitsInCommon(const std::vector<int32_t>& lhs, const std::vector<int32_t>& rhs) {
    const size_t count = std::min(lhs.size(), rhs.size());
    for (size_t index = 0; index < count; ++index) {
        if ((lhs[index] & rhs[index]) != 0) {
            return true;
        }
    }
    return false;
}

#if PS_MASK_WORD_BITS == 64
bool anyBitsInCommon(const MaskVector& lhs, const MaskVector& rhs) {
    const size_t count = std::min(lhs.size(), rhs.size());
    for (size_t index = 0; index < count; ++index) {
        if ((lhs[index] & rhs[index]) != 0) {
            return true;
        }
    }
    return false;
}
#endif

// Raw-pointer overload so arena-stored masks can be checked without
// materializing a std::vector<int32_t>.
bool anyBitsInCommon(const int32_t* lhs, size_t lhsCount, const int32_t* rhs, size_t rhsCount) {
    const size_t count = std::min(lhsCount, rhsCount);
    for (size_t index = 0; index < count; ++index) {
        if ((lhs[index] & rhs[index]) != 0) {
            return true;
        }
    }
    return false;
}

#if PS_MASK_WORD_BITS == 64
bool anyBitsInCommon(const MaskWord* lhs, size_t lhsCount, const MaskWord* rhs, size_t rhsCount) {
    const size_t count = std::min(lhsCount, rhsCount);
    for (size_t index = 0; index < count; ++index) {
        if ((lhs[index] & rhs[index]) != 0) {
            return true;
        }
    }
    return false;
}

bool anyBitsInCommon(const int32_t* lhs, size_t lhsCount, const MaskWord* rhs, size_t rhsCount) {
    const size_t count = std::min(lhsCount, rhsCount);
    for (size_t index = 0; index < count; ++index) {
        if ((static_cast<MaskWord>(lhs[index]) & rhs[index]) != 0) {
            return true;
        }
    }
    return false;
}

bool anyBitsInCommon(const MaskWord* lhs, size_t lhsCount, const int32_t* rhs, size_t rhsCount) {
    const size_t count = std::min(lhsCount, rhsCount);
    for (size_t index = 0; index < count; ++index) {
        if ((lhs[index] & static_cast<MaskWord>(rhs[index])) != 0) {
            return true;
        }
    }
    return false;
}
#endif

bool bitsSetInArray(const std::vector<int32_t>& required, const int32_t* actual, size_t actualCount) {
    const size_t count = std::min(required.size(), actualCount);
    for (size_t index = 0; index < count; ++index) {
        if ((actual[index] & required[index]) != required[index]) {
            return false;
        }
    }
    for (size_t index = count; index < required.size(); ++index) {
        if (required[index] != 0) {
            return false;
        }
    }
    return true;
}

// Arena-pointer variant: required and actual both provided as raw pointers
// with their own word counts. Used after Rule/Pattern mask migration so we
// do not have to materialize per-row BitVectors just to compare bits.
bool bitsSetInArray(const int32_t* required, size_t requiredCount, const int32_t* actual, size_t actualCount) {
    const size_t count = std::min(requiredCount, actualCount);
    for (size_t index = 0; index < count; ++index) {
        if ((actual[index] & required[index]) != required[index]) {
            return false;
        }
    }
    for (size_t index = count; index < requiredCount; ++index) {
        if (required[index] != 0) {
            return false;
        }
    }
    return true;
}

#if PS_MASK_WORD_BITS == 64
bool bitsSetInArray(const MaskWord* required, size_t requiredCount, const MaskWord* actual, size_t actualCount) {
    if (required == nullptr) {
        return true;
    }
    const size_t count = std::min(requiredCount, actualCount);
    for (size_t index = 0; index < count; ++index) {
        if ((actual[index] & required[index]) != required[index]) {
            return false;
        }
    }
    for (size_t index = count; index < requiredCount; ++index) {
        if (required[index] != 0) {
            return false;
        }
    }
    return true;
}

bool bitsSetInArray(const MaskWord* required, size_t requiredCount, const int32_t* actual, size_t actualCount) {
    if (required == nullptr) {
        return true;
    }
    const size_t count = std::min(requiredCount, actualCount);
    for (size_t index = 0; index < count; ++index) {
        if ((static_cast<MaskWord>(actual[index]) & required[index]) != required[index]) {
            return false;
        }
    }
    for (size_t index = count; index < requiredCount; ++index) {
        if (required[index] != 0) {
            return false;
        }
    }
    return true;
}
#endif

bool bitsSetInArray(const std::vector<int32_t>& required, const std::vector<int32_t>& actual) {
    const size_t count = std::min(required.size(), actual.size());
    for (size_t index = 0; index < count; ++index) {
        if ((actual[index] & required[index]) != required[index]) {
            return false;
        }
    }
    for (size_t index = count; index < required.size(); ++index) {
        if (required[index] != 0) {
            return false;
        }
    }
    return true;
}

#if PS_MASK_WORD_BITS == 64
bool bitsSetInArray(const MaskVector& required, const MaskVector& actual) {
    const size_t count = std::min(required.size(), actual.size());
    for (size_t index = 0; index < count; ++index) {
        if ((actual[index] & required[index]) != required[index]) {
            return false;
        }
    }
    for (size_t index = count; index < required.size(); ++index) {
        if (required[index] != 0) {
            return false;
        }
    }
    return true;
}
#endif

std::string toString(const json::Value& value) {
    if (value.isString()) {
        return value.asString();
    }
    if (value.isInteger()) {
        return std::to_string(value.asInteger());
    }
    if (value.isDouble()) {
        return std::to_string(value.asDouble());
    }
    if (value.isBool()) {
        return value.asBool() ? "true" : "false";
    }
    if (value.isNull()) {
        return "";
    }
    throw json::ParseError("Expected string-compatible JSON value");
}

std::vector<int32_t> parseIntVector(const json::Value& value) {
    std::vector<int32_t> result;
    for (const auto& entry : value.asArray()) {
        result.push_back(toInt(entry));
    }
    return result;
}

MaskVector parseMaskVector(const json::Value& value) {
    MaskVector result;
    for (const auto& entry : value.asArray()) {
        result.push_back(toMaskWord(entry));
    }
    return result;
}

std::vector<int32_t> objectIdsFromMask(const MaskVector& words, int32_t objectCount) {
    std::vector<int32_t> ids;
    for (uint32_t word = 0; word < words.size(); ++word) {
        MaskWordUnsigned bits = static_cast<MaskWordUnsigned>(words[static_cast<size_t>(word)]);
        while (bits != 0) {
            const int32_t bit = maskWordCountTrailingZeros(bits);
            const int32_t objectId = static_cast<int32_t>(word) * static_cast<int32_t>(kMaskWordBits) + bit;
            if (objectId < objectCount) {
                ids.push_back(objectId);
            }
            bits &= bits - 1;
        }
    }
    return ids;
}

[[maybe_unused]] inline MaskRef maskAt(const Game& game, MaskOffset offset) {
    return MaskRef{ game.maskArena.data() + offset };
}

[[maybe_unused]] inline MaskMut maskAt(Game& game, MaskOffset offset) {
    return MaskMut{ game.maskArena.data() + offset };
}

[[maybe_unused]] inline bool anyBitsSet(MaskRef m, uint32_t wordCount) {
    for (uint32_t w = 0; w < wordCount; ++w) {
        if (m.data[w] != 0) return true;
    }
    return false;
}

[[maybe_unused]] inline bool anyBitsInCommon(MaskRef a, MaskRef b, uint32_t wordCount) {
    for (uint32_t w = 0; w < wordCount; ++w) {
        if ((a.data[w] & b.data[w]) != 0) return true;
    }
    return false;
}

// Copy `wordCount` arena words starting at `offset` into a newly-allocated
// std::vector<int32_t>. Used at call sites that need a mutable copy of a mask
// (e.g. `std::vector<int32_t> objectsClear = replacement.objectsClear;` patterns where
// the callee modifies the copy). `kNullMaskOffset` yields an empty vector.
inline MaskVector arenaCopy(const Game& game, MaskOffset offset, uint32_t wordCount) {
    if (offset == kNullMaskOffset || wordCount == 0) return {};
    const MaskWord* begin = game.maskArena.data() + offset;
    return MaskVector(begin, begin + wordCount);
}

// Check whether any bit is set in the masked `wordCount` arena words starting
// at `offset`. `kNullMaskOffset` returns false.
inline bool arenaAnyBitsSet(const Game& game, MaskOffset offset, uint32_t wordCount) {
    if (offset == kNullMaskOffset) return false;
    const MaskWord* data = game.maskArena.data() + offset;
    for (uint32_t w = 0; w < wordCount; ++w) {
        recordMaskArenaAccess(data + w);
        if (data[w] != 0) return true;
    }
    return false;
}

// Return a raw pointer to the first word of an arena-stored mask, or nullptr
// if the offset is null.
inline const MaskWord* maskPtr(const Game& game, MaskOffset offset) {
    if (offset == kNullMaskOffset) return nullptr;
    const MaskWord* ptr = game.maskArena.data() + offset;
    recordMaskArenaAccess(ptr);
    return ptr;
}

// Binary-search a sorted NamedMaskEntry table by name. Returns
// kNullMaskOffset if not found.
inline MaskOffset lookupNamedMask(const std::vector<Game::NamedMaskEntry>& table,
                                  const std::string& name) {
    auto it = std::lower_bound(table.begin(), table.end(), name,
        [](const Game::NamedMaskEntry& entry, const std::string& n) { return entry.name < n; });
    if (it == table.end() || it->name != name) return kNullMaskOffset;
    return it->offset;
}

std::vector<RuleCommand> parseRuleCommands(const json::Value& value) {
    std::vector<RuleCommand> result;
    if (!value.isArray()) {
        return result;
    }
    result.reserve(value.asArray().size());
    for (const auto& commandValue : value.asArray()) {
        if (!commandValue.isArray() || commandValue.asArray().empty()) {
            continue;
        }
        RuleCommand command;
        const auto& commandArray = commandValue.asArray();
        command.name = toString(commandArray[0]);
        if (commandArray.size() > 1 && !commandArray[1].isNull()) {
            command.argument = toString(commandArray[1]);
        }
        result.push_back(std::move(command));
    }
    return result;
}

std::vector<std::string> parseStringVector(const json::Value& value) {
    std::vector<std::string> result;
    for (const auto& entry : value.asArray()) {
        result.push_back(toString(entry));
    }
    return result;
}

std::vector<bool> parseBoolVector(const json::Value& value) {
    std::vector<bool> result;
    for (const auto& entry : value.asArray()) {
        result.push_back(toBool(entry));
    }
    return result;
}

LoopPointTable parseLoopPointTable(const json::Value& value) {
    LoopPointTable table;
    if (value.isArray()) {
        table.entries.resize(value.asArray().size());
        for (size_t index = 0; index < value.asArray().size(); ++index) {
            const auto& entry = value.asArray()[index];
            if (!entry.isNull()) {
                table.entries[index] = toInt(entry);
            }
        }
        return table;
    }
    if (value.isObject()) {
        size_t maxIndex = 0;
        bool sawAny = false;
        for (const auto& [key, entry] : value.asObject()) {
            if (entry.isNull()) {
                continue;
            }
            maxIndex = std::max(maxIndex, static_cast<size_t>(std::stoll(key)));
            sawAny = true;
        }
        if (!sawAny) {
            return table;
        }
        table.entries.resize(maxIndex + 1);
        for (const auto& [key, entry] : value.asObject()) {
            if (entry.isNull()) {
                continue;
            }
            table.entries[static_cast<size_t>(std::stoll(key))] = toInt(entry);
        }
    }
    return table;
}

std::map<std::string, std::string> parseStringMap(const json::Value& value) {
    std::map<std::string, std::string> result;
    for (const auto& [key, entry] : value.asObject()) {
        result.emplace(key, toString(entry));
    }
    return result;
}

std::map<std::string, int32_t> parseIntMap(const json::Value& value) {
    std::map<std::string, int32_t> result;
    for (const auto& [key, entry] : value.asObject()) {
        result.emplace(key, toInt(entry));
    }
    return result;
}

std::map<std::string, int32_t> parseSoundEventMap(const json::Value& value) {
    return parseIntMap(value);
}

// Parse a JSON map of { name -> int[] bitmask } into a sorted vector of
// NamedMaskEntry, with mask words stored into Game::maskArena.
std::vector<Game::NamedMaskEntry> parseNamedMaskTable(Game& game, const json::Value& value) {
    std::vector<Game::NamedMaskEntry> result;
    const auto& object = value.asObject();
    result.reserve(object.size());
    for (const auto& [key, entry] : object) {
        Game::NamedMaskEntry named;
        named.name = key;
        named.offset = storeMaskWords(game, parseMaskVector(entry));
        result.push_back(std::move(named));
    }
    std::sort(result.begin(), result.end(),
              [](const Game::NamedMaskEntry& a, const Game::NamedMaskEntry& b) { return a.name < b.name; });
    return result;
}

SoundMaskEntry parseSoundMaskEntry(Game& game, const json::Value& value) {
    const auto& object = value.asObject();
    SoundMaskEntry entry;
    if (const auto* objectMask = value.find("objectMask"); objectMask != nullptr) {
        entry.objectMask = storeMaskWords(game, parseMaskVector(*objectMask));
    }
    if (const auto* directionMask = value.find("directionMask"); directionMask != nullptr) {
        auto words = parseMaskVector(*directionMask);
        entry.directionMaskWidth = static_cast<uint32_t>(words.size());
        entry.directionMask = storeMaskWords(game, words);
    }
    entry.seed = toInt(requireField(object, "seed"));
    return entry;
}

std::vector<SoundMaskEntry> parseSoundMaskEntries(Game& game, const json::Value& value) {
    std::vector<SoundMaskEntry> result;
    if (!value.isArray()) {
        return result;
    }
    result.reserve(value.asArray().size());
    for (const auto& entry : value.asArray()) {
        if (!entry.isObject()) {
            continue;
        }
        result.push_back(parseSoundMaskEntry(game, entry));
    }
    return result;
}

std::vector<std::vector<SoundMaskEntry>> parseLayeredSoundMaskEntries(Game& game, const json::Value& value) {
    std::vector<std::vector<SoundMaskEntry>> result;
    if (!value.isArray()) {
        return result;
    }
    result.reserve(value.asArray().size());
    for (const auto& layer : value.asArray()) {
        result.push_back(parseSoundMaskEntries(game, layer));
    }
    return result;
}

std::vector<std::vector<int32_t>> parseSprite(const json::Value& value) {
    std::vector<std::vector<int32_t>> sprite;
    for (const auto& row : value.asArray()) {
        sprite.push_back(parseIntVector(row));
    }
    return sprite;
}

LayerCoupledMovementLayerTerm parseLayerCoupledMovementLayerTerm(Game& game, const json::Value& value) {
    const auto& object = value.asObject();
    LayerCoupledMovementLayerTerm term;
    term.layerIndex = toInt(requireField(object, "layer_index"));
    term.objectMask = storeMaskWords(game, parseMaskVector(requireField(object, "object_mask")));
    term.movementsAny = storeMaskWords(game, parseMaskVector(requireField(object, "movements_any")));
    term.movementsPresent = storeMaskWords(game, parseMaskVector(requireField(object, "movements_present")));
    term.movementsMissing = storeMaskWords(game, parseMaskVector(requireField(object, "movements_missing")));
    return term;
}

std::vector<LayerCoupledMovementReplacement> parseLayerCoupledMovementReplacements(
    Game& game,
    const json::Value& value) {
    std::vector<LayerCoupledMovementReplacement> result;
    if (!value.isArray()) {
        return result;
    }
    result.reserve(value.asArray().size());
    for (const auto& entry : value.asArray()) {
        if (!entry.isObject()) {
            continue;
        }
        const auto& object = entry.asObject();
        LayerCoupledMovementReplacement coupled;
        for (const auto& layer : requireField(object, "layers").asArray()) {
            coupled.layers.push_back(parseLayerCoupledMovementLayerTerm(game, layer));
        }
        if (const auto aggregateName = object.find("replacement_aggregate_name");
            aggregateName != object.end() && !aggregateName->second.isNull()) {
            coupled.replacementAggregateName = toString(aggregateName->second);
        }
        if (const auto movementMask = object.find("replacement_movement_mask");
            movementMask != object.end() && !movementMask->second.isNull()) {
            coupled.replacementMovementMask = toInt(movementMask->second);
            coupled.hasReplacementMovementMask = coupled.replacementMovementMask != 0;
        }
        result.push_back(std::move(coupled));
    }
    return result;
}

bool maskOverlaps(const MaskWord* left, const MaskWord* right, uint32_t wordCount) {
    for (uint32_t word = 0; word < wordCount; ++word) {
        if ((left[word] & right[word]) != 0) {
            return true;
        }
    }
    return false;
}

int32_t movementFieldAtLayer(
    const MaskWord* words,
    uint32_t wordCount,
    int32_t layerIndex) {
    if (words == nullptr || layerIndex < 0) {
        return 0;
    }
#if PS_INTERPRETER_TUNING
    return interpreter::readMovementField5(words, wordCount, layerIndex);
#else
    MaskVector packed(static_cast<size_t>(wordCount), 0);
    for (uint32_t word = 0; word < wordCount; ++word) {
        packed[static_cast<size_t>(word)] = words[word];
    }
    return getShiftedMask5(packed, 5 * layerIndex);
#endif
}

bool layerCoupledMovementLayerMatches(
    const MaskWord* movements,
    uint32_t movementWordCount,
    const Game& game,
    const LayerCoupledMovementLayerTerm& layerTerm) {
    const MaskWord* movementsAny = maskPtr(game, layerTerm.movementsAny);
    const MaskWord* movementsPresent = maskPtr(game, layerTerm.movementsPresent);
    const MaskWord* movementsMissing = maskPtr(game, layerTerm.movementsMissing);
    const int32_t movementField =
        movementFieldAtLayer(movements, movementWordCount, layerTerm.layerIndex);
    const int32_t anyField =
        movementFieldAtLayer(movementsAny, movementWordCount, layerTerm.layerIndex);
    const int32_t presentField =
        movementFieldAtLayer(movementsPresent, movementWordCount, layerTerm.layerIndex);
    const int32_t missingField =
        movementFieldAtLayer(movementsMissing, movementWordCount, layerTerm.layerIndex);

    // Match the JS engine semantics (engine.js generateMatchString for
    // layer-coupled terms): "any" requires at least one of the aggregate
    // direction bits to be present, "present" is a subset test (all required
    // bits set), and "missing" forbids any of its bits.
    if (anyField != 0 && (movementField & anyField) == 0) {
        return false;
    }
    if (presentField != 0 && (movementField & presentField) != presentField) {
        return false;
    }
    if (missingField != 0 && (movementField & missingField) != 0) {
        return false;
    }
    return true;
}

bool layerCoupledMovementMaskTermMatches(
    const MaskWord* objects,
    const MaskWord* movements,
    uint32_t objectWordCount,
    uint32_t movementWordCount,
    const Game& game,
    const LayerCoupledMovementReplacement& term) {
    for (const auto& layerTerm : term.layers) {
        const MaskWord* objectMask = maskPtr(game, layerTerm.objectMask);
        if (objectMask == nullptr || !maskOverlaps(objects, objectMask, objectWordCount)) {
            continue;
        }
        if (layerCoupledMovementLayerMatches(movements, movementWordCount, game, layerTerm)) {
            return true;
        }
    }
    return false;
}

void applyLayerCoupledMovementReplacements(
    const Game& game,
    const MaskWord* oldObjects,
    const MaskWord* oldMovements,
    uint32_t objectWordCount,
    uint32_t movementWordCount,
    MaskVector& movementsClear,
    MaskVector& movementsSet,
    const std::vector<LayerCoupledMovementReplacement>& coupledReplacements,
    const std::map<std::string, int32_t>& aggregateCaptures) {
    if (coupledReplacements.empty()) {
        return;
    }
    for (const auto& coupled : coupledReplacements) {
        for (const auto& layerTerm : coupled.layers) {
            const MaskWord* objectMask = maskPtr(game, layerTerm.objectMask);
            if (objectMask == nullptr || !maskOverlaps(oldObjects, objectMask, objectWordCount)) {
                continue;
            }
            if (!layerCoupledMovementLayerMatches(oldMovements, movementWordCount, game, layerTerm)) {
                continue;
            }
            orMovementLayerClearMask(movementsClear, layerTerm.layerIndex);
            if (coupled.replacementAggregateName.has_value()) {
                const auto capture =
                    aggregateCaptures.find(*coupled.replacementAggregateName);
                if (capture != aggregateCaptures.end() && capture->second != 0) {
                    setShiftedMask5(
                        movementsSet,
                        5 * layerTerm.layerIndex,
                        capture->second);
                }
            } else if (coupled.hasReplacementMovementMask) {
                setShiftedMask5(movementsSet, 5 * layerTerm.layerIndex, coupled.replacementMovementMask);
            }
        }
    }
}

Replacement parseReplacement(Game& game, const json::Value& value) {
    const auto& object = value.asObject();
    Replacement replacement;
    replacement.objectsClear   = storeMaskWords(game, parseMaskVector(requireField(object, "objects_clear")));
    replacement.objectsSet     = storeMaskWords(game, parseMaskVector(requireField(object, "objects_set")));
    replacement.movementsClear = storeMaskWords(game, parseMaskVector(requireField(object, "movements_clear")));
    replacement.movementsSet   = storeMaskWords(game, parseMaskVector(requireField(object, "movements_set")));
    {
        auto words = parseMaskVector(requireField(object, "movements_layer_mask"));
        replacement.hasMovementsLayerMask = anyBitsSet(words);
        replacement.movementsLayerMask = storeMaskWords(game, words);
    }
    {
        auto words = parseMaskVector(requireField(object, "random_entity_mask"));
        replacement.randomEntityMaskWidth = static_cast<uint32_t>(words.size());
        replacement.hasRandomEntityMask = anyBitsSet(words);
        if (replacement.hasRandomEntityMask) {
            for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
                const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
                if (word < replacement.randomEntityMaskWidth
                    && (words[static_cast<size_t>(word)] & maskBit(static_cast<uint32_t>(objectId))) != 0) {
                    replacement.randomEntityChoices.push_back(objectId);
                }
            }
        }
        replacement.randomEntityMask = storeMaskWords(game, words);
    }
    {
        auto words = parseMaskVector(requireField(object, "random_dir_mask"));
        replacement.randomDirMaskWidth = static_cast<uint32_t>(words.size());
        replacement.hasRandomDirMask = anyBitsSet(words);
        if (replacement.hasRandomDirMask) {
            for (int32_t layer = 0; layer < game.layerCount; ++layer) {
                // getShiftedMask5 reads the 5-bit field straddle-aware, so layers
                // whose field crosses a MaskWord boundary are handled correctly.
                if (getShiftedMask5(words, 5 * layer) != 0) {
                    replacement.randomDirLayers.push_back(layer);
                }
            }
        }
        replacement.randomDirMask = storeMaskWords(game, words);
    }
    if (const auto coupled = object.find("layer_coupled_movement_replacements");
        coupled != object.end() && coupled->second.isArray()) {
        replacement.ensureDynamic().layerCoupledMovementReplacements =
            parseLayerCoupledMovementReplacements(game, coupled->second);
    }
    if (const auto bindings = object.find("inferred_aggregate_bindings");
        bindings != object.end() && bindings->second.isArray()) {
        for (const auto& entry : bindings->second.asArray()) {
            const auto& bindingObject = entry.asObject();
            InferredAggregateBinding binding;
            binding.aggregateName = toString(requireField(bindingObject, "aggregate_name"));
            if (const auto layerIndex = bindingObject.find("layer_index");
                layerIndex != bindingObject.end()) {
                binding.layerIndex = toInt(layerIndex->second);
            }
            if (const auto propertyName = bindingObject.find("property_name");
                propertyName != bindingObject.end()) {
                binding.propertyName = toString(propertyName->second);
            }
            replacement.ensureDynamic().inferredAggregateBindings.push_back(std::move(binding));
        }
    }
    if (const auto propertyBindings = object.find("inferred_property_bindings");
        propertyBindings != object.end() && propertyBindings->second.isArray()) {
        for (const auto& entry : propertyBindings->second.asArray()) {
            const auto& bindingObject = entry.asObject();
            InferredPropertyBinding binding;
            binding.propertyName = toString(requireField(bindingObject, "property_name"));
            binding.dirMode = toInt(requireField(bindingObject, "dir_mode"));
            binding.dirMask = toInt(requireField(bindingObject, "dir_mask"));
            replacement.ensureDynamic().inferredPropertyBindings.push_back(std::move(binding));
        }
    }
    if (const auto propertySources = object.find("inferred_property_sources");
        propertySources != object.end() && propertySources->second.isArray()) {
        for (const auto& entry : propertySources->second.asArray()) {
            const auto& sourceObject = entry.asObject();
            replacement.ensureDynamic().inferredPropertySources.push_back(InferredPropertySource{
                toString(requireField(sourceObject, "property_name")),
            });
        }
    }
    if (const auto preserveMask = object.find("rhs_property_preserve_mask");
        preserveMask != object.end() && preserveMask->second.isArray()) {
        replacement.ensureDynamic().rhsPropertyPreserveMask =
            storeMaskWords(game, parseMaskVector(preserveMask->second));
    }
    interpreter::prepareReplacementWordPlan(game, replacement);
    return replacement;
}

void deriveAggregateBindings(Game& game, Rule& rule) {
    std::vector<std::string> sinkAggregateNames;
    for (const auto& row : rule.patterns) {
        for (const auto& pattern : row) {
            if (!pattern.replacement.has_value()) {
                continue;
            }
            const ReplacementDynamic* dynamic = pattern.replacement->dynamic.get();
            if (dynamic == nullptr) {
                continue;
            }
            for (const auto& sink : dynamic->inferredAggregateBindings) {
                if (std::find(sinkAggregateNames.begin(), sinkAggregateNames.end(), sink.aggregateName)
                    == sinkAggregateNames.end()) {
                    sinkAggregateNames.push_back(sink.aggregateName);
                }
            }
        }
    }
    if (sinkAggregateNames.empty()) {
        return;
    }

    for (int32_t rowIndex = 0; rowIndex < static_cast<int32_t>(rule.patterns.size()); ++rowIndex) {
        const auto& row = rule.patterns[static_cast<size_t>(rowIndex)];
        for (int32_t cellIndex = 0; cellIndex < static_cast<int32_t>(row.size()); ++cellIndex) {
            const Pattern& pattern = row[static_cast<size_t>(cellIndex)];
            if (pattern.anyMovementsCount == 0) {
                continue;
            }
            for (uint32_t maskIndex = 0; maskIndex < pattern.anyMovementsCount; ++maskIndex) {
                const MaskWord* anyMask = maskPtr(
                    game,
                    game.anyMovementOffsets[pattern.anyMovementsFirst + maskIndex]
                );
                for (int32_t layer = 0; layer < game.layerCount; ++layer) {
                    // movementFieldAtLayer reads the 5-bit field straddle-aware.
                    if (movementFieldAtLayer(anyMask, game.movementWordCount, layer) == 0) {
                        continue;
                    }
                    for (const std::string& aggregateName : sinkAggregateNames) {
                        rule.aggregateBindings.push_back(AggregateBinding{
                            aggregateName,
                            rowIndex,
                            cellIndex,
                            layer,
                            0x1F,
                        });
                    }
                }
            }
        }
    }
}

int32_t tupleEntryBasePosition(const std::vector<int32_t>& rowMatch) {
    return rowMatch.empty() ? -1 : rowMatch.front();
}

void captureAggregateBindingsForTuple(
    const FullState& session,
    const Rule& rule,
    const std::vector<std::vector<int32_t>>& tuple,
    int32_t delta,
    std::map<std::string, int32_t>& captures,
    const std::map<std::string, std::optional<PropertyCapture>>& propertyCaptures
) {
    captures.clear();
    for (const AggregateBinding& binding : rule.aggregateBindings) {
        if (binding.sourceRow < 0
            || static_cast<size_t>(binding.sourceRow) >= rule.patterns.size()
            || static_cast<size_t>(binding.sourceRow) >= tuple.size()) {
            continue;
        }
        const auto& row = rule.patterns[static_cast<size_t>(binding.sourceRow)];
        if (binding.sourceCell < 0 || static_cast<size_t>(binding.sourceCell) >= row.size()) {
            continue;
        }
        const int32_t basePos = tupleEntryBasePosition(tuple[static_cast<size_t>(binding.sourceRow)]);
        if (basePos < 0) {
            continue;
        }
        const int32_t cellPos = basePos + binding.sourceCell * delta;
        int32_t sourceLayer = binding.sourceLayer;
        if (binding.sourcePropertyName.has_value()) {
            const auto capture = propertyCaptures.find(*binding.sourcePropertyName);
            if (capture == propertyCaptures.end() || !capture->second.has_value()) {
                captures[binding.aggregateName] = 0;
                continue;
            }
            sourceLayer = capture->second->layerIndex;
        }
        const MaskVector movements = getCellMovements(session, cellPos);
        const int32_t captured = getShiftedMask5(movements, 5 * sourceLayer) & binding.aggregateMask;
        captures[binding.aggregateName] = captured;
    }
}

std::optional<int32_t> resolveInferredAggregateLayerIndex(
    const InferredAggregateBinding& binding,
    const std::map<std::string, std::optional<PropertyCapture>>& propertyCaptures
) {
    if (binding.propertyName.has_value()) {
        const auto capture = propertyCaptures.find(*binding.propertyName);
        if (capture == propertyCaptures.end() || !capture->second.has_value()) {
            return std::nullopt;
        }
        return capture->second->layerIndex;
    }
    return binding.layerIndex;
}

void applyInferredAggregateBindings(
    const std::map<std::string, int32_t>& captures,
    const std::map<std::string, std::optional<PropertyCapture>>& propertyCaptures,
    const std::vector<InferredAggregateBinding>& bindings,
    MaskVector& movementsSet
) {
    for (const InferredAggregateBinding& binding : bindings) {
        const auto capture = captures.find(binding.aggregateName);
        if (capture == captures.end() || capture->second == 0) {
            continue;
        }
        const std::optional<int32_t> layerIndex =
            resolveInferredAggregateLayerIndex(binding, propertyCaptures);
        if (!layerIndex.has_value()) {
            continue;
        }
        setShiftedMask5(movementsSet, 5 * *layerIndex, capture->second);
    }
}

void applyInferredAggregatePropertyClears(
    const std::map<std::string, std::optional<PropertyCapture>>& propertyCaptures,
    const std::vector<InferredAggregateBinding>& bindings,
    MaskVector& movementsClear
) {
    for (const InferredAggregateBinding& binding : bindings) {
        if (!binding.propertyName.has_value()) {
            continue;
        }
        const auto capture = propertyCaptures.find(*binding.propertyName);
        if (capture == propertyCaptures.end() || !capture->second.has_value()) {
            continue;
        }
        markMovementLayerClear(movementsClear, capture->second->layerIndex);
    }
}

void applyInferredPropertySourcesObjects(
    const Game& game,
    const std::map<std::string, std::optional<PropertyCapture>>& captures,
    const std::vector<InferredPropertySource>& sources,
    MaskVector& objectsClear
) {
    for (const InferredPropertySource& source : sources) {
        const auto capture = captures.find(source.propertyName);
        if (capture == captures.end() || !capture->second.has_value()) {
            continue;
        }
        const int32_t layerIndex = capture->second->layerIndex;
        if (layerIndex >= 0
            && static_cast<size_t>(layerIndex) < game.layerMaskOffsets.size()) {
            const MaskWord* layerMask =
                maskPtr(game, game.layerMaskOffsets[static_cast<size_t>(layerIndex)]);
            for (size_t word = 0; word < objectsClear.size() && word < game.wordCount; ++word) {
                objectsClear[word] |= layerMask[word];
            }
        }
    }
}

void applyInferredPropertySourcesMovements(
    const std::map<std::string, std::optional<PropertyCapture>>& captures,
    const std::vector<InferredPropertySource>& sources,
    MaskVector& movementsClear
) {
    for (const InferredPropertySource& source : sources) {
        const auto capture = captures.find(source.propertyName);
        if (capture == captures.end() || !capture->second.has_value()) {
            continue;
        }
        markMovementLayerClear(movementsClear, capture->second->layerIndex);
    }
}

bool objectMaskHasBit(const MaskWord* objects, int32_t objectId) {
    if (objects == nullptr || objectId < 0) {
        return false;
    }
    const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
    return (objects[word] & maskBit(static_cast<uint32_t>(objectId))) != 0;
}

bool propertyAliasMatchesSourceMovement(
    int32_t sourceMovementMode,
    int32_t sourceMovementMask,
    int32_t movementBits
) {
    if (sourceMovementMode == 0) {
        return true;
    }
    if (sourceMovementMode == 1) {
        return (movementBits & sourceMovementMask) == 0;
    }
    if (sourceMovementMode == 3) {
        return (movementBits & sourceMovementMask) != 0;
    }
    return (movementBits & sourceMovementMask) == sourceMovementMask;
}

void capturePropertyBindingsForTuple(
    const FullState& session,
    const Rule& rule,
    const std::vector<std::vector<int32_t>>& tuple,
    int32_t delta,
    std::map<std::string, std::optional<PropertyCapture>>& captures
) {
    captures.clear();
    for (const PropertyBinding& binding : rule.propertyBindings) {
        if (binding.sourceRow < 0
            || static_cast<size_t>(binding.sourceRow) >= rule.patterns.size()
            || static_cast<size_t>(binding.sourceRow) >= tuple.size()) {
            continue;
        }
        const auto& row = rule.patterns[static_cast<size_t>(binding.sourceRow)];
        if (binding.sourceCell < 0 || static_cast<size_t>(binding.sourceCell) >= row.size()) {
            continue;
        }
        const int32_t basePos = tupleEntryBasePosition(tuple[static_cast<size_t>(binding.sourceRow)]);
        if (basePos < 0) {
            continue;
        }
        const int32_t cellPos = basePos + binding.sourceCell * delta;
        const MaskWord* objects = getCellObjectsPtr(session, cellPos);
        const MaskVector movements = getCellMovements(session, cellPos);
        captures[binding.propertyName] = std::nullopt;
        for (const PropertyAlias& alias : binding.aliases) {
            if (!objectMaskHasBit(objects, alias.objectId)) {
                continue;
            }
            const int32_t movementBits = getShiftedMask5(movements, 5 * alias.layerIndex);
            if (!propertyAliasMatchesSourceMovement(
                    binding.sourceMovementMode,
                    binding.sourceMovementMask,
                    movementBits)) {
                continue;
            }
            captures[binding.propertyName] = PropertyCapture{alias.objectId, alias.layerIndex};
            break;
        }
    }
}

void applyInferredPropertyBindingsObjects(
    const Game& game,
    const std::map<std::string, std::optional<PropertyCapture>>& captures,
    const std::vector<InferredPropertyBinding>& bindings,
    MaskVector& objectsClear,
    MaskVector& objectsSet
) {
    for (const InferredPropertyBinding& binding : bindings) {
        const auto capture = captures.find(binding.propertyName);
        if (capture == captures.end() || !capture->second.has_value()) {
            continue;
        }
        const PropertyCapture& captured = *capture->second;
        if (captured.layerIndex >= 0
            && static_cast<size_t>(captured.layerIndex) < game.layerMaskOffsets.size()) {
            const MaskWord* layerMask =
                maskPtr(game, game.layerMaskOffsets[static_cast<size_t>(captured.layerIndex)]);
            for (size_t word = 0; word < objectsClear.size() && word < game.wordCount; ++word) {
                objectsClear[word] |= layerMask[word];
            }
        }
        if (captured.objectId >= 0) {
            const uint32_t word = maskWordIndex(static_cast<uint32_t>(captured.objectId));
            if (word < objectsSet.size()) {
                objectsSet[word] |= maskBit(static_cast<uint32_t>(captured.objectId));
            }
        }
    }
}

void applyInferredPropertyBindingsMovements(
    const std::map<std::string, std::optional<PropertyCapture>>& captures,
    const std::vector<InferredPropertyBinding>& bindings,
    MaskVector& movementsClear,
    MaskVector& movementsSet
) {
    for (const InferredPropertyBinding& binding : bindings) {
        if (binding.dirMode == 0) {
            continue;
        }
        const auto capture = captures.find(binding.propertyName);
        if (capture == captures.end() || !capture->second.has_value()) {
            continue;
        }
        const int32_t layerIndex = capture->second->layerIndex;
        markMovementLayerClear(movementsClear, layerIndex);
        if (binding.dirMode == 2) {
            setShiftedMask5(movementsSet, 5 * layerIndex, binding.dirMask);
        }
    }
}

void orArenaMaskInto(MaskVector& target, const Game& game, MaskOffset offset, uint32_t wordCount) {
    const MaskWord* source = maskPtr(game, offset);
    if (source == nullptr) {
        return;
    }
    for (uint32_t word = 0; word < wordCount && word < target.size(); ++word) {
        target[static_cast<size_t>(word)] |= source[word];
    }
}

MaskVector computeMovementAnchorMask(const Game& game, const Pattern& pattern) {
    MaskVector result(static_cast<size_t>(game.movementWordCount), 0);
    orArenaMaskInto(result, game, pattern.movementsPresent, game.movementWordCount);
    for (uint32_t index = 0; index < pattern.anyMovementsCount; ++index) {
        const size_t offsetIndex = static_cast<size_t>(pattern.anyMovementsFirst + index);
        if (offsetIndex < game.anyMovementOffsets.size()) {
            orArenaMaskInto(result, game, game.anyMovementOffsets[offsetIndex], game.movementWordCount);
        }
    }
    for (const auto& coupled : pattern.layerCoupledMovementMasks) {
        for (const auto& layerTerm : coupled.layers) {
            orArenaMaskInto(result, game, layerTerm.movementsAny, game.movementWordCount);
            orArenaMaskInto(result, game, layerTerm.movementsPresent, game.movementWordCount);
        }
    }
    return result;
}

Pattern parsePattern(Game& game, const json::Value& value) {
    const auto& object = value.asObject();
    Pattern pattern;
    const std::string kind = toString(requireField(object, "kind"));
    pattern.kind = kind == "ellipsis" ? Pattern::Kind::Ellipsis : Pattern::Kind::CellPattern;
    if (pattern.kind == Pattern::Kind::Ellipsis) {
        return pattern;
    }

    const auto objectsPresent = parseMaskVector(requireField(object, "objects_present"));
    const auto objectsMissing = parseMaskVector(requireField(object, "objects_missing"));
    const auto movementsPresent = parseMaskVector(requireField(object, "movements_present"));
    const auto movementsMissing = parseMaskVector(requireField(object, "movements_missing"));
    pattern.hasObjectsPresent = anyBitsSet(objectsPresent);
    pattern.hasObjectsMissing = anyBitsSet(objectsMissing);
    pattern.hasMovementsPresent = anyBitsSet(movementsPresent);
    pattern.hasMovementsMissing = anyBitsSet(movementsMissing);
    pattern.objectsPresent   = storeMaskWords(game, objectsPresent);
    pattern.objectsMissing   = storeMaskWords(game, objectsMissing);
    pattern.movementsPresent = storeMaskWords(game, movementsPresent);
    pattern.movementsMissing = storeMaskWords(game, movementsMissing);
    pattern.objectAnchorIds = objectIdsFromMask(objectsPresent, game.objectCount);

    pattern.anyObjectsFirst = static_cast<uint32_t>(game.anyObjectOffsets.size());
    for (const auto& anyMask : requireField(object, "any_objects_present").asArray()) {
        const MaskVector words = parseMaskVector(anyMask);
        pattern.anyObjectAnchorIds.push_back(objectIdsFromMask(words, game.objectCount));
        const MaskOffset offset = storeMaskWords(game, words);
        game.anyObjectOffsets.push_back(offset);
    }
    pattern.anyObjectsCount = static_cast<uint32_t>(game.anyObjectOffsets.size()) - pattern.anyObjectsFirst;

    pattern.anyMovementsFirst = static_cast<uint32_t>(game.anyMovementOffsets.size());
    if (const auto anyMovementsIt = object.find("any_movements_present");
        anyMovementsIt != object.end() && anyMovementsIt->second.isArray()) {
        for (const auto& anyMask : anyMovementsIt->second.asArray()) {
            game.anyMovementOffsets.push_back(storeMaskWords(game, parseMaskVector(anyMask)));
        }
    }
    pattern.anyMovementsCount =
        static_cast<uint32_t>(game.anyMovementOffsets.size()) - pattern.anyMovementsFirst;

    if (const auto coupledMasks = object.find("layer_coupled_movement_masks");
        coupledMasks != object.end() && coupledMasks->second.isArray()) {
        pattern.layerCoupledMovementMasks =
            parseLayerCoupledMovementReplacements(game, coupledMasks->second);
    }

    const MaskVector movementAnchorMask = computeMovementAnchorMask(game, pattern);
    pattern.hasMovementAnchorMask = anyBitsSet(movementAnchorMask);
    pattern.movementAnchorMask = storeMaskWords(game, movementAnchorMask);

    if (const auto* replacement = value.find("replacement"); replacement && !replacement->isNull()) {
        pattern.replacement = parseReplacement(game, *replacement);
    }
    return pattern;
}

Rule parseRule(Game& game, const json::Value& value) {
    const auto& object = value.asObject();
    Rule rule;
    rule.direction = toInt(requireField(object, "direction"));
    rule.hasReplacements = toBool(requireField(object, "has_replacements"));
    rule.lineNumber = toInt(requireField(object, "line_number"));
    rule.ellipsisCount = parseIntVector(requireField(object, "ellipsis_count"));
    rule.groupNumber = toInt(requireField(object, "group_number"));
    rule.rigid = toBool(requireField(object, "rigid"));
    rule.commands = parseRuleCommands(requireField(object, "commands"));
    rule.isRandom = toBool(requireField(object, "is_random"));
    rule.cellRowMasksFirst = static_cast<uint32_t>(game.cellRowMaskOffsets.size());
    for (const auto& rowMask : requireField(object, "cell_row_masks").asArray()) {
        game.cellRowMaskOffsets.push_back(storeMaskWords(game, parseMaskVector(rowMask)));
    }
    rule.cellRowMasksCount = static_cast<uint32_t>(game.cellRowMaskOffsets.size()) - rule.cellRowMasksFirst;

    rule.cellRowMasksMovementsFirst = static_cast<uint32_t>(game.cellRowMaskMovementsOffsets.size());
    MaskVector ruleMovementMaskWords(static_cast<size_t>(game.movementWordCount), 0);
    for (const auto& rowMask : requireField(object, "cell_row_masks_movements").asArray()) {
        const auto words = parseMaskVector(rowMask);
        for (uint32_t word = 0; word < game.movementWordCount && word < words.size(); ++word) {
            ruleMovementMaskWords[static_cast<size_t>(word)] |= words[static_cast<size_t>(word)];
        }
        game.cellRowMaskMovementsOffsets.push_back(storeMaskWords(game, words));
    }
    rule.cellRowMasksMovementsCount = static_cast<uint32_t>(game.cellRowMaskMovementsOffsets.size()) - rule.cellRowMasksMovementsFirst;
    rule.hasRuleMovementMask = anyBitsSet(ruleMovementMaskWords);
    rule.ruleMovementMask = storeMaskWords(game, ruleMovementMaskWords);

    rule.ruleMask = storeMaskWords(game, parseMaskVector(requireField(object, "rule_mask")));
    for (const auto& patternRowValue : requireField(object, "patterns").asArray()) {
        std::vector<Pattern> patternRow;
        for (const auto& patternValue : patternRowValue.asArray()) {
            patternRow.push_back(parsePattern(game, patternValue));
        }
        rule.patterns.push_back(std::move(patternRow));
    }

    rule.cellRowMissingObjectMasksFirst = static_cast<uint32_t>(game.cellRowMissingObjectMaskOffsets.size());
    for (const auto& row : rule.patterns) {
        MaskVector rowMissingWords(static_cast<size_t>(game.wordCount), 0);
        for (const auto& pattern : row) {
            if (pattern.kind != Pattern::Kind::CellPattern) {
                continue;
            }
            const MaskWord* missing = maskPtr(game, pattern.objectsMissing);
            if (missing == nullptr) {
                continue;
            }
            for (uint32_t word = 0; word < game.wordCount; ++word) {
                rowMissingWords[static_cast<size_t>(word)] |= missing[word];
            }
        }
        if (anyBitsSet(rowMissingWords)) {
            game.needsObjectLineAllMasks = true;
        }
        game.cellRowMissingObjectMaskOffsets.push_back(storeMaskWords(game, rowMissingWords));
    }
    rule.cellRowMissingObjectMasksCount =
        static_cast<uint32_t>(game.cellRowMissingObjectMaskOffsets.size()) - rule.cellRowMissingObjectMasksFirst;

    rule.cellRowMissingMovementMasksFirst = static_cast<uint32_t>(game.cellRowMissingMovementMaskOffsets.size());
    for (const auto& row : rule.patterns) {
        MaskVector rowMissingMovementWords(static_cast<size_t>(game.movementWordCount), 0);
        for (const auto& pattern : row) {
            if (pattern.kind != Pattern::Kind::CellPattern) {
                continue;
            }
            const MaskWord* missing = maskPtr(game, pattern.movementsMissing);
            if (missing == nullptr) {
                continue;
            }
            for (uint32_t word = 0; word < game.movementWordCount; ++word) {
                rowMissingMovementWords[static_cast<size_t>(word)] |= missing[word];
            }
        }
        if (anyBitsSet(rowMissingMovementWords)) {
            game.needsMovementLineAllMasks = true;
        }
        game.cellRowMissingMovementMaskOffsets.push_back(storeMaskWords(game, rowMissingMovementWords));
    }
    rule.cellRowMissingMovementMasksCount =
        static_cast<uint32_t>(game.cellRowMissingMovementMaskOffsets.size()) - rule.cellRowMissingMovementMasksFirst;

    rule.cellRowAnyObjectMasks.reserve(rule.patterns.size());
    rule.cellRowAnyMovementMasks.reserve(rule.patterns.size());
    for (const auto& row : rule.patterns) {
        RowAnyMaskSpan anyObjectSpan{
            static_cast<uint32_t>(game.cellRowAnyObjectMaskOffsets.size()),
            0
        };
        RowAnyMaskSpan anyMovementSpan{
            static_cast<uint32_t>(game.cellRowAnyMovementMaskOffsets.size()),
            0
        };
        for (const auto& pattern : row) {
            if (pattern.kind != Pattern::Kind::CellPattern) {
                continue;
            }
            for (uint32_t i = 0; i < pattern.anyObjectsCount; ++i) {
                game.cellRowAnyObjectMaskOffsets.push_back(
                    game.anyObjectOffsets[
                        static_cast<size_t>(pattern.anyObjectsFirst + i)]);
                ++anyObjectSpan.count;
            }
            for (uint32_t i = 0; i < pattern.anyMovementsCount; ++i) {
                game.cellRowAnyMovementMaskOffsets.push_back(
                    game.anyMovementOffsets[
                        static_cast<size_t>(pattern.anyMovementsFirst + i)]);
                ++anyMovementSpan.count;
            }
        }
        rule.cellRowAnyObjectMasks.push_back(anyObjectSpan);
        rule.cellRowAnyMovementMasks.push_back(anyMovementSpan);
    }
    if (const auto propertyBindings = object.find("property_bindings");
        propertyBindings != object.end() && propertyBindings->second.isArray()) {
        for (const auto& entry : propertyBindings->second.asArray()) {
            const auto& bindingObject = entry.asObject();
            PropertyBinding binding;
            binding.propertyName = toString(requireField(bindingObject, "property_name"));
            binding.sourceRow = toInt(requireField(bindingObject, "source_row"));
            binding.sourceCell = toInt(requireField(bindingObject, "source_cell"));
            binding.sourceMovementMode = toInt(requireField(bindingObject, "source_movement_mode"));
            binding.sourceMovementMask = toInt(requireField(bindingObject, "source_movement_mask"));
            for (const auto& aliasValue : requireField(bindingObject, "aliases").asArray()) {
                const auto& aliasObject = aliasValue.asObject();
                binding.aliases.push_back(PropertyAlias{
                    toInt(requireField(aliasObject, "object_id")),
                    toInt(requireField(aliasObject, "layer_index")),
                });
            }
            rule.propertyBindings.push_back(std::move(binding));
        }
    }
    if (const auto aggregateBindings = object.find("aggregate_bindings");
        aggregateBindings != object.end() && aggregateBindings->second.isArray()) {
        for (const auto& entry : aggregateBindings->second.asArray()) {
            const auto& bindingObject = entry.asObject();
            AggregateBinding binding;
            binding.aggregateName = toString(requireField(bindingObject, "aggregate_name"));
            binding.sourceRow = toInt(requireField(bindingObject, "source_row"));
            binding.sourceCell = toInt(requireField(bindingObject, "source_cell"));
            binding.aggregateMask = toInt(requireField(bindingObject, "aggregate_mask"));
            if (const auto sourceLayer = bindingObject.find("source_layer");
                sourceLayer != bindingObject.end()) {
                binding.sourceLayer = toInt(sourceLayer->second);
            }
            if (const auto sourcePropertyName = bindingObject.find("source_property_name");
                sourcePropertyName != bindingObject.end()) {
                binding.sourcePropertyName = toString(sourcePropertyName->second);
            }
            rule.aggregateBindings.push_back(std::move(binding));
        }
    } else {
        deriveAggregateBindings(game, rule);
    }
    if (const auto readMovements = object.find("read_movements");
        readMovements != object.end()) {
        const auto words = parseMaskVector(readMovements->second);
        rule.hasReadMovements = anyBitsSet(words);
        rule.readMovements = storeMaskWords(game, words);
    }
    if (const auto readObjects = object.find("read_objects");
        readObjects != object.end()) {
        const auto words = parseMaskVector(readObjects->second);
        rule.hasReadObjects = anyBitsSet(words);
        rule.readObjects = storeMaskWords(game, words);
    } else {
        rule.readObjects = rule.ruleMask;
        rule.hasReadObjects = true;
    }
    if (const auto writeObjects = object.find("write_objects");
        writeObjects != object.end()) {
        const auto words = parseMaskVector(writeObjects->second);
        rule.hasWriteObjects = anyBitsSet(words);
        rule.writeObjects = storeMaskWords(game, words);
    }
    if (const auto writeMovements = object.find("write_movements");
        writeMovements != object.end()) {
        const auto words = parseMaskVector(writeMovements->second);
        rule.hasWriteMovements = anyBitsSet(words);
        rule.writeMovements = storeMaskWords(game, words);
    }
    if (const auto forceAlwaysRun = object.find("force_always_run");
        forceAlwaysRun != object.end()) {
        rule.forceAlwaysRun = toBool(forceAlwaysRun->second);
    }
    return rule;
}

std::vector<std::vector<Rule>> parseRuleGroups(Game& game, const json::Value& value) {
    std::vector<std::vector<Rule>> groups;
    for (const auto& groupValue : value.asArray()) {
        std::vector<Rule> group;
        for (const auto& ruleValue : groupValue.asArray()) {
            group.push_back(parseRule(game, ruleValue));
        }
        groups.push_back(std::move(group));
    }
    return groups;
}

WinCondition parseWinCondition(Game& game, const json::Value& value) {
    const auto& object = value.asObject();
    WinCondition condition;
    condition.quantifier = toInt(requireField(object, "quantifier"));
    condition.filter1 = storeMaskWords(game, parseMaskVector(requireField(object, "filter1")));
    condition.filter2 = storeMaskWords(game, parseMaskVector(requireField(object, "filter2")));
    condition.lineNumber = toInt(requireField(object, "line_number"));
    condition.aggr1 = toBool(requireField(object, "aggr1"));
    condition.aggr2 = toBool(requireField(object, "aggr2"));
    return condition;
}

LevelTemplate parseLevelTemplate(const json::Value& value) {
    const auto& object = value.asObject();
    LevelTemplate level;
    std::string kind = "level";
    if (const auto it = object.find("kind"); it != object.end()) {
        kind = it->second.asString();
    } else if (object.find("message") != object.end()) {
        kind = "message";
    }
    level.isMessage = kind == "message";
    if (level.isMessage) {
        level.message = requireField(object, "message").asString();
        return level;
    }
    if (object.find("width") == object.end() || object.find("height") == object.end()) {
        // JS export_ir_json can serialize the prepared text-mode placeholder
        // as {"objects":[]} for games that start on a message screen. The
        // containing prepared_session has current_level_index; after parsing
        // the game we replace this shell with the real level template.
        if (const auto objects = object.find("objects"); objects != object.end() && objects->second.isArray() && objects->second.asArray().empty()) {
            return level;
        }
    }
    if (const auto* lineNumber = value.find("line_number"); lineNumber != nullptr && !lineNumber->isNull()) {
        level.lineNumber = toInt(*lineNumber);
    }
    level.width = toInt(requireField(object, "width"));
    level.height = toInt(requireField(object, "height"));
    level.objects = parseMaskVector(requireField(object, "objects"));
    return level;
}

MetaGameState parsePreparedSession(const json::Value& value, const Game& game) {
    const auto& object = value.asObject();
    MetaGameState prepared;
    prepared.currentLevelIndex = toInt(requireField(object, "current_level_index"));
    if (const auto* target = value.find("current_level_target"); target && !target->isNull()) {
        prepared.currentLevelTarget = toInt(*target);
    }
    prepared.titleScreen = toBool(requireField(object, "title_screen"));
    prepared.textMode = toBool(requireField(object, "text_mode"));
    if (const auto* titleMode = value.find("title_mode"); titleMode && !titleMode->isNull()) {
        prepared.titleMode = toInt(*titleMode);
    }
    if (const auto* titleSelection = value.find("title_selection"); titleSelection && !titleSelection->isNull()) {
        prepared.titleSelection = toInt(*titleSelection);
    }
    prepared.titleSelected = toBool(requireField(object, "title_selected"));
    prepared.messageSelected = toBool(requireField(object, "message_selected"));
    prepared.winning = toBool(requireField(object, "winning"));
    if (const auto* messageText = value.find("message_text"); messageText && !messageText->isNull()) {
        prepared.messageText = toString(*messageText);
    }
    if (const auto* seed = value.find("loaded_level_seed"); seed && !seed->isNull()) {
        prepared.loadedLevelSeed = toString(*seed);
    }
    if (const auto* randomState = value.find("random_state"); randomState && randomState->isObject()) {
        const auto& randomStateObject = randomState->asObject();
        prepared.hasRandomState = true;
        if (const auto* valid = randomState->find("valid"); valid && !valid->isNull()) {
            prepared.randomStateValid = toBool(*valid);
        }
        if (const auto* i = randomState->find("i"); i && !i->isNull()) {
            prepared.randomStateI = static_cast<uint8_t>(toInt(*i));
        }
        if (const auto* j = randomState->find("j"); j && !j->isNull()) {
            prepared.randomStateJ = static_cast<uint8_t>(toInt(*j));
        }
        if (const auto* s = randomState->find("s"); s && s->isArray()) {
            prepared.randomStateS.reserve(s->asArray().size());
            for (const auto& entry : s->asArray()) {
                prepared.randomStateS.push_back(static_cast<uint8_t>(toInt(entry)));
            }
        }
    }
    prepared.oldFlickscreenDat = parseIntVector(requireField(object, "old_flickscreen_dat"));
    prepared.level = parseLevelTemplate(requireField(object, "level"));
    prepared.levelDimensions = LevelDimensions{prepared.level.width, prepared.level.height};
    prepared.serializedLevel = requireField(object, "serialized_level").asString();
    if (const auto* checkpoint = value.find("restart_target_is_checkpoint"); checkpoint && !checkpoint->isNull()) {
        prepared.restart.isCheckpoint = toBool(*checkpoint);
    }

    if (const auto* restart = value.find("restart_target"); restart && restart->isObject()) {
        const auto& restartObject = restart->asObject();
        const int32_t restartWidth = toInt(requireField(restartObject, "width"));
        const int32_t restartHeight = toInt(requireField(restartObject, "height"));
        const MaskVector restartObjects = parseMaskVector(requireField(restartObject, "objects"));
        prepared.restart.objects = restartObjects;
        prepared.restart.oldFlickscreenDat = parseIntVector(requireField(restartObject, "old_flickscreen_dat"));
        if (restartWidth > 0 && restartHeight > 0) {
            prepared.levelDimensions = LevelDimensions{restartWidth, restartHeight};
        }
    }

    return prepared;
}

MaskVector getCellObjects(const FullState& session, int32_t tileIndex) {
    MaskVector result(static_cast<size_t>(session.game->strideObject), 0);
    const MaskWord* cell = getCellObjectsPtr(session, tileIndex);
    for (int32_t word = 0; word < session.game->strideObject; ++word) {
        result[static_cast<size_t>(word)] = cell[static_cast<size_t>(word)];
    }
    return result;
}

const MaskWord* getCellObjectsPtr(const FullState& session, int32_t tileIndex) {
    const size_t base = static_cast<size_t>(tileIndex * session.game->strideObject);
    return session.levelState.board.objects.data() + base;
}

size_t objectCellWordCount(const FullState& session) {
    const int32_t tileCount = currentLevelWidth(session) * currentLevelHeight(session);
    return static_cast<size_t>((tileCount + static_cast<int32_t>(kMaskWordBits) - 1) / static_cast<int32_t>(kMaskWordBits));
}

size_t movementCellWordCount(const FullState& session) {
    return objectCellWordCount(session);
}

int32_t movementBitCount(const FullState& session) {
    return session.game->strideMovement * static_cast<int32_t>(kMaskWordBits);
}

MaskWordUnsigned lowMaskWordBits(uint32_t bitCount) {
    if (bitCount >= kMaskWordBits) {
        return ~MaskWordUnsigned{0};
    }
    if (bitCount == 0) {
        return MaskWordUnsigned{0};
    }
    return (MaskWordUnsigned{1} << bitCount) - MaskWordUnsigned{1};
}

uint32_t validObjectBitsInWord(int32_t objectCount, int32_t objectWord) {
    const int32_t firstObjectId = objectWord * static_cast<int32_t>(kMaskWordBits);
    if (firstObjectId >= objectCount) {
        return 0;
    }
    return static_cast<uint32_t>(std::min<int32_t>(
        objectCount - firstObjectId,
        static_cast<int32_t>(kMaskWordBits)
    ));
}

void transposeMaskWordBlockInPlace(MaskWordUnsigned* rows) {
#if PS_MASK_WORD_BITS == 64
    constexpr int kShifts[] = {32, 16, 8, 4, 2, 1};
    constexpr MaskWordUnsigned kMasks[] = {
        0x00000000ffffffffULL,
        0x0000ffff0000ffffULL,
        0x00ff00ff00ff00ffULL,
        0x0f0f0f0f0f0f0f0fULL,
        0x3333333333333333ULL,
        0x5555555555555555ULL,
    };
#else
    constexpr int kShifts[] = {16, 8, 4, 2, 1};
    constexpr MaskWordUnsigned kMasks[] = {
        0x0000ffffU,
        0x00ff00ffU,
        0x0f0f0f0fU,
        0x33333333U,
        0x55555555U,
    };
#endif
    // In-place square bit transpose: rows become object columns using SWAR
    // mask-and-swap stages, matching kMaskWordBits at compile time.
    for (size_t stage = 0; stage < sizeof(kShifts) / sizeof(kShifts[0]); ++stage) {
        const int shift = kShifts[stage];
        const MaskWordUnsigned mask = kMasks[stage];
        for (uint32_t base = 0; base < kMaskWordBits; base += static_cast<uint32_t>(shift * 2)) {
            for (int offset = 0; offset < shift; ++offset) {
                MaskWordUnsigned& top = rows[base + static_cast<uint32_t>(offset)];
                MaskWordUnsigned& bottom = rows[base + static_cast<uint32_t>(offset + shift)];
                const MaskWordUnsigned moved = ((top >> shift) ^ bottom) & mask;
                top ^= moved << shift;
                bottom ^= moved;
            }
        }
    }
}

// Sparse path for mostly-empty blocks. rows[tileBit] contains object bits; this
// walks only set bits and accumulates the inverse columns for touched objects.
void sparseTranspose(
    const MaskWordUnsigned* rows,
    uint32_t rowCount,
    int32_t objectWord,
    size_t cellWord,
    size_t cellWordCount,
    std::vector<MaskWordUnsigned>& objectCellBits,
    std::vector<uint32_t>* objectCellCounts
) {
    MaskWordUnsigned columns[kMaskWordBits];
    MaskWordUnsigned touchedObjectBits = 0;
    for (uint32_t row = 0; row < rowCount; ++row) {
        MaskWordUnsigned bits = rows[row];
        const MaskWordUnsigned tileBit = MaskWordUnsigned{1} << row;
        while (bits != 0) {
            const uint32_t objectBit = static_cast<uint32_t>(maskWordCountTrailingZeros(bits));
            const MaskWordUnsigned objectBitMask = MaskWordUnsigned{1} << objectBit;
            if ((touchedObjectBits & objectBitMask) == 0) {
                touchedObjectBits |= objectBitMask;
                columns[objectBit] = tileBit;
            } else {
                columns[objectBit] |= tileBit;
            }
            if (objectCellCounts != nullptr) {
                const size_t objectId = static_cast<size_t>(objectWord) * kMaskWordBits + objectBit;
                ++(*objectCellCounts)[objectId];
            }
            bits &= bits - 1;
        }
    }

    const size_t objectBaseId = static_cast<size_t>(objectWord) * kMaskWordBits;
    while (touchedObjectBits != 0) {
        const uint32_t objectBit = static_cast<uint32_t>(maskWordCountTrailingZeros(touchedObjectBits));
        objectCellBits[(objectBaseId + objectBit) * cellWordCount + cellWord] = columns[objectBit];
        touchedObjectBits &= touchedObjectBits - 1;
    }
}

// Dense path for busy blocks. Transpose the whole kMaskWordBits square in-place,
// then write each object column, masking off unused tile bits in the edge block.
void denseTranspose(
    MaskWordUnsigned* rows,
    uint32_t validObjectBitCount,
    MaskWordUnsigned validTileMask,
    int32_t objectWord,
    size_t cellWord,
    size_t cellWordCount,
    std::vector<MaskWordUnsigned>& objectCellBits,
    std::vector<uint32_t>* objectCellCounts
) {
    transposeMaskWordBlockInPlace(rows);
    const size_t objectBaseId = static_cast<size_t>(objectWord) * kMaskWordBits;
    for (uint32_t objectBit = 0; objectBit < validObjectBitCount; ++objectBit) {
        const MaskWordUnsigned column = rows[objectBit] & validTileMask;
        if (column != 0) {
            objectCellBits[(objectBaseId + objectBit) * cellWordCount + cellWord] = column;
            if (objectCellCounts != nullptr) {
                (*objectCellCounts)[objectBaseId + objectBit] += static_cast<uint32_t>(maskWordPopcount(column));
            }
        }
    }
}

void setObjectCellIndexBit(FullState& session, int32_t objectId, int32_t tileIndex, bool present) {
#if !PS_INTERPRETER_OBJECT_CELL_INDEX
    (void)session;
    (void)objectId;
    (void)tileIndex;
    (void)present;
    return;
#else
    const size_t cellWordCount = objectCellWordCount(session);
    if (objectId < 0 || objectId >= session.game->objectCount || tileIndex < 0 || cellWordCount == 0) {
        return;
    }
    const size_t objectBase = static_cast<size_t>(objectId) * cellWordCount;
    const size_t bitWord = static_cast<size_t>(maskWordIndex(static_cast<uint32_t>(tileIndex)));
    if (objectBase + bitWord >= session.scratch.objectCellBits.size()
        || static_cast<size_t>(objectId) >= session.scratch.objectCellCounts.size()) {
        session.scratch.objectCellIndexDirty = true;
        return;
    }
    const MaskWordUnsigned bit = MaskWordUnsigned{1} << maskBitIndex(static_cast<uint32_t>(tileIndex));
    const bool wasPresent = (session.scratch.objectCellBits[objectBase + bitWord] & bit) != 0;
    if (present) {
        session.scratch.objectCellBits[objectBase + bitWord] |= bit;
        if (!wasPresent) {
            ++session.scratch.objectCellCounts[static_cast<size_t>(objectId)];
        }
    } else {
        session.scratch.objectCellBits[objectBase + bitWord] &= ~bit;
        if (wasPresent && session.scratch.objectCellCounts[static_cast<size_t>(objectId)] > 0) {
            --session.scratch.objectCellCounts[static_cast<size_t>(objectId)];
        }
    }
#endif
}

void setMovementCellIndexBit(FullState& session, int32_t movementBit, int32_t tileIndex, bool present) {
    const size_t cellWordCount = movementCellWordCount(session);
    const int32_t bitCount = movementBitCount(session);
    const int32_t tileCount = currentLevelWidth(session) * currentLevelHeight(session);
    if (movementBit < 0 || movementBit >= bitCount || tileIndex < 0 || tileIndex >= tileCount || cellWordCount == 0) {
        return;
    }
    const size_t movementBase = static_cast<size_t>(movementBit) * cellWordCount;
    const size_t bitWord = static_cast<size_t>(maskWordIndex(static_cast<uint32_t>(tileIndex)));
    if (movementBase + bitWord >= session.scratch.movementCellBits.size()
        || static_cast<size_t>(movementBit) >= session.scratch.movementCellCounts.size()
        || session.scratch.movementCellBitTileCount != tileCount) {
        session.scratch.movementCellIndexDirty = true;
        return;
    }
    const MaskWordUnsigned bit = MaskWordUnsigned{1} << maskBitIndex(static_cast<uint32_t>(tileIndex));
    const bool wasPresent = (session.scratch.movementCellBits[movementBase + bitWord] & bit) != 0;
    if (present) {
        session.scratch.movementCellBits[movementBase + bitWord] |= bit;
        if (!wasPresent) {
            ++session.scratch.movementCellCounts[static_cast<size_t>(movementBit)];
        }
    } else {
        session.scratch.movementCellBits[movementBase + bitWord] &= ~bit;
        if (wasPresent && session.scratch.movementCellCounts[static_cast<size_t>(movementBit)] > 0) {
            --session.scratch.movementCellCounts[static_cast<size_t>(movementBit)];
        } else if (wasPresent) {
            session.scratch.movementCellIndexDirty = true;
        }
    }
}

void updateMovementCellIndexForWordChange(
    FullState& session,
    int32_t tileIndex,
    int32_t wordIndex,
    MaskWord before,
    MaskWord after
) {
    MaskWordUnsigned removedBits = static_cast<MaskWordUnsigned>(before & ~after);
    while (removedBits != 0) {
        const int32_t bit = maskWordCountTrailingZeros(removedBits);
        removedBits &= removedBits - 1;
        setMovementCellIndexBit(
            session,
            wordIndex * static_cast<int32_t>(kMaskWordBits) + bit,
            tileIndex,
            false);
    }
    MaskWordUnsigned addedBits = static_cast<MaskWordUnsigned>(after & ~before);
    while (addedBits != 0) {
        const int32_t bit = maskWordCountTrailingZeros(addedBits);
        addedBits &= addedBits - 1;
        setMovementCellIndexBit(
            session,
            wordIndex * static_cast<int32_t>(kMaskWordBits) + bit,
            tileIndex,
            true);
    }
}

enum class N4cObjectRefcountMode {
    Automatic,
    Disabled,
    Forced,
};

bool n4cObjectRefcountMasksEnabled(const FullState& session) {
    static const N4cObjectRefcountMode mode = []() {
        const char* value = std::getenv("PUZZLESCRIPT_N4C_OBJECT_REFCOUNT_MASKS");
        if (value == nullptr || value[0] == '\0' || std::strcmp(value, "auto") == 0) {
            return N4cObjectRefcountMode::Automatic;
        }
        if (std::strcmp(value, "1") == 0) {
            return N4cObjectRefcountMode::Forced;
        }
        return N4cObjectRefcountMode::Disabled;
    }();
    if (mode == N4cObjectRefcountMode::Forced) {
        return true;
    }
    return mode == N4cObjectRefcountMode::Automatic
        && session.game != nullptr
        && session.game->wordCount >= 3;
}

void clearObjectMaskCountCaches(Scratch& scratch) {
    scratch.objectRowCounts.clear();
    scratch.objectColumnCounts.clear();
    scratch.objectBoardCounts.clear();
}

bool objectMaskCountCachesReady(const FullState& session, int32_t width, int32_t height) {
    if (session.game == nullptr || width <= 0 || height <= 0 || session.game->objectCount < 0) {
        return false;
    }
    const size_t objectCount = static_cast<size_t>(session.game->objectCount);
    return session.scratch.objectRowCounts.size() == static_cast<size_t>(height) * objectCount
        && session.scratch.objectColumnCounts.size() == static_cast<size_t>(width) * objectCount
        && !session.scratch.objectCellIndexDirty
        && session.scratch.objectCellBitTileCount == width * height
        && session.scratch.objectCellCounts.size() == objectCount;
}

bool updateObjectMaskCountsForBit(
    FullState& session,
    int32_t rowIndex,
    int32_t columnIndex,
    int32_t objectId,
    bool presentAfter,
    int32_t width,
    int32_t height
) {
    if (objectId < 0 || session.game == nullptr || objectId >= session.game->objectCount) {
        return true;
    }
    const int32_t objectStride = session.game->strideObject;
    const size_t objectCount = static_cast<size_t>(session.game->objectCount);
    const size_t objectIndex = static_cast<size_t>(objectId);
    const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
    if (word >= static_cast<uint32_t>(objectStride)
        || static_cast<size_t>(rowIndex) >= static_cast<size_t>(height)
        || static_cast<size_t>(columnIndex) >= static_cast<size_t>(width)
        || !objectMaskCountCachesReady(session, width, height)) {
        return false;
    }

    const size_t rowCountIndex = static_cast<size_t>(rowIndex) * objectCount + objectIndex;
    const size_t columnCountIndex = static_cast<size_t>(columnIndex) * objectCount + objectIndex;
    const size_t rowMaskIndex = static_cast<size_t>(rowIndex * objectStride + static_cast<int32_t>(word));
    const size_t columnMaskIndex = static_cast<size_t>(columnIndex * objectStride + static_cast<int32_t>(word));
    if (rowMaskIndex >= session.scratch.rowMasks.size()
        || columnMaskIndex >= session.scratch.columnMasks.size()
        || static_cast<size_t>(word) >= session.scratch.boardMask.size()) {
        return false;
    }

    const MaskWord bit = maskBit(static_cast<uint32_t>(objectId));
    MaskWord* rowAll = nullptr;
    MaskWord* columnAll = nullptr;
    if (session.game->needsObjectLineAllMasks) {
        if (rowMaskIndex >= session.scratch.rowAllMasks.size()
            || columnMaskIndex >= session.scratch.columnAllMasks.size()) {
            return false;
        }
        rowAll = session.scratch.rowAllMasks.data() + rowMaskIndex;
        columnAll = session.scratch.columnAllMasks.data() + columnMaskIndex;
    }

    uint32_t& rowCount = session.scratch.objectRowCounts[rowCountIndex];
    uint32_t& columnCount = session.scratch.objectColumnCounts[columnCountIndex];
    const uint32_t boardCount = session.scratch.objectCellCounts[objectIndex];
    if (presentAfter) {
        if (boardCount == 0) return false;
        if (rowCount == 0) session.scratch.rowMasks[rowMaskIndex] |= bit;
        if (columnCount == 0) session.scratch.columnMasks[columnMaskIndex] |= bit;
        if (boardCount == 1) session.scratch.boardMask[static_cast<size_t>(word)] |= bit;
        ++rowCount;
        ++columnCount;
        if (rowAll != nullptr && rowCount == static_cast<uint32_t>(width)) *rowAll |= bit;
        if (columnAll != nullptr && columnCount == static_cast<uint32_t>(height)) *columnAll |= bit;
        return true;
    }

    if (rowCount == 0 || columnCount == 0) {
        return false;
    }
    if (rowAll != nullptr && rowCount == static_cast<uint32_t>(width)) *rowAll &= ~bit;
    if (columnAll != nullptr && columnCount == static_cast<uint32_t>(height)) *columnAll &= ~bit;
    --rowCount;
    --columnCount;
    if (rowCount == 0) session.scratch.rowMasks[rowMaskIndex] &= ~bit;
    if (columnCount == 0) session.scratch.columnMasks[columnMaskIndex] &= ~bit;
    if (boardCount == 0) session.scratch.boardMask[static_cast<size_t>(word)] &= ~bit;
    return true;
}

bool rebuildObjectMaskCountsAndMasks(FullState& session, int32_t width, int32_t height) {
    if (session.game == nullptr || width <= 0 || height <= 0 || session.game->objectCount < 0) {
        clearObjectMaskCountCaches(session.scratch);
        return false;
    }
    const int32_t objectStride = session.game->strideObject;
    const int32_t objectCountValue = session.game->objectCount;
    const size_t objectCount = static_cast<size_t>(objectCountValue);
    const size_t rowObjectSize = static_cast<size_t>(height * objectStride);
    const size_t columnObjectSize = static_cast<size_t>(width * objectStride);
    if (session.scratch.rowMasks.size() != rowObjectSize
        || session.scratch.columnMasks.size() != columnObjectSize
        || session.scratch.boardMask.size() != static_cast<size_t>(objectStride)) {
        return false;
    }

    addCounter(gRuntimeCounters.maskRebuildObjectCountFullRebuilds);
    addCounter(
        gRuntimeCounters.maskRebuildObjectCountFullRebuildCellsScanned,
        static_cast<uint64_t>(width) * static_cast<uint64_t>(height));
    session.scratch.objectRowCounts.assign(static_cast<size_t>(height) * objectCount, 0);
    session.scratch.objectColumnCounts.assign(static_cast<size_t>(width) * objectCount, 0);
    session.scratch.objectBoardCounts.assign(objectCount, 0);
    std::fill(session.scratch.rowMasks.begin(), session.scratch.rowMasks.end(), 0);
    std::fill(session.scratch.columnMasks.begin(), session.scratch.columnMasks.end(), 0);
    std::fill(session.scratch.boardMask.begin(), session.scratch.boardMask.end(), 0);
    if (session.game->needsObjectLineAllMasks) {
        if (session.scratch.rowAllMasks.size() != rowObjectSize
            || session.scratch.columnAllMasks.size() != columnObjectSize) {
            clearObjectMaskCountCaches(session.scratch);
            return false;
        }
        std::fill(session.scratch.rowAllMasks.begin(), session.scratch.rowAllMasks.end(), 0);
        std::fill(session.scratch.columnAllMasks.begin(), session.scratch.columnAllMasks.end(), 0);
    }

    for (int32_t tileIndex = 0; tileIndex < width * height; ++tileIndex) {
        const int32_t x = tileIndex / height;
        const int32_t y = tileIndex % height;
        const MaskWord* cell = getCellObjectsPtr(session, tileIndex);
        for (int32_t word = 0; word < objectStride; ++word) {
            const MaskWord value = cell[word];
            session.scratch.rowMasks[static_cast<size_t>(y * objectStride + word)] |= value;
            session.scratch.columnMasks[static_cast<size_t>(x * objectStride + word)] |= value;
            session.scratch.boardMask[static_cast<size_t>(word)] |= value;
            MaskWordUnsigned objectBits = static_cast<MaskWordUnsigned>(value);
            while (objectBits != 0) {
                const int32_t bit = maskWordCountTrailingZeros(objectBits);
                objectBits &= objectBits - 1;
                const int32_t objectId = word * static_cast<int32_t>(kMaskWordBits) + bit;
                if (objectId < 0 || objectId >= objectCountValue) continue;
                const size_t objectIndex = static_cast<size_t>(objectId);
                ++session.scratch.objectRowCounts[static_cast<size_t>(y) * objectCount + objectIndex];
                ++session.scratch.objectColumnCounts[static_cast<size_t>(x) * objectCount + objectIndex];
                ++session.scratch.objectBoardCounts[objectIndex];
            }
        }
    }

    if (session.game->needsObjectLineAllMasks) {
        for (int32_t y = 0; y < height; ++y) {
            for (int32_t objectId = 0; objectId < objectCountValue; ++objectId) {
                const size_t objectIndex = static_cast<size_t>(objectId);
                if (session.scratch.objectRowCounts[static_cast<size_t>(y) * objectCount + objectIndex] == static_cast<uint32_t>(width)) {
                    const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
                    session.scratch.rowAllMasks[static_cast<size_t>(y * objectStride + static_cast<int32_t>(word))] |= maskBit(static_cast<uint32_t>(objectId));
                }
            }
        }
        for (int32_t x = 0; x < width; ++x) {
            for (int32_t objectId = 0; objectId < objectCountValue; ++objectId) {
                const size_t objectIndex = static_cast<size_t>(objectId);
                if (session.scratch.objectColumnCounts[static_cast<size_t>(x) * objectCount + objectIndex] == static_cast<uint32_t>(height)) {
                    const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
                    session.scratch.columnAllMasks[static_cast<size_t>(x * objectStride + static_cast<int32_t>(word))] |= maskBit(static_cast<uint32_t>(objectId));
                }
            }
        }
    }

    std::fill(session.scratch.dirtyObjectRows.begin(), session.scratch.dirtyObjectRows.end(), 0);
    std::fill(session.scratch.dirtyObjectColumns.begin(), session.scratch.dirtyObjectColumns.end(), 0);
    session.scratch.dirtyObjectBoard = false;
    return true;
}

bool rebuildObjectMaskCountsAndMasksFromIndex(FullState& session, int32_t width, int32_t height) {
    if (session.game == nullptr || width <= 0 || height <= 0 || session.game->objectCount < 0) {
        return false;
    }
    const int32_t objectStride = session.game->strideObject;
    const int32_t objectCountValue = session.game->objectCount;
    const int32_t tileCount = width * height;
    const size_t objectCount = static_cast<size_t>(objectCountValue);
    const size_t cellWordCount = objectCellWordCount(session);
    const size_t rowObjectSize = static_cast<size_t>(height * objectStride);
    const size_t columnObjectSize = static_cast<size_t>(width * objectStride);
    if (session.scratch.objectCellIndexDirty
        || session.scratch.objectCellBitTileCount != tileCount
        || session.scratch.objectCellBits.size() != objectCount * cellWordCount
        || session.scratch.objectCellCounts.size() != objectCount
        || session.scratch.rowMasks.size() != rowObjectSize
        || session.scratch.columnMasks.size() != columnObjectSize
        || session.scratch.boardMask.size() != static_cast<size_t>(objectStride)) {
        return false;
    }
    if (session.game->needsObjectLineAllMasks
        && (session.scratch.rowAllMasks.size() != rowObjectSize
            || session.scratch.columnAllMasks.size() != columnObjectSize)) {
        return false;
    }

    addCounter(gRuntimeCounters.maskRebuildObjectCountIndexRebuilds);
    session.scratch.objectRowCounts.assign(static_cast<size_t>(height) * objectCount, 0);
    session.scratch.objectColumnCounts.assign(static_cast<size_t>(width) * objectCount, 0);
    session.scratch.objectBoardCounts.clear();
    std::fill(session.scratch.rowMasks.begin(), session.scratch.rowMasks.end(), 0);
    std::fill(session.scratch.columnMasks.begin(), session.scratch.columnMasks.end(), 0);
    std::fill(session.scratch.boardMask.begin(), session.scratch.boardMask.end(), 0);
    if (session.game->needsObjectLineAllMasks) {
        std::fill(session.scratch.rowAllMasks.begin(), session.scratch.rowAllMasks.end(), 0);
        std::fill(session.scratch.columnAllMasks.begin(), session.scratch.columnAllMasks.end(), 0);
    }

    uint64_t bitsVisited = 0;
    for (int32_t objectId = 0; objectId < objectCountValue; ++objectId) {
        const size_t objectIndex = static_cast<size_t>(objectId);
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        const MaskWord objectBit = maskBit(static_cast<uint32_t>(objectId));
        if (session.scratch.objectCellCounts[objectIndex] != 0) {
            session.scratch.boardMask[static_cast<size_t>(word)] |= objectBit;
        }
        const size_t cellBase = objectIndex * cellWordCount;
        for (size_t cellWord = 0; cellWord < cellWordCount; ++cellWord) {
            MaskWordUnsigned cells = session.scratch.objectCellBits[cellBase + cellWord];
            bitsVisited += static_cast<uint64_t>(maskWordPopcount(cells));
            while (cells != 0) {
                const int32_t bit = maskWordCountTrailingZeros(cells);
                cells &= cells - 1;
                const int32_t tileIndex = static_cast<int32_t>(cellWord * kMaskWordBits) + bit;
                if (tileIndex >= tileCount) continue;
                const int32_t columnIndex = tileIndex / height;
                const int32_t rowIndex = tileIndex - columnIndex * height;
                const size_t rowCountIndex = static_cast<size_t>(rowIndex) * objectCount + objectIndex;
                const size_t columnCountIndex = static_cast<size_t>(columnIndex) * objectCount + objectIndex;
                uint32_t& rowCount = session.scratch.objectRowCounts[rowCountIndex];
                uint32_t& columnCount = session.scratch.objectColumnCounts[columnCountIndex];
                ++rowCount;
                ++columnCount;
                if (rowCount == 1) {
                    session.scratch.rowMasks[static_cast<size_t>(rowIndex * objectStride + static_cast<int32_t>(word))] |= objectBit;
                }
                if (columnCount == 1) {
                    session.scratch.columnMasks[static_cast<size_t>(columnIndex * objectStride + static_cast<int32_t>(word))] |= objectBit;
                }
                if (session.game->needsObjectLineAllMasks) {
                    if (rowCount == static_cast<uint32_t>(width)) {
                        session.scratch.rowAllMasks[static_cast<size_t>(rowIndex * objectStride + static_cast<int32_t>(word))] |= objectBit;
                    }
                    if (columnCount == static_cast<uint32_t>(height)) {
                        session.scratch.columnAllMasks[static_cast<size_t>(columnIndex * objectStride + static_cast<int32_t>(word))] |= objectBit;
                    }
                }
            }
        }
    }
    addCounter(gRuntimeCounters.maskRebuildObjectCountIndexBitsVisited, bitsVisited);

    std::fill(session.scratch.dirtyObjectRows.begin(), session.scratch.dirtyObjectRows.end(), 0);
    std::fill(session.scratch.dirtyObjectColumns.begin(), session.scratch.dirtyObjectColumns.end(), 0);
    session.scratch.dirtyObjectBoard = false;
    return true;
}

template<bool Sparse>
void setCellObjectsFromWordsImpl(FullState& session, int32_t tileIndex, const MaskWord* objects, const uint32_t* words = nullptr, size_t wordCount = 0) {
    const int32_t stride = session.game->strideObject;
    const size_t base = static_cast<size_t>(tileIndex * stride);
    const int32_t height = currentLevelHeight(session);
    const int32_t width = currentLevelWidth(session);
    const int32_t columnIndex = tileIndex / height;
    const int32_t rowIndex = tileIndex % height;
    const size_t columnBase = static_cast<size_t>(columnIndex * stride);
    const size_t rowBase = static_cast<size_t>(rowIndex * stride);
    MaskWord clearedAny = 0;
    bool changedAny = false;
    uint64_t changedBitCount = 0;
    uint64_t clearedBitCount = 0;
    const bool objectRefcountMasksAttempted =
        n4cObjectRefcountMasksEnabled(session) && objectMaskCountCachesReady(session, width, height);
    bool objectRefcountMasksExact = objectRefcountMasksAttempted;
    const size_t count = Sparse ? wordCount : static_cast<size_t>(stride);
    for (size_t slot = 0; slot < count; ++slot) {
        const int32_t word = Sparse ? static_cast<int32_t>(words[slot]) : static_cast<int32_t>(slot);
        const MaskWord oldValue = session.levelState.board.objects[base + static_cast<size_t>(word)];
        const MaskWord value = objects[static_cast<size_t>(word)];
        changedAny = changedAny || oldValue != value;
        const MaskWordUnsigned changedWordBits = static_cast<MaskWordUnsigned>(oldValue ^ value);
        const MaskWordUnsigned clearedWordBits = static_cast<MaskWordUnsigned>(oldValue & ~value);
        if (gRuntimeCountersEnabled) {
            changedBitCount += static_cast<uint64_t>(maskWordPopcount(changedWordBits));
            clearedBitCount += static_cast<uint64_t>(maskWordPopcount(clearedWordBits));
        }
        MaskWordUnsigned changedBits = changedWordBits;
        while (changedBits != 0) {
            const int32_t bit = maskWordCountTrailingZeros(changedBits);
            const int32_t objectId = word * static_cast<int32_t>(kMaskWordBits) + bit;
            const bool presentAfter = (static_cast<MaskWordUnsigned>(value) & (MaskWordUnsigned{1} << bit)) != 0;
            setObjectCellIndexBit(session, objectId, tileIndex, presentAfter);
            if (objectRefcountMasksExact) {
                if (updateObjectMaskCountsForBit(session, rowIndex, columnIndex, objectId, presentAfter, width, height)) {
                    addCounter(gRuntimeCounters.maskDirtyObjectRefcountBitUpdates);
                } else {
                    objectRefcountMasksExact = false;
                }
            }
            changedBits &= changedBits - 1;
        }
        clearedAny |= static_cast<MaskWord>(clearedWordBits);
        session.levelState.board.objects[base + static_cast<size_t>(word)] = value;
        if (!objectRefcountMasksAttempted) {
            session.scratch.columnMasks[columnBase + static_cast<size_t>(word)] |= value;
            session.scratch.rowMasks[rowBase + static_cast<size_t>(word)] |= value;
            session.scratch.boardMask[static_cast<size_t>(word)] |= value;
        }
    }
    if (objectRefcountMasksAttempted && !objectRefcountMasksExact) {
        addCounter(gRuntimeCounters.maskDirtyObjectRefcountFallbacks);
        for (int32_t word = 0; word < stride; ++word) {
            const MaskWord value = session.levelState.board.objects[base + static_cast<size_t>(word)];
            session.scratch.columnMasks[columnBase + static_cast<size_t>(word)] |= value;
            session.scratch.rowMasks[rowBase + static_cast<size_t>(word)] |= value;
            session.scratch.boardMask[static_cast<size_t>(word)] |= value;
        }
    }
    if (clearedAny != 0 || changedAny) {
        addCounter(gRuntimeCounters.maskDirtyObjectCellsChanged);
        addCounter(gRuntimeCounters.maskDirtyObjectBitsChanged, changedBitCount);
        addCounter(gRuntimeCounters.maskDirtyObjectBitsCleared, clearedBitCount);
        addCounter(gRuntimeCounters.maskDirtyObjectMarks);
        if (clearedAny != 0) {
            addCounter(gRuntimeCounters.maskDirtyObjectClearMarks);
        } else {
            addCounter(gRuntimeCounters.maskDirtyObjectAddOnlyMarks);
        }
        if (!objectRefcountMasksExact) {
            clearObjectMaskCountCaches(session.scratch);
            if (static_cast<size_t>(rowIndex) < session.scratch.dirtyObjectRows.size())
                session.scratch.dirtyObjectRows[static_cast<size_t>(rowIndex)] = 1;
            if (static_cast<size_t>(columnIndex) < session.scratch.dirtyObjectColumns.size())
                session.scratch.dirtyObjectColumns[static_cast<size_t>(columnIndex)] = 1;
            session.scratch.dirtyObjectBoard = true;
            session.scratch.anyMasksDirty = true;
        }
    }
}

void setCellObjectsFromWords(FullState& session, int32_t tileIndex, const MaskWord* objects) {
    setCellObjectsFromWordsImpl<false>(session, tileIndex, objects);
}

void setCellObjects(FullState& session, int32_t tileIndex, const MaskVector& objects) {
    setCellObjectsFromWords(session, tileIndex, objects.data());
}

MaskVector getCellMovements(const FullState& session, int32_t tileIndex) {
    MaskVector result(static_cast<size_t>(session.game->strideMovement), 0);
    const size_t base = static_cast<size_t>(tileIndex * session.game->strideMovement);
    for (int32_t word = 0; word < session.game->strideMovement; ++word) {
        result[static_cast<size_t>(word)] = session.scratch.liveMovements[base + static_cast<size_t>(word)];
    }
    return result;
}

const MaskWord* getCellMovementsPtr(const FullState& session, int32_t tileIndex) {
    const size_t base = static_cast<size_t>(tileIndex * session.game->strideMovement);
    return session.scratch.liveMovements.data() + base;
}

MaskVector getCellRigidGroupIndexMask(const FullState& session, int32_t tileIndex) {
    MaskVector result(static_cast<size_t>(session.game->strideMovement), 0);
    const size_t base = static_cast<size_t>(tileIndex * session.game->strideMovement);
    for (int32_t word = 0; word < session.game->strideMovement; ++word) {
        result[static_cast<size_t>(word)] = session.scratch.rigidGroupIndexMasks[base + static_cast<size_t>(word)];
    }
    return result;
}

MaskVector getCellRigidMovementAppliedMask(const FullState& session, int32_t tileIndex) {
    MaskVector result(static_cast<size_t>(session.game->strideMovement), 0);
    const size_t base = static_cast<size_t>(tileIndex * session.game->strideMovement);
    for (int32_t word = 0; word < session.game->strideMovement; ++word) {
        result[static_cast<size_t>(word)] = session.scratch.rigidMovementAppliedMasks[base + static_cast<size_t>(word)];
    }
    return result;
}

int32_t getShiftedMask5(const MaskVector& value, int32_t shift) {
    const int32_t word = shift / static_cast<int32_t>(kMaskWordBits);
    const int32_t bit = shift & static_cast<int32_t>(kMaskWordBitMask);
    MaskWordUnsigned result = 0;
    if (word < static_cast<int32_t>(value.size())) {
        result = static_cast<MaskWordUnsigned>(value[static_cast<size_t>(word)]) >> bit;
    }
    if (bit > static_cast<int32_t>(kMaskWordBits - 5U) && word + 1 < static_cast<int32_t>(value.size())) {
        result |= static_cast<MaskWordUnsigned>(value[static_cast<size_t>(word + 1)]) << (kMaskWordBits - bit);
    }
    return static_cast<int32_t>(result & 0x1F);
}

void orMovementLayerClearMask(MaskVector& movementsClear, int32_t layerIndex) {
    if (layerIndex < 0) {
        return;
    }
    const int32_t shift = 5 * layerIndex;
    const int32_t word = shift / static_cast<int32_t>(kMaskWordBits);
    const int32_t bit = shift & static_cast<int32_t>(kMaskWordBitMask);
    if (word >= static_cast<int32_t>(movementsClear.size())) {
        return;
    }
    const MaskWordUnsigned lowMask = MaskWordUnsigned{0x1F} << bit;
    movementsClear[static_cast<size_t>(word)] |= static_cast<MaskWord>(lowMask);
    if (bit > static_cast<int32_t>(kMaskWordBits - 5U) && word + 1 < static_cast<int32_t>(movementsClear.size())) {
        const MaskWordUnsigned highMask = MaskWordUnsigned{0x1F} >> (kMaskWordBits - bit);
        movementsClear[static_cast<size_t>(word + 1)] |= static_cast<MaskWord>(highMask);
    }
}

void markMovementLayerClear(MaskVector& movementsClear, int32_t layerIndex) {
    orMovementLayerClearMask(movementsClear, layerIndex);
}

void clearShiftedMask5(MaskVector& value, int32_t shift) {
    const int32_t word = shift / static_cast<int32_t>(kMaskWordBits);
    const int32_t bit = shift & static_cast<int32_t>(kMaskWordBitMask);
    if (word >= static_cast<int32_t>(value.size())) {
        return;
    }
    const MaskWordUnsigned lowMask = MaskWordUnsigned{0x1F} << bit;
    value[static_cast<size_t>(word)] &= ~static_cast<MaskWord>(lowMask);
    if (bit > static_cast<int32_t>(kMaskWordBits - 5U) && word + 1 < static_cast<int32_t>(value.size())) {
        const MaskWordUnsigned highMask = MaskWordUnsigned{0x1F} >> (kMaskWordBits - bit);
        value[static_cast<size_t>(word + 1)] &= ~static_cast<MaskWord>(highMask);
    }
}

template<bool Sparse>
void setCellMovementsFromWordsImpl(FullState& session, int32_t tileIndex, const MaskWord* movements, const uint32_t* words = nullptr, size_t wordCount = 0) {
    const int32_t stride = session.game->strideMovement;
    const size_t base = static_cast<size_t>(tileIndex * stride);
    const int32_t columnIndex = tileIndex / currentLevelHeight(session);
    const int32_t rowIndex = tileIndex % currentLevelHeight(session);
    const size_t columnBase = static_cast<size_t>(columnIndex * stride);
    const size_t rowBase = static_cast<size_t>(rowIndex * stride);
    MaskWord clearedAny = 0;
    bool changedAny = false;
    uint64_t changedBitCount = 0;
    uint64_t clearedBitCount = 0;
    const size_t count = Sparse ? wordCount : static_cast<size_t>(stride);
    for (size_t slot = 0; slot < count; ++slot) {
        const int32_t word = Sparse ? static_cast<int32_t>(words[slot]) : static_cast<int32_t>(slot);
        const MaskWord oldValue = session.scratch.liveMovements[base + static_cast<size_t>(word)];
        const MaskWord value = movements[static_cast<size_t>(word)];
        changedAny = changedAny || oldValue != value;
        const MaskWordUnsigned changedWordBits = static_cast<MaskWordUnsigned>(oldValue ^ value);
        const MaskWordUnsigned clearedWordBits = static_cast<MaskWordUnsigned>(oldValue & ~value);
        if (gRuntimeCountersEnabled) {
            changedBitCount += static_cast<uint64_t>(maskWordPopcount(changedWordBits));
            clearedBitCount += static_cast<uint64_t>(maskWordPopcount(clearedWordBits));
        }
        if (oldValue != value) {
            updateMovementCellIndexForWordChange(session, tileIndex, word, oldValue, value);
        }
        clearedAny |= static_cast<MaskWord>(clearedWordBits);
        session.scratch.liveMovements[base + static_cast<size_t>(word)] = value;
        session.scratch.columnMovementMasks[columnBase + static_cast<size_t>(word)] |= value;
        session.scratch.rowMovementMasks[rowBase + static_cast<size_t>(word)] |= value;
        session.scratch.boardMovementMask[static_cast<size_t>(word)] |= value;
    }
    if (changedAny) {
        addCounter(gRuntimeCounters.maskDirtyMovementCellsChanged);
        addCounter(gRuntimeCounters.maskDirtyMovementBitsChanged, changedBitCount);
        addCounter(gRuntimeCounters.maskDirtyMovementBitsCleared, clearedBitCount);
        session.scratch.liveMovementsClean = false;
    }
    const bool needsDirtyMovementMasks =
        clearedAny != 0 || (changedAny && session.game->needsMovementLineAllMasks);
    if (needsDirtyMovementMasks) {
        addCounter(gRuntimeCounters.maskDirtyMovementMarks);
        if (clearedAny != 0) {
            addCounter(gRuntimeCounters.maskDirtyMovementClearMarks);
        } else {
            addCounter(gRuntimeCounters.maskDirtyMovementLineAllMarks);
        }
        if (static_cast<size_t>(rowIndex) < session.scratch.dirtyMovementRows.size())
            session.scratch.dirtyMovementRows[static_cast<size_t>(rowIndex)] = 1;
        if (static_cast<size_t>(columnIndex) < session.scratch.dirtyMovementColumns.size())
            session.scratch.dirtyMovementColumns[static_cast<size_t>(columnIndex)] = 1;
        session.scratch.dirtyMovementBoard = true;
        session.scratch.anyMasksDirty = true;
    }
}

void setCellMovementsFromWords(FullState& session, int32_t tileIndex, const MaskWord* movements) {
    setCellMovementsFromWordsImpl<false>(session, tileIndex, movements);
}

void setCellMovements(FullState& session, int32_t tileIndex, const MaskVector& movements) {
    setCellMovementsFromWords(session, tileIndex, movements.data());
}

void setCellRigidGroupIndexMask(FullState& session, int32_t tileIndex, const MaskVector& masks) {
    const size_t base = static_cast<size_t>(tileIndex * session.game->strideMovement);
    for (int32_t word = 0; word < session.game->strideMovement; ++word) {
        session.scratch.rigidGroupIndexMasks[base + static_cast<size_t>(word)] = masks[static_cast<size_t>(word)];
    }
}

void setCellRigidMovementAppliedMask(FullState& session, int32_t tileIndex, const MaskVector& masks) {
    const size_t base = static_cast<size_t>(tileIndex * session.game->strideMovement);
    for (int32_t word = 0; word < session.game->strideMovement; ++word) {
        session.scratch.rigidMovementAppliedMasks[base + static_cast<size_t>(word)] = masks[static_cast<size_t>(word)];
    }
}

void ensureMovementMaskScratchShape(FullState& session) {
    const int32_t movementStride = session.game->strideMovement;
    const size_t rowMovementSize = static_cast<size_t>(std::max(currentLevelHeight(session), int32_t{0}) * movementStride);
    const size_t columnMovementSize = static_cast<size_t>(std::max(currentLevelWidth(session), int32_t{0}) * movementStride);
    const size_t boardMovementSize = static_cast<size_t>(std::max(movementStride, int32_t{0}));
    if (session.scratch.rowMovementMasks.size() != rowMovementSize) {
        session.scratch.rowMovementMasks.assign(rowMovementSize, 0);
    }
    if (session.scratch.columnMovementMasks.size() != columnMovementSize) {
        session.scratch.columnMovementMasks.assign(columnMovementSize, 0);
    }
    if (session.scratch.boardMovementMask.size() != boardMovementSize) {
        session.scratch.boardMovementMask.assign(boardMovementSize, 0);
    }
    const size_t rowCount = static_cast<size_t>(std::max(currentLevelHeight(session), int32_t{0}));
    const size_t columnCount = static_cast<size_t>(std::max(currentLevelWidth(session), int32_t{0}));
    if (session.scratch.dirtyMovementRows.size() != rowCount) {
        session.scratch.dirtyMovementRows.assign(rowCount, 0);
    }
    if (session.scratch.dirtyMovementColumns.size() != columnCount) {
        session.scratch.dirtyMovementColumns.assign(columnCount, 0);
    }
}

void clearRigidState(FullState& session) {
    std::fill(session.scratch.rigidGroupIndexMasks.begin(), session.scratch.rigidGroupIndexMasks.end(), 0);
    std::fill(session.scratch.rigidMovementAppliedMasks.begin(), session.scratch.rigidMovementAppliedMasks.end(), 0);
}

void clearMovementState(FullState& session) {
    ensureMovementMaskScratchShape(session);
    std::fill(session.scratch.liveMovements.begin(), session.scratch.liveMovements.end(), 0);
    session.scratch.liveMovementsClean = true;
    session.scratch.movementCellIndexDirty = true;
    std::fill(session.scratch.rowMovementMasks.begin(), session.scratch.rowMovementMasks.end(), 0);
    std::fill(session.scratch.columnMovementMasks.begin(), session.scratch.columnMovementMasks.end(), 0);
    std::fill(session.scratch.rowAllMovementMasks.begin(), session.scratch.rowAllMovementMasks.end(), 0);
    std::fill(session.scratch.columnAllMovementMasks.begin(), session.scratch.columnAllMovementMasks.end(), 0);
    std::fill(session.scratch.boardMovementMask.begin(), session.scratch.boardMovementMask.end(), 0);
    std::fill(session.scratch.dirtyMovementRows.begin(), session.scratch.dirtyMovementRows.end(), 0);
    std::fill(session.scratch.dirtyMovementColumns.begin(), session.scratch.dirtyMovementColumns.end(), 0);
    session.scratch.dirtyMovementBoard = false;
    clearRigidState(session);

    const bool objectDirty = session.scratch.dirtyObjectBoard
        || std::any_of(session.scratch.dirtyObjectRows.begin(), session.scratch.dirtyObjectRows.end(), [](uint8_t value) { return value != 0; })
        || std::any_of(session.scratch.dirtyObjectColumns.begin(), session.scratch.dirtyObjectColumns.end(), [](uint8_t value) { return value != 0; });
    if (!objectDirty) {
        session.scratch.anyMasksDirty = false;
    }
}

void setShiftedMask5(MaskVector& value, int32_t shift, int32_t bits) {
    const int32_t word = shift / static_cast<int32_t>(kMaskWordBits);
    const int32_t bit = shift & static_cast<int32_t>(kMaskWordBitMask);
    if (word >= static_cast<int32_t>(value.size())) {
        return;
    }
    const MaskWordUnsigned packedBits = static_cast<MaskWordUnsigned>(bits & 0x1F);
    value[static_cast<size_t>(word)] |= static_cast<MaskWord>(packedBits << bit);
    if (bit > static_cast<int32_t>(kMaskWordBits - 5U) && word + 1 < static_cast<int32_t>(value.size())) {
        value[static_cast<size_t>(word + 1)] |= static_cast<MaskWord>(packedBits >> (kMaskWordBits - bit));
    }
}

std::vector<int32_t> findLayersInMask(const FullState& session, const MaskVector& cellMask) {
    std::vector<int32_t> layers;
    for (int32_t objectId = 0; objectId < session.game->objectCount; ++objectId) {
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        if (word < cellMask.size() && (cellMask[static_cast<size_t>(word)] & maskBit(static_cast<uint32_t>(objectId))) != 0) {
            if (static_cast<size_t>(objectId) < session.game->objectsById.size()) {
                const auto& object = session.game->objectsById[static_cast<size_t>(objectId)];
                if (object.layer >= 0) {
                    layers.push_back(object.layer);
                }
            }
        }
    }
    std::sort(layers.begin(), layers.end());
    layers.erase(std::unique(layers.begin(), layers.end()), layers.end());
    return layers;
}

int32_t inputToDirectionMask(ps_input input) {
    switch (input) {
        case PS_INPUT_UP: return 1;
        case PS_INPUT_LEFT: return 4;
        case PS_INPUT_DOWN: return 2;
        case PS_INPUT_RIGHT: return 8;
        case PS_INPUT_ACTION: return 16;
        default: return 0;
    }
}

bool inputSpecializationEnabledInternal() {
    static const bool enabled = []() {
        const char* value = std::getenv("PUZZLESCRIPT_INPUT_SPECIALIZATION");
        return value == nullptr || std::strcmp(value, "0") != 0;
    }();
    return enabled;
}

uint8_t inputSpecializationMaskForDirectionMaskInternal(int32_t directionMask) {
    switch (directionMask) {
        case 1: return 1u << PS_INPUT_UP;
        case 4: return 1u << PS_INPUT_LEFT;
        case 2: return 1u << PS_INPUT_DOWN;
        case 8: return 1u << PS_INPUT_RIGHT;
        case 16: return 1u << PS_INPUT_ACTION;
        default: return 1u << PS_INPUT_TICK;
    }
}

std::pair<int32_t, int32_t> directionMaskToDelta(int32_t directionMask) {
    switch (directionMask) {
        case 1: return {0, -1};
        case 2: return {0, 1};
        case 4: return {-1, 0};
        case 8: return {1, 0};
        case 16: return {0, 0};
        default: return {0, 0};
    }
}

// True when the per-object cell index matches the current board exactly.
bool objectCellIndexReady(const FullState& session) {
#if PS_INTERPRETER_OBJECT_CELL_INDEX
    const int32_t tileCount = currentLevelWidth(session) * currentLevelHeight(session);
    return !session.scratch.objectCellIndexDirty
        && session.scratch.objectCellBitTileCount == tileCount
        && session.scratch.objectCellBits.size() == static_cast<size_t>(session.game->objectCount) * objectCellWordCount(session)
        && session.scratch.objectCellCounts.size() == static_cast<size_t>(session.game->objectCount);
#else
    (void)session;
    return false;
#endif
}

bool seedPlayerMovements(FullState& session, int32_t directionMask) {
    const Game& game = *session.game;
    if (directionMask == 0 || game.playerMask == kNullMaskOffset) {
        return false;
    }
    const MaskWord* playerMask = maskPtr(game, game.playerMask);
    const uint32_t wordCount = game.wordCount;

    bool changed = false;
    const int32_t tileCount = currentLevelWidth(session) * currentLevelHeight(session);
    const uint32_t objectStride = static_cast<uint32_t>(game.strideObject);
    const uint32_t movementStride = static_cast<uint32_t>(game.strideMovement);
    MaskVector playerCellMask;
    MaskVector movementMask;
    // Sets the input direction on every player layer in a tile that holds
    // the player (all player objects, for an aggregate Player).
    const auto seedTile = [&](int32_t tileIndex) {
        const MaskWord* cellMaskPtr = getCellObjectsPtr(session, tileIndex);
        if (!game.playerMaskAggregate) {
            if (!anyBitsInCommon(cellMaskPtr, objectStride, playerMask, wordCount)) {
                return;
            }
        } else {
            for (uint32_t word = 0; word < wordCount; ++word) {
                if ((cellMaskPtr[word] & playerMask[word]) != playerMask[word]) {
                    return;
                }
            }
        }

        playerCellMask.resize(objectStride);
        for (uint32_t word = 0; word < objectStride; ++word) {
            const MaskWord pm = word < wordCount ? playerMask[word] : 0;
            playerCellMask[word] = cellMaskPtr[word] & pm;
        }
        const auto layers = findLayersInMask(session, playerCellMask);
        if (layers.empty()) {
            return;
        }

        const MaskWord* movementSrc = getCellMovementsPtr(session, tileIndex);
        movementMask.assign(movementSrc, movementSrc + movementStride);
        bool tileChanged = false;
        for (const int32_t layer : layers) {
            const int32_t shift = 5 * layer;
            const int32_t before = getShiftedMask5(movementMask, shift);
            setShiftedMask5(movementMask, shift, directionMask);
            const int32_t after = getShiftedMask5(movementMask, shift);
            tileChanged = tileChanged || before != after;
        }
        if (tileChanged) {
            setCellMovements(session, tileIndex, movementMask);
            changed = true;
        }
    };

#if PS_INTERPRETER_OBJECT_CELL_INDEX
    // Visit only the tiles the object-cell index says hold player objects
    // (union over Player's objects, or intersection for an aggregate),
    // instead of the whole board. Usually that is a single tile.
    if (objectCellIndexReady(session)) {
        const size_t cellWordCount = objectCellWordCount(session);
        for (size_t cellWord = 0; cellWord < cellWordCount; ++cellWord) {
            MaskWordUnsigned tiles = game.playerMaskAggregate ? ~MaskWordUnsigned{0} : MaskWordUnsigned{0};
            for (uint32_t word = 0; word < wordCount; ++word) {
                MaskWordUnsigned objectBits = static_cast<MaskWordUnsigned>(playerMask[word]);
                while (objectBits != 0) {
                    const int32_t bit = maskWordCountTrailingZeros(objectBits);
                    objectBits &= objectBits - 1;
                    const int32_t objectId = static_cast<int32_t>(word) * static_cast<int32_t>(kMaskWordBits) + bit;
                    if (objectId >= game.objectCount) {
                        continue;
                    }
                    const MaskWordUnsigned cells = session.scratch.objectCellBits[static_cast<size_t>(objectId) * cellWordCount + cellWord];
                    tiles = game.playerMaskAggregate ? (tiles & cells) : (tiles | cells);
                }
            }
            while (tiles != 0) {
                const int32_t bit = maskWordCountTrailingZeros(tiles);
                tiles &= tiles - 1;
                const int32_t tileIndex = static_cast<int32_t>(cellWord * kMaskWordBits) + bit;
                if (tileIndex < tileCount) {
                    seedTile(tileIndex);
                }
            }
        }
        return changed;
    }
#endif
    for (int32_t tileIndex = 0; tileIndex < tileCount; ++tileIndex) {
        seedTile(tileIndex);
    }

    return changed;
}

bool cellContainsPlayer(const FullState& session, int32_t tileIndex) {
    const Game& game = *session.game;
    if (game.playerMask == kNullMaskOffset) {
        return false;
    }
    const MaskWord* playerMask = maskPtr(game, game.playerMask);
    const uint32_t wordCount = game.wordCount;
    const MaskWord* cellMask = getCellObjectsPtr(session, tileIndex);
    if (!game.playerMaskAggregate) {
        return anyBitsInCommon(cellMask, wordCount, playerMask, wordCount);
    }
    return bitsSetInArray(playerMask, wordCount, cellMask, wordCount);
}

std::vector<int32_t> collectPlayerPositions(const FullState& session) {
    std::vector<int32_t> positions;
    if (session.game->playerMask == kNullMaskOffset) {
        return positions;
    }
    const int32_t tileCount = currentLevelWidth(session) * currentLevelHeight(session);
    for (int32_t tileIndex = 0; tileIndex < tileCount; ++tileIndex) {
        if (cellContainsPlayer(session, tileIndex)) {
            positions.push_back(tileIndex);
        }
    }
    return positions;
}

bool resolveOneLayerMovement(FullState& session, TurnResult& out, int32_t tileIndex, int32_t layer, int32_t directionMask, bool emitAudio) {
    const auto [dx, dy] = directionMaskToDelta(directionMask);
    const int32_t x = tileIndex / currentLevelHeight(session);
    const int32_t y = tileIndex % currentLevelHeight(session);
    const int32_t targetX = x + dx;
    const int32_t targetY = y + dy;
    if (targetX < 0 || targetX >= currentLevelWidth(session) || targetY < 0 || targetY >= currentLevelHeight(session)) {
        return false;
    }

    const int32_t targetIndex = tileIndex + dy + dx * currentLevelHeight(session);
    const Game& game = *session.game;
    const MaskWord* layerMask = maskPtr(game, game.layerMaskOffsets[static_cast<size_t>(layer)]);
    const uint32_t wordCount = game.wordCount;
#if PS_INTERPRETER_TUNING
    // Reject collisions before allocating the two writable cell masks.
    const MaskWord* targetWords = getCellObjectsPtr(session, targetIndex);
    if (directionMask != 16 && anyBitsInCommon(targetWords, game.strideObject, layerMask, wordCount)) {
        return false;
    }
    // Both setters run after audio/debug processing, so the original cell
    // remains available without another owning copy.
    const MaskWord* sourceMaskBeforeMove = getCellObjectsPtr(session, tileIndex);
    MaskVector sourceMask = getCellObjects(session, tileIndex);
    MaskVector targetMask = getCellObjects(session, targetIndex);
    for (size_t word = 0; word < sourceMask.size() && word < wordCount; ++word) {
        const MaskWord moving = sourceMask[word] & layerMask[word];
        sourceMask[word] &= ~layerMask[word];
        targetMask[word] |= moving;
    }
#else
    MaskVector sourceMask = getCellObjects(session, tileIndex);
    const MaskVector sourceMaskBeforeMove = sourceMask;
    MaskVector targetMask = getCellObjects(session, targetIndex);
    if (directionMask != 16 && anyBitsInCommon(targetMask.data(), targetMask.size(), layerMask, wordCount)) {
        return false;
    }

    MaskVector movingEntities = sourceMask;
    for (size_t word = 0; word < movingEntities.size() && word < wordCount; ++word) {
        movingEntities[word] &= layerMask[word];
        sourceMask[word] &= ~layerMask[word];
        targetMask[word] |= movingEntities[word];
    }

#endif

    if (emitAudio && static_cast<size_t>(layer) < game.sfxMovementMasks.size()) {
        for (const auto& entry : game.sfxMovementMasks[static_cast<size_t>(layer)]) {
            const MaskWord* entryObjectMask = maskPtr(game, entry.objectMask);
            if (entryObjectMask == nullptr) continue;
#if PS_INTERPRETER_TUNING
            if (!anyBitsInCommon(sourceMaskBeforeMove, sourceMask.size(), entryObjectMask, wordCount)) {
#else
            if (!anyBitsInCommon(sourceMaskBeforeMove.data(), sourceMaskBeforeMove.size(),
                                 entryObjectMask, wordCount)) {
#endif
                continue;
            }
            const MaskWord* entryDirectionMask = maskPtr(game, entry.directionMask);
            if (entryDirectionMask == nullptr) continue;
            const uint32_t wIdx = movementWordIndexForLayer(static_cast<uint32_t>(layer));
            const uint32_t bIdx = movementBitShiftForLayer(static_cast<uint32_t>(layer));
            const int32_t dirBits = (wIdx < entry.directionMaskWidth)
                ? static_cast<int32_t>((entryDirectionMask[wIdx] >> bIdx) & 0x1F) : 0;
            if ((dirBits & directionMask) == 0) {
                continue;
            }
            appendAudioEvent(out, entry.seed, "canmove");
        }
    }

    if (movementDebugEnabled()) {
#if PS_INTERPRETER_TUNING
        MaskVector movingEntities = getCellObjects(session, tileIndex);
        for (size_t word = 0; word < movingEntities.size() && word < wordCount; ++word) {
            movingEntities[word] &= layerMask[word];
        }
#endif
        std::ostringstream stream;
        stream << "resolve tile=(" << x << "," << y << ")"
               << " target=(" << targetX << "," << targetY << ")"
               << " layer=" << layer
               << " objects=" << describeObjects(session, movingEntities)
               << " direction=" << describeMovements(session, getCellMovements(session, tileIndex));
        movementDebugLog(stream.str());
    }

    setCellObjects(session, tileIndex, sourceMask);
    setCellObjects(session, targetIndex, targetMask);
    return true;
}

MovementResolveOutcome resolveMovements(FullState& session, TurnResult& out, std::vector<bool>* bannedGroups, bool emitAudio) {
    MovementResolveOutcome outcome;
    bool moved = true;
    const int32_t tileCount = currentLevelWidth(session) * currentLevelHeight(session);
    while (moved) {
        moved = false;
        const uint32_t movementStride = static_cast<uint32_t>(session.game->strideMovement);
        for (int32_t tileIndex = 0; tileIndex < tileCount; ++tileIndex) {
            const MaskWord* movementMaskPtr = getCellMovementsPtr(session, tileIndex);
            if (!anyBitsSet(movementMaskPtr, movementStride)) {
                continue;
            }
            MaskVector movementMask(movementMaskPtr, movementMaskPtr + movementStride);
            bool changedTile = false;
            bool preventAggregateSplit = false;

            // Aggregate player movement must be atomic across all player layers present in the cell.
            // If one layer is blocked, none of the player layers should move.
            if (session.game->playerMaskAggregate && cellContainsPlayer(session, tileIndex)) {
                const Game& game = *session.game;
                const size_t aggregatePlayerCount = collectPlayerPositions(session).size();
                const MaskVector cellMask = getCellObjects(session, tileIndex);
                MaskVector playerCellMask = cellMask;
                const MaskWord* playerMaskWords = maskPtr(game, game.playerMask);
                for (uint32_t word = 0; word < game.wordCount && word < playerCellMask.size(); ++word) {
                    playerCellMask[word] &= playerMaskWords[word];
                }
                const auto playerLayers = findLayersInMask(session, playerCellMask);
                if (!playerLayers.empty()) {
                    int32_t playerDirection = 0;
                    bool playerHasMovement = false;
                    for (const int32_t layer : playerLayers) {
                        const int32_t layerMovement = getShiftedMask5(movementMask, 5 * layer);
                        if (layerMovement == 0) {
                            continue;
                        }
                        playerHasMovement = true;
                        if (playerDirection == 0) {
                            playerDirection = layerMovement;
                        } else if (playerDirection != layerMovement) {
                            // Mixed directions across the aggregate player: fall back to per-layer behavior.
                            playerHasMovement = false;
                            break;
                        }
                    }

                    if (playerHasMovement && playerDirection != 0) {
                        const auto [pdx, pdy] = directionMaskToDelta(playerDirection);
                        const int32_t x = tileIndex / currentLevelHeight(session);
                        const int32_t y = tileIndex % currentLevelHeight(session);
                        const int32_t targetX = x + pdx;
                        const int32_t targetY = y + pdy;
                        bool canMoveAll = true;
                        if (targetX < 0 || targetX >= currentLevelWidth(session) || targetY < 0 || targetY >= currentLevelHeight(session)) {
                            canMoveAll = false;
                            preventAggregateSplit = true;
                        } else {
                            const int32_t targetIndex = tileIndex + pdy + pdx * currentLevelHeight(session);
                            const MaskVector targetMaskAll = getCellObjects(session, targetIndex);
                            bool blockedByPlayerConstituent = false;
                            for (const int32_t layer : playerLayers) {
                                const int32_t layerMovement = getShiftedMask5(movementMask, 5 * layer);
                                if (layerMovement == 0) {
                                    continue;
                                }
                                const MaskWord* layerMask = maskPtr(game, game.layerMaskOffsets[static_cast<size_t>(layer)]);
                                if (playerDirection != 16 && anyBitsInCommon(targetMaskAll.data(), targetMaskAll.size(), layerMask, game.wordCount)) {
                                    canMoveAll = false;
                                    blockedByPlayerConstituent = blockedByPlayerConstituent
                                        || anyBitsInCommon(targetMaskAll.data(), targetMaskAll.size(), playerMaskWords, game.wordCount);
                                    break;
                                }
                            }
                            preventAggregateSplit = blockedByPlayerConstituent || aggregatePlayerCount <= 1;

                            if (canMoveAll) {
                                MaskVector sourceMask = getCellObjects(session, tileIndex);
                                MaskVector targetMask = getCellObjects(session, targetIndex);
                                for (const int32_t layer : playerLayers) {
                                    const int32_t layerMovement = getShiftedMask5(movementMask, 5 * layer);
                                    if (layerMovement == 0) {
                                        continue;
                                    }
                                    const MaskWord* layerMask = maskPtr(game, game.layerMaskOffsets[static_cast<size_t>(layer)]);
                                    for (size_t word = 0; word < sourceMask.size() && word < game.wordCount; ++word) {
                                        const MaskWord moving = sourceMask[word] & layerMask[word];
                                        sourceMask[word] &= ~layerMask[word];
                                        targetMask[word] |= moving;
                                    }
                                    clearShiftedMask5(movementMask, 5 * layer);
                                }
                                setCellObjects(session, tileIndex, sourceMask);
                                setCellObjects(session, targetIndex, targetMask);
                                moved = true;
                                outcome.moved = true;
                                changedTile = true;
                            }
                        }
                    }
                }
            }

            for (int32_t layer = 0; layer < session.game->layerCount; ++layer) {
                const int32_t layerMovement = getShiftedMask5(movementMask, 5 * layer);
                if (layerMovement == 0) {
                    continue;
                }
                // Prevent per-layer movement from splitting aggregate player pieces.
                if (preventAggregateSplit && session.game->playerMaskAggregate && cellContainsPlayer(session, tileIndex)) {
                    const Game& game = *session.game;
                    const MaskWord* cellMask = getCellObjectsPtr(session, tileIndex);
                    const MaskWord* playerMaskWords = maskPtr(game, game.playerMask);
                    const MaskWord* layerMask = maskPtr(game, game.layerMaskOffsets[static_cast<size_t>(layer)]);
                    bool blocked = false;
                    for (uint32_t word = 0; word < game.wordCount; ++word) {
                        if (((cellMask[word] & playerMaskWords[word]) & layerMask[word]) != 0) {
                            blocked = true;
                            break;
                        }
                    }
                    if (blocked) {
                        continue;
                    }
                }
                if (resolveOneLayerMovement(session, out, tileIndex, layer, layerMovement, emitAudio)) {
                    clearShiftedMask5(movementMask, 5 * layer);
                    moved = true;
                    outcome.moved = true;
                    changedTile = true;
                }
            }
            if (changedTile) {
                setCellMovements(session, tileIndex, movementMask);
            }
        }
    }

    // Only rigid rollback and cantmove sounds observe unresolved movements.
    if (!session.game->rigid && (!emitAudio || session.game->sfxMovementFailureMasks.empty())) {
        clearMovementState(session);
        return outcome;
    }
    const uint32_t failureMovementStride = static_cast<uint32_t>(session.game->strideMovement);
    for (int32_t tileIndex = 0; tileIndex < tileCount; ++tileIndex) {
        const MaskWord* movementMaskPtr2 = getCellMovementsPtr(session, tileIndex);
        if (!anyBitsSet(movementMaskPtr2, failureMovementStride)) {
            continue;
        }
        MaskVector movementMask(movementMaskPtr2, movementMaskPtr2 + failureMovementStride);

        if (session.game->rigid) {
            MaskVector rigidMovementAppliedMask = getCellRigidMovementAppliedMask(session, tileIndex);
            if (anyBitsSet(rigidMovementAppliedMask)) {
                for (size_t word = 0; word < movementMask.size() && word < rigidMovementAppliedMask.size(); ++word) {
                    movementMask[word] &= rigidMovementAppliedMask[word];
                }
                if (anyBitsSet(movementMask)) {
                    for (int32_t layer = 0; layer < session.game->layerCount; ++layer) {
                        if (getShiftedMask5(movementMask, 5 * layer) == 0) {
                            continue;
                        }
                        const MaskVector rigidGroupIndexMask = getCellRigidGroupIndexMask(session, tileIndex);
                        const int32_t rigidGroupIndex = getShiftedMask5(rigidGroupIndexMask, 5 * layer) - 1;
                        if (rigidGroupIndex >= 0
                            && static_cast<size_t>(rigidGroupIndex) < session.game->rigidGroupIndexToGroupIndex.size()) {
                            const int32_t groupIndex = session.game->rigidGroupIndexToGroupIndex[static_cast<size_t>(rigidGroupIndex)];
                            if (bannedGroups != nullptr && groupIndex >= 0) {
                                if (static_cast<size_t>(groupIndex) >= bannedGroups->size()) {
                                    bannedGroups->resize(static_cast<size_t>(groupIndex + 1), false);
                                }
                                if (!(*bannedGroups)[static_cast<size_t>(groupIndex)]) {
                                    (*bannedGroups)[static_cast<size_t>(groupIndex)] = true;
                                    outcome.shouldUndo = true;
                                    std::ostringstream stream;
                                    stream << "unresolved movement at tile=" << tileIndex
                                           << " layer=" << layer
                                           << " rigid_group_index=" << rigidGroupIndex
                                           << " bans_group=" << groupIndex;
                                    rigidDebugLog(stream.str());
                                }
                            }
                        }
                        break;
                    }
                }
            }
        }

        if (emitAudio && !session.game->sfxMovementFailureMasks.empty()) {
            const Game& game = *session.game;
            const MaskVector cellMask = getCellObjects(session, tileIndex);
            for (const auto& entry : game.sfxMovementFailureMasks) {
                const MaskWord* entryObjectMask = maskPtr(game, entry.objectMask);
                if (entryObjectMask == nullptr) continue;
                if (!anyBitsInCommon(cellMask.data(), cellMask.size(), entryObjectMask, game.wordCount)) {
                    continue;
                }
                const MaskWord* entryDirectionMask = maskPtr(game, entry.directionMask);
                if (entryDirectionMask == nullptr) continue;
                if (!anyBitsInCommon(entryDirectionMask, entry.directionMaskWidth,
                                     movementMask.data(), movementMask.size())) {
                    continue;
                }
                appendAudioEvent(out, entry.seed, "cantmove");
            }
        }
    }

    clearMovementState(session);
    return outcome;
}

bool matchesAdvancedMovementPatternAt(
    const FullState& session,
    const Pattern& pattern,
    const MaskWord* objects,
    const MaskWord* movements
) {
    const Game& game = *session.game;
    const uint32_t objectWordCount = game.wordCount;
    const uint32_t movementWordCount = game.movementWordCount;
    const MaskWord* arena = game.maskArena.data();

    for (uint32_t i = 0; i < pattern.anyMovementsCount; ++i) {
        const MaskOffset offset = game.anyMovementOffsets[pattern.anyMovementsFirst + i];
        const MaskWord* anyMask = arena + offset;
        bool found = false;
        for (uint32_t w = 0; w < movementWordCount; ++w) {
            if ((movements[w] & anyMask[w]) != 0) {
                found = true;
                break;
            }
        }
        if (!found) {
            return false;
        }
    }
    for (const auto& coupledMask : pattern.layerCoupledMovementMasks) {
        if (!layerCoupledMovementMaskTermMatches(
                objects, movements, objectWordCount, movementWordCount, game, coupledMask)) {
            return false;
        }
    }
    return true;
}

PS_ALWAYS_INLINE bool matchesPatternAt(
    const FullState& session,
    const Pattern& pattern,
    int32_t tileIndex
) {
    addCounter(gRuntimeCounters.patternTests);
    if (pattern.kind != Pattern::Kind::CellPattern) {
        return false;
    }
    const Game& game = *session.game;
    const uint32_t objectWordCount   = game.wordCount;
    const uint32_t movementWordCount = game.movementWordCount;
    const MaskWord* objects   = getCellObjectsPtr(session, tileIndex);
    const MaskWord* movements = getCellMovementsPtr(session, tileIndex);
    const MaskWord* arena    = game.maskArena.data();

#if PS_PATTERN_MATCH_KERNEL > 0 && PS_PATTERN_MATCH_KERNEL < 4
    if (!mask_experiment::matches<static_cast<mask_experiment::Kernel>(PS_PATTERN_MATCH_KERNEL)>(
            objects, pattern.hasObjectsPresent ? arena + pattern.objectsPresent : nullptr,
            pattern.hasObjectsMissing ? arena + pattern.objectsMissing : nullptr, objectWordCount)) {
        return false;
    }
#else
    if (pattern.hasObjectsPresent) {
        const MaskWord* objectsPresent = arena + pattern.objectsPresent;
#if PS_PATTERN_MATCH_KERNEL == 6 || PS_PATTERN_MATCH_KERNEL == 9 || PS_PATTERN_MATCH_KERNEL == 10
        if (!mask_experiment::earlyLoop<true, PS_PATTERN_MATCH_KERNEL != 6>(objects, objectsPresent, objectWordCount)) return false;
#else
        for (uint32_t w = 0; w < objectWordCount; ++w) {
#if PS_PATTERN_MATCH_KERNEL == 4
            if (!mask_experiment::earlyWord<true>(objects[w], objectsPresent[w])) {
#else
            if ((objects[w] & objectsPresent[w]) != objectsPresent[w]) {
#endif
                return false;
            }
        }
#endif
    }
    if (pattern.hasObjectsMissing) {
        const MaskWord* objectsMissing = arena + pattern.objectsMissing;
#if PS_PATTERN_MATCH_KERNEL == 6 || PS_PATTERN_MATCH_KERNEL == 9 || PS_PATTERN_MATCH_KERNEL == 10
        if (!mask_experiment::earlyLoop<false, PS_PATTERN_MATCH_KERNEL != 6>(objects, objectsMissing, objectWordCount)) return false;
#else
        for (uint32_t w = 0; w < objectWordCount; ++w) {
#if PS_PATTERN_MATCH_KERNEL == 4
            if (!mask_experiment::earlyWord<false>(objects[w], objectsMissing[w])) {
#else
            if ((objects[w] & objectsMissing[w]) != 0) {
#endif
                return false;
            }
        }
#endif
    }
#endif
    for (uint32_t i = 0; i < pattern.anyObjectsCount; ++i) {
        const MaskOffset offset = game.anyObjectOffsets[pattern.anyObjectsFirst + i];
        const MaskWord* anyMask = arena + offset;
        bool found = false;
        for (uint32_t w = 0; w < objectWordCount; ++w) {
            if ((objects[w] & anyMask[w]) != 0) {
                found = true;
                break;
            }
        }
        if (!found) {
            return false;
        }
    }
#if PS_PATTERN_MATCH_KERNEL > 0 && PS_PATTERN_MATCH_KERNEL < 4
    if (!mask_experiment::matches<static_cast<mask_experiment::Kernel>(PS_PATTERN_MATCH_KERNEL)>(
            movements, pattern.hasMovementsPresent ? arena + pattern.movementsPresent : nullptr,
            pattern.hasMovementsMissing ? arena + pattern.movementsMissing : nullptr, movementWordCount)) {
        return false;
    }
#else
    if (pattern.hasMovementsPresent) {
        const MaskWord* movementsPresent = arena + pattern.movementsPresent;
#if PS_PATTERN_MATCH_KERNEL == 6 || PS_PATTERN_MATCH_KERNEL == 9 || PS_PATTERN_MATCH_KERNEL == 10
        if (!mask_experiment::earlyLoop<true, PS_PATTERN_MATCH_KERNEL != 6>(movements, movementsPresent, movementWordCount)) return false;
#else
        for (uint32_t w = 0; w < movementWordCount; ++w) {
#if PS_PATTERN_MATCH_KERNEL == 4
            if (!mask_experiment::earlyWord<true>(movements[w], movementsPresent[w])) {
#else
            if ((movements[w] & movementsPresent[w]) != movementsPresent[w]) {
#endif
                return false;
            }
        }
#endif
    }
    if (pattern.hasMovementsMissing) {
        const MaskWord* movementsMissing = arena + pattern.movementsMissing;
#if PS_PATTERN_MATCH_KERNEL == 6 || PS_PATTERN_MATCH_KERNEL == 9 || PS_PATTERN_MATCH_KERNEL == 10
        if (!mask_experiment::earlyLoop<false, PS_PATTERN_MATCH_KERNEL != 6>(movements, movementsMissing, movementWordCount)) return false;
#else
        for (uint32_t w = 0; w < movementWordCount; ++w) {
#if PS_PATTERN_MATCH_KERNEL == 4
            if (!mask_experiment::earlyWord<false>(movements[w], movementsMissing[w])) {
#else
            if ((movements[w] & movementsMissing[w]) != 0) {
#endif
                return false;
            }
        }
#endif
    }
#endif
    if (pattern.anyMovementsCount != 0 || !pattern.layerCoupledMovementMasks.empty()) {
        if (!matchesAdvancedMovementPatternAt(session, pattern, objects, movements)) {
            return false;
        }
    }
    addCounter(gRuntimeCounters.patternMatches);
    return true;
}

#if PS_INTERPRETER_TUNING
// Keep the word-index arrays and uncommon branches out of the common updater.
#if defined(_MSC_VER)
__declspec(noinline)
#elif defined(__GNUC__) || defined(__clang__)
__attribute__((noinline))
#endif
bool applyStaticReplacementWords(FullState& session, const Replacement& replacement, int32_t tileIndex) {
    const Game& game = *session.game;
    const MaskWord* objectsClear = maskPtr(game, replacement.objectsClear);
    const MaskWord* objectsSet = maskPtr(game, replacement.objectsSet);
    const MaskWord* movementsClear = maskPtr(game, replacement.movementsClear);
    const MaskWord* movementsSet = maskPtr(game, replacement.movementsSet);
    const MaskWord* movementsLayerMask = replacement.hasMovementsLayerMask
        ? maskPtr(game, replacement.movementsLayerMask) : nullptr;
    const MaskWord* oldObjects = getCellObjectsPtr(session, tileIndex);
    const MaskWord* oldMovements = getCellMovementsPtr(session, tileIndex);
    MaskVector& objects = session.scratch.replacementObjectsScratch;
    MaskVector& movements = session.scratch.replacementMovementsScratch;
    if (objects.size() != game.wordCount) objects.resize(game.wordCount);
    if (movements.size() != game.movementWordCount) movements.resize(game.movementWordCount);
    uint32_t objectWords[8], movementWords[16];
    size_t objectCount = 0, movementCount = 0;
    uint32_t remaining = replacement.staticObjectWords;
    while (remaining != 0) {
        const uint32_t word = static_cast<uint32_t>(maskWordCountTrailingZeros(remaining));
        remaining &= remaining - 1;
        const MaskWord before = oldObjects[word];
        const MaskWord clear = objectsClear ? objectsClear[word] : 0;
        const MaskWord set = objectsSet ? objectsSet[word] : 0;
        const MaskWord after = (before & ~clear) | set;
        if (before == after) continue;
        // Match accumulateMaskWords: a nonempty short sound mask grows on
        // the first object change, including destruction-only changes.
        if (objectCount == 0) {
            if (!session.scratch.pendingCreateMask.empty() && session.scratch.pendingCreateMask.size() < game.wordCount)
                session.scratch.pendingCreateMask.resize(game.wordCount, 0);
            if (!session.scratch.pendingDestroyMask.empty() && session.scratch.pendingDestroyMask.size() < game.wordCount)
                session.scratch.pendingDestroyMask.resize(game.wordCount, 0);
        }
        objects[word] = after;
        objectWords[objectCount++] = word;
        if (word < session.scratch.pendingCreateMask.size())
            session.scratch.pendingCreateMask[word] |= after & ~before;
        if (word < session.scratch.pendingDestroyMask.size())
            session.scratch.pendingDestroyMask[word] |= before & ~after;
    }
    remaining = replacement.staticMovementWords;
    while (remaining != 0) {
        const uint32_t word = static_cast<uint32_t>(maskWordCountTrailingZeros(remaining));
        remaining &= remaining - 1;
        const MaskWord before = oldMovements[word];
        MaskWord clear = movementsClear ? movementsClear[word] : 0;
        if (movementsLayerMask) clear |= movementsLayerMask[word];
        const MaskWord set = movementsSet ? movementsSet[word] : 0;
        const MaskWord after = (before & ~clear) | set;
        if (before == after) continue;
        movements[word] = after;
        movementWords[movementCount++] = word;
    }
    if (objectCount) setCellObjectsFromWordsImpl<true>(session, tileIndex, objects.data(), objectWords, objectCount);
    if (movementCount) setCellMovementsFromWordsImpl<true>(session, tileIndex, movements.data(), movementWords, movementCount);
    if (objectCount == 0 && movementCount == 0) return false;
    addCounter(gRuntimeCounters.replacementsApplied);
    return true;
}
#endif

bool applyReplacementAt(FullState& session, const Rule& rule, const Pattern& pattern, int32_t tileIndex) {
    addCounter(gRuntimeCounters.replacementsAttempted);
    if (!pattern.replacement.has_value()) {
        return false;
    }
    const auto& replacement = *pattern.replacement;
    const Game& game = *session.game;
    const uint32_t objectWordCount = game.wordCount;
    const uint32_t movementWordCount = game.movementWordCount;

    if (!rule.rigid
        && !replacement.hasRandomEntityMask
        && !replacement.hasRandomDirMask
        && !ruleDebugEnabled()) {
#if PS_INTERPRETER_TUNING
        if (replacement.hasStaticWordPlan && !replacement.dynamic) {
            return applyStaticReplacementWords(session, replacement, tileIndex);
        }
#endif
        const MaskWord* oldObjects = getCellObjectsPtr(session, tileIndex);
        const MaskWord* oldMovements = getCellMovementsPtr(session, tileIndex);
        const MaskWord* objectsClear = maskPtr(game, replacement.objectsClear);
        const MaskWord* objectsSet = maskPtr(game, replacement.objectsSet);
        const MaskWord* movementsClear = maskPtr(game, replacement.movementsClear);
        const MaskWord* movementsSet = maskPtr(game, replacement.movementsSet);
        const MaskWord* movementsLayerMask = replacement.hasMovementsLayerMask
            ? maskPtr(game, replacement.movementsLayerMask)
            : nullptr;

        MaskVector& newObjects = session.scratch.replacementObjectsScratch;
        MaskVector& newMovements = session.scratch.replacementMovementsScratch;
        MaskVector& created = session.scratch.replacementCreatedScratch;
        MaskVector& destroyed = session.scratch.replacementDestroyedScratch;
#if PS_INTERPRETER_TUNING
        // These scratch buffers normally already have the required size.
        // An explicit check avoids out-of-line libc++ resize calls per cell.
        if (newObjects.size() != objectWordCount) newObjects.resize(objectWordCount);
        if (created.size() != objectWordCount) created.resize(objectWordCount);
        if (destroyed.size() != objectWordCount) destroyed.resize(objectWordCount);
        if (newMovements.size() != movementWordCount) newMovements.resize(movementWordCount);
#else
        newObjects.resize(objectWordCount);
        created.resize(objectWordCount);
        destroyed.resize(objectWordCount);
        newMovements.resize(movementWordCount);
#endif

        const ReplacementDynamic* dynamic = replacement.dynamic.get();
        if (dynamic == nullptr) {
            bool objectsChanged = false;
            bool movementsChanged = false;
            for (uint32_t word = 0; word < objectWordCount; ++word) {
                const MaskWord clearWord = objectsClear != nullptr ? objectsClear[word] : 0;
                const MaskWord setWord = objectsSet != nullptr ? objectsSet[word] : 0;
                const MaskWord before = oldObjects[word];
                const MaskWord after = (before & ~clearWord) | setWord;
                newObjects[word] = after;
                created[word] = after & ~before;
                destroyed[word] = before & ~after;
                objectsChanged = objectsChanged || after != before;
            }
            for (uint32_t word = 0; word < movementWordCount; ++word) {
                MaskWord clearWord = movementsClear != nullptr ? movementsClear[word] : 0;
                if (movementsLayerMask != nullptr) {
                    clearWord |= movementsLayerMask[word];
                }
                const MaskWord setWord = movementsSet != nullptr ? movementsSet[word] : 0;
                const MaskWord before = oldMovements[word];
                const MaskWord after = (before & ~clearWord) | setWord;
                newMovements[word] = after;
                movementsChanged = movementsChanged || after != before;
            }

            if (!objectsChanged && !movementsChanged) {
                return false;
            }
            if (objectsChanged) {
                setCellObjectsFromWords(session, tileIndex, newObjects.data());
                if (!session.scratch.pendingCreateMask.empty()) {
                    accumulateMaskWords(session.scratch.pendingCreateMask, created.data(), created.size());
                }
                if (!session.scratch.pendingDestroyMask.empty()) {
                    accumulateMaskWords(session.scratch.pendingDestroyMask, destroyed.data(), destroyed.size());
                }
            }
            if (movementsChanged) {
                setCellMovementsFromWords(session, tileIndex, newMovements.data());
            }
            addCounter(gRuntimeCounters.replacementsApplied);
            return true;
        }

        MaskVector& objectsClearScratch = session.scratch.replacementObjectsClearScratch;
        MaskVector& objectsSetScratch = session.scratch.replacementObjectsSetScratch;
        objectsClearScratch.resize(objectWordCount);
        objectsSetScratch.resize(objectWordCount);
        for (uint32_t word = 0; word < objectWordCount; ++word) {
            objectsClearScratch[word] = objectsClear != nullptr ? objectsClear[word] : 0;
            objectsSetScratch[word] = objectsSet != nullptr ? objectsSet[word] : 0;
        }
        applyInferredPropertyBindingsObjects(
            game,
            session.scratch.propertyCaptures,
            dynamic->inferredPropertyBindings,
            objectsClearScratch,
            objectsSetScratch);
        applyInferredPropertySourcesObjects(
            game,
            session.scratch.propertyCaptures,
            dynamic->inferredPropertySources,
            objectsClearScratch);

        const bool hasCoupledReplacements = !dynamic->layerCoupledMovementReplacements.empty();
        MaskVector& movementsClearScratch = session.scratch.replacementMovementsClearScratch;
        MaskVector& movementsSetScratch = session.scratch.replacementMovementsSetScratch;
        movementsClearScratch.resize(movementWordCount);
        movementsSetScratch.resize(movementWordCount);

        bool objectsChanged = false;
        bool movementsChanged = false;
        for (uint32_t word = 0; word < objectWordCount; ++word) {
            const MaskWord before = oldObjects[word];
            const MaskWord after = (before & ~objectsClearScratch[word]) | objectsSetScratch[word];
            newObjects[word] = after;
            created[word] = after & ~before;
            destroyed[word] = before & ~after;
            objectsChanged = objectsChanged || after != before;
        }
        for (uint32_t word = 0; word < movementWordCount; ++word) {
            MaskWord clearWord = movementsClear != nullptr ? movementsClear[word] : 0;
            if (movementsLayerMask != nullptr) {
                clearWord |= movementsLayerMask[word];
            }
            movementsClearScratch[word] = clearWord;
            movementsSetScratch[word] = movementsSet != nullptr ? movementsSet[word] : 0;
        }
        if (hasCoupledReplacements) {
            applyLayerCoupledMovementReplacements(
                game,
                oldObjects,
                oldMovements,
                objectWordCount,
                movementWordCount,
                movementsClearScratch,
                movementsSetScratch,
                dynamic->layerCoupledMovementReplacements,
                session.scratch.aggregateCaptures);
        }
        applyInferredAggregateBindings(
            session.scratch.aggregateCaptures,
            session.scratch.propertyCaptures,
            dynamic->inferredAggregateBindings,
            movementsSetScratch);
        applyInferredAggregatePropertyClears(
            session.scratch.propertyCaptures,
            dynamic->inferredAggregateBindings,
            movementsClearScratch);
        applyInferredPropertySourcesMovements(
            session.scratch.propertyCaptures,
            dynamic->inferredPropertySources,
            movementsClearScratch);
        applyInferredPropertyBindingsMovements(
            session.scratch.propertyCaptures,
            dynamic->inferredPropertyBindings,
            movementsClearScratch,
            movementsSetScratch);
        for (uint32_t word = 0; word < movementWordCount; ++word) {
            const MaskWord before = oldMovements[word];
            const MaskWord after = (before & ~movementsClearScratch[word]) | movementsSetScratch[word];
            newMovements[word] = after;
            movementsChanged = movementsChanged || after != before;
        }

        if (!objectsChanged && !movementsChanged) {
            return false;
        }
        if (objectsChanged) {
            setCellObjectsFromWords(session, tileIndex, newObjects.data());
            if (!session.scratch.pendingCreateMask.empty()) {
                accumulateMaskWords(session.scratch.pendingCreateMask, created.data(), created.size());
            }
            if (!session.scratch.pendingDestroyMask.empty()) {
                accumulateMaskWords(session.scratch.pendingDestroyMask, destroyed.data(), destroyed.size());
            }
        }
        if (movementsChanged) {
            setCellMovementsFromWords(session, tileIndex, newMovements.data());
        }
        addCounter(gRuntimeCounters.replacementsApplied);
        return true;
    }

    auto copyIntoScratchPair = [](MaskVector& current,
                                  MaskVector& old,
                                  const MaskWord* src,
                                  size_t n) {
        current.resize(n);
        old.resize(n);
        if (n > 0) {
            std::memcpy(current.data(), src, n * sizeof(MaskWord));
            std::memcpy(old.data(), src, n * sizeof(MaskWord));
        }
    };
    copyIntoScratchPair(session.scratch.replacementObjectsScratch,
                        session.scratch.replacementOldObjectsScratch,
                        getCellObjectsPtr(session, tileIndex),
                        static_cast<size_t>(game.strideObject));
    copyIntoScratchPair(session.scratch.replacementMovementsScratch,
                        session.scratch.replacementOldMovementsScratch,
                        getCellMovementsPtr(session, tileIndex),
                        static_cast<size_t>(game.strideMovement));
    MaskVector& objects      = session.scratch.replacementObjectsScratch;
    MaskVector& movements    = session.scratch.replacementMovementsScratch;
    const MaskVector& oldObjects   = session.scratch.replacementOldObjectsScratch;
    const MaskVector& oldMovements = session.scratch.replacementOldMovementsScratch;
    MaskVector rigidGroupIndexMask;
    MaskVector rigidMovementAppliedMask;
    bool rigidChange = false;
    // Reuse per-session scratch buffers instead of allocating a fresh
    // MaskVector per invocation. Width is stable across the session.
    auto initScratch = [](MaskVector& scratch,
                          const MaskWord* source,
                          uint32_t wordCount) {
        scratch.resize(wordCount);
        if (source != nullptr) {
            if (wordCount > 0) {
                std::memcpy(scratch.data(), source, static_cast<size_t>(wordCount) * sizeof(MaskWord));
            }
        } else {
            std::fill(scratch.begin(), scratch.end(), 0);
        }
    };
    initScratch(session.scratch.replacementObjectsClearScratch,  maskPtr(game, replacement.objectsClear),   objectWordCount);
    initScratch(session.scratch.replacementObjectsSetScratch,    maskPtr(game, replacement.objectsSet),     objectWordCount);
    initScratch(session.scratch.replacementMovementsClearScratch,maskPtr(game, replacement.movementsClear), movementWordCount);
    initScratch(session.scratch.replacementMovementsSetScratch,  maskPtr(game, replacement.movementsSet),   movementWordCount);
    MaskVector& objectsClear   = session.scratch.replacementObjectsClearScratch;
    MaskVector& objectsSet     = session.scratch.replacementObjectsSetScratch;
    MaskVector& movementsClear = session.scratch.replacementMovementsClearScratch;
    MaskVector& movementsSet   = session.scratch.replacementMovementsSetScratch;

    const MaskWord* movementsLayerMask = replacement.hasMovementsLayerMask ? maskPtr(game, replacement.movementsLayerMask) : nullptr;
    const MaskWord* randomEntityMask   = replacement.hasRandomEntityMask ? maskPtr(game, replacement.randomEntityMask) : nullptr;
    const uint32_t randomEntityMaskWidth = replacement.randomEntityMaskWidth;
    const MaskWord* randomDirMask      = replacement.hasRandomDirMask ? maskPtr(game, replacement.randomDirMask) : nullptr;
    const uint32_t randomDirMaskWidth    = replacement.randomDirMaskWidth;

    if (movementsLayerMask != nullptr) {
        for (size_t word = 0; word < movementsClear.size() && word < movementWordCount; ++word) {
            movementsClear[word] |= movementsLayerMask[word];
        }
    }

    if (replacement.hasRandomEntityMask) {
        const std::vector<int32_t>& choices = replacement.randomEntityChoices;
        if (!choices.empty()) {
            const double randomValue = randomUniform(session.levelState.rng);
            const size_t chosen = std::min(
                choices.size() - 1,
                static_cast<size_t>(std::floor(randomValue * static_cast<double>(choices.size())))
            );
            const int32_t objectId = choices[chosen];
            const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
            if (randomDebugEnabled()) {
                std::ostringstream stream;
                stream << "replacement_random_entity"
                       << " line=" << rule.lineNumber
                       << " tile=" << tileIndex
                       << " choice_count=" << choices.size()
                       << " random=" << randomValue
                       << " chosen_index=" << chosen
                       << " chosen_id=" << objectId;
                if (static_cast<size_t>(objectId) < session.game->idDict.size()) {
                    stream << " chosen_name=" << session.game->idDict[static_cast<size_t>(objectId)];
                }
                stream << " choices=";
                for (size_t choiceIndex = 0; choiceIndex < choices.size(); ++choiceIndex) {
                    if (choiceIndex > 0) {
                        stream << ",";
                    }
                    stream << choices[choiceIndex];
                    if (static_cast<size_t>(choices[choiceIndex]) < session.game->idDict.size()) {
                        stream << ":" << session.game->idDict[static_cast<size_t>(choices[choiceIndex])];
                    }
                }
                randomDebugLog(stream.str());
            }
            objectsSet[static_cast<size_t>(word)] |= maskBit(static_cast<uint32_t>(objectId));
            if (static_cast<size_t>(objectId) < session.game->objectsById.size()) {
                const int32_t layer = session.game->objectsById[static_cast<size_t>(objectId)].layer;
                if (layer >= 0 && static_cast<size_t>(layer) < game.layerMaskOffsets.size()) {
                    const MaskWord* layerMask = maskPtr(game, game.layerMaskOffsets[static_cast<size_t>(layer)]);
                    for (size_t idx = 0; idx < objectsClear.size() && idx < game.wordCount; ++idx) {
                        objectsClear[idx] |= layerMask[idx];
                    }
                    clearShiftedMask5(movementsClear, 5 * layer);
                    const uint32_t moveWord = movementWordIndexForLayer(static_cast<uint32_t>(layer));
                    const uint32_t moveBit = movementBitShiftForLayer(static_cast<uint32_t>(layer));
                    if (moveWord < movementsClear.size()) {
                        movementsClear[moveWord] |= static_cast<MaskWord>(MaskWordUnsigned{0x1F} << moveBit);
                    }
                }
            }
        }
    }

    if (replacement.hasRandomDirMask) {
        for (const int32_t layer : replacement.randomDirLayers) {
            const int32_t shift = 5 * layer;
            const uint32_t wordIdx = movementWordIndexForLayer(static_cast<uint32_t>(layer));
            const uint32_t bitIdx = movementBitShiftForLayer(static_cast<uint32_t>(layer));
            const int32_t dirBits = (wordIdx < randomDirMaskWidth)
                ? static_cast<int32_t>((randomDirMask[wordIdx] >> bitIdx) & 0x1F) : 0;
            if (dirBits != 0) {
                const double randomValue = randomUniform(session.levelState.rng);
                const int32_t randomDir = static_cast<int32_t>(std::floor(randomValue * 4.0));
                if (randomDebugEnabled()) {
                    std::ostringstream stream;
                    stream << "replacement_random_dir"
                           << " line=" << rule.lineNumber
                           << " tile=" << tileIndex
                           << " layer=" << layer
                           << " random=" << randomValue
                           << " dir=" << randomDir;
                    randomDebugLog(stream.str());
                }
                const int32_t word = (shift + randomDir) / static_cast<int32_t>(kMaskWordBits);
                const int32_t bit = (shift + randomDir) & static_cast<int32_t>(kMaskWordBitMask);
                if (static_cast<size_t>(word) < movementsSet.size()) {
                    movementsSet[static_cast<size_t>(word)] |= static_cast<MaskWord>(MaskWordUnsigned{1} << bit);
                }
            }
        }
    }

    if (const ReplacementDynamic* dynamic = replacement.dynamic.get()) {
        applyInferredPropertyBindingsObjects(
            game,
            session.scratch.propertyCaptures,
            dynamic->inferredPropertyBindings,
            objectsClear,
            objectsSet);
        applyInferredPropertySourcesObjects(
            game,
            session.scratch.propertyCaptures,
            dynamic->inferredPropertySources,
            objectsClear);

        applyLayerCoupledMovementReplacements(
            game,
            oldObjects.data(),
            oldMovements.data(),
            objectWordCount,
            movementWordCount,
            movementsClear,
            movementsSet,
            dynamic->layerCoupledMovementReplacements,
            session.scratch.aggregateCaptures);
        applyInferredAggregateBindings(
            session.scratch.aggregateCaptures,
            session.scratch.propertyCaptures,
            dynamic->inferredAggregateBindings,
            movementsSet);
        applyInferredAggregatePropertyClears(
            session.scratch.propertyCaptures,
            dynamic->inferredAggregateBindings,
            movementsClear);
        applyInferredPropertySourcesMovements(
            session.scratch.propertyCaptures,
            dynamic->inferredPropertySources,
            movementsClear);
        applyInferredPropertyBindingsMovements(
            session.scratch.propertyCaptures,
            dynamic->inferredPropertyBindings,
            movementsClear,
            movementsSet);
    }

    for (size_t word = 0; word < objects.size(); ++word) {
        objects[word] = (objects[word] & ~objectsClear[word]) | objectsSet[word];
    }
    for (size_t word = 0; word < movements.size(); ++word) {
        movements[word] = (movements[word] & ~movementsClear[word]) | movementsSet[word];
    }

    session.scratch.replacementCreatedScratch.resize(objects.size());
    session.scratch.replacementDestroyedScratch.resize(objects.size());
    MaskVector& created   = session.scratch.replacementCreatedScratch;
    MaskVector& destroyed = session.scratch.replacementDestroyedScratch;
    for (size_t word = 0; word < objects.size(); ++word) {
        created[word] = objects[word] & ~oldObjects[word];
        destroyed[word] = oldObjects[word] & ~objects[word];
    }

    if (rule.rigid && movementsLayerMask != nullptr && movementWordCount > 0) {
        const int32_t rigidGroupIndex = (rule.groupNumber >= 0
            && static_cast<size_t>(rule.groupNumber) < session.game->groupNumberToRigidGroupIndex.size())
            ? session.game->groupNumberToRigidGroupIndex[static_cast<size_t>(rule.groupNumber)] + 1
            : 0;
        if (rigidGroupIndex > 0) {
            session.scratch.replacementRigidMaskScratch.assign(static_cast<size_t>(session.game->strideMovement), 0);
            MaskVector& rigidMask = session.scratch.replacementRigidMaskScratch;
            for (int32_t layer = 0; layer < session.game->layerCount; ++layer) {
                const uint32_t wIdx = movementWordIndexForLayer(static_cast<uint32_t>(layer));
                const uint32_t bIdx = movementBitShiftForLayer(static_cast<uint32_t>(layer));
                const int32_t layerBits = (wIdx < movementWordCount)
                    ? static_cast<int32_t>((movementsLayerMask[wIdx] >> bIdx) & 0x1F) : 0;
                if (layerBits != 0) {
                    setShiftedMask5(rigidMask, 5 * layer, rigidGroupIndex);
                }
            }

            rigidGroupIndexMask = getCellRigidGroupIndexMask(session, tileIndex);
            rigidMovementAppliedMask = getCellRigidMovementAppliedMask(session, tileIndex);
            // Group indices are numeric codes, not flags. A later rigid rule
            // may claim new layers but must preserve existing ownership.
            for (size_t word = 0; word < rigidMask.size() && word < rigidMovementAppliedMask.size(); ++word) {
                rigidMask[word] &= ~rigidMovementAppliedMask[word];
            }
            if (anyBitsSet(rigidMask)) {
                for (size_t word = 0; word < rigidGroupIndexMask.size() && word < rigidMask.size(); ++word) {
                    rigidGroupIndexMask[word] |= rigidMask[word];
                }
                for (size_t word = 0; word < rigidMovementAppliedMask.size() && word < movementWordCount; ++word) {
                    rigidMovementAppliedMask[word] |= movementsLayerMask[word];
                }
                rigidChange = true;
            }
        }
    }

    if (objects == oldObjects && movements == oldMovements && !rigidChange) {
        return false;
    }
    if (ruleDebugLineFilterMatches(rule.lineNumber)) {
        std::ostringstream stream;
        stream << "line=" << rule.lineNumber
               << " apply tile=" << tileIndex
               << "@(" << (tileIndex / currentLevelHeight(session)) << "," << (tileIndex % currentLevelHeight(session)) << ")"
               << " objects_before=" << describeObjects(session, oldObjects)
               << " objects_after=" << describeObjects(session, objects)
               << " movements_before=" << describeMovements(session, oldMovements)
               << " movements_after=" << describeMovements(session, movements);
        ruleDebugLog(stream.str());
    }
    setCellObjects(session, tileIndex, objects);
    setCellMovements(session, tileIndex, movements);
    if (!session.scratch.pendingCreateMask.empty()) {
        accumulateMask(session.scratch.pendingCreateMask, created);
    }
    if (!session.scratch.pendingDestroyMask.empty()) {
        accumulateMask(session.scratch.pendingDestroyMask, destroyed);
    }
    if (rigidChange) {
        setCellRigidGroupIndexMask(session, tileIndex, rigidGroupIndexMask);
        setCellRigidMovementAppliedMask(session, tileIndex, rigidMovementAppliedMask);
    }
    addCounter(gRuntimeCounters.replacementsApplied);
    return true;
}

struct RowAnchor {
    int32_t patternIndex = -1;
    const std::vector<int32_t>* objectIds = nullptr;
    uint64_t cellCount = 0;
};

struct MovementRowAnchor {
    int32_t patternIndex = -1;
    const MaskWord* movements = nullptr;
    uint32_t movementWords = 0;
    uint64_t cellCount = 0;
};

struct RowMaskPreconditions {
    const MaskWord* requiredObjects = nullptr;
    uint32_t requiredObjectWords = 0;
    const MaskWord* requiredMovements = nullptr;
    uint32_t requiredMovementWords = 0;
    const MaskWord* missingObjects = nullptr;
    uint32_t missingObjectWords = 0;
    const MaskWord* missingMovements = nullptr;
    uint32_t missingMovementWords = 0;
    const RowAnyMaskSpan* anyObjects = nullptr;
    const RowAnyMaskSpan* anyMovements = nullptr;
};

const RowAnyMaskSpan* rowAnyMaskSpanAt(const std::vector<RowAnyMaskSpan>& spans, size_t rowIndex) {
    return rowIndex < spans.size() ? &spans[rowIndex] : nullptr;
}

RowMaskPreconditions rowMaskPreconditionsForRuleRow(
    const Game& game,
    const Rule& rule,
    size_t rowIndex,
    const MaskWord* requiredObjects,
    uint32_t requiredObjectWords,
    const MaskWord* requiredMovements,
    uint32_t requiredMovementWords
) {
    const MaskWord* missingObjects = nullptr;
    uint32_t missingObjectWords = 0;
    if (rowIndex < rule.cellRowMissingObjectMasksCount) {
        missingObjects = maskPtr(
            game,
            game.cellRowMissingObjectMaskOffsets[
                static_cast<size_t>(rule.cellRowMissingObjectMasksFirst + rowIndex)]);
        missingObjectWords = missingObjects != nullptr ? game.wordCount : 0;
    }

    const MaskWord* missingMovements = nullptr;
    uint32_t missingMovementWords = 0;
    if (rowIndex < rule.cellRowMissingMovementMasksCount) {
        missingMovements = maskPtr(
            game,
            game.cellRowMissingMovementMaskOffsets[
                static_cast<size_t>(rule.cellRowMissingMovementMasksFirst + rowIndex)]);
        missingMovementWords = missingMovements != nullptr ? game.movementWordCount : 0;
    }

    return RowMaskPreconditions{
        requiredObjects,
        requiredObjectWords,
        requiredMovements,
        requiredMovementWords,
        missingObjects,
        missingObjectWords,
        missingMovements,
        missingMovementWords,
        rowAnyMaskSpanAt(rule.cellRowAnyObjectMasks, rowIndex),
        rowAnyMaskSpanAt(rule.cellRowAnyMovementMasks, rowIndex)
    };
}

bool rowAnyMasksOverlapLine(
    const Game& game,
    const std::vector<MaskOffset>& offsets,
    const RowAnyMaskSpan* span,
    uint32_t maskWordCount,
    const MaskWord* actual,
    size_t actualWordCount
) {
    if (span == nullptr || span->count == 0) {
        return true;
    }
    if (actual == nullptr) {
        return false;
    }
    for (uint32_t i = 0; i < span->count; ++i) {
        const size_t offsetIndex = static_cast<size_t>(span->first + i);
        if (offsetIndex >= offsets.size()) {
            return false;
        }
        const MaskWord* anyMask = maskPtr(game, offsets[offsetIndex]);
        if (anyMask == nullptr
            || !anyBitsInCommon(anyMask, maskWordCount, actual, actualWordCount)) {
            return false;
        }
    }
    return true;
}

bool rowMissingMasksAllowLine(
    const MaskWord* missingMask,
    uint32_t missingMaskWords,
    const MaskWord* lineAll,
    size_t lineAllWordCount
) {
    if (missingMask == nullptr || missingMaskWords == 0 || lineAll == nullptr) {
        return true;
    }
    return !anyBitsInCommon(missingMask, missingMaskWords, lineAll, lineAllWordCount);
}

bool lineSatisfiesRowPreconditions(
    const FullState& session,
    const RowMaskPreconditions& preconditions,
    const MaskWord* objects,
    size_t objectWordCount,
    const MaskWord* movements,
    size_t movementWordCount,
    const MaskWord* allObjects,
    size_t allObjectWordCount,
    const MaskWord* allMovements,
    size_t allMovementWordCount
) {
    const Game& game = *session.game;
    return bitsSetInArray(
               preconditions.requiredObjects,
               preconditions.requiredObjectWords,
               objects,
               objectWordCount)
        && bitsSetInArray(
               preconditions.requiredMovements,
               preconditions.requiredMovementWords,
               movements,
               movementWordCount)
        && rowAnyMasksOverlapLine(
               game,
               game.cellRowAnyObjectMaskOffsets,
               preconditions.anyObjects,
               game.wordCount,
               objects,
               objectWordCount)
        && rowAnyMasksOverlapLine(
               game,
               game.cellRowAnyMovementMaskOffsets,
               preconditions.anyMovements,
               game.movementWordCount,
               movements,
               movementWordCount)
        && rowMissingMasksAllowLine(
               preconditions.missingObjects,
               preconditions.missingObjectWords,
               allObjects,
               allObjectWordCount)
        && rowMissingMasksAllowLine(
               preconditions.missingMovements,
               preconditions.missingMovementWords,
               allMovements,
               allMovementWordCount);
}

#if PS_PATTERN_MATCH_KERNEL == 11 || PS_PATTERN_MATCH_KERNEL == 12
struct CandidateLineMemo {
    const FullState& session;
    const RowMaskPreconditions& preconditions;
    const bool horizontal;
    const bool enabled;
    uint32_t generation = 0;
    uint32_t* tags = nullptr;
    CandidateLineMemo(const FullState& state, const RowMaskPreconditions& conditions,
                      bool across, uint64_t candidates, size_t lines)
        : session(state), preconditions(conditions), horizontal(across),
          enabled(PS_PATTERN_MATCH_KERNEL != 12 || candidates > 8) {
        if (enabled) {
            auto& cache = session.scratch.linePreconditions;
            generation = cache.begin(lines);
            tags = cache.tags.data();
        }
    }
    PS_ALWAYS_INLINE bool accepts(int32_t x, int32_t y) const {
        if (!enabled) return true;
        const auto line = horizontal ? y : x;
        uint32_t tag = tags[line];
        if ((tag & ~uint32_t{1}) != generation) {
            const auto& scratch = session.scratch;
            const auto& game = *session.game;
            const auto objectsBase = static_cast<size_t>(line * game.strideObject);
            const auto movementsBase = static_cast<size_t>(line * game.strideMovement);
            const auto* objects = (horizontal ? scratch.rowMasks : scratch.columnMasks).data() + objectsBase;
            const auto* movements = (horizontal ? scratch.rowMovementMasks : scratch.columnMovementMasks).data() + movementsBase;
            const auto* allObjects = game.needsObjectLineAllMasks
                ? (horizontal ? scratch.rowAllMasks : scratch.columnAllMasks).data() + objectsBase : nullptr;
            const auto* allMovements = game.needsMovementLineAllMasks
                ? (horizontal ? scratch.rowAllMovementMasks : scratch.columnAllMovementMasks).data() + movementsBase : nullptr;
            const bool allowed = lineSatisfiesRowPreconditions(session, preconditions,
                objects, game.strideObject, movements, game.strideMovement,
                allObjects, game.strideObject, allMovements, game.strideMovement);
            tag = generation | static_cast<uint32_t>(allowed);
            tags[line] = tag;
        }
        return (tag & 1) != 0;
    }
};
#endif

uint64_t objectPresenceCount(const FullState& session, int32_t objectId) {
#if !PS_INTERPRETER_OBJECT_CELL_INDEX
    (void)session;
    (void)objectId;
    return 0;
#else
    if (objectId < 0
        || objectId >= session.game->objectCount
        || static_cast<size_t>(objectId) >= session.scratch.objectCellCounts.size()) {
        return 0;
    }
    return session.scratch.objectCellCounts[static_cast<size_t>(objectId)];
#endif
}

std::optional<RowAnchor> chooseRowAnchor(const FullState& session, const std::vector<Pattern>& row) {
#if !PS_INTERPRETER_OBJECT_CELL_INDEX
    (void)session;
    (void)row;
    return std::nullopt;
#else
    if (session.scratch.objectCellIndexDirty || session.scratch.objectCellBits.empty()) {
        return std::nullopt;
    }
    const Game& game = *session.game;
    std::optional<RowAnchor> best;
    auto consider = [&](int32_t patternIndex, const std::vector<int32_t>& objectIds) {
        if (objectIds.empty()) {
            return;
        }
        uint64_t count = 0;
        for (const int32_t objectId : objectIds) {
            if (objectId < game.objectCount) {
                count += objectPresenceCount(session, objectId);
            }
        }
        if (count > 0 && (!best.has_value() || count < best->cellCount)) {
            best = RowAnchor{patternIndex, &objectIds, count};
        }
    };
    for (int32_t patternIndex = 0; patternIndex < static_cast<int32_t>(row.size()); ++patternIndex) {
        const Pattern& pattern = row[static_cast<size_t>(patternIndex)];
        if (pattern.kind != Pattern::Kind::CellPattern) {
            continue;
        }
        consider(patternIndex, pattern.objectAnchorIds);
        for (const auto& anyIds : pattern.anyObjectAnchorIds) {
            consider(patternIndex, anyIds);
        }
    }
    return best;
#endif
}

uint64_t movementOverlapCount(const FullState& session, const MaskWord* requiredMovements, uint32_t requiredMovementWords) {
    if (requiredMovements == nullptr || requiredMovementWords == 0) {
        return 0;
    }
    uint64_t count = 0;
    const int32_t bitCount = movementBitCount(session);
    for (uint32_t word = 0; word < requiredMovementWords; ++word) {
        MaskWordUnsigned movementBits = static_cast<MaskWordUnsigned>(requiredMovements[word]);
        while (movementBits != 0) {
            const int32_t bit = maskWordCountTrailingZeros(movementBits);
            movementBits &= movementBits - 1;
            const int32_t movementBit = static_cast<int32_t>(word) * static_cast<int32_t>(kMaskWordBits) + bit;
            if (movementBit >= 0
                && movementBit < bitCount
                && static_cast<size_t>(movementBit) < session.scratch.movementCellCounts.size()) {
                count += session.scratch.movementCellCounts[static_cast<size_t>(movementBit)];
            }
        }
    }
    return count;
}

std::optional<MovementRowAnchor> chooseMovementRowAnchor(const FullState& session, const std::vector<Pattern>& row) {
    if (session.scratch.liveMovements.empty() || session.game->movementWordCount == 0) {
        return std::nullopt;
    }
    FullState& mutableSession = const_cast<FullState&>(session);
    if (!prepareMovementCellIndex(mutableSession)) {
        return std::nullopt;
    }
    std::optional<MovementRowAnchor> best;
    for (int32_t patternIndex = 0; patternIndex < static_cast<int32_t>(row.size()); ++patternIndex) {
        const Pattern& pattern = row[static_cast<size_t>(patternIndex)];
        if (pattern.kind != Pattern::Kind::CellPattern) {
            continue;
        }
        if (!pattern.hasMovementAnchorMask) {
            continue;
        }
        const MaskWord* movementMask = maskPtr(*session.game, pattern.movementAnchorMask);
        const uint64_t count = movementOverlapCount(
            session,
            movementMask,
            session.game->movementWordCount);
        if (!best.has_value() || count < best->cellCount) {
            best = MovementRowAnchor{
                patternIndex,
                movementMask,
                session.game->movementWordCount,
                count
            };
        }
    }
    return best;
}

std::optional<bool> collectMovementAnchoredRowMatchesInto(
    const FullState& session,
    const std::vector<Pattern>& row,
    int32_t direction,
    const RowMaskPreconditions& preconditions,
    int32_t xmin,
    int32_t xmax,
    int32_t ymin,
    int32_t ymax,
    int32_t delta,
    std::vector<int32_t>& matches
) {
    const auto anchor = chooseMovementRowAnchor(session, row);
    if (!anchor.has_value()) {
        return std::nullopt;
    }

    const int32_t validStartCount = std::max(int32_t{0}, xmax - xmin) * std::max(int32_t{0}, ymax - ymin);
    if (validStartCount <= 0) {
        return false;
    }
    if (anchor->cellCount == 0) {
        return false;
    }
    if (anchor->cellCount >= static_cast<uint64_t>(std::max(int32_t{8}, validStartCount))) {
        return std::nullopt;
    }

    const auto [dx, dy] = directionMaskToDelta(direction);
    const bool horizontal = direction > 2;
    const int32_t height = currentLevelHeight(session);
    const int32_t width = currentLevelWidth(session);
    const int32_t tileCount = width * height;
    const int32_t bitCount = movementBitCount(session);
    const size_t cellWordCount = movementCellWordCount(session);
    addCounter(gRuntimeCounters.movementAnchorCollectionsUsed);
#if PS_PATTERN_MATCH_KERNEL == 11 || PS_PATTERN_MATCH_KERNEL == 12
    CandidateLineMemo lineMemo(session, preconditions, horizontal, anchor->cellCount, horizontal ? height : width);
#endif
    uint32_t anchorMovementBitCount = 0;
    for (uint32_t word = 0; word < anchor->movementWords; ++word) {
        MaskWordUnsigned movementBits = static_cast<MaskWordUnsigned>(anchor->movements[word]);
        anchorMovementBitCount += static_cast<uint32_t>(maskWordPopcount(movementBits));
        while (movementBits != 0) {
            const int32_t movementMaskBit = maskWordCountTrailingZeros(movementBits);
            movementBits &= movementBits - 1;
            const int32_t movementBit = static_cast<int32_t>(word) * static_cast<int32_t>(kMaskWordBits) + movementMaskBit;
            if (movementBit < 0 || movementBit >= bitCount) {
                continue;
            }
            const size_t movementBase = static_cast<size_t>(movementBit) * cellWordCount;
            if (movementBase + cellWordCount > session.scratch.movementCellBits.size()) {
                continue;
            }
            for (size_t cellWord = 0; cellWord < cellWordCount; ++cellWord) {
                MaskWordUnsigned cellBits = session.scratch.movementCellBits[movementBase + cellWord];
                while (cellBits != 0) {
                    const int32_t cellBit = maskWordCountTrailingZeros(cellBits);
                    cellBits &= cellBits - 1;
                    const int32_t anchorTile = static_cast<int32_t>(cellWord * kMaskWordBits + static_cast<size_t>(cellBit));
                    if (anchorTile >= tileCount) {
                        continue;
                    }
                    addCounter(gRuntimeCounters.movementAnchorCollectionCellsScanned);

                    const int32_t anchorX = anchorTile / height;
                    const int32_t anchorY = anchorTile % height;
                    const int32_t startX = anchorX - anchor->patternIndex * dx;
                    const int32_t startY = anchorY - anchor->patternIndex * dy;
                    if (startX < xmin || startX >= xmax || startY < ymin || startY >= ymax) {
                        continue;
                    }

#if PS_PATTERN_MATCH_KERNEL == 11 || PS_PATTERN_MATCH_KERNEL == 12
                    if (!lineMemo.accepts(startX, startY)) continue;
#else
                    const MaskWord* lineObjects = horizontal
                        ? session.scratch.rowMasks.data() + static_cast<size_t>(startY * session.game->strideObject)
                        : session.scratch.columnMasks.data() + static_cast<size_t>(startX * session.game->strideObject);
                    const MaskWord* lineMovements = horizontal
                        ? session.scratch.rowMovementMasks.data() + static_cast<size_t>(startY * session.game->strideMovement)
                        : session.scratch.columnMovementMasks.data() + static_cast<size_t>(startX * session.game->strideMovement);
                    const MaskWord* lineAllObjects = session.game->needsObjectLineAllMasks
                        ? (horizontal
                            ? session.scratch.rowAllMasks.data() + static_cast<size_t>(startY * session.game->strideObject)
                            : session.scratch.columnAllMasks.data() + static_cast<size_t>(startX * session.game->strideObject))
                        : nullptr;
                    const MaskWord* lineAllMovements = session.game->needsMovementLineAllMasks
                        ? (horizontal
                            ? session.scratch.rowAllMovementMasks.data() + static_cast<size_t>(startY * session.game->strideMovement)
                            : session.scratch.columnAllMovementMasks.data() + static_cast<size_t>(startX * session.game->strideMovement))
                        : nullptr;
#if PS_PATTERN_MATCH_KERNEL != 7 && PS_PATTERN_MATCH_KERNEL != 10
                    if (
#if PS_PATTERN_MATCH_KERNEL == 8
                            row.size() > 2 &&
#endif
                            !lineSatisfiesRowPreconditions(
                            session,
                            preconditions,
                            lineObjects,
                            static_cast<size_t>(session.game->strideObject),
                            lineMovements,
                            static_cast<size_t>(session.game->strideMovement),
                            lineAllObjects,
                            static_cast<size_t>(session.game->strideObject),
                            lineAllMovements,
                            static_cast<size_t>(session.game->strideMovement))) {
                        continue;
                    }
#endif
#endif

                    addCounter(gRuntimeCounters.candidateCellsTested);
                    const int32_t startIndex = startX * height + startY;
                    if (rowStillMatchesAt(session, row, startIndex, delta)) {
                        matches.push_back(startIndex);
                    }
                }
            }
        }
    }

    const bool needsSortAndUnique = horizontal || anchorMovementBitCount > 1;
    if (needsSortAndUnique && matches.size() > 1) {
        std::sort(matches.begin(), matches.end(), [horizontal, height](int32_t lhs, int32_t rhs) {
            if (!horizontal) {
                return lhs < rhs;
            }
            const int32_t lhsX = lhs / height;
            const int32_t lhsY = lhs % height;
            const int32_t rhsX = rhs / height;
            const int32_t rhsY = rhs % height;
            return lhsY == rhsY ? lhsX < rhsX : lhsY < rhsY;
        });
        matches.erase(std::unique(matches.begin(), matches.end()), matches.end());
    }
    return !matches.empty();
}

bool collectAnchoredRowMatchesInto(
    const FullState& session,
    const std::vector<Pattern>& row,
    int32_t direction,
    const RowMaskPreconditions& preconditions,
    int32_t xmin,
    int32_t xmax,
    int32_t ymin,
    int32_t ymax,
    int32_t delta,
    std::vector<int32_t>& matches
) {
    const auto anchor = chooseRowAnchor(session, row);
    if (!anchor.has_value()) {
        return false;
    }

    const bool horizontal = direction > 2;
    const int32_t validStartCount = std::max(int32_t{0}, xmax - xmin) * std::max(int32_t{0}, ymax - ymin);
    if (validStartCount <= 0 || anchor->cellCount >= static_cast<uint64_t>(std::max(int32_t{8}, validStartCount))) {
        return false;
    }
    if (anchor->objectIds == nullptr || anchor->objectIds->empty()) {
        return false;
    }

    const auto [dx, dy] = directionMaskToDelta(direction);
    const size_t cellWordCount = objectCellWordCount(session);

    const int32_t height = currentLevelHeight(session);
    const int32_t width = currentLevelWidth(session);
    const int32_t tileCount = width * height;
#if PS_PATTERN_MATCH_KERNEL == 11 || PS_PATTERN_MATCH_KERNEL == 12
    CandidateLineMemo lineMemo(session, preconditions, horizontal, anchor->cellCount, horizontal ? height : width);
#endif
    for (const int32_t objectId : *anchor->objectIds) {
        if (objectId < 0 || objectId >= session.game->objectCount) {
            continue;
        }
        const size_t objectBase = static_cast<size_t>(objectId) * cellWordCount;
        if (objectBase + cellWordCount > session.scratch.objectCellBits.size()) {
            continue;
        }
        for (size_t wordIndex = 0; wordIndex < cellWordCount; ++wordIndex) {
            MaskWordUnsigned bits = session.scratch.objectCellBits[objectBase + wordIndex];
            while (bits != 0) {
                const int32_t bit = maskWordCountTrailingZeros(bits);
                const int32_t anchorTile = static_cast<int32_t>(wordIndex * kMaskWordBits + static_cast<size_t>(bit));
                bits &= bits - 1;
                if (anchorTile >= tileCount) {
                    continue;
                }

                const int32_t anchorX = anchorTile / height;
                const int32_t anchorY = anchorTile % height;
                const int32_t startX = anchorX - anchor->patternIndex * dx;
                const int32_t startY = anchorY - anchor->patternIndex * dy;
                if (startX < xmin || startX >= xmax || startY < ymin || startY >= ymax) {
                    continue;
                }

#if PS_PATTERN_MATCH_KERNEL == 11 || PS_PATTERN_MATCH_KERNEL == 12
                if (!lineMemo.accepts(startX, startY)) continue;
#else
                const MaskWord* lineObjects = horizontal
                    ? session.scratch.rowMasks.data() + static_cast<size_t>(startY * session.game->strideObject)
                    : session.scratch.columnMasks.data() + static_cast<size_t>(startX * session.game->strideObject);
                const MaskWord* lineMovements = horizontal
                    ? session.scratch.rowMovementMasks.data() + static_cast<size_t>(startY * session.game->strideMovement)
                    : session.scratch.columnMovementMasks.data() + static_cast<size_t>(startX * session.game->strideMovement);
                const MaskWord* lineAllObjects = session.game->needsObjectLineAllMasks
                    ? (horizontal
                        ? session.scratch.rowAllMasks.data() + static_cast<size_t>(startY * session.game->strideObject)
                        : session.scratch.columnAllMasks.data() + static_cast<size_t>(startX * session.game->strideObject))
                    : nullptr;
                const MaskWord* lineAllMovements = session.game->needsMovementLineAllMasks
                    ? (horizontal
                        ? session.scratch.rowAllMovementMasks.data() + static_cast<size_t>(startY * session.game->strideMovement)
                        : session.scratch.columnAllMovementMasks.data() + static_cast<size_t>(startX * session.game->strideMovement))
                    : nullptr;
#if PS_PATTERN_MATCH_KERNEL != 7 && PS_PATTERN_MATCH_KERNEL != 10
                if (
#if PS_PATTERN_MATCH_KERNEL == 8
                        row.size() > 2 &&
#endif
                        !lineSatisfiesRowPreconditions(
                        session,
                        preconditions,
                        lineObjects,
                        static_cast<size_t>(session.game->strideObject),
                        lineMovements,
                        static_cast<size_t>(session.game->strideMovement),
                        lineAllObjects,
                        static_cast<size_t>(session.game->strideObject),
                        lineAllMovements,
                        static_cast<size_t>(session.game->strideMovement))) {
                    continue;
                }
#endif
#endif

                addCounter(gRuntimeCounters.candidateCellsTested);
                const int32_t startIndex = startX * height + startY;
                if (rowStillMatchesAt(session, row, startIndex, delta)) {
                    matches.push_back(startIndex);
                }
            }
        }
    }

    const bool needsSortAndUnique = horizontal
        || anchor->objectIds == nullptr
        || anchor->objectIds->size() > 1;
    if (needsSortAndUnique && matches.size() > 1) {
        std::sort(matches.begin(), matches.end(), [horizontal, height](int32_t lhs, int32_t rhs) {
            if (!horizontal) {
                return lhs < rhs;
            }
            const int32_t lhsX = lhs / height;
            const int32_t lhsY = lhs % height;
            const int32_t rhsX = rhs / height;
            const int32_t rhsY = rhs % height;
            return lhsY == rhsY ? lhsX < rhsX : lhsY < rhsY;
        });
        matches.erase(std::unique(matches.begin(), matches.end()), matches.end());
    }
    return !matches.empty();
}

void collectRowMatchesInto(
    const FullState& session,
    const std::vector<Pattern>& row,
    int32_t direction,
    const RowMaskPreconditions& preconditions,
    std::vector<int32_t>& matches
) {
    matches.clear();
    if (row.empty()) {
        return;
    }

    const int32_t len = static_cast<int32_t>(row.size());
    int32_t xmin = 0;
    int32_t xmax = currentLevelWidth(session);
    int32_t ymin = 0;
    int32_t ymax = currentLevelHeight(session);
    switch (direction) {
        case 1:
            ymin += (len - 1);
            break;
        case 2:
            ymax -= (len - 1);
            break;
        case 4:
            xmin += (len - 1);
            break;
        case 8:
            xmax -= (len - 1);
            break;
        default:
            return;
    }

    const bool horizontal = direction > 2;
    const auto [dx, dy] = directionMaskToDelta(direction);
    const int32_t delta = dx * currentLevelHeight(session) + dy;
    if (delta == 0) {
        return;
    }

    if (!lineSatisfiesRowPreconditions(
            session,
            preconditions,
            session.scratch.boardMask.data(),
            session.scratch.boardMask.size(),
            session.scratch.boardMovementMask.data(),
            session.scratch.boardMovementMask.size(),
            nullptr,
            0,
            nullptr,
            0)) {
        return;
    }

    if (const std::optional<bool> movementAnchored =
            collectMovementAnchoredRowMatchesInto(
                session,
                row,
                direction,
                preconditions,
                xmin,
                xmax,
                ymin,
                ymax,
                delta,
                matches);
        movementAnchored.has_value()) {
        return;
    }

    if (collectAnchoredRowMatchesInto(session, row, direction,
                                      preconditions,
                                      xmin, xmax, ymin, ymax, delta,
                                      matches)) {
        return;
    }

    if (horizontal) {
        for (int32_t y = ymin; y < ymax; ++y) {
            addCounter(gRuntimeCounters.rowScans);
            const MaskWord* rowObjects = session.scratch.rowMasks.data() + static_cast<size_t>(y * session.game->strideObject);
            const MaskWord* rowMovements = session.scratch.rowMovementMasks.data() + static_cast<size_t>(y * session.game->strideMovement);
            const MaskWord* rowAllObjects = session.game->needsObjectLineAllMasks
                ? session.scratch.rowAllMasks.data() + static_cast<size_t>(y * session.game->strideObject)
                : nullptr;
            const MaskWord* rowAllMovements = session.game->needsMovementLineAllMasks
                ? session.scratch.rowAllMovementMasks.data() + static_cast<size_t>(y * session.game->strideMovement)
                : nullptr;
            if (!lineSatisfiesRowPreconditions(
                    session,
                    preconditions,
                    rowObjects,
                    static_cast<size_t>(session.game->strideObject),
                    rowMovements,
                    static_cast<size_t>(session.game->strideMovement),
                    rowAllObjects,
                    static_cast<size_t>(session.game->strideObject),
                    rowAllMovements,
                    static_cast<size_t>(session.game->strideMovement))) {
                continue;
            }
            for (int32_t x = xmin; x < xmax; ++x) {
                addCounter(gRuntimeCounters.candidateCellsTested);
                const int32_t startIndex = x * currentLevelHeight(session) + y;
                bool matched = true;
                for (int32_t cellIndex = 0; cellIndex < len; ++cellIndex) {
                    if (!matchesPatternAt(session, row[static_cast<size_t>(cellIndex)], startIndex + cellIndex * delta)) {
                        matched = false;
                        break;
                    }
                }
                if (matched) {
                    matches.push_back(startIndex);
                }
            }
        }
    } else {
        for (int32_t x = xmin; x < xmax; ++x) {
            addCounter(gRuntimeCounters.rowScans);
            const MaskWord* columnObjects = session.scratch.columnMasks.data() + static_cast<size_t>(x * session.game->strideObject);
            const MaskWord* columnMovements = session.scratch.columnMovementMasks.data() + static_cast<size_t>(x * session.game->strideMovement);
            const MaskWord* columnAllObjects = session.game->needsObjectLineAllMasks
                ? session.scratch.columnAllMasks.data() + static_cast<size_t>(x * session.game->strideObject)
                : nullptr;
            const MaskWord* columnAllMovements = session.game->needsMovementLineAllMasks
                ? session.scratch.columnAllMovementMasks.data() + static_cast<size_t>(x * session.game->strideMovement)
                : nullptr;
            if (!lineSatisfiesRowPreconditions(
                    session,
                    preconditions,
                    columnObjects,
                    static_cast<size_t>(session.game->strideObject),
                    columnMovements,
                    static_cast<size_t>(session.game->strideMovement),
                    columnAllObjects,
                    static_cast<size_t>(session.game->strideObject),
                    columnAllMovements,
                    static_cast<size_t>(session.game->strideMovement))) {
                continue;
            }
            for (int32_t y = ymin; y < ymax; ++y) {
                addCounter(gRuntimeCounters.candidateCellsTested);
                const int32_t startIndex = x * currentLevelHeight(session) + y;
                bool matched = true;
                for (int32_t cellIndex = 0; cellIndex < len; ++cellIndex) {
                    if (!matchesPatternAt(session, row[static_cast<size_t>(cellIndex)], startIndex + cellIndex * delta)) {
                        matched = false;
                        break;
                    }
                }
                if (matched) {
                    matches.push_back(startIndex);
                }
            }
        }
    }
}

std::vector<int32_t> collectRowMatches(
    const FullState& session,
    const std::vector<Pattern>& row,
    int32_t direction,
    const RowMaskPreconditions& preconditions
) {
    std::vector<int32_t> matches;
    collectRowMatchesInto(
        session,
        row,
        direction,
        preconditions,
        matches
    );
    return matches;
}

bool rowStillMatchesAt(const FullState& session, const std::vector<Pattern>& row, int32_t startIndex, int32_t delta) {
    for (int32_t cellIndex = 0; cellIndex < static_cast<int32_t>(row.size()); ++cellIndex) {
        if (!matchesPatternAt(session, row[static_cast<size_t>(cellIndex)], startIndex + cellIndex * delta)) {
            return false;
        }
    }
    return true;
}

// Without property or aggregate bindings, capturing only clears the capture
// maps; skip building the match tuple (two heap allocations per match).
bool ruleHasCaptureBindings(const Rule& rule) {
    return !rule.propertyBindings.empty() || !rule.aggregateBindings.empty();
}

void clearCaptureBindings(FullState& session) {
    session.scratch.propertyCaptures.clear();
    session.scratch.aggregateCaptures.clear();
}

bool applyRowAt(
    FullState& session,
    const Rule& rule,
    const std::vector<Pattern>& row,
    int32_t startIndex,
    int32_t delta,
    bool captureBindings = true
) {
    if (captureBindings && !ruleHasCaptureBindings(rule)) {
        clearCaptureBindings(session);
    } else if (captureBindings) {
        const std::vector<std::vector<int32_t>> tuple = {std::vector<int32_t>{startIndex}};
        capturePropertyBindingsForTuple(session, rule, tuple, delta, session.scratch.propertyCaptures);
        captureAggregateBindingsForTuple(
            session,
            rule,
            tuple,
            delta,
            session.scratch.aggregateCaptures,
            session.scratch.propertyCaptures);
    }
    bool changed = false;
    for (int32_t cellIndex = 0; cellIndex < static_cast<int32_t>(row.size()); ++cellIndex) {
        changed = applyReplacementAt(session, rule, row[static_cast<size_t>(cellIndex)], startIndex + cellIndex * delta) || changed;
    }
    return changed;
}

using RowMatch = std::vector<int32_t>;
using RuleMatch = std::vector<RowMatch>;

std::vector<RowMatch> collectEllipsisRowMatches(
    FullState& session,
    const std::vector<Pattern>& row,
    int32_t direction,
    const RowMaskPreconditions& preconditions
) {
    std::vector<RowMatch> matches;
    int32_t concreteCount = 0;
    for (const auto& pattern : row) {
        if (pattern.kind != Pattern::Kind::Ellipsis) {
            ++concreteCount;
        }
    }
    if (concreteCount == static_cast<int32_t>(row.size())) {
        return matches;
    }

    const auto [dx, dy] = directionMaskToDelta(direction);
    const int32_t parallelDelta = dx * currentLevelHeight(session) + dy;
    if (parallelDelta == 0) {
        return matches;
    }
    const bool horizontal = direction > 2;
    const int32_t lineCount = horizontal ? currentLevelHeight(session) : currentLevelWidth(session);
    std::vector<uint8_t>& linePossible = session.scratch.ellipsisLinePossibleScratch;
    linePossible.assign(static_cast<size_t>(std::max(lineCount, int32_t{0})), 0);
    for (int32_t line = 0; line < lineCount; ++line) {
        const MaskWord* lineObjects = horizontal
            ? session.scratch.rowMasks.data() + static_cast<size_t>(line * session.game->strideObject)
            : session.scratch.columnMasks.data() + static_cast<size_t>(line * session.game->strideObject);
        const MaskWord* lineMovements = horizontal
            ? session.scratch.rowMovementMasks.data() + static_cast<size_t>(line * session.game->strideMovement)
            : session.scratch.columnMovementMasks.data() + static_cast<size_t>(line * session.game->strideMovement);
        const MaskWord* lineAllObjects = session.game->needsObjectLineAllMasks
            ? (horizontal
                ? session.scratch.rowAllMasks.data() + static_cast<size_t>(line * session.game->strideObject)
                : session.scratch.columnAllMasks.data() + static_cast<size_t>(line * session.game->strideObject))
            : nullptr;
        const MaskWord* lineAllMovements = session.game->needsMovementLineAllMasks
            ? (horizontal
                ? session.scratch.rowAllMovementMasks.data() + static_cast<size_t>(line * session.game->strideMovement)
                : session.scratch.columnAllMovementMasks.data() + static_cast<size_t>(line * session.game->strideMovement))
            : nullptr;
        linePossible[static_cast<size_t>(line)] =
            lineSatisfiesRowPreconditions(
                session,
                preconditions,
                lineObjects,
                static_cast<size_t>(session.game->strideObject),
                lineMovements,
                static_cast<size_t>(session.game->strideMovement),
                lineAllObjects,
                static_cast<size_t>(session.game->strideObject),
                lineAllMovements,
                static_cast<size_t>(session.game->strideMovement));
    }

    auto availableAlongDirection = [&](int32_t x, int32_t y) {
        switch (direction) {
            case 1: return y + 1;
            case 2: return currentLevelHeight(session) - y;
            case 4: return x + 1;
            case 8: return currentLevelWidth(session) - x;
            default: return int32_t{0};
        }
    };

    std::vector<int32_t>& minConcreteSuffix = session.scratch.ellipsisMinConcreteSuffixScratch;
    minConcreteSuffix.assign(row.size() + 1, 0);
    for (int32_t rowIndex = static_cast<int32_t>(row.size()) - 1; rowIndex >= 0; --rowIndex) {
        minConcreteSuffix[static_cast<size_t>(rowIndex)] = minConcreteSuffix[static_cast<size_t>(rowIndex + 1)]
            + (row[static_cast<size_t>(rowIndex)].kind == Pattern::Kind::Ellipsis ? 0 : 1);
    }

    RowMatch& positions = session.scratch.ellipsisPositionsScratch;
    positions.clear();
    positions.reserve(static_cast<size_t>(concreteCount));
    for (int32_t x = 0; x < currentLevelWidth(session); ++x) {
        if (!horizontal && (x < 0 || x >= lineCount || !linePossible[static_cast<size_t>(x)])) {
            continue;
        }
        for (int32_t y = 0; y < currentLevelHeight(session); ++y) {
            if (horizontal && (y < 0 || y >= lineCount || !linePossible[static_cast<size_t>(y)])) {
                continue;
            }
            addCounter(gRuntimeCounters.ellipsisScans);
            const int32_t available = availableAlongDirection(x, y);
            if (available < concreteCount) {
                continue;
            }
            const int32_t tileIndex = x * currentLevelHeight(session) + y;

            positions.clear();
            auto search = [&](auto&& self, int32_t rowIndex, int32_t offset) -> void {
                if (rowIndex >= static_cast<int32_t>(row.size())) {
                    matches.push_back(positions);
                    return;
                }

                const Pattern& pattern = row[static_cast<size_t>(rowIndex)];
                if (pattern.kind == Pattern::Kind::Ellipsis) {
                    const int32_t maxSkip = available - offset - minConcreteSuffix[static_cast<size_t>(rowIndex + 1)];
                    for (int32_t skip = 0; skip <= maxSkip; ++skip) {
                        self(self, rowIndex + 1, offset + skip);
                    }
                    return;
                }

                if (offset >= available) {
                    return;
                }
                const int32_t matchIndex = tileIndex + offset * parallelDelta;
                if (!matchesPatternAt(session, pattern, matchIndex)) {
                    return;
                }
                positions.push_back(matchIndex);
                self(self, rowIndex + 1, offset + 1);
                positions.pop_back();
            };
            search(search, 0, 0);
        }
    }

    return matches;
}

bool applyEllipsisRowAt(FullState& session, const Rule& rule, const std::vector<Pattern>& row, const RowMatch& positions) {
    if (positions.empty()) {
        return false;
    }

    const auto [dx, dy] = directionMaskToDelta(rule.direction);
    const int32_t delta = dx * currentLevelHeight(session) + dy;
    if (!ruleHasCaptureBindings(rule)) {
        clearCaptureBindings(session);
    } else {
        const std::vector<std::vector<int32_t>> tuple = {positions};
        capturePropertyBindingsForTuple(session, rule, tuple, delta, session.scratch.propertyCaptures);
        captureAggregateBindingsForTuple(
            session,
            rule,
            tuple,
            delta,
            session.scratch.aggregateCaptures,
            session.scratch.propertyCaptures);
    }

    bool changed = false;
    int32_t positionIndex = 0;
    for (int32_t cellIndex = 0; cellIndex < static_cast<int32_t>(row.size()); ++cellIndex) {
        if (row[static_cast<size_t>(cellIndex)].kind == Pattern::Kind::Ellipsis) {
            continue;
        }
        changed = applyReplacementAt(session, rule, row[static_cast<size_t>(cellIndex)], positions[static_cast<size_t>(positionIndex++)]) || changed;
    }
    return changed;
}

bool applyRowMatchAt(
    FullState& session,
    const Rule& rule,
    const std::vector<Pattern>& row,
    int32_t ellipsisCount,
    const RowMatch& match,
    int32_t delta,
    bool captureBindings = true
) {
    if (ellipsisCount == 0) {
        if (match.empty()) {
            return false;
        }
        return applyRowAt(session, rule, row, match.front(), delta, captureBindings);
    }
    if (ellipsisCount >= 1) {
        return applyEllipsisRowAt(session, rule, row, match);
    }
    return false;
}

bool rowMatchStillMatches(
    const FullState& session,
    const std::vector<Pattern>& row,
    int32_t ellipsisCount,
    const RowMatch& match,
    int32_t delta
) {
    if (ellipsisCount == 0) {
        return !match.empty() && rowStillMatchesAt(session, row, match.front(), delta);
    }
    int32_t positionIndex = 0;
    for (int32_t cellIndex = 0; cellIndex < static_cast<int32_t>(row.size()); ++cellIndex) {
        if (row[static_cast<size_t>(cellIndex)].kind == Pattern::Kind::Ellipsis) {
            continue;
        }
        if (positionIndex >= static_cast<int32_t>(match.size())
            || !matchesPatternAt(session, row[static_cast<size_t>(cellIndex)], match[static_cast<size_t>(positionIndex)])) {
            return false;
        }
        ++positionIndex;
    }
    return positionIndex == static_cast<int32_t>(match.size());
}

bool ruleCanPossiblyMatch(const FullState& session, const Rule& rule) {
    const Game& game = *session.game;
    const MaskWord* required = game.maskArena.data() + rule.ruleMask;
    if (!bitsSetInArray(required, game.wordCount, session.scratch.boardMask.data(), session.scratch.boardMask.size())) {
        return false;
    }
    if (rule.hasRuleMovementMask) {
        const MaskWord* requiredMovements = game.maskArena.data() + rule.ruleMovementMask;
        if (!bitsSetInArray(requiredMovements, game.movementWordCount,
                            session.scratch.boardMovementMask.data(), session.scratch.boardMovementMask.size())) {
            return false;
        }
    }
    return true;
}

RuleApplyOutcome tryApplySimpleRule(FullState& session, const Rule& rule, CommandState& commands, bool maskPrechecked) {
    const bool logRule = ruleDebugLineFilterMatches(rule.lineNumber);
    if (logRule) {
        std::ostringstream stream;
        stream << "line=" << rule.lineNumber
               << " begin direction=" << rule.direction
               << " pattern_rows=" << rule.patterns.size()
               << " is_random=" << (rule.isRandom ? 1 : 0);
        ruleDebugLog(stream.str());
    }
    if (rule.isRandom || rule.patterns.empty()) {
        if (logRule) {
            std::ostringstream stream;
            stream << "line=" << rule.lineNumber << " skip reason="
                   << (rule.isRandom ? "random" : "empty-patterns");
            ruleDebugLog(stream.str());
        }
        return {};
    }
    if (!maskPrechecked && !ruleCanPossiblyMatch(session, rule)) {
        addCounter(gRuntimeCounters.rulesSkippedByMask);
        if (logRule) {
            std::ostringstream stream;
            stream << "line=" << rule.lineNumber
                   << " skip reason=rule-mask"
                   << " rule_mask=" << describeObjects(session, arenaCopy(*session.game, rule.ruleMask, session.game->wordCount))
                   << " board_mask=" << describeObjects(session, session.scratch.boardMask);
            ruleDebugLog(stream.str());
        }
        return {};
    }
    const auto [dx, dy] = directionMaskToDelta(rule.direction);
    const int32_t delta = dx * currentLevelHeight(session) + dy;
    if (delta == 0) {
        if (logRule) {
            std::ostringstream stream;
            stream << "line=" << rule.lineNumber << " skip reason=delta-zero";
            ruleDebugLog(stream.str());
        }
        return {};
    }

    if (rule.patterns.size() == 1) {
        const size_t rowIndex = 0;
        if (rule.ellipsisCount.empty() || rule.patterns[rowIndex].empty()) {
            return {};
        }
        const auto& row = rule.patterns[rowIndex];
        const int32_t ellipsisCount = rule.ellipsisCount[rowIndex];
        bool matched = false;
        bool changed = false;

        if (ellipsisCount == 0) {
            const Game& game = *session.game;
            const MaskOffset rowObjectOffset = rule.cellRowMasksCount > 0
                ? game.cellRowMaskOffsets[rule.cellRowMasksFirst]
                : rule.ruleMask;
            const MaskWord* rowObjectMask = maskPtr(game, rowObjectOffset);
            const MaskOffset rowMovementOffset = rule.cellRowMasksMovementsCount > 0
                ? game.cellRowMaskMovementsOffsets[rule.cellRowMasksMovementsFirst]
                : kNullMaskOffset;
            const MaskWord* rowMovementMask = maskPtr(game, rowMovementOffset);
            const uint32_t rowMovementMaskWords = rowMovementMask != nullptr ? game.movementWordCount : 0;
            const RowMaskPreconditions preconditions = rowMaskPreconditionsForRuleRow(
                game,
                rule,
                rowIndex,
                rowObjectMask,
                game.wordCount,
                rowMovementMask,
                rowMovementMaskWords);
            std::vector<int32_t>& matches = session.scratch.singleRowMatchScratch;
            collectRowMatchesInto(session, row, rule.direction,
                                  preconditions,
                                  matches);
            if (matches.empty()) {
                if (logRule) {
                    const MaskVector rowObjectMaskCopy = arenaCopy(game, rowObjectOffset, game.wordCount);
                    const MaskVector rowMovementMaskCopy = rowMovementMask != nullptr
                        ? arenaCopy(game, rowMovementOffset, game.movementWordCount)
                        : MaskVector{};
                    std::ostringstream stream;
                    stream << "line=" << rule.lineNumber
                           << " row=0 matches=0"
                           << " object_mask=" << describeObjects(session, rowObjectMaskCopy)
                           << " movement_mask=" << describeMovements(session, rowMovementMaskCopy);
                    ruleDebugLog(stream.str());
                }
                return {};
            }
            matched = true;
            if (logRule) {
                std::ostringstream stream;
                stream << "line=" << rule.lineNumber
                       << " row=0 matches=" << matches.size()
                       << " starts=" << formatMatchList(matches, currentLevelHeight(session));
                ruleDebugLog(stream.str());
            }
            for (size_t matchIndex = 0; matchIndex < matches.size(); ++matchIndex) {
                const int32_t startIndex = matches[matchIndex];
                // Distinct one-cell matches cannot overlap or invalidate each other.
                if (row.size() > 1 && matchIndex > 0 && !rowStillMatchesAt(session, row, startIndex, delta)) {
                    continue;
                }
                changed = applyRowAt(session, rule, row, startIndex, delta) || changed;
            }
        } else {
            const Game& game = *session.game;
            const MaskOffset rowObjectOffset = rule.cellRowMasksCount > 0
                ? game.cellRowMaskOffsets[rule.cellRowMasksFirst]
                : rule.ruleMask;
            const MaskWord* rowObjectMask = maskPtr(game, rowObjectOffset);
            const MaskOffset rowMovementOffset = rule.cellRowMasksMovementsCount > 0
                ? game.cellRowMaskMovementsOffsets[rule.cellRowMasksMovementsFirst]
                : kNullMaskOffset;
            const MaskWord* rowMovementMask = maskPtr(game, rowMovementOffset);
            const uint32_t rowMovementMaskWords = rowMovementMask != nullptr ? game.movementWordCount : 0;
            const RowMaskPreconditions preconditions = rowMaskPreconditionsForRuleRow(
                game,
                rule,
                rowIndex,
                rowObjectMask,
                game.wordCount,
                rowMovementMask,
                rowMovementMaskWords);
            auto matches = collectEllipsisRowMatches(session, row, rule.direction,
                                                     preconditions);
            if (matches.empty()) {
                if (logRule) {
                    std::ostringstream stream;
                    stream << "line=" << rule.lineNumber
                           << " row=0 matches=0 ellipsis=" << ellipsisCount;
                    ruleDebugLog(stream.str());
                }
                return {};
            }
            matched = true;
            if (logRule) {
                std::ostringstream stream;
                stream << "line=" << rule.lineNumber
                       << " row=0 matches=" << matches.size()
                       << " ellipsis=" << ellipsisCount;
                ruleDebugLog(stream.str());
            }
            for (size_t matchIndex = 0; matchIndex < matches.size(); ++matchIndex) {
                const RowMatch& match = matches[matchIndex];
                if (matchIndex > 0 && !rowMatchStillMatches(session, row, ellipsisCount, match, delta)) {
                    continue;
                }
                changed = applyEllipsisRowAt(session, rule, row, match) || changed;
            }
        }

        if (matched) {
            queueRuleCommands(rule, commands);
        }
        if (ruleDebugEnabled()) {
            std::ostringstream stream;
            stream << "line=" << rule.lineNumber
                   << " matched=1 changed=" << (changed ? 1 : 0)
                   << " row_count=1";
            ruleDebugLog(stream.str());
        }
        return RuleApplyOutcome{changed, changed};
    }

    std::vector<std::vector<RowMatch>> rowMatches;
    rowMatches.reserve(rule.patterns.size());
    for (size_t rowIndex = 0; rowIndex < rule.patterns.size(); ++rowIndex) {
        if (rowIndex >= rule.ellipsisCount.size() || rule.patterns[rowIndex].empty()) {
            return {};
        }
        const auto& row = rule.patterns[rowIndex];
        const int32_t ellipsisCount = rule.ellipsisCount[rowIndex];
        if (ellipsisCount == 0) {
            const Game& game = *session.game;
            const MaskOffset rowObjectOffset = rowIndex < rule.cellRowMasksCount
                ? game.cellRowMaskOffsets[rule.cellRowMasksFirst + rowIndex]
                : rule.ruleMask;
            const MaskWord* rowObjectMask = maskPtr(game, rowObjectOffset);
            const uint32_t rowObjectMaskWords = game.wordCount;
            const MaskOffset rowMovementOffset = rowIndex < rule.cellRowMasksMovementsCount
                ? game.cellRowMaskMovementsOffsets[rule.cellRowMasksMovementsFirst + rowIndex]
                : kNullMaskOffset;
            const MaskWord* rowMovementMask = maskPtr(game, rowMovementOffset);
            const uint32_t rowMovementMaskWords = rowMovementMask != nullptr ? game.movementWordCount : 0;
            const RowMaskPreconditions preconditions = rowMaskPreconditionsForRuleRow(
                game,
                rule,
                rowIndex,
                rowObjectMask,
                rowObjectMaskWords,
                rowMovementMask,
                rowMovementMaskWords);
            auto matches = collectRowMatches(session, row, rule.direction,
                                             preconditions);
            if (matches.empty()) {
                if (logRule) {
                    const MaskVector rowObjectMaskCopy = arenaCopy(game, rowObjectOffset, game.wordCount);
                    const MaskVector rowMovementMaskCopy = rowMovementMask != nullptr
                        ? arenaCopy(game, rowMovementOffset, game.movementWordCount)
                        : MaskVector{};
                    std::ostringstream stream;
                    stream << "line=" << rule.lineNumber
                           << " row=" << rowIndex
                           << " matches=0"
                           << " object_mask=" << describeObjects(session, rowObjectMaskCopy)
                           << " movement_mask=" << describeMovements(session, rowMovementMaskCopy);
                    ruleDebugLog(stream.str());
                }
                return {};
            }
            if (logRule) {
                std::ostringstream stream;
                stream << "line=" << rule.lineNumber
                       << " row=" << rowIndex
                       << " matches=" << matches.size()
                       << " starts=" << formatMatchList(matches, currentLevelHeight(session));
                ruleDebugLog(stream.str());
            }
            std::vector<RowMatch> wrappedMatches;
            wrappedMatches.reserve(matches.size());
            for (const int32_t startIndex : matches) {
                wrappedMatches.push_back(RowMatch{startIndex});
            }
            rowMatches.push_back(std::move(wrappedMatches));
        } else {
            const Game& game = *session.game;
            const MaskOffset rowObjectOffset = rowIndex < rule.cellRowMasksCount
                ? game.cellRowMaskOffsets[rule.cellRowMasksFirst + rowIndex]
                : rule.ruleMask;
            const MaskWord* rowObjectMask = maskPtr(game, rowObjectOffset);
            const MaskOffset rowMovementOffset = rowIndex < rule.cellRowMasksMovementsCount
                ? game.cellRowMaskMovementsOffsets[rule.cellRowMasksMovementsFirst + rowIndex]
                : kNullMaskOffset;
            const MaskWord* rowMovementMask = maskPtr(game, rowMovementOffset);
            const uint32_t rowMovementMaskWords = rowMovementMask != nullptr ? game.movementWordCount : 0;
            const RowMaskPreconditions preconditions = rowMaskPreconditionsForRuleRow(
                game,
                rule,
                rowIndex,
                rowObjectMask,
                game.wordCount,
                rowMovementMask,
                rowMovementMaskWords);
            auto matches = collectEllipsisRowMatches(session, row, rule.direction,
                                                     preconditions);
            if (matches.empty()) {
                if (logRule) {
                    std::ostringstream stream;
                    stream << "line=" << rule.lineNumber
                           << " row=" << rowIndex
                           << " matches=0 ellipsis=" << ellipsisCount;
                    ruleDebugLog(stream.str());
                }
                return {};
            }
            if (logRule) {
                std::ostringstream stream;
                stream << "line=" << rule.lineNumber
                       << " row=" << rowIndex
                       << " matches=" << matches.size()
                       << " ellipsis=" << ellipsisCount;
                ruleDebugLog(stream.str());
            }
            rowMatches.push_back(std::move(matches));
        }
    }

    std::vector<RuleMatch> tuples(1);
    for (const auto& matches : rowMatches) {
        std::vector<RuleMatch> newTuples;
        newTuples.reserve(tuples.size() * matches.size());
        for (const auto& match : matches) {
            for (const auto& tuple : tuples) {
                RuleMatch newTuple = tuple;
                newTuple.push_back(match);
                newTuples.push_back(std::move(newTuple));
            }
        }
        tuples = std::move(newTuples);
    }

    if (tuples.empty()) {
        return {};
    }

    bool changed = false;
    for (size_t tupleIndex = 0; tupleIndex < tuples.size(); ++tupleIndex) {
        const auto& tuple = tuples[tupleIndex];
        if (tupleIndex > 0) {
            bool stillMatches = true;
            for (size_t rowIndex = 0; rowIndex < rule.patterns.size(); ++rowIndex) {
                const int32_t ellipsisCount = rowIndex < rule.ellipsisCount.size()
                    ? rule.ellipsisCount[rowIndex]
                    : 0;
                if (!rowMatchStillMatches(session, rule.patterns[rowIndex], ellipsisCount, tuple[rowIndex], delta)) {
                    stillMatches = false;
                    break;
                }
            }
            if (!stillMatches) {
                continue;
            }
        }
        capturePropertyBindingsForTuple(session, rule, tuple, delta, session.scratch.propertyCaptures);
        captureAggregateBindingsForTuple(
            session,
            rule,
            tuple,
            delta,
            session.scratch.aggregateCaptures,
            session.scratch.propertyCaptures);
        for (size_t rowIndex = 0; rowIndex < rule.patterns.size(); ++rowIndex) {
            const int32_t ellipsisCount = rowIndex < rule.ellipsisCount.size()
                ? rule.ellipsisCount[rowIndex]
                : 0;
            changed = applyRowMatchAt(
                session,
                rule,
                rule.patterns[rowIndex],
                ellipsisCount,
                tuple[rowIndex],
                delta,
                false
            ) || changed;
        }
    }
    // Mirror JS `Rule.prototype.tryApply`: queue commands after replacement attempts,
    // but still when the row matched (matches.length > 0 there).
    queueRuleCommands(rule, commands);

    if (ruleDebugEnabled()) {
        std::ostringstream stream;
        stream << "line=" << rule.lineNumber
               << " matched=1 changed=" << (changed ? 1 : 0)
               << " row_count=" << rule.patterns.size();
        ruleDebugLog(stream.str());
    }
    // JS returns whether any replacement ran; `matched` is used only for logging here.
    return RuleApplyOutcome{changed, changed};
}

// Keep the row lists, not their Cartesian product. A plain row needs just
// one tile index per match. Ellipsis rows also carry the gap lengths.
struct RandomMatchRow {
    std::vector<int32_t> starts;
    std::vector<RowMatch> gaps;

    size_t size() const { return starts.empty() ? gaps.size() : starts.size(); }
    RowMatch at(size_t index) const {
        return starts.empty() ? gaps[index] : RowMatch{starts[index]};
    }
};

struct RandomRuleMatches {
    const Rule* rule;
    std::vector<RandomMatchRow> rows;
    uint64_t count = 1;

    RuleMatch tupleAt(uint64_t index) const {
        // As in the JS enumeration, row zero varies fastest.
        RuleMatch tuple;
        tuple.reserve(rows.size());
        for (const auto& row : rows) {
            tuple.push_back(row.at(static_cast<size_t>(index % row.size())));
            index /= row.size();
        }
        return tuple;
    }
};

bool collectRandomRuleMatches(FullState& session, const Rule& rule, RandomRuleMatches& matches) {
    if (rule.patterns.empty() || !ruleCanPossiblyMatch(session, rule)) return false;
    const auto [dx, dy] = directionMaskToDelta(rule.direction);
    if (dx * currentLevelHeight(session) + dy == 0) return false;

    matches.rows.reserve(rule.patterns.size());
    for (size_t rowIndex = 0; rowIndex < rule.patterns.size(); ++rowIndex) {
        if (rowIndex >= rule.ellipsisCount.size() || rule.patterns[rowIndex].empty()) return false;
        const auto& row = rule.patterns[rowIndex];
        const Game& game = *session.game;
        const MaskOffset rowObjectOffset = rowIndex < rule.cellRowMasksCount
            ? game.cellRowMaskOffsets[rule.cellRowMasksFirst + rowIndex]
            : rule.ruleMask;
        const MaskWord* rowObjectMask = maskPtr(game, rowObjectOffset);
        const MaskOffset rowMovementOffset = rowIndex < rule.cellRowMasksMovementsCount
            ? game.cellRowMaskMovementsOffsets[rule.cellRowMasksMovementsFirst + rowIndex]
            : kNullMaskOffset;
        const MaskWord* rowMovementMask = maskPtr(game, rowMovementOffset);
        const uint32_t rowMovementMaskWords = rowMovementMask != nullptr ? game.movementWordCount : 0;
        const RowMaskPreconditions preconditions = rowMaskPreconditionsForRuleRow(
            game,
            rule,
            rowIndex,
            rowObjectMask,
            game.wordCount,
            rowMovementMask,
            rowMovementMaskWords);
        auto& found = matches.rows.emplace_back();
        if (rule.ellipsisCount[rowIndex] == 0) {
            found.starts = collectRowMatches(session, row, rule.direction, preconditions);
        } else {
            found.gaps = collectEllipsisRowMatches(session, row, rule.direction, preconditions);
        }
        if (found.size() == 0) return false;
    }
    return true;
}

bool applyRandomRuleGroup(FullState& session, const std::vector<Rule>& group, CommandState& commands) {
    // All rules in a random group contribute, including those without a
    // random prefix. Count only complete matches, with the JS exact range.
    constexpr uint64_t maxCount = (uint64_t{1} << 53) - 1;
    uint64_t total = 0;
    std::vector<RandomRuleMatches> candidates;
    for (const auto& rule : group) {
        RandomRuleMatches matches{&rule, {}};
        if (!collectRandomRuleMatches(session, rule, matches)) continue;
        for (const auto& row : matches.rows) {
            if (matches.count > (maxCount - total) / row.size()) {
                throw std::length_error("Too many random rule matches to index exactly");
            }
            matches.count *= row.size();
        }
        total += matches.count;
        candidates.push_back(std::move(matches));
    }
    if (total == 0) return false;

    const auto sessionHashFilter = randomDebugSessionHashFilter();
    const auto boardHashFilter = randomDebugBoardHashFilter();
    const uint64_t sessionHashBeforeRandom = (randomDebugEnabled() && sessionHashFilter.has_value())
        ? hashFullState64(session)
        : 0;
    std::optional<std::string> serializedBeforeRandom;
    if (randomDebugEnabled() && (boardHashFilter.has_value() || !randomDebugSubstringFilter().empty())) {
        serializedBeforeRandom = serializeTestString(session);
    }

    bool shouldLogRandom = randomDebugEnabled();
    if (shouldLogRandom && sessionHashFilter.has_value()) {
        shouldLogRandom = sessionHashBeforeRandom == *sessionHashFilter;
    }
    if (shouldLogRandom && boardHashFilter.has_value()) {
        const uint64_t serializedHash = fnv1a64(
            reinterpret_cast<const uint8_t*>(serializedBeforeRandom->data()),
            serializedBeforeRandom->size()
        );
        shouldLogRandom = serializedHash == *boardHashFilter;
        if (shouldLogRandom) {
            const std::string_view substring = randomDebugSubstringFilter();
            if (!substring.empty()) {
                shouldLogRandom = serializedBeforeRandom->find(substring) != std::string::npos;
            }
        }
    } else if (shouldLogRandom) {
        const std::string_view substring = randomDebugSubstringFilter();
        if (!substring.empty()) {
            shouldLogRandom = serializedBeforeRandom->find(substring) != std::string::npos;
        }
    }

    const double randomValue = randomUniform(session.levelState.rng);
    const uint64_t chosenIndex = std::min(total - 1, static_cast<uint64_t>(randomValue * total));
    uint64_t offset = chosenIndex;
    size_t index = 0;
    while (offset >= candidates[index].count) {
        offset -= candidates[index++].count;
    }
    const auto& chosen = candidates[index];
    const RuleMatch tuple = chosen.tupleAt(offset);
    if (shouldLogRandom) {
        std::ostringstream stream;
        stream << "group_line=" << group[0].lineNumber
               << " candidate_count=" << total
               << " random=" << randomValue
               << " chosen_index=" << chosenIndex;
        uint64_t ordinal = 0;
        for (const auto& candidate : candidates) {
            for (uint64_t i = 0; i < candidate.count; ++i) {
                stream << " candidate[" << ordinal++ << "]={line=" << candidate.rule->lineNumber << ",tuple=";
                const auto entry = candidate.tupleAt(i);
                for (size_t t = 0; t < entry.size(); ++t) {
                    if (t) stream << ",";
                    stream << "[";
                    for (size_t j = 0; j < entry[t].size(); ++j) {
                        if (j) stream << "/";
                        stream << entry[t][j];
                    }
                    stream << "]";
                }
                stream << "}";
            }
        }
        randomDebugLog(stream.str());
    }
    queueRuleCommands(*chosen.rule, commands);
    const auto [dx, dy] = directionMaskToDelta(chosen.rule->direction);
    const int32_t delta = dx * currentLevelHeight(session) + dy;
    if (delta == 0) {
        return false;
    }

    bool changed = false;
    capturePropertyBindingsForTuple(
        session,
        *chosen.rule,
        tuple,
        delta,
        session.scratch.propertyCaptures);
    captureAggregateBindingsForTuple(
        session,
        *chosen.rule,
        tuple,
        delta,
        session.scratch.aggregateCaptures,
        session.scratch.propertyCaptures);
    for (size_t rowIndex = 0; rowIndex < tuple.size() && rowIndex < chosen.rule->patterns.size(); ++rowIndex) {
        const int32_t ellipsisCount = rowIndex < chosen.rule->ellipsisCount.size()
            ? chosen.rule->ellipsisCount[rowIndex]
            : 0;
        changed = applyRowMatchAt(
            session,
            *chosen.rule,
            chosen.rule->patterns[rowIndex],
            ellipsisCount,
            tuple[rowIndex],
            delta,
            false
        ) || changed;
    }
    if (changed && ruleDebugEnabled()) {
        std::ostringstream stream;
        stream << "line=" << chosen.rule->lineNumber
               << " matched=1 changed=1 random=1 candidate_count=" << total;
        ruleDebugLog(stream.str());
    }
    return changed;
}

bool maskWordsAllZero(const MaskWord* mask, size_t wordCount) {
    if (mask == nullptr) {
        return true;
    }
    for (size_t word = 0; word < wordCount; ++word) {
        if (mask[word] != 0) {
            return false;
        }
    }
    return true;
}

// The first ordinary pass of [ Property ] -> [ random Property ] has
// already cleared movement on the chosen layer. If every replacement
// still matches, the remaining passes visit the same tiles in the same
// order. Only the final layer values can be observed outside the group.
bool finishRandomFill(FullState& session, const Rule& rule) {
    const Game& game = *session.game;
    if (rule.patterns.size() != 1 || rule.patterns[0].size() != 1) return false;
    const Pattern& cell = rule.patterns[0][0];
    if (!cell.replacement || !cell.replacement->hasRandomEntityMask) return false;
    const Replacement& repl = *cell.replacement;
    if (game.wordCount != 1 || game.movementWordCount != 1 ||
        rule.rigid || !rule.commands.empty() || !rule.aggregateBindings.empty() || !rule.propertyBindings.empty() ||
        cell.kind != Pattern::Kind::CellPattern || cell.anyObjectsCount != 1 || cell.anyMovementsCount ||
        cell.hasObjectsPresent || cell.hasObjectsMissing || cell.hasMovementsPresent || cell.hasMovementsMissing ||
        !cell.layerCoupledMovementMasks.empty() || repl.dynamic || repl.hasRandomDirMask ||
        !game.sfxCreationMasks.empty() || !game.sfxDestructionMasks.empty() ||
        runtimeCountersEnabled() || randomDebugEnabled() || ruleDebugEnabled() || rigidDebugEnabled()) return false;

    const auto& choices = repl.randomEntityChoices;
    if (choices.size() != 2 || choices[0] < 0 || choices[1] < 0 ||
        choices[0] >= game.objectCount || choices[1] >= game.objectCount) return false;
    const int32_t layer = game.objectsById[choices[0]].layer;
    if (layer < 0 || static_cast<size_t>(layer) >= game.layerMaskOffsets.size() ||
        game.objectsById[choices[1]].layer != layer) return false;
    const MaskWord options[] = {maskBit(choices[0]), maskBit(choices[1])};
    const auto mask = [&](MaskOffset offset) -> MaskWord {
        return offset == kNullMaskOffset ? 0 : *maskPtr(game, offset);
    };
    const MaskWord layerMask = mask(game.layerMaskOffsets[layer]);
    if (mask(game.anyObjectOffsets[cell.anyObjectsFirst]) != (options[0] | options[1]) ||
        mask(repl.objectsClear) != layerMask || mask(repl.objectsSet) || mask(repl.movementsSet) ||
        (!rule.forceAlwaysRun && !(mask(rule.readObjects) & mask(rule.writeObjects)))) return false;

    const auto& tiles = session.scratch.singleRowMatchScratch;
    MaskVector values;
    values.reserve(tiles.size());
    for (const int32_t tile : tiles) values.push_back(*getCellObjectsPtr(session, tile) & layerMask);
    for (int pass = 1; pass < 200; ++pass) {
        bool changed = false;
        for (auto& value : values) {
            const MaskWord next = options[randomUniform(session.levelState.rng) >= 0.5];
            changed |= next != value;
            value = next;
        }
        if (!changed) break;
    }
    for (size_t i = 0; i < tiles.size(); ++i) {
        const MaskWord old = *getCellObjectsPtr(session, tiles[i]);
        const MaskWord next = (old & ~layerMask) | values[i];
        if (next != old) setCellObjectsFromWords(session, tiles[i], &next);
    }
    return true;
}

bool applyRuleGroup(FullState& session, const std::vector<Rule>& group, CommandState& commands, int32_t groupIndex, bool late) {
    if (group.empty()) {
        return false;
    }
    if (session.game->specializedRulegroups != nullptr
        && session.game->specializedRulegroups->applyGroup != nullptr
        && !ruleDebugEnabled()
        && !randomDebugEnabled()
        && !rigidDebugEnabled()) {
        addCounter(gRuntimeCounters.specializedRulegroupAttempts);
        const SpecializedRulegroupOutcome outcome = session.game->specializedRulegroups->applyGroup(session, groupIndex, late, commands);
        if (outcome.handled) {
            addCounter(gRuntimeCounters.specializedRulegroupHits);
            return outcome.changed;
        }
        addCounter(gRuntimeCounters.specializedRulegroupFallbacks);
    }
    if (group[0].isRandom) {
        const bool changed = applyRandomRuleGroup(session, group, commands);
        if (changed) {
            rebuildMasks(session);
        }
        return changed;
    }
    const Game& game = *session.game;
    const size_t objectWordCount = game.wordCount;
    const size_t movementWordCount = game.movementWordCount;
    const size_t groupLength = group.size();
    const bool useIncrementalPrune = incrementalPruneEnabled();
    const bool useInputSpecialization = inputSpecializationEnabled();
    const uint8_t currentInputMask = session.scratch.currentInputMask;
    size_t activeGroupLength = groupLength;
    if (useInputSpecialization) {
        activeGroupLength = 0;
        for (const Rule& rule : group) {
            if ((rule.activeInputsMask & currentInputMask) != 0) {
                ++activeGroupLength;
            }
        }
        if (activeGroupLength == 0) {
            addCounter(gRuntimeCounters.rulesSkippedByMask, groupLength);
            return false;
        }
    }

    bool hasChanges = false;
    bool madeChange = true;
    int loopCount = 0;
    addCounter(gRuntimeCounters.ruleGroupInvocations);
    session.scratch.incrementalPriorAllOnes = true;
    rebuildMasks(session);
    while (madeChange && loopCount++ < 200) {
        addCounter(gRuntimeCounters.ruleGroupPasses);
        madeChange = false;
        uint64_t rulesVisitedThisPass = 0;
        session.scratch.incrementalNextObjects.assign(objectWordCount, 0);
        session.scratch.incrementalNextMovements.assign(movementWordCount, 0);
        size_t consecutiveFailures = 0;

        const MaskWord* priorObjects = session.scratch.incrementalPriorAllOnes
            ? nullptr
            : session.scratch.incrementalPriorObjects.data();
        const MaskWord* priorMovements = session.scratch.incrementalPriorAllOnes
            ? nullptr
            : session.scratch.incrementalPriorMovements.data();

        for (const auto& rule : group) {
            if (useInputSpecialization
                && (rule.activeInputsMask & currentInputMask) == 0) {
                addCounter(gRuntimeCounters.rulesSkippedByMask);
                continue;
            }
            addCounter(gRuntimeCounters.rulesVisited);
            ++rulesVisitedThisPass;
            if (useIncrementalPrune && !rule.forceAlwaysRun) {
                const MaskWord* readMovements = rule.hasReadMovements
                    ? maskPtr(game, rule.readMovements)
                    : nullptr;
                const MaskWord* readObjects = rule.hasReadObjects
                    ? maskPtr(game, rule.readObjects)
                    : maskPtr(game, rule.ruleMask);
                const bool readMovementsZero = maskWordsAllZero(readMovements, movementWordCount);
                const bool readObjectsOverlapPrior = session.scratch.incrementalPriorAllOnes
                    || anyBitsInCommon(
                           readObjects,
                           objectWordCount,
                           priorObjects,
                           objectWordCount);
                if (readMovementsZero && !readObjectsOverlapPrior) {
                    ++consecutiveFailures;
                    if (consecutiveFailures == activeGroupLength) {
                        break;
                    }
                    continue;
                }
            }
            if (!ruleCanPossiblyMatch(session, rule)) {
                addCounter(gRuntimeCounters.rulesSkippedByMask);
                if (ruleDebugLineFilterMatches(rule.lineNumber)) {
                    std::ostringstream stream;
                    stream << "line=" << rule.lineNumber
                           << " skip reason=rule-mask"
                           << " rule_mask=" << describeObjects(session, arenaCopy(game, rule.ruleMask, game.wordCount))
                           << " board_mask=" << describeObjects(session, session.scratch.boardMask);
                    ruleDebugLog(stream.str());
                }
                continue;
            }
            const RuleApplyOutcome outcome = tryApplySimpleRule(session, rule, commands, true);
            if (outcome.changed) {
                if (groupLength == 1 && loopCount == 1 && finishRandomFill(session, rule)) {
                    rebuildMasks(session);
                    return true;
                }
                madeChange = true;
                consecutiveFailures = 0;
                if (rule.hasWriteObjects) {
                    accumulateMaskWords(
                        session.scratch.incrementalNextObjects,
                        maskPtr(game, rule.writeObjects),
                        objectWordCount);
                }
                if (rule.hasWriteMovements) {
                    accumulateMaskWords(
                        session.scratch.incrementalNextMovements,
                        maskPtr(game, rule.writeMovements),
                        movementWordCount);
                }
                rebuildMasks(session);
            } else {
                ++consecutiveFailures;
                if (consecutiveFailures == activeGroupLength) {
                    break;
                }
            }
        }

        if (hasChanges && !madeChange) {
            addCounter(gRuntimeCounters.ruleGroupConfirmationPasses);
            addCounter(gRuntimeCounters.ruleGroupConfirmationRuleVisits, rulesVisitedThisPass);
        }

        if (madeChange) {
            hasChanges = true;
            if (session.scratch.incrementalPriorAllOnes) {
                session.scratch.incrementalPriorObjects = session.scratch.incrementalNextObjects;
                session.scratch.incrementalPriorMovements = session.scratch.incrementalNextMovements;
                session.scratch.incrementalPriorAllOnes = false;
            } else {
                std::swap(
                    session.scratch.incrementalPriorObjects,
                    session.scratch.incrementalNextObjects);
                std::swap(
                    session.scratch.incrementalPriorMovements,
                    session.scratch.incrementalNextMovements);
            }
        }
    }
    return hasChanges;
}

std::optional<int32_t> lookupLoopPoint(const LoopPointTable& loopPoint, int32_t index) {
    if (index < 0 || static_cast<size_t>(index) >= loopPoint.entries.size()) {
        return std::nullopt;
    }
    return loopPoint.entries[static_cast<size_t>(index)];
}

thread_local TurnInterruptCheck tlTurnInterruptCheck = nullptr;
thread_local void* tlTurnInterruptContext = nullptr;

// Between rule groups (every 16th): throws TurnInterrupted when the installed
// check says stop (see setTurnInterrupt).
thread_local uint32_t tlTurnInterruptPolls = 0;
inline void pollTurnInterrupt() {
    if (tlTurnInterruptCheck != nullptr && (++tlTurnInterruptPolls & 15u) == 0
        && tlTurnInterruptCheck(tlTurnInterruptContext)) {
        throw TurnInterrupted{};
    }
}

bool applyRuleGroups(
    FullState& session,
    const std::vector<std::vector<Rule>>& groups,
    const LoopPointTable& loopPoint,
    CommandState& commands,
    const std::vector<bool>* bannedGroups,
    bool late
) {
    bool loopPropagated = false;
    bool hasChanges = false;
    int32_t loopCount = 0;
    int32_t groupIndex = 0;
    const int32_t groupCount = static_cast<int32_t>(groups.size());
    while (groupIndex < groupCount) {
        pollTurnInterrupt();
        bool groupChanged = false;
        if (bannedGroups == nullptr
            || static_cast<size_t>(groupIndex) >= bannedGroups->size()
            || !(*bannedGroups)[static_cast<size_t>(groupIndex)]) {
            groupChanged = applyRuleGroup(
                session,
                groups[static_cast<size_t>(groupIndex)],
                commands,
                groupIndex,
                late
            );
        }
        loopPropagated = groupChanged || loopPropagated;
        hasChanges = groupChanged || hasChanges;

        if (loopPropagated) {
            if (const auto target = lookupLoopPoint(loopPoint, groupIndex); target.has_value()) {
                groupIndex = *target;
                loopPropagated = false;
                if (++loopCount > 200) {
                    break;
                }
                continue;
            }
        }

        ++groupIndex;
        if (groupIndex == groupCount && loopPropagated) {
            if (const auto target = lookupLoopPoint(loopPoint, groupIndex); target.has_value()) {
                groupIndex = *target;
                loopPropagated = false;
                if (++loopCount > 200) {
                    break;
                }
            }
        }
    }
    return hasChanges;
}

size_t countNonZeroWords(const std::vector<int32_t>& values) {
    return std::count_if(values.begin(), values.end(), [](int32_t value) { return value != 0; });
}

#if PS_MASK_WORD_BITS == 64
size_t countNonZeroWords(const MaskVector& values) {
    return std::count_if(values.begin(), values.end(), [](MaskWord value) { return value != 0; });
}
#endif

void rebuildObjectCellIndex(FullState& session) {
#if !PS_INTERPRETER_OBJECT_CELL_INDEX
    session.scratch.objectCellBits.clear();
    session.scratch.objectCellCounts.clear();
    session.scratch.objectCellBitTileCount = currentLevelWidth(session) * currentLevelHeight(session);
    session.scratch.objectCellIndexDirty = false;
    return;
#else
    const int32_t objectCount = session.game->objectCount;
    const int32_t tileCount = currentLevelWidth(session) * currentLevelHeight(session);
    const size_t cellWordCount = static_cast<size_t>((tileCount + static_cast<int32_t>(kMaskWordBits) - 1) / static_cast<int32_t>(kMaskWordBits));
    session.scratch.objectCellBitTileCount = tileCount;
    const size_t expectedWords = static_cast<size_t>(std::max(objectCount, int32_t{0})) * cellWordCount;
    if (objectCount <= 0 || tileCount <= 0 || cellWordCount == 0) {
        session.scratch.objectCellBits.assign(expectedWords, 0);
        session.scratch.objectCellCounts.assign(static_cast<size_t>(std::max(objectCount, int32_t{0})), 0);
        session.scratch.objectCellIndexDirty = false;
        return;
    }

    const size_t expectedCellMajorWords = static_cast<size_t>(std::max(tileCount, int32_t{0}) * session.game->strideObject);
    if (session.levelState.board.objects.size() != expectedCellMajorWords) {
        session.scratch.objectCellIndexDirty = true;
        return;
    }
    transposeCellMajorToObjectMajor(
        *session.game,
        currentLevelWidth(session),
        currentLevelHeight(session),
        session.levelState.board.objects,
        session.scratch.objectCellBits,
        &session.scratch.objectCellCounts
    );
    session.scratch.objectCellIndexDirty = false;
#endif
}

bool rebuildMovementCellIndex(FullState& session) {
    const int32_t tileCount = currentLevelWidth(session) * currentLevelHeight(session);
    const int32_t bitCount = movementBitCount(session);
    const size_t cellWordCount = movementCellWordCount(session);
    session.scratch.movementCellBitTileCount = tileCount;
    session.scratch.movementCellBits.assign(
        static_cast<size_t>(std::max(bitCount, int32_t{0})) * cellWordCount,
        0);
    session.scratch.movementCellCounts.assign(static_cast<size_t>(std::max(bitCount, int32_t{0})), 0);
    if (tileCount <= 0 || bitCount <= 0 || cellWordCount == 0 || session.game->strideMovement <= 0) {
        session.scratch.movementCellIndexDirty = false;
        return true;
    }
    const size_t expectedMovementWords =
        static_cast<size_t>(tileCount) * static_cast<size_t>(session.game->strideMovement);
    if (session.scratch.liveMovements.size() != expectedMovementWords) {
        session.scratch.movementCellIndexDirty = true;
        return false;
    }

    for (int32_t tileIndex = 0; tileIndex < tileCount; ++tileIndex) {
        const size_t cellWord = static_cast<size_t>(tileIndex) >> kMaskWordShift;
        const MaskWordUnsigned cellBit = static_cast<MaskWordUnsigned>(maskBit(static_cast<uint32_t>(tileIndex)));
        const MaskWord* movements =
            session.scratch.liveMovements.data()
            + static_cast<size_t>(tileIndex) * static_cast<size_t>(session.game->strideMovement);
        for (int32_t word = 0; word < session.game->strideMovement; ++word) {
            MaskWordUnsigned movementBits = static_cast<MaskWordUnsigned>(movements[static_cast<size_t>(word)]);
            while (movementBits != 0) {
                const int32_t bit = maskWordCountTrailingZeros(movementBits);
                movementBits &= movementBits - 1;
                const int32_t movementBit = word * static_cast<int32_t>(kMaskWordBits) + bit;
                if (movementBit < 0 || movementBit >= bitCount) {
                    continue;
                }
                const size_t movementCellIndex =
                    static_cast<size_t>(movementBit) * cellWordCount + cellWord;
                if (movementCellIndex < session.scratch.movementCellBits.size()) {
                    session.scratch.movementCellBits[movementCellIndex] |= cellBit;
                }
                if (static_cast<size_t>(movementBit) < session.scratch.movementCellCounts.size()) {
                    ++session.scratch.movementCellCounts[static_cast<size_t>(movementBit)];
                }
            }
        }
    }
    session.scratch.movementCellIndexDirty = false;
    return true;
}

bool prepareMovementCellIndex(FullState& session) {
    const int32_t tileCount = currentLevelWidth(session) * currentLevelHeight(session);
    const int32_t bitCount = movementBitCount(session);
    const size_t cellWordCount = movementCellWordCount(session);
    const size_t expectedWords = static_cast<size_t>(std::max(bitCount, int32_t{0})) * cellWordCount;
    if (!session.scratch.movementCellIndexDirty
        && session.scratch.movementCellBitTileCount == tileCount
        && session.scratch.movementCellBits.size() == expectedWords
        && session.scratch.movementCellCounts.size() == static_cast<size_t>(std::max(bitCount, int32_t{0}))) {
        return true;
    }
    return rebuildMovementCellIndex(session);
}

// Incremental rebuildMasks: setCellObjects/setCellMovements already OR new
// bits into the row/col/board masks on the write path, so dirty rebuilds are
// only needed when bits were cleared, or when movement line-all masks must be
// refreshed after movement changes. The set-paths mark those rows/columns
// dirty. This function rebuilds exactly the dirty slices from scratch and
// leaves the rest untouched. On a clean session (anyMasksDirty == false) this
// is a branch and return.
void rebuildMasks(FullState& session) {
    addCounter(gRuntimeCounters.maskRebuildCalls);
    const int32_t objectStride = session.game->strideObject;
    const int32_t movementStride = session.game->strideMovement;
    const int32_t width = currentLevelWidth(session);
    const int32_t height = currentLevelHeight(session);
    const int32_t tileCount = width * height;
#if PS_INTERPRETER_OBJECT_CELL_INDEX
    const size_t cellWordCount = static_cast<size_t>((tileCount + static_cast<int32_t>(kMaskWordBits) - 1) / static_cast<int32_t>(kMaskWordBits));
#endif
#if PS_INTERPRETER_OBJECT_CELL_INDEX
    if (!session.scratch.anyMasksDirty
        && !session.scratch.objectCellIndexDirty
        && session.scratch.objectCellBitTileCount == tileCount
        && session.scratch.objectCellBits.size() == static_cast<size_t>(session.game->objectCount) * cellWordCount
        && session.scratch.objectCellCounts.size() == static_cast<size_t>(session.game->objectCount)) {
        return;
    }
#else
    if (!session.scratch.anyMasksDirty) {
        return;
    }
#endif

    // Reshape storage on first call / level-dimension change. We compare
    // against the expected sizes and (re)allocate uniformly if anything is
    // off — this also drives "mark everything dirty on first use" via the
    // fact that we populate a fresh row/col mask set below.
    const size_t rowObjectSize = static_cast<size_t>(height * objectStride);
    const size_t columnObjectSize = static_cast<size_t>(width * objectStride);
    const size_t rowMovementSize = static_cast<size_t>(height * movementStride);
    const size_t columnMovementSize = static_cast<size_t>(width * movementStride);
    const bool needsObjectLineAllMasks = session.game->needsObjectLineAllMasks;
    const bool needsMovementLineAllMasks = session.game->needsMovementLineAllMasks;
    bool sizeChanged = false;
    auto ensureSize = [&sizeChanged](MaskVector& v, size_t n) {
        if (v.size() != n) { v.assign(n, 0); sizeChanged = true; }
    };
    ensureSize(session.scratch.rowMasks, rowObjectSize);
    ensureSize(session.scratch.columnMasks, columnObjectSize);
    if (needsObjectLineAllMasks) {
        ensureSize(session.scratch.rowAllMasks, rowObjectSize);
        ensureSize(session.scratch.columnAllMasks, columnObjectSize);
    } else {
        session.scratch.rowAllMasks.clear();
        session.scratch.columnAllMasks.clear();
    }
    ensureSize(session.scratch.boardMask, static_cast<size_t>(objectStride));
    ensureSize(session.scratch.rowMovementMasks, rowMovementSize);
    ensureSize(session.scratch.columnMovementMasks, columnMovementSize);
    if (needsMovementLineAllMasks) {
        ensureSize(session.scratch.rowAllMovementMasks, rowMovementSize);
        ensureSize(session.scratch.columnAllMovementMasks, columnMovementSize);
    } else {
        session.scratch.rowAllMovementMasks.clear();
        session.scratch.columnAllMovementMasks.clear();
    }
    ensureSize(session.scratch.boardMovementMask, static_cast<size_t>(movementStride));
    if (session.scratch.dirtyObjectRows.size() != static_cast<size_t>(height)) {
        session.scratch.dirtyObjectRows.assign(static_cast<size_t>(height), 1);
        sizeChanged = true;
    }
    if (session.scratch.dirtyObjectColumns.size() != static_cast<size_t>(width)) {
        session.scratch.dirtyObjectColumns.assign(static_cast<size_t>(width), 1);
        sizeChanged = true;
    }
    if (session.scratch.dirtyMovementRows.size() != static_cast<size_t>(height)) {
        session.scratch.dirtyMovementRows.assign(static_cast<size_t>(height), 1);
        sizeChanged = true;
    }
    if (session.scratch.dirtyMovementColumns.size() != static_cast<size_t>(width)) {
        session.scratch.dirtyMovementColumns.assign(static_cast<size_t>(width), 1);
        sizeChanged = true;
    }
    if (sizeChanged) {
        std::fill(session.scratch.dirtyObjectRows.begin(), session.scratch.dirtyObjectRows.end(), 1);
        std::fill(session.scratch.dirtyObjectColumns.begin(), session.scratch.dirtyObjectColumns.end(), 1);
        std::fill(session.scratch.dirtyMovementRows.begin(), session.scratch.dirtyMovementRows.end(), 1);
        std::fill(session.scratch.dirtyMovementColumns.begin(), session.scratch.dirtyMovementColumns.end(), 1);
        session.scratch.dirtyObjectBoard = true;
        session.scratch.dirtyMovementBoard = true;
#if PS_INTERPRETER_OBJECT_CELL_INDEX
        session.scratch.objectCellIndexDirty = true;
#endif
        session.scratch.movementCellIndexDirty = true;
        session.scratch.anyMasksDirty = true;
    }

#if PS_INTERPRETER_OBJECT_CELL_INDEX
    if (session.scratch.objectCellIndexDirty
        || session.scratch.objectCellBitTileCount != width * height
        || session.scratch.objectCellBits.size() != static_cast<size_t>(session.game->objectCount) * objectCellWordCount(session)
        || session.scratch.objectCellCounts.size() != static_cast<size_t>(session.game->objectCount)) {
        rebuildObjectCellIndex(session);
    }
#endif

    if (!session.scratch.anyMasksDirty) {
        return;
    }
    addCounter(gRuntimeCounters.maskRebuildDirtyCalls);
    const bool objectMasksDirty = session.scratch.dirtyObjectBoard
        || std::any_of(session.scratch.dirtyObjectRows.begin(), session.scratch.dirtyObjectRows.end(), [](uint8_t value) { return value != 0; })
        || std::any_of(session.scratch.dirtyObjectColumns.begin(), session.scratch.dirtyObjectColumns.end(), [](uint8_t value) { return value != 0; });
    if (n4cObjectRefcountMasksEnabled(session) && objectMasksDirty) {
        if (!rebuildObjectMaskCountsAndMasksFromIndex(session, width, height)) {
            (void)rebuildObjectMaskCountsAndMasks(session, width, height);
        }
    }

    // ---- Object masks ---------------------------------------------------
    // Rebuild each dirty row: zero its slice, then OR every tile in that row.
    for (int32_t y = 0; y < height; ++y) {
        if (!session.scratch.dirtyObjectRows[static_cast<size_t>(y)]) continue;
        addCounter(gRuntimeCounters.maskRebuildRows);
        addCounter(gRuntimeCounters.maskRebuildObjectRows);
        addCounter(gRuntimeCounters.maskRebuildObjectRowCellsScanned, static_cast<uint64_t>(width));
        MaskWord* rowStart = session.scratch.rowMasks.data() + static_cast<size_t>(y * objectStride);
        std::fill(rowStart, rowStart + objectStride, 0);
        MaskWord* rowAllStart = needsObjectLineAllMasks
            ? session.scratch.rowAllMasks.data() + static_cast<size_t>(y * objectStride)
            : nullptr;
        if (rowAllStart != nullptr) {
            std::fill(rowAllStart, rowAllStart + objectStride, static_cast<MaskWord>(~MaskWordUnsigned{0}));
        }
        for (int32_t x = 0; x < width; ++x) {
            const int32_t tileIndex = x * height + y;
            const MaskWord* cell = getCellObjectsPtr(session, tileIndex);
            for (int32_t word = 0; word < objectStride; ++word) {
                rowStart[word] |= cell[word];
                if (rowAllStart != nullptr) {
                    rowAllStart[word] &= cell[word];
                }
            }
        }
        session.scratch.dirtyObjectRows[static_cast<size_t>(y)] = 0;
    }
    for (int32_t x = 0; x < width; ++x) {
        if (!session.scratch.dirtyObjectColumns[static_cast<size_t>(x)]) continue;
        addCounter(gRuntimeCounters.maskRebuildColumns);
        addCounter(gRuntimeCounters.maskRebuildObjectColumns);
        addCounter(gRuntimeCounters.maskRebuildObjectColumnCellsScanned, static_cast<uint64_t>(height));
        MaskWord* colStart = session.scratch.columnMasks.data() + static_cast<size_t>(x * objectStride);
        std::fill(colStart, colStart + objectStride, 0);
        MaskWord* columnAllStart = needsObjectLineAllMasks
            ? session.scratch.columnAllMasks.data() + static_cast<size_t>(x * objectStride)
            : nullptr;
        if (columnAllStart != nullptr) {
            std::fill(columnAllStart, columnAllStart + objectStride, static_cast<MaskWord>(~MaskWordUnsigned{0}));
        }
        for (int32_t y = 0; y < height; ++y) {
            const int32_t tileIndex = x * height + y;
            const MaskWord* cell = getCellObjectsPtr(session, tileIndex);
            for (int32_t word = 0; word < objectStride; ++word) {
                colStart[word] |= cell[word];
                if (columnAllStart != nullptr) {
                    columnAllStart[word] &= cell[word];
                }
            }
        }
        session.scratch.dirtyObjectColumns[static_cast<size_t>(x)] = 0;
    }
    if (session.scratch.dirtyObjectBoard) {
        // boardMask = OR over all rowMasks slices.
        std::fill(session.scratch.boardMask.begin(), session.scratch.boardMask.end(), 0);
        for (int32_t y = 0; y < height; ++y) {
            const MaskWord* rowStart = session.scratch.rowMasks.data() + static_cast<size_t>(y * objectStride);
            for (int32_t word = 0; word < objectStride; ++word) {
                session.scratch.boardMask[static_cast<size_t>(word)] |= rowStart[word];
            }
        }
        session.scratch.dirtyObjectBoard = false;
    }

    // ---- Movement masks -------------------------------------------------
    for (int32_t y = 0; y < height; ++y) {
        if (!session.scratch.dirtyMovementRows[static_cast<size_t>(y)]) continue;
        addCounter(gRuntimeCounters.maskRebuildRows);
        addCounter(gRuntimeCounters.maskRebuildMovementRows);
        addCounter(gRuntimeCounters.maskRebuildMovementRowCellsScanned, static_cast<uint64_t>(width));
        MaskWord* rowStart = session.scratch.rowMovementMasks.data() + static_cast<size_t>(y * movementStride);
        std::fill(rowStart, rowStart + movementStride, 0);
        MaskWord* rowAllStart = needsMovementLineAllMasks
            ? session.scratch.rowAllMovementMasks.data() + static_cast<size_t>(y * movementStride)
            : nullptr;
        if (rowAllStart != nullptr) {
            std::fill(rowAllStart, rowAllStart + movementStride, static_cast<MaskWord>(~MaskWordUnsigned{0}));
        }
        for (int32_t x = 0; x < width; ++x) {
            const size_t movementBase = static_cast<size_t>((x * height + y) * movementStride);
            const MaskWord* cell = session.scratch.liveMovements.data() + movementBase;
            for (int32_t word = 0; word < movementStride; ++word) {
                rowStart[word] |= cell[word];
                if (rowAllStart != nullptr) {
                    rowAllStart[word] &= cell[word];
                }
            }
        }
        session.scratch.dirtyMovementRows[static_cast<size_t>(y)] = 0;
    }
    for (int32_t x = 0; x < width; ++x) {
        if (!session.scratch.dirtyMovementColumns[static_cast<size_t>(x)]) continue;
        addCounter(gRuntimeCounters.maskRebuildColumns);
        addCounter(gRuntimeCounters.maskRebuildMovementColumns);
        addCounter(gRuntimeCounters.maskRebuildMovementColumnCellsScanned, static_cast<uint64_t>(height));
        MaskWord* colStart = session.scratch.columnMovementMasks.data() + static_cast<size_t>(x * movementStride);
        std::fill(colStart, colStart + movementStride, 0);
        MaskWord* columnAllStart = needsMovementLineAllMasks
            ? session.scratch.columnAllMovementMasks.data() + static_cast<size_t>(x * movementStride)
            : nullptr;
        if (columnAllStart != nullptr) {
            std::fill(columnAllStart, columnAllStart + movementStride, static_cast<MaskWord>(~MaskWordUnsigned{0}));
        }
        for (int32_t y = 0; y < height; ++y) {
            const size_t movementBase = static_cast<size_t>((x * height + y) * movementStride);
            const MaskWord* cell = session.scratch.liveMovements.data() + movementBase;
            for (int32_t word = 0; word < movementStride; ++word) {
                colStart[word] |= cell[word];
                if (columnAllStart != nullptr) {
                    columnAllStart[word] &= cell[word];
                }
            }
        }
        session.scratch.dirtyMovementColumns[static_cast<size_t>(x)] = 0;
    }
    if (session.scratch.dirtyMovementBoard) {
        std::fill(session.scratch.boardMovementMask.begin(), session.scratch.boardMovementMask.end(), 0);
        for (int32_t y = 0; y < height; ++y) {
            const MaskWord* rowStart = session.scratch.rowMovementMasks.data() + static_cast<size_t>(y * movementStride);
            for (int32_t word = 0; word < movementStride; ++word) {
                session.scratch.boardMovementMask[static_cast<size_t>(word)] |= rowStart[word];
            }
        }
        session.scratch.dirtyMovementBoard = false;
    }

    session.scratch.anyMasksDirty = false;
}

std::vector<uint8_t> buildSessionHashBytes(const FullState& session) {
    std::vector<uint8_t> bytes;
    auto append = [&bytes](const auto& value) {
        const auto* data = reinterpret_cast<const uint8_t*>(&value);
        bytes.insert(bytes.end(), data, data + sizeof(value));
    };

    append(session.meta.currentLevelIndex);
    append(session.meta.titleScreen);
    append(session.meta.textMode);
    append(session.meta.winning);
    append(session.meta.pendingAgain);
    append(session.meta.messageRestartPending);
    append(session.meta.messageWinPending);
    append(session.levelState.rng.i);
    append(session.levelState.rng.j);
    append(session.levelState.rng.valid);
    const auto* randomBytes = reinterpret_cast<const uint8_t*>(session.levelState.rng.s.data());
    bytes.insert(bytes.end(), randomBytes, randomBytes + session.levelState.rng.s.size() * sizeof(uint8_t));

    const auto& objects = session.levelState.board.objects;
    const auto* objectBytes = reinterpret_cast<const uint8_t*>(objects.data());
    bytes.insert(bytes.end(), objectBytes, objectBytes + objects.size() * sizeof(MaskWord));
    const auto& movements = session.scratch.liveMovements;
    const auto* movementBytes = reinterpret_cast<const uint8_t*>(movements.data());
    bytes.insert(bytes.end(), movementBytes, movementBytes + movements.size() * sizeof(MaskWord));
    bytes.insert(bytes.end(), session.meta.loadedLevelSeed.begin(), session.meta.loadedLevelSeed.end());
    return bytes;
}

void appendHashBytes(uint64_t& hash, const void* data, size_t size) {
    const auto* bytes = static_cast<const uint8_t*>(data);
    for (size_t index = 0; index < size; ++index) {
        hash ^= bytes[index];
        hash *= 1099511628211ull;
    }
}

template <typename T>
void appendHashValue(uint64_t& hash, const T& value) {
    appendHashBytes(hash, &value, sizeof(value));
}

uint64_t hashFullState64NoAlloc(const FullState& session, uint64_t seed) {
    uint64_t hash = seed;

    appendHashValue(hash, session.meta.currentLevelIndex);
    appendHashValue(hash, session.meta.titleScreen);
    appendHashValue(hash, session.meta.textMode);
    appendHashValue(hash, session.meta.winning);
    appendHashValue(hash, session.meta.pendingAgain);
    appendHashValue(hash, session.meta.messageRestartPending);
    appendHashValue(hash, session.meta.messageWinPending);
    appendHashValue(hash, session.levelState.rng.i);
    appendHashValue(hash, session.levelState.rng.j);
    appendHashValue(hash, session.levelState.rng.valid);
    appendHashBytes(hash, session.levelState.rng.s.data(), session.levelState.rng.s.size() * sizeof(uint8_t));

    const auto& objects = session.levelState.board.objects;
    appendHashBytes(hash, objects.data(), objects.size() * sizeof(MaskWord));
    const auto& movements = session.scratch.liveMovements;
    appendHashBytes(hash, movements.data(), movements.size() * sizeof(MaskWord));
    appendHashBytes(hash, session.meta.loadedLevelSeed.data(), session.meta.loadedLevelSeed.size());

    return hash;
}

ps_hash128 hashFullState128NoAlloc(const FullState& session) {
    ps_hash128 result{};
    result.lo = hashFullState64NoAlloc(session, 1469598103934665603ull);
    result.hi = hashFullState64NoAlloc(session, 7809847782465536322ull);
    return result;
}

uint64_t hashSession64NoAlloc(const FullState& session, uint64_t seed) {
    return hashFullState64NoAlloc(session, seed);
}

ps_hash128 hashSession128NoAlloc(const FullState& session) {
    return hashFullState128NoAlloc(session);
}

std::string escapeJson(std::string_view input) {
    std::string out;
    out.reserve(input.size() + 16);
    for (char ch : input) {
        switch (ch) {
            case '\\': out += "\\\\"; break;
            case '"': out += "\\\""; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default: out.push_back(ch); break;
        }
    }
    return out;
}

bool showContinueOptionOnTitleScreen(const MetaGameState& prepared) {
    return prepared.currentLevelIndex > 0 || prepared.currentLevelTarget.has_value();
}

void markAllMasksDirty(FullState& session) {
    std::fill(session.scratch.dirtyObjectRows.begin(), session.scratch.dirtyObjectRows.end(), 1);
    std::fill(session.scratch.dirtyObjectColumns.begin(), session.scratch.dirtyObjectColumns.end(), 1);
    std::fill(session.scratch.dirtyMovementRows.begin(), session.scratch.dirtyMovementRows.end(), 1);
    std::fill(session.scratch.dirtyMovementColumns.begin(), session.scratch.dirtyMovementColumns.end(), 1);
    clearObjectMaskCountCaches(session.scratch);
    session.scratch.dirtyObjectBoard = true;
    session.scratch.dirtyMovementBoard = true;
    session.scratch.objectCellIndexDirty = true;
    session.scratch.movementCellIndexDirty = true;
    session.scratch.anyMasksDirty = true;
}

// Variant for callers that bulk-zero liveMovements without going through
// setCellMovements. Row/col/board movement masks retain stale OR'd bits
// until the next rebuild; mark them all dirty so the next rebuildMasks()
// recomputes from the current (zeroed or just-seeded) movement state.
void markAllMovementMasksDirty(FullState& session) {
    std::fill(session.scratch.dirtyMovementRows.begin(), session.scratch.dirtyMovementRows.end(), 1);
    std::fill(session.scratch.dirtyMovementColumns.begin(), session.scratch.dirtyMovementColumns.end(), 1);
    session.scratch.dirtyMovementBoard = true;
    session.scratch.movementCellIndexDirty = true;
    session.scratch.anyMasksDirty = true;
}

void restoreSnapshot(FullState& session, const UndoSnapshot& snapshot, bool restoreRandomState) {
    std::vector<UndoSnapshot> undoStack = std::move(session.meta.undoStack);
    session.meta = snapshot.meta;
    session.meta.undoStack = std::move(undoStack);
    if (restoreRandomState) {
        session.levelState.rng = snapshot.levelState.rng;
    }
    // Turn-start snapshots carry no movements: restore the board incrementally
    // (only the cells that differ, masks kept exact) instead of replacing it and
    // rebuilding every mask. Most restores undo a turn that changed little or
    // nothing. Falls back to the full rebuild when the caches aren't warm.
    if (snapshot.liveMovements.empty()
        && snapshot.rigidGroupIndexMasks.empty()
        && snapshot.rigidMovementAppliedMasks.empty()
        && retargetSessionBoard(session, snapshot.levelState.board.objects)) {
        session.scratch.rigidGroupIndexMasks.assign(session.scratch.liveMovements.size(), 0);
        session.scratch.rigidMovementAppliedMasks.assign(session.scratch.liveMovements.size(), 0);
        session.meta.pendingAgain = false;
        return;
    }
    session.levelState.board = snapshot.levelState.board;
    if (snapshot.liveMovements.empty()) {
        session.scratch.liveMovements.assign(static_cast<size_t>(currentLevelWidth(session) * currentLevelHeight(session) * session.game->strideMovement), 0);
        session.scratch.liveMovementsClean = true;
    } else {
        session.scratch.liveMovements = snapshot.liveMovements;
        session.scratch.liveMovementsClean = std::none_of(
            session.scratch.liveMovements.begin(),
            session.scratch.liveMovements.end(),
            [](MaskWord value) { return value != 0; }
        );
    }
    if (snapshot.rigidGroupIndexMasks.empty()) {
        session.scratch.rigidGroupIndexMasks.assign(session.scratch.liveMovements.size(), 0);
    } else {
        session.scratch.rigidGroupIndexMasks = snapshot.rigidGroupIndexMasks;
    }
    if (snapshot.rigidMovementAppliedMasks.empty()) {
        session.scratch.rigidMovementAppliedMasks.assign(session.scratch.liveMovements.size(), 0);
    } else {
        session.scratch.rigidMovementAppliedMasks = snapshot.rigidMovementAppliedMasks;
    }
    session.meta.pendingAgain = false;
    markAllMasksDirty(session);
    rebuildMasks(session);
}

PersistentLevelState makeLevelStateSnapshot(const FullState& session) {
    return session.levelState;
}

bool levelBoardMatchesSnapshot(const FullState& session, const UndoSnapshot& snapshot) {
    if (snapshot.meta.levelDimensions.width != currentLevelWidth(session)
        || snapshot.meta.levelDimensions.height != currentLevelHeight(session)) {
        return false;
    }
    return session.levelState.board.objects == snapshot.levelState.board.objects;
}

UndoSnapshot makeUndoSnapshot(const FullState& session) {
#if PS_INTERPRETER_TUNING
    MetaGameState meta;
    meta.assignWithoutUndoHistory(session.meta);
#else
    MetaGameState meta = session.meta;
    meta.undoStack.clear();
#endif
    return UndoSnapshot{
        std::move(meta),
        makeLevelStateSnapshot(session),
        {},
        {},
        {}
    };
}

// makeUndoSnapshot(session) into an existing snapshot, reusing its storage.
void assignUndoSnapshot(UndoSnapshot& out, const FullState& session) {
#if PS_INTERPRETER_TUNING
    out.meta.assignWithoutUndoHistory(session.meta);
#else
    out.meta = session.meta;
    out.meta.undoStack.clear();
#endif
    out.levelState = session.levelState;
    out.liveMovements.clear();
    out.rigidGroupIndexMasks.clear();
    out.rigidMovementAppliedMasks.clear();
}

void pushUndoSnapshot(FullState& session) {
    session.meta.undoStack.push_back(makeUndoSnapshot(session));
}

void restoreRestartTarget(FullState& session) {
    session.meta.messageRestartPending = false;
    session.meta.messageWinPending = false;
    if (!session.meta.restart.objects.empty()) {
        setPersistentBoardObjectsFromCellMajor(session, session.meta.restart.objects);
        session.meta.oldFlickscreenDat = session.meta.restart.oldFlickscreenDat;
    } else {
        setPersistentBoardObjectsFromCellMajor(session, session.meta.level.objects);
    }
    session.scratch.liveMovements.assign(static_cast<size_t>(currentLevelWidth(session) * currentLevelHeight(session) * session.game->strideMovement), 0);
    session.scratch.liveMovementsClean = true;
    session.scratch.rigidGroupIndexMasks.assign(session.scratch.liveMovements.size(), 0);
    session.scratch.rigidMovementAppliedMasks.assign(session.scratch.liveMovements.size(), 0);
    session.meta.pendingAgain = false;
    markAllMasksDirty(session);
    rebuildMasks(session);
}

// Raw-pointer variant used after WinCondition mask migration: filter lives
// in Game::maskArena with width wordCount.
bool matchesFilter(const MaskWord* filter, uint32_t filterCount,
                   bool aggregate,
                   const MaskWord* cell, uint32_t cellCount) {
    return aggregate
        ? bitsSetInArray(filter, filterCount, cell, cellCount)
        : anyBitsInCommon(filter, filterCount, cell, cellCount);
}

bool evaluateWinConditions(const FullState& session) {
    if (session.game->winConditions.empty()) {
        return false;
    }

    const Game& game = *session.game;
    const uint32_t wordCount = game.wordCount;
    const int32_t tileCount = currentLevelWidth(session) * currentLevelHeight(session);
    for (const auto& condition : game.winConditions) {
        const MaskWord* filter1 = maskPtr(game, condition.filter1);
        const MaskWord* filter2 = maskPtr(game, condition.filter2);
        bool rulePassed = true;
        switch (condition.quantifier) {
            case -1: {
                for (int32_t tileIndex = 0; tileIndex < tileCount; ++tileIndex) {
                    const MaskWord* cell = getCellObjectsPtr(session, tileIndex);
                    if (matchesFilter(filter1, wordCount, condition.aggr1, cell, wordCount)
                        && matchesFilter(filter2, wordCount, condition.aggr2, cell, wordCount)) {
                        rulePassed = false;
                        break;
                    }
                }
                break;
            }
            case 0: {
                bool passedTest = false;
                for (int32_t tileIndex = 0; tileIndex < tileCount; ++tileIndex) {
                    const MaskWord* cell = getCellObjectsPtr(session, tileIndex);
                    if (matchesFilter(filter1, wordCount, condition.aggr1, cell, wordCount)
                        && matchesFilter(filter2, wordCount, condition.aggr2, cell, wordCount)) {
                        passedTest = true;
                        break;
                    }
                }
                rulePassed = passedTest;
                break;
            }
            case 1: {
                for (int32_t tileIndex = 0; tileIndex < tileCount; ++tileIndex) {
                    const MaskWord* cell = getCellObjectsPtr(session, tileIndex);
                    if (matchesFilter(filter1, wordCount, condition.aggr1, cell, wordCount)
                        && !matchesFilter(filter2, wordCount, condition.aggr2, cell, wordCount)) {
                        rulePassed = false;
                        break;
                    }
                }
                break;
            }
            default:
                rulePassed = false;
                break;
        }
        if (!rulePassed) {
            return false;
        }
    }

    return true;
}

bool advanceToNextLevel(FullState& session) {
    if (session.game->levels.empty()) {
        return false;
    }

    if (session.meta.currentLevelIndex < static_cast<int32_t>(session.game->levels.size()) - 1) {
        session.meta.currentLevelIndex += 1;
        session.meta.currentLevelTarget.reset();
        session.meta.restart.isCheckpoint = false;
        session.meta.messageRestartPending = false;
        session.meta.messageWinPending = false;
        session.meta.titleScreen = false;
        session.meta.level = session.game->levels[static_cast<size_t>(session.meta.currentLevelIndex)];
        session.meta.textMode = session.meta.level.isMessage;
        if (!session.meta.textMode) {
            session.meta.levelDimensions = LevelDimensions{session.meta.level.width, session.meta.level.height};
            session.meta.titleMode = 0;
            session.meta.titleSelection = showContinueOptionOnTitleScreen(session.meta) ? 1 : 0;
        }
        session.meta.titleSelected = false;
        session.meta.messageSelected = false;
        session.meta.messageText.clear();
        session.meta.winning = false;
        if (session.meta.textMode) {
            session.scratch.liveMovements.assign(static_cast<size_t>(currentLevelWidth(session) * currentLevelHeight(session) * session.game->strideMovement), 0);
            session.scratch.liveMovementsClean = true;
            session.scratch.rigidGroupIndexMasks.assign(session.scratch.liveMovements.size(), 0);
            session.scratch.rigidMovementAppliedMasks.assign(session.scratch.liveMovements.size(), 0);
            session.meta.pendingAgain = false;
            markAllMovementMasksDirty(session);
            rebuildMasks(session);
            session.meta.undoStack.clear();
            return true;
        }
        session.meta.restart.objects = session.meta.level.objects;
        session.meta.restart.oldFlickscreenDat = session.meta.oldFlickscreenDat;
        restoreRestartTarget(session);
        ::puzzlescript::runRulesOnLevelStart(session);
        session.meta.undoStack.clear();
        return true;
    }

    session.meta.currentLevelIndex = 0;
    session.meta.currentLevelTarget.reset();
    session.meta.restart.isCheckpoint = false;
    session.meta.messageRestartPending = false;
    session.meta.messageWinPending = false;
    session.meta.titleScreen = true;
    session.meta.textMode = true;
    session.meta.titleMode = showContinueOptionOnTitleScreen(session.meta) ? 1 : 0;
    session.meta.titleSelection = showContinueOptionOnTitleScreen(session.meta) ? 1 : 0;
    session.meta.titleSelected = false;
    session.meta.messageSelected = false;
    session.meta.messageText.clear();
    session.meta.winning = false;
    session.scratch.liveMovements.assign(static_cast<size_t>(currentLevelWidth(session) * currentLevelHeight(session) * session.game->strideMovement), 0);
    session.scratch.liveMovementsClean = true;
    session.scratch.rigidGroupIndexMasks.assign(session.scratch.liveMovements.size(), 0);
    session.scratch.rigidMovementAppliedMasks.assign(session.scratch.liveMovements.size(), 0);
    session.meta.pendingAgain = false;
    markAllMovementMasksDirty(session);
    rebuildMasks(session);
    session.meta.undoStack.clear();
    return true;
}

void resetToPrepared(FullState& session) {
    if (session.meta.levelDimensions.width == 0 && session.meta.levelDimensions.height == 0
        && session.meta.level.width > 0 && session.meta.level.height > 0) {
        session.meta.levelDimensions = LevelDimensions{session.meta.level.width, session.meta.level.height};
    }
    setPersistentBoardObjectsFromCellMajor(session, session.meta.level.objects);
    session.scratch.liveMovements.assign(static_cast<size_t>(currentLevelWidth(session) * currentLevelHeight(session) * session.game->strideMovement), 0);
    session.scratch.liveMovementsClean = true;
    session.scratch.rigidGroupIndexMasks.assign(session.scratch.liveMovements.size(), 0);
    session.scratch.rigidMovementAppliedMasks.assign(session.scratch.liveMovements.size(), 0);
    session.meta.undoStack.clear();
    session.meta.pendingAgain = false;
    markAllMasksDirty(session);
    if (session.meta.hasRandomState
        && session.meta.randomStateS.size() == session.levelState.rng.s.size()) {
        session.levelState.rng.valid = session.meta.randomStateValid;
        session.levelState.rng.i = session.meta.randomStateI;
        session.levelState.rng.j = session.meta.randomStateJ;
        std::copy(
            session.meta.randomStateS.begin(),
            session.meta.randomStateS.end(),
            session.levelState.rng.s.begin()
        );
    } else {
        seedRandomState(session.levelState.rng, session.meta.loadedLevelSeed);
    }
    rebuildMasks(session);
}

} // namespace

bool inputSpecializationEnabled() {
    return inputSpecializationEnabledInternal();
}

uint8_t inputSpecializationMaskForDirectionMask(int32_t directionMask) {
    return inputSpecializationMaskForDirectionMaskInternal(directionMask);
}

void transposeCellMajorToObjectMajor(
    const Game& game,
    int32_t width,
    int32_t height,
    const MaskVector& interpreterObjects,
    std::vector<MaskWordUnsigned>& objectCellBits,
    std::vector<uint32_t>* objectCellCounts
) {
    const int32_t tileCount = (width > 0 && height > 0) ? width * height : 0;
    const size_t cellWordCount = static_cast<size_t>((tileCount + static_cast<int32_t>(kMaskWordBits) - 1) / static_cast<int32_t>(kMaskWordBits));
    const int32_t objectCount = game.objectCount;
    objectCellBits.assign(static_cast<size_t>(std::max(objectCount, int32_t{0})) * cellWordCount, 0);
    if (objectCellCounts != nullptr) {
        objectCellCounts->assign(static_cast<size_t>(std::max(objectCount, int32_t{0})), 0);
    }
    if (objectCount <= 0 || tileCount <= 0 || cellWordCount == 0 || game.strideObject <= 0) {
        return;
    }

    const int32_t stride = game.strideObject;
    MaskWordUnsigned rows[kMaskWordBits]{};
    // Each iteration covers one tile-bit word by one object-bit word. The dense
    // path transposes that square block; the sparse path only visits set bits.
    for (size_t cellWord = 0; cellWord < cellWordCount; ++cellWord) {
        const size_t tileStart = cellWord * kMaskWordBits;
        const uint32_t rowCount = static_cast<uint32_t>(std::min<size_t>(
            kMaskWordBits,
            static_cast<size_t>(tileCount) - tileStart
        ));
        const MaskWordUnsigned validTileMask = lowMaskWordBits(rowCount);
        for (int32_t objectWord = 0; objectWord < stride; ++objectWord) {
            const uint32_t validObjectBitCount = validObjectBitsInWord(objectCount, objectWord);
            if (validObjectBitCount == 0) {
                continue;
            }

            const MaskWordUnsigned validObjectMask = lowMaskWordBits(validObjectBitCount);
            uint32_t blockPopcount = 0;
            for (uint32_t row = 0; row < kMaskWordBits; ++row) {
                MaskWordUnsigned bits = 0;
                if (row < rowCount) {
                    const size_t sourceIndex = (tileStart + row) * static_cast<size_t>(stride)
                        + static_cast<size_t>(objectWord);
                    if (sourceIndex < interpreterObjects.size()) {
                        bits = static_cast<MaskWordUnsigned>(interpreterObjects[sourceIndex]) & validObjectMask;
                    }
                }
                rows[row] = bits;
                blockPopcount += static_cast<uint32_t>(maskWordPopcount(bits));
            }
            if (blockPopcount == 0) {
                continue;
            }

            const uint32_t denseThreshold = static_cast<uint32_t>(std::min<size_t>(
                static_cast<size_t>(rowCount) * validObjectBitCount,
                static_cast<size_t>(kObjectCellDenseThreshold)
            ));
            if (rowCount >= kObjectCellDenseMinRows
                && validObjectBitCount >= kObjectCellDenseMinObjectBits
                && blockPopcount >= denseThreshold) {
                denseTranspose(
                    rows,
                    validObjectBitCount,
                    validTileMask,
                    objectWord,
                    cellWord,
                    cellWordCount,
                    objectCellBits,
                    objectCellCounts
                );
            } else {
                sparseTranspose(
                    rows,
                    rowCount,
                    objectWord,
                    cellWord,
                    cellWordCount,
                    objectCellBits,
                    objectCellCounts
                );
            }
        }
    }
}

void setPersistentBoardObjectsFromCellMajor(FullState& session, const MaskVector& objects) {
    session.scratch.interpretedAgain.reset();
    session.scratch.compactAgain.reset();
    session.levelState.board.objects = objects;
}

void setTurnInterrupt(TurnInterruptCheck check, void* context) {
    tlTurnInterruptCheck = check;
    tlTurnInterruptContext = context;
}

bool retargetSessionBoard(FullState& session, const MaskVector& objects) {
    session.scratch.interpretedAgain.reset();
    session.scratch.compactAgain.reset();
    if (session.game == nullptr) return false;
    const int32_t stride = session.game->strideObject;
    const int32_t width = currentLevelWidth(session);
    const int32_t height = currentLevelHeight(session);
    const int32_t tileCount = width * height;
    const size_t objectWords = static_cast<size_t>(tileCount) * static_cast<size_t>(stride);
    auto& scratch = session.scratch;
    if (tileCount <= 0
        || objects.size() != objectWords
        || session.levelState.board.objects.size() != objectWords
        || scratch.rowMasks.size() != static_cast<size_t>(height * stride)
        || scratch.columnMasks.size() != static_cast<size_t>(width * stride)
        || scratch.boardMask.size() != static_cast<size_t>(stride)
        || scratch.dirtyObjectRows.size() != static_cast<size_t>(height)
        || scratch.dirtyObjectColumns.size() != static_cast<size_t>(width)
        || scratch.dirtyMovementRows.size() != static_cast<size_t>(height)
        || scratch.dirtyMovementColumns.size() != static_cast<size_t>(width)
        || scratch.liveMovements.size() != static_cast<size_t>(tileCount * session.game->strideMovement)) {
        return false;
    }
#if PS_INTERPRETER_OBJECT_CELL_INDEX
    if (scratch.objectCellIndexDirty
        || scratch.objectCellBitTileCount != tileCount
        || scratch.objectCellBits.size() != static_cast<size_t>(session.game->objectCount) * objectCellWordCount(session)
        || scratch.objectCellCounts.size() != static_cast<size_t>(session.game->objectCount)) {
        return false;
    }
#endif
    const MaskWord* target = objects.data();
    const MaskWord* current = session.levelState.board.objects.data();
    for (int32_t tile = 0; tile < tileCount; ++tile) {
        const size_t base = static_cast<size_t>(tile) * static_cast<size_t>(stride);
        bool differs = false;
        for (int32_t word = 0; word < stride; ++word) {
            if (current[base + static_cast<size_t>(word)] != target[base + static_cast<size_t>(word)]) { differs = true; break; }
        }
        if (differs) {
            setCellObjectsFromWords(session, tile, target + base);
            current = session.levelState.board.objects.data();
        }
    }
    clearMovementState(session);
    return true;
}

void clearPersistentBoardObjects(FullState& session) {
    session.levelState.board.objects.clear();
}

const MaskWord* compiledRuleMaskPtr(const Game& game, MaskOffset offset) {
    return maskPtr(game, offset);
}

const MaskWord* compiledRuleCellObjects(const FullState& session, int32_t tileIndex) {
    return getCellObjectsPtr(session, tileIndex);
}

const MaskWord* compiledRuleCellMovements(const FullState& session, int32_t tileIndex) {
    return getCellMovementsPtr(session, tileIndex);
}

bool compiledRuleBitsSet(const MaskWord* required, size_t requiredCount, const MaskWord* actual, size_t actualCount) {
    return bitsSetInArray(required, requiredCount, actual, actualCount);
}

bool compiledRuleAnyBits(const MaskWord* lhs, size_t lhsCount, const MaskWord* rhs, size_t rhsCount) {
    return anyBitsInCommon(lhs, lhsCount, rhs, rhsCount);
}

void compiledRuleSetCellObjectsFromWords(
    FullState& session,
    int32_t tileIndex,
    const MaskWord* objects,
    const MaskWord* created,
    const MaskWord* destroyed
) {
    setCellObjectsFromWords(session, tileIndex, objects);
    if (created != nullptr && !session.scratch.pendingCreateMask.empty()) {
        accumulateMaskWords(session.scratch.pendingCreateMask, created, session.scratch.pendingCreateMask.size());
    }
    if (destroyed != nullptr && !session.scratch.pendingDestroyMask.empty()) {
        accumulateMaskWords(session.scratch.pendingDestroyMask, destroyed, session.scratch.pendingDestroyMask.size());
    }
}

void compiledRuleSetCellObjectsSparseFromWords(
    FullState& session, int32_t tileIndex, const MaskWord* objects,
    const MaskWord* created, const MaskWord* destroyed,
    const uint32_t* words, size_t wordCount
) {
    setCellObjectsFromWordsImpl<true>(session, tileIndex, objects, words, wordCount);
    for (size_t slot = 0; slot < wordCount; ++slot) {
        const uint32_t word = words[slot];
        if (!session.scratch.pendingCreateMask.empty()) session.scratch.pendingCreateMask[word] |= created[word];
        if (!session.scratch.pendingDestroyMask.empty()) session.scratch.pendingDestroyMask[word] |= destroyed[word];
    }
}

void compiledRuleSetCellMovementsSparseFromWords(
    FullState& session, int32_t tileIndex, const MaskWord* movements,
    const uint32_t* words, size_t wordCount
) {
    setCellMovementsFromWordsImpl<true>(session, tileIndex, movements, words, wordCount);
}

void compiledRuleSetCellMovementsFromWords(FullState& session, int32_t tileIndex, const MaskWord* movements) {
    setCellMovementsFromWords(session, tileIndex, movements);
}

void compiledRuleSetCellObjectsWord1(
    FullState& session,
    int32_t tileIndex,
    MaskWord objects,
    MaskWord created,
    MaskWord destroyed
) {
    const int32_t stride = session.game->strideObject;
    std::vector<MaskWord> cell(static_cast<size_t>(stride));
    const MaskWord* src = getCellObjectsPtr(session, tileIndex);
    for (int32_t word = 0; word < stride; ++word) {
        cell[static_cast<size_t>(word)] = src[word];
    }
    cell[0] = objects;
    setCellObjectsFromWords(session, tileIndex, cell.data());
    if (!session.scratch.pendingCreateMask.empty()) {
        session.scratch.pendingCreateMask[0] |= created;
    }
    if (!session.scratch.pendingDestroyMask.empty()) {
        session.scratch.pendingDestroyMask[0] |= destroyed;
    }
}

void compiledRuleSetCellMovementsWord1(FullState& session, int32_t tileIndex, MaskWord movements) {
    const int32_t stride = session.game->strideMovement;
    const size_t base = static_cast<size_t>(tileIndex * stride);
    const int32_t columnIndex = tileIndex / currentLevelHeight(session);
    const int32_t rowIndex = tileIndex % currentLevelHeight(session);
    const MaskWord oldValue = session.scratch.liveMovements[base];
    if (oldValue != movements) {
        updateMovementCellIndexForWordChange(session, tileIndex, 0, oldValue, movements);
    }

    session.scratch.liveMovements[base] = movements;
    session.scratch.columnMovementMasks[static_cast<size_t>(columnIndex * stride)] |= movements;
    session.scratch.rowMovementMasks[static_cast<size_t>(rowIndex * stride)] |= movements;
    session.scratch.boardMovementMask[0] |= movements;

    if ((oldValue & ~movements) != 0) {
        if (static_cast<size_t>(rowIndex) < session.scratch.dirtyMovementRows.size())
            session.scratch.dirtyMovementRows[static_cast<size_t>(rowIndex)] = 1;
        if (static_cast<size_t>(columnIndex) < session.scratch.dirtyMovementColumns.size())
            session.scratch.dirtyMovementColumns[static_cast<size_t>(columnIndex)] = 1;
        session.scratch.dirtyMovementBoard = true;
        session.scratch.anyMasksDirty = true;
    }
}

void compiledRuleRebuildMasks(FullState& session) {
    rebuildMasks(session);
}

void compiledRuleQueueCommands(const Rule& rule, CommandState& commands) {
    queueRuleCommands(rule, commands);
}

bool compiledRulePrepareCommandQueue(CommandState& commands, bool currentRuleCancel, bool currentRuleRestart) {
    const bool preexistingCancel = commandQueueContains(commands, "cancel");
    const bool preexistingRestart = commandQueueContains(commands, "restart");
    if (preexistingCancel) {
        return false;
    }
    if (preexistingRestart && !currentRuleCancel) {
        return false;
    }
    if (currentRuleCancel || currentRuleRestart) {
        clearCommandQueue(commands);
    }
    return true;
}

void compiledRuleQueueKnownCommand(
    CommandState& commands,
    CompiledRuleCommandKind kind,
    std::string_view name,
    std::string_view argument
) {
    switch (kind) {
        case CompiledRuleCommandKind::Again:
            appendCommandIfMissing(commands, "again");
            break;
        case CompiledRuleCommandKind::Cancel:
            appendCommandIfMissing(commands, "cancel");
            break;
        case CompiledRuleCommandKind::Checkpoint:
            appendCommandIfMissing(commands, "checkpoint");
            break;
        case CompiledRuleCommandKind::Message:
            appendCommandIfMissing(commands, "message");
            commands.messageText = std::string(argument);
            break;
        case CompiledRuleCommandKind::Restart:
            appendCommandIfMissing(commands, "restart");
            break;
        case CompiledRuleCommandKind::Win:
            appendCommandIfMissing(commands, "win");
            break;
        case CompiledRuleCommandKind::Output:
            appendCommandIfMissing(commands, name);
            break;
    }
}

void compiledRuleCollectRowMatches(
    FullState& session,
    const Rule& rule,
    size_t rowIndex,
    std::vector<CompiledRuleRowMatch>& outMatches
) {
    outMatches.clear();
    if (rowIndex >= rule.patterns.size()
        || rowIndex >= rule.ellipsisCount.size()
        || rule.patterns[rowIndex].empty()) {
        return;
    }

    const Game& game = *session.game;
    const auto& row = rule.patterns[rowIndex];
    const int32_t ellipsisCount = rule.ellipsisCount[rowIndex];
    const MaskOffset rowObjectOffset = rowIndex < rule.cellRowMasksCount
        ? game.cellRowMaskOffsets[rule.cellRowMasksFirst + rowIndex]
        : rule.ruleMask;
    const MaskWord* rowObjectMask = maskPtr(game, rowObjectOffset);
    const MaskOffset rowMovementOffset = rowIndex < rule.cellRowMasksMovementsCount
        ? game.cellRowMaskMovementsOffsets[rule.cellRowMasksMovementsFirst + rowIndex]
        : kNullMaskOffset;
    const MaskWord* rowMovementMask = maskPtr(game, rowMovementOffset);
    const uint32_t rowMovementMaskWords = rowMovementMask != nullptr ? game.movementWordCount : 0;
    const RowMaskPreconditions preconditions = rowMaskPreconditionsForRuleRow(
        game,
        rule,
        rowIndex,
        rowObjectMask,
        game.wordCount,
        rowMovementMask,
        rowMovementMaskWords);

    if (ellipsisCount == 0) {
        std::vector<int32_t> starts = collectRowMatches(
            session,
            row,
            rule.direction,
            preconditions
        );
        outMatches.reserve(starts.size());
        for (const int32_t start : starts) {
            outMatches.push_back(CompiledRuleRowMatch{start});
        }
        return;
    }

    outMatches = collectEllipsisRowMatches(
        session,
        row,
        rule.direction,
        preconditions
    );
}

bool compiledRuleRowMatchStillMatches(
    const FullState& session,
    const Rule& rule,
    size_t rowIndex,
    const CompiledRuleRowMatch& match
) {
    if (rowIndex >= rule.patterns.size()) {
        return false;
    }
    const int32_t ellipsisCount = rowIndex < rule.ellipsisCount.size()
        ? rule.ellipsisCount[rowIndex]
        : 0;
    const auto [dx, dy] = directionMaskToDelta(rule.direction);
    const int32_t delta = dx * currentLevelHeight(session) + dy;
    return delta != 0 && rowMatchStillMatches(session, rule.patterns[rowIndex], ellipsisCount, match, delta);
}

bool compiledRuleApplyRowMatch(
    FullState& session,
    const Rule& rule,
    size_t rowIndex,
    const CompiledRuleRowMatch& match
) {
    if (rowIndex >= rule.patterns.size()) {
        return false;
    }
    const int32_t ellipsisCount = rowIndex < rule.ellipsisCount.size()
        ? rule.ellipsisCount[rowIndex]
        : 0;
    const auto [dx, dy] = directionMaskToDelta(rule.direction);
    const int32_t delta = dx * currentLevelHeight(session) + dy;
    return delta != 0 && applyRowMatchAt(session, rule, rule.patterns[rowIndex], ellipsisCount, match, delta);
}

bool compiledRuleApplyRandomGroup(FullState& session, const std::vector<Rule>& group, CommandState& commands) {
    const bool changed = applyRandomRuleGroup(session, group, commands);
    if (changed) {
        rebuildMasks(session);
    }
    return changed;
}

void runRulesOnLevelStart(FullState& session);
void runRulesOnLevelStart(FullState& session, RuntimeStepOptions options);
bool wouldAgainChange(FullState& session, bool* outWouldModify, ExecuteTurnOptions options);
void settlePendingAgain(FullState& session);

std::unique_ptr<Error> loadGameFromJson(std::string_view jsonText, LoadedGame& outGame) {
    try {
        json::Value root = json::parse(jsonText);
        const auto& rootObject = root.asObject();
        std::optional<uint64_t> sourceHash;
        if (const auto it = rootObject.find("source_hash"); it != rootObject.end()) {
            if (it->second.isString()) {
                sourceHash = static_cast<uint64_t>(std::stoull(it->second.asString()));
            } else if (it->second.isInteger()) {
                sourceHash = static_cast<uint64_t>(it->second.asInteger());
            }
        }
        const auto& gameValue = requireField(rootObject, "game");
        const auto& gameObject = gameValue.asObject();

        auto game = std::make_shared<Game>();
        ScopedMaskInterner maskInterner(*game);
        game->schemaVersion = toInt(requireField(rootObject, "schema_version"));

        const auto& strides = requireField(gameObject, "strides").asObject();
        game->strideObject = toInt(requireField(strides, "object"));
        game->strideMovement = toInt(requireField(strides, "movement"));
        game->wordCount = static_cast<uint32_t>(game->strideObject);
        game->movementWordCount = static_cast<uint32_t>(game->strideMovement);
        game->maskArena.reserve(1024);
        game->layerCount = toInt(requireField(strides, "layers"));
        game->objectCount = toInt(requireField(gameObject, "object_count"));

        const auto& colors = requireField(gameObject, "colors").asObject();
        game->foregroundColor = toString(requireField(colors, "foreground"));
        game->backgroundColor = toString(requireField(colors, "background"));

        const auto& background = requireField(gameObject, "background").asObject();
        game->backgroundId = toInt(requireField(background, "id"));
        game->backgroundLayer = toInt(requireField(background, "layer"));

        if (const auto metadataPairs = gameObject.find("metadata_pairs"); metadataPairs != gameObject.end()) {
            game->metadata.pairs = parseStringVector(metadataPairs->second);
        }
        if (const auto metadataMap = gameObject.find("metadata_map"); metadataMap != gameObject.end()) {
            game->metadata.values = parseStringMap(metadataMap->second);
        }
        if (const auto metadataLines = gameObject.find("metadata_lines"); metadataLines != gameObject.end()) {
            game->metadata.lines = parseIntMap(metadataLines->second);
        }

        game->idDict = parseStringVector(requireField(gameObject, "id_dict"));
        if (const auto glyphOrder = gameObject.find("glyph_order"); glyphOrder != gameObject.end()) {
            game->glyphOrder = parseStringVector(glyphOrder->second);
        }
        if (const auto glyphDict = gameObject.find("glyph_dict"); glyphDict != gameObject.end()) {
            game->glyphMaskTable = parseNamedMaskTable(*game, glyphDict->second);
        }
        game->objectsById.resize(static_cast<size_t>(game->objectCount));
        const auto& objectsArray = requireField(gameObject, "objects").asArray();
        for (size_t objectIndex = 0; objectIndex < objectsArray.size(); ++objectIndex) {
            try {
                const auto& object = objectsArray[objectIndex].asObject();
                ObjectDef entry;
                entry.name = toString(requireField(object, "name"));
                entry.id = toInt(requireField(object, "id"));
                entry.layer = toInt(requireField(object, "layer"));
                entry.colors = parseStringVector(requireField(object, "colors"));
                entry.sprite = parseSprite(requireField(object, "spritematrix"));
                if (entry.id >= 0 && static_cast<size_t>(entry.id) < game->objectsById.size()) {
                    game->objectsById[static_cast<size_t>(entry.id)] = std::move(entry);
                }
            } catch (const std::exception& error) {
                throw json::ParseError("Failed parsing object[" + std::to_string(objectIndex) + "]: " + error.what());
            }
        }

        if (const auto collisionLayers = gameObject.find("collision_layers"); collisionLayers != gameObject.end()) {
            for (const auto& layerValue : collisionLayers->second.asArray()) {
                game->collisionLayers.push_back(parseStringVector(layerValue));
            }
        }
        if (const auto layerMasks = gameObject.find("layer_masks"); layerMasks != gameObject.end()) {
            for (const auto& maskValue : layerMasks->second.asArray()) {
                game->layerMaskOffsets.push_back(storeMaskWords(*game, parseMaskVector(maskValue)));
            }
        }
        if (const auto objectMasks = gameObject.find("object_masks"); objectMasks != gameObject.end()) {
            game->objectMaskTable = parseNamedMaskTable(*game, objectMasks->second);
        }
        if (const auto synonymMasks = gameObject.find("synonym_masks"); synonymMasks != gameObject.end()) {
            game->synonymMaskTable = parseNamedMaskTable(*game, synonymMasks->second);
        }
        if (const auto aggregateMasks = gameObject.find("aggregate_masks"); aggregateMasks != gameObject.end()) {
            game->aggregateMaskTable = parseNamedMaskTable(*game, aggregateMasks->second);
        }
        if (const auto propertyMasks = gameObject.find("property_masks"); propertyMasks != gameObject.end()) {
            game->propertyMaskTable = parseNamedMaskTable(*game, propertyMasks->second);
        }
        if (const auto playerMask = gameObject.find("player_mask"); playerMask != gameObject.end()) {
            if (playerMask->second.isObject()) {
                const auto& playerMaskObject = playerMask->second.asObject();
                if (const auto aggregate = playerMaskObject.find("aggregate"); aggregate != playerMaskObject.end()) {
                    game->playerMaskAggregate = toBool(aggregate->second);
                }
                if (const auto mask = playerMaskObject.find("mask"); mask != playerMaskObject.end()) {
                    game->playerMask = storeMaskWords(*game, parseMaskVector(mask->second));
                }
            } else {
                game->playerMask = storeMaskWords(*game, parseMaskVector(playerMask->second));
            }
        }
        if (const auto extras = gameObject.find("static_analysis_extras");
            extras != gameObject.end() && extras->second.isObject()) {
            const auto& extrasObject = extras->second.asObject();
            if (const auto written = extrasObject.find("written_objects");
                written != extrasObject.end()) {
                const auto words = parseMaskVector(written->second);
                game->hasStaticAnalysisExtraWrittenObjects = anyBitsSet(words);
                if (game->hasStaticAnalysisExtraWrittenObjects) {
                    game->staticAnalysisExtraWrittenObjects = storeMaskWords(*game, words);
                }
            }
            if (const auto movementMentioned = extrasObject.find("movement_mentioned_objects");
                movementMentioned != extrasObject.end()) {
                const auto words = parseMaskVector(movementMentioned->second);
                game->hasStaticAnalysisExtraMovementMentionedObjects = anyBitsSet(words);
                if (game->hasStaticAnalysisExtraMovementMentionedObjects) {
                    game->staticAnalysisExtraMovementMentionedObjects =
                        storeMaskWords(*game, words);
                }
            }
        }
        if (const auto rigid = gameObject.find("rigid"); rigid != gameObject.end()) {
            game->rigid = toBool(rigid->second);
        }
        if (const auto rigidGroups = gameObject.find("rigid_groups"); rigidGroups != gameObject.end()) {
            game->rigidGroups = parseBoolVector(rigidGroups->second);
        }
        if (const auto indexMap = gameObject.find("rigid_group_index_to_group_index"); indexMap != gameObject.end()) {
            game->rigidGroupIndexToGroupIndex = parseIntVector(indexMap->second);
        }
        if (const auto indexMap = gameObject.find("group_index_to_rigid_group_index"); indexMap != gameObject.end()) {
            game->groupIndexToRigidGroupIndex = parseIntVector(indexMap->second);
        }
        if (const auto indexMap = gameObject.find("group_number_to_rigid_group_index"); indexMap != gameObject.end()) {
            game->groupNumberToRigidGroupIndex = parseIntVector(indexMap->second);
        }
        if (const auto rules = gameObject.find("rules"); rules != gameObject.end()) {
            game->rules = parseRuleGroups(*game, rules->second);
        }
        if (const auto lateRules = gameObject.find("late_rules"); lateRules != gameObject.end()) {
            game->lateRules = parseRuleGroups(*game, lateRules->second);
        }
        if (const auto loopPoint = gameObject.find("loop_point"); loopPoint != gameObject.end()) {
            game->loopPoint = parseLoopPointTable(loopPoint->second);
        }
        if (const auto lateLoopPoint = gameObject.find("late_loop_point"); lateLoopPoint != gameObject.end()) {
            game->lateLoopPoint = parseLoopPointTable(lateLoopPoint->second);
        }
        if (const auto winconditions = gameObject.find("winconditions"); winconditions != gameObject.end()) {
            for (const auto& conditionValue : winconditions->second.asArray()) {
                game->winConditions.push_back(parseWinCondition(*game, conditionValue));
            }
        }

        const auto& levelsArray = requireField(gameObject, "levels").asArray();
        for (size_t levelIndex = 0; levelIndex < levelsArray.size(); ++levelIndex) {
            try {
                game->levels.push_back(parseLevelTemplate(levelsArray[levelIndex]));
            } catch (const std::exception& error) {
                throw json::ParseError("Failed parsing level[" + std::to_string(levelIndex) + "]: " + error.what());
            }
        }

        if (const auto sfxEvents = gameObject.find("sfx_events"); sfxEvents != gameObject.end()) {
            game->sfxEvents = parseSoundEventMap(sfxEvents->second);
        }
        if (const auto sfxCreationMasks = gameObject.find("sfx_creation_masks"); sfxCreationMasks != gameObject.end()) {
            game->sfxCreationMasks = parseSoundMaskEntries(*game, sfxCreationMasks->second);
        }
        if (const auto sfxDestructionMasks = gameObject.find("sfx_destruction_masks"); sfxDestructionMasks != gameObject.end()) {
            game->sfxDestructionMasks = parseSoundMaskEntries(*game, sfxDestructionMasks->second);
        }
        if (const auto sfxMovementMasks = gameObject.find("sfx_movement_masks"); sfxMovementMasks != gameObject.end()) {
            game->sfxMovementMasks = parseLayeredSoundMaskEntries(*game, sfxMovementMasks->second);
        }
        if (const auto sfxMovementFailureMasks = gameObject.find("sfx_movement_failure_masks"); sfxMovementFailureMasks != gameObject.end()) {
            game->sfxMovementFailureMasks = parseSoundMaskEntries(*game, sfxMovementFailureMasks->second);
        }

        if (const auto prepared = rootObject.find("prepared_session"); prepared != rootObject.end()) {
            try {
                outGame.initialMetaGameState = parsePreparedSession(prepared->second, *game);
                if (outGame.initialMetaGameState.level.width == 0
                    && outGame.initialMetaGameState.level.height == 0
                    && outGame.initialMetaGameState.level.objects.empty()
                    && outGame.initialMetaGameState.currentLevelIndex >= 0
                    && static_cast<size_t>(outGame.initialMetaGameState.currentLevelIndex) < game->levels.size()) {
                    outGame.initialMetaGameState.level = game->levels[static_cast<size_t>(outGame.initialMetaGameState.currentLevelIndex)];
                }
                if (outGame.initialMetaGameState.levelDimensions.width == 0
                    && outGame.initialMetaGameState.levelDimensions.height == 0) {
                    outGame.initialMetaGameState.levelDimensions = LevelDimensions{
                        outGame.initialMetaGameState.level.width,
                        outGame.initialMetaGameState.level.height,
                    };
                }
            } catch (const std::exception& error) {
                throw json::ParseError("Failed parsing prepared_session: " + std::string(error.what()));
            }
        }
        if (sourceHash.has_value()) {
            attachLinkedCompiledRules(*game, *sourceHash);
        }
        outGame.information = std::move(game);
        return nullptr;
    } catch (const std::exception& error) {
        return std::make_unique<Error>(error.what());
    }
}

std::unique_ptr<FullState> createFullState(const LoadedGame& loadedGame) {
    auto session = std::make_unique<FullState>();
    session->game = loadedGame.information;
    session->meta = loadedGame.initialMetaGameState;
    session->scratch.backend = detectBestBackend();
    resetToPrepared(*session);
    return session;
}

std::unique_ptr<FullState> createFullStateWithLoadedLevelSeed(const LoadedGame& loadedGame, std::string loadedLevelSeed) {
    auto session = std::make_unique<FullState>();
    session->game = loadedGame.information;
    session->meta = loadedGame.initialMetaGameState;
    session->meta.loadedLevelSeed = std::move(loadedLevelSeed);
    session->meta.hasRandomState = false;
    session->meta.randomStateValid = false;
    session->meta.randomStateI = 0;
    session->meta.randomStateJ = 0;
    session->meta.randomStateS.clear();
    session->scratch.backend = detectBestBackend();
    resetToPrepared(*session);
    return session;
}

std::unique_ptr<FullState> createSession(const LoadedGame& loadedGame) {
    return createFullState(loadedGame);
}

std::unique_ptr<FullState> createSessionWithLoadedLevelSeed(const LoadedGame& loadedGame, std::string loadedLevelSeed) {
    return createFullStateWithLoadedLevelSeed(loadedGame, std::move(loadedLevelSeed));
}

namespace {

void prepareLoadedLevel(FullState& session, LevelTemplate level, int32_t levelIndex) {
    MetaGameState& prepared = session.meta;
    const int32_t restartWidth = level.width;
    const int32_t restartHeight = level.height;

    prepared.currentLevelIndex = levelIndex;
    prepared.currentLevelTarget.reset();
    prepared.titleScreen = false;
    prepared.level = std::move(level);
    prepared.textMode = prepared.level.isMessage;
    prepared.titleMode = prepared.textMode
        ? (showContinueOptionOnTitleScreen(prepared) ? 1 : 0)
        : 0;
    prepared.titleSelection = showContinueOptionOnTitleScreen(prepared) ? 1 : 0;
    prepared.titleSelected = false;
    prepared.messageSelected = false;
    prepared.messageText.clear();
    prepared.winning = false;
    if (restartWidth > 0 && restartHeight > 0) {
        prepared.levelDimensions = LevelDimensions{restartWidth, restartHeight};
    }
    prepared.restart.objects = prepared.level.objects;
    prepared.restart.oldFlickscreenDat = prepared.oldFlickscreenDat;
    prepared.restart.isCheckpoint = false;
    prepared.messageRestartPending = false;
    prepared.messageWinPending = false;
    resetToPrepared(session);
}

} // namespace

std::unique_ptr<Error> loadLevel(FullState& session, int32_t levelIndex, RuntimeStepOptions options) {
    if (levelIndex < 0 || static_cast<size_t>(levelIndex) >= session.game->levels.size()) {
        return std::make_unique<Error>("Level index out of range");
    }

    prepareLoadedLevel(
        session,
        session.game->levels[static_cast<size_t>(levelIndex)],
        levelIndex
    );
    runRulesOnLevelStart(session, options);
    if (options.againPolicy == AgainPolicy::Drain) {
        settlePendingAgain(session, options);
    }
    return nullptr;
}

std::unique_ptr<Error> loadLevel(FullState& session, int32_t levelIndex) {
    RuntimeStepOptions options;
    options.againPolicy = AgainPolicy::Drain;
    return loadLevel(session, levelIndex, options);
}

std::unique_ptr<Error> loadLevelTemplate(FullState& session, const LevelTemplate& levelTemplate, int32_t levelIndex, RuntimeStepOptions options) {
    if (levelTemplate.isMessage) {
        return std::make_unique<Error>("Generated level cannot be a message level");
    }
    if (levelTemplate.width <= 0 || levelTemplate.height <= 0) {
        return std::make_unique<Error>("Generated level has invalid dimensions");
    }
    const size_t expectedWords = static_cast<size_t>(levelTemplate.width * levelTemplate.height * session.game->strideObject);
    if (levelTemplate.objects.size() != expectedWords) {
        return std::make_unique<Error>("Generated level object buffer has invalid size");
    }

    prepareLoadedLevel(session, levelTemplate, levelIndex);
    runRulesOnLevelStart(session, options);
    settlePendingAgain(session, options);
    return nullptr;
}

std::unique_ptr<Error> advanceLevel(FullState& session) {
    if (session.game->levels.empty()) {
        return std::make_unique<Error>("No levels available");
    }
    (void)advanceToNextLevel(session);
    return nullptr;
}

bool restart(FullState& session, RuntimeStepOptions options) {
    session.scratch.interpretedAgain.reset();
    session.scratch.compactAgain.reset();
    if (session.game->metadata.values.find("norestart") != session.game->metadata.values.end()) {
        return true;
    }
    if (options.playableUndo) {
        pushUndoSnapshot(session);
    }
    restoreRestartTarget(session);
    options.ignoreRestartCommand = true;
    runRulesOnLevelStart(session, options);
    return true;
}

bool restart(FullState& session) {
    return restart(session, RuntimeStepOptions{});
}

bool undo(FullState& session) {
    session.scratch.interpretedAgain.reset();
    session.scratch.compactAgain.reset();
    if (session.game->metadata.values.find("noundo") != session.game->metadata.values.end()) {
        return true;
    }
    while (!session.meta.undoStack.empty()) {
        const auto& top = session.meta.undoStack.back();
        if (!levelBoardMatchesSnapshot(session, top)) {
            break;
        }
        session.meta.undoStack.pop_back();
    }
    if (session.meta.undoStack.empty()) {
        return false;
    }
    const auto snapshot = std::move(session.meta.undoStack.back());
    session.meta.undoStack.pop_back();
    const auto restartTarget = session.meta.restart;
    restoreSnapshot(session, snapshot, false);
    // A checkpoint belongs to the session, independently of the board history.
    session.meta.restart = restartTarget;
    return true;
}

uint64_t hashSession64(const FullState& session) {
    return hashFullState64(session);
}

ps_hash128 hashSession128(const FullState& session) {
    return hashFullState128(session);
}

uint64_t hashFullState64(const FullState& state) {
    return hashFullState64NoAlloc(state, 1469598103934665603ull);
}

ps_hash128 hashFullState128(const FullState& state) {
    return hashFullState128NoAlloc(state);
}

std::string serializeTestString(const FullState& session) {
    std::string output;
    std::map<std::string, int32_t> seenCells;
    int32_t nextIndex = 0;
    const int32_t stride = session.game->strideObject;

    for (int32_t y = 0; y < currentLevelHeight(session); ++y) {
        for (int32_t x = 0; x < currentLevelWidth(session); ++x) {
            const int32_t tileIndex = y * currentLevelWidth(session) + x;
            const size_t base = static_cast<size_t>(tileIndex * stride);
            std::vector<std::string> objects;
            for (int32_t bit = 0; bit < static_cast<int32_t>(kMaskWordBits) * stride; ++bit) {
                const int32_t objectId = bit;
                const size_t word = base + maskWordIndex(static_cast<uint32_t>(objectId));
                if (word < session.levelState.board.objects.size()
                    && (session.levelState.board.objects[word] & maskBit(static_cast<uint32_t>(objectId))) != 0) {
                    if (static_cast<size_t>(bit) < session.game->idDict.size()) {
                        objects.push_back(session.game->idDict[static_cast<size_t>(bit)]);
                    }
                }
            }
            std::sort(objects.begin(), objects.end());
            std::string cellKey;
            for (size_t index = 0; index < objects.size(); ++index) {
                if (index > 0) {
                    cellKey.push_back(' ');
                }
                cellKey += objects[index];
            }

            auto [it, inserted] = seenCells.emplace(cellKey, nextIndex);
            if (inserted) {
                output += cellKey;
                output.push_back(':');
                ++nextIndex;
            }
            output += std::to_string(it->second);
            output.push_back(',');
        }
        output.push_back('\n');
    }

    return output;
}

std::string exportSnapshot(const FullState& session) {
    const uint64_t hash64 = hashFullState64(session);
    const ps_hash128 hash128 = hashFullState128(session);
    std::ostringstream stream;
    stream << "{"
           << "\"current_level_index\":" << session.meta.currentLevelIndex << ","
           << "\"current_level_target\":";
    if (session.meta.currentLevelTarget.has_value()) {
        stream << *session.meta.currentLevelTarget;
    } else {
        stream << "null";
    }
    stream << ","
           << "\"title_screen\":" << (session.meta.titleScreen ? "true" : "false") << ","
           << "\"text_mode\":" << (session.meta.textMode ? "true" : "false") << ","
           << "\"title_mode\":" << session.meta.titleMode << ","
           << "\"title_selection\":" << session.meta.titleSelection << ","
           << "\"title_selected\":" << (session.meta.titleSelected ? "true" : "false") << ","
           << "\"message_selected\":" << (session.meta.messageSelected ? "true" : "false") << ","
           << "\"winning\":" << (session.meta.winning ? "true" : "false") << ","
           << "\"movement_word_count_nonzero\":" << countNonZeroWords(session.scratch.liveMovements) << ","
           << "\"random_state_valid\":" << (session.levelState.rng.valid ? "true" : "false") << ","
           << "\"random_state_i\":" << static_cast<int32_t>(session.levelState.rng.i) << ","
           << "\"random_state_j\":" << static_cast<int32_t>(session.levelState.rng.j) << ","
           << "\"loaded_level_seed\":\"" << escapeJson(session.meta.loadedLevelSeed) << "\","
           << "\"hash64\":" << hash64 << ","
           << "\"hash128\":{\"lo\":" << hash128.lo << ",\"hi\":" << hash128.hi << "},"
           << "\"movement_board_mask\":[";
    for (size_t index = 0; index < session.scratch.boardMovementMask.size(); ++index) {
        if (index > 0) {
            stream << ",";
        }
        stream << session.scratch.boardMovementMask[index];
    }
    stream << "],"
           << "\"random_state_preview_bytes\":[";
    const std::vector<int32_t> previewBytes = previewRandomBytes(session.levelState.rng, 8);
    for (size_t index = 0; index < previewBytes.size(); ++index) {
        if (index > 0) {
            stream << ",";
        }
        stream << previewBytes[index];
    }
    stream << "],"
           << "\"serialized_level\":\"" << escapeJson(serializeTestString(session)) << "\""
           << "}";
    return stream.str();
}

void discardTopUndoSnapshot(FullState& session) {
    if (!session.meta.undoStack.empty()) {
        session.meta.undoStack.pop_back();
    }
}

TurnResult executeTurn(FullState& session, int32_t directionMask, ExecuteTurnOptions options);

void runRulesOnLevelStart(FullState& session) {
    runRulesOnLevelStart(session, RuntimeStepOptions{});
}

void runRulesOnLevelStart(FullState& session, RuntimeStepOptions options) {
    if (session.meta.restart.isCheckpoint
        || session.game->metadata.values.find("run_rules_on_level_start") == session.game->metadata.values.end()) {
        return;
    }

    session.meta.pendingAgain = false;
    (void)executeTurn(session, 0, ExecuteTurnOptions{
        .pushUndo = false,
        .recordRestartUndo = options.playableUndo,
        .emitAudio = options.emitAudio,
        .ignoreRestartCommand = options.ignoreRestartCommand,
        .ignoreWin = true,
    });
}

bool wouldAgainChange(FullState& session, bool* outWouldModify, ExecuteTurnOptions options) {
    const uint64_t beforeHash = againDebugEnabled() ? hashFullState64(session) : 0;
    auto cache = std::static_pointer_cast<PreparedInterpretedTurn>(session.scratch.interpretedAgain.value);
    if (!cache) cache = std::make_shared<PreparedInterpretedTurn>();
    cache->valid = false;
    cache->game = session.game;
    cache->options = options;
    const RandomState sourceRandom = session.levelState.rng;
    session.meta.pendingAgain = false;
    bool wouldModify = false;
    ExecuteTurnOptions probeOptions = options;
    probeOptions.pushUndo = false;
    probeOptions.ignoreWin = true;
    // Preserve the historical eligibility check; commit uses the caller's
    // solver policy after applying the prepared simulation.
    probeOptions.solverMode = false;
    probeOptions.dontModify = true;
    probeOptions.usePrepared = false;
    probeOptions.prepare = cache.get();
    probeOptions.observedModification = &wouldModify;
    const ps_step_result result = [&] {
        struct RestoreProbeRandomState {
            RandomState& target;
            RandomState saved;
            ~RestoreProbeRandomState() { target = saved; }
        } restoreRandom{session.levelState.rng, sourceRandom};
        return executeTurn(session, 0, probeOptions).core;
    }();
    const bool changed = result.changed || result.transitioned || result.won;
    if (outWouldModify) *outWouldModify = wouldModify;
    if (changed) {
        cache->source = session.levelState;
        cache->sourceMovements = session.scratch.liveMovements;
        preparedMetaValues(cache->sourceMeta) = preparedMetaValues(session.meta);
        cache->sourceUndoDepth = session.meta.undoStack.size();
        cache->valid = true;
    }
    session.scratch.interpretedAgain.value = cache;
    if (againDebugEnabled()) {
        std::ostringstream stream;
        stream << "probe changed=" << changed << " modified=" << wouldModify
               << " iterations=1 before_hash=" << beforeHash
               << " after_hash=" << hashFullState64(session);
        againDebugLog(stream.str());
    }
    return changed;
}

// Keep this phase order explicit: generated whole-turn code is expected to
// mirror these stages and then replace them one by one with per-game code.
//
// 1. Clear last-turn audio and prepare optional create/destroy sound masks.
// 2. Capture the turn-start snapshot for undo, cancel, dontModify, and rigid retry.
// 3. Record starting player positions for require_player_movement.
// 4. Clear movement state, seed player movement, rebuild masks, and apply early rules.
// 5. Resolve movement; on rigid failure restore the turn-start snapshot and retry.
// 6. Apply late rules once movement is settled.
// 7. Compare against the turn-start snapshot to compute modification status.
// 8. Handle require_player_movement, cancel, and dontModify exits.
// 9. Play create/destroy sounds and process output commands.
// 10. Process restart, win/level transition, checkpoint, and again scheduling.
// 11. Fill ps_step_result, sort audio, rebuild masks, and return.
TurnResult executeTurn(FullState& session, int32_t directionMask, ExecuteTurnOptions options) {
    auto cache = std::static_pointer_cast<PreparedInterpretedTurn>(session.scratch.interpretedAgain.value);
    const bool replayPrepared = options.usePrepared && directionMask == 0
        && cache && cache->matches(session, options);
    if (cache) cache->valid = false;
    TurnResult out;
    ps_step_result& result = out.core;
    session.scratch.currentInputMask = inputSpecializationMaskForDirectionMask(directionMask);
    if (options.emitAudio && !session.game->sfxCreationMasks.empty()) {
        session.scratch.pendingCreateMask.assign(static_cast<size_t>(session.game->strideObject), 0);
    } else {
        session.scratch.pendingCreateMask.clear();
    }
    if (options.emitAudio && !session.game->sfxDestructionMasks.empty()) {
        session.scratch.pendingDestroyMask.assign(static_cast<size_t>(session.game->strideObject), 0);
    } else {
        session.scratch.pendingDestroyMask.clear();
    }

    std::optional<UndoSnapshot> localTurnStart;
    const UndoSnapshot* turnStartPtr = nullptr;
    // Without an undo push, the turn-start snapshot only lives for this call.
    // Reuse one per thread: copy-assigning into it keeps its buffers, where a
    // fresh snapshot allocated and freed every vector, string and map in the
    // game state on every turn. (A nested turn falls back to a fresh copy.)
    static thread_local UndoSnapshot reusableTurnStart;
    static thread_local bool reusableTurnStartInUse = false;
    struct ReusableTurnStartGuard {
        bool* flag = nullptr;
        ~ReusableTurnStartGuard() { if (flag) *flag = false; }
    } reusableTurnStartGuard;
    if (options.pushUndo) {
        pushUndoSnapshot(session);
        turnStartPtr = &session.meta.undoStack.back();
    } else if (!reusableTurnStartInUse) {
        reusableTurnStartInUse = true;
        reusableTurnStartGuard.flag = &reusableTurnStartInUse;
        assignUndoSnapshot(reusableTurnStart, session);
        turnStartPtr = &reusableTurnStart;
    } else {
        localTurnStart = makeUndoSnapshot(session);
        turnStartPtr = &*localTurnStart;
    }
    const UndoSnapshot& turnStart = *turnStartPtr;
    const bool requiresPlayerMovement = session.game->metadata.values.find("require_player_movement") != session.game->metadata.values.end();
    const std::vector<int32_t> startPlayerPositions = directionMask != 0 && requiresPlayerMovement
        ? collectPlayerPositions(session)
        : std::vector<int32_t>{};

    session.meta.pendingAgain = false;
    bool seeded = false;
    bool ruleChanged = false;
    bool moved = false;
    bool lateRuleChanged = false;
    CommandState commands;
    std::vector<bool> bannedGroups;
    int rigidLoopCount = 0;
    bool firstPass = true;
    if (replayPrepared) {
        session.levelState = cache->prepared;
        session.scratch.liveMovements = cache->movements;
        session.scratch.liveMovementsClean = cache->movementsClean;
        session.scratch.rigidGroupIndexMasks = cache->rigidGroups;
        session.scratch.rigidMovementAppliedMasks = cache->rigidApplied;
        session.scratch.pendingCreateMask = cache->created;
        session.scratch.pendingDestroyMask = cache->destroyed;
        seeded = cache->seeded;
        ruleChanged = cache->ruleChanged;
        moved = cache->moved;
        lateRuleChanged = cache->lateChanged;
        commands = cache->commands;
        out = cache->output;
        markAllMasksDirty(session);
        rebuildMasks(session);
    } else while (true) {
        commands = CommandState{};
        if (firstPass) {
            firstPass = false;
        } else {
            restoreSnapshot(session, turnStart, false);
        }
        clearMovementState(session);
        if (directionMask != 0) {
            seeded = seedPlayerMovements(session, directionMask);
        }
        rebuildMasks(session);
        bool ruleChangedThisPass = false;
        if (options.applyEarlyRules != nullptr) {
            const SpecializedRulegroupsForInterpretedTurnOutcome outcome = options.applyEarlyRules(session, commands, &bannedGroups);
            if (outcome.handled) {
                ruleChangedThisPass = outcome.changed;
            } else {
                ruleChangedThisPass = applyRuleGroups(session, session.game->rules, session.game->loopPoint, commands, &bannedGroups, false);
            }
        } else {
            ruleChangedThisPass = applyRuleGroups(session, session.game->rules, session.game->loopPoint, commands, &bannedGroups, false);
        }
        dumpActiveMovements(session, "pre-resolve");
        const MovementResolveOutcome movementOutcome = resolveMovements(session, out, &bannedGroups, options.emitAudio);
        rebuildMasks(session);
        if (rigidDebugEnabled()) {
            std::ostringstream stream;
            stream << "turn_pass=" << (rigidLoopCount + 1)
                   << " direction=" << directionMask
                   << " rules_changed=" << (ruleChangedThisPass ? 1 : 0)
                   << " moved=" << (movementOutcome.moved ? 1 : 0)
                   << " should_undo=" << (movementOutcome.shouldUndo ? 1 : 0)
                   << " banned_groups=";
            bool emitted = false;
            for (size_t index = 0; index < bannedGroups.size(); ++index) {
                if (!bannedGroups[index]) {
                    continue;
                }
                if (emitted) {
                    stream << ",";
                }
                stream << index;
                emitted = true;
            }
            if (!emitted) {
                stream << "-";
            }
            rigidDebugLog(stream.str());
        }
        if (movementOutcome.shouldUndo && rigidLoopCount < 49) {
            clearAudioEventsByKind(out, "canmove");
            ++rigidLoopCount;
            continue;
        }
        ruleChanged = ruleChangedThisPass;
        moved = movementOutcome.moved;
        if (options.applyLateRules != nullptr) {
            const SpecializedRulegroupsForInterpretedTurnOutcome outcome = options.applyLateRules(session, commands, nullptr);
            if (outcome.handled) {
                lateRuleChanged = outcome.changed;
            } else {
                lateRuleChanged = applyRuleGroups(session, session.game->lateRules, session.game->lateLoopPoint, commands, nullptr, true);
            }
        } else {
            lateRuleChanged = applyRuleGroups(session, session.game->lateRules, session.game->lateLoopPoint, commands, nullptr, true);
        }
        break;
    }
    const bool modified = replayPrepared ? cache->modified : !levelBoardMatchesSnapshot(session, turnStart);
    if (options.prepare) {
        auto& prepared = *options.prepare;
        prepared.prepared = session.levelState;
        prepared.movements = session.scratch.liveMovements;
        prepared.movementsClean = session.scratch.liveMovementsClean;
        prepared.rigidGroups = session.scratch.rigidGroupIndexMasks;
        prepared.rigidApplied = session.scratch.rigidMovementAppliedMasks;
        prepared.created = session.scratch.pendingCreateMask;
        prepared.destroyed = session.scratch.pendingDestroyMask;
        prepared.seeded = seeded;
        prepared.ruleChanged = ruleChanged;
        prepared.moved = moved;
        prepared.lateChanged = lateRuleChanged;
        prepared.modified = modified;
        prepared.commands = commands;
        prepared.output = out;
    }
    if (options.observedModification != nullptr) {
        *options.observedModification = modified;
    }

    if (!startPlayerPositions.empty()) {
        bool someMoved = false;
        for (const int32_t tileIndex : startPlayerPositions) {
            if (!cellContainsPlayer(session, tileIndex)) {
                someMoved = true;
                break;
            }
        }
        if (!someMoved) {
            restoreSnapshot(session, turnStart, false);
            if (options.pushUndo) {
                discardTopUndoSnapshot(session);
            }
            rebuildMasks(session);
            return out;
        }
    }

    if (commandQueueContains(commands, "cancel")) {
        restoreSnapshot(session, turnStart, false);
        if (options.pushUndo) {
            discardTopUndoSnapshot(session);
        }
        if (options.solverMode) {
            result.changed = false;
            rebuildMasks(session);
            return out;
        }
        out.audio.clear();
        if (!options.dontModify && options.emitAudio) {
            tryPlaySimpleSound(session, out, "cancel");
        }
        result.changed = options.dontModify
            ? commands.queue.size() > 1
            : (modified || !commands.queue.empty());
        if (options.emitAudio) {
            sortAudioEvents(out);
        }
        result.audio_event_count = out.audio.size();
        result.audio_events = out.audio.empty() ? nullptr : out.audio.data();
        result.ui_audio_event_count = out.uiAudio.size();
        result.ui_audio_events = out.uiAudio.empty() ? nullptr : out.uiAudio.data();
        rebuildMasks(session);
        return out;
    }

    if (options.dontModify) {
        if (modified || commandQueueContains(commands, "win") || commandQueueContains(commands, "restart")) {
            restoreSnapshot(session, turnStart, false);
            rebuildMasks(session);
            result.changed = true;
            return out;
        }
        restoreSnapshot(session, turnStart, false);
        rebuildMasks(session);
        return out;
    }

    if (options.emitAudio) {
        tryPlayMaskSounds(session, out, session.game->sfxCreationMasks, session.scratch.pendingCreateMask, "create");
        tryPlayMaskSounds(session, out, session.game->sfxDestructionMasks, session.scratch.pendingDestroyMask, "destroy");
    }
    const bool hasRestart = commandQueueContains(commands, "restart");
    const bool hasMessage = !options.solverMode && !session.meta.suppressRuleMessages
        && commandQueueContains(commands, "message");
    const bool deferRestart = hasRestart && !options.ignoreRestartCommand && hasMessage;
    if (!options.solverMode) {
        processOutputCommands(session, out, commands, hasRestart && !options.ignoreRestartCommand && !deferRestart, options.emitAudio);
    }

    if (deferRestart) {
        if (!options.pushUndo && options.recordRestartUndo) {
            session.meta.undoStack.push_back(turnStart);
        }
        session.meta.messageRestartPending = true;
    } else if (hasRestart && !options.ignoreRestartCommand) {
        if (!options.pushUndo && options.recordRestartUndo) {
            session.meta.undoStack.push_back(turnStart);
        }
        restoreRestartTarget(session);
        runRulesOnLevelStart(session, RuntimeStepOptions{
            .playableUndo = options.recordRestartUndo,
            .emitAudio = options.emitAudio,
            .ignoreRestartCommand = true,
        });
        if (options.emitAudio) {
            tryPlaySimpleSound(session, out, "restart");
        }
        // Restoring a level ends this command queue. Commands from the
        // completed turn must not win, checkpoint, or schedule AGAIN later.
        commands = CommandState{};
    }

    if (hasMessage) {
        // Only an unsuppressed explicit win survives dismissal. Level-start
        // wins and speculative AGAIN commands expire with their own turn.
        session.meta.messageWinPending = !options.ignoreWin && !deferRestart
            && commandQueueContains(commands, "win");
    }
    const bool won = !deferRestart && !hasMessage && !options.ignoreWin
        && (commandQueueContains(commands, "win") || evaluateWinConditions(session));
    const bool transitioned = won && advanceToNextLevel(session);
    if (won) {
        (void)transitioned;
    }
    if (!options.solverMode && !won && !deferRestart && commandQueueContains(commands, "checkpoint")) {
        session.meta.restart.objects = session.levelState.board.objects;
        session.meta.restart.oldFlickscreenDat = session.meta.oldFlickscreenDat;
        session.meta.restart.isCheckpoint = true;
    }

    const bool hasAgain = commandQueueContains(commands, "again");
    bool againWouldChange = false;
    bool againWouldModify = false;
    if (!deferRestart && !won && hasAgain && modified) {
        if (options.probeAgain) {
            const auto audioBeforeAgainProbe = out.audio;
            againWouldChange = wouldAgainChange(session, &againWouldModify, options);
            if (options.emitAudio) {
                out.audio = audioBeforeAgainProbe;
            }
        } else {
            againWouldChange = true;
            againWouldModify = true;
        }
    }
    if (ruleDebugEnabled()) {
        std::ostringstream stream;
        stream << "turn_summary direction=" << directionMask
               << " seeded=" << (seeded ? 1 : 0)
               << " rule_changed=" << (ruleChanged ? 1 : 0)
               << " moved=" << (moved ? 1 : 0)
               << " late_rule_changed=" << (lateRuleChanged ? 1 : 0)
               << " modified=" << (modified ? 1 : 0)
               << " won=" << (won ? 1 : 0)
               << " transitioned=" << (transitioned ? 1 : 0)
               << " has_again=" << (hasAgain ? 1 : 0)
               << " again_probe_modified=" << (againWouldModify ? 1 : 0)
               << " schedule_again=" << (againWouldChange ? 1 : 0);
        ruleDebugLog(stream.str());
    }
    if (againDebugEnabled() && (hasAgain || session.meta.pendingAgain || modified)) {
        std::ostringstream stream;
        stream << "post-turn modified=" << (modified ? 1 : 0)
               << " won=" << (won ? 1 : 0)
               << " has_again=" << (hasAgain ? 1 : 0)
               << " probe_modified=" << (againWouldModify ? 1 : 0)
               << " schedule_again=" << (againWouldChange ? 1 : 0)
               << " commands=";
        for (size_t index = 0; index < commands.queue.size(); ++index) {
            if (index > 0) {
                stream << ",";
            }
            stream << commands.queue[index];
        }
        againDebugLog(stream.str());
    }
    if (againWouldChange) {
        session.meta.pendingAgain = true;
    }

    result.changed = seeded || ruleChanged || moved || lateRuleChanged || modified || transitioned || hasRestart || !commands.queue.empty();
    result.transitioned = transitioned;
    result.won = won;
    result.restarted = hasRestart && !options.ignoreRestartCommand && !deferRestart;
    if (options.emitAudio) {
        sortAudioEvents(out);
    }
    result.audio_event_count = out.audio.size();
    result.audio_events = out.audio.empty() ? nullptr : out.audio.data();
    result.ui_audio_event_count = out.uiAudio.size();
    result.ui_audio_events = out.uiAudio.empty() ? nullptr : out.uiAudio.data();
    rebuildMasks(session);
    return out;
}

size_t listInputs(ps_input* output, size_t capacity) {
    static constexpr ps_input kInputs[] = {
        PS_INPUT_UP,
        PS_INPUT_LEFT,
        PS_INPUT_DOWN,
        PS_INPUT_RIGHT,
        PS_INPUT_ACTION,
        PS_INPUT_TICK,
    };
    const size_t total = sizeof(kInputs) / sizeof(kInputs[0]);
    if (output) {
        const size_t count = std::min(capacity, total);
        std::copy_n(kInputs, count, output);
    }
    return total;
}

bool specializedFullTurnDispatchEnabled() {
    return !ruleDebugEnabled()
        && !randomDebugEnabled()
        && !rigidDebugEnabled()
        && !againDebugEnabled()
        && !movementDebugEnabled()
        && !audioDebugEnabled();
}

void mergeDrainedTurnResult(ps_step_result& result, const ps_step_result& tickResult) {
    result.changed = result.changed || tickResult.changed;
    result.won = result.won || tickResult.won;
    result.transitioned = result.transitioned || tickResult.transitioned;
    result.restarted = result.restarted || tickResult.restarted;
    result.audio_event_count = tickResult.audio_event_count;
    result.audio_events = tickResult.audio_events;
    result.ui_audio_event_count = tickResult.ui_audio_event_count;
    result.ui_audio_events = tickResult.ui_audio_events;
}

ps_step_result interpretedTurnOnceWithSpecializedRulegroups(
    FullState& session,
    ps_input input,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
) {
    gThreadTurnResult = TurnResult{};
    ps_step_result& result = gThreadTurnResult.core;
    if (input != PS_INPUT_TICK && (session.meta.textMode || session.meta.titleScreen)) {
        session.scratch.interpretedAgain.reset();
        session.scratch.compactAgain.reset();
    }
    if (session.meta.textMode && !session.meta.titleScreen && input == PS_INPUT_ACTION) {
        if (session.meta.level.isMessage) {
            result.transitioned = advanceToNextLevel(session);
        } else {
            const bool restartPending = session.meta.messageRestartPending;
            const bool winPending = session.meta.messageWinPending;
            session.meta.textMode = false;
            session.meta.messageText.clear();
            session.meta.messageSelected = false;
            session.meta.messageRestartPending = false;
            session.meta.messageWinPending = false;
            result.transitioned = true;
            if (restartPending) {
                RuntimeStepOptions restartOptions = options;
                // The triggering turn already recorded its undo snapshot.
                restartOptions.playableUndo = false;
                restart(session, restartOptions);
                result.restarted = true;
                if (options.emitAudio) tryPlaySimpleSound(session, gThreadTurnResult, "restart");
            } else if (winPending || evaluateWinConditions(session)) {
                result.won = true;
                result.transitioned = advanceToNextLevel(session);
            }
            rebuildMasks(session);
        }
        if (options.emitAudio) {
            tryPlaySimpleSound(session, gThreadTurnResult, "closemessage");
        }
        result.changed = true;
        result.ui_audio_event_count = gThreadTurnResult.uiAudio.size();
        result.ui_audio_events = gThreadTurnResult.uiAudio.empty() ? nullptr : gThreadTurnResult.uiAudio.data();
        return result;
    }
    if (session.meta.titleScreen && input == PS_INPUT_ACTION) {
        session.meta.titleScreen = false;
        result.changed = true;
        result.transitioned = true;
        result.audio_event_count = 0;
        result.audio_events = nullptr;
        result.ui_audio_event_count = 0;
        result.ui_audio_events = nullptr;
        rebuildMasks(session);
        return result;
    }

    if (input == PS_INPUT_TICK || session.meta.textMode || session.meta.titleScreen) {
        return interpretedTickWithSpecializedRulegroups(session, options, applyEarlyRules, applyLateRules);
    }

    gThreadTurnResult = executeTurn(session, inputToDirectionMask(input), ExecuteTurnOptions{
        .pushUndo = options.playableUndo,
        .recordRestartUndo = options.playableUndo,
        .emitAudio = options.emitAudio,
        .solverMode = options.solverMode,
        // Draining changes delivery, never the speculative vanilla turn.
        .probeAgain = true,
        .applyEarlyRules = applyEarlyRules,
        .applyLateRules = applyLateRules,
    });
    return gThreadTurnResult.core;
}

ps_step_result interpretedTurnWithSpecializedRulegroups(
    FullState& session,
    ps_input input,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
) {
    RuntimeStepOptions singleTurnOptions = options;
    if (options.againPolicy != AgainPolicy::Drain) {
        singleTurnOptions.againPolicy = AgainPolicy::Yield;
    }
    ps_step_result result = interpretedTurnOnceWithSpecializedRulegroups(
        session,
        input,
        singleTurnOptions,
        applyEarlyRules,
        applyLateRules
    );
    if (options.againPolicy != AgainPolicy::Drain) {
        return result;
    }

    constexpr int kMaxAgainIterations = 500;
    for (int iteration = 0; iteration < kMaxAgainIterations && session.meta.pendingAgain; ++iteration) {
        const ps_step_result tickResult = interpretedTurnOnceWithSpecializedRulegroups(
            session,
            PS_INPUT_TICK,
            singleTurnOptions,
            applyEarlyRules,
            applyLateRules
        );
        mergeDrainedTurnResult(result, tickResult);
    }
    return result;
}

ps_step_result interpretedTickWithSpecializedRulegroups(
    FullState& session,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
) {
    // A queued AGAIN may outlive the turn that opened a message or title.
    // Match JS processInput: discard that continuation without touching the board.
    if (session.meta.textMode || session.meta.titleScreen) {
        session.meta.pendingAgain = false;
        session.scratch.interpretedAgain.reset();
        session.scratch.compactAgain.reset();
        gThreadTurnResult = TurnResult{};
        return gThreadTurnResult.core;
    }
    gThreadTurnResult = executeTurn(session, 0, ExecuteTurnOptions{
        .pushUndo = false,
        .recordRestartUndo = options.playableUndo,
        .emitAudio = options.emitAudio,
        .solverMode = options.solverMode,
        // Draining changes delivery, never the speculative vanilla turn.
        .probeAgain = true,
        .usePrepared = options.againPolicy == AgainPolicy::Yield,

        .applyEarlyRules = applyEarlyRules,
        .applyLateRules = applyLateRules,
    });
    return gThreadTurnResult.core;
}

ps_step_result interpretedTurnWithCompiledRuleGroups(
    FullState& session,
    ps_input input,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
) {
    return interpretedTurnWithSpecializedRulegroups(session, input, options, applyEarlyRules, applyLateRules);
}

ps_step_result interpretedTurn(FullState& session, ps_input input, RuntimeStepOptions options) {
    return interpretedTurnWithSpecializedRulegroups(session, input, options, nullptr, nullptr);
}

ps_step_result compiledCompactPrimaryTurn(FullState& session, ps_input input, RuntimeStepOptions options, bool* outHandled) {
    if (outHandled != nullptr) {
        *outHandled = false;
    }
    if (options.solverMode) {
        options.emitAudio = false;
    }

    // Message/title flow is session state, not rule execution. Keep it generic
    // while generated compact kernels own level turns.
    if (session.meta.textMode || session.meta.titleScreen) {
        if (outHandled != nullptr) {
            *outHandled = true;
        }
        RuntimeStepOptions flowOptions = options;
        flowOptions.againPolicy = AgainPolicy::Drain;
        return interpretedTurn(session, input, flowOptions);
    }

    const SpecializedCompactTurnBackend* backend = session.game ? session.game->specializedCompactTurn : nullptr;
    if (backend == nullptr || backend->step == nullptr || !backend->support.wholeTurnSupported) {
        return ps_step_result{};
    }

    const bool pushInputUndo = options.playableUndo && input != PS_INPUT_TICK;
    if (pushInputUndo) {
        pushUndoSnapshot(session);
    }

    RuntimeStepOptions compactOptions = options;
    compactOptions.emitAudio = false;
    SpecializedCompactTurnContext context{
        LevelDimensions{currentLevelWidth(session), currentLevelHeight(session)},
        session.meta.currentLevelIndex,
    };
    const SpecializedCompactTurnOutcome outcome = backend->step(
        *session.game,
        session.levelState,
        session.scratch,
        context,
        input,
        compactOptions
    );
    if (!outcome.handled) {
        if (pushInputUndo) {
            discardTopUndoSnapshot(session);
        }
        return ps_step_result{};
    }
    ps_step_result result = outcome.result;
    if (outcome.discard) {
        // Discard is a solver-only compact-turn policy; player/runtime use
        // falls back to the generic interpreter path.
        if (!options.solverMode) {
            if (pushInputUndo) {
                discardTopUndoSnapshot(session);
            }
            return ps_step_result{};
        }
        if (outHandled != nullptr) {
            *outHandled = true;
        }
        if (pushInputUndo) {
            discardTopUndoSnapshot(session);
        }
        session.meta.pendingAgain = false;
        markAllMasksDirty(session);
        rebuildMasks(session);
        gThreadTurnResult = TurnResult{};
        gThreadTurnResult.core = result;
        return result;
    }
    if (outHandled != nullptr) {
        *outHandled = true;
    }
    session.meta.pendingAgain = outcome.pendingAgain;

    if (result.restarted) {
        session.meta.pendingAgain = false;
        if (!pushInputUndo && options.playableUndo) {
            pushUndoSnapshot(session);
        }
        restoreRestartTarget(session);
        runRulesOnLevelStart(session, RuntimeStepOptions{
            .playableUndo = options.playableUndo,
            .emitAudio = false,
            .solverMode = options.solverMode,
            .againPolicy = AgainPolicy::Drain,
            .ignoreRestartCommand = true,
        });
    } else if (result.won) {
        session.meta.pendingAgain = false;
        result.transitioned = advanceToNextLevel(session);
    }
    if (!options.solverMode && !result.won && !result.restarted && outcome.hasCheckpoint) {
        session.meta.restart.objects = session.levelState.board.objects;
        session.meta.restart.oldFlickscreenDat = session.meta.oldFlickscreenDat;
        session.meta.restart.isCheckpoint = true;
    }

    // Object writes during the turn mark their rows/columns dirty and
    // clearMovementState() zeroes the movement masks, so an ordinary turn only
    // needs the incremental rebuild. Restarts and level changes swap the whole
    // board and invalidate everything. (A full invalidation here was ~26
    // whole-board scans per solver expansion - the largest cost in profiles.)
    if (result.restarted || result.transitioned) {
        markAllMasksDirty(session);
    }
    rebuildMasks(session);
    gThreadTurnResult = TurnResult{};
    gThreadTurnResult.core = result;
    return result;
}

ps_step_result interpretedStepWithSpecializedRulegroups(
    FullState& session,
    ps_input input,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
) {
    if (options.againPolicy == AgainPolicy::Drain) {
        return interpretedTurnWithSpecializedRulegroups(session, input, options, applyEarlyRules, applyLateRules);
    }
    RuntimeStepOptions yieldOptions = options;
    yieldOptions.againPolicy = AgainPolicy::Yield;
    return interpretedTurnOnceWithSpecializedRulegroups(session, input, yieldOptions, applyEarlyRules, applyLateRules);
}

ps_step_result interpreterStepWithCompiledRuleGroups(
    FullState& session,
    ps_input input,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
) {
    return interpretedStepWithSpecializedRulegroups(session, input, options, applyEarlyRules, applyLateRules);
}

ps_step_result interpreterTickWithCompiledRuleGroups(
    FullState& session,
    RuntimeStepOptions options,
    SpecializedRulegroupsForInterpretedTurnFn applyEarlyRules,
    SpecializedRulegroupsForInterpretedTurnFn applyLateRules
) {
    return interpretedTickWithSpecializedRulegroups(session, options, applyEarlyRules, applyLateRules);
}

ps_step_result interpreterStep(FullState& session, ps_input input, RuntimeStepOptions options) {
    if (options.againPolicy == AgainPolicy::Drain) {
        return interpretedTurn(session, input, options);
    }
    RuntimeStepOptions yieldOptions = options;
    yieldOptions.againPolicy = AgainPolicy::Yield;
    return interpretedTurnOnceWithSpecializedRulegroups(session, input, yieldOptions, nullptr, nullptr);
}

ps_step_result interpreterTick(FullState& session, RuntimeStepOptions options) {
    return interpretedTickWithSpecializedRulegroups(session, options, nullptr, nullptr);
}

ps_step_result turnOnce(FullState& session, ps_input input, RuntimeStepOptions options) {
    if (options.solverMode) {
        options.emitAudio = false;
    }
    if (session.game->specializedFullTurn != nullptr
        && session.game->specializedFullTurn->step != nullptr
        && specializedFullTurnDispatchEnabled()) {
        addCounter(gRuntimeCounters.specializedFullTurnAttempts);
        const SpecializedFullTurnOutcome outcome = session.game->specializedFullTurn->step(session, input, options);
        if (outcome.handled) {
            addCounter(gRuntimeCounters.specializedFullTurnHits);
            gThreadTurnResult = TurnResult{};
            gThreadTurnResult.core = outcome.result;
            return outcome.result;
        }
        addCounter(gRuntimeCounters.specializedFullTurnFallbacks);
    }
    if (input == PS_INPUT_TICK) {
        return tick(session, options);
    }
    return interpreterStep(session, input, options);
}

TurnResult turnResult(FullState& session, ps_input input, RuntimeStepOptions options) {
    if (options.againPolicy == AgainPolicy::Drain && input != PS_INPUT_TICK) {
        const ps_step_result drainedCore = turnOnce(session, input, options);
        TurnResult acc = gThreadTurnResult;
        acc.core = drainedCore;
        return acc;
    }
    RuntimeStepOptions yieldOptions = options;
    yieldOptions.againPolicy = AgainPolicy::Yield;
    (void)turnOnce(session, input, yieldOptions);
    TurnResult acc = gThreadTurnResult;
    if (options.againPolicy != AgainPolicy::Drain) {
        return acc;
    }
    constexpr int kMaxAgainIterations = 500;
    for (int iteration = 0; iteration < kMaxAgainIterations && session.meta.pendingAgain; ++iteration) {
        (void)turnOnce(session, PS_INPUT_TICK, yieldOptions);
        // Merge drained tick core; keep the last tick's audio vectors.
        acc.core.changed = acc.core.changed || gThreadTurnResult.core.changed;
        acc.core.won = acc.core.won || gThreadTurnResult.core.won;
        acc.core.transitioned = acc.core.transitioned || gThreadTurnResult.core.transitioned;
        acc.core.restarted = acc.core.restarted || gThreadTurnResult.core.restarted;
        acc.audio = gThreadTurnResult.audio;
        acc.uiAudio = gThreadTurnResult.uiAudio;
        acc.core.audio_event_count = acc.audio.size();
        acc.core.audio_events = acc.audio.empty() ? nullptr : acc.audio.data();
        acc.core.ui_audio_event_count = acc.uiAudio.size();
        acc.core.ui_audio_events = acc.uiAudio.empty() ? nullptr : acc.uiAudio.data();
    }
    return acc;
}

ps_step_result turn(FullState& session, ps_input input, RuntimeStepOptions options) {
    gThreadTurnResult = turnResult(session, input, options);
    return gThreadTurnResult.core;
}

ps_step_result step(FullState& session, ps_input input, RuntimeStepOptions options) {
    RuntimeStepOptions yieldOptions = options;
    yieldOptions.againPolicy = AgainPolicy::Yield;
    (void)turnOnce(session, input, yieldOptions);
    return gThreadTurnResult.core;
}

ps_step_result step(FullState& session, ps_input input) {
    return step(session, input, RuntimeStepOptions{});
}

ps_step_result tick(FullState& session, RuntimeStepOptions options) {
    if (session.game->specializedFullTurn != nullptr
        && session.game->specializedFullTurn->tick != nullptr
        && specializedFullTurnDispatchEnabled()) {
        addCounter(gRuntimeCounters.specializedFullTurnAttempts);
        const SpecializedFullTurnOutcome outcome = session.game->specializedFullTurn->tick(session, options);
        if (outcome.handled) {
            addCounter(gRuntimeCounters.specializedFullTurnHits);
            return outcome.result;
        }
        addCounter(gRuntimeCounters.specializedFullTurnFallbacks);
    }
    return interpreterTick(session, options);
}

ps_step_result tick(FullState& session) {
    return tick(session, RuntimeStepOptions{});
}

void settlePendingAgain(FullState& session, RuntimeStepOptions options) {
    constexpr int kMaxAgainIterations = 500;
    RuntimeStepOptions yieldOptions = options;
    yieldOptions.againPolicy = AgainPolicy::Yield;
    for (int iteration = 0; iteration < kMaxAgainIterations && session.meta.pendingAgain; ++iteration) {
        (void)tick(session, yieldOptions);
    }
}

void settlePendingAgain(FullState& session) {
    settlePendingAgain(session, RuntimeStepOptions{});
}

std::unique_ptr<Error> benchmarkCloneHash(const FullState& session, uint32_t iterations, uint32_t threads, ps_benchmark_result& outResult) {
    if (iterations == 0) {
        return std::make_unique<Error>("Iterations must be greater than zero");
    }
    if (threads == 0) {
        threads = 1;
    }

    const auto start = std::chrono::steady_clock::now();
    std::vector<std::future<uint64_t>> workers;
    workers.reserve(threads);

    for (uint32_t threadIndex = 0; threadIndex < threads; ++threadIndex) {
        workers.push_back(std::async(std::launch::async, [&session, iterations, threads, threadIndex]() {
            uint64_t hashAccumulator = 0;
            for (uint32_t iteration = threadIndex; iteration < iterations; iteration += threads) {
                auto clone = std::make_unique<FullState>(session);
                const auto hash = hashFullState64(*clone);
                hashAccumulator ^= hash + static_cast<uint64_t>(iteration);
            }
            return hashAccumulator;
        }));
    }

    uint64_t combinedHash = 0;
    for (auto& worker : workers) {
        combinedHash ^= worker.get();
    }

    const auto finish = std::chrono::steady_clock::now();
    const std::chrono::duration<double> elapsed = finish - start;

    outResult.iterations = iterations;
    outResult.threads = threads;
    outResult.elapsed_seconds = elapsed.count();
    outResult.iterations_per_second = elapsed.count() > 0.0 ? static_cast<double>(iterations) / elapsed.count() : 0.0;
    outResult.hash_accumulator = combinedHash;
    return nullptr;
}

void setRuntimeCountersEnabled(bool enabled) {
    gRuntimeCountersEnabled = enabled;
}

bool runtimeCountersEnabled() {
    return gRuntimeCountersEnabled;
}

uint64_t runtimeCounterNowNs() {
    return static_cast<uint64_t>(std::chrono::duration_cast<std::chrono::nanoseconds>(
        std::chrono::steady_clock::now().time_since_epoch()
    ).count());
}

void addRuntimeCounter(RuntimeCounterId id, uint64_t amount) {
    if (!gRuntimeCountersEnabled) {
        return;
    }
    switch (id) {
        case RuntimeCounterId::RulesVisited: addCounterUnchecked(gRuntimeCounters.rulesVisited, amount); break;
        case RuntimeCounterId::RulesSkippedByMask: addCounterUnchecked(gRuntimeCounters.rulesSkippedByMask, amount); break;
        case RuntimeCounterId::RuleGroupInvocations: addCounterUnchecked(gRuntimeCounters.ruleGroupInvocations, amount); break;
        case RuntimeCounterId::RuleGroupPasses: addCounterUnchecked(gRuntimeCounters.ruleGroupPasses, amount); break;
        case RuntimeCounterId::RuleGroupConfirmationPasses: addCounterUnchecked(gRuntimeCounters.ruleGroupConfirmationPasses, amount); break;
        case RuntimeCounterId::RuleGroupConfirmationRuleVisits: addCounterUnchecked(gRuntimeCounters.ruleGroupConfirmationRuleVisits, amount); break;
        case RuntimeCounterId::CandidateCellsTested: addCounterUnchecked(gRuntimeCounters.candidateCellsTested, amount); break;
        case RuntimeCounterId::PatternTests: addCounterUnchecked(gRuntimeCounters.patternTests, amount); break;
        case RuntimeCounterId::PatternMatches: addCounterUnchecked(gRuntimeCounters.patternMatches, amount); break;
        case RuntimeCounterId::ReplacementsAttempted: addCounterUnchecked(gRuntimeCounters.replacementsAttempted, amount); break;
        case RuntimeCounterId::ReplacementsApplied: addCounterUnchecked(gRuntimeCounters.replacementsApplied, amount); break;
        case RuntimeCounterId::RowScans: addCounterUnchecked(gRuntimeCounters.rowScans, amount); break;
        case RuntimeCounterId::EllipsisScans: addCounterUnchecked(gRuntimeCounters.ellipsisScans, amount); break;
        case RuntimeCounterId::MaskRebuildCalls: addCounterUnchecked(gRuntimeCounters.maskRebuildCalls, amount); break;
        case RuntimeCounterId::MaskRebuildDirtyCalls: addCounterUnchecked(gRuntimeCounters.maskRebuildDirtyCalls, amount); break;
        case RuntimeCounterId::MaskRebuildRows: addCounterUnchecked(gRuntimeCounters.maskRebuildRows, amount); break;
        case RuntimeCounterId::MaskRebuildColumns: addCounterUnchecked(gRuntimeCounters.maskRebuildColumns, amount); break;
        case RuntimeCounterId::CompactTurnNativeCalls: addCounterUnchecked(gRuntimeCounters.compactTurnNativeCalls, amount); break;
        case RuntimeCounterId::CompactTurnBridgeCalls: addCounterUnchecked(gRuntimeCounters.compactTurnBridgeCalls, amount); break;
        case RuntimeCounterId::CompactTurnSetupNs: addCounterUnchecked(gRuntimeCounters.compactTurnSetupNs, amount); break;
        case RuntimeCounterId::CompactTurnEarlyRulesNs: addCounterUnchecked(gRuntimeCounters.compactTurnEarlyRulesNs, amount); break;
        case RuntimeCounterId::CompactTurnMovementNs: addCounterUnchecked(gRuntimeCounters.compactTurnMovementNs, amount); break;
        case RuntimeCounterId::CompactTurnLateRulesNs: addCounterUnchecked(gRuntimeCounters.compactTurnLateRulesNs, amount); break;
        case RuntimeCounterId::CompactTurnWinNs: addCounterUnchecked(gRuntimeCounters.compactTurnWinNs, amount); break;
        case RuntimeCounterId::CompactTurnCanonicalizeNs: addCounterUnchecked(gRuntimeCounters.compactTurnCanonicalizeNs, amount); break;
        case RuntimeCounterId::CompactTurnAgainProbeCalls: addCounterUnchecked(gRuntimeCounters.compactTurnAgainProbeCalls, amount); break;
        case RuntimeCounterId::CompactTurnAgainProbeNs: addCounterUnchecked(gRuntimeCounters.compactTurnAgainProbeNs, amount); break;
        case RuntimeCounterId::CompactTurnBridgeCreateNs: addCounterUnchecked(gRuntimeCounters.compactTurnBridgeCreateNs, amount); break;
        case RuntimeCounterId::CompactTurnBridgeMaterializeNs: addCounterUnchecked(gRuntimeCounters.compactTurnBridgeMaterializeNs, amount); break;
        case RuntimeCounterId::CompactTurnBridgeTurnNs: addCounterUnchecked(gRuntimeCounters.compactTurnBridgeTurnNs, amount); break;
        case RuntimeCounterId::CompactTurnBridgeCopybackNs: addCounterUnchecked(gRuntimeCounters.compactTurnBridgeCopybackNs, amount); break;
        case RuntimeCounterId::CompactTurnRuleMaskPrecheckPasses: addCounterUnchecked(gRuntimeCounters.compactTurnRuleMaskPrecheckPasses, amount); break;
        case RuntimeCounterId::CompactTurnRuleMaskPrecheckFailures: addCounterUnchecked(gRuntimeCounters.compactTurnRuleMaskPrecheckFailures, amount); break;
        case RuntimeCounterId::CompactTurnRuleApplyCalls: addCounterUnchecked(gRuntimeCounters.compactTurnRuleApplyCalls, amount); break;
        case RuntimeCounterId::CompactTurnRuleApplyNoMatch: addCounterUnchecked(gRuntimeCounters.compactTurnRuleApplyNoMatch, amount); break;
        case RuntimeCounterId::CompactTurnRuleApplyChanged: addCounterUnchecked(gRuntimeCounters.compactTurnRuleApplyChanged, amount); break;
        case RuntimeCounterId::CompactTurnRebuildRuleDerivedStateCalls: addCounterUnchecked(gRuntimeCounters.compactTurnRebuildRuleDerivedStateCalls, amount); break;
        case RuntimeCounterId::CompactTurnRebuildRuleDerivedStateObjectsDirty: addCounterUnchecked(gRuntimeCounters.compactTurnRebuildRuleDerivedStateObjectsDirty, amount); break;
        case RuntimeCounterId::CompactTurnRebuildRuleDerivedStateMovementsDirty: addCounterUnchecked(gRuntimeCounters.compactTurnRebuildRuleDerivedStateMovementsDirty, amount); break;
        case RuntimeCounterId::CompactTurnSimpleReplacementFastPathCalls: addCounterUnchecked(gRuntimeCounters.compactTurnSimpleReplacementFastPathCalls, amount); break;
        case RuntimeCounterId::CompactTurnSimpleReplacementFastPathNoops: addCounterUnchecked(gRuntimeCounters.compactTurnSimpleReplacementFastPathNoops, amount); break;
        case RuntimeCounterId::CompactTurnSimpleReplacementFastPathChanges: addCounterUnchecked(gRuntimeCounters.compactTurnSimpleReplacementFastPathChanges, amount); break;
        case RuntimeCounterId::MovementAnchorOverlapCellsScanned: addCounterUnchecked(gRuntimeCounters.movementAnchorOverlapCellsScanned, amount); break;
        case RuntimeCounterId::MovementAnchorCollectionCellsScanned: addCounterUnchecked(gRuntimeCounters.movementAnchorCollectionCellsScanned, amount); break;
        case RuntimeCounterId::MovementAnchorCollectionsUsed: addCounterUnchecked(gRuntimeCounters.movementAnchorCollectionsUsed, amount); break;
        case RuntimeCounterId::MovementAnchorRuntimeMaskBuilds: addCounterUnchecked(gRuntimeCounters.movementAnchorRuntimeMaskBuilds, amount); break;
    }
}

void resetRuntimeCounters() {
    gRuntimeCounters.rulesVisited.store(0, std::memory_order_relaxed);
    gRuntimeCounters.rulesSkippedByMask.store(0, std::memory_order_relaxed);
    gRuntimeCounters.ruleGroupInvocations.store(0, std::memory_order_relaxed);
    gRuntimeCounters.ruleGroupPasses.store(0, std::memory_order_relaxed);
    gRuntimeCounters.ruleGroupConfirmationPasses.store(0, std::memory_order_relaxed);
    gRuntimeCounters.ruleGroupConfirmationRuleVisits.store(0, std::memory_order_relaxed);
    gRuntimeCounters.candidateCellsTested.store(0, std::memory_order_relaxed);
    gRuntimeCounters.patternTests.store(0, std::memory_order_relaxed);
    gRuntimeCounters.patternMatches.store(0, std::memory_order_relaxed);
    gRuntimeCounters.replacementsAttempted.store(0, std::memory_order_relaxed);
    gRuntimeCounters.replacementsApplied.store(0, std::memory_order_relaxed);
    gRuntimeCounters.rowScans.store(0, std::memory_order_relaxed);
    gRuntimeCounters.ellipsisScans.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildCalls.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildDirtyCalls.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildRows.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildColumns.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildObjectRows.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildObjectColumns.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildMovementRows.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildMovementColumns.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildObjectRowCellsScanned.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildObjectColumnCellsScanned.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildMovementRowCellsScanned.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildMovementColumnCellsScanned.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildObjectCountFullRebuilds.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildObjectCountFullRebuildCellsScanned.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildObjectCountIndexRebuilds.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskRebuildObjectCountIndexBitsVisited.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyObjectCellsChanged.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyObjectBitsChanged.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyObjectBitsCleared.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyObjectMarks.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyObjectAddOnlyMarks.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyObjectClearMarks.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyObjectRefcountBitUpdates.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyObjectRefcountFallbacks.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyMovementCellsChanged.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyMovementBitsChanged.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyMovementBitsCleared.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyMovementMarks.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyMovementClearMarks.store(0, std::memory_order_relaxed);
    gRuntimeCounters.maskDirtyMovementLineAllMarks.store(0, std::memory_order_relaxed);
    gRuntimeCounters.specializedRulegroupAttempts.store(0, std::memory_order_relaxed);
    gRuntimeCounters.specializedRulegroupHits.store(0, std::memory_order_relaxed);
    gRuntimeCounters.specializedRulegroupFallbacks.store(0, std::memory_order_relaxed);
    gRuntimeCounters.specializedFullTurnAttempts.store(0, std::memory_order_relaxed);
    gRuntimeCounters.specializedFullTurnHits.store(0, std::memory_order_relaxed);
    gRuntimeCounters.specializedFullTurnFallbacks.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnNativeCalls.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnBridgeCalls.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnSetupNs.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnEarlyRulesNs.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnMovementNs.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnLateRulesNs.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnWinNs.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnCanonicalizeNs.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnAgainProbeCalls.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnAgainProbeNs.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnBridgeCreateNs.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnBridgeMaterializeNs.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnBridgeTurnNs.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnBridgeCopybackNs.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnRuleMaskPrecheckPasses.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnRuleMaskPrecheckFailures.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnRuleApplyCalls.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnRuleApplyNoMatch.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnRuleApplyChanged.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnRebuildRuleDerivedStateCalls.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnRebuildRuleDerivedStateObjectsDirty.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnRebuildRuleDerivedStateMovementsDirty.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnSimpleReplacementFastPathCalls.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnSimpleReplacementFastPathNoops.store(0, std::memory_order_relaxed);
    gRuntimeCounters.compactTurnSimpleReplacementFastPathChanges.store(0, std::memory_order_relaxed);
    gRuntimeCounters.movementAnchorOverlapCellsScanned.store(0, std::memory_order_relaxed);
    gRuntimeCounters.movementAnchorCollectionCellsScanned.store(0, std::memory_order_relaxed);
    gRuntimeCounters.movementAnchorCollectionsUsed.store(0, std::memory_order_relaxed);
    gRuntimeCounters.movementAnchorRuntimeMaskBuilds.store(0, std::memory_order_relaxed);
}

ps_runtime_counters snapshotRuntimeCounters() {
    ps_runtime_counters counters{};
    counters.rules_visited = gRuntimeCounters.rulesVisited.load(std::memory_order_relaxed);
    counters.rules_skipped_by_mask = gRuntimeCounters.rulesSkippedByMask.load(std::memory_order_relaxed);
    counters.rule_group_invocations = gRuntimeCounters.ruleGroupInvocations.load(std::memory_order_relaxed);
    counters.rule_group_passes = gRuntimeCounters.ruleGroupPasses.load(std::memory_order_relaxed);
    counters.rule_group_confirmation_passes = gRuntimeCounters.ruleGroupConfirmationPasses.load(std::memory_order_relaxed);
    counters.rule_group_confirmation_rule_visits = gRuntimeCounters.ruleGroupConfirmationRuleVisits.load(std::memory_order_relaxed);
    counters.candidate_cells_tested = gRuntimeCounters.candidateCellsTested.load(std::memory_order_relaxed);
    counters.pattern_tests = gRuntimeCounters.patternTests.load(std::memory_order_relaxed);
    counters.pattern_matches = gRuntimeCounters.patternMatches.load(std::memory_order_relaxed);
    counters.replacements_attempted = gRuntimeCounters.replacementsAttempted.load(std::memory_order_relaxed);
    counters.replacements_applied = gRuntimeCounters.replacementsApplied.load(std::memory_order_relaxed);
    counters.row_scans = gRuntimeCounters.rowScans.load(std::memory_order_relaxed);
    counters.ellipsis_scans = gRuntimeCounters.ellipsisScans.load(std::memory_order_relaxed);
    counters.mask_rebuild_calls = gRuntimeCounters.maskRebuildCalls.load(std::memory_order_relaxed);
    counters.mask_rebuild_dirty_calls = gRuntimeCounters.maskRebuildDirtyCalls.load(std::memory_order_relaxed);
    counters.mask_rebuild_rows = gRuntimeCounters.maskRebuildRows.load(std::memory_order_relaxed);
    counters.mask_rebuild_columns = gRuntimeCounters.maskRebuildColumns.load(std::memory_order_relaxed);
    counters.mask_rebuild_object_rows = gRuntimeCounters.maskRebuildObjectRows.load(std::memory_order_relaxed);
    counters.mask_rebuild_object_columns = gRuntimeCounters.maskRebuildObjectColumns.load(std::memory_order_relaxed);
    counters.mask_rebuild_movement_rows = gRuntimeCounters.maskRebuildMovementRows.load(std::memory_order_relaxed);
    counters.mask_rebuild_movement_columns = gRuntimeCounters.maskRebuildMovementColumns.load(std::memory_order_relaxed);
    counters.mask_rebuild_object_row_cells_scanned = gRuntimeCounters.maskRebuildObjectRowCellsScanned.load(std::memory_order_relaxed);
    counters.mask_rebuild_object_column_cells_scanned = gRuntimeCounters.maskRebuildObjectColumnCellsScanned.load(std::memory_order_relaxed);
    counters.mask_rebuild_movement_row_cells_scanned = gRuntimeCounters.maskRebuildMovementRowCellsScanned.load(std::memory_order_relaxed);
    counters.mask_rebuild_movement_column_cells_scanned = gRuntimeCounters.maskRebuildMovementColumnCellsScanned.load(std::memory_order_relaxed);
    counters.mask_rebuild_object_count_full_rebuilds = gRuntimeCounters.maskRebuildObjectCountFullRebuilds.load(std::memory_order_relaxed);
    counters.mask_rebuild_object_count_full_rebuild_cells_scanned = gRuntimeCounters.maskRebuildObjectCountFullRebuildCellsScanned.load(std::memory_order_relaxed);
    counters.mask_rebuild_object_count_index_rebuilds = gRuntimeCounters.maskRebuildObjectCountIndexRebuilds.load(std::memory_order_relaxed);
    counters.mask_rebuild_object_count_index_bits_visited = gRuntimeCounters.maskRebuildObjectCountIndexBitsVisited.load(std::memory_order_relaxed);
    counters.mask_dirty_object_cells_changed = gRuntimeCounters.maskDirtyObjectCellsChanged.load(std::memory_order_relaxed);
    counters.mask_dirty_object_bits_changed = gRuntimeCounters.maskDirtyObjectBitsChanged.load(std::memory_order_relaxed);
    counters.mask_dirty_object_bits_cleared = gRuntimeCounters.maskDirtyObjectBitsCleared.load(std::memory_order_relaxed);
    counters.mask_dirty_object_marks = gRuntimeCounters.maskDirtyObjectMarks.load(std::memory_order_relaxed);
    counters.mask_dirty_object_add_only_marks = gRuntimeCounters.maskDirtyObjectAddOnlyMarks.load(std::memory_order_relaxed);
    counters.mask_dirty_object_clear_marks = gRuntimeCounters.maskDirtyObjectClearMarks.load(std::memory_order_relaxed);
    counters.mask_dirty_object_refcount_bit_updates = gRuntimeCounters.maskDirtyObjectRefcountBitUpdates.load(std::memory_order_relaxed);
    counters.mask_dirty_object_refcount_fallbacks = gRuntimeCounters.maskDirtyObjectRefcountFallbacks.load(std::memory_order_relaxed);
    counters.mask_dirty_movement_cells_changed = gRuntimeCounters.maskDirtyMovementCellsChanged.load(std::memory_order_relaxed);
    counters.mask_dirty_movement_bits_changed = gRuntimeCounters.maskDirtyMovementBitsChanged.load(std::memory_order_relaxed);
    counters.mask_dirty_movement_bits_cleared = gRuntimeCounters.maskDirtyMovementBitsCleared.load(std::memory_order_relaxed);
    counters.mask_dirty_movement_marks = gRuntimeCounters.maskDirtyMovementMarks.load(std::memory_order_relaxed);
    counters.mask_dirty_movement_clear_marks = gRuntimeCounters.maskDirtyMovementClearMarks.load(std::memory_order_relaxed);
    counters.mask_dirty_movement_line_all_marks = gRuntimeCounters.maskDirtyMovementLineAllMarks.load(std::memory_order_relaxed);
    counters.specialized_rulegroup_attempts = gRuntimeCounters.specializedRulegroupAttempts.load(std::memory_order_relaxed);
    counters.specialized_rulegroup_hits = gRuntimeCounters.specializedRulegroupHits.load(std::memory_order_relaxed);
    counters.specialized_rulegroup_fallbacks = gRuntimeCounters.specializedRulegroupFallbacks.load(std::memory_order_relaxed);
    counters.compiled_rule_group_attempts = counters.specialized_rulegroup_attempts;
    counters.compiled_rule_group_hits = counters.specialized_rulegroup_hits;
    counters.compiled_rule_group_fallbacks = counters.specialized_rulegroup_fallbacks;
    counters.specialized_full_turn_attempts = gRuntimeCounters.specializedFullTurnAttempts.load(std::memory_order_relaxed);
    counters.specialized_full_turn_hits = gRuntimeCounters.specializedFullTurnHits.load(std::memory_order_relaxed);
    counters.specialized_full_turn_fallbacks = gRuntimeCounters.specializedFullTurnFallbacks.load(std::memory_order_relaxed);
    counters.compiled_tick_attempts = counters.specialized_full_turn_attempts;
    counters.compiled_tick_hits = counters.specialized_full_turn_hits;
    counters.compiled_tick_fallbacks = counters.specialized_full_turn_fallbacks;
    counters.compact_turn_native_calls = gRuntimeCounters.compactTurnNativeCalls.load(std::memory_order_relaxed);
    counters.compact_turn_bridge_calls = gRuntimeCounters.compactTurnBridgeCalls.load(std::memory_order_relaxed);
    counters.compact_turn_setup_ns = gRuntimeCounters.compactTurnSetupNs.load(std::memory_order_relaxed);
    counters.compact_turn_early_rules_ns = gRuntimeCounters.compactTurnEarlyRulesNs.load(std::memory_order_relaxed);
    counters.compact_turn_movement_ns = gRuntimeCounters.compactTurnMovementNs.load(std::memory_order_relaxed);
    counters.compact_turn_late_rules_ns = gRuntimeCounters.compactTurnLateRulesNs.load(std::memory_order_relaxed);
    counters.compact_turn_win_ns = gRuntimeCounters.compactTurnWinNs.load(std::memory_order_relaxed);
    counters.compact_turn_canonicalize_ns = gRuntimeCounters.compactTurnCanonicalizeNs.load(std::memory_order_relaxed);
    counters.compact_turn_again_probe_calls = gRuntimeCounters.compactTurnAgainProbeCalls.load(std::memory_order_relaxed);
    counters.compact_turn_again_probe_ns = gRuntimeCounters.compactTurnAgainProbeNs.load(std::memory_order_relaxed);
    counters.compact_turn_bridge_create_ns = gRuntimeCounters.compactTurnBridgeCreateNs.load(std::memory_order_relaxed);
    counters.compact_turn_bridge_materialize_ns = gRuntimeCounters.compactTurnBridgeMaterializeNs.load(std::memory_order_relaxed);
    counters.compact_turn_bridge_turn_ns = gRuntimeCounters.compactTurnBridgeTurnNs.load(std::memory_order_relaxed);
    counters.compact_turn_bridge_copyback_ns = gRuntimeCounters.compactTurnBridgeCopybackNs.load(std::memory_order_relaxed);
    counters.compact_turn_rule_mask_precheck_passes = gRuntimeCounters.compactTurnRuleMaskPrecheckPasses.load(std::memory_order_relaxed);
    counters.compact_turn_rule_mask_precheck_failures = gRuntimeCounters.compactTurnRuleMaskPrecheckFailures.load(std::memory_order_relaxed);
    counters.compact_turn_rule_apply_calls = gRuntimeCounters.compactTurnRuleApplyCalls.load(std::memory_order_relaxed);
    counters.compact_turn_rule_apply_no_match = gRuntimeCounters.compactTurnRuleApplyNoMatch.load(std::memory_order_relaxed);
    counters.compact_turn_rule_apply_changed = gRuntimeCounters.compactTurnRuleApplyChanged.load(std::memory_order_relaxed);
    counters.compact_turn_rebuild_rule_derived_state_calls = gRuntimeCounters.compactTurnRebuildRuleDerivedStateCalls.load(std::memory_order_relaxed);
    counters.compact_turn_rebuild_rule_derived_state_objects_dirty = gRuntimeCounters.compactTurnRebuildRuleDerivedStateObjectsDirty.load(std::memory_order_relaxed);
    counters.compact_turn_rebuild_rule_derived_state_movements_dirty = gRuntimeCounters.compactTurnRebuildRuleDerivedStateMovementsDirty.load(std::memory_order_relaxed);
    counters.compact_turn_simple_replacement_fast_path_calls = gRuntimeCounters.compactTurnSimpleReplacementFastPathCalls.load(std::memory_order_relaxed);
    counters.compact_turn_simple_replacement_fast_path_noops = gRuntimeCounters.compactTurnSimpleReplacementFastPathNoops.load(std::memory_order_relaxed);
    counters.compact_turn_simple_replacement_fast_path_changes = gRuntimeCounters.compactTurnSimpleReplacementFastPathChanges.load(std::memory_order_relaxed);
    counters.movement_anchor_overlap_cells_scanned = gRuntimeCounters.movementAnchorOverlapCellsScanned.load(std::memory_order_relaxed);
    counters.movement_anchor_collection_cells_scanned = gRuntimeCounters.movementAnchorCollectionCellsScanned.load(std::memory_order_relaxed);
    counters.movement_anchor_collections_used = gRuntimeCounters.movementAnchorCollectionsUsed.load(std::memory_order_relaxed);
    counters.movement_anchor_runtime_mask_builds = gRuntimeCounters.movementAnchorRuntimeMaskBuilds.load(std::memory_order_relaxed);
    return counters;
}

namespace {

std::string maskInternKey(const MaskWord* words, size_t wordCount) {
    std::string key;
    const uint32_t width = static_cast<uint32_t>(wordCount);
    key.resize(sizeof(width) + wordCount * sizeof(MaskWord));
    std::memcpy(key.data(), &width, sizeof(width));
    if (wordCount > 0) {
        std::memcpy(key.data() + sizeof(width), words, wordCount * sizeof(MaskWord));
    }
    return key;
}

MaskInternTable* activeMaskInternTable(Game& game);

} // namespace

struct MaskInternTable {
    Game* game = nullptr;
    MaskInternTable* previous = nullptr;
    std::unordered_map<std::string, MaskOffset> offsets;
};

namespace {

thread_local MaskInternTable* gActiveMaskInternTable = nullptr;

void seedMaskInternWidth(Game& game, MaskInternTable& table, uint32_t wordCount) {
    if (wordCount == 0) {
        return;
    }
    const size_t width = static_cast<size_t>(wordCount);
    if (game.maskArena.size() < width) {
        return;
    }
    for (size_t offset = 0; offset + width <= game.maskArena.size(); ++offset) {
        table.offsets.try_emplace(
            maskInternKey(game.maskArena.data() + offset, width),
            static_cast<MaskOffset>(offset)
        );
    }
}

MaskInternTable* activeMaskInternTable(Game& game) {
    for (MaskInternTable* table = gActiveMaskInternTable; table != nullptr; table = table->previous) {
        if (table->game == &game) {
            return table;
        }
    }
    return nullptr;
}

} // namespace

ScopedMaskInterner::ScopedMaskInterner(Game& game, MaskInternSeed seed)
    : game_(game),
      table_(std::make_unique<MaskInternTable>()) {
    table_->game = &game_;
    table_->previous = gActiveMaskInternTable;
    gActiveMaskInternTable = table_.get();

    if (seed == MaskInternSeed::ExistingArena) {
        seedMaskInternWidth(game_, *table_, game_.wordCount);
        if (game_.movementWordCount != game_.wordCount) {
            seedMaskInternWidth(game_, *table_, game_.movementWordCount);
        }
    }
}

ScopedMaskInterner::~ScopedMaskInterner() {
    if (gActiveMaskInternTable == table_.get()) {
        gActiveMaskInternTable = table_->previous;
        return;
    }
    for (MaskInternTable* table = gActiveMaskInternTable; table != nullptr; table = table->previous) {
        if (table->previous == table_.get()) {
            table->previous = table_->previous;
            return;
        }
    }
}

MaskOffset storeMaskWords(Game& game, const MaskVector& words) {
    const MaskOffset offset = static_cast<MaskOffset>(game.maskArena.size());
    MaskInternTable* table = activeMaskInternTable(game);
    if (table == nullptr) {
        game.maskArena.insert(game.maskArena.end(), words.begin(), words.end());
        return offset;
    }

    std::string key = maskInternKey(words.data(), words.size());
    if (const auto existing = table->offsets.find(key); existing != table->offsets.end()) {
        return existing->second;
    }
    game.maskArena.insert(game.maskArena.end(), words.begin(), words.end());
    table->offsets.emplace(std::move(key), offset);
    return offset;
}

} // namespace puzzlescript
