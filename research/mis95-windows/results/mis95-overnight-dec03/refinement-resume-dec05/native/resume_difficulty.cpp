#include "search/difficulty.hpp"

#include "runtime/c_api_internal.hpp"

#include <algorithm>
#include <memory>
#include <utility>

namespace puzzlescript::search {
namespace {

constexpr const char* kMisGreedyHeuristic = "mis-cost-estimate";

void updateDifficultyMin(DifficultyBreakdown& breakdown, int64_t expanded, const std::string& algorithm) {
    if (expanded < 0) {
        return;
    }
    if (breakdown.difficulty < 0 || expanded < breakdown.difficulty) {
        breakdown.difficulty = expanded;
        breakdown.difficultyAlgorithm = algorithm;
    }
}

std::vector<ps_input> copySolution(const ps_solve_result* result) {
    if (result == nullptr || result->solution == nullptr || result->solution_count == 0) {
        return {};
    }
    return std::vector<ps_input>(result->solution, result->solution + result->solution_count);
}

std::string copyStrategy(const ps_solve_result* result) {
    return result != nullptr && result->strategy != nullptr ? std::string(result->strategy) : std::string{};
}

struct SolveAttempt {
    bool solved = false;
    ps_solve_status status = PS_SOLVE_STATUS_ERROR;
    std::string error;
    int64_t expanded = -1;
    int64_t elapsedMs = 0;
    std::string strategy;
    std::vector<ps_input> solution;
};

bool assessmentStopped(const DifficultyOptions& options) {
    return (options.shouldCancel && options.shouldCancel())
        || (options.deadline && std::chrono::steady_clock::now() >= *options.deadline);
}

SolveAttempt runStrategy(
    const ps_game* game,
    int32_t width,
    int32_t height,
    const std::vector<int32_t>& layerGrid,
    const DifficultyOptions& options,
    ps_solve_strategy strategy,
    uint64_t maxExpanded,
    const char* solverHeuristic = nullptr) {
    SolveAttempt attempt;
    if (assessmentStopped(options)) {
        attempt.status = PS_SOLVE_STATUS_TIMEOUT;
        return attempt;
    }
    ps_solve_options solveOptions = ps_solve_default_options();
    solveOptions.timeout_ms = options.timeoutMs < 0 ? -1 : std::max<int64_t>(1, options.timeoutMs);
    if (options.deadline) {
        const auto remaining = std::chrono::duration_cast<std::chrono::milliseconds>(
            *options.deadline - std::chrono::steady_clock::now()).count();
        solveOptions.timeout_ms = options.timeoutMs < 0
            ? std::max<int64_t>(1, remaining)
            : std::min(solveOptions.timeout_ms, std::max<int64_t>(1, remaining));
    }
    if (options.deadline || options.shouldCancel) {
        solveOptions.should_cancel = [](void* context) {
            return assessmentStopped(*static_cast<const DifficultyOptions*>(context));
        };
        solveOptions.cancel_context = const_cast<DifficultyOptions*>(&options);
    }
    solveOptions.strategy = strategy;
    solveOptions.portfolio_jobs = 1;
    solveOptions.max_expanded = maxExpanded;
    solveOptions.solver_heuristic = solverHeuristic;
    solveOptions.deterministic = options.deterministic;
    solveOptions.random_seed = options.randomSeed.empty() ? nullptr : options.randomSeed.c_str();

    ps_solve_result* rawResult = nullptr;
    ps_error* rawError = nullptr;
    if (!ps_solve_level_layer_cell_object_ids(
            game,
            width,
            height,
            layerGrid.data(),
            layerGrid.size(),
            &solveOptions,
            &rawResult,
            &rawError)) {
        const char* message = rawError ? ps_error_message(rawError) : nullptr;
        attempt.error = message ? message : "Candidate solver failed without an error message";
        ps_free_error(rawError);
        return attempt;
    }

    std::unique_ptr<ps_solve_result, decltype(&ps_solve_result_free)> result(rawResult, ps_solve_result_free);
    if (!result) {
        attempt.error = "Candidate solver returned no result";
        return attempt;
    }
    attempt.status = result->status;
    attempt.error = result->error ? result->error : "";
    attempt.expanded = static_cast<int64_t>(result->expanded);
    attempt.elapsedMs = result->elapsed_ms;
    attempt.strategy = copyStrategy(result.get());
    if (result->status == PS_SOLVE_STATUS_SOLVED) {
        attempt.solved = true;
        attempt.solution = copySolution(result.get());
    }
    return attempt;
}

} // namespace

DifficultyResult resumeGeneratedDifficulty(
    const LoadedGame& loadedGame,
    const LevelTemplate& level,
    const DifficultyOptions& options,
    DifficultyResult result) {
    const DifficultyProgressCallback onProgress{};
    if (!loadedGame.information) {
        result.primaryError = "Cannot assess a level without a compiled game";
        if (onProgress) {
            onProgress(DifficultyStage::Complete, result);
        }
        return result;
    }

    const std::vector<int32_t> layerGrid = levelTemplateToLayerCellObjectIds(*loadedGame.information, level);
    if (layerGrid.empty()) {
        result.primaryError = "Candidate level dimensions or object storage are invalid";
        if (onProgress) {
            onProgress(DifficultyStage::Complete, result);
        }
        return result;
    }

    ps_game gameWrapper;
    gameWrapper.impl = loadedGame;
    const ps_game* game = &gameWrapper;

    auto finishIfStopped = [&]() {
        if (!assessmentStopped(options)) return false;
        result.interrupted = true;
        if (onProgress) onProgress(DifficultyStage::Complete, result);
        return true;
    };
    if (finishIfStopped()) return result;

    const bool runSupplemental = options.supplementalGate
        ? options.supplementalGate(result.primaryExpanded)
        : options.runSupplemental;
    if (!runSupplemental) {
        if (onProgress) {
            onProgress(DifficultyStage::Complete, result);
        }
        return result;
    }
    if (finishIfStopped()) return result;

    DifficultyOptions supplementalOptions = options;
    if (supplementalOptions.supplementalCap < 0) {
        supplementalOptions.supplementalCap = result.primaryExpanded + 6;
    }
    supplementalOptions.supplementalCap = std::max<int64_t>(1, supplementalOptions.supplementalCap);
    supplementalOptions.timeoutMs = std::max<int64_t>(1, supplementalOptions.supplementalTimeoutMs);

    result.supplementalRan = true;
    // Keep the validated primary score while lanes run. If interrupted, the
    // caller can show a partial result but must not rank it as fully assessed.

    const uint64_t cap = static_cast<uint64_t>(supplementalOptions.supplementalCap);
    const SolveAttempt greedy = runStrategy(
        game,
        level.width,
        level.height,
        layerGrid,
        supplementalOptions,
        PS_SOLVE_STRATEGY_GREEDY,
        cap,
        kMisGreedyHeuristic);
    if (greedy.solved) {
        result.breakdown.expandedGreedy = greedy.expanded;
        updateDifficultyMin(result.breakdown, greedy.expanded, "Greedy");
    }
    if (onProgress) {
        onProgress(DifficultyStage::GreedyComplete, result);
    }
    if (finishIfStopped()) return result;

    const SolveAttempt weighted = runStrategy(
        game,
        level.width,
        level.height,
        layerGrid,
        supplementalOptions,
        PS_SOLVE_STRATEGY_WEIGHTED_ASTAR,
        cap);
    if (weighted.solved) {
        result.breakdown.expandedWeightedAStar = weighted.expanded;
        updateDifficultyMin(result.breakdown, weighted.expanded, "WeightedAStar");
    }
    if (onProgress) {
        onProgress(DifficultyStage::WeightedAStarComplete, result);
    }
    if (finishIfStopped()) return result;

    result.bfsDeferred = options.deferBfs;
    const SolveAttempt bfs = options.deferBfs ? SolveAttempt{} : runStrategy(
        game,
        level.width,
        level.height,
        layerGrid,
        supplementalOptions,
        PS_SOLVE_STRATEGY_BFS,
        cap);
    if (bfs.solved) {
        result.breakdown.expandedBfs = bfs.expanded;
        updateDifficultyMin(result.breakdown, bfs.expanded, "BFS");
    }
    if (onProgress) {
        onProgress(DifficultyStage::BfsComplete, result);
    }
    if (finishIfStopped()) return result;

    updateDifficultyMin(result.breakdown, result.breakdown.expandedPortfolio, "Portfolio");

    if (onProgress) {
        onProgress(DifficultyStage::Complete, result);
    }
    return result;
}

} // namespace puzzlescript::search
