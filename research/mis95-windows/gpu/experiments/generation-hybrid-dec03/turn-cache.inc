// Isolated MIS assessment. Each lane keeps its original frontier and statistics.
struct CachedTurn {
    bool present = false;
    bool changed = false;
    MaskVector objects;
};
struct BoardTurns { std::array<CachedTurn, 5> next; };
struct ViewHash {
    using is_transparent = void;
    size_t operator()(std::string_view view) const { return std::hash<std::string_view>{}(view); }
};
struct AssessmentTurns {
    std::unordered_map<std::string,BoardTurns,ViewHash,std::equal_to<>> boards;
    size_t bytes = 0;
    uint64_t hits = 0;
};
thread_local std::unique_ptr<AssessmentTurns> currentTurns;
bool supportedTurns(const Game& game) {
    for(const auto* groups : {&game.rules, &game.lateRules}) for(const auto& group:*groups) for(const auto& rule:group) {
        if(rule.isRandom) return false;
        for(const auto& command:rule.commands) if(command.name!="again" && command.name!="win") return false;
        for(const auto& row:rule.patterns) for(const auto& cell:row) if(cell.replacement &&
          (cell.replacement->hasRandomEntityMask || cell.replacement->hasRandomDirMask)) return false;
    }
    return true;
}
extern "C" void experimentBeginTurns(const Game* game) {
    currentTurns.reset();
    if (std::getenv("PS_EXPERIMENT_CACHE") && std::string_view(std::getenv("PS_EXPERIMENT_CACHE"))=="1" && supportedTurns(*game))
        currentTurns = std::make_unique<AssessmentTurns>();
}
extern "C" void experimentEndTurns() {
    if(currentTurns && std::getenv("PS_EXPERIMENT_COUNTS")) std::cerr << "turn-cache " << currentTurns->hits << '\n';
    currentTurns.reset();
}
ps_step_result cachedTurn(FullState& child, ps_input input, puzzlescript::RuntimeStepOptions options) {
    auto& cache=*currentTurns;
    const auto& objects=child.levelState.board.objects;
    const std::string_view key(reinterpret_cast<const char*>(objects.data()),objects.size()*sizeof(MaskWord));
    const size_t action = size_t(input);
    constexpr size_t limit = 16*1024*1024;
    if(action>=5 || child.meta.pendingAgain || child.meta.textMode || child.meta.winning || child.meta.titleScreen)
        return puzzlescript::turn(child,input,options);
    auto it=cache.boards.find(key);
    if(it==cache.boards.end()) {
        const size_t cost=key.size()+sizeof(BoardTurns)+96;
        if(cache.bytes+cost>limit) return puzzlescript::turn(child,input,options);
        it=cache.boards.try_emplace(std::string(key)).first;
        cache.bytes+=cost;
    }
    auto& e=it->second.next[action];
    if(e.present) {
        ++cache.hits;
        if(!e.objects.empty() && !puzzlescript::retargetSessionBoard(child,e.objects)) {
            puzzlescript::setPersistentBoardObjectsFromCellMajor(child,e.objects);
            clearMaterializedSolverMaskCaches(child);
            markMaterializedFullStateDirty(child);
        }
        ps_step_result result{};
        result.changed=e.changed;
        return result;
    }
    const auto result=puzzlescript::turn(child,input,options);
    if(!result.won && !result.restarted && !result.transitioned && !child.meta.pendingAgain &&
       !child.meta.winning && !child.meta.textMode && !result.audio_event_count && !result.ui_audio_event_count) {
        const auto& out=child.levelState.board.objects;
        const size_t n=out.size()*sizeof(MaskWord);
        const bool same=n==it->first.size() && std::memcmp(it->first.data(),out.data(),n)==0;
        if(same || cache.bytes+n<=limit) {
            if(!same) { e.objects=out; cache.bytes+=n; }
            e.changed=result.changed;
            e.present=true;
        }
    }
    return result;
}
