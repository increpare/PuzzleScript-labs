// Compact deterministic turns for the MIS assessment worker. Compiled once
// per shape from the runtime IR. No recognition of titles or object names.
// An unsupported rule or a capacity miss sends the entire edge back to turn().
namespace mis_turn {
using Word = mis_rules::Word;
using Bits = uint64_t;
constexpr int MaxTiles=512,MaxMatches=128,MaxRows=4;
struct Cell : mis_rules::Predicate {
    Word remove=0,add=0,stop=0,start=0;
};
struct Row {
    std::vector<Cell> cell;
    int count=0,offset=0,gapAt=-1,dir=0;
    Word anchors=0;
    Bits valid[8]{};
};
struct Instruction {
    Word required=0,moving=0;
    int rows=0,delta=0;
    uint8_t inputs=0,commands=0;
    bool interpret=false;
    std::vector<Row> row;
};
struct Group { int first, end; };
struct Phase { std::vector<std::optional<int32_t>> loops; std::vector<Group> groups; std::vector<Instruction> code; };
struct Goal { Word a,b; bool allA,allB; int quantifier; };
enum { Again = 1, Cancel = 2, Win = 4 };
struct Index {
    Word present;
    Bits positions[64][8];
    void toggle(int i, Word bits) {
        const Bits bit = Bits(1) << (i&63);
        while (bits) {
            positions[std::countr_zero(bits)][i>>6] ^= bit;
            bits &= bits-1;
        }
    }
};
struct Plan {
    int w,h,n,blocks,layers;
    int stride;
    Word player, layer[12]{};
    Word tile(const MaskWord* board,int i) const {
        return mis_rules::load(board+i*stride,stride);
    }
    void store(MaskWord* board,int i,Word v) const {
        board[i*stride]=MaskWord(uint32_t(v));
        if(stride==2)board[i*stride+1]=MaskWord(uint32_t(v>>32));
    }
    int next[4][MaxTiles];
    Phase early,late;
    std::vector<Goal> goals;
    bool requireMove, supported;

    Plan(const Game& g,int width,int height,const MaskWord* root)
        : w(width),h(height),n(w*h),blocks((n+63)/64),layers(g.layerCount),
          requireMove(g.metadata.values.contains("require_player_movement")),supported(false) {
        if (w<=0 || h<=0 || n>MaxTiles || sizeof(MaskWord)!=4 || !g.wordCount || g.wordCount>2
            || !g.movementWordCount || g.movementWordCount>2 || layers<1 || layers>12
            || g.rigid || g.playerMaskAggregate
            || g.specializedFullTurn || g.specializedRulegroups || g.specializedCompactTurn) return;
        stride=g.wordCount;
        const mis_rules::Masks masks{g};
        auto word = [&](puzzlescript::MaskOffset off){return masks.obj(off);};
        player = word(g.playerMask);
        for (int l=0;l<layers;++l) layer[l]=word(g.layerMaskOffsets[l]);
        for (int i=0;i<n;++i) {
            next[0][i]=i%h==0 ? -1 : i-1;
            next[1][i]=i%h==h-1 ? -1 : i+1;
            next[2][i]=i<h ? -1 : i-h;
            next[3][i]=i+h>=n ? -1 : i+h;
        }
        for (const auto& test:g.winConditions) {
            if (test.quantifier < -1 || test.quantifier > 1) return;
            goals.push_back({word(test.filter1),word(test.filter2),test.aggr1,test.aggr2,test.quantifier});
        }
        // Frequencies choose an anchor only. Every matching start is still
        // enumerated if the objects move, disappear, or are created.
        int freq[64]{};
        for(int i=0;i<n;++i) for(Word v=tile(root,i);v;v&=v-1) ++freq[std::countr_zero(v)];
        for(int phase=0;phase<2;++phase) {
            auto& out=phase?late:early;
            out.loops=(phase?g.lateLoopPoint:g.loopPoint).entries;
            for(const auto& group:phase?g.lateRules:g.rules) {
                const int begin=int(out.code.size());
                for(const auto& r:group) {
                    if (r.rigid || r.isRandom || r.patterns.empty() || r.patterns.size()>MaxRows) return;
                    auto& op=out.code.emplace_back();
                    // A matching capture, random write or state command retries
                    // the full turn with the original RNG and session metadata.
                    op.interpret=!r.aggregateBindings.empty()||!r.propertyBindings.empty();
                    op.inputs=puzzlescript::inputSpecializationEnabled()?r.activeInputsMask:0x3f;
                    if(r.direction!=1 && r.direction!=2 && r.direction!=4 && r.direction!=8) return;
                    op.delta=r.direction==1?-1:r.direction==2?1:r.direction==4?-h:h;
                    for(const auto& c:r.commands) {
                        if(c.name=="again") op.commands|=Again;
                        else if(c.name=="cancel") op.commands|=Cancel;
                        else if(c.name=="win") op.commands|=Win;
                        else op.interpret=true;
                    }
                    for(const auto& patterns:r.patterns) {
                        if(patterns.empty() || patterns.size()>32) return;
                        ++op.rows;
                        auto& row=op.row.emplace_back();
                        row.dir=r.direction;
                        row.cell.reserve(patterns.size());
                        int best=INT_MAX;
                        for(const auto& p:patterns) {
                            if(p.kind==puzzlescript::Pattern::Kind::Ellipsis){
                                if(!row.count||row.gapAt>=0)return;
                                row.gapAt=row.count;
                                continue;
                            }
                            auto& c=row.cell.emplace_back();
                            if(!c.compile(masks,p))return;
                            op.required|=c.need;
                            op.moving|=c.moving;
                            auto consider=[&](Word bits) {
                                if(row.gapAt>=0)return;
                                int cost=0;
                                for(Word v=bits;v;v&=v-1) cost+=1+freq[std::countr_zero(v)];
                                if(cost<best){best=cost;row.offset=row.count*op.delta;row.anchors=bits;}
                            };
                            for(Word v=c.need;v;v&=v-1) consider(v & -v);
                            if(c.any) consider(c.any);
                            ++row.count;
                            if(!p.replacement) continue;
                            const auto& a=*p.replacement;
                            if(a.hasRandomEntityMask || a.hasRandomDirMask)op.interpret=true;
                            if(a.dynamic) {
                                if(!a.dynamic->inferredAggregateBindings.empty() || !a.dynamic->inferredPropertyBindings.empty()
                                   || !a.dynamic->inferredPropertySources.empty())op.interpret=true;
                                for(const auto& term:a.dynamic->layerCoupledMovementReplacements)
                                    if(!c.layers(masks,term,true))op.interpret=true;
                            }
                            c.remove=word(a.objectsClear); c.add=word(a.objectsSet);
                            c.stop=masks.motion(a.movementsClear) | (a.hasMovementsLayerMask?masks.motion(a.movementsLayerMask):0);
                            c.start=masks.motion(a.movementsSet);
                        }
                        if(row.gapAt==row.count || !row.count)return;
                        for(int i=0;i<n;++i){
                            int last=i;
                            for(int k=1;k<row.count && last>=0;++k)
                                last=next[std::countr_zero(Word(r.direction))][last];
                            if(last<0)continue;
                            const int pivot=i+row.offset;
                            row.valid[pivot>>6]|=Bits(1)<<(pivot&63);
                        }
                    }
                }
                out.groups.push_back({begin,int(out.code.size())});
            }
        }
        supported=true;
    }
};

struct Hit {int i,gap;};
struct Starts {
    int count=0;
    Hit pos[MaxMatches];
};
struct Frame {
    const Plan& plan;
    Index index;
    Word cells[MaxTiles], moves[MaxTiles], motion;
    int commands, fuel;
    bool failed;
    Frame(const Plan& p,const Index& initial) : plan(p),index(initial) {}

    void set(int i, Word value) {
        const Word delta=cells[i]^value;
        if(!delta)return;
        index.toggle(i,delta);
        index.present|=value; // an overestimate only used to reject impossible matches
        cells[i]=value;
    }
    bool matches(const Row& row,Hit hit,int step) const {
        int i=hit.i;
        for(int j=0;j<row.count;++j,i+=step){
            if(j==row.gapAt)i+=step*hit.gap;
            if(!row.cell[j].matches(cells[i],moves[i]))return false;
        }
        return true;
    }
    bool find(const Row& row,int step,Starts& hits) {
        for(int b=0;b<plan.blocks;++b) {
            Bits candidates=row.valid[b];
            if(row.anchors) {
                Bits mask=0;
                for(Word v=row.anchors;v;v&=v-1)mask|=index.positions[std::countr_zero(v)][b];
                candidates&=mask;
            }
            while(candidates) {
                const int i=b*64+std::countr_zero(candidates)-row.offset;
                candidates&=candidates-1;
                int limit=0;
                if(row.gapAt>=0) {
                    if(!row.cell.front().matches(cells[i],moves[i]))continue;
                    const int h=plan.h;
                    limit=(row.dir==8?plan.w-i/h:row.dir==4?i/h+1:row.dir==2?h-i%h:i%h+1)-row.count;
                    if((fuel-=limit)<0){failed=true;return false;}
                }
                for(int gap=0;gap<=limit;++gap){
                    if(!matches(row,{i,gap},step))continue;
                    if(hits.count==MaxMatches){failed=true;return false;}
                    hits.pos[hits.count++]={i,gap};
                }
            }
        }
        if(hits.count>1 && row.dir>2 && row.gapAt<0)
            std::sort(hits.pos,hits.pos+hits.count,[&](Hit a,Hit b){
                return a.i%plan.h==b.i%plan.h ? a.i<b.i : a.i%plan.h<b.i%plan.h;
            });
        return hits.count!=0;
    }
    bool replace(const Row& row,Hit hit,int step) {
        bool changed=false;
        int i=hit.i;
        for(int k=0;k<row.count;++k,i+=step) {
            if(k==row.gapAt)i+=step*hit.gap;
            const Cell& c=row.cell[k];
            const Word value=(cells[i]&~c.remove)|c.add;
            Word stop=c.stop,start=c.start;
            if(c.extra)for(const auto& l:c.extra->replace)if(l.matches(cells[i],moves[i])){
                stop|=l.clear;
                start|=l.set;
            }
            const Word move=(moves[i]&~stop)|start;
            if(value!=cells[i]){set(i,value);changed=true;}
            if(move!=moves[i]){motion|=move;moves[i]=move;changed=true;}
        }
        return changed;
    }
    bool apply(const Instruction& op) {
        Starts hits[MaxRows];
        for(int k=0;k<op.rows;++k)if(!find(op.row[k],op.delta,hits[k]))return false;
        if(op.interpret){failed=true;return false;}
        bool changed=false,first=true;
        int cursor[MaxRows]{};
        for(;;){
            if(--fuel<0){failed=true;return false;}
            bool valid=true;
            if(!first && (op.rows>1||op.row.front().count>1)){
                for(int k=0;k<op.rows;++k)
                    if(!matches(op.row[k],hits[k].pos[cursor[k]],op.delta)){valid=false;break;}
            }
            if(valid)for(int k=0;k<op.rows;++k)
                changed|=replace(op.row[k],hits[k].pos[cursor[k]],op.delta);
            first=false;
            int k=0;
            while(k<op.rows&&++cursor[k]==hits[k].count)cursor[k++]=0;
            if(k==op.rows)break;
        }
        commands|=op.commands;
        return changed;
    }
    void run(const Phase& phase,unsigned input) {
        bool propagated=false;
        int jumps=0;
        const int n=int(phase.groups.size());
        for(int g=0;g<n;){
            auto group=phase.groups[g];
            bool changed;
            int passes=0;
            do {
                if(++passes>32 || (fuel-=group.end-group.first)<0){failed=true;return;}
                changed=false;
                for(int i=group.first;i<group.end;++i) {
                    const auto& op=phase.code[i];
                    if(!(op.inputs&input) || (op.moving&~motion) || (op.required&~index.present))continue;
                    changed|=apply(op);
                    if(failed)return;
                }
                propagated|=changed;
            } while(changed);
            // The runtime can jump at the last group or just past it.
            int point=g;
            if(g+1==n && (g>=phase.loops.size()||!phase.loops[g]))point=n;
            if(propagated && point<phase.loops.size() && phase.loops[point]){
                g=*phase.loops[point];
                if(g<0 || g>n || ++jumps>32){failed=true;return;}
                propagated=false;
            }else ++g;
        }
    }
    bool resolve() {
        bool more;
        do {
            more=false;
            for(int i=0;i<plan.n;++i) {
                if(!moves[i])continue;
                for(int l=0;l<plan.layers;++l) {
                    const Word d=(moves[i]>>(l*5))&31;
                    if(!d)continue;
                    if(!std::has_single_bit(d))return false;
                    if(d!=16){
                        const int j=plan.next[std::countr_zero(d)][i];
                        if(j<0 || (cells[j]&plan.layer[l]))continue;
                        const Word obj=cells[i]&plan.layer[l];
                        set(i,cells[i]&~obj);set(j,cells[j]|obj);
                    }
                    moves[i]&=~(Word(31)<<(l*5));
                    more=true;
                }
            }
        }while(more);
        return true;
    }
    bool won() const {
        if(commands&Win)return true;
        if(plan.goals.empty())return false;
        for(const auto& test:plan.goals) {
            bool pass=test.quantifier!=0;
            for(int i=0;i<plan.n;++i) {
                const Word v=cells[i];
                if(!(test.allA?(v&test.a)==test.a:(v&test.a)!=0))continue;
                const bool on=test.allB?(v&test.b)==test.b:(v&test.b)!=0;
                if(test.quantifier==1 ? !on : on){pass=test.quantifier==0;break;}
            }
            if(!pass)return false;
        }
        return true;
    }

    bool step(const PersistentLevelState& parent, ps_input input, CompactTurnTryResult& out,const Word* initial) {
        const size_t bytes=plan.n*sizeof(Word);
        std::memcpy(cells,initial,bytes);
        failed=false;
        fuel=8192;
        Word before[MaxTiles];
        constexpr Word dirs[]={1,4,2,8,16,0};
        for(int tick=0;;++tick){
            if(tick>32)return false;
            std::memcpy(before,cells,bytes);
            std::memset(moves,0,bytes);
            commands=0; motion=0;
            if(!tick)for(int i=0;i<plan.n;++i) {
                Word actors=cells[i]&plan.player;
                if(!actors)continue;
                for(int l=0;l<plan.layers;++l)
                    if(actors&plan.layer[l])moves[i]|=dirs[input]<<(l*5);
                motion|=moves[i];
            }
            const unsigned active=1u<<input;
            run(plan.early,active);
            if(failed || !resolve())return false;
            if(!plan.late.code.empty()) {
                std::memset(moves,0,bytes);
                motion=0;
                run(plan.late,active);
                if(failed)return false;
            }
            bool cancel=(commands&Cancel)!=0;
            if(!tick && plan.requireMove) {
                bool had=false, moved=false;
                for(int i=0;i<plan.n;++i)if(before[i]&plan.player) {
                    had=true;
                    if(!(cells[i]&plan.player)){moved=true;break;}
                }
                cancel|=had&&!moved;
            }
            if(cancel) {std::memcpy(cells,before,bytes);break;}
            const bool modified=std::memcmp(before,cells,bytes)!=0;
            // An AGAIN probe is committed only on modification or explicit WIN.
            // Ordinary input still checks the win conditions even on a no-op.
            if(tick && !modified && !(commands&Win))break;
            if(won()){out.stepResult.won=true;break;}
            if(!modified || !(commands&Again))break;
            input=PS_INPUT_TICK;
        }
        // A no-op with the same RNG and no win can only rediscover its parent.
        out.stepResult.changed=std::memcmp(initial,cells,bytes)!=0;
        if(out.stepResult.changed && !out.stepResult.won) {
            out.state.rng=parent.rng;
            out.state.board.objects.resize(parent.board.objects.size());
            for(int i=0;i<plan.n;++i)plan.store(out.state.board.objects.data(),i,cells[i]);
        }
        out.handled=true;
        return true;
    }
};

// A direct-mapped table of deterministic successors. A hit requires equality
// of the entire parent, never just a matching fingerprint. Store sparse edits
// so the cost is bounded even when the four searches diverge completely.
struct Arc {
    uint8_t count;
    uint16_t tiles[10];
    bool win;
    Word after[10];
};
struct Vertex {
    MaskWord board[2*MaxTiles];
    unsigned valid;
    Arc arcs[5];
};
StateKey boardKey(const MaskVector& board) {
    uint64_t a=1,b=7;
    size_t i=0;
    for(;i+4<=board.size();i+=4) {
        uint64_t x,y;
        std::memcpy(&x,&board[i],8);
        std::memcpy(&y,&board[i+2],8);
        a=(a^x)*0x9e3779b185ebca87ull;
        b=(b^y)*0xc2b2ae3d27d4eb4full;
    }
    for(;i<board.size();++i)a=(a^uint32_t(board[i]))*0x9e3779b185ebca87ull;
    return {puzzlescript::search::mix64(a^std::rotl(b,27)),b};
}
// With exact visited keys, collisions are resolved against every object
// and the complete RNG state. This is only an open-addressing probe hint.
StateKey searchKey(const PersistentLevelState& state,Timing& timing,
                   const MaskVector* ignored,bool exact) {
    if(!exact || (ignored && !ignored->empty()))
        return persistentLevelStateKey(state,timing,ignored);
    auto key=boardKey(state.board.objects);
    key.hi^=uint64_t(state.rng.i)<<8 | state.rng.j;
    return key;
}
struct Machine {
    std::shared_ptr<const Game> game;
    std::unique_ptr<Plan> plan;
    Index base;
    Word initial[MaxTiles];
    MaskVector last;
    std::vector<Vertex> table;
    Vertex* current=nullptr;
    bool indexed=false;
    bool ready(const std::shared_ptr<const Game>& g,int w,int h) const {
        return game==g && plan && plan->supported && plan->w==w && plan->h==h;
    }
    bool tryStep(const std::shared_ptr<const Game>& g,int w,int h,
                 const PersistentLevelState& parent,ps_input input,CompactTurnTryResult& out) {
        const auto& board=parent.board.objects;
        if(input<PS_INPUT_UP || input>PS_INPUT_ACTION || w<=0 || h<=0 ||
            w>MaxTiles || h>MaxTiles || board.size()!=size_t(w*h)*g->wordCount)return false;
        if(game!=g || !plan || plan->w!=w || plan->h!=h) {
            game=g;
            plan=std::make_unique<Plan>(*g,w,h,board.data());
            last.clear();
            current=nullptr;
            table.clear();
            if(plan->supported && plan->early.code.size()+plan->late.code.size()>=16)
                table.resize(4096);
        }
        if(!plan->supported)return false;
        const auto bytes=board.size()*sizeof(MaskWord);
        if(last!=board){
            last=board;
            indexed=false;
            if(!table.empty()){
                current=&table[boardKey(board).lo&4095];
                if(!current->valid || std::memcmp(current->board,board.data(),bytes)!=0) {
                    current->valid=0;
                    std::memcpy(current->board,board.data(),bytes);
                }
            }
        }
        const unsigned bit=1u<<input;
        if(current && (current->valid&bit)){
            const auto& arc=current->arcs[input];
            out.stepResult.won=arc.win;
            out.stepResult.changed=arc.count!=0;
            if(arc.count){
                out.state=parent;
                for(int i=0;i<arc.count;++i)plan->store(out.state.board.objects.data(),arc.tiles[i],arc.after[i]);
            }
            out.handled=true;
            return true;
        }
        if(!indexed){
            base={};
            for(int i=0;i<plan->n;++i) {
                initial[i]=plan->tile(board.data(),i);
                base.present|=initial[i];
                base.toggle(i,initial[i]);
            }
            indexed=true;
        }
        Frame frame{*plan,base};
        if(!frame.step(parent,input,out,initial))return false;
        if(current){
            auto& arc=current->arcs[input];
            arc.count=0;
            arc.win=out.stepResult.won;
            if(!arc.win && out.stepResult.changed)for(int i=0;i<plan->n;++i){
                if(initial[i]==frame.cells[i])continue;
                if(arc.count==10)return true;
                arc.tiles[arc.count]=uint16_t(i);
                arc.after[arc.count++]=frame.cells[i];
            }
            current->valid|=bit;
        }
        return true;
    }
};
thread_local Machine machine;
} // namespace mis_turn
