// Most compiled rules mention only a few of the hundreds of objects
// available to them. Test just the nonzero words of their necessary masks.
// Preserve the input, pruning and consecutive-failure logic in applyRuleGroup.
namespace indexed {
struct Term {unsigned word; MaskWord required;};
struct Gate {int begin,split,end;};
struct Sieve {
    std::vector<Gate> gates;
    std::vector<Term> terms;
    Sieve(const Game& game,const std::vector<Rule>& group) {
        gates.reserve(group.size());
        for(const auto& r:group){
            const auto add=[&](MaskOffset mask,unsigned size){
                const auto* words=maskPtr(game,mask);
                if(words)for(unsigned w=0;w<size;++w)if(words[w])terms.push_back({w,words[w]});
                return int(terms.size());
            };
            const int begin=int(terms.size());
            const int split=add(r.ruleMask,game.wordCount);
            const int end=r.hasRuleMovementMask?add(r.ruleMovementMask,game.movementWordCount):split;
            gates.push_back({begin,split,end});
        }
    }
    bool possible(const FullState& session,size_t k) const {
        const auto gate=gates[k];
        for(int i=gate.begin;i<gate.split;++i){
            auto [word,bits]=terms[i];
            if(bits&~session.scratch.boardMask[word])return false;
        }
        for(int i=gate.split;i<gate.end;++i){
            auto [word,bits]=terms[i];
            if(bits&~session.scratch.boardMovementMask[word])return false;
        }
        return true;
    }
};
const Sieve* forGroup(const FullState& s,const std::vector<Rule>& group){
    if(!enabled || group.size()<4 || (s.game->wordCount<=2 && s.game->movementWordCount<=2))return nullptr;
    static thread_local std::shared_ptr<const Game> game;
    static thread_local std::unordered_map<const Rule*,Sieve> plans;
    if(game!=s.game){plans.clear();game=s.game;}
    return &plans.try_emplace(group.data(),*game,group).first->second;
}

// Large games also have wide masks in individual cells. Merge positive
// and negative predicates and elide empty lanes. Keep arbitrary disjunctions
// and coupled terms on the runtime's original matching code.
struct Sparse {
    struct Test { unsigned word; MaskWord need,forbid; };
    std::vector<Test> terms;
    int split;
    void compile(const Game& g,const Pattern& p){
        auto add=[&](unsigned width,MaskOffset need,MaskOffset forbid){
            const auto* yes=maskPtr(g,need);
            const auto* no=maskPtr(g,forbid);
            for(unsigned j=0;j<width;++j){
                const MaskWord a=yes?yes[j]:0,b=no?no[j]:0;
                if(a||b)terms.push_back({j,a,b});
            }
        };
        add(g.wordCount,p.hasObjectsPresent?p.objectsPresent:kNullMaskOffset,p.hasObjectsMissing?p.objectsMissing:kNullMaskOffset);
        split=int(terms.size());
        add(g.movementWordCount,p.hasMovementsPresent?p.movementsPresent:kNullMaskOffset,p.hasMovementsMissing?p.movementsMissing:kNullMaskOffset);
    }
    bool matches(const FullState& s,const Pattern& p,int i) const {
        const auto* objects=getCellObjectsPtr(s,i);
        for(int j=0;j<split;++j){
            auto [w,yes,no]=terms[j];
            if((objects[w]&yes)!=yes||(objects[w]&no))return false;
        }
        const auto* movements=getCellMovementsPtr(s,i);
        for(int j=split;j<terms.size();++j){
            auto [w,yes,no]=terms[j];
            if((movements[w]&yes)!=yes||(movements[w]&no))return false;
        }
        for(unsigned j=0;j<p.anyObjectsCount;++j){
            const auto& g=*s.game;
            if(!maskOverlaps(objects,maskPtr(g,g.anyObjectOffsets[p.anyObjectsFirst+j]),g.wordCount))return false;
        }
        return !(p.anyMovementsCount||!p.layerCoupledMovementMasks.empty()) ||
               matchesAdvancedMovementPatternAt(s,p,objects,movements);
    }
};
} // namespace indexed
