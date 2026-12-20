// Compact deterministic turns for the MIS assessment worker. Compiled once
// per shape from the runtime IR. No recognition of titles or object names.
// An unsupported rule or a capacity miss sends the entire edge back to turn().
namespace mis_turn {
using Word = uint32_t;
using Bits = uint64_t;
constexpr int MaxTiles = 256, MaxMatches = 64;
struct Cell {
    Word need, forbid, any, moving, still, anyMotion;
    Word remove, add, stop, start;
    bool matches(Word obj, Word motion) const {
        return (obj & need) == need && !(obj & forbid) && (!any || (obj & any))
            && (motion & moving) == moving && !(motion & still)
            && (!anyMotion || (motion & anyMotion));
    }
};
struct Row {
    Cell cell[3]{};
    int count = 0, offset = 0;
    Word anchors = 0;
    Bits valid[4]{};
};
struct Instruction {
    Word required = 0, moving = 0;
    int rows = 0, delta = 0;
    uint8_t inputs = 0, commands = 0;
    Row row[2];
};
struct Group { int first, end; };
struct Phase { std::vector<Group> groups; std::vector<Instruction> code; };
struct Goal { Word a,b; bool allA,allB; int quantifier; };
enum { Again = 1, Cancel = 2, Win = 4 };
struct Index {
    Word present;
    Bits positions[32][4];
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
    Word player, layer[6]{};
    int next[4][MaxTiles];
    Phase early,late;
    std::vector<Goal> goals;
    bool requireMove, supported;

    Plan(const Game& g,int width,int height,const MaskWord* root)
        : w(width),h(height),n(w*h),blocks((n+63)/64),layers(g.layerCount),
          requireMove(g.metadata.values.contains("require_player_movement")),supported(false) {
        if (w<=0 || h<=0 || n>MaxTiles || sizeof(MaskWord)!=4 || g.wordCount!=1
            || g.movementWordCount!=1 || layers<1 || layers>6 || g.rigid
            || g.playerMaskAggregate || !g.loopPoint.entries.empty() || !g.lateLoopPoint.entries.empty()
            || g.specializedFullTurn || g.specializedRulegroups || g.specializedCompactTurn) return;
        auto word = [&](puzzlescript::MaskOffset off)->Word {
            return off==puzzlescript::kNullMaskOffset ? 0u : Word(g.maskArena[off]);
        };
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
        int freq[32]{};
        for(int i=0;i<n;++i) for(Word v=root[i];v;v&=v-1) ++freq[std::countr_zero(v)];
        for(int phase=0;phase<2;++phase) {
            auto& out=phase?late:early;
            for(const auto& group:phase?g.lateRules:g.rules) {
                const int begin=int(out.code.size());
                for(const auto& r:group) {
                    if (r.rigid || r.isRandom || !r.aggregateBindings.empty() || !r.propertyBindings.empty()
                        || r.patterns.empty() || r.patterns.size()>2) return;
                    auto& op=out.code.emplace_back();
                    op.inputs=puzzlescript::inputSpecializationEnabled()?r.activeInputsMask:0x3f;
                    if(r.direction!=1 && r.direction!=2 && r.direction!=4 && r.direction!=8) return;
                    op.delta=r.direction==1?-1:r.direction==2?1:r.direction==4?-h:h;
                    for(const auto& c:r.commands) {
                        if(c.name=="again") op.commands|=Again;
                        else if(c.name=="cancel") op.commands|=Cancel;
                        else if(c.name=="win") op.commands|=Win;
                        else return;
                    }
                    for(const auto& patterns:r.patterns) {
                        if(patterns.empty() || patterns.size()>3) return;
                        auto& row=op.row[op.rows++];
                        int best=INT_MAX;
                        for(const auto& p:patterns) {
                            if(p.kind!=puzzlescript::Pattern::Kind::CellPattern || p.anyObjectsCount>1
                                || p.anyMovementsCount>1 || !p.layerCoupledMovementMasks.empty()) return;
                            Cell& c=row.cell[row.count];
                            c.need=p.hasObjectsPresent?word(p.objectsPresent):0;
                            c.forbid=p.hasObjectsMissing?word(p.objectsMissing):0;
                            c.moving=p.hasMovementsPresent?word(p.movementsPresent):0;
                            c.still=p.hasMovementsMissing?word(p.movementsMissing):0;
                            if(p.anyObjectsCount && !(c.any=word(g.anyObjectOffsets[p.anyObjectsFirst]))) return;
                            if(p.anyMovementsCount && !(c.anyMotion=word(g.anyMovementOffsets[p.anyMovementsFirst]))) return;
                            op.required|=c.need;
                            op.moving|=c.moving;
                            auto consider=[&](Word bits) {
                                int cost=0;
                                for(Word v=bits;v;v&=v-1) cost+=1+freq[std::countr_zero(v)];
                                if(cost<best){best=cost;row.offset=row.count*op.delta;row.anchors=bits;}
                            };
                            for(Word v=c.need;v;v&=v-1) consider(v & -v);
                            if(c.any) consider(c.any);
                            ++row.count;
                            if(!p.replacement) continue;
                            const auto& a=*p.replacement;
                            if(a.hasRandomEntityMask || a.hasRandomDirMask) return;
                            if(a.dynamic && (!a.dynamic->inferredAggregateBindings.empty()
                                || !a.dynamic->inferredPropertyBindings.empty() || !a.dynamic->inferredPropertySources.empty()
                                || !a.dynamic->layerCoupledMovementReplacements.empty())) return;
                            c.remove=word(a.objectsClear); c.add=word(a.objectsSet);
                            c.stop=word(a.movementsClear) | (a.hasMovementsLayerMask?word(a.movementsLayerMask):0);
                            c.start=word(a.movementsSet);
                        }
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

struct Starts {
    int count=0;
    int pos[MaxMatches];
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
    bool matches(const Row& row,int i,int step) const {
        for(int j=0;j<row.count;++j,i+=step)
            if(!row.cell[j].matches(cells[i],moves[i])) return false;
        return true;
    }
    bool find(const Row& row,int step,Starts& hits) {
        for(int b=0;b<plan.blocks;++b) {
            Bits candidates=row.valid[b];
            if(row.anchors) {
                Bits mask=0;
                for(Word v=row.anchors;v;v&=v-1) mask|=index.positions[std::countr_zero(v)][b];
                candidates&=mask;
            }
            while(candidates) {
                const int i=b*64+std::countr_zero(candidates)-row.offset;
                candidates&=candidates-1;
                if(!matches(row,i,step)) continue;
                if(hits.count==MaxMatches){failed=true;return false;}
                hits.pos[hits.count++]=i;
            }
        }
        // Horizontal matches are ordered by y then x. Vertical uses the
        // column-major storage order already produced by the bit scan.
        if(hits.count>1 && std::abs(step)==plan.h && plan.h>1)
            std::sort(hits.pos,hits.pos+hits.count,[&](int a,int b){
                return a%plan.h==b%plan.h ? a<b : a%plan.h<b%plan.h;
            });
        return hits.count!=0;
    }
    bool replace(const Row& row,int i,int step) {
        bool changed=false;
        for(int k=0;k<row.count;++k,i+=step) {
            const Cell& c=row.cell[k];
            const Word value=(cells[i]&~c.remove)|c.add;
            const Word move=(moves[i]&~c.stop)|c.start;
            if(value!=cells[i]){set(i,value);changed=true;}
            if(move!=moves[i]){motion|=move;moves[i]=move;changed=true;}
        }
        return changed;
    }
    bool apply(const Instruction& op) {
        Starts a,b;
        if(!find(op.row[0],op.delta,a)) return false;
        if(op.rows==2) {
            if(!find(op.row[1],op.delta,b)) return false;
        } else b.count=1;
        if((fuel-=a.count*b.count)<0) {failed=true;return false;}
        bool changed=false;
        for(int j=0;j<b.count;++j) for(int i=0;i<a.count;++i) {
            if((i||j) && (!matches(op.row[0],a.pos[i],op.delta)
                || (op.rows==2 && !matches(op.row[1],b.pos[j],op.delta)))) continue;
            changed|=replace(op.row[0],a.pos[i],op.delta);
            if(op.rows==2) changed|=replace(op.row[1],b.pos[j],op.delta);
        }
        commands|=op.commands;
        return changed;
    }
    void run(const Phase& phase,unsigned input) {
        for(auto group:phase.groups) {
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
            } while(changed);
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
                    moves[i]&=~(31u<<(l*5));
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

    bool step(const PersistentLevelState& parent, ps_input input, CompactTurnTryResult& out) {
        const size_t bytes=plan.n*sizeof(Word);
        std::memcpy(cells,parent.board.objects.data(),bytes);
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
        out.stepResult.changed=std::memcmp(parent.board.objects.data(),cells,bytes)!=0;
        if(out.stepResult.changed && !out.stepResult.won) {
            out.state.rng=parent.rng;
            out.state.board.objects.resize(plan.n);
            std::memcpy(out.state.board.objects.data(),cells,bytes);
        }
        out.handled=true;
        return true;
    }
};

// A direct-mapped table of deterministic successors. A hit requires equality
// of the entire parent, never just a matching fingerprint. Store sparse edits
// so the cost is bounded even when the four searches diverge completely.
struct Arc {
    uint8_t count, tiles[10];
    bool win;
    Word after[10];
};
struct Vertex {
    Word board[MaxTiles];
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
    for(;i<board.size();++i)a=(a^Word(board[i]))*0x9e3779b185ebca87ull;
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
            w>MaxTiles || h>MaxTiles || board.size()!=size_t(w*h))return false;
        if(game!=g || !plan || plan->w!=w || plan->h!=h) {
            game=g;
            plan=std::make_unique<Plan>(*g,w,h,board.data());
            last.clear();
            current=nullptr;
            table.clear();
            if(plan->supported && plan->early.code.size()+plan->late.code.size()>=16)
                table.resize(8192);
        }
        if(!plan->supported)return false;
        const auto bytes=board.size()*sizeof(MaskWord);
        if(last!=board){
            last=board;
            indexed=false;
            if(!table.empty()){
                current=&table[boardKey(board).lo&8191];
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
                for(int i=0;i<arc.count;++i)out.state.board.objects[arc.tiles[i]]=arc.after[i];
            }
            out.handled=true;
            return true;
        }
        if(!indexed){
            base={};
            for(int i=0;i<plan->n;++i) {
                base.present|=board[i];
                base.toggle(i,board[i]);
            }
            indexed=true;
        }
        Frame frame{*plan,base};
        if(!frame.step(parent,input,out))return false;
        if(current){
            auto& arc=current->arcs[input];
            arc.count=0;
            arc.win=out.stepResult.won;
            if(!arc.win && out.stepResult.changed)for(int i=0;i<plan->n;++i){
                if(Word(board[i])==frame.cells[i])continue;
                if(arc.count==10)return true;
                arc.tiles[arc.count]=uint8_t(i);
                arc.after[arc.count++]=frame.cells[i];
            }
            current->valid|=bit;
        }
        return true;
    }
};
thread_local Machine machine;
} // namespace mis_turn
