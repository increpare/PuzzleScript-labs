#include "solver/static_analysis.hpp"

#include <algorithm>
#include <cstdlib>
#include <iostream>

namespace puzzlescript::solver {
namespace {

const MaskWord* maskPtr(const Game& game, MaskOffset offset) {
    if (offset == kNullMaskOffset || static_cast<size_t>(offset) >= game.maskArena.size()) {
        return nullptr;
    }
    return &game.maskArena[static_cast<size_t>(offset)];
}

bool hasBits(const MaskWord* mask, uint32_t wordCount) {
    if (mask == nullptr) {
        return false;
    }
    for (uint32_t word = 0; word < wordCount; ++word) {
        if (mask[word] != 0) {
            return true;
        }
    }
    return false;
}

bool maskHasObject(const Game& game, const MaskWord* mask, int32_t objectId) {
    if (mask == nullptr || objectId < 0) {
        return false;
    }
    const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
    if (word >= game.wordCount) {
        return false;
    }
    return (mask[word] & maskBit(static_cast<uint32_t>(objectId))) != 0;
}

void traceWrittenObject(const Game& game, int32_t objectId, const char* reason) {
    const char* traceName = std::getenv("PS_TRACE_STATIC_WRITTEN_OBJECT");
    if (traceName == nullptr
        || objectId < 0
        || objectId >= game.objectCount
        || game.objectsById[static_cast<size_t>(objectId)].name != traceName) {
        return;
    }
    std::cerr << "static-write object="
              << game.objectsById[static_cast<size_t>(objectId)].name
              << " id=" << objectId
              << " layer=" << game.objectsById[static_cast<size_t>(objectId)].layer
              << " reason=" << reason << "\n";
}

int32_t canonicalObjectIdByName(const Game& game, const std::string& name) {
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        const auto& object = game.objectsById[static_cast<size_t>(objectId)];
        if (object.name == name && object.layer >= 0) {
            return objectId;
        }
    }
    return -1;
}

int32_t movementLayerBits(const Game& game, const MaskWord* mask, int32_t layer) {
    if (mask == nullptr || layer < 0) {
        return 0;
    }
    const int32_t shift = 5 * layer;
    const int32_t word = shift / static_cast<int32_t>(kMaskWordBits);
    const int32_t bit = shift & static_cast<int32_t>(kMaskWordBitMask);
    MaskWordUnsigned result = 0;
    if (word < static_cast<int32_t>(game.movementWordCount)) {
        result = static_cast<MaskWordUnsigned>(mask[static_cast<size_t>(word)]) >> bit;
    }
    if (bit > static_cast<int32_t>(kMaskWordBits - 5U)
        && word + 1 < static_cast<int32_t>(game.movementWordCount)) {
        result |= static_cast<MaskWordUnsigned>(mask[static_cast<size_t>(word + 1)])
            << (kMaskWordBits - bit);
    }
    return static_cast<int32_t>(result & 0x1f);
}

bool objectCanCoexistWithObject(const Game& game, int32_t objectId, int32_t candidateId) {
    if (objectId == candidateId) {
        return true;
    }
    if (objectId < 0
        || candidateId < 0
        || objectId >= game.objectCount
        || candidateId >= game.objectCount) {
        return true;
    }
    const int32_t objectLayer = game.objectsById[static_cast<size_t>(objectId)].layer;
    const int32_t candidateLayer = game.objectsById[static_cast<size_t>(candidateId)].layer;
    return objectLayer < 0 || candidateLayer < 0 || objectLayer != candidateLayer;
}

bool maskHasCoexistingObject(const Game& game, const MaskWord* mask, int32_t objectId) {
    if (mask == nullptr) {
        return false;
    }
    for (int32_t candidateId = 0; candidateId < game.objectCount; ++candidateId) {
        if (maskHasObject(game, mask, candidateId)
            && objectCanCoexistWithObject(game, objectId, candidateId)) {
            return true;
        }
    }
    return false;
}

bool patternAnyObjectMaskHasObject(const Game& game, const Pattern& pattern, int32_t objectId) {
    for (uint32_t entry = 0; entry < pattern.anyObjectsCount; ++entry) {
        const MaskWord* anyMask =
            maskPtr(game, game.anyObjectOffsets[pattern.anyObjectsFirst + entry]);
        if (maskHasObject(game, anyMask, objectId)) {
            return true;
        }
    }
    return false;
}

bool patternHasObjectTerms(const Pattern& pattern) {
    return pattern.kind == Pattern::Kind::CellPattern
        && (pattern.hasObjectsPresent || pattern.anyObjectsCount > 0);
}

bool patternCanContainObject(const Game& game, const Pattern& pattern, int32_t objectId) {
    if (pattern.kind == Pattern::Kind::Ellipsis || objectId < 0 || objectId >= game.objectCount) {
        return true;
    }
    const MaskWord* objectsMissing = maskPtr(game, pattern.objectsMissing);
    if (maskHasObject(game, objectsMissing, objectId)) {
        return false;
    }
    const MaskWord* objectsPresent = maskPtr(game, pattern.objectsPresent);
    for (int32_t presentId = 0; presentId < game.objectCount; ++presentId) {
        if (maskHasObject(game, objectsPresent, presentId)
            && !objectCanCoexistWithObject(game, objectId, presentId)) {
            return false;
        }
    }
    for (uint32_t entry = 0; entry < pattern.anyObjectsCount; ++entry) {
        const MaskWord* anyMask =
            maskPtr(game, game.anyObjectOffsets[pattern.anyObjectsFirst + entry]);
        if (!maskHasCoexistingObject(game, anyMask, objectId)) {
            return false;
        }
    }
    return true;
}

void addPossibleSetsToWrittenObjects(
    const Game& game,
    const Pattern& pattern,
    const MaskWord* objectsSet,
    MaskVector& writtenObjects,
    bool randomSet) {
    if (objectsSet == nullptr) {
        return;
    }
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        if (!maskHasObject(game, objectsSet, objectId)) {
            continue;
        }
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        if (word >= game.wordCount) {
            continue;
        }
        if (!randomSet && maskHasObject(game, maskPtr(game, pattern.objectsPresent), objectId)) {
            continue;
        }
        traceWrittenObject(game, objectId, randomSet ? "random-set" : "set");
        writtenObjects[word] |= maskBit(static_cast<uint32_t>(objectId));
    }
}

void addLayerOverwriteClearsToWrittenObjects(
    const Game& game,
    const Pattern& pattern,
    const MaskWord* objectsSet,
    MaskVector& writtenObjects,
    int32_t lineNumber) {
    if (objectsSet == nullptr) {
        return;
    }
    for (int32_t createdId = 0; createdId < game.objectCount; ++createdId) {
        if (!maskHasObject(game, objectsSet, createdId)) {
            continue;
        }
        const int32_t layer = game.objectsById[static_cast<size_t>(createdId)].layer;
        if (layer < 0) {
            continue;
        }
        std::vector<int32_t> layerObjectIds;
        if (static_cast<size_t>(layer) < game.collisionLayers.size()) {
            for (const auto& name : game.collisionLayers[static_cast<size_t>(layer)]) {
                const int32_t objectId = canonicalObjectIdByName(game, name);
                if (objectId >= 0
                    && game.objectsById[static_cast<size_t>(objectId)].layer == layer
                    && std::find(layerObjectIds.begin(), layerObjectIds.end(), objectId)
                        == layerObjectIds.end()) {
                    layerObjectIds.push_back(objectId);
                }
            }
        }
        if (layerObjectIds.empty()) {
            for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
                if (game.objectsById[static_cast<size_t>(objectId)].layer == layer) {
                    layerObjectIds.push_back(objectId);
                }
            }
        }
        for (const int32_t objectId : layerObjectIds) {
            if (objectId == createdId
                || maskHasObject(game, objectsSet, objectId)
                || patternAnyObjectMaskHasObject(game, pattern, objectId)
                || !patternCanContainObject(game, pattern, objectId)) {
                continue;
            }
            const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
            if (word < game.wordCount) {
                const std::string reason = "layer-overwrite created="
                    + game.objectsById[static_cast<size_t>(createdId)].name
                    + " line=" + std::to_string(lineNumber);
                traceWrittenObject(game, objectId, reason.c_str());
                writtenObjects[word] |= maskBit(static_cast<uint32_t>(objectId));
            }
        }
    }
}

void addPossibleClearsToWrittenObjects(
    const Game& game,
    const Pattern& pattern,
    const MaskWord* objectsClear,
    const MaskWord* objectsSet,
    const MaskWord* rhsPropertyPreserveMask,
    MaskVector& writtenObjects) {
    if (objectsClear == nullptr) {
        return;
    }
    const MaskWord* objectsMissing = maskPtr(game, pattern.objectsMissing);
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        if (!maskHasObject(game, objectsClear, objectId)
            || maskHasObject(game, objectsSet, objectId)
            || maskHasObject(game, objectsMissing, objectId)
            || maskHasObject(game, rhsPropertyPreserveMask, objectId)) {
            continue;
        }
        const bool explicitlyPresent =
            maskHasObject(game, maskPtr(game, pattern.objectsPresent), objectId);
        if (!explicitlyPresent && !patternCanContainObject(game, pattern, objectId)) {
            continue;
        }
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        if (word < game.wordCount) {
            traceWrittenObject(game, objectId, "clear");
            writtenObjects[word] |= maskBit(static_cast<uint32_t>(objectId));
        }
    }
}

void addPossibleMovementLayerMentionToObjects(
    const Game& game,
    const Pattern& pattern,
    int32_t layer,
    MaskVector& movementMentionedObjects,
    const MaskWord* rhsPropertyPreserveMask = nullptr) {
    if (layer < 0) {
        return;
    }
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        if (game.objectsById[static_cast<size_t>(objectId)].layer != layer
            || maskHasObject(game, rhsPropertyPreserveMask, objectId)
            || !patternCanContainObject(game, pattern, objectId)) {
            continue;
        }
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        if (word < game.wordCount) {
            movementMentionedObjects[word] |= maskBit(static_cast<uint32_t>(objectId));
        }
    }
}

void addPossibleMovementMentionToObjects(
    const Game& game,
    const Pattern& pattern,
    const MaskWord* movements,
    MaskVector& movementMentionedObjects,
    const MaskWord* rhsPropertyPreserveMask = nullptr) {
    if (movements == nullptr) {
        return;
    }
    for (int32_t layer = 0; layer < game.layerCount; ++layer) {
        if (movementLayerBits(game, movements, layer) == 0) {
            continue;
        }
        addPossibleMovementLayerMentionToObjects(
            game,
            pattern,
            layer,
            movementMentionedObjects,
            rhsPropertyPreserveMask);
    }
}

void addMovementLayerMentionForObjectMask(
    const Game& game,
    const MaskWord* objects,
    const MaskWord* movements,
    MaskVector& movementMentionedObjects) {
    if (objects == nullptr || movements == nullptr) {
        return;
    }
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        if (!maskHasObject(game, objects, objectId)) {
            continue;
        }
        const int32_t layer = game.objectsById[static_cast<size_t>(objectId)].layer;
        if (layer < 0 || movementLayerBits(game, movements, layer) == 0) {
            continue;
        }
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        if (word < game.wordCount) {
            movementMentionedObjects[word] |= maskBit(static_cast<uint32_t>(objectId));
        }
    }
}

bool replacementPreservesMovementForObject(
    const Game& game,
    const Pattern& pattern,
    const MaskWord* objectsSet,
    const MaskWord* movementsTouched,
    const MaskWord* movementsSet,
    const MaskWord* movementsClear,
    const MaskWord* movementsLayerMask,
    int32_t objectId) {
    if (objectsSet == nullptr
        || !maskHasObject(game, objectsSet, objectId)
        || !maskHasObject(game, maskPtr(game, pattern.objectsPresent), objectId)) {
        return false;
    }
    const int32_t layer = game.objectsById[static_cast<size_t>(objectId)].layer;
    if (layer < 0) {
        return false;
    }
    const int32_t presentBits = movementLayerBits(game, maskPtr(game, pattern.movementsPresent), layer);
    const int32_t setBits = movementLayerBits(game, movementsSet, layer);
    const int32_t clearBits =
        movementLayerBits(game, movementsClear, layer)
        | movementLayerBits(game, movementsLayerMask, layer);
    if (presentBits == 0) {
        constexpr int32_t kAllMovementBits = 0x1f;
        const int32_t touchedBits = movementLayerBits(game, movementsTouched, layer);
        const int32_t missingBits =
            movementLayerBits(game, maskPtr(game, pattern.movementsMissing), layer);
        return (touchedBits & kAllMovementBits) == kAllMovementBits
            && (missingBits & kAllMovementBits) == kAllMovementBits
            && setBits == 0
            && (clearBits & kAllMovementBits) == kAllMovementBits;
    }
    return setBits == presentBits && (clearBits & presentBits) == presentBits;
}

bool replacementPreservesMovementForLayer(
    const Game& game,
    const Pattern& pattern,
    const MaskWord* movementsTouched,
    const MaskWord* movementsSet,
    const MaskWord* movementsClear,
    const MaskWord* movementsLayerMask,
    int32_t layer) {
    if (layer < 0) {
        return false;
    }
    const int32_t presentBits = movementLayerBits(game, maskPtr(game, pattern.movementsPresent), layer);
    const int32_t touchedBits = movementLayerBits(game, movementsTouched, layer);
    const int32_t setBits = movementLayerBits(game, movementsSet, layer);
    const int32_t clearBits =
        movementLayerBits(game, movementsClear, layer)
        | movementLayerBits(game, movementsLayerMask, layer);
    return touchedBits != 0
        && presentBits != 0
        && setBits == presentBits
        && (clearBits & presentBits) == presentBits;
}

bool layerCoupledReplacementPreservesPositiveMovement(
    const Game& game,
    const LayerCoupledMovementReplacement& coupled,
    const LayerCoupledMovementLayerTerm& layerTerm) {
    if (!coupled.hasReplacementMovementMask) {
        return false;
    }
    const int32_t replacementBits = coupled.replacementMovementMask & 0x0f;
    if (replacementBits == 0) {
        return false;
    }
    const int32_t presentBits =
        movementLayerBits(game, maskPtr(game, layerTerm.movementsPresent), layerTerm.layerIndex) & 0x0f;
    return presentBits == replacementBits;
}

bool patternHasConflictingPresentObjectsOnLayer(
    const Game& game,
    const Pattern& pattern,
    int32_t layer);

void addMovementLayerMentionForObjectMaskRespectingPreservedMovement(
    const Game& game,
    const Pattern& pattern,
    const MaskWord* objects,
    const MaskWord* movements,
    const MaskWord* movementsSet,
    const MaskWord* movementsClear,
    const MaskWord* movementsLayerMask,
    MaskVector& movementMentionedObjects,
    const MaskWord* rhsPropertyPreserveMask = nullptr) {
    if (objects == nullptr || movements == nullptr) {
        return;
    }
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        if (!maskHasObject(game, objects, objectId)) {
            continue;
        }
        if (maskHasObject(game, rhsPropertyPreserveMask, objectId)) {
            continue;
        }
        const int32_t layer = game.objectsById[static_cast<size_t>(objectId)].layer;
        if (layer < 0 || movementLayerBits(game, movements, layer) == 0) {
            continue;
        }
        constexpr int32_t kActionMovementBit = 0x10;
        if ((movementLayerBits(game, movementsSet, layer) & kActionMovementBit) != 0
            && patternHasConflictingPresentObjectsOnLayer(game, pattern, layer)) {
            continue;
        }
        if (replacementPreservesMovementForObject(
                game,
                pattern,
                objects,
                movements,
                movementsSet,
                movementsClear,
                movementsLayerMask,
                objectId)) {
            continue;
        }
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        if (word < game.wordCount) {
            movementMentionedObjects[word] |= maskBit(static_cast<uint32_t>(objectId));
        }
    }
}

bool objectMaskTouchesLayer(const Game& game, const MaskWord* objects, int32_t layer) {
    if (objects == nullptr || layer < 0) {
        return false;
    }
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        if (game.objectsById[static_cast<size_t>(objectId)].layer == layer
            && maskHasObject(game, objects, objectId)) {
            return true;
        }
    }
    return false;
}

bool patternHasConflictingPresentObjectsOnLayer(
    const Game& game,
    const Pattern& pattern,
    int32_t layer) {
    if (pattern.kind != Pattern::Kind::CellPattern || layer < 0) {
        return false;
    }
    const MaskWord* objectsPresent = maskPtr(game, pattern.objectsPresent);
    bool seen = false;
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        if (!maskHasObject(game, objectsPresent, objectId)
            || game.objectsById[static_cast<size_t>(objectId)].layer != layer) {
            continue;
        }
        if (seen) {
            return true;
        }
        seen = true;
    }
    return false;
}

MaskVector positiveMovementMask(const Game& game, const MaskWord* movements) {
    MaskVector positive(static_cast<size_t>(game.movementWordCount), 0);
    if (movements == nullptr) {
        return positive;
    }
    constexpr int32_t kCardinalMovementBits = 0x0f;
    for (int32_t layer = 0; layer < game.layerCount; ++layer) {
        const int32_t bits = movementLayerBits(game, movements, layer) & kCardinalMovementBits;
        if (bits == 0) {
            continue;
        }
        const int32_t shift = 5 * layer;
        const int32_t word = shift / static_cast<int32_t>(kMaskWordBits);
        const int32_t bit = shift & static_cast<int32_t>(kMaskWordBitMask);
        if (word < static_cast<int32_t>(positive.size())) {
            positive[static_cast<size_t>(word)] |=
                static_cast<MaskWord>(static_cast<MaskWordUnsigned>(bits) << bit);
        }
        if (bit > static_cast<int32_t>(kMaskWordBits - 5U)
            && word + 1 < static_cast<int32_t>(positive.size())) {
            positive[static_cast<size_t>(word + 1)] |=
                static_cast<MaskWord>(
                    static_cast<MaskWordUnsigned>(bits) >> (kMaskWordBits - bit));
        }
    }
    return positive;
}

void addReplacementMovementMentionToObjects(
    const Game& game,
    const Pattern& pattern,
    const MaskWord* objectsSet,
    const MaskWord* objectsClear,
    const MaskWord* movements,
    const MaskWord* movementsSet,
    const MaskWord* movementsClear,
    const MaskWord* movementsLayerMask,
    MaskVector& movementMentionedObjects,
    const MaskWord* rhsPropertyPreserveMask = nullptr) {
    if (movements == nullptr) {
        return;
    }
    if (hasBits(objectsSet, game.wordCount)) {
        addMovementLayerMentionForObjectMaskRespectingPreservedMovement(
            game,
            pattern,
            objectsSet,
            movements,
            movementsSet,
            movementsClear,
            movementsLayerMask,
            movementMentionedObjects,
            rhsPropertyPreserveMask);
    }
    if (hasBits(objectsClear, game.wordCount)) {
        for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
            if (!maskHasObject(game, objectsClear, objectId)
                || maskHasObject(game, rhsPropertyPreserveMask, objectId)
                || !patternCanContainObject(game, pattern, objectId)) {
                continue;
            }
            const int32_t layer = game.objectsById[static_cast<size_t>(objectId)].layer;
            if (layer < 0
                || movementLayerBits(game, movements, layer) == 0
                || objectMaskTouchesLayer(game, objectsSet, layer)) {
                continue;
            }
            const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
            if (word < game.wordCount) {
                movementMentionedObjects[word] |= maskBit(static_cast<uint32_t>(objectId));
            }
        }
    }
    if (patternHasObjectTerms(pattern)) {
        for (int32_t layer = 0; layer < game.layerCount; ++layer) {
            if (movementLayerBits(game, movements, layer) == 0
                || objectMaskTouchesLayer(game, objectsSet, layer)
                || objectMaskTouchesLayer(game, objectsClear, layer)) {
                continue;
            }
            if (replacementPreservesMovementForLayer(
                    game,
                    pattern,
                    movements,
                    movementsSet,
                    movementsClear,
                    movementsLayerMask,
                    layer)) {
                continue;
            }
            addPossibleMovementLayerMentionToObjects(
                game,
                pattern,
                layer,
                movementMentionedObjects,
                rhsPropertyPreserveMask);
        }
    }
}

void addObjectMaskToMovementMentions(
    const Game& game,
    const MaskWord* objects,
    MaskVector& movementMentionedObjects) {
    if (objects == nullptr) {
        return;
    }
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        if (!maskHasObject(game, objects, objectId)) {
            continue;
        }
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        if (word < game.wordCount) {
            movementMentionedObjects[word] |= maskBit(static_cast<uint32_t>(objectId));
        }
    }
}

void addObjectToWrittenObjects(
    const Game& game,
    int32_t objectId,
    MaskVector& writtenObjects,
    const char* reason = "object-helper") {
    if (objectId < 0 || objectId >= game.objectCount) {
        return;
    }
    const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
    if (word < game.wordCount) {
        traceWrittenObject(game, objectId, reason);
        writtenObjects[word] |= maskBit(static_cast<uint32_t>(objectId));
    }
}

void addObjectToMovementMentions(
    const Game& game,
    int32_t objectId,
    MaskVector& movementMentionedObjects) {
    if (objectId < 0 || objectId >= game.objectCount) {
        return;
    }
    const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
    if (word < game.wordCount) {
        movementMentionedObjects[word] |= maskBit(static_cast<uint32_t>(objectId));
    }
}

void orMaskInto(MaskVector& dest, const MaskVector& src) {
    const size_t n = std::min(dest.size(), src.size());
    for (size_t word = 0; word < n; ++word) {
        dest[word] |= src[word];
    }
}

void orMaskPtrInto(MaskVector& dest, const MaskWord* src, uint32_t wordCount) {
    if (src == nullptr) {
        return;
    }
    const size_t n = std::min(dest.size(), static_cast<size_t>(wordCount));
    for (size_t word = 0; word < n; ++word) {
        dest[word] |= src[word];
    }
}

void andMaskInto(MaskVector& dest, const MaskVector& src) {
    const size_t n = dest.size();
    for (size_t word = 0; word < n; ++word) {
        dest[word] &= (word < src.size()) ? src[word] : MaskWord{0};
    }
}

bool masksOverlap(const MaskWord* lhs, const MaskWord* rhs, uint32_t wordCount) {
    if (lhs == nullptr || rhs == nullptr) {
        return false;
    }
    for (uint32_t word = 0; word < wordCount; ++word) {
        if ((lhs[word] & rhs[word]) != 0) {
            return true;
        }
    }
    return false;
}

bool maskVectorOverlapsPtr(
    const MaskVector& lhs,
    const MaskWord* rhs,
    uint32_t wordCount) {
    if (rhs == nullptr) {
        return false;
    }
    const size_t n = std::min(lhs.size(), static_cast<size_t>(wordCount));
    for (size_t word = 0; word < n; ++word) {
        if ((lhs[word] & rhs[word]) != 0) {
            return true;
        }
    }
    return false;
}

bool maskVectorHasObject(const MaskVector& mask, int32_t objectId) {
    if (objectId < 0) {
        return false;
    }
    const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
    return word < mask.size()
        && (mask[static_cast<size_t>(word)] & maskBit(static_cast<uint32_t>(objectId))) != 0;
}

void addObjectToMask(const Game& game, int32_t objectId, MaskVector& mask) {
    if (objectId < 0 || objectId >= game.objectCount) {
        return;
    }
    const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
    if (word < mask.size()) {
        mask[static_cast<size_t>(word)] |= maskBit(static_cast<uint32_t>(objectId));
    }
}

void addObjectsOnMovementLayers(
    const Game& game,
    const MaskWord* movements,
    MaskVector& objects) {
    if (movements == nullptr) {
        return;
    }
    for (int32_t layer = 0; layer < game.layerCount; ++layer) {
        if (movementLayerBits(game, movements, layer) == 0) {
            continue;
        }
        for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
            if (game.objectsById[static_cast<size_t>(objectId)].layer == layer) {
                addObjectToMask(game, objectId, objects);
            }
        }
    }
}

MaskVector ruleReadObjectsForCosmeticPropagation(const Game& game, const Rule& rule) {
    MaskVector objects(game.wordCount, 0);
    if (rule.hasReadObjects) {
        orMaskPtrInto(objects, maskPtr(game, rule.readObjects), game.wordCount);
    }
    if (rule.hasReadMovements) {
        addObjectsOnMovementLayers(game, maskPtr(game, rule.readMovements), objects);
    }
    for (const PropertyBinding& binding : rule.propertyBindings) {
        for (const PropertyAlias& alias : binding.aliases) {
            addObjectToMask(game, alias.objectId, objects);
        }
    }
    return objects;
}

MaskVector ruleMovementWriteObjects(const Game& game, const Rule& rule) {
    MaskVector objects(game.wordCount, 0);
    if (rule.hasWriteMovements) {
        addObjectsOnMovementLayers(game, maskPtr(game, rule.writeMovements), objects);
    }
    return objects;
}

bool ruleCanAffectObjectReadSet(
    const Game& game,
    const Rule& rule,
    const MaskVector& readSet) {
    if (readSet.empty()) {
        return false;
    }
    if (rule.hasWriteObjects
        && maskVectorOverlapsPtr(readSet, maskPtr(game, rule.writeObjects), game.wordCount)) {
        return true;
    }
    // Cross-layer property captures are resolved at runtime. Neither a source
    // clear nor a sink set necessarily appears in the literal write mask.
    if (rule.hasReplacements) {
        for (const PropertyBinding& binding : rule.propertyBindings) {
            for (const PropertyAlias& alias : binding.aliases) {
                if (maskVectorHasObject(readSet, alias.objectId)) return true;
            }
        }
    }
    const MaskVector movementTouchedObjects = ruleMovementWriteObjects(game, rule);
    return masksOverlap(readSet.data(), movementTouchedObjects.data(), game.wordCount);
}

bool ruleHasNonCosmeticCommand(const Rule& rule) {
    for (const RuleCommand& command : rule.commands) {
        if (command.name == "again"
            || command.name == "restart"
            || command.name == "cancel"
            || command.name == "win") {
            return true;
        }
    }
    return false;
}

bool maskIsAllObjects(const Game& game, const MaskWord* mask) {
    if (mask == nullptr) {
        return false;
    }
    MaskVector allObjects(game.wordCount, 0);
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        addObjectToMask(game, objectId, allObjects);
    }
    for (uint32_t word = 0; word < game.wordCount; ++word) {
        if (mask[word] != allObjects[static_cast<size_t>(word)]) {
            return false;
        }
    }
    return true;
}

void addWinConditionReadObjects(const Game& game, MaskVector& objects) {
    for (const WinCondition& condition : game.winConditions) {
        orMaskPtrInto(objects, maskPtr(game, condition.filter1), game.wordCount);
        const MaskWord* filter2 = maskPtr(game, condition.filter2);
        // A full AND mask still requires every object to be present.
        if (condition.aggr2 || !maskIsAllObjects(game, filter2)) {
            orMaskPtrInto(objects, filter2, game.wordCount);
        }
    }
}

bool gameHasRandomMechanics(const Game& game) {
    auto visitRule = [&](const Rule& rule) {
        if (rule.isRandom) {
            return true;
        }
        for (const std::vector<Pattern>& row : rule.patterns) {
            for (const Pattern& pattern : row) {
                if (!pattern.replacement.has_value()) {
                    continue;
                }
                const Replacement& replacement = *pattern.replacement;
                if (replacement.hasRandomEntityMask || replacement.hasRandomDirMask) {
                    return true;
                }
            }
        }
        return false;
    };
    auto visitGroups = [&](const std::vector<std::vector<Rule>>& groups) {
        for (const std::vector<Rule>& group : groups) {
            for (const Rule& rule : group) {
                if (visitRule(rule)) {
                    return true;
                }
            }
        }
        return false;
    };
    return visitGroups(game.rules) || visitGroups(game.lateRules);
}

// Movement resolution can inspect any occupant of the destination layer.
// Expand dependencies before looking up writers, including at intermediate
// steps (e.g. a switch that removes a block in front of a moving crate).
void includeLayerSiblings(const Game& game, MaskVector& objects) {
    for (MaskOffset offset : game.layerMaskOffsets) {
        const MaskWord* layerMask = maskPtr(game, offset);
        if (maskVectorOverlapsPtr(objects, layerMask, game.wordCount)) {
            orMaskPtrInto(objects, layerMask, game.wordCount);
        }
    }
}

MaskVector deriveNonCosmeticObjects(const Game& game, const MaskVector& nonExclusiveObjects) {
    struct RuleEntry {
        const Rule* rule = nullptr;
        bool nonCosmetic = false;
    };

    std::vector<RuleEntry> entries;
    auto collectRules = [&](const std::vector<std::vector<Rule>>& groups) {
        for (const std::vector<Rule>& group : groups) {
            for (const Rule& rule : group) {
                entries.push_back(RuleEntry{&rule, false});
            }
        }
    };
    collectRules(game.rules);
    collectRules(game.lateRules);

    MaskVector nonCosmeticObjects = nonExclusiveObjects;
    orMaskPtrInto(nonCosmeticObjects, maskPtr(game, game.playerMask), game.wordCount);
    addWinConditionReadObjects(game, nonCosmeticObjects);
    includeLayerSiblings(game, nonCosmeticObjects);

    std::vector<size_t> pending;
    auto markNonCosmetic = [&](size_t index) {
        if (entries[index].nonCosmetic) {
            return;
        }
        entries[index].nonCosmetic = true;
        pending.push_back(index);
    };

    for (size_t index = 0; index < entries.size(); ++index) {
        const Rule& rule = *entries[index].rule;
        if (ruleHasNonCosmeticCommand(rule)
            || ruleCanAffectObjectReadSet(game, rule, nonCosmeticObjects)) {
            markNonCosmetic(index);
        }
    }

    for (size_t pendingIndex = 0; pendingIndex < pending.size(); ++pendingIndex) {
        const Rule& rule = *entries[pending[pendingIndex]].rule;
        MaskVector readObjects = ruleReadObjectsForCosmeticPropagation(game, rule);
        if (!hasBits(readObjects.data(), game.wordCount)) {
            continue;
        }
        includeLayerSiblings(game, readObjects);
        orMaskInto(nonCosmeticObjects, readObjects);
        for (size_t index = 0; index < entries.size(); ++index) {
            if (!entries[index].nonCosmetic
                && ruleCanAffectObjectReadSet(game, *entries[index].rule, readObjects)) {
                markNonCosmetic(index);
            }
        }
    }

    return nonCosmeticObjects;
}

bool objectAppearsInAnyInitialLevel(const Game& game, int32_t objectId) {
    if (objectId < 0 || objectId >= game.objectCount) {
        return false;
    }
    const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
    if (word >= game.wordCount) {
        return false;
    }
    const MaskWord bit = maskBit(static_cast<uint32_t>(objectId));
    for (const LevelTemplate& level : game.levels) {
        if (level.isMessage || level.width <= 0 || level.height <= 0) {
            continue;
        }
        const int32_t tileCount = level.width * level.height;
        for (int32_t tile = 0; tile < tileCount; ++tile) {
            const size_t index =
                static_cast<size_t>(tile * game.strideObject) + static_cast<size_t>(word);
            if (index < level.objects.size() && (level.objects[index] & bit) != 0) {
                return true;
            }
        }
    }
    return false;
}

bool ruleSetsObject(const Game& game, const Rule& rule, int32_t objectId) {
    for (const std::vector<Pattern>& row : rule.patterns) {
        for (const Pattern& pattern : row) {
            if (!pattern.replacement.has_value()) {
                continue;
            }
            const Replacement& replacement = *pattern.replacement;
            if (maskHasObject(game, maskPtr(game, replacement.objectsSet), objectId)
                || (replacement.hasRandomEntityMask
                    && maskWordIndex(objectId) < replacement.randomEntityMaskWidth
                    && maskHasObject(game, maskPtr(game, replacement.randomEntityMask), objectId))) {
                return true;
            }
        }
    }
    return false;
}

bool ruleRequiresObject(const Game& game, const Rule& rule, int32_t objectId) {
    for (const auto& row : rule.patterns) {
        for (const Pattern& cell : row) {
            if (maskHasObject(game, maskPtr(game, cell.objectsPresent), objectId)) return true;
        }
    }
    return false;
}

bool ruleExhaustivelyClearsObject(const Game& game, const Rule& rule, int32_t objectId) {
    if (rule.rigid || rule.isRandom || !rule.commands.empty()
        || !rule.aggregateBindings.empty() || !rule.propertyBindings.empty()
        || rule.patterns.size() != 1 || rule.patterns[0].size() != 1) return false;
    const Pattern& cell = rule.patterns[0][0];
    if (cell.kind != Pattern::Kind::CellPattern || !cell.replacement
        || !maskHasObject(game, maskPtr(game, cell.replacement->objectsClear), objectId)
        || cell.anyObjectsCount || cell.anyMovementsCount || !cell.layerCoupledMovementMasks.empty()
        || hasBits(maskPtr(game, cell.objectsMissing), game.wordCount)
        || hasBits(maskPtr(game, cell.movementsPresent), game.movementWordCount)
        || hasBits(maskPtr(game, cell.movementsMissing), game.movementWordCount)) return false;
    const MaskWord* required = maskPtr(game, cell.objectsPresent);
    if (!required) return false;
    for (uint32_t w = 0; w < game.wordCount; ++w) {
        const MaskWord expected = w == maskWordIndex(objectId) ? maskBit(objectId) : 0;
        if (required[w] != expected) return false;
    }
    return true;
}

bool objectHasCleanupAfterCreators(const Game& game, int32_t objectId) {
    bool created = false;
    bool cleared = false;
    for (const auto* groups : {&game.rules, &game.lateRules}) {
        const bool late = groups == &game.lateRules;
        for (const auto& group : *groups) {
            // Random selection is a property of the entire group, including
            // '+' rules without their own random flag. It clears at most one match.
            if (group.empty()) continue;
            bool creates = false;
            bool clears = false;
            bool again = false;
            for (const Rule& rule : group) {
                for (const auto& command : rule.commands) {
                    if (command.name == "again") again = true;
                }
                if (late) {
                    for (const auto& row : rule.patterns) {
                        for (const Pattern& cell : row) {
                            // Inferred property writes are outside this proof.
                            if (cell.replacement && cell.replacement->dynamic) return false;
                        }
                    }
                }
                if (ruleSetsObject(game, rule, objectId)) {
                    // This includes any random RHS draw restoring the object.
                    // A rule requiring it cannot create it from absence.
                    if (!ruleRequiresObject(game, rule, objectId)) {
                        if (rule.rigid) return false;
                        creates = true;
                    }
                } else if (late && !group.front().isRandom && ruleExhaustivelyClearsObject(game, rule, objectId)) {
                    clears = true;
                }
            }
            if (creates) {
                if (again) return false;
                created = true;
                cleared = false;
            } else if (clears) {
                cleared = true;
            }
        }
    }
    return created && cleared;
}

bool objectIsTransientAtStableBoundary(
    const Game& game,
    int32_t objectId,
    const MaskVector& winReadObjects) {
    return objectId >= 0
        && objectId < game.objectCount
        && game.objectsById[static_cast<size_t>(objectId)].layer >= 0
        && !objectAppearsInAnyInitialLevel(game, objectId)
        && !maskVectorHasObject(winReadObjects, objectId)
        && objectHasCleanupAfterCreators(game, objectId);
}

MaskVector inferredPropertyAliasMask(
    const Game& game,
    const Rule& rule,
    const std::string& propertyName) {
    MaskVector aliases(game.wordCount, 0);
    for (const PropertyBinding& binding : rule.propertyBindings) {
        if (binding.propertyName != propertyName) {
            continue;
        }
        for (const PropertyAlias& alias : binding.aliases) {
            if (alias.objectId < 0) {
                continue;
            }
            const uint32_t word = maskWordIndex(static_cast<uint32_t>(alias.objectId));
            if (word < aliases.size()) {
                aliases[word] |= maskBit(static_cast<uint32_t>(alias.objectId));
            }
        }
    }
    return aliases;
}

// A layer is exclusive only if it starts that way and each replacement
// preserves the invariant. The engine ORs a random draw with concrete sets.
// Each inferred property contributes one choice, as does the pooled random
// mask, so alternatives within one choice must not conflict with each other.
MaskVector objectsOnNonExclusiveLayers(const Game& game) {
    std::vector<bool> conflicts(game.layerCount, false);
    std::vector<int32_t> writes;
    auto appendMask = [&](const MaskWord* mask, uint32_t width, const MaskWord* required, bool choice) {
        if (!mask) return;
        const size_t previousTerms = writes.size();
        for (uint32_t word = 0; word < width; ++word) {
            auto bits = static_cast<MaskWordUnsigned>(mask[word]);
            for (; bits; bits &= bits - 1) {
                const int32_t id = word * kMaskWordBits + maskWordCountTrailingZeros(bits);
                if (id >= game.objectCount) continue;
                const int32_t layer = game.objectsById[id].layer;
                if (layer < 0 || layer >= game.layerCount || conflicts[layer]) continue;
                const size_t limit = choice ? previousTerms : writes.size();
                for (size_t i = 0; i < limit; ++i) {
                    const int32_t other = writes[i];
                    if (other == id || game.objectsById[other].layer != layer) continue;
                    // Property expansion can leave impossible variants whose
                    // LHS already requires both objects in this cell.
                    if (maskHasObject(game, required, id) && maskHasObject(game, required, other)) continue;
                    conflicts[layer] = true;
                    break;
                }
                writes.push_back(id);
            }
        }
    };
    for (const LevelTemplate& level : game.levels) {
        if (level.isMessage || game.wordCount == 0) continue;
        for (size_t start = 0; start + game.wordCount <= level.objects.size(); start += game.wordCount) {
            writes.clear();
            appendMask(level.objects.data() + start, game.wordCount, nullptr, false);
        }
    }
    for (const auto* groups : {&game.rules, &game.lateRules}) {
        for (const auto& group : *groups) {
            for (const Rule& rule : group) {
                for (const auto& row : rule.patterns) {
                    for (const Pattern& cell : row) {
                        if (!cell.replacement) continue;
                        writes.clear();
                        const Replacement& rhs = *cell.replacement;
                        const MaskWord* required = maskPtr(game, cell.objectsPresent);
                        appendMask(maskPtr(game, rhs.objectsSet), game.wordCount, required, false);
                        if (rhs.hasRandomEntityMask) {
                            appendMask(maskPtr(game, rhs.randomEntityMask), rhs.randomEntityMaskWidth, required, true);
                        }
                        if (!rhs.dynamic) continue;
                        for (const auto& binding : rhs.dynamic->inferredPropertyBindings) {
                            const auto aliases = inferredPropertyAliasMask(game, rule, binding.propertyName);
                            appendMask(aliases.data(), game.wordCount, required, true);
                        }
                    }
                }
            }
        }
    }
    MaskVector objects(game.wordCount, 0);
    for (int32_t id = 0; id < game.objectCount; ++id) {
        const int32_t layer = game.objectsById[id].layer;
        if (layer >= 0 && layer < game.layerCount && conflicts[layer]) addObjectToMask(game, id, objects);
    }
    return objects;
}

MaskVector propertyBindingAliasMask(const Game& game, const PropertyBinding& binding) {
    MaskVector aliases(game.wordCount, 0);
    for (const PropertyAlias& alias : binding.aliases) {
        if (alias.objectId < 0) {
            continue;
        }
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(alias.objectId));
        if (word < aliases.size()) {
            aliases[word] |= maskBit(static_cast<uint32_t>(alias.objectId));
        }
    }
    return aliases;
}

const PropertyBinding* findPropertyBinding(const Rule& rule, const std::string& propertyName) {
    for (const PropertyBinding& binding : rule.propertyBindings) {
        if (binding.propertyName == propertyName) {
            return &binding;
        }
    }
    return nullptr;
}

bool patternPreservesPropertyBindingAliases(
    const Game& game,
    const Pattern& pattern,
    const PropertyBinding& binding) {
    if (!pattern.replacement.has_value() || pattern.replacement->dynamic == nullptr) {
        return false;
    }
    const MaskWord* preserveMask =
        maskPtr(game, pattern.replacement->dynamic->rhsPropertyPreserveMask);
    if (preserveMask == nullptr) {
        return false;
    }
    for (const PropertyAlias& alias : binding.aliases) {
        if (!maskHasObject(game, preserveMask, alias.objectId)) {
            return false;
        }
    }
    return !binding.aliases.empty();
}

bool propertyBindingAliasesPreservedAt(
    const Game& game,
    const Rule& rule,
    const PropertyBinding& binding,
    int32_t row,
    int32_t cell) {
    if (row < 0
        || cell < 0
        || static_cast<size_t>(row) >= rule.patterns.size()
        || static_cast<size_t>(cell) >= rule.patterns[static_cast<size_t>(row)].size()) {
        return false;
    }
    return patternPreservesPropertyBindingAliases(
        game,
        rule.patterns[static_cast<size_t>(row)][static_cast<size_t>(cell)],
        binding);
}

bool propertyBindingAliasesAreLocallyPreserved(
    const Game& game,
    const Rule& rule,
    const PropertyBinding& binding) {
    if (!propertyBindingAliasesPreservedAt(
            game,
            rule,
            binding,
            binding.sourceRow,
            binding.sourceCell)) {
        return false;
    }
    for (const PropertySink& sink : binding.sinks) {
        if (!propertyBindingAliasesPreservedAt(game, rule, binding, sink.row, sink.cell)) {
            return false;
        }
    }
    return true;
}

bool propertyBindingSourceHasReplacement(const Rule& rule, const PropertyBinding& binding) {
    if (binding.sourceRow < 0
        || binding.sourceCell < 0
        || static_cast<size_t>(binding.sourceRow) >= rule.patterns.size()
        || static_cast<size_t>(binding.sourceCell)
            >= rule.patterns[static_cast<size_t>(binding.sourceRow)].size()) {
        return false;
    }
    return rule.patterns[static_cast<size_t>(binding.sourceRow)]
        [static_cast<size_t>(binding.sourceCell)]
            .replacement.has_value();
}

const Pattern* propertyBindingSourcePattern(const Rule& rule, const PropertyBinding& binding) {
    if (binding.sourceRow < 0
        || binding.sourceCell < 0
        || static_cast<size_t>(binding.sourceRow) >= rule.patterns.size()
        || static_cast<size_t>(binding.sourceCell)
            >= rule.patterns[static_cast<size_t>(binding.sourceRow)].size()) {
        return nullptr;
    }
    return &rule.patterns[static_cast<size_t>(binding.sourceRow)]
        [static_cast<size_t>(binding.sourceCell)];
}

bool propertyBindingHasSinkAt(
    const PropertyBinding& binding,
    int32_t row,
    int32_t cell) {
    for (const PropertySink& sink : binding.sinks) {
        if (sink.row == row && sink.cell == cell) {
            return true;
        }
    }
    return false;
}

bool replacementHasInferredPropertyBinding(
    const Replacement& replacement,
    const std::string& propertyName) {
    if (replacement.dynamic == nullptr) {
        return false;
    }
    for (const InferredPropertyBinding& binding :
         replacement.dynamic->inferredPropertyBindings) {
        if (binding.propertyName == propertyName) {
            return true;
        }
    }
    return false;
}

bool replacementHasInferredPropertySource(
    const Replacement& replacement,
    const std::string& propertyName) {
    if (replacement.dynamic == nullptr) {
        return false;
    }
    for (const InferredPropertySource& source :
         replacement.dynamic->inferredPropertySources) {
        if (source.propertyName == propertyName) {
            return true;
        }
    }
    return false;
}

bool propertyBindingSourceIsDynamicallyPreserved(
    const PropertyBinding& binding,
    const Pattern& sourcePattern) {
    return sourcePattern.replacement.has_value()
        && propertyBindingHasSinkAt(binding, binding.sourceRow, binding.sourceCell)
        && replacementHasInferredPropertyBinding(
            *sourcePattern.replacement,
            binding.propertyName);
}

bool propertyBindingAliasWritesAreCoveredByCardinalMovement(const PropertyBinding& binding) {
    constexpr int32_t kCardinalMovementBits = 0x0f;
    constexpr int32_t kActionMovementBit = 0x10;
    if (binding.sourceMovementMode == 2) {
        return (binding.sourceMovementMask & kCardinalMovementBits) != 0
            && (binding.sourceMovementMask & kActionMovementBit) == 0;
    }
    if (binding.sourceMovementMode == 3) {
        return (binding.sourceMovementMask & kCardinalMovementBits) != 0
            && (binding.sourceMovementMask & kActionMovementBit) == 0;
    }
    return false;
}

void addPropertyBindingSinkLayerOverwrites(
    const Game& game,
    const Rule& rule,
    const PropertyBinding& binding,
    const MaskVector& objectsOriginatingMovement,
    MaskVector& writtenObjects) {
    if (binding.sinks.empty()) {
        return;
    }
    MaskVector aliases = propertyBindingAliasMask(game, binding);
    // When the binding delivers its aliases into the sink purely by cardinal
    // movement (source `> prop`), only aliases that can actually be in a moving
    // state can ever land there. An alias that no rule ever sets in motion (e.g.
    // `wall` in `wallAndPlayer = wall or Enemy`, where only Enemy receives
    // movement) can never be the matched member, so it never overwrites a
    // same-layer occupant of the sink. Restrict to movement-originating aliases.
    if (propertyBindingAliasWritesAreCoveredByCardinalMovement(binding)) {
        andMaskInto(aliases, objectsOriginatingMovement);
    }
    if (!hasBits(aliases.data(), game.wordCount)) {
        return;
    }
    for (const PropertySink& sink : binding.sinks) {
        if (sink.row < 0
            || sink.cell < 0
            || static_cast<size_t>(sink.row) >= rule.patterns.size()
            || static_cast<size_t>(sink.cell) >= rule.patterns[static_cast<size_t>(sink.row)].size()) {
            continue;
        }
        addLayerOverwriteClearsToWrittenObjects(
            game,
            rule.patterns[static_cast<size_t>(sink.row)][static_cast<size_t>(sink.cell)],
            aliases.data(),
            writtenObjects,
            rule.lineNumber);
    }
}

void addPropertyBindingSourceClears(
    const Game& game,
    const Rule& rule,
    const PropertyBinding& binding,
    MaskVector& writtenObjects) {
    const Pattern* sourcePattern = propertyBindingSourcePattern(rule, binding);
    if (sourcePattern == nullptr
        || !sourcePattern->replacement.has_value()
        || !replacementHasInferredPropertySource(
            *sourcePattern->replacement,
            binding.propertyName)
        || patternPreservesPropertyBindingAliases(game, *sourcePattern, binding)
        || propertyBindingSourceIsDynamicallyPreserved(binding, *sourcePattern)) {
        return;
    }
    for (const PropertyAlias& alias : binding.aliases) {
        addObjectToWrittenObjects(
            game,
            alias.objectId,
            writtenObjects,
            "property-binding-source-clear");
    }
}

void addPatternMovementMentionsToObjects(
    const Game& game,
    const Pattern& pattern,
    MaskVector& movementMentionedObjects) {
    if (!patternHasObjectTerms(pattern)) {
        return;
    }
    addPossibleMovementMentionToObjects(
        game,
        pattern,
        maskPtr(game, pattern.movementsPresent),
        movementMentionedObjects);
    addPossibleMovementMentionToObjects(
        game,
        pattern,
        maskPtr(game, pattern.movementsMissing),
        movementMentionedObjects);
    for (uint32_t entry = 0; entry < pattern.anyMovementsCount; ++entry) {
        addPossibleMovementMentionToObjects(
            game,
            pattern,
            maskPtr(game, game.anyMovementOffsets[pattern.anyMovementsFirst + entry]),
            movementMentionedObjects);
    }
    for (const LayerCoupledMovementReplacement& coupled : pattern.layerCoupledMovementMasks) {
        for (const LayerCoupledMovementLayerTerm& layerTerm : coupled.layers) {
            const MaskWord* objectMask = maskPtr(game, layerTerm.objectMask);
            addMovementLayerMentionForObjectMask(
                game,
                objectMask,
                maskPtr(game, layerTerm.movementsAny),
                movementMentionedObjects);
            addMovementLayerMentionForObjectMask(
                game,
                objectMask,
                maskPtr(game, layerTerm.movementsPresent),
                movementMentionedObjects);
            addMovementLayerMentionForObjectMask(
                game,
                objectMask,
                maskPtr(game, layerTerm.movementsMissing),
                movementMentionedObjects);
        }
    }
}

void maskDifferenceInto(
    MaskVector& dest,
    const MaskWord* lhs,
    const MaskWord* rhs,
    uint32_t wordCount) {
    dest.assign(wordCount, 0);
    if (lhs == nullptr) {
        return;
    }
    for (uint32_t word = 0; word < wordCount; ++word) {
        dest[static_cast<size_t>(word)] =
            lhs[word] & ~(rhs == nullptr ? MaskWord{0} : rhs[word]);
    }
}

void addImplicitTwoRowRewriteWrites(
    const Game& game,
    const Rule& rule,
    MaskVector& ruleWrittenObjects,
    MaskVector& ruleLayerOverwriteObjects) {
    if (rule.hasReplacements || !rule.commands.empty() || rule.patterns.size() != 2) {
        return;
    }
    const std::vector<Pattern>& lhsRow = rule.patterns[0];
    const std::vector<Pattern>& rhsRow = rule.patterns[1];
    if (lhsRow.size() != rhsRow.size()) {
        return;
    }
    bool hasEllipsis = false;
    for (size_t cell = 0; cell < lhsRow.size(); ++cell) {
        const bool lhsEllipsis = lhsRow[cell].kind == Pattern::Kind::Ellipsis;
        const bool rhsEllipsis = rhsRow[cell].kind == Pattern::Kind::Ellipsis;
        if (lhsEllipsis || rhsEllipsis) {
            if (lhsEllipsis != rhsEllipsis) {
                return;
            }
            hasEllipsis = true;
        }
    }
    if (!hasEllipsis) {
        return;
    }
    MaskVector rhsOnly(game.wordCount, 0);
    MaskVector lhsOnly(game.wordCount, 0);
    for (size_t cell = 0; cell < lhsRow.size(); ++cell) {
        const Pattern& lhsPattern = lhsRow[cell];
        const Pattern& rhsPattern = rhsRow[cell];
        if (lhsPattern.kind == Pattern::Kind::Ellipsis) {
            continue;
        }
        if (lhsPattern.kind != Pattern::Kind::CellPattern
            || rhsPattern.kind != Pattern::Kind::CellPattern) {
            return;
        }
        const MaskWord* lhsPresent = maskPtr(game, lhsPattern.objectsPresent);
        const MaskWord* rhsPresent = maskPtr(game, rhsPattern.objectsPresent);
        maskDifferenceInto(rhsOnly, rhsPresent, lhsPresent, game.wordCount);
        maskDifferenceInto(lhsOnly, lhsPresent, rhsPresent, game.wordCount);
        addPossibleSetsToWrittenObjects(
            game,
            lhsPattern,
            rhsOnly.data(),
            ruleWrittenObjects,
            false);
        addLayerOverwriteClearsToWrittenObjects(
            game,
            lhsPattern,
            rhsPresent,
            ruleLayerOverwriteObjects,
            rule.lineNumber);
        addPossibleClearsToWrittenObjects(
            game,
            lhsPattern,
            lhsOnly.data(),
            rhsPresent,
            nullptr,
            ruleWrittenObjects);
    }
}

bool commandAffectsSolverStateForStaticObjects(const RuleCommand& command) {
    return command.name != "message" && command.name.rfind("sfx", 0) != 0;
}

bool hasStaticObjectRelevantCommand(const Rule& rule) {
    return std::any_of(
        rule.commands.begin(),
        rule.commands.end(),
        commandAffectsSolverStateForStaticObjects);
}

void accumulateWrittenObjects(
    const Game& game,
    const Rule& rule,
    const MaskVector& objectsOriginatingMovement,
    MaskVector& writtenObjects,
    MaskVector& movementMentionedObjects) {
    MaskVector ruleWrittenObjects(game.wordCount, 0);
    MaskVector ruleLayerOverwriteObjects(game.wordCount, 0);
    // Same-layer erasures caused by a property binding's aliases landing in a
    // sink cell. Unlike the gated ruleLayerOverwriteObjects, these are real even
    // when the rule performs no *direct* object write: the aliased object may be
    // delivered into the cell purely by movement (e.g.
    // [ > move | menu | no object ] -> [ | menu | move ]), which erases any
    // same-layer occupant of that cell that the LHS did not exclude.
    MaskVector rulePropertyBindingOverwriteObjects(game.wordCount, 0);
    MaskVector ruleReplacementMovementObjects(game.wordCount, 0);
    for (const std::vector<Pattern>& row : rule.patterns) {
        for (const Pattern& pattern : row) {
            if (!pattern.replacement.has_value()) {
                continue;
            }
            const Replacement& replacement = *pattern.replacement;
            const MaskWord* rhsPropertyPreserveMask = replacement.dynamic != nullptr
                ? maskPtr(game, replacement.dynamic->rhsPropertyPreserveMask)
                : nullptr;
            const MaskWord* objectsSet = maskPtr(game, replacement.objectsSet);
            const MaskWord* movementsSet = maskPtr(game, replacement.movementsSet);
            const MaskWord* movementsClear = maskPtr(game, replacement.movementsClear);
            const MaskWord* movementsLayerMask = maskPtr(game, replacement.movementsLayerMask);
            const MaskVector positiveMovementsSet = positiveMovementMask(game, movementsSet);
            addPossibleSetsToWrittenObjects(game, pattern, objectsSet, ruleWrittenObjects, false);
            addLayerOverwriteClearsToWrittenObjects(
                game,
                pattern,
                objectsSet,
                ruleLayerOverwriteObjects,
                rule.lineNumber);
            if (replacement.hasRandomEntityMask) {
                const MaskWord* randomEntityMask = maskPtr(game, replacement.randomEntityMask);
                addPossibleSetsToWrittenObjects(game, pattern, randomEntityMask, ruleWrittenObjects, true);
                MaskVector randomEntityRhsPresent(game.wordCount, 0);
                orMaskPtrInto(randomEntityRhsPresent, objectsSet, game.wordCount);
                orMaskPtrInto(randomEntityRhsPresent, randomEntityMask, game.wordCount);
                addLayerOverwriteClearsToWrittenObjects(
                    game,
                    pattern,
                    randomEntityRhsPresent.data(),
                    ruleLayerOverwriteObjects,
                    rule.lineNumber);
            }
            addPossibleClearsToWrittenObjects(
                game,
                pattern,
                maskPtr(game, replacement.objectsClear),
                objectsSet,
                rhsPropertyPreserveMask,
                ruleWrittenObjects);
            addReplacementMovementMentionToObjects(
                game,
                pattern,
                objectsSet,
                nullptr,
                positiveMovementsSet.data(),
                movementsSet,
                movementsClear,
                movementsLayerMask,
                ruleReplacementMovementObjects,
                rhsPropertyPreserveMask);
            if (replacement.hasRandomDirMask) {
                addReplacementMovementMentionToObjects(
                    game,
                    pattern,
                    objectsSet,
                    nullptr,
                    maskPtr(game, replacement.randomDirMask),
                    movementsSet,
                    movementsClear,
                    movementsLayerMask,
                    ruleReplacementMovementObjects,
                    rhsPropertyPreserveMask);
            }
            if (replacement.dynamic != nullptr) {
                for (const InferredAggregateBinding& binding :
                     replacement.dynamic->inferredAggregateBindings) {
                    if (binding.layerIndex.has_value()) {
                        addPossibleMovementLayerMentionToObjects(
                            game,
                            pattern,
                            *binding.layerIndex,
                            ruleReplacementMovementObjects);
                    }
                }
                for (const InferredPropertyBinding& binding :
                     replacement.dynamic->inferredPropertyBindings) {
                    MaskVector inferredAliases =
                        inferredPropertyAliasMask(game, rule, binding.propertyName);
                    const PropertyBinding* propertyBinding =
                        findPropertyBinding(rule, binding.propertyName);
                    if (propertyBinding != nullptr
                        && propertyBindingAliasWritesAreCoveredByCardinalMovement(
                            *propertyBinding)) {
                        andMaskInto(inferredAliases, objectsOriginatingMovement);
                    }
                    addLayerOverwriteClearsToWrittenObjects(
                        game,
                        pattern,
                        inferredAliases.data(),
                        ruleLayerOverwriteObjects,
                        rule.lineNumber);
                }
                for (const LayerCoupledMovementReplacement& coupled :
                     replacement.dynamic->layerCoupledMovementReplacements) {
                    for (const LayerCoupledMovementLayerTerm& layerTerm : coupled.layers) {
                        const bool writesPositiveReplacementMovement =
                            coupled.hasReplacementMovementMask
                            && ((coupled.replacementMovementMask & 0x0f) != 0)
                            && !layerCoupledReplacementPreservesPositiveMovement(
                                game,
                                coupled,
                                layerTerm);
                        if (!writesPositiveReplacementMovement) {
                            continue;
                        }
                        addObjectMaskToMovementMentions(
                            game,
                            maskPtr(game, layerTerm.objectMask),
                            ruleReplacementMovementObjects);
                    }
                }
            }
        }
    }
    addImplicitTwoRowRewriteWrites(
        game,
        rule,
        ruleWrittenObjects,
        ruleLayerOverwriteObjects);
    for (const PropertyBinding& binding : rule.propertyBindings) {
        const bool aliasWritesCoveredByCardinalMovement =
            propertyBindingAliasWritesAreCoveredByCardinalMovement(binding);
        const bool aliasesLocallyPreserved =
            propertyBindingAliasesAreLocallyPreserved(game, rule, binding);
        if (aliasWritesCoveredByCardinalMovement
            && !aliasesLocallyPreserved
            && !propertyBindingSourceHasReplacement(rule, binding)) {
            for (const PropertyAlias& alias : binding.aliases) {
                addObjectToMovementMentions(game, alias.objectId, ruleReplacementMovementObjects);
            }
        }
        if (!binding.sinks.empty()
            && !aliasWritesCoveredByCardinalMovement
            && !aliasesLocallyPreserved) {
            for (const PropertyAlias& alias : binding.aliases) {
                addObjectToWrittenObjects(game, alias.objectId, ruleWrittenObjects, "property-binding-alias");
            }
        }
        addPropertyBindingSinkLayerOverwrites(
            game, rule, binding, objectsOriginatingMovement, rulePropertyBindingOverwriteObjects);
        addPropertyBindingSourceClears(game, rule, binding, ruleWrittenObjects);
    }
    if (hasBits(ruleWrittenObjects.data(), game.wordCount)) {
        orMaskInto(ruleWrittenObjects, ruleLayerOverwriteObjects);
    }
    orMaskInto(writtenObjects, ruleWrittenObjects);
    orMaskInto(writtenObjects, rulePropertyBindingOverwriteObjects);
    orMaskInto(movementMentionedObjects, ruleReplacementMovementObjects);
}

// Objects that some rule can put into a cardinal-moving state, i.e. that can
// *originate* movement. This is intentionally narrower than the general
// "may receive movement" mention used for static-object blocking: it considers
// only movement *written* by a replacement (RHS `>`, `randomdir`, layer-coupled
// movement), never movement merely *read* on a LHS (`[ > prop | ... ]`). A
// property member that only ever appears under a LHS movement read but is never
// itself set in motion (e.g. `wall` in `wallAndPlayer`) is correctly excluded.
//
// Soundness: this must over-approximate the true set of movers — missing a real
// mover could wrongly keep an erasable object static. Players are added by the
// caller (they move from input). All PuzzleScript movement originates from a
// rule writing it, so enumerating replacement movement writes is sufficient.
void addReplacementOriginatedMovement(
    const Game& game,
    const Pattern& pattern,
    MaskVector& originatesMovement) {
    if (!pattern.replacement.has_value()) {
        return;
    }
    const Replacement& replacement = *pattern.replacement;
    constexpr int32_t kCardinalMovementBits = 0x0f;
    const MaskWord* movementsSet = maskPtr(game, replacement.movementsSet);
    const MaskWord* randomDirMask =
        replacement.hasRandomDirMask ? maskPtr(game, replacement.randomDirMask) : nullptr;
    const MaskWord* objectsSet = maskPtr(game, replacement.objectsSet);
    const MaskWord* objectsPresent = maskPtr(game, pattern.objectsPresent);
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        const int32_t layer = game.objectsById[static_cast<size_t>(objectId)].layer;
        if (layer < 0) {
            continue;
        }
        int32_t bits = movementLayerBits(game, movementsSet, layer) & kCardinalMovementBits;
        if (randomDirMask != nullptr) {
            bits |= movementLayerBits(game, randomDirMask, layer) & kCardinalMovementBits;
        }
        if (bits == 0) {
            continue;
        }
        // The object receiving that movement is whatever the replacement writes
        // or preserves on the moving layer.
        if (!maskHasObject(game, objectsSet, objectId)
            && !maskHasObject(game, objectsPresent, objectId)) {
            continue;
        }
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        if (word < game.wordCount) {
            originatesMovement[word] |= maskBit(static_cast<uint32_t>(objectId));
        }
    }
    // Layer-coupled movement (e.g. `[ > A | B ] -> [ > A | > B ]`): the coupled
    // object masks receive positive replacement movement.
    if (replacement.dynamic != nullptr) {
        for (const LayerCoupledMovementReplacement& coupled :
             replacement.dynamic->layerCoupledMovementReplacements) {
            if (!coupled.hasReplacementMovementMask
                || (coupled.replacementMovementMask & kCardinalMovementBits) == 0) {
                continue;
            }
            for (const LayerCoupledMovementLayerTerm& layerTerm : coupled.layers) {
                if (layerCoupledReplacementPreservesPositiveMovement(game, coupled, layerTerm)) {
                    continue;
                }
                const MaskWord* objectMask = maskPtr(game, layerTerm.objectMask);
                if (objectMask == nullptr) {
                    continue;
                }
                for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
                    if (!maskHasObject(game, objectMask, objectId)) {
                        continue;
                    }
                    const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
                    if (word < game.wordCount) {
                        originatesMovement[word] |= maskBit(static_cast<uint32_t>(objectId));
                    }
                }
            }
        }
    }
}

MaskVector computeObjectsOriginatingMovement(const Game& game) {
    MaskVector originatesMovement(game.wordCount, 0);
    auto visit = [&](const std::vector<std::vector<Rule>>& groups) {
        for (const std::vector<Rule>& group : groups) {
            for (const Rule& rule : group) {
                for (const std::vector<Pattern>& row : rule.patterns) {
                    for (const Pattern& pattern : row) {
                        addReplacementOriginatedMovement(game, pattern, originatesMovement);
                    }
                }
            }
        }
    };
    visit(game.rules);
    visit(game.lateRules);
    // Players move from input, not from a rule writing movement.
    orMaskPtrInto(originatesMovement, maskPtr(game, game.playerMask), game.wordCount);
    return originatesMovement;
}

} // namespace

MaskVector movementOriginatingObjects(const Game& game) {
    return computeObjectsOriginatingMovement(game);
}

MovementLayerAnalysis analyzeMovementLayers(const Game& game) {
    MovementLayerAnalysis analysis;
    analysis.originatingObjects = movementOriginatingObjects(game);
    analysis.collisionToMovementLayer.assign(
        static_cast<size_t>(std::max(game.layerCount, 0)), -1);
    std::vector<uint8_t> active(
        static_cast<size_t>(std::max(game.layerCount, 0)), 0U);
    const auto markLayer = [&](int32_t layer) {
        if (layer >= 0 && layer < game.layerCount) {
            active[static_cast<size_t>(layer)] = 1U;
        }
    };

    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        if (word < analysis.originatingObjects.size()
            && (analysis.originatingObjects[word]
                & maskBit(static_cast<uint32_t>(objectId))) != 0) {
            markLayer(game.objectsById[static_cast<size_t>(objectId)].layer);
        }
    }

    // Cardinal movement is covered by originatingObjects. Scan raw RHS writes
    // as well so action-only transient state receives a lane. This also makes
    // the layer result conservatively useful to consumers that do not project
    // at object granularity.
    const auto visitGroups = [&](const std::vector<std::vector<Rule>>& groups) {
        for (const std::vector<Rule>& group : groups) {
            for (const Rule& rule : group) {
                for (const std::vector<Pattern>& row : rule.patterns) {
                    for (const Pattern& pattern : row) {
                        if (!pattern.replacement.has_value()) {
                            continue;
                        }
                        const Replacement& replacement = *pattern.replacement;
                        const MaskWord* movementsSet =
                            maskPtr(game, replacement.movementsSet);
                        for (int32_t layer = 0; layer < game.layerCount; ++layer) {
                            if (movementLayerBits(game, movementsSet, layer) != 0) {
                                markLayer(layer);
                            }
                        }
                        for (const int32_t layer : replacement.randomDirLayers) {
                            markLayer(layer);
                        }
                        if (replacement.dynamic != nullptr) {
                            for (const LayerCoupledMovementReplacement& coupled :
                                 replacement.dynamic->layerCoupledMovementReplacements) {
                                if (!coupled.hasReplacementMovementMask
                                    || (coupled.replacementMovementMask & 0x1f) == 0) {
                                    continue;
                                }
                                for (const LayerCoupledMovementLayerTerm& term :
                                     coupled.layers) {
                                    markLayer(term.layerIndex);
                                }
                            }
                        }
                    }
                }
            }
        }
    };
    visitGroups(game.rules);
    visitGroups(game.lateRules);

    for (int32_t collisionLayer = 0; collisionLayer < game.layerCount; ++collisionLayer) {
        if (active[static_cast<size_t>(collisionLayer)] == 0U) {
            continue;
        }
        const int32_t movementLayer =
            static_cast<int32_t>(analysis.movementToCollisionLayer.size());
        analysis.collisionToMovementLayer[static_cast<size_t>(collisionLayer)] =
            movementLayer;
        analysis.movementToCollisionLayer.push_back(collisionLayer);
    }
    return analysis;
}

StaticObjectAnalysis analyzeStaticObjects(const Game& game) {
    StaticObjectAnalysis analysis;
    analysis.staticObjects.assign(game.wordCount, 0);
    analysis.writtenObjects.assign(game.wordCount, 0);
    analysis.movementMentionedObjects.assign(game.wordCount, 0);

    const MaskVector objectsOriginatingMovement = movementOriginatingObjects(game);
    const MaskVector nonExclusiveObjects = objectsOnNonExclusiveLayers(game);

    auto visitGroups = [&](const std::vector<std::vector<Rule>>& groups) {
        for (const std::vector<Rule>& group : groups) {
            for (const Rule& rule : group) {
                accumulateWrittenObjects(
                    game,
                    rule,
                    objectsOriginatingMovement,
                    analysis.writtenObjects,
                    analysis.movementMentionedObjects);
            }
        }
    };
    visitGroups(game.rules);
    visitGroups(game.lateRules);
    if (game.hasStaticAnalysisExtraWrittenObjects) {
        orMaskPtrInto(
            analysis.writtenObjects,
            maskPtr(game, game.staticAnalysisExtraWrittenObjects),
            game.wordCount);
    }
    if (game.hasStaticAnalysisExtraMovementMentionedObjects) {
        orMaskPtrInto(
            analysis.movementMentionedObjects,
            maskPtr(game, game.staticAnalysisExtraMovementMentionedObjects),
            game.wordCount);
    }

    const MaskWord* playerMask = maskPtr(game, game.playerMask);
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        if (game.objectsById[static_cast<size_t>(objectId)].layer < 0) {
            continue;
        }
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        const MaskWord bit = maskBit(static_cast<uint32_t>(objectId));
        if (word >= analysis.staticObjects.size()) {
            continue;
        }
        if (maskVectorHasObject(nonExclusiveObjects, objectId)
            || (analysis.writtenObjects[static_cast<size_t>(word)] & bit) != 0) {
            continue;
        }
        if (playerMask != nullptr && (playerMask[word] & bit) != 0) {
            continue;
        }
        if ((analysis.movementMentionedObjects[static_cast<size_t>(word)] & bit) != 0) {
            continue;
        }
        analysis.staticObjects[static_cast<size_t>(word)] |= bit;
    }
    return analysis;
}

SolverHashProjectionAnalysis analyzeSolverHashProjection(const Game& game) {
    SolverHashProjectionAnalysis analysis;
    analysis.projectedObjects.assign(game.wordCount, 0);
    analysis.transientObjects.assign(game.wordCount, 0);

    const MaskVector nonExclusiveObjects = objectsOnNonExclusiveLayers(game);
    const MaskVector nonCosmeticObjects = deriveNonCosmeticObjects(game, nonExclusiveObjects);
    // backgroundId is the default fill, just one member of a Background
    // property. Like JS, keep every structural background in the hash.
    MaskVector backgrounds(game.wordCount, 0);
    addObjectToMask(game, game.backgroundId, backgrounds);
    for (const auto* table : {&game.propertyMaskTable, &game.synonymMaskTable, &game.aggregateMaskTable}) {
        for (const auto& entry : *table) {
            if (entry.name == "background") orMaskPtrInto(backgrounds, maskPtr(game, entry.offset), game.wordCount);
        }
    }
    const MaskWord* playerMask = maskPtr(game, game.playerMask);
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        const ObjectDef& object = game.objectsById[static_cast<size_t>(objectId)];
        if (object.layer < 0) {
            continue;
        }
        if (maskVectorHasObject(backgrounds, objectId)
            || maskHasObject(game, playerMask, objectId)
            || maskVectorHasObject(nonCosmeticObjects, objectId)) {
            continue;
        }
        addObjectToMask(game, objectId, analysis.projectedObjects);
        if (std::find(
                analysis.projectedLayers.begin(),
                analysis.projectedLayers.end(),
                object.layer) == analysis.projectedLayers.end()) {
            analysis.projectedLayers.push_back(object.layer);
        }
    }
    std::sort(analysis.projectedLayers.begin(), analysis.projectedLayers.end());

    MaskVector winReadObjects(game.wordCount, 0);
    addWinConditionReadObjects(game, winReadObjects);
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        if (!maskVectorHasObject(nonExclusiveObjects, objectId)
            && objectIsTransientAtStableBoundary(game, objectId, winReadObjects)) {
            addObjectToMask(game, objectId, analysis.transientObjects);
        }
    }

    if (gameHasRuleCommand(game, "again")) {
        analysis.blockers.push_back("again_observes_board_change");
    }
    if (hasBits(nonExclusiveObjects.data(), game.wordCount)) {
        analysis.blockers.push_back("layer_exclusivity_unproved");
    }
    if (gameHasRandomMechanics(game)) {
        analysis.blockers.push_back("random_mechanics");
    }
    return analysis;
}

bool actionInputIsUnnecessary(const Game& game) {
    return game.metadata.values.contains("noaction");
}

std::vector<std::string> objectNamesForMask(
    const Game& game,
    const MaskVector& objects) {
    std::vector<std::string> names;
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        if (game.objectsById[static_cast<size_t>(objectId)].layer < 0) {
            continue;
        }
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        const MaskWord bit = maskBit(static_cast<uint32_t>(objectId));
        if (word < objects.size() && (objects[word] & bit) != 0) {
            names.push_back(game.objectsById[static_cast<size_t>(objectId)].name);
        }
    }
    std::sort(names.begin(), names.end());
    names.erase(std::unique(names.begin(), names.end()), names.end());
    return names;
}

std::vector<std::string> staticObjectNames(
    const Game& game,
    const MaskVector& staticObjects) {
    return objectNamesForMask(game, staticObjects);
}

std::vector<std::pair<std::string, std::vector<std::string>>> staticObjectBlockers(
    const Game& game,
    const MaskVector& staticObjects,
    const MaskVector& writtenObjects,
    const MaskVector& movementMentionedObjects) {
    std::vector<std::pair<std::string, std::vector<std::string>>> blockersByObject;
    const MaskWord* playerMask = maskPtr(game, game.playerMask);
    const MaskVector nonExclusiveObjects = objectsOnNonExclusiveLayers(game);
    for (int32_t objectId = 0; objectId < game.objectCount; ++objectId) {
        if (game.objectsById[static_cast<size_t>(objectId)].layer < 0) {
            continue;
        }
        const uint32_t word = maskWordIndex(static_cast<uint32_t>(objectId));
        const MaskWord bit = maskBit(static_cast<uint32_t>(objectId));
        if (word >= staticObjects.size()) {
            continue;
        }
        std::vector<std::string> blockers;
        if (maskVectorHasObject(nonExclusiveObjects, objectId)) {
            blockers.push_back("layer_exclusivity_unproved");
        }
        if (word < writtenObjects.size()
            && (writtenObjects[static_cast<size_t>(word)] & bit) != 0) {
            blockers.push_back("written");
        }
        if (playerMask != nullptr && (playerMask[word] & bit) != 0) {
            blockers.push_back("player");
        }
        if (word < movementMentionedObjects.size()
            && (movementMentionedObjects[static_cast<size_t>(word)] & bit) != 0) {
            blockers.push_back("movement");
        }
        if (!blockers.empty()) {
            blockersByObject.emplace_back(
                game.objectsById[static_cast<size_t>(objectId)].name,
                std::move(blockers));
        }
    }
    return blockersByObject;
}

} // namespace puzzlescript::solver
