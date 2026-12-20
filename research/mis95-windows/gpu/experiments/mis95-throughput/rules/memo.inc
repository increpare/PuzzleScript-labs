namespace mis_turn {
// The search already projects its nodes to board + full RNG. Within the
// current assessment reuse just that projection for ordinary solver inputs.
// No arbitrary cache hit may change a random stream or a restart snapshot.
bool sameRng(const puzzlescript::RandomState& a,const puzzlescript::RandomState& b){
    return a.valid==b.valid&&a.i==b.i&&a.j==b.j&&a.s==b.s;
}
struct Delta {
    int count;
    bool changed,win;
    uint16_t at[16];
    MaskWord value[16];
};
struct NodeMemo {
    uint64_t epoch=0;
    PersistentLevelState state;
    unsigned valid=0;
    Delta moves[5];
    void remember(ps_input input,const FullState& child,const ps_step_result& step,int level){
        if(step.restarted||child.meta.pendingAgain||child.meta.currentLevelIndex!=level||
           child.meta.textMode||child.meta.titleScreen||!sameRng(state.rng,child.levelState.rng))return;
        auto& move=moves[input];
        move.count=0;
        move.changed=step.changed;
        move.win=step.won;
        if(!move.win&&move.changed){
            const auto& board=child.levelState.board.objects;
            if(board.size()!=state.board.objects.size())return;
            for(size_t i=0;i<board.size();++i)if(board[i]!=state.board.objects[i]){
                if(move.count==16)return;
                move.at[move.count]=uint16_t(i);
                move.value[move.count++]=board[i];
            }
        }
        valid|=1u<<input;
    }
    void apply(ps_input input,CompactTurnTryResult& out) const {
        const auto& move=moves[input];
        out.stepResult.won=move.win;
        out.stepResult.changed=move.changed;
        if(!move.win&&move.changed) {
            out.state=state;
            for(int i=0;i<move.count;++i)out.state.board.objects[move.at[i]]=move.value[i];
        }
        out.handled=true;
    }
};
struct Memo {
    std::vector<NodeMemo> table;
    std::shared_ptr<const Game> game;
    int width=0,height=0,level=0;
    bool suppress=false;
    NodeMemo* last=nullptr;
#ifdef MIS_COUNTERS
    uint64_t probes=0,hits=0;
    ~Memo(){std::cerr<<"memo "<<probes<<" "<<hits<<"\n";}
#endif
    NodeMemo* find(const FullState& source,int w,int h,const PersistentLevelState& state,ps_input input) {
        if(!mis_rules::active || state.board.objects.size()>2048 || input<PS_INPUT_UP || input>PS_INPUT_ACTION)return nullptr;
        if(game!=source.game || w!=width || h!=height || level!=source.meta.currentLevelIndex ||
           suppress!=source.meta.suppressRuleMessages){
            game=source.game;width=w;height=h;level=source.meta.currentLevelIndex;
            suppress=source.meta.suppressRuleMessages;
            last=nullptr;table.clear();table.resize(2048);
        }
        auto equal=[&](const NodeMemo& v){
            return v.epoch==mis_rules::active && v.state.board.objects==state.board.objects && sameRng(v.state.rng,state.rng);
        };
        if(!last||!equal(*last)){
            last=&table[boardKey(state.board.objects).lo&(table.size()-1)];
            if(!equal(*last)){
                last->epoch=mis_rules::active;
                last->state=state;
                last->valid=0;
            }
        }
#ifdef MIS_COUNTERS
        ++probes;
        if(last->valid&(1u<<input))++hits;
#endif
        return last;
    }
};
thread_local Memo memo;
}
