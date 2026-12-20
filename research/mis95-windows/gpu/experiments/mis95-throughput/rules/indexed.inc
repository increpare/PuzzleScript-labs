// Included beside tryApplySimpleRule in the native interpreter. This only
// runs during solver edges. Original replay, startup and normal turns keep
// the ordinary implementation. All mutations go through applyReplacementAt.
namespace indexed { thread_local bool enabled=false; }
#ifdef MIS_SIEVE
#include "sieve.inc"
#endif
namespace indexed {
#ifdef MIS_COUNTERS
struct Stats {
    uint64_t edges=0,visited=0,entered=0,handled=0,empty=0,hits=0,tests=0,tuples=0,ellipsis=0,changes=0,packed=0;
    ~Stats(){
        std::cerr<<"rules "<<edges<<' '<<visited<<' '<<entered<<' '<<handled<<' '<<empty<<' '
                 <<hits<<' '<<tests<<' '<<tuples<<' '<<ellipsis<<' '<<changes<<' '<<packed<<"\n";
    }
};
thread_local Stats stats;
#define MIS_COUNT(field) (++indexed::stats.field)
#else
#define MIS_COUNT(field) ((void)0)
#endif
constexpr int MaxRows=6;
struct Match { int i,gap; };
struct Anchor {int pos; std::vector<int> ids;};
struct Row {
    int length=0,gapAt=-1;
    std::vector<Anchor> anchors;
    std::vector<mis_rules::Predicate> predicates;
#ifdef MIS_SIEVE
    std::vector<Sparse> sparse;
#endif
};
struct Spec {
    bool valid=false;
    int count=0;
    std::vector<Row> rows;
    Spec(const Game& g,const Rule& rule){
        if(rule.isRandom||rule.patterns.empty()||rule.patterns.size()>MaxRows||
           rule.patterns.size()!=rule.ellipsisCount.size())return;
#ifndef MIS_PACKED
        if(ruleHasCaptureBindings(rule))return;
#endif
        if(rule.direction!=1&&rule.direction!=2&&rule.direction!=4&&rule.direction!=8)return;
        for(const auto& src:rule.patterns){
            if(src.empty()||src.size()>32||rule.ellipsisCount[count]>1)return;
            Row& row=rows.emplace_back();
#ifdef MIS_PACKED
            if(g.wordCount && g.wordCount<=2 && g.movementWordCount && g.movementWordCount<=2){
                row.predicates.resize(src.size());
                for(size_t j=0;j<src.size();++j)
                    if(src[j].kind==Pattern::Kind::CellPattern && !row.predicates[j].compile({g},src[j])){
                        row.predicates.clear();break;
                    }
            }
#endif
#ifdef MIS_SIEVE
            if(row.predicates.empty()){
                row.sparse.resize(src.size());
                for(size_t j=0;j<src.size();++j)
                    if(src[j].kind==Pattern::Kind::CellPattern)row.sparse[j].compile(g,src[j]);
            }
#endif
            for(auto& c:src){
                if(c.kind==Pattern::Kind::Ellipsis){
                    if(!row.length||row.gapAt>=0)return;
                    row.gapAt=row.length;continue;
                }
                auto add=[&](MaskOffset off,bool any){
                    if(off==kNullMaskOffset)return;
                    Anchor a{row.length,{}};
                    for(unsigned j=0;j<g.wordCount;++j){
                        uint32_t mask=uint32_t(g.maskArena[off+j]);
                        while(mask){
                            const int id=j*32+std::countr_zero(mask);
                            if(id>=g.objectCount)return;
                            if(any)a.ids.push_back(id);
                            else row.anchors.push_back({row.length,{id}});
                            mask&=mask-1;
                        }
                    }
                    if(!a.ids.empty())row.anchors.push_back(std::move(a));
                };
                if(row.gapAt<0){
                    if(c.hasObjectsPresent)add(c.objectsPresent,false);
                    for(unsigned j=0;j<c.anyObjectsCount;++j)add(g.anyObjectOffsets[c.anyObjectsFirst+j],true);
                }
                ++row.length;
            }
            if(row.length==row.gapAt||row.length==0)return;
            ++count;
        }
        valid=true;
    }
};
struct Work {
    std::shared_ptr<const Game> game;
    std::unordered_map<const Rule*,Spec> specs;
    std::vector<Match> matches[MaxRows];
    RuleMatch tuple;
    const Spec& forRule(const FullState& s,const Rule& rule){
        if(game!=s.game){specs.clear();game=s.game;}
        return specs.try_emplace(&rule,*game,rule).first->second;
    }
};
thread_local Work work;
inline bool test(const FullState& s,const std::vector<Pattern>& pattern,const Row& row,int j,int i){
    MIS_COUNT(tests);
#ifdef MIS_PACKED
    if(!row.predicates.empty()){
        MIS_COUNT(packed);
        return row.predicates[j].matches(mis_rules::load(getCellObjectsPtr(s,i),s.game->wordCount),
                                         mis_rules::load(getCellMovementsPtr(s,i),s.game->movementWordCount));
    }
#endif
#ifdef MIS_SIEVE
    return row.sparse[j].matches(s,pattern[j],i);
#else
    return matchesPatternAt(s,pattern[j],i);
#endif
}
inline bool check(const FullState& s,const std::vector<Pattern>& pattern,const Row& row,Match match,int step){
    int i=match.i;
    for(int j=0;j<pattern.size();++j){
        if(j==row.gapAt){i+=match.gap*step;continue;}
        if(!test(s,pattern,row,j,i))return false;
        i+=step;
    }
    return true;
}
bool collect(const FullState& s,const std::vector<Pattern>& pattern,const Row& row,int dir,int step,std::vector<Match>& dst){
    dst.clear();
    const int w=currentLevelWidth(s),h=currentLevelHeight(s),n=w*h;
    const auto& sc=s.scratch;
    const Anchor* anchor=nullptr;
    unsigned least=unsigned(n)+1;
    // Cell lists stay exact through mutations. Pick a fresh pivot for each
    // invocation, including any-of predicates such as a set of pushables.
    for(const auto& a:row.anchors){
        unsigned cost=0;
        for(int id:a.ids)cost+=sc.objectCellCounts[id];
        if(!cost)return false;
        if(cost<least){least=cost;anchor=&a;}
    }
    auto visit=[&](int i){
        if(unsigned(i)>=unsigned(n))return;
        if(row.length==1){
            if(test(s,pattern,row,0,i))dst.push_back({i,0});
            return;
        }
        const int room=dir==8?w-i/h:dir==4?i/h+1:dir==2?h-i%h:i%h+1;
        if(room<row.length)return;
        if(row.gapAt<0){
            if(check(s,pattern,row,{i,0},step))dst.push_back({i,0});
            return;
        }
        for(int j=0;j<row.gapAt;++j)if(!test(s,pattern,row,j,i+j*step))return;
        for(int gap=0;gap<=room-row.length;++gap){
            int k=row.gapAt;
            while(k<row.length && test(s,pattern,row,k+1,i+(k+gap)*step))++k;
            if(k==row.length)dst.push_back({i,gap});
        }
    };
#ifdef MIS_SIEVE
    // Enumerate dense horizontal matches in final order to avoid sorting.
    if(dir>2&&row.gapAt<0&&least*2>unsigned(n)){
        for(int y=0;y<h;++y)for(int x=0;x<w;++x)visit(x*h+y);
        return !dst.empty();
    }
#endif
    if(anchor){
        const int blocks=(n+31)/32;
        for(int b=0;b<blocks;++b){
            uint32_t bits=0;
            for(int id:anchor->ids)bits|=sc.objectCellBits[id*blocks+b];
            while(bits){
                visit(b*32+std::countr_zero(bits)-anchor->pos*step);
                bits&=bits-1;
            }
        }
    }else{
        for(int i=0;i<n;++i)visit(i);
    }
    // Ordinary horizontal scans are y-major. Ellipsis recursion always
    // enumerates x then y, followed by increasing gap sizes.
    if(dir>2&&row.gapAt<0&&dst.size()>1)
        std::sort(dst.begin(),dst.end(),[h](Match a,Match b){
            return a.i%h==b.i%h?a.i<b.i:a.i%h<b.i%h;
        });
    return !dst.empty();
}
bool run(FullState& s,const Rule& rule,CommandState& commands,RuleApplyOutcome& result){
    MIS_COUNT(entered);
    const auto& spec=work.forRule(s,rule);
    if(!spec.valid||s.scratch.objectCellIndexDirty||s.scratch.objectCellBitTileCount!=currentLevelHeight(s)*currentLevelWidth(s))return false;
    const int dir=rule.direction,step=dir==1?-1:dir==2?1:dir==4?-currentLevelHeight(s):currentLevelHeight(s);
    MIS_COUNT(handled);
    for(int k=0;k<spec.count;++k){
        if(spec.rows[k].gapAt>=0)MIS_COUNT(ellipsis);
        if(!collect(s,rule.patterns[k],spec.rows[k],dir,step,work.matches[k])){
            MIS_COUNT(empty);return true;
        }
    }
    MIS_COUNT(hits);
    // Enumerate the Cartesian product lazily in JS order. Never allocate
    // an array of tuples. The first row varies fastest.
    size_t cursor[MaxRows]{};
    bool first=true,changed=false;
    for(;;){
        MIS_COUNT(tuples);
        bool valid=true;
        if(!first && (spec.count>1||spec.rows.front().length>1)){
            for(int k=0;k<spec.count;++k)
                if(!check(s,rule.patterns[k],spec.rows[k],work.matches[k][cursor[k]],step)){valid=false;break;}
        }
        if(valid){
            if(ruleHasCaptureBindings(rule)){
                auto& tuple=work.tuple;
                tuple.resize(spec.count);
                for(int k=0;k<spec.count;++k){
                    const auto hit=work.matches[k][cursor[k]];
                    const auto& row=spec.rows[k];
                    tuple[k].assign(1,hit.i);
                    if(row.gapAt>=0)for(int j=1;j<row.length;++j)
                        tuple[k].push_back(hit.i+(j+(j>=row.gapAt?hit.gap:0))*step);
                }
                capturePropertyBindingsForTuple(s,rule,tuple,step,s.scratch.propertyCaptures);
                captureAggregateBindingsForTuple(s,rule,tuple,step,s.scratch.aggregateCaptures,s.scratch.propertyCaptures);
            }else clearCaptureBindings(s);
            for(int k=0;k<spec.count;++k){
                const auto hit=work.matches[k][cursor[k]];
                int i=hit.i;
                for(const auto& p:rule.patterns[k]){
                    if(p.kind==Pattern::Kind::Ellipsis){i+=hit.gap*step;continue;}
                    if(p.replacement)changed|=applyReplacementAt(s,rule,p,i);
                    i+=step;
                }
            }
        }
        first=false;
        int k=0;
        while(k<spec.count&&++cursor[k]==work.matches[k].size())cursor[k++]=0;
        if(k==spec.count)break;
    }
    queueRuleCommands(rule,commands);
    if(changed)MIS_COUNT(changes);
    result={changed,changed};
    return true;
}
} // namespace indexed
